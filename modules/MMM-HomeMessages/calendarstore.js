const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

const COLORS = ["#7aa2f7", "#f6c177", "#9ccfd8", "#eb6f92", "#a6e3a1", "#c4a7e7", "#fab387"];

/**
 * Calendars added from the control app, saved to a JSON file.
 * Each one is { id, name, url, color, symbol }.
 */
class CalendarStore {

	/**
	 * @param {string} file Path of the JSON file to save to.
	 */
	constructor (file) {
		this.file = file;
		this.calendars = [];
		try {
			const data = JSON.parse(fs.readFileSync(this.file, "utf8"));
			if (Array.isArray(data.calendars)) this.calendars = data.calendars;
		} catch {
			this.calendars = [];
		}
		// Drop links saved before they were checked, such as Google "embed" pages.
		const valid = this.calendars.filter((c) => {
			try {
				CalendarStore.normalizeUrl(c.url);
				return true;
			} catch {
				return false;
			}
		});
		if (valid.length !== this.calendars.length) {
			this.removedOnLoad = this.calendars.filter((c) => !valid.includes(c)).map((c) => c.name);
			this.calendars = valid;
			this.save();
		}
	}

	save () {
		fs.mkdirSync(path.dirname(this.file), { recursive: true });
		const tmp = `${this.file}.tmp`;
		fs.writeFileSync(tmp, JSON.stringify({ calendars: this.calendars }, null, 2));
		fs.renameSync(tmp, this.file);
	}

	/**
	 * Clean up a calendar link people paste in.
	 * @param {string} raw The pasted link.
	 * @returns {string} An https or http link.
	 */
	static normalizeUrl (raw) {
		let url = String(raw ?? "").trim();
		if ((/^webcals?:\/\//i).test(url)) url = url.replace(/^webcals?:\/\//i, "https://");
		let parsed;
		try {
			parsed = new URL(url);
		} catch {
			throw new Error("That doesn't look like a calendar link.");
		}
		if (parsed.protocol !== "https:" && parsed.protocol !== "http:") throw new Error("Calendar links start with https:// or webcal://");
		CalendarStore.checkKnownServices(parsed);
		return parsed.toString();
	}

	/**
	 * Catch links to Google or iCloud web pages, which the screen can't read,
	 * and say which link to use instead.
	 * @param {URL} parsed The link.
	 */
	static checkKnownServices (parsed) {
		const host = parsed.hostname.toLowerCase();
		if (host.endsWith("google.com") && !((/^\/calendar\/ical\/.+\.ics$/i).test(parsed.pathname))) {
			throw new Error(
				"That's a Google Calendar web link, which the screen can't read. In Google Calendar go to Settings, pick the calendar, then Integrate calendar, and copy \"Secret address in iCal format\" (it ends in basic.ics)."
			);
		}
		if (host.endsWith("icloud.com") && !(host.endsWith("caldav.icloud.com") && parsed.pathname.includes("/published/"))) {
			throw new Error(
				"That's an iCloud web link, which the screen can't read. On your iPhone open Calendar, tap Calendars, tap the (i) next to the calendar, turn on Public Calendar, then use Share Link (it starts with webcal://)."
			);
		}
	}

	/**
	 * Download the start of a calendar link to make sure it really is a calendar.
	 * @param {string} url A normalized calendar link.
	 * @param {typeof fetch} fetchImpl fetch, swappable for tests.
	 */
	static async verify (url, fetchImpl = fetch) {
		let res;
		try {
			res = await fetchImpl(url, { headers: { Accept: "text/calendar, */*" }, redirect: "follow", signal: AbortSignal.timeout(15000) });
		} catch {
			throw new Error("Couldn't reach that link. Check that the screen is connected to the internet and try again.");
		}
		if (res.status === 401 || res.status === 403) {
			throw new Error(CalendarStore.source(url) === "google"
				? "Google says this calendar is private. Use the \"Secret address in iCal format\" link from the calendar's settings."
				: "That calendar needs a sign-in, so the screen can't read it. Use a public or secret share link instead.");
		}
		if (res.status === 404) throw new Error("There's no calendar at that link. Copy it again and paste the whole thing.");
		if (!res.ok) throw new Error(`The calendar's server answered with an error (${res.status}). Try again in a minute.`);
		const text = await res.text();
		if (!text.includes("BEGIN:VCALENDAR")) {
			throw new Error("That link opens a web page, not a calendar. Calendar links usually end in .ics or start with webcal://.");
		}
	}

	/**
	 * @param {string} url A calendar link.
	 * @returns {string} "google", "icloud" or "other".
	 */
	static source (url) {
		const host = new URL(url).hostname;
		if (host.endsWith("google.com")) return "google";
		if (host.endsWith("icloud.com")) return "icloud";
		return "other";
	}

	/**
	 * Calendars without their secret links, for the control app.
	 * @returns {object[]} The calendars.
	 */
	listPublic () {
		return this.calendars.map(({ id, name, color, url }) => ({ id, name, color, source: CalendarStore.source(url) }));
	}

	/**
	 * @param {object} input { name, url, color }
	 * @returns {object} The stored calendar.
	 */
	add (input) {
		const url = CalendarStore.normalizeUrl(input?.url);
		if (this.calendars.some((c) => c.url === url)) throw new Error("That calendar is already on the screen.");
		const name = String(input.name ?? "").trim().slice(0, 40) || "Calendar";
		const source = CalendarStore.source(url);
		const color = (/^#[0-9a-f]{6}$/i).test(input.color) ? input.color : COLORS[this.calendars.length % COLORS.length];
		const calendar = {
			id: crypto.randomUUID(),
			name,
			url,
			color,
			symbol: source === "icloud" ? "cloud" : source === "google" ? "calendar" : "calendar-days"
		};
		this.calendars.push(calendar);
		this.save();
		return calendar;
	}

	/**
	 * @param {string} id Calendar id.
	 * @param {object} changes { name, color }
	 * @returns {object|null} The changed calendar, or null when not found.
	 */
	update (id, changes) {
		const calendar = this.calendars.find((c) => c.id === id);
		if (!calendar) return null;
		if (typeof changes?.name === "string" && changes.name.trim()) calendar.name = changes.name.trim().slice(0, 40);
		if ((/^#[0-9a-f]{6}$/i).test(changes?.color)) calendar.color = changes.color;
		this.save();
		return calendar;
	}

	/**
	 * @param {string} id Calendar id.
	 * @returns {boolean} true when it was removed.
	 */
	remove (id) {
		const before = this.calendars.length;
		this.calendars = this.calendars.filter((c) => c.id !== id);
		if (this.calendars.length === before) return false;
		this.save();
		return true;
	}
}

module.exports = CalendarStore;
