const fs = require("node:fs");
const path = require("node:path");

/**
 * Downloads the photos of an iCloud shared album that has "Public Website"
 * turned on, and keeps a local copy in step with the album.
 * Uses the same requests as the album's own web page on icloud.com.
 */
class ICloudAlbum {

	/**
	 * Pull the album token out of a share link like
	 * https://www.icloud.com/sharedalbum/#B0aGWZuqDGr2rNa
	 * @param {string} link The share link.
	 * @returns {string} The token.
	 */
	static token (link) {
		const text = String(link ?? "").trim();
		const match = text.match(/sharedalbum\/?#([A-Za-z0-9_-]{10,})/)
		  || text.match(/share\.icloud\.com\/photos\/([A-Za-z0-9_-]{10,})/)
		  || text.match(/^([A-Z][A-Za-z0-9_-]{9,})$/);
		if (!match) {
			throw new Error("That isn't an iCloud shared album link. In Photos, open the shared album, tap the people icon, turn on Public Website, then Share Link.");
		}
		return match[1];
	}

	/**
	 * The server for an album, worked out from its token as icloud.com does.
	 * @param {string} token Album token.
	 * @returns {string} Base URL for the album's requests.
	 */
	static baseUrl (token) {
		const chars = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
		const decode = (s) => [...s].reduce((n, c) => n * 62 + chars.indexOf(c), 0);
		const partition = token[0] === "A" ? decode(token[1]) : decode(token.slice(1, 3));
		const server = String(partition).padStart(2, "0");
		return `https://p${server}-sharedstreams.icloud.com/${token}/sharedstreams/`;
	}

	/**
	 * @param {string} link Share link.
	 * @param {string} dir Folder to keep the photos in.
	 * @param {object} options { fetchImpl, maxWidth }
	 */
	constructor (link, dir, options = {}) {
		this.token = ICloudAlbum.token(link);
		this.dir = dir;
		this.fetch = options.fetchImpl || fetch;
		this.maxWidth = options.maxWidth || 2560;
		this.base = ICloudAlbum.baseUrl(this.token);
	}

	async post (endpoint, body) {
		for (let attempt = 0; attempt < 2; attempt++) {
			let res;
			try {
				res = await this.fetch(this.base + endpoint, {
					method: "POST",
					headers: { "Content-Type": "text/plain" },
					body: JSON.stringify(body)
				});
			} catch {
				throw new Error("Couldn't reach iCloud. Check that the screen is connected to the internet.");
			}
			const data = await res.json().catch(() => ({}));
			// iCloud answers 330 with the right server when the album lives elsewhere.
			if (res.status === 330 && data["X-Apple-MMe-Host"]) {
				this.base = `https://${data["X-Apple-MMe-Host"]}/${this.token}/sharedstreams/`;
				continue;
			}
			if (res.status === 404) throw new Error("iCloud can't find that album. Check that Public Website is still turned on.");
			if (!res.ok) throw new Error(`iCloud answered ${res.status}`);
			return data;
		}
		throw new Error("iCloud kept sending the album to another server.");
	}

	/**
	 * Pick the biggest version of a photo that's no wider than maxWidth. If that
	 * would only be a small preview, take the smallest one that's sharp enough
	 * instead (newer albums often have just a ~450px preview and a ~2700px one).
	 * @param {object} photo A photo from the album list.
	 * @returns {object|null} { checksum, width }
	 */
	pickVersion (photo) {
		const versions = Object.values(photo.derivatives || {})
			.map((d) => ({ checksum: d.checksum, width: Number(d.width) || 0 }))
			.filter((d) => d.checksum);
		if (versions.length === 0) return null;
		const fitting = versions.filter((d) => d.width <= this.maxWidth);
		const pool = fitting.length ? fitting : versions;
		const best = pool.reduce((top, d) => (d.width > top.width ? d : top));
		if (best.width >= 1280) return best;
		const sharper = versions.filter((d) => d.width > best.width).sort((a, b) => a.width - b.width);
		return sharper[0] || best;
	}

	/**
	 * Bring the local folder in step with the album.
	 * @returns {Promise<{ name: string, count: number, added: number, removed: number }>} What changed.
	 */
	async sync () {
		const stream = await this.post("webstream", { streamCtag: null });
		const photos = (stream.photos || []).filter((p) => p.mediaAssetType !== "video");
		const wanted = new Map();
		for (const photo of photos) {
			const version = this.pickVersion(photo);
			if (version) wanted.set(version.checksum, photo.photoGuid);
		}

		fs.mkdirSync(this.dir, { recursive: true });
		const have = new Set(fs.readdirSync(this.dir).filter((f) => f.endsWith(".jpg")).map((f) => f.slice(0, -4)));
		const missing = [...wanted.keys()].filter((checksum) => !have.has(checksum));

		let added = 0;
		for (let i = 0; i < missing.length; i += 25) {
			const batch = missing.slice(i, i + 25);
			const urls = await this.post("webasseturls", { photoGuids: [...new Set(batch.map((c) => wanted.get(c)))] });
			for (const checksum of batch) {
				const item = urls.items?.[checksum];
				if (!item) continue;
				const res = await this.fetch(`https://${item.url_location}${item.url_path}`);
				if (!res.ok) continue;
				const file = path.join(this.dir, `${checksum}.jpg`);
				fs.writeFileSync(`${file}.tmp`, Buffer.from(await res.arrayBuffer()));
				fs.renameSync(`${file}.tmp`, file);
				added += 1;
			}
		}

		let removed = 0;
		for (const checksum of have) {
			if (!wanted.has(checksum)) {
				fs.rmSync(path.join(this.dir, `${checksum}.jpg`), { force: true });
				removed += 1;
			}
		}
		return { name: stream.streamName || "Shared album", count: wanted.size, added, removed };
	}
}

module.exports = ICloudAlbum;
