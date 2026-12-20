/*
 * When photo art turns on by itself: on a schedule, and (with a motion
 * sensor) when nobody has been around for a while. Motion can also bring the
 * calendar back for a few minutes during a scheduled photo time.
 * Shared by the screen (MMM-PhotoArt.js) and the Pi (node_helper.js).
 */
(function (root, factory) {
	if (typeof module === "object" && module.exports) module.exports = factory();
	else root.PhotoArtRules = factory();
}(typeof self === "undefined" ? globalThis : self, () => {
	const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
	const DEFAULTS = {
		schedules: [], // [{ days: [1,2,3,4,5], from: "09:00", to: "15:00" }]
		idle: { enabled: false, minutes: 15 }, // photos after this long with no motion (needs a sensor)
		wake: { enabled: true, minutes: 5 }, // motion shows the calendar for this long, even in photo time
		blurBorders: true // photos that don't fit the screen get a soft, blurred border instead of being cropped
	};

	const toMin = (hhmm) => {
		const [h, m] = String(hhmm).split(":").map(Number);
		return h * 60 + (m || 0);
	};

	const clamp = (value, min, max, fallback) => {
		const n = Math.round(Number(value));
		return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
	};

	/**
	 * Check and fix saved rules.
	 * @param {object} input Rules from the app or the file.
	 * @returns {object} Clean rules.
	 */
	const clean = (input = {}) => {
		const schedules = (Array.isArray(input.schedules) ? input.schedules : [])
			.filter((s) => TIME.test(s?.from) && TIME.test(s?.to) && s.from !== s.to)
			.slice(0, 10)
			.map((s) => {
				const days = [...new Set((Array.isArray(s.days) ? s.days : [0, 1, 2, 3, 4, 5, 6]).map(Number))].filter((d) => Number.isInteger(d) && d >= 0 && d <= 6).sort();
				return { days: days.length ? days : [0, 1, 2, 3, 4, 5, 6], from: s.from, to: s.to };
			});
		return {
			schedules,
			idle: { enabled: Boolean(input.idle?.enabled), minutes: clamp(input.idle?.minutes, 1, 240, DEFAULTS.idle.minutes) },
			wake: { enabled: input.wake?.enabled === undefined ? DEFAULTS.wake.enabled : Boolean(input.wake.enabled), minutes: clamp(input.wake?.minutes, 1, 60, DEFAULTS.wake.minutes) },
			blurBorders: input.blurBorders === undefined ? DEFAULTS.blurBorders : Boolean(input.blurBorders)
		};
	};

	/**
	 * Whether a schedule covers `now`. A window past midnight (22:00-02:00)
	 * belongs to the day it starts on.
	 * @param {object} s { days, from, to }
	 * @param {Date} now The time.
	 * @returns {boolean} true when inside.
	 */
	const inSchedule = (s, now) => {
		const t = now.getHours() * 60 + now.getMinutes();
		const a = toMin(s.from);
		const b = toMin(s.to);
		const today = now.getDay();
		const days = s.days || [0, 1, 2, 3, 4, 5, 6];
		if (a < b) return days.includes(today) && t >= a && t < b;
		if (t >= a) return days.includes(today);
		return t < b && days.includes((today + 6) % 7);
	};

	/**
	 * Should photo art be on by itself right now, and why?
	 * @param {object} rules Clean rules.
	 * @param {object} motion { lastMotion: ms or 0, sensorSeen: boolean }
	 * @param {Date} now The time.
	 * @returns {{ art: boolean, reason: string }} The answer.
	 */
	const decide = (rules, motion = {}, now = new Date()) => {
		const since = motion.lastMotion ? (now.getTime() - motion.lastMotion) / 60000 : Infinity;
		const scheduled = rules.schedules.some((s) => inSchedule(s, now));
		const idle = rules.idle.enabled && motion.sensorSeen && since >= rules.idle.minutes;
		const awake = rules.wake.enabled && since < rules.wake.minutes;
		if ((scheduled || idle) && awake) return { art: false, reason: "motion" };
		if (scheduled) return { art: true, reason: "schedule" };
		if (idle) return { art: true, reason: "idle" };
		return { art: false, reason: "" };
	};

	return { DEFAULTS, clean, inSchedule, decide };
}));
