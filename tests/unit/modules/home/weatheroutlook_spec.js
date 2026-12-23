import { describe, expect, it } from "vitest";

import Outlook from "../../../../modules/MMM-WeatherOutlook/outlook";

// Times are made in the test machine's own time zone, like the screen does.
const at = (hour, day = 21) => new Date(2026, 11, day, hour).getTime();
const hours = (from, count, make) => Array.from({ length: count }, (_, i) => {
	const t = new Date(2026, 11, 21, from + i).getTime();
	const h = new Date(t).getHours();
	return { t, code: 0, pop: 0, cloud: 5, wind: 4, gust: 8, day: h >= 7 && h < 17 ? 1 : 0, ...make(h, i) };
});
const morning = new Date(2026, 11, 21, 8, 20);

describe("MMM-WeatherOutlook", () => {
	it("calls a clear, calm day sunny", () => {
		const o = Outlook.summarize(hours(8, 12, () => ({})), morning);
		expect(o).toMatchObject({ kind: "sunny", windy: false, headline: "Sunny today", detail: "No rain in the next 12 hours", icon: "wi-day-sunny" });
		expect(o.blocks.map((b) => b.label)).toEqual(["Now", "11 am", "2 pm", "5 pm"]);
	});

	it("calls a grey day cloudy", () => {
		const o = Outlook.summarize(hours(8, 12, () => ({ code: 3, cloud: 95 })), morning);
		expect(o.headline).toBe("Cloudy today");
		expect(o.icon).toBe("wi-cloudy");
	});

	it("says when rain is coming and how likely", () => {
		const o = Outlook.summarize(hours(8, 12, (h) => (h >= 14 && h <= 17 ? { code: 61, pop: h === 15 ? 80 : 55, cloud: 100 } : { cloud: 60 })), morning);
		expect(o.kind).toBe("rain");
		expect(o.headline).toBe("Rain likely this afternoon");
		expect(o.detail).toBe("80% chance around 3 pm");
		expect(o.blocks[2]).toMatchObject({ label: "2 pm", icon: "wi-rain", pop: 80 });
	});

	it("says when rain that's falling now stops", () => {
		const o = Outlook.summarize(hours(8, 12, (h) => (h < 11 ? { code: 63, pop: 90 } : { cloud: 50 })), morning);
		expect(o.headline).toBe("Raining now");
		expect(o.detail).toBe("Drying out around 11 am");
	});

	it("ignores a small chance of rain", () => {
		const o = Outlook.summarize(hours(8, 12, () => ({ code: 61, pop: 20, cloud: 40 })), morning);
		expect(o.kind).toBe("partly");
		expect(o.headline).toBe("Partly cloudy today");
	});

	it("calls out wind", () => {
		const o = Outlook.summarize(hours(8, 12, (h) => (h >= 13 ? { wind: 20, gust: 31.6 } : {})), morning);
		expect(o.windy).toBe(true);
		expect(o.headline).toBe("Windy this afternoon");
		expect(o.detail).toBe("Gusts to 32 mph · sunny, no rain expected");
		expect(o.icon).toBe("wi-day-windy");
	});

	it("adds wind to a rainy outlook, in km/h for metric", () => {
		const o = Outlook.summarize(hours(8, 12, () => ({ code: 81, pop: 70, gust: 30 })), morning, { units: "metric" });
		expect(o.detail).toContain("gusts to 48 km/h");
	});

	it("puts storms ahead of rain, and talks about tomorrow at night", () => {
		const evening = new Date(2026, 11, 21, 22, 5);
		const list = hours(22, 12, (h, i) => (i === 9 ? { code: 95, pop: 65 } : i === 8 ? { code: 61, pop: 50 } : {}));
		const o = Outlook.summarize(list, evening);
		expect(o.kind).toBe("storm");
		expect(o.headline).toBe("Storms likely tomorrow morning");
	});

	it("uses a 24-hour clock when the screen does", () => {
		const o = Outlook.summarize(hours(8, 12, (h) => (h === 15 ? { code: 61, pop: 70 } : {})), morning, { timeFormat: 24 });
		expect(o.detail).toBe("70% chance around 15:00");
	});

	it("leaves out past hours and has nothing to say with no forecast", () => {
		expect(Outlook.summarize([], morning)).toBeNull();
		expect(Outlook.summarize([{ t: at(3), code: 61, pop: 90 }], morning)).toBeNull();
	});

	it("reads Open-Meteo's hourly answer", () => {
		const list = Outlook.fromOpenMeteo({ hourly: { time: [1766300400], weather_code: [61], precipitation_probability: [70], cloud_cover: [90], wind_speed_10m: [5], wind_gusts_10m: [12], is_day: [1] } });
		expect(list).toEqual([{ t: 1766300400000, code: 61, pop: 70, cloud: 90, wind: 5, gust: 12, day: 1 }]);
		expect(Outlook.fromOpenMeteo({})).toEqual([]);
	});
});
