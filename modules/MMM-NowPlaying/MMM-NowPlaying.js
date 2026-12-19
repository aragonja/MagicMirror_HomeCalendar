/*
 * "Now playing" card: album art, song, artist and progress.
 * Reads from Spotify (Premium) or Last.fm (free). Hidden when nothing is playing.
 */
Module.register("MMM-NowPlaying", {
	defaults: {
		source: "auto", // "spotify", "lastfm", or "auto" = Spotify when connected, else Last.fm
		lastfmUser: "", // your Last.fm user name
		lastfmApiKey: "", // from last.fm/api/account/create
		clientId: "", // Spotify: from your app at developer.spotify.com
		redirectUri: "http://127.0.0.1:8080/MMM-NowPlaying/callback", // must match the app's Redirect URI exactly
		pollSeconds: 5,
		showWhenPaused: true // keep showing the last song (dimmed) while paused
	},

	start () {
		this.track = null;
		this.sendSocketNotification("NP_CONFIG", {
			source: this.config.source,
			lastfmUser: this.config.lastfmUser,
			lastfmApiKey: this.config.lastfmApiKey,
			clientId: this.config.clientId,
			redirectUri: this.config.redirectUri,
			pollSeconds: this.config.pollSeconds
		});
		// Move the progress bar along between checks with Spotify.
		setInterval(() => this.tick(), 1000);
	},

	getStyles () {
		return ["MMM-NowPlaying.css"];
	},

	socketNotificationReceived (notification, payload) {
		if (notification !== "NP_TRACK") return;
		const before = this.track;
		this.track = payload;
		const changed = !before !== !payload || before?.title !== payload?.title || before?.playing !== payload?.playing || before?.image !== payload?.image;
		if (changed) this.updateDom(600);
		else this.tick();
	},

	visible () {
		return this.track && (this.track.playing || this.config.showWhenPaused);
	},

	tick () {
		const bar = document.querySelector(`#${this.identifier} .np-progress span`);
		if (!bar || !this.track?.duration) return;
		const elapsed = this.track.progress + (this.track.playing ? Date.now() - this.track.at : 0);
		bar.style.width = `${Math.min(100, (elapsed / this.track.duration) * 100)}%`;
	},

	getDom () {
		const wrapper = document.createElement("div");
		wrapper.className = "now-playing";
		if (!this.visible()) {
			wrapper.classList.add("empty");
			return wrapper;
		}
		if (!this.track.playing) wrapper.classList.add("paused");

		if (this.track.image) {
			const art = document.createElement("img");
			art.className = "np-art";
			art.src = this.track.image;
			art.alt = "";
			wrapper.appendChild(art);
		}

		const info = document.createElement("div");
		info.className = "np-info";
		const label = document.createElement("div");
		label.className = "np-label";
		label.textContent = this.track.playing ? "♫ Now playing" : "Paused";
		const title = document.createElement("div");
		title.className = "np-title";
		title.textContent = this.track.title;
		const artist = document.createElement("div");
		artist.className = "np-artist";
		artist.textContent = this.track.artist;
		info.append(label, title, artist);
		if (this.track.duration) {
			const progress = document.createElement("div");
			progress.className = "np-progress";
			progress.appendChild(document.createElement("span"));
			info.appendChild(progress);
		}
		wrapper.appendChild(info);

		setTimeout(() => this.tick(), 0);
		return wrapper;
	}
});
