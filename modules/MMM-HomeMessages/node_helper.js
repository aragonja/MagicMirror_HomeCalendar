const path = require("node:path");
const crypto = require("node:crypto");
const os = require("node:os");
const express = require("express");
const Log = require("logger");
const NodeHelper = require("node_helper");
const MessageStore = require("./messagestore");
const CalendarStore = require("./calendarstore");
const ThemeStore = require("./themestore");
const qrcode = require("./vendor/qrcode");

/**
 * Hosts the phone page and its small API:
 *   GET    /MMM-HomeMessages/              the page to send messages from
 *   GET    /MMM-HomeMessages/api/state     messages, mode, people, and whether the screen is showing
 *   POST   /MMM-HomeMessages/api/messages  { text, from, to, hours }
 *   DELETE /MMM-HomeMessages/api/messages/:id
 *   POST   /MMM-HomeMessages/api/mode      { mode: "calendar" | "art" }
 *   POST   /MMM-HomeMessages/api/calendars { name, url, color }
 *   PATCH  /MMM-HomeMessages/api/calendars/:id { name, color }
 *   DELETE /MMM-HomeMessages/api/calendars/:id
 *   PUT    /MMM-HomeMessages/api/theme     { preset, accent, accent2, bgColor, background, photo, dim, glass, font, textSize, qrEvery, qrFor, reset }
 *   POST   /MMM-HomeMessages/api/backgrounds   a JPEG, PNG or WebP picture as the body; becomes the background
 *   DELETE /MMM-HomeMessages/api/backgrounds/:name
 *   POST   /MMM-HomeMessages/api/reload    reloads the screen
 *   POST   /MMM-HomeMessages/api/pair/show { seconds } shows the "scan to open the app" code on the screen
 * Background pictures are served from /MMM-HomeMessages/backgrounds/.
 * GET /MMM-HomeMessages/pair and /MMM-HomeMessages/pair.svg give the app's address and its QR code.
 * /control redirects to the control app.
 * Only devices allowed by `ipWhitelist` in config.js can reach these.
 */
module.exports = NodeHelper.create({
	start () {
		this.config = { pin: "", people: [], maxMessages: 20, defaultHours: 24, appUrl: "" };
		this.startedAt = Date.now();
		this.screen = { seenAt: 0, hidden: false };
		this.store = new MessageStore(path.join(this.path, "data", "messages.json"), this.config);
		this.calendars = new CalendarStore(path.join(this.path, "data", "calendars.json"));
		this.theme = new ThemeStore(path.join(this.path, "data", "theme.json"), path.join(this.path, "data", "backgrounds"));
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
		if (notification === "HM_ALIVE" || notification === "HM_CONFIG") {
			this.screen = { seenAt: Date.now(), hidden: notification === "HM_ALIVE" && Boolean(payload?.hidden) };
		}
		if (notification === "HM_CONFIG") {
			this.config = { ...this.config, ...payload };
			this.store.maxMessages = this.config.maxMessages;
			this.store.defaultHours = this.config.defaultHours;
			this.broadcast();
		}
	},

	/**
	 * Whether the wall screen is showing: its page checks in once a minute.
	 * Nothing for 2.5 minutes means the browser closed, crashed or lost its connection.
	 * @returns {{ok: boolean, starting: boolean, hidden: boolean, secondsAgo: number|null}} Screen status.
	 */
	screenStatus () {
		const secondsAgo = this.screen.seenAt ? Math.round((Date.now() - this.screen.seenAt) / 1000) : null;
		const starting = secondsAgo === null && Date.now() - this.startedAt < 3 * 60 * 1000;
		const ok = secondsAgo !== null && secondsAgo < 150 && !this.screen.hidden;
		return { ok: ok || starting, starting, hidden: this.screen.hidden, secondsAgo };
	},

	broadcast () {
		this.sendSocketNotification("HM_STATE", { messages: this.store.list(), mode: this.store.mode, calendars: this.calendars.calendars, theme: this.theme.theme });
	},

	/**
	 * Addresses phones can open the app at: appUrl from config.js first
	 * (e.g. a Tailscale https address), then this Pi's addresses on the home network.
	 * @returns {string[]} URLs.
	 */
	appUrls () {
		const port = global.config?.port || 8080;
		const urls = [];
		if (this.config.appUrl) urls.push(String(this.config.appUrl).replace(/\/+$/, ""));
		for (const list of Object.values(os.networkInterfaces())) {
			for (const net of list || []) {
				if (net.family !== "IPv4" || net.internal) continue;
				// Tailscale (100.64.0.0/10) last: it only works on phones with Tailscale on.
				const tailscale = (/^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./).test(net.address);
				const url = `http://${net.address}:${port}/control`;
				if (tailscale) urls.push(url);
				else urls.splice(this.config.appUrl ? 1 : 0, 0, url);
			}
		}
		return [...new Set(urls)];
	},

	/**
	 * A QR code for a URL, as SVG.
	 * @param {string} url What the code opens.
	 * @returns {string} SVG markup.
	 */
	qrSvg (url) {
		const code = qrcode(0, "M");
		code.addData(url);
		code.make();
		return code.createSvgTag({ cellSize: 8, margin: 2, scalable: true });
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
				calendars: this.calendars.listPublic(),
				theme: this.theme.theme,
				presets: ThemeStore.presets,
				backgrounds: this.theme.photos(),
				screen: this.screenStatus()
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

		router.put("/theme", (req, res) => {
			try {
				const theme = this.theme.update(req.body || {});
				this.broadcast();
				res.json({ theme });
			} catch (error) {
				res.status(400).json({ error: error.message });
			}
		});

		router.post("/backgrounds", express.raw({ type: () => true, limit: "15mb" }), (req, res) => {
			try {
				const name = this.theme.addPhoto(req.body);
				this.broadcast();
				res.status(201).json({ name, theme: this.theme.theme, backgrounds: this.theme.photos() });
			} catch (error) {
				res.status(400).json({ error: error.message });
			}
		});

		router.delete("/backgrounds/:name", (req, res) => {
			if (!this.theme.removePhoto(req.params.name)) return res.status(404).json({ error: "Picture not found." });
			this.broadcast();
			res.status(204).end();
		});

		router.post("/pair/show", (req, res) => {
			const seconds = Math.min(600, Math.max(10, Number(req.body?.seconds) || 120));
			this.sendSocketNotification("HM_PAIR", { url: this.appUrls()[0] || "", seconds });
			res.status(204).end();
		});

		router.post("/reload", (req, res) => {
			this.sendSocketNotification("HM_RELOAD", {});
			res.status(204).end();
		});

		this.expressApp.use(`/${this.name}/api`, router);
		this.expressApp.use(`/${this.name}/backgrounds`, express.static(this.theme.photoDir, { maxAge: "7d" }));
		this.expressApp.get("/control", (req, res) => {
			const query = req.originalUrl.indexOf("?");
			res.redirect(`/${this.name}/${query === -1 ? "" : req.originalUrl.slice(query)}`);
		});
		this.expressApp.get(`/${this.name}/pair`, (req, res) => res.json({ urls: this.appUrls() }));
		this.expressApp.get(`/${this.name}/pair.svg`, (req, res) => {
			const url = String(req.query.url || this.appUrls()[0] || "");
			if (!(/^https?:\/\/[^\s]{1,200}$/).test(url)) return res.status(400).end();
			res.type("image/svg+xml").set("Cache-Control", "no-store").send(this.qrSvg(url));
		});
	}
});
