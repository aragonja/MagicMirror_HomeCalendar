import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import ICloudAlbum from "../../../../modules/MMM-PhotoArt/icloud";

const reply = (status, body) => Promise.resolve({ status, ok: status < 300, json: () => Promise.resolve(body), arrayBuffer: () => Promise.resolve(new TextEncoder().encode(String(body)).buffer) });

describe("MMM-PhotoArt iCloud shared albums", () => {
	let dir;

	beforeEach(() => {
		dir = fs.mkdtempSync(path.join(os.tmpdir(), "ic-"));
	});

	afterEach(() => {
		fs.rmSync(dir, { recursive: true, force: true });
	});

	it("reads the token from a share link and explains other links", () => {
		expect(ICloudAlbum.token("https://www.icloud.com/sharedalbum/#B0aGWZuqDGr2rNa")).toBe("B0aGWZuqDGr2rNa");
		expect(() => ICloudAlbum.token("https://www.icloud.com/photos/")).toThrow(/Public Website/);
		expect(ICloudAlbum.baseUrl("B0aGWZuqDGr2rNa")).toMatch(/^https:\/\/p\d\d-sharedstreams\.icloud\.com\/B0aGWZuqDGr2rNa\/sharedstreams\/$/);
	});

	it("follows iCloud's server hint, downloads new photos and removes deleted ones", async () => {
		const calls = [];
		let askedFor;
		const fetchImpl = (url, init) => {
			calls.push(url);
			if (url.endsWith("webstream") && !url.includes("p99")) return reply(330, { "X-Apple-MMe-Host": "p99-sharedstreams.icloud.com" });
			if (url.endsWith("webstream")) {
				return reply(200, {
					streamName: "Family",
					photos: [
						{ photoGuid: "g1", derivatives: { 1: { checksum: "small1", width: "342" }, 2: { checksum: "big1", width: "2048" } } },
						{ photoGuid: "g2", mediaAssetType: "video", derivatives: { 1: { checksum: "vid", width: "1920" } } }
					]
				});
			}
			if (url.endsWith("webasseturls")) {
				askedFor = JSON.parse(init.body).photoGuids;
				return reply(200, { items: { big1: { url_location: "cvws.icloud-content.com", url_path: "/big1.jpg" } } });
			}
			return reply(200, "jpegbytes");
		};
		const albumDir = path.join(dir, "album");
		fs.mkdirSync(albumDir);
		fs.writeFileSync(path.join(albumDir, "gone.jpg"), "old");

		const result = await new ICloudAlbum("https://www.icloud.com/sharedalbum/#B0aGWZuqDGr2rNa", albumDir, { fetchImpl }).sync();
		expect(result).toEqual({ name: "Family", count: 1, added: 1, removed: 1 });
		expect(fs.readdirSync(albumDir)).toEqual(["big1.jpg"]);
		expect(calls).toContain("https://cvws.icloud-content.com/big1.jpg");
		expect(askedFor).toEqual(["g1"]);
	});

	it("says when the album isn't shared publicly", async () => {
		const album = new ICloudAlbum("B0aGWZuqDGr2rNa", dir, { fetchImpl: () => reply(404, {}) });
		await expect(album.sync()).rejects.toThrow(/Public Website/);
	});
});
