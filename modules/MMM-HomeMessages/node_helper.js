const path = require("node:path");
const crypto = require("node:crypto");
const express = require("express");
const Log = require("logger");
const NodeHelper = require("node_helper");
const MessageStore = require("./messagestore");
const CalendarStore = require("./calendarstore");

/**
 * Hosts the phone page and its small API:
 *   GET    /MMM-HomeMessages/              the page to send messages from
 *   GET    /MMM-HomeMessages/api/state     messages, mode and people
 *   POST   /MMM-HomeMessages/api/messages  { text, from, to, hours }
 *   DELETE /MMM-HomeMessages/api/messages/:id
 *   POST   /MMM-HomeMessages/api/mode      { mode: "calendar" | "art" }
 *   POST   /MMM-HomeMessages/api/calendars { name, url, color }
 *   PATCH  /MMM-HomeMessages/api/calendars/:id { name, color }
 *   DELETE /MMM-HomeMessages/api/calendars/:id
 *   POST   /MMM-HomeMessages/api/reload    reloads the screen
 * /control redirects to the control app.
 * Only devices allowed by `ipWhitelist` in config.js can reach these.
 */
module.exports = NodeHelper.create({
	start () {
		this.config = { pin: "", people: [], maxMessages: 20, defaultHours: 24 };
		this.store = new MessageStore(path.join(this.path, "data", "messages.json"), this.config);
		this.calendars = new CalendarStore(path.join(this.path, "data", "calendars.json"));
		if (this.calendars.removedOnLoad) Log.warn(`Removed calendars with links the screen can't read: ${this.calendars.removedOnLoad.join(", ")}`);
		this.registerRoutes();
		// Drop expired messages every minute and tell the screen.
		this.timer = setInterval(() => {
			if (this.store.prune()) {
				this.store.save();
				this.broadcast();
			}
		}, 60 * 1000);
	},

	stop () {
		clearInterval(this.timer);
	},

	socketNotificationReceived (notification, payload) {
		if (notification === "HM_CONFIG") {
			this.config = { ...this.config, ...payload };
			this.store.maxMessages = this.config.maxMessages;
			this.store.defaultHours = this.config.defaultHours;
			this.broadcast();
		}
	},

	broadcast () {
		this.sendSocketNotification("HM_STATE", { messages: this.store.list(), mode: this.store.mode, calendars: this.calendars.calendars });
	},

	/**
	 * Compare the PIN sent by the phone with the configured one.
	 * @param {object} req Express request.
	 * @returns {boolean} true when no PIN is set or it matches.
	 */
	pinOk (req) {
		const pin = String(this.config.pin || "");
		if (!pin) return true;
		const given = Buffer.from(String(req.get("x-home-pin") || ""));
		const wanted = Buffer.from(pin);
		return given.length === wanted.length && crypto.timingSafeEqual(given, wanted);
	},

	registerRoutes () {
		const router = express.Router();
		router.use(express.json({ limit: "8kb" }));
		router.use((req, res, next) => {
			if (!this.pinOk(req)) return res.status(401).json({ error: "Wrong PIN." });
			next();
		});

		router.get("/state", (req, res) => {
			res.json({
				messages: this.store.list(),
				mode: this.store.mode,
				people: this.config.people || [],
				calendars: this.calendars.listPublic()
			});
		});

		router.post("/messages", (req, res) => {
			try {
				const message = this.store.add(req.body);
				this.broadcast();
				Log.info(`New message${message.to ? ` for ${message.to}` : ""}`);
				res.status(201).json(message);
			} catch (error) {
				res.status(400).json({ error: error.message });
			}
		});

		router.delete("/messages/:id", (req, res) => {
			if (!this.store.remove(req.params.id)) return res.status(404).json({ error: "Message not found." });
			this.broadcast();
			res.status(204).end();
		});

		router.post("/mode", (req, res) => {
			try {
				this.store.setMode(req.body?.mode);
				this.broadcast();
				res.json({ mode: this.store.mode });
			} catch (error) {
				res.status(400).json({ error: error.message });
			}
		});

		router.post("/calendars", async (req, res) => {
			try {
				const url = CalendarStore.normalizeUrl(req.body?.url);
				await CalendarStore.verify(url);
				const calendar = this.calendars.add({ ...req.body, url });
				this.broadcast();
				Log.info(`Calendar added: ${calendar.name}`);
				res.status(201).json({ id: calendar.id });
			} catch (error) {
				res.status(400).json({ error: error.message });
			}
		});

		router.patch("/calendars/:id", (req, res) => {
			if (!this.calendars.update(req.params.id, req.body)) return res.status(404).json({ error: "Calendar not found." });
			this.broadcast();
			res.status(204).end();
		});

		router.delete("/calendars/:id", (req, res) => {
			if (!this.calendars.remove(req.params.id)) return res.status(404).json({ error: "Calendar not found." });
			this.broadcast();
			res.status(204).end();
		});

		router.post("/reload", (req, res) => {
			this.sendSocketNotification("HM_RELOAD", {});
			res.status(204).end();
		});

		this.expressApp.use(`/${this.name}/api`, router);
		this.expressApp.get("/control", (req, res) => res.redirect(`/${this.name}/`));
	}
});
