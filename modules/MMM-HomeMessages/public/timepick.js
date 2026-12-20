// Time pickers that always read 12-hour AM/PM (9:30 PM), whatever the phone's own clock setting.
// Values stay "HH:MM" in 24-hour form, the way the screen saves them.
window.TimePick = (() => {
	const pad = (n) => String(n).padStart(2, "0");
	const valid = (value) => /^([01]\d|2[0-3]):[0-5]\d$/.test(value || "");

	const label = (value) => {
		const [h, m] = value.split(":").map(Number);
		return `${h % 12 || 12}:${pad(m)} ${h < 12 ? "AM" : "PM"}`;
	};

	// Every 15 minutes; a saved time between those still shows as its own choice.
	const STEPS = [];
	for (let t = 0; t < 24 * 60; t += 15) STEPS.push(`${pad(Math.floor(t / 60))}:${pad(t % 60)}`);

	const set = (select, value) => {
		if (!select.options.length) select.append(...STEPS.map((v) => new Option(label(v), v)));
		const extra = select.querySelector("option.extra");
		if (extra && extra.value !== value) extra.remove();
		if (valid(value) && !select.querySelector(`option[value="${value}"]`)) {
			const option = new Option(label(value), value);
			option.className = "extra";
			const after = [...select.options].find((o) => o.value > value);
			select.insertBefore(option, after || null);
		}
		if (valid(value)) select.value = value;
	};

	const make = (value, ariaLabel) => {
		const select = document.createElement("select");
		select.className = "time";
		select.setAttribute("aria-label", ariaLabel);
		set(select, value);
		return select;
	};

	return { label, set, make };
})();
