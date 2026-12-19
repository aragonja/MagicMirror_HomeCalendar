const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

const MAX_ITEMS = 80;
const MAX_TEXT = 60;
const MAX_BIRTHDAYS = 60;
const MAX_TRIPS = 3;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

const NIGHT_DEFAULTS = { enabled: false, start: "22:00", end: "06:30", style: "dim", dim: 70 };
const COMMUTE_DEFAULTS = { home: null, trips: [], days: "weekdays", start: "06:00", end: "09:30" };

/**
 * The grocery list, birthdays, night mode and commute settings,
 * saved to one JSON file so they survive a restart of the Pi.
 */
class ExtrasStore {

	/**
	 * @param {string} file Path of the JSON file.
	 */
	constructor (file) {
		this.file = file;
		this.groceries = [];
		this.birthdays = [];
		this.night = { ...NIGHT_DEFAULTS };
		this.commute = { ...COMMUTE_DEFAULTS };
		try {
			const data = JSON.parse(fs.readFileSync(file, "utf8"));
			this.groceries = Array.isArray(data.groceries) ? data.groceries : [];
			this.birthdays = Array.isArray(data.birthdays) ? data.birthdays : [];
			this.night = ExtrasStore.cleanNight({ ...NIGHT_DEFAULTS, ...data.night });
			this.commute = { ...COMMUTE_DEFAULTS, ...data.commute };
		} catch {
			// first run
		}
	}

	save () {
		fs.mkdirSync(path.dirname(this.file), { recursive: true });
		const tmp = `${this.file}.tmp`;
		const { groceries, birthdays, night, commute } = this;
		fs.writeFileSync(tmp, JSON.stringify({ groceries, birthdays, night, commute }, null, 2));
		fs.renameSync(tmp, this.file);
	}

	static text (value, max, what) {
		const text = String(value ?? "").replace(/\s+/g, " ").trim();
		if (!text) throw new Error(`Please write ${what}.`);
		return text.slice(0, max);
	}

	// ---------- Groceries ----------

	/**
	 * @param {object} input { text, by }
	 * @returns {object} The new item, or the existing one if it's already on the list.
	 */
	addGrocery (input) {
		const text = ExtrasStore.text(input?.text, MAX_TEXT, "what to buy");
		const same = this.groceries.find((g) => !g.done && g.text.toLowerCase() === text.toLowerCase());
		if (same) return same;
		if (this.groceries.length >= MAX_ITEMS) throw new Error("The list is full. Clear the checked items first.");
		const item = { id: crypto.randomUUID(), text, done: false, by: String(input.by ?? "").trim().slice(0, 40), createdAt: Date.now() };
		this.groceries.push(item);
		this.save();
		return item;
	}

	/**
	 * @param {string} id Item id.
	 * @param {boolean} done Checked off or not.
	 * @returns {boolean} true when found.
	 */
	checkGrocery (id, done) {
		const item = this.groceries.find((g) => g.id === id);
		if (!item) return false;
		item.done = Boolean(done);
		this.save();
		return true;
	}

	removeGrocery (id) {
		const before = this.groceries.length;
		this.groceries = this.groceries.filter((g) => g.id !== id);
		if (before === this.groceries.length) return false;
		this.save();
		return true;
	}

	clearChecked () {
		this.groceries = this.groceries.filter((g) => !g.done);
		this.save();
	}

	// ---------- Birthdays ----------

	/**
	 * @param {object} input { name, month, day, year, message }
	 * @returns {object} The saved birthday.
	 */
	addBirthday (input) {
		const name = ExtrasStore.text(input?.name, 40, "a name");
		const month = Number(input.month);
		const day = Number(input.day);
		const days = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
		if (!Number.isInteger(month) || month < 1 || month > 12 || !Number.isInteger(day) || day < 1 || day > days[month - 1]) {
			throw new Error("Please pick a date.");
		}
		let year = input.year === undefined || input.year === null || input.year === "" ? null : Number(input.year);
		if (year !== null && (!Number.isInteger(year) || year < 1900 || year > new Date().getFullYear())) year = null;
		if (this.birthdays.length >= MAX_BIRTHDAYS) throw new Error("That's a lot of birthdays! Remove one first.");
		const birthday = { id: crypto.randomUUID(), name, month, day, year, message: String(input.message ?? "").trim().slice(0, 140) };
		this.birthdays.push(birthday);
		this.save();
		return birthday;
	}

