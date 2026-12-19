const path = require("node:path");
const express = require("express");
const Log = require("logger");
const NodeHelper = require("node_helper");
const SpotifyClient = require("./spotify");
const LastfmClient = require("./lastfm");

/**
 * Shows what's playing, from Spotify (Premium) or Last.fm (free).
 *   GET  /MMM-NowPlaying/login         sends you to Spotify to allow access
 *   GET  /MMM-NowPlaying/callback      where Spotify sends you back
 *   GET  /MMM-NowPlaying/api/status    { using, spotify: { configured, connected }, lastfm: { configured, user } }
 *   POST /MMM-NowPlaying/api/code      { url } finish signing in from another device
 *   POST /MMM-NowPlaying/api/disconnect
 */
module.exports = NodeHelper.create({
	start () {
		this.config = { source: "auto", clientId: "", redirectUri: "", lastfmUser: "", lastfmApiKey: "", pollSeconds: 5 };
		this.spotify = new SpotifyClient(path.join(this.path, "data", "spotify.json"));
		this.lastfm = new LastfmClient();
		this.registerRoutes();
	},

	stop () {
		clearTimeout(this.timer);
	},

	socketNotificationReceived (notification, payload) {
		if (notification !== "NP_CONFIG") return;
		this.config = { ...this.config, ...payload };
		this.spotify.clientId = this.config.clientId;
		this.spotify.redirectUri = this.config.redirectUri;
		this.lastfm.user = this.config.lastfmUser;
		this.lastfm.apiKey = this.config.lastfmApiKey;
		if (!this.polling) {
			this.polling = true;
			this.poll();
		}
	},

	/**
	 * Which service to read from: the one set in config, or with "auto",
	 * Spotify when it's connected and Last.fm otherwise.
	 * @returns {string|null} "spotify", "lastfm" or null.
	 */
	using () {
		const { source } = this.config;
		if (source === "spotify") return "spotify";
		if (source === "lastfm") return "lastfm";
		if (this.spotify.connected) return "spotify";
		if (this.lastfm.configured) return "lastfm";
		return null;
	},

	async poll () {
		let delay = this.config.pollSeconds * 1000;
		const using = this.using();
		try {
			const track = using === "spotify" ? await this.spotify.nowPlaying() : using === "lastfm" ? await this.lastfm.nowPlaying() : null;
			this.sendSocketNotification("NP_TRACK", track);
			if (!track || !track.playing) delay = Math.max(delay, 15000);
		} catch (error) {
			Log.warn(error.message);
			delay = 60000;
		}
		if (using === "lastfm") delay = Math.max(delay, 15000); // no need to ask Last.fm more often than this
		if (!using) delay = 10000; // wait for someone to connect
		this.timer = setTimeout(() => this.poll(), delay);
	},

	page (res, title, text) {
		res.type("html").send(`<!DOCTYPE html><meta name="viewport" content="width=device-width, initial-scale=1"><body style="font-family:system-ui;background:#1e1b2e;color:#eee;padding:24px;max-width:520px;margin:auto"><h2>${title}</h2><p>${text}</p><p><a style="color:#f6c177" href="/control">Back to the Home Screen app</a></p></body>`);
	},

	registerRoutes () {
		const app = this.expressApp;

		app.get(`/${this.name}/login`, (req, res) => {
			try {
				res.redirect(this.spotify.loginUrl());
			} catch (error) {
				this.page(res, "Spotify isn't set up yet", error.message);
			}
		});

		app.get(`/${this.name}/callback`, async (req, res) => {
			if (req.query.error) return this.page(res, "Spotify wasn't connected", "You didn't allow access. You can try again from the app.");
			try {
				await this.spotify.finishLogin(String(req.query.code || ""), String(req.query.state || ""));
				this.page(res, "Spotify is connected 🎵", "What you play on Spotify will now show on the home screen.");
			} catch (error) {
				this.page(res, "Spotify wasn't connected", error.message);
			}
		});

		const router = express.Router();
		router.use(express.json({ limit: "4kb" }));

		router.get("/status", (req, res) => {
			res.json({
				using: this.using(),
				spotify: { configured: Boolean(this.config.clientId), connected: this.spotify.connected },
				lastfm: { configured: this.lastfm.configured, user: this.lastfm.user }
			});
		});

		router.post("/code", async (req, res) => {
			try {
				const url = new URL(String(req.body?.url || ""));
				await this.spotify.finishLogin(url.searchParams.get("code"), url.searchParams.get("state"));
				res.json({ connected: true });
			} catch (error) {
				res.status(400).json({ error: error instanceof TypeError ? "Paste the whole address from the page Spotify sent you to." : error.message });
			}
		});

		router.post("/disconnect", (req, res) => {
			this.spotify.disconnect();
			this.sendSocketNotification("NP_TRACK", null);
			res.status(204).end();
		});

		app.use(`/${this.name}/api`, router);
	}
});
