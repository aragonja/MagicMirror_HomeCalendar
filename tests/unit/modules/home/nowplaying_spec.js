import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import LastfmClient from "../../../../modules/MMM-NowPlaying/lastfm";
import SpotifyClient from "../../../../modules/MMM-NowPlaying/spotify";

const json = (status, body) => () => Promise.resolve({ status, ok: status < 300, json: () => Promise.resolve(body) });

describe("MMM-NowPlaying Last.fm", () => {
	it("returns the song marked as now playing", async () => {
		const client = new LastfmClient({
			user: "david",
			apiKey: "k",
			fetchImpl: json(200, {
				recenttracks: {
					track: [{ name: "Song", artist: { "#text": "Band" }, album: { "#text": "Album" }, image: [{ size: "small", "#text": "s.jpg" }, { size: "extralarge", "#text": "xl.jpg" }], "@attr": { nowplaying: "true" } }]
				}
			})
		});
		await expect(client.nowPlaying()).resolves.toMatchObject({ title: "Song", artist: "Band", image: "xl.jpg", playing: true });
	});

	it("returns nothing when the last song has finished", async () => {
		const client = new LastfmClient({ user: "david", apiKey: "k", fetchImpl: json(200, { recenttracks: { track: [{ name: "Old" }] } }) });
		await expect(client.nowPlaying()).resolves.toBeNull();
	});

	it("does nothing until it has a user and key", async () => {
		await expect(new LastfmClient().nowPlaying()).resolves.toBeNull();
	});
});

describe("MMM-NowPlaying Spotify", () => {
	let dir;

	beforeEach(() => {
		dir = fs.mkdtempSync(path.join(os.tmpdir(), "np-"));
	});

	afterEach(() => {
		fs.rmSync(dir, { recursive: true, force: true });
	});

	it("builds a PKCE sign-in link and finishes signing in", async () => {
		const calls = [];
		const client = new SpotifyClient(path.join(dir, "spotify.json"), {
			clientId: "abc",
			redirectUri: "http://127.0.0.1:8080/MMM-NowPlaying/callback",
			fetchImpl: (url, init) => {
				calls.push({ url, body: String(init.body) });
				return json(200, { access_token: "at", refresh_token: "rt", expires_in: 3600 })();
			}
		});
		const link = new URL(client.loginUrl());
		expect(link.searchParams.get("code_challenge_method")).toBe("S256");
		expect(link.searchParams.get("client_id")).toBe("abc");
		await client.finishLogin("the-code", link.searchParams.get("state"));
		expect(calls[0].body).toContain("code_verifier=");
		expect(client.connected).toBe(true);
		expect(new SpotifyClient(path.join(dir, "spotify.json")).connected).toBe(true);
	});

	it("refuses a sign-in it didn't start", async () => {
		const client = new SpotifyClient(path.join(dir, "spotify.json"), { clientId: "abc" });
		await expect(client.finishLogin("code", "made-up")).rejects.toThrow(/expired/);
	});

	it("reads the current song", async () => {
		fs.writeFileSync(path.join(dir, "spotify.json"), JSON.stringify({ access_token: "at", refresh_token: "rt", expires_at: Date.now() + 60000 }));
		const client = new SpotifyClient(path.join(dir, "spotify.json"), {
			clientId: "abc",
			fetchImpl: json(200, { is_playing: true, progress_ms: 1000, item: { name: "Song", duration_ms: 200000, artists: [{ name: "A" }, { name: "B" }], album: { name: "Al", images: [{ url: "big.jpg" }] } } })
		});
		await expect(client.nowPlaying()).resolves.toMatchObject({ title: "Song", artist: "A, B", image: "big.jpg", duration: 200000 });
	});
});
