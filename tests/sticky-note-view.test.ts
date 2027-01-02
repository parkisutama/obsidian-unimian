// @vitest-environment happy-dom
// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Parkis Utama

import { afterEach, describe, expect, it, vi } from "vitest";
import { Component } from "./fixtures/obsidian";
import { createStickyNoteHarness, settle } from "./fixtures/sticky-note";

type Harness = Awaited<ReturnType<typeof createStickyNoteHarness>>;
let harness: Harness | null = null;
const mount = async (paths: string[]) => {
	harness = await createStickyNoteHarness(paths);
	return harness;
};
const count = (h: Harness, selector: string) => h.host.querySelectorAll(selector).length;

afterEach(() => {
	harness?.destroy();
	harness = null;
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
	Component.loaded.clear();
});

describe("Sticky Note rendering", () => {
	it("renders one card per note and keeps unchanged cards", async () => {
		const h = await mount(["a.md", "b.md"]);
		expect(h.titles()).toEqual(["a", "b"]);
		const first = h.host.querySelector(".unimian-sticky-note-card");
		h.setEntries(["a.md", "b.md", "c.md"]);
		await settle();
		expect(h.titles()).toEqual(["a", "b", "c"]);
		expect(h.host.querySelector(".unimian-sticky-note-card")).toBe(first);
	});

	it("replaces a changed note and unloads its old content", async () => {
		const h = await mount(["a.md", "b.md"]);
		h.setEntries(["a.md"], 2);
		await settle();
		expect(h.titles()).toEqual(["a"]);
		expect(h.liveComponents()).toBe(1);
	});

	it("shows one empty message, and removes it when entries return", async () => {
		const h = await mount([]);
		h.setEntries(["a.md"]);
		await settle();
		expect(count(h, ".unimian-sticky-note-empty")).toBe(0);
		h.setEntries([]);
		await settle();
		expect(count(h, ".unimian-sticky-note-empty")).toBe(1);
		expect(h.liveComponents()).toBe(0);
	});

	it("shows each note once when updates overlap", async () => {
		const h = await mount([]);
		h.holdRenders();
		h.setEntries(["a.md", "b.md"]);
		await settle();
		h.setEntries(["a.md", "b.md", "c.md"]);
		await settle();
		await h.releaseRenders();
		expect(h.titles()).toEqual(["a", "b", "c"]);
		expect(h.liveComponents()).toBe(3);
	});

	it("shows each note once when a note is pinned during a render", async () => {
		const h = await mount([]);
		h.holdRenders();
		h.setEntries(["a.md", "b.md"]);
		await settle();
		h.host.querySelector<HTMLElement>(".unimian-sticky-note-pin-btn")?.click();
		await settle();
		await h.releaseRenders();
		expect(h.titles()).toEqual(["a", "b"]);
		expect(count(h, ".unimian-sticky-note-pin-btn.is-pinned")).toBe(1);
	});

	it("unloads every component when closed during a render", async () => {
		const h = await mount([]);
		h.holdRenders();
		h.setEntries(["a.md", "b.md"]);
		await settle();
		h.view.onunload();
		await h.releaseRenders();
		expect(h.liveComponents()).toBe(0);
		expect(count(h, ".unimian-sticky-note-card")).toBe(0);
	});

	it("keeps rendering after one note cannot be read", async () => {
		const h = await mount([]);
		h.cachedRead.mockRejectedValueOnce(new Error("unreadable"));
		h.setEntries(["a.md", "b.md"]);
		await settle();
		expect(count(h, ".unimian-sticky-note-error")).toBe(1);
		h.setEntries(["a.md", "b.md", "c.md"]);
		await settle();
		expect(h.titles()).toEqual(["a", "b", "c"]);
	});

	it("keeps rendering after a render fails", async () => {
		const error = vi.spyOn(console, "error").mockImplementation(() => {});
		const h = await mount([]);
		const broken = vi
			.spyOn(h.view as unknown as { renderCard: () => Promise<unknown> }, "renderCard")
			.mockRejectedValueOnce(new Error("broken"));
		h.setEntries(["a.md"]);
		await settle();
		expect(error).toHaveBeenCalledTimes(1);
		broken.mockRestore();
		h.setEntries(["a.md", "b.md"]);
		await settle();
		expect(h.titles()).toEqual(["a", "b"]);
	});
});

describe("Sticky Note placeholders", () => {
	const paths = Array.from({ length: 60 }, (_, i) => `${String(i).padStart(2, "0")}.md`);
	const names = paths.map((path) => path.replace(".md", ""));

	it("fills every placeholder in query order, in batches", async () => {
		const h = await mount(paths);
		expect(count(h, ".unimian-sticky-note-card-placeholder")).toBeGreaterThan(15);
		h.revealPlaceholders();
		await vi.waitFor(() => expect(h.titles()).toEqual(names));
		expect(count(h, ".unimian-sticky-note-card")).toBe(60);
		expect(h.liveComponents()).toBe(60);
	});

	it("shows each note once when an update arrives while placeholders fill", async () => {
		const h = await mount(paths);
		h.holdRenders();
		h.revealPlaceholders();
		await settle();
		h.setEntries([...paths, "60.md"]);
		await settle();
		await h.releaseRenders();
		await vi.waitFor(() => expect(h.titles().slice(0, 60)).toEqual(names));
		expect(count(h, ".unimian-sticky-note-card")).toBe(61);
	});
});
