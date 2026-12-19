const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

const MAX_TEXT = 280;
const MAX_NAME = 40;

/**
 * Keeps the message board's messages and the display mode, saved to a JSON
 * file so they survive a restart of the Pi.
 */
class MessageStore {

	/**
	 * @param {string} file Path of the JSON file to save to.
	 * @param {object} options { maxMessages, defaultHours }
	 */
	constructor (file, options = {}) {
		this.file = file;
		this.maxMessages = options.maxMessages || 20;
		this.defaultHours = options.defaultHours || 24;
		this.messages = [];
		this.mode = "calendar";
		this.load();
	}

	load () {
		try {
			const data = JSON.parse(fs.readFileSync(this.file, "utf8"));
			this.messages = Array.isArray(data.messages) ? data.messages : [];
			this.mode = data.mode === "art" ? "art" : "calendar";
		} catch {
			this.messages = [];
		}
		this.prune();
	}

	save () {
		fs.mkdirSync(path.dirname(this.file), { recursive: true });
		const tmp = `${this.file}.tmp`;
		fs.writeFileSync(tmp, JSON.stringify({ messages: this.messages, mode: this.mode }, null, 2));
		fs.renameSync(tmp, this.file);
	}

	/**
	 * Drop expired messages.
	 * @param {number} now Current time in ms.
	 * @returns {boolean} true when something was removed.
	 */
	prune (now = Date.now()) {
		const before = this.messages.length;
		this.messages = this.messages.filter((m) => !m.expiresAt || m.expiresAt > now);
		return this.messages.length !== before;
	}

	/**
	 * Messages that are still showing, newest first.
	 * @param {number} now Current time in ms.
	 * @returns {object[]} The messages.
	 */
	list (now = Date.now()) {
		this.prune(now);
		return [...this.messages].sort((a, b) => b.createdAt - a.createdAt);
	}

	/**
	 * Add a message after checking it.
	 * @param {object} input { text, from, to, hours }
	 * @param {number} now Current time in ms.
	 * @returns {object} The stored message.
	 */
	add (input, now = Date.now()) {
		const text = String(input?.text ?? "").trim();
		if (!text) throw new Error("Please write a message.");
		if (text.length > MAX_TEXT) throw new Error(`Messages can be up to ${MAX_TEXT} characters.`);

		let hours = Number(input.hours ?? this.defaultHours);
		if (!Number.isFinite(hours) || hours < 0) hours = this.defaultHours;
		hours = Math.min(hours, 24 * 30);

		const message = {
			id: crypto.randomUUID(),
			text,
			from: String(input.from ?? "").trim().slice(0, MAX_NAME),
			to: String(input.to ?? "").trim().slice(0, MAX_NAME),
			createdAt: now,
			// 0 hours means "until someone removes it"
			expiresAt: hours === 0 ? null : now + hours * 3600 * 1000
		};
		this.messages.push(message);
		const sorted = this.list(now);
		this.messages = sorted.slice(0, this.maxMessages);
		this.save();
		return message;
	}

	/**
	 * @param {string} id Message id.
	 * @returns {boolean} true when it was found and removed.
	 */
	remove (id) {
		const before = this.messages.length;
		this.messages = this.messages.filter((m) => m.id !== id);
		if (this.messages.length === before) return false;
		this.save();
		return true;
	}

	/**
	 * @param {string} mode "calendar" or "art".
	 */
	setMode (mode) {
		if (mode !== "calendar" && mode !== "art") throw new Error("Mode must be calendar or art.");
		this.mode = mode;
		this.save();
	}
}

module.exports = MessageStore;
