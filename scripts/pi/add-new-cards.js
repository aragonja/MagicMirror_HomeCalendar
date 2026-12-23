/*
 * Adds cards that came with an update to config/config.js, so an update
 * shows them without editing the config by hand. Cards already in the
 * config (or taken out on purpose, see below) are left alone.
 * Run by update.sh. To keep a card out, leave its name in the config as a
 * comment, e.g. // MMM-WeatherOutlook
 */
/* eslint-disable no-console */
const fs = require("node:fs");
const path = require("node:path");

const file = path.join(__dirname, "..", "..", "config", "config.js");

const CARDS = [
	{
		name: "MMM-WeatherOutlook",
		before: "header: \"This week\"", // goes above the "This week" weather box
		block: "{\n\t\t\t// Sunny, cloudy, windy or rain over the next hours. Uses the weather module's place.\n\t\t\tmodule: \"MMM-WeatherOutlook\",\n\t\t\tposition: \"top_right\",\n\t\t\theader: \"Next few hours\"\n\t\t},\n\t\t"
	}
];

if (!fs.existsSync(file)) process.exit(0);
let text = fs.readFileSync(file, "utf8");
const eol = text.includes("\r\n") ? "\r\n" : "\n";
let changed = false;
for (const card of CARDS) {
	if (text.includes(card.name)) continue;
	const at = text.indexOf(card.before);
	const start = at < 0 ? -1 : text.lastIndexOf("{", at);
	if (start < 0) {
		console.log(`Couldn't find where to put ${card.name}. Add it to config/config.js by hand (see HOME_SETUP.md).`);
		continue;
	}
	text = text.slice(0, start) + card.block.replace(/\n/g, eol) + text.slice(start);
	changed = true;
	console.log(`Added the new ${card.name} card to config/config.js.`);
}
if (changed) {
	fs.copyFileSync(file, `${file}.before-update`);
	fs.writeFileSync(file, text);
}
