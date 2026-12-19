const fs = require("node:fs");
const path = require("node:path");
const express = require("express");
const Log = require("logger");
const NodeHelper = require("node_helper");
const ICloudAlbum = require("./icloud");
const Rules = require("./rules");

const IMAGE = /\.(jpe?g|png|webp|gif|avif)$/i;
const SYNC_MINUTES = 30;

/**
 * Finds the photos for photo art mode and serves them to the screen:
 *   /MMM-PhotoArt/photos/...   photos in the photo folder
 *   /MMM-PhotoArt/icloud/...   copies of iCloud shared albums
 * And lets the control app manage the albums:
 *   GET    /MMM-PhotoArt/api/albums
 *   POST   /MMM-PhotoArt/api/albums        { link }
 *   DELETE /MMM-PhotoArt/api/albums/:token
 *   POST   /MMM-PhotoArt/api/sync          check all albums for new photos now
 * When photos come on by themselves:
 *   GET    /MMM-PhotoArt/api/rules         schedules, idle and wake settings, motion status
 *   PUT    /MMM-PhotoArt/api/rules         { schedules: [{ days, from, to }], idle: { enabled, minutes }, wake: { enabled, minutes } }
 * For motion sensors (ESPHome, Home Assistant, Shelly, a PIR on the Pi…):
 *   POST or GET /MMM-PhotoArt/api/motion   ?sensor=hallway&state=motion|clear
 * A PIR module that sends USER_PRESENCE on the screen works too.
 */
