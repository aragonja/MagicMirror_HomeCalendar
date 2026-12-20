/*
 * Lets the control app open instantly and work like an installed app.
 * Phones only use this over https (for example through Tailscale) or on
 * the Pi itself; on a plain http address the app still works, just without it.
 */
const CACHE = "home-app-v2";
const SHELL = [
	"./",
	"index.html",
	"phone.css",
	"phone.js",
	"timepick.js",
	"extras.js",
	"photorules.js",
	"manifest.webmanifest",
	"icon.svg",
	"icon-192.png",
	"../modules/MMM-HomeMessages/fonts/fonts.css"
];

self.addEventListener("install", (event) => {
	event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
	event.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener("fetch", (event) => {
	const url = new URL(event.request.url);
	// Live data (and anything that changes things) always goes to the Pi.
	if (event.request.method !== "GET" || url.origin !== location.origin || url.pathname.includes("/api/") || url.pathname.includes("/backgrounds/")) return;
	// The app's own files: show the saved copy at once, and refresh it for next time.
	event.respondWith(caches.open(CACHE).then(async (cache) => {
		const saved = await cache.match(event.request, { ignoreSearch: url.pathname.endsWith("/") });
		const fresh = fetch(event.request)
			.then((res) => {
				if (res.ok) cache.put(event.request, res.clone());
				return res;
			})
			.catch(() => saved);
		return saved || fresh;
	}));
});
