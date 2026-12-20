// Lists (groceries, birthdays), night mode and drive times, for the MMM-HomeExtras module.
(() => {
	const $ = (id) => document.getElementById(id);
	const from = () => localStorage.getItem("home-from") || "";
	let state = null;
	let editingCommute = false;

	const setStatus = (id, text, isError = false) => {
		const el = $(id);
		el.textContent = text;
		el.classList.toggle("error", isError);
	};

	const call = async (method, path, body) => {
		const res = await fetch(`../MMM-HomeExtras/api${path}`, {
			method,
			headers: { "Content-Type": "application/json", "X-Home-Pin": localStorage.getItem("home-pin") || "" },
			body: body ? JSON.stringify(body) : undefined
		});
		if (!res.ok) {
			const error = new Error((await res.json().catch(() => ({}))).error || "Something went wrong.");
			error.status = res.status;
			throw error;
		}
		return res.json();
	};

	const el = (tag, props = {}, ...children) => {
		const node = Object.assign(document.createElement(tag), props);
		node.append(...children);
		return node;
	};

	const button = (label, className, onClick) => {
		const b = el("button", { type: "button", className, textContent: label });
		b.addEventListener("click", onClick);
		return b;
	};

	// ---------- Groceries ----------
	const renderGroceries = () => {
		const list = $("groceries");
		list.replaceChildren();
		const items = [...state.groceries].sort((a, b) => Number(a.done) - Number(b.done));
		if (items.length === 0) list.appendChild(el("li", { className: "none", textContent: "The list is empty." }));
		for (const item of items) {
			const li = el("li", { className: item.done ? "done" : "" });
			const tick = button(item.done ? "✓" : "", "tick", () => change("PATCH", `/groceries/${item.id}`, { done: !item.done }, "grocery-status"));
			tick.setAttribute("aria-label", item.done ? `Uncheck ${item.text}` : `Check off ${item.text}`);
			const text = el("span", { className: "item", textContent: item.text });
			const remove = button("✕", "x", () => change("DELETE", `/groceries/${item.id}`, null, "grocery-status"));
			remove.setAttribute("aria-label", `Remove ${item.text}`);
			li.append(tick, text, remove);
			list.appendChild(li);
		}
		$("grocery-clear").hidden = !items.some((i) => i.done);
	};

	$("grocery-add").addEventListener("submit", async (event) => {
		event.preventDefault();
		const input = $("grocery-text");
		if (!input.value.trim()) return;
		const ok = await change("POST", "/groceries", { text: input.value, by: from() }, "grocery-status");
		if (ok) input.value = "";
		input.focus();
	});
	$("grocery-clear").addEventListener("click", () => change("POST", "/groceries/clear", null, "grocery-status"));

	// ---------- Birthdays ----------
	const renderBirthdays = () => {
		const list = $("birthdays");
		list.replaceChildren();
		if (state.birthdays.length === 0) list.appendChild(el("li", { className: "none", textContent: "No birthdays yet." }));
		const sorted = [...state.birthdays].sort((a, b) => a.month - b.month || a.day - b.day);
		for (const b of sorted) {
			const date = new Date(2000, b.month - 1, b.day).toLocaleDateString(undefined, { month: "long", day: "numeric" });
			const text = el("span", { className: "msg", textContent: `🎂 ${b.name}` });
			text.appendChild(el("small", { textContent: [date, b.message].filter(Boolean).join(" · ") }));
			const remove = button("Remove", "small", async () => {
				if (window.confirm(`Remove ${b.name}'s birthday?`)) await change("DELETE", `/birthdays/${b.id}`, null, "bday-status");
			});
			list.appendChild(el("li", {}, text, remove));
		}
	};

	$("bday-add").addEventListener("submit", async (event) => {
		event.preventDefault();
		const [year, month, day] = $("bday-date").value.split("-").map(Number);
		const ok = await change(
			"POST",
			"/birthdays",
			{ name: $("bday-name").value, month, day, year: $("bday-age").checked ? year : null, message: $("bday-msg").value },
			"bday-status"
		);
		if (ok) {
			$("bday-add").reset();
			setStatus("bday-status", "Added!");
		}
	});

	// ---------- Night mode ----------
	const renderNight = () => {
		const n = state.night;
		$("night-on").checked = n.enabled;
		if (document.activeElement !== $("night-start")) TimePick.set($("night-start"), n.start);
		if (document.activeElement !== $("night-end")) TimePick.set($("night-end"), n.end);
		for (const b of document.querySelectorAll("#night-style button")) b.classList.toggle("on", b.dataset.style === n.style);
		if (document.activeElement !== $("night-dim")) $("night-dim").value = n.dim;
		$("night-dim-out").textContent = `${n.dim}%`;
		$("night-dim-box").hidden = n.style !== "dim";
	};

	let nightTimer = null;
	const saveNight = (changes) => {
		state.night = { ...state.night, ...changes };
		renderNight();
		clearTimeout(nightTimer);
		nightTimer = setTimeout(() => {
			nightTimer = null;
			change("PUT", "/night", state.night, "night-status");
		}, 300);
	};
	$("night-on").addEventListener("change", () => saveNight({ enabled: $("night-on").checked }));
	$("night-start").addEventListener("change", () => saveNight({ start: $("night-start").value }));
	$("night-end").addEventListener("change", () => saveNight({ end: $("night-end").value }));
	$("night-dim").addEventListener("input", () => saveNight({ dim: Number($("night-dim").value) }));
	for (const b of document.querySelectorAll("#night-style button")) b.addEventListener("click", () => saveNight({ style: b.dataset.style }));

	// ---------- Commute ----------
	const tripRow = (trip = { name: "", address: "" }) => {
		const name = el("input", { maxLength: 30, placeholder: "Work", value: trip.name, className: "trip-name" });
		name.setAttribute("aria-label", "Place name");
		const address = el("input", { placeholder: "Address", value: trip.address, className: "trip-address" });
		address.setAttribute("aria-label", "Place address");
		const row = el("div", { className: "trip" }, name, address);
		row.appendChild(button("✕", "x", () => {
			row.remove();
			editingCommute = true;
			$("cm-add").hidden = false;
		}));
		return row;
	};

	const renderCommute = () => {
		const c = state.commute;
		if (!editingCommute) {
			$("cm-home").value = c.home?.address || "";
			$("cm-trips").replaceChildren(...(c.trips.length ? c.trips : [{ name: "Work", address: "" }]).map(tripRow));
			TimePick.set($("cm-start"), c.start);
			TimePick.set($("cm-end"), c.end);
			$("cm-days").dataset.days = c.days;
		}
		$("cm-add").hidden = $("cm-trips").children.length >= 3;
		for (const b of document.querySelectorAll("#cm-days button")) b.classList.toggle("on", b.dataset.days === $("cm-days").dataset.days);

		const results = $("cm-results");
		results.replaceChildren();
		for (const r of c.results) {
			const right = r.error ? el("span", { className: "error", textContent: r.error }) : el("span", {}, el("b", { textContent: `${r.minutes} min` }), r.delayMinutes > 0 ? ` (+${r.delayMinutes} traffic)` : "");
			results.appendChild(el("div", { className: "result" }, el("span", { textContent: r.name }), right));
		}
		$("cm-hint").textContent = `${c.active ? "Showing on the screen now. " : `Shows on the screen ${c.days === "weekdays" ? "on weekdays" : "every day"} from ${c.start} to ${c.end}. `}${
			c.live
				? "Times include live traffic (TomTom)."
				: "Times are normal drive times without live traffic. For live traffic, add a free TomTom key in config.js (see HOME_SETUP.md)."
		} Addresses are looked up on OpenStreetMap and stay on the Pi.`;
	};

	for (const field of ["cm-home", "cm-start", "cm-end"]) $(field).addEventListener("input", () => (editingCommute = true));
	$("cm-trips").addEventListener("input", () => (editingCommute = true));
	$("cm-add").addEventListener("click", () => {
		editingCommute = true;
		$("cm-trips").appendChild(tripRow());
		$("cm-add").hidden = $("cm-trips").children.length >= 3;
	});
	for (const b of document.querySelectorAll("#cm-days button")) {
		b.addEventListener("click", () => {
			editingCommute = true;
			$("cm-days").dataset.days = b.dataset.days;
			for (const x of document.querySelectorAll("#cm-days button")) x.classList.toggle("on", x === b);
		});
	}

	$("commute-form").addEventListener("submit", async (event) => {
		event.preventDefault();
		const save = $("commute-form").querySelector("button.primary");
		save.disabled = true;
		setStatus("cm-status", "Finding the addresses and drive times…");
		const trips = [...$("cm-trips").children].map((row) => ({ name: row.querySelector(".trip-name").value || "Trip", address: row.querySelector(".trip-address").value }));
		const ok = await change("PUT", "/commute", { home: $("cm-home").value, trips, days: $("cm-days").dataset.days, start: $("cm-start").value, end: $("cm-end").value }, "cm-status", true);
		save.disabled = false;
		if (ok) {
			editingCommute = false;
			renderCommute();
			const errors = state.commute.results.filter((r) => r.error);
			setStatus("cm-status", errors.length ? errors[0].error : "Saved.", errors.length > 0);
		}
	});

	// ---------- Shared ----------
	const render = () => {
		renderGroceries();
		renderBirthdays();
		if (!nightTimer) renderNight();
		renderCommute();
	};

	/**
	 * Send a change and redraw with the answer.
	 * @param {string} method HTTP method.
	 * @param {string} path API path.
	 * @param {object|null} body JSON body.
	 * @param {string} statusId Where to show errors.
	 * @param {boolean} keepStatus Leave the status line for the caller.
	 * @returns {Promise<boolean>} true when it worked.
	 */
	const change = async (method, path, body, statusId, keepStatus = false) => {
		try {
			state = await call(method, path, body);
			if (!keepStatus) setStatus(statusId, "");
			render();
			return true;
		} catch (error) {
			setStatus(statusId, error.message, true);
			return false;
		}
	};

	const refresh = async () => {
		try {
			state = await call("GET", "/state");
		} catch {
			// Not installed on this screen (or offline): hide its parts.
			for (const id of ["night-card", "commute-card"]) $(id).hidden = true;
			document.querySelector("#tabs button[data-tab=lists]").hidden = !state;
			return;
		}
		for (const id of ["night-card", "commute-card"]) $(id).hidden = false;
		document.querySelector("#tabs button[data-tab=lists]").hidden = false;
		render();
	};

	refresh();
	setInterval(refresh, 15 * 1000);
	document.addEventListener("visibilitychange", () => {
		if (!document.hidden) refresh();
	});
})();
