/* global PhotoArtRules */
/*
 * Photo art mode: a full-screen, slowly fading slideshow that takes over
 * the screen. Turn it on from the phone page, or on a schedule.
 */
Module.register("MMM-PhotoArt", {
	defaults: {
		photoDir: "", // empty = modules/MMM-PhotoArt/photos; or a folder like "/home/pi/Pictures/art"
		interval: 60, // seconds per photo
		fade: 3, // seconds of crossfade
		shuffle: true,
		fit: "cover", // "cover" fills the screen, "contain" shows the whole photo
		slowZoom: true, // gentle Ken Burns drift
		keepVisible: ["MMM-HomeMessages"], // modules that stay on top of the art
		schedule: [], // e.g. [{ from: "21:00", to: "23:30" }]. Easier: set schedules in the control app (Screen tab).
		rescanMinutes: 30
	},

	start () {
		this.photos = [];
		this.order = [];
		this.index = -1;
		this.manualArt = false;
		this.scheduleArt = false;
		this.rules = PhotoArtRules.clean({});
		this.motion = { lastMotion: 0, sensorSeen: false };
		this.reason = "";
		this.active = false;
		this.lock = `MMM-PhotoArt-${this.identifier}`;
		this.sendSocketNotification("PA_SCAN", { photoDir: this.config.photoDir });
		setInterval(() => this.sendSocketNotification("PA_SCAN", { photoDir: this.config.photoDir }), this.config.rescanMinutes * 60 * 1000);
		setInterval(() => this.checkSchedule(), 30 * 1000);
	},

	getStyles () {
		return ["MMM-PhotoArt.css"];
	},

	getScripts () {
		return [this.file("rules.js")];
	},

	getDom () {
		const wrapper = document.createElement("div");
		wrapper.className = "photo-art";
		wrapper.style.setProperty("--pa-fade", `${this.config.fade}s`);
		wrapper.style.setProperty("--pa-fit", this.config.fit);
		wrapper.style.setProperty("--pa-drift", `${this.config.interval + this.config.fade}s`);
		if (this.config.slowZoom) wrapper.classList.add("drift");
		for (let i = 0; i < 2; i++) {
			const layer = document.createElement("div");
			layer.className = "pa-layer";
			wrapper.appendChild(layer);
		}
		const empty = document.createElement("div");
		empty.className = "pa-empty";
		empty.textContent = "Add photos to the photo art folder to fill this space.";
		wrapper.appendChild(empty);
		this.wrapper = wrapper;
		return wrapper;
	},

	notificationReceived (notification, payload) {
		if (notification === "DOM_OBJECTS_CREATED") {
			this.hide(0, () => {}, { lockString: this.lock });
			this.checkSchedule();
		}
		// Motion from a PIR module on the Pi (such as MMM-PIR-Sensor), or another module.
		if (notification === "USER_PRESENCE" || notification === "HOME_MOTION") {
			const present = notification === "HOME_MOTION" ? payload?.state !== "clear" : Boolean(payload);
			this.sendSocketNotification("PA_PRESENCE", { present, sensor: payload?.sensor });
		}
		if (notification === "HOME_DISPLAY_MODE") {
			this.manualArt = payload?.mode === "art";
			this.apply();
			this.reportStatus();
		}
	},

	socketNotificationReceived (notification, payload) {
		if (notification === "PA_RULES") {
			this.rules = PhotoArtRules.clean(payload.rules);
			this.motion = payload.motion || this.motion;
			this.checkSchedule();
			return;
		}
		if (notification !== "PA_PHOTOS") return;
		const same = JSON.stringify(payload.photos) === JSON.stringify(this.photos);
		this.photos = payload.photos;
		if (!same) this.order = [];
		if (this.active && this.index < 0) this.next();
		this.wrapper?.classList.toggle("no-photos", this.photos.length === 0);
	},

	/**
	 * @param {Date} now The time to check.
	 * @returns {boolean} true when now is inside one of the schedule windows.
	 */
	inSchedule (now = new Date()) {
		const minutes = now.getHours() * 60 + now.getMinutes();
		const toMin = (hhmm) => {
			const [h, m] = String(hhmm).split(":").map(Number);
			return h * 60 + (m || 0);
		};
		return (this.config.schedule || []).some(({ from, to }) => {
			const a = toMin(from);
			const b = toMin(to);
			return a <= b ? minutes >= a && minutes < b : minutes >= a || minutes < b; // windows past midnight
		});
	},

	checkSchedule () {
		// Schedules from config.js, plus the rules set in the control app.
		const fromApp = PhotoArtRules.decide(this.rules, this.motion);
		const fromConfig = this.inSchedule();
		const motionWins = fromApp.reason === "motion";
		const now = motionWins ? false : fromApp.art || fromConfig;
		this.reason = motionWins ? "motion" : fromApp.art ? fromApp.reason : fromConfig ? "schedule" : "";
		if (now !== this.scheduleArt) {
			this.scheduleArt = now;
			// Starting or ending photo time by itself wins over the last tap on the phone.
			this.manualArt = now;
			this.apply();
		}
		this.reportStatus();
	},

	reportStatus () {
		const status = { active: this.manualArt, reason: this.manualArt && !this.scheduleArt ? "app" : this.reason };
		const key = JSON.stringify(status);
		if (key === this.lastStatus) return;
		this.lastStatus = key;
		this.sendSocketNotification("PA_STATUS", status);
	},

	apply () {
		const want = this.manualArt;
		if (want === this.active) return;
		this.active = want;
		const speed = this.config.fade * 1000;
		const others = MM.getModules().exceptModule(this).filter((m) => !this.config.keepVisible.includes(m.name));
		if (want) {
			others.forEach((m) => m.hide(speed, () => {}, { lockString: this.lock }));
			this.show(speed, () => {}, { lockString: this.lock });
			this.next();
			clearInterval(this.timer);
			this.timer = setInterval(() => this.next(), this.config.interval * 1000);
		} else {
			clearInterval(this.timer);
			this.hide(speed, () => {}, { lockString: this.lock });
			others.forEach((m) => m.show(speed, () => {}, { lockString: this.lock }));
			this.index = -1;
		}
	},

	next () {
		if (!this.wrapper || this.photos.length === 0) return;
		if (this.order.length === 0) {
			this.order = this.photos.map((_, i) => i);
			if (this.config.shuffle) {
				for (let i = this.order.length - 1; i > 0; i--) {
					const j = Math.floor(Math.random() * (i + 1));
					[this.order[i], this.order[j]] = [this.order[j], this.order[i]];
				}
			}
		}
		const photo = this.photos[this.order.shift()];
		const src = `/${this.name}/${photo}`;
		const img = new Image();
		img.onload = () => {
			const layers = this.wrapper.querySelectorAll(".pa-layer");
			this.index = (this.index + 1) % 2;
			const incoming = layers[this.index];
			const outgoing = layers[(this.index + 1) % 2];
			incoming.style.backgroundImage = `url("${src}")`;
			incoming.classList.remove("shown");
			void incoming.offsetWidth; // restart the drift animation
			incoming.classList.add("shown");
			outgoing.classList.remove("shown");
		};
		img.src = src;
	}
});
