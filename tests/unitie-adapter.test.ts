// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2027 Parkis Utama

import type { App } from "obsidian";
import { describe, expect, it, vi } from "vitest";
import {
	type UnitieSnapshot,
	unitieColumnOrder,
	watchUnitie,
} from "../src/integrations/UnitieAdapter";

const options = [
	{ id: "planned", value: "Planned" },
	{ id: "doing", value: "Doing" },
	{ id: "archived", value: "Archived", archived: true },
];

const snapshot: UnitieSnapshot = {
	getOptions: (key) => (key === "status" ? options : []),
	getOption: (key, value) =>
		key === "status" ? options.find((option) => option.value === value) : undefined,
};

describe("Unitie metadata in Swimlane", () => {
	it("uses dictionary order, preserves unknown and archived actual columns, and optionally adds active empty columns", () => {
		const actual = ["Unknown", "Archived", "Doing"];
		expect(unitieColumnOrder(snapshot, "note.status", actual, true)).toEqual([
			"Planned",
			"Doing",
			"Archived",
			"Unknown",
		]);
		expect(unitieColumnOrder(snapshot, "note.status", actual, false)).toEqual([
			"Doing",
			"Archived",
			"Unknown",
		]);
		expect(unitieColumnOrder(snapshot, "note.status", [], true)).toEqual(["Planned", "Doing"]);
	});

	it("falls back to existing alphabetical groups for unavailable metadata and non-note properties", () => {
		expect(unitieColumnOrder(undefined, "note.status", ["Z", "A"], true)).toEqual(["A", "Z"]);
		expect(unitieColumnOrder(snapshot, "formula.status", ["Z", "A"], true)).toEqual(["A", "Z"]);
	});

	it("tracks provider activation and invalidation and discards stale reads after unload", async () => {
		let lifecycle = () => {};
		let invalidated = () => {};
		const release = vi.fn();
		const offref = vi.fn();
		let resolvePending: (value: UnitieSnapshot) => void = () => {};
		const getSnapshot = vi
			.fn<() => Promise<UnitieSnapshot>>()
			.mockResolvedValueOnce(snapshot)
			.mockImplementationOnce(
				() =>
					new Promise((resolve) => {
						resolvePending = resolve;
					}),
			);
		const api = {
			version: 1,
			getSnapshot,
			subscribe(listener: () => void) {
				invalidated = listener;
				return release;
			},
		};
		let provider: { api: typeof api } | undefined;
		const app = {
			plugins: { getPlugin: () => provider },
			workspace: {
				on: (_name: string, fn: () => void) => {
					lifecycle = fn;
					return {};
				},
				offref,
			},
		} as unknown as App;
		const publish = vi.fn();
		const stop = watchUnitie(app, publish);
		expect(publish).not.toHaveBeenCalled();
		provider = { api };
		lifecycle();
		await vi.waitFor(() => expect(publish).toHaveBeenLastCalledWith(snapshot));
		invalidated();
		provider = undefined;
		lifecycle();
		await vi.waitFor(() => expect(publish).toHaveBeenLastCalledWith(undefined));
		resolvePending(snapshot);
		await Promise.resolve();
		expect(publish).toHaveBeenCalledTimes(2);
		expect(release).toHaveBeenCalledOnce();
		stop();
		expect(offref).toHaveBeenCalledOnce();
	});
});
