/*
 * Extras for the home screen, all set from the control app:
 *   show: "commute"   drive times in the morning
 *   show: "groceries" the shared grocery list
 *   show: "birthdays" birthdays coming up, and a celebration on the day
 * Night mode (dim, photos or sleep after bedtime) runs in whichever one is listed first.
 */
Module.register("MMM-HomeExtras", {
	defaults: {
		show: "groceries",
		maxItems: 8, // grocery items shown before "+3 more"
		birthdayDays: 14, // how far ahead birthdays show up
		tomtomKey: "", // optional free TomTom key for live traffic (see HOME_SETUP.md)
		refreshMinutes: 10 // how often drive times are checked while the commute card shows
	},

	start () {
		this.state = null;
		this.isNight = false;
		this.displayMode = "calendar";
		this.sendSocketNotification("HX_CONFIG", { tomtomKey: this.config.tomtomKey, birthdayDays: this.config.birthdayDays, refreshMinutes: this.config.refreshMinutes });
	},

	getStyles () {
		return ["MMM-HomeExtras.css"];
	},

	/** @returns {boolean} true for the instance that runs night mode and sends birthdays to the calendar. */
	isLead () {
		return MM.getModules().find((m) => m.name === this.name) === this;
	},

	notificationReceived (notification, payload) {
		if (notification === "HOME_DISPLAY_MODE" && payload?.mode && !payload.fromNightMode) this.displayMode = payload.mode;
		if (notification === "DOM_OBJECTS_CREATED" && this.isLead()) {
			this.nightTimer = setInterval(() => this.checkNight(), 30 * 1000);
		}
	},

	socketNotificationReceived (notification, payload) {
		if (notification !== "HX_STATE") return;
		const before = JSON.stringify(this.view(this.state));
		this.state = payload;
		if (this.isLead()) {
			this.checkNight();
			this.sendBirthdaysToCalendar();
		}
		if (JSON.stringify(this.view(payload)) !== before) this.updateDom(400);
	},

	/**
	 * The part of the state this card shows, to skip redrawing when nothing changed.
	 * @param {object} state Full state.
	 * @returns {object} Just this card's data.
	 */
	view (state) {
		if (!state) return null;
		if (this.config.show === "commute") return state.commute;
		if (this.config.show === "birthdays") return state.upcoming;
		return state.groceries;
	},

	// ---------- Night mode ----------

	inNight (night, now = new Date()) {
		if (!night?.enabled) return false;
		const toMin = (hhmm) => {
			const [h, m] = hhmm.split(":").map(Number);
			return h * 60 + m;
		};
		const t = now.getHours() * 60 + now.getMinutes();
		const a = toMin(night.start);
		const b = toMin(night.end);
		if (a === b) return false;
		return a < b ? t >= a && t < b : t >= a || t < b;
	},

	checkNight () {
		const night = this.state?.night;
		const on = this.inNight(night);
		const style = on ? night.style : null;
		if (style === this.nightStyle && (!on || night.dim === this.nightDim)) {
			if (on && style === "sleep") this.updateSleepClock();
			return;
		}
		// Undo the old style.
		if (this.nightStyle === "photos") this.sendNotification("HOME_DISPLAY_MODE", { mode: this.displayMode, fromNightMode: true });
		document.getElementById("home-night")?.remove();

		this.nightStyle = style;
		this.nightDim = night?.dim;
		if (!on) return;
		if (style === "photos") {
			this.sendNotification("HOME_DISPLAY_MODE", { mode: "art", fromNightMode: true });
			return;
		}
		const cover = document.createElement("div");
		cover.id = "home-night";
		cover.className = style;
		cover.style.setProperty("--night-dim", String(night.dim / 100));
		if (style === "sleep") {
			const clock = document.createElement("div");
			clock.className = "hn-clock";
			cover.appendChild(clock);
		}
		document.body.appendChild(cover);
		this.updateSleepClock();
	},

	updateSleepClock () {
		const clock = document.querySelector("#home-night .hn-clock");
		if (clock) clock.textContent = moment().format(globalThis.config.timeFormat === 24 ? "HH:mm" : "h:mm");
	},

	// ---------- Birthdays on the big calendar ----------

	sendBirthdaysToCalendar () {
		const list = (this.state?.birthdays || []).flatMap((b) => {
			const events = [];
			for (const offset of [-1, 0, 1]) {
				const year = new Date().getFullYear() + offset;
				const leap = new Date(year, 1, 29).getMonth() === 1;
				const day = b.month === 2 && b.day === 29 && !leap ? 28 : b.day;
				const start = new Date(year, b.month - 1, day);
				const turns = b.year ? ` (${year - b.year})` : "";
				events.push({ title: `🎂 ${b.name}${turns}`, startDate: String(start.getTime()), endDate: String(new Date(year, b.month - 1, day + 1).getTime()), fullDayEvent: true, birthday: true });
			}
			return events;
		});
		const key = JSON.stringify(list);
		if (key === this.sentBirthdays) return;
		this.sentBirthdays = key;
		this.sendNotification("HOME_EXTRA_EVENTS", { source: "birthdays", events: list });
	},

	// ---------- Cards ----------

	label (text) {
		const header = document.createElement("header");
		header.className = "module-header hx-label";
		header.textContent = text;
		return header;
	},

	getDom () {
		const wrapper = document.createElement("div");
		wrapper.className = `home-extras hx-${this.config.show}`;
		if (!this.state) {
			wrapper.classList.add("empty");
			return wrapper;
		}
		const build = { commute: this.commuteDom, groceries: this.groceriesDom, birthdays: this.birthdaysDom }[this.config.show];
		if (!build || !build.call(this, wrapper)) wrapper.classList.add("empty");
		return wrapper;
	},

	commuteDom (wrapper) {
		const c = this.state.commute;
		if (!c.active || c.results.length === 0) return false;
		wrapper.appendChild(this.label(c.live ? "Drive times · live traffic" : "Drive times"));
		for (const trip of c.results) {
			const row = document.createElement("div");
			row.className = "hx-trip";
			const name = document.createElement("div");
			name.className = "hx-trip-name";
			name.textContent = trip.name;
			const sub = document.createElement("div");
			sub.className = "hx-trip-sub";
			const time = document.createElement("div");
			time.className = "hx-trip-time";
			if (trip.error) {
				sub.textContent = "Can't get the drive time right now";
				time.textContent = "–";
			} else {
				const parts = [];
				if (trip.via) parts.push(`via ${trip.via}`);
				if (trip.delayMinutes > 0) parts.push(`+${trip.delayMinutes} min traffic`);
				else if (trip.live) parts.push("traffic is clear");
				sub.textContent = parts.join(" · ") || `${trip.km} km`;
				const n = document.createElement("b");
				n.textContent = String(trip.minutes);
				time.append(n, " min");
				if (trip.delayMinutes >= 10) row.classList.add("slow");
				else if (trip.delayMinutes >= 4) row.classList.add("busy");
				const leave = document.createElement("small");
				leave.textContent = `arrive ${moment().add(trip.minutes, "minutes").format(globalThis.config.timeFormat === 24 ? "HH:mm" : "h:mm a")}`;
				time.appendChild(leave);
			}
			const left = document.createElement("div");
			left.append(name, sub);
			row.append(left, time);
			wrapper.appendChild(row);
		}
		return true;
	},

	groceriesDom (wrapper) {
		const items = this.state.groceries.filter((g) => !g.done);
		if (items.length === 0) return false;
		wrapper.appendChild(this.label(`Groceries · ${items.length}`));
		const list = document.createElement("ul");
		list.className = "hx-list";
		const shown = items.length > this.config.maxItems ? items.slice(0, this.config.maxItems - 1) : items;
		for (const item of shown) {
			const li = document.createElement("li");
			li.textContent = item.text;
			list.appendChild(li);
		}
		if (shown.length < items.length) {
			const more = document.createElement("li");
			more.className = "hx-more";
			more.textContent = `+${items.length - shown.length} more`;
			list.appendChild(more);
		}
		wrapper.appendChild(list);
		return true;
	},

	birthdaysDom (wrapper) {
		const list = this.state.upcoming;
		if (list.length === 0) return false;
		const today = list.filter((b) => b.inDays === 0);
		for (const b of today) {
			const party = document.createElement("div");
			party.className = "hx-party";
			const confetti = document.createElement("div");
			confetti.className = "hx-confetti";
			for (let i = 0; i < 14; i++) confetti.appendChild(document.createElement("i"));
			const cake = document.createElement("div");
			cake.className = "hx-cake";
			cake.textContent = "🎂";
			const title = document.createElement("div");
			title.className = "hx-party-title";
			title.textContent = `Happy birthday, ${b.name}!`;
			const text = document.createElement("div");
			text.className = "hx-party-text";
			text.textContent = b.message || (b.turns ? `${b.turns} looks great on you. Have the best day!` : "Have the best day!");
			party.append(confetti, cake, title, text);
			wrapper.appendChild(party);
		}
		const later = list.filter((b) => b.inDays > 0);
		if (later.length) {
			wrapper.appendChild(this.label("Birthdays"));
			for (const b of later.slice(0, 4)) {
				const row = document.createElement("div");
				row.className = "hx-bday";
				const name = document.createElement("span");
				name.textContent = b.turns ? `${b.name} turns ${b.turns}` : b.name;
				const when = document.createElement("span");
				when.className = "hx-when";
				when.textContent = b.inDays === 1 ? "Tomorrow" : b.inDays < 7 ? moment(b.date).format("dddd") : moment(b.date).format("MMM D");
				row.append(name, when);
				wrapper.appendChild(row);
			}
		}
		return true;
	}
});
