const API = "https://ws.audioscrobbler.com/2.0/";

/**
 * Reads what someone is playing from Last.fm. Free, and works with anything
 * that sends plays to Last.fm: Spotify (free or Premium), or YouTube Music
 * through a scrobbler app.
 */
class LastfmClient {

	/**
	 * @param {object} options { user, apiKey, fetchImpl }
	 */
	constructor (options = {}) {
		this.user = options.user || "";
		this.apiKey = options.apiKey || "";
		this.fetch = options.fetchImpl || fetch;
	}

	get configured () {
		return Boolean(this.user && this.apiKey);
	}

	/**
	 * @returns {Promise<object|null>} The song playing right now, or null.
	 */
	async nowPlaying () {
		if (!this.configured) return null;
		const params = new URLSearchParams({ method: "user.getrecenttracks", user: this.user, api_key: this.apiKey, format: "json", limit: "1" });
		const res = await this.fetch(`${API}?${params}`);
		const data = await res.json().catch(() => ({}));
		if (!res.ok || data.error) throw new Error(`Last.fm: ${data.message || res.status}`);
		const list = data.recenttracks?.track;
		const track = Array.isArray(list) ? list[0] : list;
		// Last.fm only marks a song "now playing" while it's actually playing.
		if (!track || track["@attr"]?.nowplaying !== "true") return null;
		const images = track.image || [];
		const image = (images.find((i) => i.size === "extralarge") || images[images.length - 1] || {})["#text"] || "";
		return {
			playing: true,
			title: track.name,
			artist: track.artist?.["#text"] || track.artist?.name || "",
			album: track.album?.["#text"] || "",
			image,
			progress: 0,
			duration: 0, // Last.fm doesn't say how far into the song you are
			at: Date.now()
		};
	}
}

module.exports = LastfmClient;