module.exports = NodeHelper.create({
	start () {
		this.photoDir = path.join(this.path, "photos");
		this.icloudDir = path.join(this.path, "data", "icloud");
		this.albumsFile = path.join(this.path, "data", "albums.json");
		this.albums = this.loadAlbums();
		this.rulesFile = path.join(this.path, "data", "rules.json");
		this.rules = this.loadRules();
		this.motion = { lastMotion: 0, sensorSeen: false, sensor: "" };
		this.status = { active: false, reason: "" };
		this.serveStatic = express.static(this.photoDir, { dotfiles: "ignore" });
		this.expressApp.use(`/${this.name}/photos`, (req, res, next) => this.serveStatic(req, res, next));
		this.expressApp.use(`/${this.name}/icloud`, express.static(this.icloudDir, { dotfiles: "ignore" }));
		this.registerRoutes();
		this.syncAll();
		this.timer = setInterval(() => this.syncAll(), SYNC_MINUTES * 60 * 1000);
	},

	stop () {
		clearInterval(this.timer);
	},

	loadRules () {
		try {
			return Rules.clean(JSON.parse(fs.readFileSync(this.rulesFile, "utf8")));
		} catch {
			return Rules.clean({});
		}
	},

	saveRules () {
		fs.mkdirSync(path.dirname(this.rulesFile), { recursive: true });
		fs.writeFileSync(this.rulesFile, JSON.stringify(this.rules, null, 2));
	},

	sendRules () {
		this.sendSocketNotification("PA_RULES", { rules: this.rules, motion: this.motion });
	},

	/**
	 * A motion sensor (or USER_PRESENCE on the screen) reported in.
	 * @param {string} state "motion" or "clear".
	 * @param {string} sensor Which sensor, for the app.
	 */
	motionSeen (state, sensor) {
		this.motion.sensorSeen = true;
		this.motion.sensor = String(sensor || this.motion.sensor || "").slice(0, 40);
		if (state !== "clear") this.motion.lastMotion = Date.now();
		this.sendRules();
	},

	loadAlbums () {
		try {
			const data = JSON.parse(fs.readFileSync(this.albumsFile, "utf8"));
			return Array.isArray(data.albums) ? data.albums : [];
		} catch {
			return [];
		}
	},

	saveAlbums () {
		fs.mkdirSync(path.dirname(this.albumsFile), { recursive: true });
		fs.writeFileSync(this.albumsFile, JSON.stringify({ albums: this.albums }, null, 2));
	},

	/**
	 * Check one album for new or removed photos.
	 * @param {object} album { token, link }
	 */
	async syncAlbum (album) {
		try {
			const result = await new ICloudAlbum(album.link, path.join(this.icloudDir, album.token)).sync();
			Object.assign(album, { name: result.name, count: result.count, error: "", lastSync: Date.now() });
			if (result.added || result.removed) Log.info(`iCloud album "${result.name}": ${result.added} new, ${result.removed} removed`);
		} catch (error) {
			album.error = error.message;
			Log.warn(`iCloud album ${album.token}: ${error.message}`);
		}
	},

	async syncAll () {
		if (this.syncing) return;
		this.syncing = true;
		try {
			for (const album of this.albums) await this.syncAlbum(album);
			if (this.albums.length) this.saveAlbums();
		} finally {
			this.syncing = false;
		}
		this.sendPhotos();
	},

	socketNotificationReceived (notification, payload) {
		if (notification === "PA_STATUS") {
			this.status = { active: Boolean(payload?.active), reason: String(payload?.reason || "") };
			return;
		}
		if (notification === "PA_PRESENCE") {
			this.motionSeen(payload?.present ? "motion" : "clear", payload?.sensor || "screen sensor");
			return;
		}
		if (notification !== "PA_SCAN") return;
		this.sendRules();
		if (payload?.photoDir) {
			this.photoDir = path.isAbsolute(payload.photoDir) ? payload.photoDir : path.join(global.root_path, payload.photoDir);
			this.serveStatic = express.static(this.photoDir, { dotfiles: "ignore" });
		}
		this.sendPhotos();
	},

	sendPhotos () {
		const local = this.scan(this.photoDir).map((p) => `photos/${p}`);
		const icloud = this.scan(this.icloudDir).map((p) => `icloud/${p}`);
		Log.info(`Found ${local.length} photos in the photo folder and ${icloud.length} from iCloud`);
		this.sendSocketNotification("PA_PHOTOS", { photos: [...local, ...icloud] });
	},

	/**
	 * @param {string} root Folder to look in.
	 * @returns {string[]} Photo paths relative to root, ready for a URL.
	 */
	scan (root) {
		const found = [];
		const walk = (dir, depth) => {
			let entries;
			try {
				entries = fs.readdirSync(dir, { withFileTypes: true });
			} catch {
				return;
			}
			for (const entry of entries) {
				if (entry.name.startsWith(".")) continue;
				const full = path.join(dir, entry.name);
				if (entry.isDirectory() && depth < 4) walk(full, depth + 1);
				else if (entry.isFile() && IMAGE.test(entry.name)) found.push(path.relative(root, full).split(path.sep).map(encodeURIComponent).join("/"));
			}
		};
		walk(root, 0);
		return found;
	},

	registerRoutes () {
		const router = express.Router();
		router.use(express.json({ limit: "4kb" }));
		const list = () => this.albums.map(({ token, name, count, error, lastSync }) => ({ token, name: name || "Shared album", count: count || 0, error: error || "", lastSync: lastSync || 0 }));

		router.get("/albums", (req, res) => res.json({ albums: list(), syncing: Boolean(this.syncing) }));

		router.post("/albums", async (req, res) => {
			let token;
			try {
				token = ICloudAlbum.token(req.body?.link);
			} catch (error) {
				return res.status(400).json({ error: error.message });
			}
			if (this.albums.some((a) => a.token === token)) return res.status(400).json({ error: "That album is already on the screen." });
			const album = { token, link: `https://www.icloud.com/sharedalbum/#${token}` };
			await this.syncAlbum(album);
			if (album.error) {
				fs.rmSync(path.join(this.icloudDir, token), { recursive: true, force: true });
				return res.status(400).json({ error: album.error });
			}
			this.albums.push(album);
			this.saveAlbums();
			this.sendPhotos();
			res.status(201).json({ name: album.name, count: album.count });
		});

		router.delete("/albums/:token", (req, res) => {
			const album = this.albums.find((a) => a.token === req.params.token);
			if (!album) return res.status(404).json({ error: "Album not found." });
			this.albums = this.albums.filter((a) => a !== album);
			fs.rmSync(path.join(this.icloudDir, album.token), { recursive: true, force: true });
			this.saveAlbums();
			this.sendPhotos();
			res.status(204).end();
		});

		const rulesState = () => ({ rules: this.rules, motion: this.motion, status: this.status, configSchedule: this.configSchedule || [] });
		router.get("/rules", (req, res) => res.json(rulesState()));
		router.put("/rules", (req, res) => {
			this.rules = Rules.clean({ ...this.rules, ...req.body });
			this.saveRules();
			this.sendRules();
			res.json(rulesState());
		});
		const motion = (req, res) => {
			const state = String(req.query.state || req.body?.state || "motion").toLowerCase();
			this.motionSeen(["clear", "off", "false", "0", "idle"].includes(state) ? "clear" : "motion", req.query.sensor || req.body?.sensor);
			res.json({ ok: true });
		};
		router.post("/motion", motion);
		router.get("/motion", motion);

		router.post("/sync", async (req, res) => {
			await this.syncAll();
			res.json({ albums: list() });
		});

		this.expressApp.use(`/${this.name}/api`, router);
	}
});
