/*
 * Drive times for the morning commute card.
 *  - Addresses are looked up once, when they're saved, with OpenStreetMap's
 *    free geocoder (Nominatim).
 *  - Drive times come from TomTom when a free TomTom key is set in config.js
 *    (live traffic), or else from the free OSRM demo server (normal drive
 *    time, no live traffic).
 */
const USER_AGENT = "MagicMirror-HomeExtras/1.0 (home wall display)";
const TIMEOUT = 15000;

/**
 * @param {string} url URL to get.
 * @param {typeof fetch} fetchImpl fetch to use.
 * @returns {Promise<object>} The JSON answer.
 */
const getJson = async (url, fetchImpl = fetch) => {
	let res;
	try {
		res = await fetchImpl(url, { headers: { "User-Agent": USER_AGENT, Accept: "application/json" }, signal: AbortSignal.timeout(TIMEOUT) });
	} catch {
		throw new Error("Couldn't reach the map service. Is the Pi online?");
	}
	if (res.status === 403 || res.status === 401) throw new Error("The map service said no. If you set a TomTom key, check it in config.js.");
	if (res.status === 429) throw new Error("The map service is busy. Trying again later.");
	if (!res.ok) throw new Error(`The map service answered ${res.status}.`);
	return res.json();
};

/**
 * Turn an address into a map position.
 * @param {string} address What the person typed.
 * @param {typeof fetch} fetchImpl fetch to use.
 * @returns {Promise<{address: string, label: string, lat: number, lon: number}>} The place.
 */
const geocode = async (address, fetchImpl = fetch) => {
	const text = String(address ?? "").trim();
	if (!text) throw new Error("Please type an address.");
	const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&addressdetails=0&q=${encodeURIComponent(text)}`;
	const results = await getJson(url, fetchImpl);
	const hit = Array.isArray(results) ? results[0] : null;
	if (!hit) throw new Error(`Couldn't find "${text}" on the map. Try adding the city and state.`);
	// Keep the first parts of the name, e.g. "130, Avram Avenue, Rohnert Park".
	const label = String(hit.display_name || text).split(",").slice(0, 3).join(",")
		.trim();
	return { address: text, label, lat: Number(hit.lat), lon: Number(hit.lon) };
};

/**
 * Drive time between two places.
 * @param {object} from { lat, lon }
 * @param {object} to { lat, lon }
 * @param {object} options { tomtomKey, fetchImpl }
 * @returns {Promise<{minutes: number, normalMinutes: number|null, delayMinutes: number|null, km: number, via: string, live: boolean}>} The trip.
 */
const driveTime = async (from, to, options = {}) => {
	const fetchImpl = options.fetchImpl || fetch;
	if (options.tomtomKey) {
		const url = `https://api.tomtom.com/routing/1/calculateRoute/${from.lat},${from.lon}:${to.lat},${to.lon}/json`
		  + `?traffic=true&travelMode=car&routeType=fastest&computeTravelTimeFor=all&key=${encodeURIComponent(options.tomtomKey)}`;
		const data = await getJson(url, fetchImpl);
		const s = data.routes?.[0]?.summary;
		if (!s) throw new Error("TomTom didn't find a route.");
		const normal = s.historicTrafficTravelTimeInSeconds ?? s.noTrafficTravelTimeInSeconds ?? null;
		return {
			minutes: Math.round(s.travelTimeInSeconds / 60),
			normalMinutes: normal === null ? null : Math.round(normal / 60),
			delayMinutes: Math.round((s.trafficDelayInSeconds || 0) / 60),
			km: Math.round(s.lengthInMeters / 100) / 10,
			via: "",
			live: true
		};
	}
	const url = `https://router.project-osrm.org/route/v1/driving/${from.lon},${from.lat};${to.lon},${to.lat}?overview=false&steps=true`;
	const data = await getJson(url, fetchImpl);
	const route = data.code === "Ok" ? data.routes?.[0] : null;
	if (!route) throw new Error("Couldn't find a driving route.");
	return {
		minutes: Math.round(route.duration / 60),
		normalMinutes: null,
		delayMinutes: null,
		km: Math.round(route.distance / 100) / 10,
		via: String(route.legs?.[0]?.summary || "").split(",")[0].trim(),
		live: false
	};
};

module.exports = { geocode, driveTime };