	removeBirthday (id) {
		const before = this.birthdays.length;
		this.birthdays = this.birthdays.filter((b) => b.id !== id);
		if (before === this.birthdays.length) return false;
		this.save();
		return true;
	}

	/**
	 * Birthdays coming up, soonest first.
	 * @param {Date} now Today.
	 * @param {number} withinDays How far ahead to look.
	 * @returns {object[]} Birthdays with { date: "YYYY-MM-DD", inDays, turns }.
	 */
	upcomingBirthdays (now = new Date(), withinDays = 14) {
		const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
		const out = [];
		for (const b of this.birthdays) {
			for (const y of [today.getFullYear(), today.getFullYear() + 1]) {
				const leap = new Date(y, 1, 29).getMonth() === 1;
				const day = b.month === 2 && b.day === 29 && !leap ? 28 : b.day;
				const date = new Date(y, b.month - 1, day);
				const inDays = Math.round((date - today) / 86400000);
				if (inDays < 0) continue;
				if (inDays <= withinDays) {
					const pad = (n) => String(n).padStart(2, "0");
					out.push({ ...b, date: `${y}-${pad(b.month)}-${pad(day)}`, inDays, turns: b.year ? y - b.year : null });
				}
				break;
			}
		}
		return out.sort((a, b) => a.inDays - b.inDays || a.name.localeCompare(b.name));
	}

	// ---------- Night mode ----------

	static cleanNight (input) {
		const night = { ...NIGHT_DEFAULTS };
		night.enabled = Boolean(input.enabled);
		if (TIME.test(input.start)) night.start = input.start;
		if (TIME.test(input.end)) night.end = input.end;
		if (["dim", "photos", "sleep"].includes(input.style)) night.style = input.style;
		const dim = Math.round(Number(input.dim));
		night.dim = Number.isFinite(dim) ? Math.min(95, Math.max(10, dim)) : NIGHT_DEFAULTS.dim;
		return night;
	}

	setNight (input = {}) {
		this.night = ExtrasStore.cleanNight({ ...this.night, ...input });
		this.save();
		return this.night;
	}

	// ---------- Commute ----------

	/**
	 * Save commute settings. Addresses must already be looked up into places
	 * ({ address, label, lat, lon }) by the caller.
	 * @param {object} input { home, trips: [{ name, place }], days, start, end }
	 * @returns {object} The settings.
	 */
	setCommute (input = {}) {
		const next = { ...this.commute };
		if (input.home !== undefined) next.home = input.home;
		if (input.trips !== undefined) {
			next.trips = input.trips.slice(0, MAX_TRIPS).map((t) => ({ name: ExtrasStore.text(t.name, 30, "a name for each place"), place: t.place }));
		}
		if (["weekdays", "everyday"].includes(input.days)) next.days = input.days;
		if (TIME.test(input.start ?? "")) next.start = input.start;
		if (TIME.test(input.end ?? "")) next.end = input.end;
		this.commute = next;
		this.save();
		return next;
	}

	/**
	 * Whether `now` is inside a window like 22:00-06:30 (which can cross midnight).
	 * @param {string} start "HH:MM"
	 * @param {string} end "HH:MM"
	 * @param {Date} now The time to check.
	 * @returns {boolean} true when inside.
	 */
	static inWindow (start, end, now = new Date()) {
		const toMin = (hhmm) => {
			const [h, m] = hhmm.split(":").map(Number);
			return h * 60 + m;
		};
		const t = now.getHours() * 60 + now.getMinutes();
		const a = toMin(start);
		const b = toMin(end);
		if (a === b) return false;
		return a < b ? t >= a && t < b : t >= a || t < b;
	}

	commuteActive (now = new Date()) {
		const c = this.commute;
		if (!c.home || c.trips.length === 0) return false;
		if (c.days === "weekdays" && (now.getDay() === 0 || now.getDay() === 6)) return false;
		return ExtrasStore.inWindow(c.start, c.end, now);
	}
}

module.exports = ExtrasStore;
