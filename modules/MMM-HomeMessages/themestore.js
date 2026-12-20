const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

/** Ready-made looks. Picking one sets its colors; everything can still be changed after. */
const PRESETS = {
	glass: { name: "Glass Night", accent: "#6ee7f9", accent2: "#b49cff", bgColor: "#05070a" },
	aurora: { name: "Aurora", accent: "#a78bfa", accent2: "#34d399", bgColor: "#07060f" },
	ember: { name: "Ember", accent: "#fbbf24", accent2: "#fb7185", bgColor: "#0c0805" },
	forest: { name: "Forest", accent: "#86efac", accent2: "#fde68a", bgColor: "#040a07" },
	rose: { name: "Rosé", accent: "#fda4af", accent2: "#c4b5fd", bgColor: "#0d0609" },
	ocean: { name: "Deep Sea", accent: "#60a5fa", accent2: "#5eead4", bgColor: "#03060d" },
	mono: { name: "Graphite", accent: "#f5f5f5", accent2: "#a3a3a3", bgColor: "#000000" }
};

const BACKGROUNDS = ["glow", "solid", "photo"];
const FONTS = ["modern", "soft", "classic"];
const MAX_PHOTOS = 12;
const HEX = /^#[0-9a-f]{6}$/i;
const QR_EVERY = [0, 15, 30, 60, 120, 240];
const QR_FOR = [10, 20, 30, 60];

const DEFAULTS = {
	preset: "glass",
	...PRESETS.glass,
	background: "glow",
	photo: "",
	dim: 45, // % darker over a background picture, so text stays readable
	glass: 60, // how strong the glass panels are, 0-100
	font: "modern",
	textSize: 100, // % of the normal size
	qrEvery: 30, // minutes between showings of the small "scan to control" code, 0 = never
	qrFor: 20 // seconds it stays each time
};
delete DEFAULTS.name;

/**
 * The screen's look (colors, background, font, sizes) and the background
 * pictures uploaded for it, saved so they survive a restart.
 */
class ThemeStore {

	/**
	 * @param {string} file JSON file for the settings.
	 * @param {string} photoDir Folder for uploaded background pictures.
	 */
	constructor (file, photoDir) {
		this.file = file;
		this.photoDir = photoDir;
		this.theme = { ...DEFAULTS };
		try {
			this.theme = ThemeStore.clean({ ...DEFAULTS, ...JSON.parse(fs.readFileSync(file, "utf8")) }, this.photos());
		} catch {
			// first run, or an unreadable file: start from the default look
		}
	}

	static get presets () {
		return PRESETS;
	}

	static get defaults () {
		return { ...DEFAULTS };
	}

	/**
	 * Check every setting and fix anything out of range.
	 * @param {object} theme Settings to check.
	 * @param {string[]} photos Background pictures that exist.
	 * @returns {object} Clean settings.
	 */
	static clean (theme, photos = []) {
		const out = {};
		const number = (value, min, max, fallback) => {
			const n = Math.round(Number(value));
			return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
		};
		out.preset = PRESETS[theme.preset] ? theme.preset : "custom";
		out.accent = HEX.test(theme.accent) ? theme.accent.toLowerCase() : DEFAULTS.accent;
		out.accent2 = HEX.test(theme.accent2) ? theme.accent2.toLowerCase() : DEFAULTS.accent2;
		out.bgColor = HEX.test(theme.bgColor) ? theme.bgColor.toLowerCase() : DEFAULTS.bgColor;
		out.background = BACKGROUNDS.includes(theme.background) ? theme.background : DEFAULTS.background;
		out.photo = photos.includes(theme.photo) ? theme.photo : "";
		if (out.background === "photo" && !out.photo) out.background = "glow";
		out.dim = number(theme.dim, 0, 85, DEFAULTS.dim);
		out.glass = number(theme.glass, 0, 100, DEFAULTS.glass);
		out.font = FONTS.includes(theme.font) ? theme.font : DEFAULTS.font;
		out.textSize = number(theme.textSize, 80, 130, DEFAULTS.textSize);
		out.qrEvery = QR_EVERY.includes(Number(theme.qrEvery)) ? Number(theme.qrEvery) : DEFAULTS.qrEvery;
		out.qrFor = QR_FOR.includes(Number(theme.qrFor)) ? Number(theme.qrFor) : DEFAULTS.qrFor;
		return out;
	}

