/*
 * A month (or few-weeks) calendar grid for the middle of the screen.
 * It shows the events that the calendar module shares, in each calendar's color.
 */
Module.register("MMM-CalendarView", {
	defaults: {
		view: "month", // "month", or "weeks" to show the next few weeks bigger
		weeks: 2, // how many weeks when view is "weeks"
		firstDayOfWeek: 0, // 0 = Sunday, 1 = Monday
		maxEventsPerDay: 6, // most events listed in a day; fewer if they don't fit, then "+2 more"
		layout: "columns", // "columns" sizes the whole screen around the calendar so nothing overlaps; "none" keeps MagicMirror's layout
		width: "960px", // only used when layout is "none"
		showWeekends: true,
		defaultColor: "#7aa2f7"
	},

	start () {
		this.events = [];
		this.extraEvents = {}; // e.g. birthdays from MMM-HomeExtras
		this.scheduleMidnight();
		if (this.config.layout === "columns") {
			document.documentElement.classList.add("home-layout");
			this.watchTopRegions();
		}
	},

	/*
	 * On a tall (portrait) screen the calendar sits under the clock, lists and
	 * weather. Their height changes with what they show, so measure them and
	 * start the calendar just below the taller column.
	 */
	watchTopRegions () {
		const root = document.documentElement;
		const balance = (portrait) => {
			// In portrait the left column gets long, so messages move under the weather.
			const messages = document.querySelector(".region.top.left .module.MMM-HomeMessages, .region.top.right .module.MMM-HomeMessages.moved-right");
			if (!messages) return;
			const right = document.querySelector(".region.top.right .container");
			if (portrait && !messages.classList.contains("moved-right") && right) {
				messages.homeHome = { parent: messages.parentNode, next: messages.nextSibling };
				messages.classList.add("moved-right");
				right.appendChild(messages);
			} else if (!portrait && messages.classList.contains("moved-right") && messages.homeHome) {
				messages.homeHome.parent.insertBefore(messages, messages.homeHome.next);
				messages.classList.remove("moved-right");
			}
		};
		const measure = () => {
			const portrait = window.matchMedia("(orientation: portrait)").matches;
			balance(portrait);
			if (!portrait) {
				root.style.removeProperty("--hl-top");
				return;
			}
			const body = document.body.getBoundingClientRect();
			let bottom = 0;
			for (const region of document.querySelectorAll(".region.top.left, .region.top.right")) {
				for (const module of region.querySelectorAll(".module")) {
					if (module.offsetHeight > 0) bottom = Math.max(bottom, module.getBoundingClientRect().bottom - body.top);
				}
			}
			const gap = parseFloat(getComputedStyle(root).fontSize) * 1.6;
			root.style.setProperty("--hl-top", `${Math.round(bottom + gap)}px`);
		};
		const observer = new ResizeObserver(measure);
		const start = () => {
			for (const region of document.querySelectorAll(".region.top.left, .region.top.right")) observer.observe(region);
			measure();
		};
		if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
		else start();
		window.addEventListener("resize", measure);
	},

	getStyles () {
		return ["MMM-CalendarView.css"];
	},

	notificationReceived (notification, payload) {
		if (notification === "CALENDAR_EVENTS" && Array.isArray(payload)) {
			this.calendarEvents = payload;
			this.mergeEvents();
		}
		if (notification === "HOME_EXTRA_EVENTS" && Array.isArray(payload?.events)) {
			this.extraEvents[payload.source || "extra"] = payload.events;
			this.mergeEvents();
		}
	},

	mergeEvents () {
		this.events = [...(this.calendarEvents || []), ...Object.values(this.extraEvents).flat()];
		this.updateDom(300);
	},

	// Move "today" over at midnight.
	scheduleMidnight () {
		const now = moment();
		const wait = moment(now).add(1, "day").startOf("day").diff(now) + 1000;
		setTimeout(() => {
			this.updateDom(1000);
			this.scheduleMidnight();
		}, wait);
	},

	/**
	 * First and last day shown in the grid.
	 * @returns {{ start: moment.Moment, end: moment.Moment, month: moment.Moment }} The range.
	 */
	range () {
		const today = moment().startOf("day");
		const back = (day) => (day.day() - this.config.firstDayOfWeek + 7) % 7;
		if (this.config.view === "weeks") {
			const start = moment(today).subtract(back(today), "days");
			return { start, end: moment(start).add(this.config.weeks * 7 - 1, "days"), month: today };
		}
		const first = moment(today).startOf("month");
		const start = moment(first).subtract(back(first), "days");
		const last = moment(today).endOf("month").startOf("day");
		const end = moment(last).add(6 - back(last), "days");
		return { start, end, month: today };
	},

	/**
	 * Events that fall on each day, keyed by YYYY-MM-DD.
	 * @param {moment.Moment} start First day shown.
	 * @param {moment.Moment} end Last day shown.
	 * @returns {Map<string, object[]>} Events per day.
	 */
	eventsByDay (start, end) {
		const days = new Map();
		for (const event of this.events) {
			const from = moment(Number(event.startDate));
			// All-day events end at midnight of the next day; timed ones end when they end.
			let to = moment(Number(event.endDate));
			if (event.fullDayEvent) to.subtract(1, "ms");
			if (!to.isValid() || to.isBefore(from)) to = moment(from);
			const day = moment.max(moment(from).startOf("day"), moment(start));
			const last = moment.min(moment(to).startOf("day"), moment(end));
			while (day.isSameOrBefore(last)) {
				const key = day.format("YYYY-MM-DD");
				if (!days.has(key)) days.set(key, []);
				days.get(key).push({ ...event, multiDayStart: day.isSame(from, "day") });
				day.add(1, "day");
			}
		}
		for (const list of days.values()) {
			// All-day first, then by start time.
			list.sort((a, b) => Number(b.fullDayEvent) - Number(a.fullDayEvent) || Number(a.startDate) - Number(b.startDate));
		}
		return days;
	},

	/**
	 * In each day, hide the events that don't fit and say how many more there are.
	 * Also shortens today's "TODAY" tag to its dot when the day is too narrow for it.
	 * @param {HTMLElement} wrapper The calendar element.
	 */
	fitCells (wrapper) {
		const tag = wrapper.querySelector(".cv-today");
		if (tag) {
			tag.classList.remove("dot-only");
			if (tag.scrollWidth > tag.clientWidth + 1) tag.classList.add("dot-only");
		}
		for (const cell of wrapper.querySelectorAll(".cv-day")) {
			cell.querySelector(".cv-more")?.remove();
			const chips = [...cell.querySelectorAll(".cv-event")];
			for (const chip of chips) chip.hidden = false;
			const total = Number(cell.dataset.total || 0);
			let visible = chips.length;
			const more = document.createElement("div");
			more.className = "cv-more";
			const update = () => {
				more.textContent = `+${total - visible} more`;
				if (total > visible && !more.isConnected) cell.appendChild(more);
			};
			update();
			while (visible > 0 && cell.scrollHeight > cell.clientHeight + 1) {
				visible -= 1;
				chips[visible].hidden = true;
				update();
			}
		}
	},

	/**
	 * Month name, year, and a small line saying what's on today and this week.
	 * @param {moment.Moment} month The month shown.
	 * @param {moment.Moment} today Start of today.
	 * @returns {HTMLElement} The header.
	 */
	header (month, today) {
		const head = document.createElement("div");
		head.className = "cv-head";

		const left = document.createElement("div");
		left.className = "cv-heading";
		const pill = document.createElement("div");
		pill.className = "cv-pill";
		const dot = document.createElement("i");
		const text = document.createElement("span");
		const weekEnd = moment(today).add(7, "days");
		const startOf = (e) => moment(Number(e.startDate));
		const endOf = (e) => moment(Number(e.endDate) - (e.fullDayEvent ? 1 : 0));
		const todayCount = this.events.filter((e) => startOf(e).isBefore(moment(today).add(1, "day")) && endOf(e).isSameOrAfter(today)).length;
		const weekCount = this.events.filter((e) => startOf(e).isBefore(weekEnd) && endOf(e).isSameOrAfter(today)).length;
		const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
		const parts = [today.format("ddd D")];
		parts.push(todayCount ? `${plural(todayCount, "event")} today` : "Nothing today");
		if (weekCount > todayCount) parts.push(`${weekCount} this week`);
		text.textContent = parts.join(" · ");
		pill.append(dot, text);
		const name = document.createElement("div");
		name.className = "cv-month";
		name.textContent = month.format("MMMM");
		left.append(pill, name);

		const year = document.createElement("div");
		year.className = "cv-year";
		year.textContent = month.format("YYYY");
		head.append(left, year);
		return head;
	},

	timeLabel (event) {
		const time = moment(Number(event.startDate));
		if (globalThis.config.timeFormat === 24) return time.format("HH:mm");
		return time.format(time.minutes() === 0 ? "ha" : "h:mma").replace("m", "");
	},

	getDom () {
		const { start, end, month } = this.range();
		const byDay = this.eventsByDay(start, end);
		const today = moment().startOf("day");

		const wrapper = document.createElement("div");
		wrapper.className = `calendar-view view-${this.config.view}`;
		if (this.config.layout !== "columns") wrapper.style.width = this.config.width;

		wrapper.appendChild(this.header(month, today));

		const grid = document.createElement("div");
		grid.className = "cv-grid";
		const columns = [];
		for (let i = 0; i < 7; i++) {
			const weekday = (this.config.firstDayOfWeek + i) % 7;
			if (this.config.showWeekends || (weekday !== 0 && weekday !== 6)) columns.push(weekday);
		}
		grid.style.gridTemplateColumns = `repeat(${columns.length}, 1fr)`;

		for (const weekday of columns) {
			const head = document.createElement("div");
			head.className = "cv-weekday";
			head.textContent = moment().day(weekday).format("ddd");
			grid.appendChild(head);
		}

		for (const day = moment(start); day.isSameOrBefore(end); day.add(1, "day")) {
			if (!columns.includes(day.day())) continue;
			const cell = document.createElement("div");
			cell.className = "cv-day";
			if (day.isSame(today, "day")) cell.classList.add("today");
			if (day.isBefore(today, "day")) cell.classList.add("past");
			if (this.config.view === "month" && !day.isSame(month, "month")) cell.classList.add("other-month");
			if (day.day() === 0 || day.day() === 6) cell.classList.add("weekend");

			const top = document.createElement("div");
			top.className = "cv-top";
			const number = document.createElement("span");
			number.className = "cv-date";
			number.textContent = day.date() === 1 && this.config.view === "weeks" ? day.format("MMM D") : day.format("D");
			top.appendChild(number);
			if (day.isSame(today, "day")) {
				const tag = document.createElement("span");
				tag.className = "cv-today";
				tag.textContent = this.translate("TODAY");
				top.appendChild(tag);
			}
			cell.appendChild(top);

			const events = byDay.get(day.format("YYYY-MM-DD")) || [];
			const limit = this.config.maxEventsPerDay;
			const shown = events.length > limit ? events.slice(0, limit - 1) : events;
			cell.dataset.total = String(events.length);
			for (const event of shown) {
				const color = event.color || (event.birthday ? "var(--home-accent-2, #b49cff)" : this.config.defaultColor);
				const chip = document.createElement("div");
				chip.className = event.fullDayEvent ? "cv-event all-day" : "cv-event";
				chip.style.setProperty("--cv-color", color);
				if (!event.fullDayEvent) {
					const time = document.createElement("span");
					time.className = "cv-time";
					time.textContent = event.multiDayStart ? this.timeLabel(event) : "…";
					chip.appendChild(time);
				}
				const name = document.createElement("span");
				name.className = "cv-name";
				name.textContent = event.title;
				chip.appendChild(name);
				cell.appendChild(chip);
			}
			grid.appendChild(cell);
		}

		const panel = document.createElement("div");
		panel.className = "cv-panel";
		panel.appendChild(grid);
		wrapper.appendChild(panel);
		grid.style.gridTemplateRows = `auto repeat(${grid.querySelectorAll(".cv-day").length / columns.length}, 1fr)`;
		// Once the grid is on screen (and whenever it changes size), hide events that don't fit.
		new ResizeObserver(() => this.fitCells(wrapper)).observe(wrapper);
		document.fonts?.ready.then(() => this.fitCells(wrapper));
		setTimeout(() => this.fitCells(wrapper), 1500); // after the fade-in has finished
		return wrapper;
	}
});
