/* global WeatherOutlook, config */
/*
 * A card under the current weather that says what the next few hours hold:
 * sunny, cloudy, windy, rain, snow or storms, and when.
 * It uses the same free Open-Meteo forecast as the weather modules, and the
 * same place: set lat/lon here, or it takes them from the weather module.
 */
Module.register("MMM-WeatherOutlook", {
	defaults: {
		lat: null, // leave empty to use the weather module's place
		lon: null,
		hours: 12, // how far ahead to look
		rainChance: 40, // % chance at which rain counts
		windyGust: 25, // mph: gusts at or over this count as windy
		windySpeed: 18, // mph: steady wind at or over this counts as windy
		updateMinutes: 30, // how often to get a new forecast
		showBlocks: true // the small row of the next hours under the summary
	},

	start () {
		this.hours = null;
		this.outlook = null;
		this.place = null;
		// Keep "this afternoon" and "Now" right between forecasts.
		setInterval(() => this.refresh(), 5 * 60 * 1000);
	},

	getStyles () {
		return ["weather-icons.css", "MMM-WeatherOutlook.css"];
	},

	getScripts () {
		return [this.file("outlook.js")];
	},

	notificationReceived (notification) {
		if (notification !== "ALL_MODULES_STARTED") return;
		let { lat, lon } = this.config;
		if (lat === null || lat === undefined || lon === null || lon === undefined) {
			const weather = MM.getModules().withClass("weather").filter((m) => m.config && m.config.lat !== undefined && m.config.lon !== undefined)[0];
			if (weather) ({ lat, lon } = weather.config);
		}
		if (lat === null || lat === undefined || lon === null || lon === undefined) {
			Log.warn("[MMM-WeatherOutlook] No place set: add lat and lon to its config.");
			return;
		}
		this.place = `${Number(lat)},${Number(lon)}`;
		this.sendSocketNotification("OUTLOOK_START", { lat: Number(lat), lon: Number(lon), updateMinutes: this.config.updateMinutes });
	},

	socketNotificationReceived (notification, payload) {
		if (notification !== "OUTLOOK_HOURS" || !payload || payload.place !== this.place) return;
		this.hours = payload.hours;
		this.refresh();
	},

	refresh () {
		if (!this.hours) return;
		const outlook = WeatherOutlook.summarize(this.hours, new Date(), {
			hours: this.config.hours,
			rainChance: this.config.rainChance,
			windyGust: this.config.windyGust,
			windySpeed: this.config.windySpeed,
			timeFormat: config.timeFormat,
			units: config.units
		});
		if (JSON.stringify(outlook) === JSON.stringify(this.outlook)) return;
		this.outlook = outlook;
		this.updateDom(600);
	},

	getDom () {
		const wrapper = document.createElement("div");
		wrapper.className = "weather-outlook";
		const o = this.outlook;
		if (!o) {
			wrapper.classList.add("empty");
			return wrapper;
		}
		wrapper.dataset.kind = o.kind;
		if (o.windy) wrapper.dataset.windy = "true";

		const main = document.createElement("div");
		main.className = "wo-main";
		const icon = document.createElement("span");
		icon.className = `wi ${o.icon} wo-icon`;
		const text = document.createElement("div");
		text.className = "wo-text";
		const headline = document.createElement("div");
		headline.className = "wo-headline";
		headline.textContent = o.headline;
		const detail = document.createElement("div");
		detail.className = "wo-detail";
		detail.textContent = o.detail;
		text.append(headline, detail);
		main.append(icon, text);
		wrapper.appendChild(main);

		if (this.config.showBlocks && o.blocks.length > 1) {
			const row = document.createElement("div");
			row.className = "wo-blocks";
			for (const b of o.blocks) {
				const cell = document.createElement("div");
				cell.className = `wo-block wo-${b.kind}`;
				const label = document.createElement("span");
				label.className = "wo-label";
				label.textContent = b.label;
				const bi = document.createElement("span");
				bi.className = `wi ${b.icon}`;
				cell.append(label, bi);
				if (b.pop !== null) {
					const pop = document.createElement("span");
					pop.className = "wo-pop";
					pop.textContent = `${b.pop}%`;
					cell.appendChild(pop);
				}
				row.appendChild(cell);
			}
			wrapper.appendChild(row);
		}
		return wrapper;
	}
});
