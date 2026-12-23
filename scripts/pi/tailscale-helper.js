/*
 * Helpers for tailscale.sh:
 *   name          reads `tailscale status --json` and prints this Pi's https name (empty if https is off)
 *   qr <url>      prints a QR code of the address in the terminal, to scan with a phone
 *   address <url>  puts the address in config/config.js as appUrl, so the TV's QR code shows it
 */
/* eslint-disable no-console */
const fs = require("node:fs");
const path = require("node:path");

const [command, arg] = process.argv.slice(2);

if (command === "name") {
	let input = "";
	process.stdin.on("data", (chunk) => (input += chunk));
	process.stdin.on("end", () => {
		try {
			const status = JSON.parse(input);
			console.log((status.CertDomains || [])[0] || "");
		} catch {
			console.log("");
		}
	});
} else if (command === "qr") {
	const qrcode = require("../../modules/MMM-HomeMessages/vendor/qrcode");
	const code = qrcode(0, "L");
	code.addData(arg);
	code.make();
	const size = code.getModuleCount();
	const dark = (r, c) => r >= 0 && c >= 0 && r < size && c < size && code.isDark(r, c);
	// Two rows per line with half blocks, plus a light border so phones can read it.
	const lines = [];
	for (let r = -2; r < size + 2; r += 2) {
		let line = "";
		for (let c = -2; c < size + 2; c++) {
			const top = dark(r, c);
			const bottom = dark(r + 1, c);
			line += top && bottom ? " " : top ? "▄" : bottom ? "▀" : "█";
		}
		lines.push(line);
	}
	console.log(`\n${lines.join("\n")}\n${arg}\n`);
} else if (command === "address") {
	const file = path.join(__dirname, "..", "..", "config", "config.js");
	if (!fs.existsSync(file)) process.exit(0);
	const text = fs.readFileSync(file, "utf8");
	let next = text.replace(/appUrl:\s*"[^"]*"/, `appUrl: "${arg}"`);
	if (next === text && !text.includes(`appUrl: "${arg}"`)) {
		const at = text.search(/module:\s*"MMM-HomeMessages"/);
		const open = at < 0 ? -1 : text.indexOf("config: {", at);
		if (open < 0) {
			console.log(`Add appUrl: "${arg}" to MMM-HomeMessages in config/config.js by hand.`);
			process.exit(0);
		}
		const end = open + "config: {".length;
		const eol = text.includes("\r\n") ? "\r\n" : "\n";
		next = `${text.slice(0, end)}${eol}\t\t\t\tappUrl: "${arg}",${text.slice(end)}`;
	}
	if (next !== text) {
		fs.copyFileSync(file, `${file}.before-tailscale`);
		fs.writeFileSync(file, next);
		console.log("Put the new address in config/config.js.");
	}
}
