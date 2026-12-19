import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import CalendarStore from "../../../../modules/MMM-HomeMessages/calendarstore";

describe("MMM-HomeMessages calendar store", () => {
	let dir;
	let file;

	beforeEach(() => {
		dir = fs.mkdtempSync(path.join(os.tmpdir(), "hc-"));
		file = path.join(dir, "data", "calendars.json");
	});

	afterEach(() => {
		fs.rmSync(dir, { recursive: true, force: true });
	});

	it("turns webcal links into https and spots iCloud and Google", () => {
		const store = new CalendarStore(file);
		const icloud = store.add({ name: "Home", url: "webcal://p01-caldav.icloud.com/published/2/abc" });
		const google = store.add({ name: "Family", url: "https://calendar.google.com/calendar/ical/x/private-y/basic.ics" });
		expect(icloud.url).toBe("https://p01-caldav.icloud.com/published/2/abc");
		expect(icloud.symbol).toBe("cloud");
		expect(google.symbol).toBe("calendar");
		expect(store.listPublic().map((c) => c.source)).toEqual(["icloud", "google"]);
	});

	it("keeps the secret links out of the public list", () => {
		const store = new CalendarStore(file);
		store.add({ name: "Family", url: "https://calendar.google.com/calendar/ical/x/private-y/basic.ics" });
		expect(JSON.stringify(store.listPublic())).not.toContain("private-y");
	});

	it("rejects bad and duplicate links", () => {
		const store = new CalendarStore(file);
		expect(() => store.add({ url: "not a link" })).toThrow();
		expect(() => store.add({ url: "file:///etc/passwd" })).toThrow();
		store.add({ url: "https://example.com/a.ics" });
		expect(() => store.add({ url: "https://example.com/a.ics" })).toThrow();
	});

	it("saves, renames, recolors and removes", () => {
		const store = new CalendarStore(file);
		const { id } = store.add({ name: "Work", url: "https://example.com/w.ics" });
		store.update(id, { name: "Job", color: "#123456" });
		const reloaded = new CalendarStore(file);
		expect(reloaded.calendars[0]).toMatchObject({ name: "Job", color: "#123456" });
		expect(reloaded.remove(id)).toBe(true);
		expect(new CalendarStore(file).calendars).toEqual([]);
	});

	it("explains Google embed and iCloud web links instead of saving them", () => {
		expect(() => CalendarStore.normalizeUrl("https://calendar.google.com/calendar/embed?src=someone%40gmail.com&ctz=America%2FLos_Angeles")).toThrow(/Secret address in iCal format/);
		expect(() => CalendarStore.normalizeUrl("https://calendar.google.com/calendar/u/0?cid=abc")).toThrow(/Integrate calendar/);
		expect(() => CalendarStore.normalizeUrl("https://www.icloud.com/calendar/")).toThrow(/Public Calendar/);
		expect(CalendarStore.normalizeUrl("https://calendar.google.com/calendar/ical/a%40gmail.com/private-123/basic.ics")).toContain("basic.ics");
	});

	it("drops unreadable links saved by an older version", () => {
		fs.mkdirSync(path.dirname(file), { recursive: true });
		fs.writeFileSync(file, JSON.stringify({ calendars: [{ id: "1", name: "Bad", url: "https://calendar.google.com/calendar/embed?src=x" }, { id: "2", name: "Good", url: "https://example.com/a.ics" }] }));
		const store = new CalendarStore(file);
		expect(store.calendars.map((c) => c.name)).toEqual(["Good"]);
		expect(store.removedOnLoad).toEqual(["Bad"]);
	});

	it("checks that a link really is a calendar", async () => {
		const reply = (status, body = "") => () => Promise.resolve({ status, ok: status < 300, text: () => Promise.resolve(body) });
		await expect(CalendarStore.verify("https://example.com/a.ics", reply(200, "BEGIN:VCALENDAR\r\nEND:VCALENDAR"))).resolves.toBeUndefined();
		await expect(CalendarStore.verify("https://calendar.google.com/calendar/ical/x/private-y/basic.ics", reply(401))).rejects.toThrow(/private/);
		await expect(CalendarStore.verify("https://example.com/a.ics", reply(404))).rejects.toThrow(/no calendar/);
		await expect(CalendarStore.verify("https://example.com/a.ics", reply(200, "<html></html>"))).rejects.toThrow(/web page/);
		await expect(CalendarStore.verify("https://example.com/a.ics", () => Promise.reject(new Error("offline")))).rejects.toThrow(/reach/);
	});
});
