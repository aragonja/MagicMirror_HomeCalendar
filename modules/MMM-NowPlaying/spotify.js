const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

const AUTH_URL = "https://accounts.spotify.com/authorize";
const TOKEN_URL = "https://accounts.spotify.com/api/token";
const PLAYER_URL = "https://api.spotify.com/v1/me/player/currently-playing";
const SCOPES = "user-read-currently-playing user-read-playback-state";

const base64url = (buffer) => buffer.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/[=]+$/, "");

/**
 * Talks to Spotify for one account: sign-in (PKCE, so no client secret is
 * needed), keeping the token fresh, and asking what's playing.
 */
class SpotifyClient {

	/**
	 * @param {string} file Where to keep the sign-in, e.g. data/spotify.json.
	 * @param {object} options { clientId, redirectUri, fetchImpl }
	 */
	constructor (file, options = {}) {
		this.file = file;
		this.clientId = options.clientId || "";
		this.redirectUri = options.redirectUri || "";
		this.fetch = options.fetchImpl || fetch;
		this.pending = new Map(); // state -> code verifier, while someone is signing in
		this.tokens = null;
		try {
			this.tokens = JSON.parse(fs.readFileSync(this.file, "utf8"));
		} catch {
			this.tokens = null;
		}
	}

	get connected () {
		return Boolean(this.tokens?.refresh_token);
	}

	save () {
		fs.mkdirSync(path.dirname(this.file), { recursive: true });
		fs.writeFileSync(this.file, JSON.stringify(this.tokens, null, 2), { mode: 0o600 });
	}

	disconnect () {
		this.tokens = null;
		fs.rmSync(this.file, { force: true });
	}

	/**
	 * @returns {string} The Spotify page to send the person to.
	 */
	loginUrl () {
		if (!this.clientId) throw new Error("Add your Spotify Client ID to config.js first (see HOME_SETUP.md).");
		const verifier = base64url(crypto.randomBytes(48));
		const state = base64url(crypto.randomBytes(16));
		this.pending.set(state, verifier);
		if (this.pending.size > 10) this.pending.delete(this.pending.keys().next().value);
		const challenge = base64url(crypto.createHash("sha256").update(verifier).digest());
		const params = new URLSearchParams({
			client_id: this.clientId,
			response_type: "code",
			redirect_uri: this.redirectUri,
			scope: SCOPES,
			state,
			code_challenge_method: "S256",
			code_challenge: challenge
		});
		return `${AUTH_URL}?${params}`;
	}

	/**
	 * Finish signing in with the code Spotify sent back.
	 * @param {string} code The code from the redirect.
	 * @param {string} state The state from the redirect.
	 */
	async finishLogin (code, state) {
		const verifier = this.pending.get(state);
		if (!code || !verifier) throw new Error("That sign-in link has expired. Tap Connect Spotify and try again.");
		this.pending.delete(state);
		await this.requestToken({
			grant_type: "authorization_code",
			code,
			redirect_uri: this.redirectUri,
			client_id: this.clientId,
			code_verifier: verifier
		});
	}

	async requestToken (body) {
		const res = await this.fetch(TOKEN_URL, {
			method: "POST",
			headers: { "Content-Type": "application/x-www-form-urlencoded" },
			body: new URLSearchParams(body)
		});
		const data = await res.json().catch(() => ({}));
		if (!res.ok) {
			if (data.error === "invalid_grant" && body.grant_type === "refresh_token") this.disconnect();
			throw new Error(`Spotify sign-in failed: ${data.error_description || data.error || res.status}`);
		}
		this.tokens = {
			access_token: data.access_token,
			refresh_token: data.refresh_token || this.tokens?.refresh_token,
			expires_at: Date.now() + (data.expires_in - 60) * 1000
		};
		this.save();
	}

	async accessToken () {
		if (!this.connected) return null;
		if (!this.tokens.access_token || Date.now() >= this.tokens.expires_at) {
			await this.requestToken({ grant_type: "refresh_token", refresh_token: this.tokens.refresh_token, client_id: this.clientId });
		}
		return this.tokens.access_token;
	}

	/**
	 * @returns {Promise<object|null>} What's playing, or null when nothing is.
	 */
	async nowPlaying () {
		const token = await this.accessToken();
		if (!token) return null;
		const res = await this.fetch(PLAYER_URL, { headers: { Authorization: `Bearer ${token}` } });
		if (res.status === 204) return null;
		if (res.status === 401) {
			this.tokens.expires_at = 0; // try a fresh token next time
			return null;
		}
		if (!res.ok) throw new Error(`Spotify answered ${res.status}`);
		const data = await res.json();
		const item = data.item;
		if (!item) return null;
		const images = item.album?.images || item.images || item.show?.images || [];
		return {
			playing: Boolean(data.is_playing),
			title: item.name,
			artist: (item.artists || []).map((a) => a.name).join(", ") || item.show?.name || "",
			album: item.album?.name || "",
			image: images[0]?.url || "",
			progress: data.progress_ms || 0,
			duration: item.duration_ms || 0,
			at: Date.now()
		};
	}
}

module.exports = SpotifyClient;
