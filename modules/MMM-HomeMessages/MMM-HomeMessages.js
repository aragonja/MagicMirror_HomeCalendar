/*
 * Shows kind notes that people at home send from their phones,
 * and passes the screen mode (calendar or photo art) to other modules.
 */
Module.register("MMM-HomeMessages", {
	defaults: {
		pin: "", // optional PIN the phone page asks for
		people: [], // names offered in the "For" list, e.g. ["Everyone", "Mom", "Sam"]
		maxShown: 3, // how many messages are on screen at once
		maxMessages: 20, // how many are kept
		defaultHours: 24, // how long a message stays, 0 = until removed
		showTime: true,
		appUrl: "", // the app's address to show in QR codes, e.g. "https://mirror.tail1234.ts.net/control" (empty = this Pi's home address)
		pairOnStart: 3, // minutes to show "scan to open the app" when the screen starts, 0 = never
		// How often the small code comes back after that is set in the control app (Screen tab).
		theme: true, // use the look picked in the control app (colors, background, font); false keeps MagicMirror's own
		lite: "auto" // turn off blur and photo zoom: true, false, or "auto" (on for computers with 1 GB of memory or less, like a Pi 3)
	},

	start () {
		this.messages = [];
		this.mode = "calendar";
		this.seen = new Set();
		this.qr = { every: 30, for: 20 };
		this.pairShownAt = Date.now();
		if (this.config.theme) document.documentElement.classList.add("home-theme");
		const small = typeof navigator.deviceMemory === "number" && navigator.deviceMemory <= 1;
		if (this.config.lite === true || (this.config.lite === "auto" && small)) document.documentElement.classList.add("home-lite");
		this.sendSocketNotification("HM_CONFIG", {
			pin: this.config.pin,
			people: this.config.people,
			maxMessages: this.config.maxMessages,
			defaultHours: this.config.defaultHours,
			appUrl: this.config.appUrl
		});
		// Check in once a minute so the app can tell when the screen stops showing.
		const checkIn = () => this.sendSocketNotification("HM_ALIVE", { hidden: document.hidden });
		setInterval(checkIn, 60 * 1000);
		document.addEventListener("visibilitychange", checkIn);
	},

	getStyles () {
		return this.config.theme ? [this.file("fonts/fonts.css"), "home-theme.css", "MMM-HomeMessages.css"] : ["MMM-HomeMessages.css"];
	},

	socketNotificationReceived (notification, payload) {
		if (notification === "HM_PAIR") {
			this.showPair(payload.url, payload.seconds);
			return;
		}
		if (notification === "HM_RELOAD") {
			window.location.reload();
			return;
		}
		if (notification !== "HM_STATE") return;
		this.messages = payload.messages || [];
		this.syncCalendars(payload.calendars || []);
		if (payload.theme) this.qr = { every: payload.theme.qrEvery, for: payload.theme.qrFor };
		if (this.config.theme && payload.theme) this.applyTheme(payload.theme);
		if (payload.mode !== this.mode) {
			this.mode = payload.mode;
			this.sendNotification("HOME_DISPLAY_MODE", { mode: this.mode });
		}
		this.updateDom(400);
	},

	/**
	 * Calendar modules that show the calendars added from the control app:
	 * those with `classes: "home-calendars"`, or else the first calendar module.
	 * @returns {object[]} Calendar module instances.
	 */
	calendarModules () {
		const all = MM.getModules().filter((m) => m.name === "calendar");
		const marked = all.filter((m) => (m.data.classes || "").split(" ").includes("home-calendars"));
		return marked.length ? marked : all.slice(0, 1);
	},

	/**
	 * Add, change or remove calendars on the calendar module while it runs,
	 * so new calendars show up without restarting.
	 * @param {object[]} list Calendars from the control app: { id, name, url, color, symbol }.
	 */
	syncCalendars (list) {
		for (const cal of this.calendarModules()) {
			if (!cal.homeCalendarsPatched) {
				// Ignore events from calendars that were removed while running.
				const original = cal.socketNotificationReceived.bind(cal);
				cal.socketNotificationReceived = (notification, payload) => {
					if (notification === "CALENDAR_EVENTS" && !cal.config.calendars.some((c) => c.url === payload.url)) return;
					original(notification, payload);
				};
				cal.homeCalendarsPatched = true;
			}

			const wanted = new Map(list.map((c) => [c.url, c]));
			let changed = false;

			// Remove ones that were added from the app before but are gone now.
			cal.config.calendars = cal.config.calendars.filter((c) => {
				if (!c.fromHomeApp || wanted.has(c.url)) return true;
				delete cal.calendarData[c.url];
				delete cal.calendarDisplayer[c.url];
				changed = true;
				return false;
			});

			for (const item of list) {
				const existing = cal.config.calendars.find((c) => c.url === item.url);
				if (existing) {
					if (existing.fromHomeApp && (existing.name !== item.name || existing.color !== item.color)) {
						Object.assign(existing, { name: item.name, color: item.color });
						changed = true;
					}
					continue;
				}
				// Fetch every event, not just the few the "Coming up" list shows, so the big calendar has them all.
				cal.config.calendars.push({ name: item.name, url: item.url, color: item.color, symbol: item.symbol, maximumEntries: 500, fromHomeApp: true });
				cal.addCalendar(item.url, undefined, { maximumEntries: 500 });
				// Fetch now, even if an earlier try of this link is waiting to retry.
				cal.notificationReceived("FETCH_CALENDAR", { url: item.url });
			}

			if (changed) {
				cal.updateDom(cal.config.animationSpeed);
				// Let the calendar view drop the removed calendar's events too.
				if (cal.config.broadcastEvents) cal.broadcastEvents();
			}
		}
	},

	notificationReceived (notification) {
		if (notification !== "DOM_OBJECTS_CREATED") return;
		// Give the Pi a moment to know its address, then show the code.
		setTimeout(() => {
			if (this.config.pairOnStart > 0) this.withPairUrl((url) => this.showPair(url, this.config.pairOnStart * 60));
		}, 3000);
		// Bring the small code back every so often. One cheap check a minute.
		setInterval(() => this.maybeShowPair(), 60 * 1000);
	},

	/**
	 * Look up the app's address once, then reuse it.
	 * @param {Function} done Called with the address.
	 */
	withPairUrl (done) {
		if (this.pairUrl) return done(this.pairUrl);
		fetch(`/${this.name}/pair`)
			.then((r) => r.json())
			.then((data) => {
				if (!data.urls[0]) return;
				this.pairUrl = data.urls[0];
				done(this.pairUrl);
			})
			.catch(() => {});
	},

	/** Show the code again when it's been long enough, but not at night. */
	maybeShowPair () {
		const every = Number(this.qr.every) || 0;
		if (every <= 0 || document.getElementById("home-pair") || document.getElementById("home-night")) return;
		if (Date.now() - this.pairShownAt < every * 60 * 1000) return;
		this.withPairUrl((url) => this.showPair(url, Number(this.qr.for) || 20));
	},

	/**
	 * Show a small "scan to control" card in the corner for a while.
	 * @param {string} url The app's address.
	 * @param {number} seconds How long to show it.
	 */
	showPair (url, seconds) {
		if (!url) return;
		document.getElementById("home-pair")?.remove();
		clearTimeout(this.pairTimer);
		this.pairShownAt = Date.now();
		const card = document.createElement("div");
		card.id = "home-pair";
		const img = document.createElement("img");
		img.src = `/${this.name}/pair.svg?url=${encodeURIComponent(url)}`;
		img.alt = "";
		const text = document.createElement("div");
		const title = document.createElement("b");
		title.textContent = "Scan to control";
		const link = document.createElement("small");
		link.textContent = url.replace(/^https?:\/\//, "");
		text.append(title, link);
		card.append(img, text);
		document.body.appendChild(card);
		this.pairTimer = setTimeout(() => {
			card.classList.add("leaving");
			setTimeout(() => card.remove(), 800);
		}, seconds * 1000);
	},

	/**
	 * Put the look from the control app on the whole screen.
	 * @param {object} theme Settings from the theme store.
	 */
	applyTheme (theme) {
		const root = document.documentElement;
		let backdrop = document.getElementById("home-backdrop");
		if (!backdrop) {
			backdrop = document.createElement("div");
			backdrop.id = "home-backdrop";
			document.body.prepend(backdrop);
		}
		root.dataset.homeBg = theme.background;
		root.dataset.homeFont = theme.font;
		root.style.setProperty("--home-accent", theme.accent);
		root.style.setProperty("--home-accent-2", theme.accent2);
		root.style.setProperty("--home-bg", theme.bgColor);
		root.style.setProperty("--home-glass", String(theme.glass / 100));
		root.style.setProperty("--home-dim", String(theme.dim / 100));
		root.style.setProperty("--home-scale", String(theme.textSize / 100));
		backdrop.style.backgroundImage = theme.background === "photo" && theme.photo ? `url("/${this.name}/backgrounds/${encodeURIComponent(theme.photo)}")` : "";
		// Panels hide events that no longer fit when sizes change.
		window.dispatchEvent(new Event("resize"));
	},

	getDom () {
		const wrapper = document.createElement("div");
		wrapper.className = "home-messages";
		const shown = this.messages.slice(0, this.config.maxShown);
		if (shown.length === 0) {
			wrapper.classList.add("empty");
			return wrapper;
		}

		for (const message of shown) {
			const card = document.createElement("div");
			card.className = "hm-card";
			if (!this.seen.has(message.id)) {
				card.classList.add("hm-new");
				this.seen.add(message.id);
			}

			if (message.to) {
				const to = document.createElement("div");
				to.className = "hm-to";
				to.textContent = `For ${message.to}`;
				card.appendChild(to);
			}

			const text = document.createElement("div");
			text.className = "hm-text";
			text.textContent = message.text;
			card.appendChild(text);

			const meta = [];
			if (message.from) meta.push(`from ${message.from}`);
			if (this.config.showTime) meta.push(moment(message.createdAt).calendar(null, { sameDay: "LT", lastDay: "[yesterday] LT", sameElse: "ddd LT" }));
			if (meta.length) {
				const by = document.createElement("div");
				by.className = "hm-from";
				by.textContent = meta.join(" · ");
				card.appendChild(by);
			}
			wrapper.appendChild(card);
		}
		return wrapper;
	}
});
