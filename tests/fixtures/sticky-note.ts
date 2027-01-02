// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Parkis Utama

import { vi } from "vitest";
import type UnimianPlugin from "../../src/main";
import { DEFAULT_SETTINGS } from "../../src/types/settings";
import { BasesStickyNoteView } from "../../src/views/sticky-note/BasesStickyNoteView";
import { Component, MarkdownRenderer, TFile } from "./obsidian";

/** Long enough for queued renders, animation frames and observers to finish. */
export const settle = () => new Promise((resolve) => setTimeout(resolve, 60));

const entry = (path: string, mtime = 1) => ({
	file: Object.assign(new TFile(path), { extension: "md", stat: { mtime } }),
	getValue: () => null,
});

/** Mounts the real view with no options set. Call `vi.restoreAllMocks()` after each test. */
export async function createStickyNoteHarness(paths: string[]) {
	const cachedRead = vi.fn(async (file: TFile) => `Body of ${file.basename}`);
	const app = {
		workspace: { iterateAllLeaves: () => {} },
		vault: { cachedRead },
	};
	const data = { groupedData: [{ entries: paths.map((path) => entry(path)) }] };
	const controller = { app, config: { get: () => undefined, getAsPropertyId: () => null }, data };
	const plugin = {
		app,
		settings: structuredClone(DEFAULT_SETTINGS),
		saveSettings: async () => {},
	} as unknown as UnimianPlugin;

	const intersecting = new Map<Element, () => void>();
	vi.stubGlobal(
		"IntersectionObserver",
		class {
			constructor(private readonly callback: (entries: unknown[]) => void) {}
			observe(target: Element) {
				intersecting.set(target, () => this.callback([{ target, isIntersecting: true }]));
			}
			unobserve(target: Element) {
				intersecting.delete(target);
			}
			disconnect() {
				intersecting.clear();
			}
		},
	);

	const waiting: Array<() => void> = [];
	const host = document.createElement("div");
	document.body.appendChild(host);
	const view = new BasesStickyNoteView(controller as never, host, plugin);
	view.onload();
	view.onDataUpdated();
	await settle();

	return {
		view,
		host,
		cachedRead,
		titles: () =>
			[...host.querySelectorAll(".unimian-sticky-note-title")].map((el) => el.textContent),
		setEntries(next: string[], mtime?: number) {
			data.groupedData = [{ entries: next.map((path) => entry(path, mtime)) }];
			view.onDataUpdated();
		},
		/** Scrolls every placeholder into view. */
		revealPlaceholders() {
			for (const reveal of [...intersecting.values()]) reveal();
		},
		holdRenders() {
			vi.spyOn(MarkdownRenderer, "render").mockImplementation(
				() => new Promise<void>((resolve) => waiting.push(resolve)),
			);
		},
		async releaseRenders() {
			vi.mocked(MarkdownRenderer.render).mockResolvedValue(undefined);
			for (const resolve of waiting.splice(0)) resolve();
			await settle();
		},
		liveComponents: () => Component.loaded.size,
		destroy() {
			view.onunload();
			host.remove();
		},
	};
}
