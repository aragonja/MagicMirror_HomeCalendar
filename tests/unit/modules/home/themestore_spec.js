import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import ThemeStore from "../../../../modules/MMM-HomeMessages/themestore";

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46]);

describe("MMM-HomeMessages theme store", () => {
	let dir;
	let file;
	let photos;

	beforeEach(() => {
		dir = fs.mkdtempSync(path.join(os.tmpdir(), "theme-"));
		file = path.join(dir, "data", "theme.json");
		photos = path.join(dir, "data", "backgrounds");
	});

	afterEach(() => {
		fs.rmSync(dir, { recursive: true, force: true });
	});

	it("starts with the Glass Night look", () => {
		const store = new ThemeStore(file, photos);
		expect(store.theme).toMatchObject({ preset: "glass", accent: "#6ee7f9", background: "glow", font: "modern", textSize: 100 });
	});

	it("brings in a preset's colors, and becomes custom when a color is changed", () => {
		const store = new ThemeStore(file, photos);
		store.update({ preset: "ember" });
		expect(store.theme).toMatchObject({ preset: "ember", accent: "#fbbf24", bgColor: "#0c0805" });
		store.update({ accent: "#123456" });
		expect(store.theme).toMatchObject({ preset: "custom", accent: "#123456", bgColor: "#0c0805" });
		expect(new ThemeStore(file, photos).theme.accent).toBe("#123456");
	});

	it("keeps settings in range and rejects bad colors", () => {
		const store = new ThemeStore(file, photos);
		store.update({ glass: 500, dim: -4, textSize: 20, font: "comic", background: "plaid" });
		expect(store.theme).toMatchObject({ glass: 100, dim: 0, textSize: 80, font: "modern", background: "glow" });
		expect(() => store.update({ accent: "red; background: url(x)" })).toThrow(/#3366ff/);
		expect(() => store.update({ background: "photo" })).toThrow(/Upload a picture/);
	});

	it("keeps the QR code timing to the offered choices, and through a look reset", () => {
		const store = new ThemeStore(file, photos);
		expect(store.theme).toMatchObject({ qrEvery: 30, qrFor: 20 });
		store.update({ qrEvery: 60, qrFor: 10 });
		expect(new ThemeStore(file, photos).theme).toMatchObject({ qrEvery: 60, qrFor: 10 });
		store.update({ qrEvery: 7, qrFor: "x" });
		expect(store.theme).toMatchObject({ qrEvery: 30, qrFor: 20 });
		store.update({ qrEvery: 0 });
		store.update({ reset: true, preset: "glass" });
		expect(store.theme.qrEvery).toBe(0);
	});

	it("saves an uploaded picture, uses it, and falls back when it's deleted", () => {
		const store = new ThemeStore(file, photos);
		expect(() => store.addPhoto(Buffer.from("<html>"))).toThrow(/JPEG, PNG or WebP/);
		const name = store.addPhoto(JPEG);
		expect(name).toMatch(/\.jpg$/);
		expect(store.theme).toMatchObject({ background: "photo", photo: name });
		expect(store.photos()).toEqual([name]);
		expect(store.removePhoto("../../etc/passwd")).toBe(false);
		expect(store.removePhoto(name)).toBe(true);
		expect(store.theme).toMatchObject({ background: "glow", photo: "" });
	});
});
