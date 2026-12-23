/*
 * Turns the hour-by-hour forecast into one plain answer for the next few
 * hours: sunny, cloudy, windy, rain, snow or storms, and when.
 * Shared by the screen (MMM-WeatherOutlook.js) and the Pi (node_helper.js).
 */
(function (root, factory) {
	if (typeof module === "object" && module.exports) module.exports = factory();
	else root.WeatherOutlook = factory();
}(typeof self === "undefined" ? globalThis : self, () => {
	// Open-Meteo / WMO weather codes.
	const RAIN = new Set([51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82]);
	const SNOW = new Set([71, 73, 75, 77, 85, 86]);
	const STORM = new Set([95, 96, 99]);
	const FOG = new Set([45, 48]);

	const DEFAULTS = {
		hours: 12, // how far ahead to look
		rainChance: 40, // % chance at which rain (or snow) counts
		windyGust: 25, // mph: gusts at or over this count as windy
		windySpeed: 18, // mph: steady wind at or over this counts as windy
		cloudy: 75, // % of the sky covered to call it cloudy
		partly: 35, // % of the sky covered to call it partly cloudy
		timeFormat: 12, // 12 or 24
		units: "imperial" // "imperial" shows mph, "metric" km/h
	};

	// Worst first: what an hour, a block of hours or the summary is called by.
	const RANK = { storm: 6, snow: 5, rain: 4, cloudy: 2, fog: 2, partly: 1, sunny: 0 };
	const WET = new Set(["storm", "snow", "rain"]);

	/**
	 * What one hour looks like.
	 * @param {{code:number, pop:number, cloud:number, wind:number, gust:number}} hour one hour of forecast (wind in mph)
	 * @param {object} opts DEFAULTS, maybe changed
	 * @returns {{kind:string, windy:boolean}} kind: storm, snow, rain, fog, cloudy, partly or sunny
	 */
	const classify = (hour, opts) => {
		const pop = Number(hour.pop) || 0;
		const code = Number(hour.code);
		const likely = pop >= opts.rainChance;
		let kind;
		if (likely && STORM.has(code)) kind = "storm";
		else if (likely && SNOW.has(code)) kind = "snow";
		else if (likely && RAIN.has(code)) kind = "rain";
		else if (pop >= Math.max(60, opts.rainChance)) kind = "rain"; // very likely even if the code says otherwise
		else if (FOG.has(code)) kind = "fog";
		else if ((Number(hour.cloud) || 0) >= opts.cloudy || code === 3) kind = "cloudy";
		else if ((Number(hour.cloud) || 0) >= opts.partly || code === 2) kind = "partly";
		else kind = "sunny";
		const windy = (Number(hour.gust) || 0) >= opts.windyGust || (Number(hour.wind) || 0) >= opts.windySpeed;
		return { kind, windy };
	};

	/**
	 * The weather-icons class for a kind of weather.
	 * @param {string} kind storm, snow, rain, fog, cloudy, partly or sunny
	 * @param {boolean} windy whether it is windy
	 * @param {boolean} day daytime or night
	 * @returns {string} the class
	 */
	const icon = (kind, windy, day) => {
		switch (kind) {
			case "storm": return "wi-thunderstorm";
			case "snow": return "wi-snow";
			case "rain": return "wi-rain";
			case "fog": return "wi-fog";
			case "cloudy": return windy ? "wi-cloudy-gusts" : "wi-cloudy";
			case "partly": return windy ? day ? "wi-day-cloudy-gusts" : "wi-night-alt-cloudy-gusts" : day ? "wi-day-cloudy" : "wi-night-alt-cloudy";
			default: return windy ? day ? "wi-day-windy" : "wi-strong-wind" : day ? "wi-day-sunny" : "wi-night-clear";
		}
	};

	/**
	 * Whether two times are on the same day.
	 * @param {Date} a one time
	 * @param {Date} b another
	 * @returns {boolean} same day
	 */
	const sameDay = (a, b) => {
		return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
	};

	/**
	 * "this afternoon", "tonight", "tomorrow morning"... for an hour, seen from now.
	 * @param {Date} when the hour
	 * @param {Date} now now
	 * @returns {string} the words
	 */
	const partOfDay = (when, now) => {
		const h = when.getHours();
		const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
		if (sameDay(when, now)) {
			if (h < 5) return "overnight";
			if (h < 12) return "this morning";
			if (h < 17) return "this afternoon";
			if (h < 21) return "this evening";
			return "tonight";
		}
		if (sameDay(when, tomorrow)) {
			if (h < 5) return "overnight";
			if (h < 12) return "tomorrow morning";
			if (h < 17) return "tomorrow afternoon";
			return "tomorrow evening";
		}
		return "later";
	};

	/**
	 * "3 pm" or "15:00".
	 * @param {Date} when the hour
	 * @param {number} timeFormat 12 or 24
	 * @returns {string} the time
	 */
	const clock = (when, timeFormat) => {
		const h = when.getHours();
		if (Number(timeFormat) === 24) return `${String(h).padStart(2, "0")}:00`;
		return `${h % 12 || 12} ${h < 12 ? "am" : "pm"}`;
	};

	/**
	 * A wind speed in the screen's units.
	 * @param {number} mph the speed in mph
	 * @param {object} opts with units
	 * @returns {string} "25 mph" or "40 km/h"
	 */
	const speed = (mph, opts) => {
		return opts.units === "metric" ? `${Math.round(mph * 1.609)} km/h` : `${Math.round(mph)} mph`;
	};

	const NAMES = { storm: "Storms", snow: "Snow", rain: "Rain", fog: "Foggy", cloudy: "Cloudy", partly: "Partly cloudy", sunny: "Sunny" };
	const NOW = { storm: "Storms now", snow: "Snowing now", rain: "Raining now" };

	/**
	 * The outlook for the next few hours.
	 * @param {Array<{t:number, code:number, pop:number, cloud:number, wind:number, gust:number, day:number}>} hours forecast by hour (t in ms, wind in mph)
	 * @param {Date} now now
	 * @param {object} options changes to DEFAULTS
	 * @returns {object|null} { kind, windy, icon, headline, detail, blocks: [{ label, icon, pop }] }, or null with no forecast
	 */
	const summarize = (hours, now = new Date(), options = {}) => {
		const opts = { ...DEFAULTS, ...options };
		const start = new Date(now.getFullYear(), now.getMonth(), now.getDate(), now.getHours()).getTime();
		const ahead = (Array.isArray(hours) ? hours : [])
			.filter((h) => h && h.t >= start && h.t < start + opts.hours * 3600000)
			.sort((a, b) => a.t - b.t)
			.map((h) => ({ ...h, when: new Date(h.t), ...classify(h, opts) }));
		if (!ahead.length) return null;

		const current = ahead[0];
		const wet = ahead.filter((h) => WET.has(h.kind));
		const windyHours = ahead.filter((h) => h.windy);
		const maxGust = Math.max(...ahead.map((h) => Math.max(Number(h.gust) || 0, Number(h.wind) || 0)));
		const windNote = windyHours.length ? `gusts to ${speed(maxGust, opts)}` : "";
		let kind;
		let headline;
		let detail;
		let iconHour;

		if (wet.length) {
			kind = wet.reduce((worst, h) => (RANK[h.kind] > RANK[worst] ? h.kind : worst), wet[0].kind);
			const peak = wet.reduce((best, h) => (h.pop > best.pop ? h : best), wet[0]);
			iconHour = peak;
			if (WET.has(current.kind)) {
				headline = NOW[current.kind];
				const dry = ahead.find((h) => h.t > current.t && !WET.has(h.kind));
				const staysDry = dry && !ahead.some((h) => h.t > dry.t && WET.has(h.kind));
				detail = staysDry ? `Drying out around ${clock(dry.when, opts.timeFormat)}` : dry ? `On and off until ${partOfDay(wet[wet.length - 1].when, now)}` : `Through ${partOfDay(ahead[ahead.length - 1].when, now)}`;
			} else {
				const first = wet[0];
				headline = `${NAMES[kind]} likely ${partOfDay(first.when, now)}`;
				detail = `${Math.round(peak.pop)}% chance around ${clock(peak.when, opts.timeFormat)}`;
			}
			if (windNote) detail += ` · ${windNote}`;
		} else {
			// Dry: say what the sky does, by the most common look (ties go to the cloudier one).
			const counts = {};
			for (const h of ahead) counts[h.kind] = (counts[h.kind] || 0) + 1;
			kind = Object.keys(counts).sort((a, b) => counts[b] - counts[a] || RANK[b] - RANK[a])[0];
			iconHour = ahead.find((h) => h.kind === kind) || current;
			const day = Boolean(current.day);
			const name = kind === "sunny" && !day ? "Clear" : NAMES[kind];
			if (windyHours.length) {
				const firstWindy = windyHours[0];
				headline = firstWindy === current ? "Windy now" : `Windy ${partOfDay(firstWindy.when, now)}`;
				detail = `Gusts to ${speed(maxGust, opts)} · ${name.toLowerCase()}, no rain expected`;
			} else {
				headline = `${name} ${day ? "today" : "tonight"}`;
				detail = `No rain in the next ${ahead.length} hours`;
			}
		}

		// The next few hours in blocks of three, each shown by its worst hour.
		const blocks = [];
		for (let i = 0; i < ahead.length && blocks.length < 4; i += 3) {
			const group = ahead.slice(i, i + 3);
			const worst = group.reduce((w, h) => (RANK[h.kind] > RANK[w.kind] || (RANK[h.kind] === RANK[w.kind] && h.windy && !w.windy) ? h : w), group[0]);
			const pop = Math.max(...group.map((h) => Number(h.pop) || 0));
			blocks.push({
				label: i === 0 ? "Now" : clock(group[0].when, opts.timeFormat),
				icon: icon(worst.kind, group.some((h) => h.windy), Boolean(worst.day)),
				kind: worst.kind,
				pop: pop >= opts.rainChance ? Math.round(pop) : null
			});
		}

		const windy = windyHours.length > 0;
		return { kind, windy, icon: icon(kind, windy && !wet.length, Boolean((iconHour || current).day)), headline, detail, blocks };
	};

	/**
	 * Turns Open-Meteo's hourly answer into the hours summarize() takes.
	 * @param {object} data the API's JSON (asked with timeformat=unixtime, wind in mph)
	 * @returns {Array<object>} [{ t, code, pop, cloud, wind, gust, day }]
	 */
	const fromOpenMeteo = (data) => {
		const h = data && data.hourly;
		if (!h || !Array.isArray(h.time)) return [];
		const pick = (list, i, fallback) => (Array.isArray(list) && list[i] !== null && list[i] !== undefined ? list[i] : fallback);
		return h.time.map((t, i) => ({
			t: t * 1000,
			code: pick(h.weather_code, i, null),
			pop: pick(h.precipitation_probability, i, 0),
			cloud: pick(h.cloud_cover, i, 0),
			wind: pick(h.wind_speed_10m, i, 0),
			gust: pick(h.wind_gusts_10m, i, 0),
			day: pick(h.is_day, i, 1)
		}));
	};

	return { DEFAULTS, classify, partOfDay, summarize, fromOpenMeteo };
}));
