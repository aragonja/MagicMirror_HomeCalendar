(() => {
	const api = "api";
	const COLORS = ["#7aa2f7", "#f6c177", "#9ccfd8", "#eb6f92", "#a6e3a1", "#c4a7e7", "#fab387"];
	const $ = (id) => document.getElementById(id);
	let pin = localStorage.getItem("home-pin") || "";
	let calColor = COLORS[0];
	let presets = {};
	let backgrounds = [];
	let theme = null;
	let themeTimer = null;
	let pendingTheme = {};

	$("from").value = localStorage.getItem("home-from") || "";
	const now = new Date();
	$("today-label").textContent = `${now.toLocaleDateString(undefined, { weekday: "short" })} ${now.getDate()} · Home screen`;

	const setStatus = (id, text, isError = false) => {
		const el = $(id);
		el.textContent = text;
		el.classList.toggle("error", isError);
	};

	const showPin = () => {
		$("app").hidden = true;
		$("tabs").hidden = true;
		$("pin-box").hidden = false;
		$("pin").focus();
	};

	const call = async (method, path, body) => {
		let res;
		try {
			res = await fetch(`${api}${path}`, {
				method,
				headers: { "Content-Type": "application/json", "X-Home-Pin": pin },
				body: body ? JSON.stringify(body) : undefined
			});
		} catch {
			$("offline").hidden = false;
			$("screen-down").hidden = true;
			$("live-dot").classList.add("off");
			throw new Error("Can't reach the home screen. Is it turned on?");
		}
		$("offline").hidden = true;
		if ($("screen-down").hidden) $("live-dot").classList.remove("off");
		if (res.status === 401) {
			showPin();
			throw new Error("Wrong PIN.");
		}
		if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || "Something went wrong.");
		return res.status === 204 ? null : res.json();
	};

	// ---------- Tabs ----------
	const showTab = (name) => {
		for (const section of document.querySelectorAll("section[data-tab]")) section.hidden = section.dataset.tab !== name;
		for (const button of document.querySelectorAll("#tabs button")) button.classList.toggle("on", button.dataset.tab === name);
		$("title").textContent = document.querySelector(`section[data-tab="${name}"]`)?.dataset.title || "Home";
		window.scrollTo(0, 0);
		localStorage.setItem("home-tab", name);
	};
	for (const button of document.querySelectorAll("#tabs button")) {
		button.addEventListener("click", () => showTab(button.dataset.tab));
	}

	// ---------- Rendering ----------
	const smallButton = (label, onClick) => {
		const button = Object.assign(document.createElement("button"), { type: "button", textContent: label, className: "small" });
		button.addEventListener("click", onClick);
		return button;
	};

	const emptyRow = (text) => Object.assign(document.createElement("li"), { className: "none", textContent: text });

	const renderMessages = (messages) => {
		const list = $("list");
		list.replaceChildren();
		if (messages.length === 0) list.appendChild(emptyRow("No messages right now."));
		for (const message of messages) {
			const li = document.createElement("li");
			const text = document.createElement("span");
			text.className = "msg";
			text.textContent = message.text;
			const who = [message.to && `For ${message.to}`, message.from && `from ${message.from}`].filter(Boolean).join(" · ");
			if (who) text.appendChild(Object.assign(document.createElement("small"), { textContent: who }));
			li.append(
				text,
				smallButton("Remove", async () => {
					await call("DELETE", `/messages/${encodeURIComponent(message.id)}`).catch((e) => setStatus("send-status", e.message, true));
					refresh();
				})
			);
			list.appendChild(li);
		}
	};

	const renderCalendars = (calendars) => {
		const list = $("calendars");
		list.replaceChildren();
		if (calendars.length === 0) list.appendChild(emptyRow("None added yet. Add your first one below."));
		for (const calendar of calendars) {
			const li = document.createElement("li");
			const label = document.createElement("span");
			label.className = "cal";
			const dot = document.createElement("i");
			dot.className = "dot";
			dot.style.background = calendar.color;
			dot.style.color = calendar.color;
			const name = document.createElement("span");
			name.textContent = calendar.name;
			const badge = document.createElement("em");
			badge.textContent = { google: "Google", icloud: "iCloud" }[calendar.source] || "Link";
			label.append(dot, name, badge);
			li.append(
				label,
				smallButton("Remove", async () => {
					if (!window.confirm(`Take "${calendar.name}" off the screen?`)) return;
					await call("DELETE", `/calendars/${encodeURIComponent(calendar.id)}`).catch((e) => setStatus("cal-status", e.message, true));
					refresh();
				})
			);
			list.appendChild(li);
		}
	};

	const ago = (seconds) => {
		const min = Math.round(seconds / 60);
		if (min < 60) return `${min} min ago`;
		if (min < 48 * 60) return `${Math.round(min / 60)} h ago`;
		return `${Math.round(min / 1440)} days ago`;
	};

	const renderScreen = (screen) => {
		const down = Boolean(screen && !screen.ok);
		$("screen-down").hidden = !down;
		$("live-dot").classList.toggle("off", down);
		if (!down) return;
		const seen = screen.secondsAgo === null ? "It hasn't checked in since the Pi started." : `Last seen ${ago(screen.secondsAgo)}.`;
		$("screen-down-why").textContent = screen.hidden
			? "The screen's browser is open but hidden behind another window."
			: `${seen} The screen's browser may have closed or frozen. If it doesn't come back, restart it on the Pi.`;
	};

	const render = (state) => {
		$("pin-box").hidden = true;
		$("app").hidden = false;
		$("tabs").hidden = false;

		$("people").replaceChildren(...state.people.map((name) => Object.assign(document.createElement("option"), { value: name })));
		for (const button of document.querySelectorAll(".mode button")) {
			button.classList.toggle("on", button.dataset.mode === state.mode);
		}
		renderMessages(state.messages);
		renderCalendars(state.calendars || []);
		renderScreen(state.screen);
		if (state.theme) {
			presets = state.presets || presets;
			backgrounds = state.backgrounds || [];
			// Don't undo a change that's still on its way to the screen.
			if (!themeTimer) renderLook(state.theme);
		}
	};

	const refresh = async () => {
		try {
			render(await call("GET", "/state"));
		} catch {
			// The offline banner or the PIN box already says what's wrong.
		}
	};

	// ---------- Messages ----------
	$("pin-go").addEventListener("click", () => {
		pin = $("pin").value;
		localStorage.setItem("home-pin", pin);
		refresh();
	});

	$("emoji").addEventListener("click", (event) => {
		if (event.target.tagName !== "BUTTON") return;
		$("text").value += event.target.textContent;
		$("text").focus();
	});

	$("send").addEventListener("submit", async (event) => {
		event.preventDefault();
		localStorage.setItem("home-from", $("from").value);
		try {
			await call("POST", "/messages", {
				text: $("text").value,
				to: $("to").value,
				from: $("from").value,
				hours: Number($("hours").value)
			});
			$("text").value = "";
			setStatus("send-status", "Sent! It's on the screen now.");
			refresh();
		} catch (error) {
			setStatus("send-status", error.message, true);
		}
	});

	// ---------- Calendars ----------
	for (const color of COLORS) {
		const swatch = Object.assign(document.createElement("button"), { type: "button", className: "swatch" });
		swatch.style.background = color;
		swatch.setAttribute("aria-label", `Color ${color}`);
		swatch.classList.toggle("on", color === calColor);
		swatch.addEventListener("click", () => {
			calColor = color;
			for (const s of $("cal-colors").querySelectorAll(".swatch")) s.classList.toggle("on", s === swatch);
		});
		$("cal-colors").appendChild(swatch);
	}

	for (const button of document.querySelectorAll("#source button")) {
		button.addEventListener("click", () => {
			for (const b of document.querySelectorAll("#source button")) b.classList.toggle("on", b === button);
			for (const howto of document.querySelectorAll(".howto[data-source]")) howto.hidden = howto.dataset.source !== button.dataset.source;
		});
	}

	$("add-calendar").addEventListener("submit", async (event) => {
		event.preventDefault();
		const button = $("add-calendar").querySelector("button.primary");
		button.disabled = true;
		setStatus("cal-status", "Checking the link…");
		try {
			await call("POST", "/calendars", { name: $("cal-name").value, url: $("cal-url").value, color: calColor });
			$("cal-name").value = "";
			$("cal-url").value = "";
			setStatus("cal-status", "Added! Its events show up on the screen in a few seconds.");
			refresh();
		} catch (error) {
			setStatus("cal-status", error.message, true);
		} finally {
			button.disabled = false;
		}
	});

	// ---------- Look ----------
	const ACCENTS = ["#6ee7f9", "#60a5fa", "#a78bfa", "#f472b6", "#fda4af", "#fb7185", "#fbbf24", "#fb923c", "#86efac", "#34d399", "#f5f5f5"];
	const SECONDS = ["#b49cff", "#c4b5fd", "#5eead4", "#34d399", "#fde68a", "#fb7185", "#f472b6", "#93c5fd", "#a3a3a3"];
	const BG_COLORS = ["#05070a", "#000000", "#07060f", "#0b1020", "#03060d", "#040a07", "#0c0805", "#0d0609", "#14161b", "#1b1530"];
	const photoUrl = (name) => `backgrounds/${encodeURIComponent(name)}`;

	// A row of color dots, plus a rainbow dot that opens the phone's color picker.
	const swatchRow = (id, colors, current, onPick) => {
		const row = $(id);
		row.replaceChildren();
		for (const color of colors) {
			const swatch = Object.assign(document.createElement("button"), { type: "button", className: "swatch" });
			swatch.style.background = color;
			swatch.setAttribute("aria-label", `Color ${color}`);
			swatch.classList.toggle("on", color === current);
			swatch.addEventListener("click", () => onPick(color));
			row.appendChild(swatch);
		}
		const custom = Object.assign(document.createElement("span"), { className: "swatch custom" });
		const isCustom = !colors.includes(current);
		custom.classList.toggle("on", isCustom);
		if (isCustom) custom.style.background = current;
		const input = Object.assign(document.createElement("input"), { type: "color", value: current });
		input.setAttribute("aria-label", "Pick any color");
		input.addEventListener("input", () => onPick(input.value));
		custom.appendChild(input);
		row.appendChild(custom);
	};

	const pvGrid = $("pv-grid");
	for (let i = 0; i < 35; i++) {
		const cell = document.createElement("i");
		if (i === 20) cell.className = "today";
		else if ([3, 9, 12, 16, 23, 24, 30].includes(i)) cell.className = "ev";
		pvGrid.appendChild(cell);
	}

	const FONTS = { modern: "'Space Grotesk'", soft: "Outfit", classic: "'Roboto Condensed', 'Arial Narrow', sans-serif" };

	const renderLook = (t) => {
		theme = t;
		const root = document.documentElement.style;
		root.setProperty("--accent", t.accent);
		root.setProperty("--accent-2", t.accent2);
		root.setProperty("--bg", t.bgColor);
		document.querySelector("meta[name=theme-color]").content = t.bgColor;

		const preview = $("preview");
		preview.dataset.bg = t.background;
		preview.style.setProperty("--pv-bg", t.bgColor);
		preview.style.setProperty("--pv-dim", String(t.dim / 100));
		preview.style.setProperty("--pv-glass", String(t.glass / 100));
		preview.style.setProperty("--pv-font", FONTS[t.font]);
		preview.querySelector(".pv-bg").style.backgroundImage = t.background === "photo" && t.photo ? `url("${photoUrl(t.photo)}")` : "";

		const list = $("presets");
		list.replaceChildren();
		for (const [key, p] of Object.entries(presets)) {
			const card = Object.assign(document.createElement("button"), { type: "button", className: "preset" });
			card.classList.toggle("on", t.preset === key);
			const chip = document.createElement("span");
			chip.className = "chip";
			chip.style.setProperty("--p-accent", p.accent);
			chip.style.background = `radial-gradient(80% 90% at 100% 0%, ${p.accent}55, transparent 70%), radial-gradient(70% 80% at 0% 100%, ${p.accent2}44, transparent 70%), ${p.bgColor}`;
			card.append(chip, document.createTextNode(p.name));
			card.addEventListener("click", () => setTheme({ preset: key }));
			list.appendChild(card);
		}

		swatchRow("accent", ACCENTS, t.accent, (color) => setTheme({ accent: color }));
		swatchRow("accent2", SECONDS, t.accent2, (color) => setTheme({ accent2: color }));
		swatchRow("bg-color", BG_COLORS, t.bgColor, (color) => setTheme({ bgColor: color }));

		for (const b of document.querySelectorAll("#bg-type button")) b.classList.toggle("on", b.dataset.bg === t.background);
		for (const b of document.querySelectorAll("#font button")) b.classList.toggle("on", b.dataset.font === t.font);
		$("bg-photo").hidden = t.background !== "photo";
		$("bg-color-box").hidden = t.background === "photo";

		const photos = $("photos-list");
		photos.replaceChildren();
		for (const name of backgrounds) {
			const tile = Object.assign(document.createElement("button"), { type: "button", className: "photo" });
			tile.style.backgroundImage = `url("${photoUrl(name)}")`;
			tile.classList.toggle("on", t.photo === name);
			tile.setAttribute("aria-label", "Use this picture");
			tile.addEventListener("click", () => setTheme({ photo: name, background: "photo" }));
			const remove = Object.assign(document.createElement("span"), { className: "x", textContent: "✕" });
			remove.setAttribute("role", "button");
			remove.setAttribute("aria-label", "Delete this picture");
			remove.addEventListener("click", async (event) => {
				event.stopPropagation();
				if (!window.confirm("Delete this picture from the screen?")) return;
				await call("DELETE", `/backgrounds/${encodeURIComponent(name)}`).catch((e) => setStatus("bg-status", e.message, true));
				refresh();
			});
			tile.appendChild(remove);
			photos.appendChild(tile);
		}

		if (document.activeElement !== $("qr-every")) $("qr-every").value = String(t.qrEvery ?? 30);
		if (document.activeElement !== $("qr-for")) $("qr-for").value = String(t.qrFor ?? 20);
		$("qr-for").disabled = Number($("qr-every").value) === 0;

		for (const [id, key, unit] of [["dim", "dim", "%"], ["glass", "glass", "%"], ["size", "textSize", "%"]]) {
			if (document.activeElement !== $(id)) $(id).value = t[key];
			$(`${id}-out`).textContent = `${t[key]}${unit}`;
		}
	};

	// Show a change right away, and send it to the screen a moment later.
	const setTheme = (changes) => {
		const next = { ...theme, ...changes };
		if (changes.preset && presets[changes.preset]) {
			const { accent, accent2, bgColor } = presets[changes.preset];
			Object.assign(next, { accent, accent2, bgColor });
		}
		if (["accent", "accent2", "bgColor"].some((k) => k in changes)) next.preset = "custom";
		renderLook(next);
		pendingTheme = { ...pendingTheme, ...changes };
		clearTimeout(themeTimer);
		themeTimer = setTimeout(async () => {
			const body = pendingTheme;
			pendingTheme = {};
			try {
				const result = await call("PUT", "/theme", body);
				setStatus("look-status", "");
				if (!Object.keys(pendingTheme).length) renderLook(result.theme);
			} catch (error) {
				setStatus("look-status", error.message, true);
			} finally {
				themeTimer = null;
			}
		}, 250);
	};

	for (const b of document.querySelectorAll("#bg-type button")) {
		b.addEventListener("click", () => {
			if (b.dataset.bg === "photo" && backgrounds.length === 0) {
				$("bg-file").click();
				return;
			}
			setTheme({ background: b.dataset.bg, ...(b.dataset.bg === "photo" && !theme.photo ? { photo: backgrounds[0] } : {}) });
		});
	}
	for (const b of document.querySelectorAll("#font button")) b.addEventListener("click", () => setTheme({ font: b.dataset.font }));
	$("dim").addEventListener("input", () => setTheme({ dim: Number($("dim").value) }));
	$("glass").addEventListener("input", () => setTheme({ glass: Number($("glass").value) }));
	$("size").addEventListener("input", () => setTheme({ textSize: Number($("size").value) }));
	$("look-reset").addEventListener("click", () => {
		if (window.confirm("Go back to the original Glass Night look? Your pictures stay.")) setTheme({ reset: true, ...presets.glass, preset: "glass", background: "glow", dim: 45, glass: 60, font: "modern", textSize: 100 });
	});

	// Phone photos are big (and HEIC on iPhone): turn them into a screen-sized JPEG first.
	const shrink = (file) => new Promise((resolve, reject) => {
		const img = new Image();
		const url = URL.createObjectURL(file);
		img.addEventListener("load", () => {
			const scale = Math.min(1, 2560 / Math.max(img.naturalWidth, img.naturalHeight));
			const canvas = document.createElement("canvas");
			canvas.width = Math.round(img.naturalWidth * scale);
			canvas.height = Math.round(img.naturalHeight * scale);
			canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
			URL.revokeObjectURL(url);
			canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("That picture couldn't be read."))), "image/jpeg", 0.88);
		});
		img.addEventListener("error", () => {
			URL.revokeObjectURL(url);
			reject(new Error("That picture couldn't be opened. Try a JPEG or PNG."));
		});
		img.src = url;
	});

	$("bg-file").addEventListener("change", async () => {
		const file = $("bg-file").files[0];
		$("bg-file").value = "";
		if (!file) return;
		setStatus("bg-status", "Uploading…");
		try {
			const blob = await shrink(file);
			const res = await fetch(`${api}/backgrounds`, { method: "POST", headers: { "Content-Type": "image/jpeg", "X-Home-Pin": pin }, body: blob });
			if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || "The upload didn't work.");
			const data = await res.json();
			backgrounds = data.backgrounds;
			renderLook(data.theme);
			setStatus("bg-status", "It's on the screen now.");
		} catch (error) {
			setStatus("bg-status", error.message, true);
		}
	});

	// ---------- Screen ----------
	for (const button of document.querySelectorAll(".mode button")) {
		button.addEventListener("click", async () => {
			await call("POST", "/mode", { mode: button.dataset.mode }).catch((e) => setStatus("screen-status", e.message, true));
			refresh();
		});
	}

	$("reload").addEventListener("click", async () => {
		try {
			await call("POST", "/reload");
			setStatus("screen-status", "The screen is refreshing.");
		} catch (error) {
			setStatus("screen-status", error.message, true);
		}
	});

	// ---------- Photo art albums ----------
	const photoApi = async (method, path, body) => {
		const res = await fetch(`../MMM-PhotoArt/api${path}`, {
			method,
			headers: { "Content-Type": "application/json" },
			body: body ? JSON.stringify(body) : undefined
		});
		if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || "Something went wrong.");
		return res.status === 204 ? null : res.json();
	};

	const renderAlbums = (albums) => {
		const list = $("albums");
		list.replaceChildren();
		if (albums.length === 0) list.appendChild(emptyRow("No iCloud albums yet."));
		for (const album of albums) {
			const li = document.createElement("li");
			const text = document.createElement("span");
			text.textContent = album.error ? `${album.name}: ${album.error}` : `${album.name} (${album.count} photos)`;
			if (album.error) text.classList.add("error");
			li.append(
				text,
				smallButton("Remove", async () => {
					if (!window.confirm(`Stop showing "${album.name}"?`)) return;
					await photoApi("DELETE", `/albums/${encodeURIComponent(album.token)}`).catch((e) => setStatus("album-status", e.message, true));
					refreshAlbums();
				})
			);
			list.appendChild(li);
		}
	};

	const refreshAlbums = async () => {
		try {
			const data = await photoApi("GET", "/albums");
			$("photos").hidden = false;
			renderAlbums(data.albums);
		} catch {
			$("photos").hidden = true; // photo art isn't on this screen
		}
	};

	$("album-add").addEventListener("click", async () => {
		const button = $("album-add");
		button.disabled = true;
		setStatus("album-status", "Getting the photos… this can take a minute for a big album.");
		try {
			const album = await photoApi("POST", "/albums", { link: $("album-link").value.trim() });
			$("album-link").value = "";
			setStatus("album-status", `Added "${album.name}" with ${album.count} photos.`);
		} catch (error) {
			setStatus("album-status", error.message, true);
		} finally {
			button.disabled = false;
		}
		refreshAlbums();
	});

	$("album-sync").addEventListener("click", async () => {
		setStatus("album-status", "Checking for new photos…");
		try {
			renderAlbums((await photoApi("POST", "/sync")).albums);
			setStatus("album-status", "Up to date.");
		} catch (error) {
			setStatus("album-status", error.message, true);
		}
	});

	refreshAlbums();

	// ---------- Music ----------
	const music = async (method, path, body) => {
		const res = await fetch(`../MMM-NowPlaying/api${path}`, {
			method,
			headers: { "Content-Type": "application/json" },
			body: body ? JSON.stringify(body) : undefined
		});
		if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || "Something went wrong.");
		return res.status === 204 ? null : res.json();
	};

	const refreshSpotify = async () => {
		let status;
		try {
			status = await music("GET", "/status");
		} catch {
			$("spotify").hidden = true; // the music module isn't on this screen
			return;
		}
		$("spotify").hidden = false;
		const sp = status.spotify;
		$("sp-connect").hidden = !sp.configured || sp.connected;
		$("sp-paste").hidden = !sp.configured || sp.connected;
		$("sp-disconnect").hidden = !sp.connected;
		const lines = [];
		if (sp.connected) lines.push("✓ Spotify is connected.");
		else if (sp.configured) lines.push("Spotify (Premium): tap Connect, sign in, and tap Agree.");
		else lines.push("Spotify (Premium): add your Client ID to config.js to connect (see HOME_SETUP.md).");
		if (status.lastfm.configured) lines.push(`✓ Last.fm: showing what ${status.lastfm.user} plays.`);
		else lines.push("Last.fm (free, works with Spotify Free and YouTube Music): add your Last.fm name and API key to config.js.");
		lines.push(`Showing music from: ${{ spotify: "Spotify", lastfm: "Last.fm" }[status.using] || "nothing yet"}.`);
		$("sp-text").replaceChildren(...lines.flatMap((line, i) => (i ? [document.createElement("br"), line] : [line])));
	};

	$("sp-finish").addEventListener("click", async () => {
		try {
			await music("POST", "/code", { url: $("sp-url").value.trim() });
			$("sp-url").value = "";
			setStatus("sp-status", "Spotify is connected 🎵");
		} catch (error) {
			setStatus("sp-status", error.message, true);
		}
		refreshSpotify();
	});

	$("sp-disconnect").addEventListener("click", async () => {
		if (!window.confirm("Disconnect Spotify from the screen?")) return;
		await music("POST", "/disconnect").catch((e) => setStatus("sp-status", e.message, true));
		refreshSpotify();
	});

	refreshSpotify();

	// ---------- App ----------
	// A home-screen shortcut can open a tab directly, e.g. ./?tab=lists.
	const asked = new URLSearchParams(location.search).get("tab");
	const known = (name) => Boolean(document.querySelector(`section[data-tab="${name}"]`));
	showTab(known(asked) ? asked : localStorage.getItem("home-tab") || "messages");

	// Works offline and opens instantly when installed (only over https or on the Pi itself).
	if ("serviceWorker" in navigator && window.isSecureContext) navigator.serviceWorker.register("sw.js").catch(() => {});

	// Android/desktop Chrome: offer a real Install button.
	let installPrompt = null;
	window.addEventListener("beforeinstallprompt", (event) => {
		event.preventDefault();
		installPrompt = event;
		$("install").hidden = false;
	});
	$("install").addEventListener("click", async () => {
		if (!installPrompt) return;
		installPrompt.prompt();
		await installPrompt.userChoice;
		installPrompt = null;
		$("install").hidden = true;
	});
	const ios = (/iphone|ipad|ipod/i).test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
	$("install-android").hidden = ios;
	$("install-ios").hidden = !ios && (/android/i).test(navigator.userAgent);

	// Share: a QR code of this app's address for the next phone.
	fetch("pair")
		.then((r) => r.json())
		.then((data) => {
			const here = `${location.origin}/control`;
			// Prefer the address this phone is using, unless it's the Pi itself.
			const url = (/^(localhost|127\.)/).test(location.hostname) ? data.urls[0] || here : here;
			$("pair-url").textContent = url.replace(/^https?:\/\//, "");
			$("pair-qr").src = `pair.svg?url=${encodeURIComponent(url)}`;
		})
		.catch(() => ($("share-card").hidden = true));
	const setQr = async (changes) => {
		$("qr-for").disabled = Number($("qr-every").value) === 0;
		try {
			const result = await call("PUT", "/theme", changes);
			theme = result.theme;
			setStatus("pair-status", "Saved.");
		} catch (error) {
			setStatus("pair-status", error.message, true);
		}
	};
	$("qr-every").addEventListener("change", () => setQr({ qrEvery: Number($("qr-every").value) }));
	$("qr-for").addEventListener("change", () => setQr({ qrFor: Number($("qr-for").value) }));
	$("pair-tv").addEventListener("click", async () => {
		try {
			await call("POST", "/pair/show", { seconds: 120 });
			setStatus("pair-status", "It's on the TV for 2 minutes.");
		} catch (error) {
			setStatus("pair-status", error.message, true);
		}
	});

	refresh();
	setInterval(refresh, 15 * 1000);
	document.addEventListener("visibilitychange", () => {
		if (!document.hidden) refresh();
	});
})();
