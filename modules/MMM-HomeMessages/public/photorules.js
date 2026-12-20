// "Photo time": when photo art comes on by itself (schedules, no motion, motion wakes it).
(() => {
	const $ = (id) => document.getElementById(id);
	const DAYS = ["S", "M", "T", "W", "T", "F", "S"];
	const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
	let rules = null;
	let saveTimer = null;

	const call = async (method, body) => {
		const res = await fetch("../MMM-PhotoArt/api/rules", {
			method,
			headers: { "Content-Type": "application/json" },
			body: body ? JSON.stringify(body) : undefined
		});
		if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || "Something went wrong.");
		return res.json();
	};

	const setStatus = (text, isError = false) => {
		$("pr-status").textContent = text;
		$("pr-status").classList.toggle("error", isError);
	};

	const save = () => {
		clearTimeout(saveTimer);
		saveTimer = setTimeout(async () => {
			try {
				const data = await call("PUT", rules);
				saveTimer = null;
				setStatus("Saved.");
				render(data, false);
			} catch (error) {
				saveTimer = null;
				setStatus(error.message, true);
			}
		}, 400);
	};

	const scheduleRow = (s, i) => {
		// Each save brings back fresh rules from the Pi, so always change the current copy,
		// not the one this row was drawn from (that lost every change after the first).
		const current = () => rules.schedules[i];
		const row = document.createElement("div");
		row.className = "pr-row";
		const days = document.createElement("div");
		days.className = "pr-days";
		DAYS.forEach((letter, d) => {
			const b = Object.assign(document.createElement("button"), { type: "button", textContent: letter, className: s.days.includes(d) ? "on" : "" });
			b.setAttribute("aria-label", DAY_NAMES[d]);
			b.setAttribute("aria-pressed", String(s.days.includes(d)));
			b.addEventListener("click", () => {
				const sched = current();
				const on = sched.days.includes(d);
				if (on && sched.days.length === 1) return; // keep at least one day
				sched.days = on ? sched.days.filter((x) => x !== d) : [...sched.days, d].sort();
				b.classList.toggle("on", !on);
				b.setAttribute("aria-pressed", String(!on));
				save();
			});
			days.appendChild(b);
		});
		const times = document.createElement("div");
		times.className = "pr-times";
		const from = TimePick.make(s.from, "From");
		const to = TimePick.make(s.to, "Until");
		for (const input of [from, to]) {
			input.addEventListener("change", () => {
				current().from = from.value;
				current().to = to.value;
				save();
			});
		}
		const remove = Object.assign(document.createElement("button"), { type: "button", className: "x", textContent: "✕" });
		remove.setAttribute("aria-label", "Remove this photo time");
		remove.addEventListener("click", () => {
			rules.schedules.splice(i, 1);
			renderList();
			save();
		});
		times.append(from, Object.assign(document.createElement("span"), { textContent: "to" }), to, remove);
		row.append(days, times);
		return row;
	};

	const renderList = () => {
		$("pr-list").replaceChildren(...rules.schedules.map(scheduleRow));
		$("pr-add").hidden = rules.schedules.length >= 10;
	};

	const ago = (ms) => {
		const min = Math.round((Date.now() - ms) / 60000);
		if (min < 1) return "just now";
		if (min < 60) return `${min} min ago`;
		return `${Math.round(min / 60)} h ago`;
	};

	const render = (data, redrawList = true) => {
		if (!saveTimer) {
			rules = data.rules;
			if (redrawList && !$("pr-list").contains(document.activeElement)) renderList();
			$("pr-idle").checked = rules.idle.enabled;
			$("pr-idle-min").value = String(rules.idle.minutes);
			$("pr-wake").checked = rules.wake.enabled;
			$("pr-wake-min").value = String(rules.wake.minutes);
			$("pr-idle-box").hidden = !rules.idle.enabled;
			$("pr-wake-box").hidden = !rules.wake.enabled;
			$("pr-borders").checked = rules.blurBorders !== false;
		}

		const why = { schedule: "photo time", idle: "nobody's around", app: "turned on in the app", motion: "" }[data.status.reason] || "";
		const line = $("pr-now");
		line.className = `now-line${data.status.active ? " on" : ""}`;
		const text = data.status.active ? `Photos are on now${why ? ` (${why})` : ""}` : data.status.reason === "motion" ? "Calendar is showing (someone's here)" : "Calendar is showing";
		line.replaceChildren(document.createElement("i"), text);

		const url = `${location.origin}/MMM-PhotoArt/api/motion`;
		const code = Object.assign(document.createElement("code"), { textContent: url });
		const sensor = $("pr-sensor");
		if (data.motion.sensorSeen) {
			sensor.replaceChildren(`Motion sensor${data.motion.sensor ? ` (${data.motion.sensor})` : ""}: last motion ${data.motion.lastMotion ? ago(data.motion.lastMotion) : "not yet"}. Sensors report to `, code);
		} else {
			sensor.replaceChildren("No motion sensor yet. When you add one, have it call ", code, " when it sees someone (see HOME_SETUP.md). Until then, the two motion options wait for it.");
		}
	};

	$("pr-add").addEventListener("click", () => {
		rules.schedules.push({ days: [1, 2, 3, 4, 5], from: "09:00", to: "15:00" });
		renderList();
		save();
	});
	$("pr-idle").addEventListener("change", () => {
		rules.idle.enabled = $("pr-idle").checked;
		$("pr-idle-box").hidden = !rules.idle.enabled;
		save();
	});
	$("pr-idle-min").addEventListener("change", () => {
		rules.idle.minutes = Number($("pr-idle-min").value);
		save();
	});
	$("pr-wake").addEventListener("change", () => {
		rules.wake.enabled = $("pr-wake").checked;
		$("pr-wake-box").hidden = !rules.wake.enabled;
		save();
	});
	$("pr-wake-min").addEventListener("change", () => {
		rules.wake.minutes = Number($("pr-wake-min").value);
		save();
	});

	$("pr-borders").addEventListener("change", () => {
		rules.blurBorders = $("pr-borders").checked;
		save();
	});

	const refresh = async () => {
		try {
			render(await call("GET"));
			$("photo-rules").hidden = false;
		} catch {
			$("photo-rules").hidden = true; // photo art isn't on this screen
		}
	};

	refresh();
	setInterval(refresh, 15 * 1000);
	document.addEventListener("visibilitychange", () => {
		if (!document.hidden) refresh();
	});
})();
