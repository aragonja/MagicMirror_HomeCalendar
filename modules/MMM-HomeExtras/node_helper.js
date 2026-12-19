const path = require("node:path");
const crypto = require("node:crypto");
const express = require("express");
const Log = require("logger");
const NodeHelper = require("node_helper");
const ExtrasStore = require("./extrasstore");
const { geocode, driveTime } = require("./commute");

/**
 * The API the control app uses for the extras (same PIN as MMM-HomeMessages):
 *   GET    /MMM-HomeExtras/api/state
 *   POST   /MMM-HomeExtras/api/groceries          { text, by }
 *   PATCH  /MMM-HomeExtras/api/groceries/:id      { done }
 *   DELETE /MMM-HomeExtras/api/groceries/:id
 *   POST   /MMM-HomeExtras/api/groceries/clear    removes checked items
 *   POST   /MMM-HomeExtras/api/birthdays          { name, month, day, year, message }
 *   DELETE /MMM-HomeExtras/api/birthdays/:id
 *   PUT    /MMM-HomeExtras/api/night              { enabled, start, end, style, dim }
 *   PUT    /MMM-HomeExtras/api/commute            { home, trips: [{ name, address }], days, start, end }
 *   POST   /MMM-HomeExtras/api/commute/refresh
 */
module.exports = NodeHelper.create({
	start () {
		this.config = { tomtomKey: "", birthdayDays: 14, refreshMinutes: 10 };
		this.store = new ExtrasStore(path.join(this.path, "data", "extras.json"));
		this.trips = []; // latest drive times
		this.commuteError = "";
		this.lastFetch = 0;
		this.registerRoutes();
		this.timer = setInterval(() => this.tick(), 60 * 1000);
	},

	stop () {
		clearInterval(this.timer);
	},

	socketNotificationReceived (notification, payload) {
		if (notification === "HX_CONFIG") {
			this.config = { ...this.config, ...payload };
			this.broadcast();
			this.tick();
		}
	},

	/** Every minute: refresh drive times while the commute card is showing, and keep the screen up to date. */
	async tick () {
		const active = this.store.commuteActive();
		const due = Date.now() - this.lastFetch >= this.config.refreshMinutes * 60 * 1000;
		if (active && due) await this.refreshCommute();
		this.broadcast();
	},

	async refreshCommute () {
		const { home, trips } = this.store.commute;
		this.lastFetch = Date.now();
		if (!home || trips.length === 0) {
			this.trips = [];
			return;
		}
		const results = [];
		let error = "";
		for (const trip of trips) {
			try {
				results.push({ name: trip.name, label: trip.place.label, ...(await driveTime(home, trip.place, { tomtomKey: this.config.tomtomKey })) });
			} catch (e) {
				error = e.message;
				results.push({ name: trip.name, label: trip.place.label, error: e.message });
			}
		}
		this.trips = results;
		this.commuteError = error;
		this.updatedAt = Date.now();
		if (error) Log.warn(`Commute: ${error}`);
	},

	state () {
		const s = this.store;
		return {
			groceries: s.groceries,
			birthdays: s.birthdays,
			upcoming: s.upcomingBirthdays(new Date(), this.config.birthdayDays),
			night: s.night,
			commute: {
				home: s.commute.home && { address: s.commute.home.address, label: s.commute.home.label },
				trips: s.commute.trips.map((t) => ({ name: t.name, address: t.place.address, label: t.place.label })),
				days: s.commute.days,
				start: s.commute.start,
				end: s.commute.end,
				active: s.commuteActive(),
				results: this.trips,
				updatedAt: this.updatedAt || null,
				error: this.commuteError,
				live: Boolean(this.config.tomtomKey)
			}
		};
	},

	broadcast () {
		this.sendSocketNotification("HX_STATE", this.state());
	},

	/**
	 * The control app sends the PIN set on MMM-HomeMessages, if there is one.
	 * @param {object} req Express request.
	 * @returns {boolean} true when allowed.
	 */
	pinOk (req) {
		const hm = (global.config?.modules || []).find((m) => m.module === "MMM-HomeMessages");
		const pin = String(hm?.config?.pin || "");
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
		// Run a change, tell the screen, and answer with the new state (or the error).
		const handle = (fn) => async (req, res) => {
			try {
				const found = await fn(req);
				if (found === false) return res.status(404).json({ error: "Not found." });
				this.broadcast();
				res.json(this.state());
			} catch (error) {
				res.status(400).json({ error: error.message });
			}
		};

		router.get("/state", (req, res) => res.json(this.state()));
		router.post("/groceries", handle((req) => this.store.addGrocery(req.body)));
		router.post("/groceries/clear", handle(() => this.store.clearChecked()));
		router.patch("/groceries/:id", handle((req) => this.store.checkGrocery(req.params.id, req.body?.done)));
		router.delete("/groceries/:id", handle((req) => this.store.removeGrocery(req.params.id)));
		router.post("/birthdays", handle((req) => this.store.addBirthday(req.body)));
		router.delete("/birthdays/:id", handle((req) => this.store.removeBirthday(req.params.id)));
		router.put("/night", handle((req) => this.store.setNight(req.body)));

		router.put("/commute", handle(async (req) => {
			const body = req.body || {};
			const changes = { days: body.days, start: body.start, end: body.end };
			const old = this.store.commute;
			// Only look up addresses that changed (the map service asks for few requests).
			const place = (address, previous) => (previous && previous.address === String(address).trim() ? Promise.resolve(previous) : geocode(address));
			if (body.home !== undefined) changes.home = String(body.home).trim() ? await place(body.home, old.home) : null;
			if (Array.isArray(body.trips)) {
				changes.trips = [];
				for (const trip of body.trips.filter((t) => String(t?.address ?? "").trim())) {
					const before = old.trips.find((t) => t.place.address === String(trip.address).trim());
					changes.trips.push({ name: trip.name, place: await place(trip.address, before?.place) });
				}
			}
			this.store.setCommute(changes);
			await this.refreshCommute();
		}));
		router.post("/commute/refresh", handle(() => this.refreshCommute()));

		this.expressApp.use(`/${this.name}/api`, router);
	}
});
