import { describe, expect, it } from "vitest";

import Rules from "../../../../modules/MMM-PhotoArt/rules";

// Saturday 19 December 2026
const at = (h, m = 0, day = 19) => new Date(2026, 11, day, h, m);

describe("MMM-PhotoArt photo time rules", () => {
	it("cleans what the app sends", () => {
		const rules = Rules.clean({ schedules: [{ days: [5, 1, 1, 9], from: "09:00", to: "15:00" }, { from: "bad", to: "10:00" }], idle: { enabled: 1, minutes: 900 } });
		expect(rules).toEqual({ schedules: [{ days: [1, 5], from: "09:00", to: "15:00" }], idle: { enabled: true, minutes: 240 }, wake: { enabled: true, minutes: 5 }, blurBorders: true });
		expect(Rules.clean({ blurBorders: false }).blurBorders).toBe(false);
	});

	it("follows the days, including windows past midnight", () => {
		const weekdays = { days: [1, 2, 3, 4, 5], from: "09:00", to: "15:00" };
		expect(Rules.inSchedule(weekdays, at(10, 0, 21))).toBe(true); // Monday
		expect(Rules.inSchedule(weekdays, at(10))).toBe(false); // Saturday
		const friNight = { days: [5], from: "22:00", to: "02:00" };
		expect(Rules.inSchedule(friNight, at(23, 0, 18))).toBe(true); // Friday 11 pm
		expect(Rules.inSchedule(friNight, at(1))).toBe(true); // Saturday 1 am, still Friday's window
		expect(Rules.inSchedule(friNight, at(23))).toBe(false); // Saturday 11 pm
	});

	it("turns photos on when nobody's around, and motion brings the calendar back", () => {
		const rules = Rules.clean({ schedules: [{ days: [6], from: "08:00", to: "12:00" }], idle: { enabled: true, minutes: 15 }, wake: { enabled: true, minutes: 5 } });
		const now = at(10);
		expect(Rules.decide(rules, { sensorSeen: false }, now)).toEqual({ art: true, reason: "schedule" });
		expect(Rules.decide(rules, { sensorSeen: true, lastMotion: now - 2 * 60000 }, now)).toEqual({ art: false, reason: "motion" });
		const later = at(14);
		expect(Rules.decide(rules, { sensorSeen: true, lastMotion: later - 10 * 60000 }, later)).toEqual({ art: false, reason: "" });
		expect(Rules.decide(rules, { sensorSeen: true, lastMotion: later - 20 * 60000 }, later)).toEqual({ art: true, reason: "idle" });
		// Without a sensor, "nobody's around" waits.
		expect(Rules.decide(rules, { sensorSeen: false }, later)).toEqual({ art: false, reason: "" });
	});
});
