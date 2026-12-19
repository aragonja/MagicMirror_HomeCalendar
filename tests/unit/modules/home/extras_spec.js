import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import ExtrasStore from "../../../../modules/MMM-HomeExtras/extrasstore";
import { driveTime, geocode } from "../../../../modules/MMM-HomeExtras/commute";

const json = (body, status = 200) => () => Promise.resolve(new Response(JSON.stringify(body), { status }));

describe("MMM-HomeExtras store", () => {
	let dir;
	let file;

	beforeEach(() => {
		dir = fs.mkdtempSync(path.join(os.tmpdir(), "hx-"));
		file = path.join(dir, "data", "extras.json");
	});

	afterEach(() => {
		fs.rmSync(dir, { recursive: true, force: true });
	});

	it("keeps a grocery list without duplicates and clears checked items", () => {
		const store = new ExtrasStore(file);
		const milk = store.addGrocery({ text: "  Milk " });
		expect(store.addGrocery({ text: "milk" }).id).toBe(milk.id);
		store.addGrocery({ text: "Eggs" });
		expect(() => store.addGrocery({ text: " " })).toThrow(/what to buy/);
		expect(store.checkGrocery(milk.id, true)).toBe(true);
		store.clearChecked();
		expect(new ExtrasStore(file).groceries.map((g) => g.text)).toEqual(["Eggs"]);
	});

	it("finds birthdays coming up, with ages, across the new year", () => {
		const store = new ExtrasStore(file);
		store.addBirthday({ name: "Sam", month: 12, day: 19, year: 2017 });
		store.addBirthday({ name: "Grandma", month: 1, day: 2 });
		store.addBirthday({ name: "Later", month: 6, day: 1 });
		expect(() => store.addBirthday({ name: "Bad", month: 2, day: 31 })).toThrow(/pick a date/);
		const list = store.upcomingBirthdays(new Date(2026, 11, 19, 8), 14);
		expect(list.map((b) => [b.name, b.inDays, b.turns])).toEqual([
			["Sam", 0, 9],
			["Grandma", 14, null]
		]);
	});

	it("moves Feb 29 birthdays to Feb 28 in other years", () => {
		const store = new ExtrasStore(file);
		store.addBirthday({ name: "Leap", month: 2, day: 29 });
		expect(store.upcomingBirthdays(new Date(2027, 1, 20), 14)[0].date).toBe("2027-02-28");
	});

	it("checks night and commute windows, including ones past midnight", () => {
		expect(ExtrasStore.inWindow("22:00", "06:30", new Date(2026, 0, 1, 23, 0))).toBe(true);
		expect(ExtrasStore.inWindow("22:00", "06:30", new Date(2026, 0, 1, 5, 0))).toBe(true);
		expect(ExtrasStore.inWindow("22:00", "06:30", new Date(2026, 0, 1, 12, 0))).toBe(false);
		const store = new ExtrasStore(file);
		expect(store.setNight({ enabled: true, start: "25:00", style: "party", dim: 200 })).toMatchObject({ enabled: true, start: "22:00", style: "dim", dim: 95 });
		store.setCommute({ home: { lat: 1, lon: 2 }, trips: [{ name: "Work", place: { lat: 3, lon: 4 } }], start: "06:00", end: "09:00" });
		expect(store.commuteActive(new Date(2026, 11, 21, 7, 0))).toBe(true); // Monday
		expect(store.commuteActive(new Date(2026, 11, 19, 7, 0))).toBe(false); // Saturday
	});
});

describe("MMM-HomeExtras commute", () => {
	it("looks up an address", async () => {
		const place = await geocode("130 Avram Ave, Rohnert Park", json([{ lat: "38.34", lon: "-122.70", display_name: "130, Avram Avenue, Rohnert Park, Sonoma County, California" }]));
		expect(place).toEqual({ address: "130 Avram Ave, Rohnert Park", label: "130, Avram Avenue, Rohnert Park", lat: 38.34, lon: -122.7 });
		await expect(geocode("nowhere", json([]))).rejects.toThrow(/Couldn't find/);
	});

	it("gets a normal drive time from OSRM", async () => {
		const trip = await driveTime({ lat: 1, lon: 2 }, { lat: 3, lon: 4 }, { fetchImpl: json({ code: "Ok", routes: [{ duration: 1450, distance: 21500, legs: [{ summary: "US 101, Main St" }] }] }) });
		expect(trip).toMatchObject({ minutes: 24, km: 21.5, via: "US 101", live: false });
	});

	it("gets live traffic from TomTom when there's a key", async () => {
		let asked = "";
		const fetchImpl = (url) => {
			asked = url;
			return Promise.resolve(new Response(JSON.stringify({ routes: [{ summary: { travelTimeInSeconds: 1800, trafficDelayInSeconds: 420, historicTrafficTravelTimeInSeconds: 1400, lengthInMeters: 22000 } }] })));
		};
		const trip = await driveTime({ lat: 1, lon: 2 }, { lat: 3, lon: 4 }, { tomtomKey: "abc", fetchImpl });
		expect(asked).toContain("api.tomtom.com/routing/1/calculateRoute/1,2:3,4/json");
		expect(trip).toMatchObject({ minutes: 30, delayMinutes: 7, normalMinutes: 23, live: true });
		await expect(driveTime({ lat: 1, lon: 2 }, { lat: 3, lon: 4 }, { tomtomKey: "bad", fetchImpl: json({}, 403) })).rejects.toThrow(/TomTom key/);
	});
});
