import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import MessageStore from "../../../../modules/MMM-HomeMessages/messagestore";

describe("MMM-HomeMessages message store", () => {
	let dir;
	let file;

	beforeEach(() => {
		dir = fs.mkdtempSync(path.join(os.tmpdir(), "hm-"));
		file = path.join(dir, "data", "messages.json");
	});

	afterEach(() => {
		fs.rmSync(dir, { recursive: true, force: true });
	});

	it("adds a message, trims it and saves it to disk", () => {
		const store = new MessageStore(file);
		const now = Date.now();
		const message = store.add({ text: "  Dinner's in the oven  ", from: "Dad", to: "Sam", hours: 2 }, now);
		expect(message.text).toBe("Dinner's in the oven");
		expect(message.expiresAt).toBe(now + 2 * 3600 * 1000);
		expect(new MessageStore(file).list(now)).toHaveLength(1);
	});

	it("rejects empty and too long messages", () => {
		const store = new MessageStore(file);
		expect(() => store.add({ text: "   " })).toThrow();
		expect(() => store.add({ text: "x".repeat(281) })).toThrow();
	});

	it("drops expired messages but keeps ones with no end", () => {
		const store = new MessageStore(file);
		store.add({ text: "short", hours: 1 }, 0);
		store.add({ text: "forever", hours: 0 }, 0);
		expect(store.list(2 * 3600 * 1000).map((m) => m.text)).toEqual(["forever"]);
	});

	it("keeps only the newest messages and lists newest first", () => {
		const store = new MessageStore(file, { maxMessages: 2 });
		store.add({ text: "one" }, 1);
		store.add({ text: "two" }, 2);
		store.add({ text: "three" }, 3);
		expect(store.list(4).map((m) => m.text)).toEqual(["three", "two"]);
	});

	it("removes by id and remembers the mode", () => {
		const store = new MessageStore(file);
		const { id } = store.add({ text: "hi" });
		expect(store.remove(id)).toBe(true);
		expect(store.remove(id)).toBe(false);
		store.setMode("art");
		expect(new MessageStore(file).mode).toBe("art");
		expect(() => store.setMode("disco")).toThrow();
	});
});