	/**
	 * Change some settings. Picking a preset brings in its colors unless the
	 * same change sets colors too; changing a color by hand makes it "custom".
	 * @param {object} changes Settings to change.
	 * @returns {object} The new settings.
	 */
	update (changes = {}) {
		const next = { ...this.theme };
		// Going back to the original look leaves the QR code timing alone.
		if (changes.reset) Object.assign(next, DEFAULTS, { qrEvery: next.qrEvery, qrFor: next.qrFor });
		if (changes.preset && PRESETS[changes.preset]) {
			const { accent, accent2, bgColor } = PRESETS[changes.preset];
			Object.assign(next, { accent, accent2, bgColor, preset: changes.preset });
		}
		for (const key of ["accent", "accent2", "bgColor"]) {
			if (changes[key] !== undefined && changes[key] !== next[key]) {
				if (!HEX.test(changes[key])) throw new Error("Colors look like #3366ff.");
				next[key] = changes[key];
				next.preset = "custom";
			}
		}
		for (const key of ["background", "photo", "dim", "glass", "font", "textSize", "qrEvery", "qrFor"]) {
			if (changes[key] !== undefined) next[key] = changes[key];
		}
		if (changes.background === "photo" && !this.photos().includes(next.photo)) {
			throw new Error("Upload a picture first.");
		}
		this.theme = ThemeStore.clean(next, this.photos());
		this.save();
		return this.theme;
	}

	save () {
		fs.mkdirSync(path.dirname(this.file), { recursive: true });
		const tmp = `${this.file}.tmp`;
		fs.writeFileSync(tmp, JSON.stringify(this.theme, null, 2));
		fs.renameSync(tmp, this.file);
	}

	/**
	 * Uploaded background pictures, newest first.
	 * @returns {string[]} File names.
	 */
	photos () {
		try {
			return fs.readdirSync(this.photoDir)
				.filter((f) => (/^[0-9a-f-]{36}\.(jpg|png|webp)$/).test(f))
				.map((f) => ({ f, t: fs.statSync(path.join(this.photoDir, f)).mtimeMs }))
				.sort((a, b) => b.t - a.t)
				.map((x) => x.f);
		} catch {
			return [];
		}
	}

	/**
	 * Save an uploaded picture and make it the background.
	 * @param {Buffer} data The image file.
	 * @returns {string} Its file name.
	 */
	addPhoto (data) {
		if (!Buffer.isBuffer(data) || data.length === 0) throw new Error("No picture was sent.");
		const type = ThemeStore.imageType(data);
		if (!type) throw new Error("That file isn't a JPEG, PNG or WebP picture.");
		fs.mkdirSync(this.photoDir, { recursive: true });
		const name = `${crypto.randomUUID()}.${type}`;
		fs.writeFileSync(path.join(this.photoDir, name), data);
		// Keep the newest few; older uploads that aren't in use go.
		for (const old of this.photos().slice(MAX_PHOTOS)) {
			if (old !== this.theme.photo) fs.rmSync(path.join(this.photoDir, old), { force: true });
		}
		this.update({ photo: name, background: "photo" });
		return name;
	}

	/**
	 * @param {string} name File name.
	 * @returns {boolean} true when it was found and deleted.
	 */
	removePhoto (name) {
		if (!this.photos().includes(name)) return false;
		fs.rmSync(path.join(this.photoDir, name), { force: true });
		if (this.theme.photo === name) this.update({ photo: this.photos()[0] || "" });
		return true;
	}

	/**
	 * What kind of picture a file is, from its first bytes.
	 * @param {Buffer} data File contents.
	 * @returns {string|null} "jpg", "png", "webp" or null.
	 */
	static imageType (data) {
		if (data.length > 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return "jpg";
		if (data.length > 8 && data.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "png";
		if (data.length > 12 && data.toString("ascii", 0, 4) === "RIFF" && data.toString("ascii", 8, 12) === "WEBP") return "webp";
		return null;
	}
}

module.exports = ThemeStore;
