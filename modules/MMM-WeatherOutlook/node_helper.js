const Log = require("logger");
const NodeHelper = require("node_helper");
const { fromOpenMeteo } = require("./outlook");

const API = "https://api.open-meteo.com/v1/forecast";

/**
 * Gets the hour-by-hour forecast for the outlook card, and shares it with the screen.
 */
module.exports = NodeHelper.create({
	start () {
		this.places = new Map(); // "lat,lon" -> { lat, lon, every, hours, timer }
	},

	stop () {
		for (const place of this.places.values()) clearTimeout(place.timer);
	},

	socketNotificationReceived (notification, payload) {
		if (notification !== "OUTLOOK_START") return;
		const lat = Number(payload?.lat);
		const lon = Number(payload?.lon);
		if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;
		const key = `${lat},${lon}`;
		const known = this.places.get(key);
		if (known) {
			// A screen (re)connected: give it what we have now.
			if (known.hours) this.sendSocketNotification("OUTLOOK_HOURS", { place: key, hours: known.hours });
			return;
		}
		const every = Math.max(10, Number(payload.updateMinutes) || 30) * 60 * 1000;
		this.places.set(key, { lat, lon, every, hours: null, timer: null });
		this.load(key);
	},

	async load (key) {
		const place = this.places.get(key);
		let next = place.every;
		try {
			const url = `${API}?latitude=${place.lat}&longitude=${place.lon}`
			  + "&hourly=weather_code,precipitation_probability,cloud_cover,wind_speed_10m,wind_gusts_10m,is_day"
			  + "&wind_speed_unit=mph&timeformat=unixtime&timezone=auto&forecast_days=2";
			const res = await fetch(url, { signal: AbortSignal.timeout(20000) });
			if (!res.ok) throw new Error(`Open-Meteo answered ${res.status}`);
			const hours = fromOpenMeteo(await res.json());
			if (!hours.length) throw new Error("Open-Meteo sent no hours");
			place.hours = hours;
			this.sendSocketNotification("OUTLOOK_HOURS", { place: key, hours });
		} catch (error) {
			Log.warn(`[MMM-WeatherOutlook] ${error.message}. Trying again in 5 minutes.`);
			next = 5 * 60 * 1000;
		}
		place.timer = setTimeout(() => this.load(key), next);
	}
});
