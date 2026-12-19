(() => {
	const api = "api";
	const COLORS = ["#7aa2f7", "#f6c177", "#9ccfd8", "#eb6f92", "#a6e3a1", "#c4a7e7", "#fab387"];
	const $ = (id) => document.getElementById(id);
	let pin = localStorage.getItem("home-pin") || "";
	let calColor = COLORS[0];

	$("from").value = localStorage.getItem("home-from") || "";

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
			throw new Error("Can't reach the home screen. Is it turned on?");
		}
		$("offline").hidden = true;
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
			const who = [message.to && `for ${message.to}`, message.from && `from ${message.from}`].filter(Boolean).join(", ");
			text.textContent = who ? `${message.text} (${who})` : message.text;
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
			for (const s of document.querySelectorAll(".swatch")) s.classList.toggle("on", s === swatch);
		});
		$("cal-colors").appendChild(swatch);
	}

	for (const button of document.querySelectorAll("#source button")) {
		button.addEventListener("click", () => {
			for (const b of document.querySelectorAll("#source button")) b.classList.toggle("on", b === button);
			for (const howto of document.querySelectorAll(".howto")) howto.hidden = howto.dataset.source !== button.dataset.source;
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

	showTab(localStorage.getItem("home-tab") || "messages");
	refresh();
	setInterval(refresh, 15 * 1000);
	document.addEventListener("visibilitychange", () => {
		if (!document.hidden) refresh();
	});
})();
