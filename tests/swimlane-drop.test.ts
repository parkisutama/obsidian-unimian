// @vitest-environment happy-dom
// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Parkis Utama

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resolveDropFolder } from "../src/views/swimlane/dropFolder";
import { notices } from "./fixtures/obsidian";
import { createSwimlaneHarness, type SwimlaneHarness } from "./fixtures/swimlane";

describe("resolveDropFolder", () => {
	it.each([
		[["A/Done", "B/Done"], "B/Done", "Done", { kind: "stay" }],
		[["A/Done", "B/Done"], "Inbox", "Done", { kind: "ambiguous" }],
		[["A/Done"], "Inbox", "Done", { kind: "move", path: "A/Done" }],
		[[], "Inbox", "Done", { kind: "missing" }],
		[[], "Inbox", "Root", { kind: "move", path: "" }],
		[["/"], "Inbox", "Root", { kind: "move", path: "" }],
		[["/", "Root"], "Inbox", "Root", { kind: "ambiguous" }],
		[[], "/", "Root", { kind: "stay" }],
	])("resolves %j from %s to %s", (folders, current, name, expected) => {
		expect(resolveDropFolder(folders, current, name)).toEqual(expected);
	});
});

const PATH = "Inbox/Build.md";
let harness: SwimlaneHarness | null = null;

async function mount(config: Record<string, string>, folders: string[] = [], path = PATH) {
	harness = await createSwimlaneHarness({
		notes: [{ path, status: "Todo", priority: "Low" }],
		config,
		folders,
	});
	const mutations = {
		moveToFolder: vi.fn(async (_path: string, folder: string) => ({
			ok: true,
			path: `${folder}/Build.md`,
			message: "",
		})),
		setProperties: vi.fn(async (_path: string, _values: Record<string, unknown>) => ({
			ok: true,
			message: "",
		})),
	};
	const view = harness.view as unknown as {
		mutations: typeof mutations;
		handleCardDrop(path: string, group: string, swimlane?: string): Promise<void>;
	};
	view.mutations = mutations;
	return {
		...mutations,
		drop: (group: string, swimlane?: string) => view.handleCardDrop(path, group, swimlane),
	};
}

beforeEach(() => {
	notices.length = 0;
	vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
	harness?.destroy();
	harness = null;
	vi.restoreAllMocks();
});

describe("Swimlane card drop on a property", () => {
	it.each(["status", "tags"])('empties %s when dropped on "None"', async (name) => {
		const t = await mount({ plannerGroupBy: `note.${name}` });
		await t.drop("None");
		expect(t.setProperties.mock.calls).toEqual([[PATH, { [`note.${name}`]: null }]]);
		expect(notices).toEqual([]);
	});

	it('empties the swimlane property when dropped on a "None" row', async () => {
		const t = await mount({ plannerGroupBy: "note.status", swimlaneBy: "note.priority" });
		await t.drop("Done", "None");
		expect(t.setProperties.mock.calls).toEqual([
			[PATH, { "note.status": "Done", "note.priority": null }],
		]);
	});

	it("keeps writing ordinary, tag and multi-value groups as before", async () => {
		const status = await mount({ plannerGroupBy: "note.status" });
		await status.drop("Done");
		await status.drop("Done, Later");
		expect(status.setProperties.mock.calls.map(([, values]) => values)).toEqual([
			{ "note.status": "Done" },
			{ "note.status": ["Done", "Later"] },
		]);
		harness?.destroy();
		const tags = await mount({ plannerGroupBy: "note.tags" });
		await tags.drop("work");
		expect(tags.setProperties.mock.calls[0]?.[1]).toEqual({ "note.tags": ["#work"] });
	});

	it("reports a failed write without claiming a move", async () => {
		const t = await mount({ plannerGroupBy: "note.status" });
		t.setProperties.mockResolvedValue({ ok: false, message: "locked" });
		await t.drop("Done");
		expect(notices).toEqual(['Could not update "Build". Check the console for details.']);
	});
});

describe("Swimlane card drop on a folder", () => {
	const config = { plannerGroupBy: "file.folder", swimlaneBy: "note.priority" };

	it("moves the note, then updates its other property at the new path", async () => {
		const t = await mount(config, ["A/Done"]);
		await t.drop("Done", "High");
		expect(t.moveToFolder.mock.calls).toEqual([[PATH, "A/Done"]]);
		expect(t.setProperties.mock.calls).toEqual([["A/Done/Build.md", { "note.priority": "High" }]]);
		expect(notices).toEqual([]);
	});

	it("moves to the vault root without a path separator", async () => {
		const t = await mount({ plannerGroupBy: "file.folder" });
		await t.drop("Root");
		expect(t.moveToFolder.mock.calls).toEqual([[PATH, ""]]);
	});

	it("only updates the property when the folder does not change", async () => {
		const t = await mount(config, ["A/Done", "B/Done"], "B/Done/Build.md");
		await t.drop("Done", "High");
		expect(t.moveToFolder).not.toHaveBeenCalled();
		expect(t.setProperties.mock.calls).toEqual([["B/Done/Build.md", { "note.priority": "High" }]]);
	});

	it.each([
		["a missing folder", [], 'Could not move "Build": folder "Done" was not found.'],
		[
			"an ambiguous folder name",
			["A/Done", "B/Done"],
			'Could not move "Build": more than one folder is named "Done".',
		],
	])("writes nothing for %s", async (_case, folders, notice) => {
		const t = await mount(config, folders);
		await t.drop("Done", "High");
		expect(t.moveToFolder).not.toHaveBeenCalled();
		expect(t.setProperties).not.toHaveBeenCalled();
		expect(notices).toEqual([notice]);
	});

	it("writes no property when the move fails", async () => {
		const t = await mount(config, ["A/Done"]);
		t.moveToFolder.mockResolvedValue({ ok: false, path: PATH, message: "locked" });
		await t.drop("Done", "High");
		expect(t.setProperties).not.toHaveBeenCalled();
		expect(notices).toEqual(['Could not move "Build". Check the console for details.']);
	});

	it("says where the note is when the property write fails after a move", async () => {
		const t = await mount(config, ["A/Done"]);
		t.setProperties.mockResolvedValue({ ok: false, message: "locked" });
		await t.drop("Done", "High");
		expect(t.moveToFolder).toHaveBeenCalledTimes(1);
		expect(notices).toEqual([
			'"Build" was moved to "A/Done", but its properties were not updated.',
		]);
	});
});
