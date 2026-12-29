// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Parkis Utama

import type { Task } from "@jaeungkim/gantt-chart";
import { describe, expect, it } from "vitest";
import { buildLinkCoverage, findMissingPredecessors } from "../src/core/gantt/linkCoverage";

const fs = (...targets: string[]) => targets.map((targetId) => ({ targetId, type: "FS" as const }));

const task = (id: string, targets: string[] = []): Task => ({
	id,
	name: id,
	startDate: "2026-01-01",
	endDate: "2026-01-02",
	parentId: null,
	sequence: id,
	...(targets.length ? { dependencies: fs(...targets) } : {}),
});

describe("Gantt link coverage", () => {
	it("distinguishes hidden, unscheduled and unresolved predecessors", () => {
		const missing = findMissingPredecessors(
			[task("A.md"), task("B.md", ["A.md", "Hidden.md", "Undated.md"])],
			new Set(["Undated.md"]),
			[
				{ path: "B.md", target: "Typo" },
				{ path: "Undated.md", target: "Other" },
			],
		);
		expect([...missing]).toEqual([
			[
				"B.md",
				[
					{ target: "Hidden.md", reason: "hidden" },
					{ target: "Undated.md", reason: "unscheduled" },
					{ target: "Typo", reason: "unresolved" },
				],
			],
		]);
	});

	it("lists the same missing target once across link types", () => {
		const successor: Task = {
			...task("B.md"),
			dependencies: [
				{ targetId: "Hidden.md", type: "FS" },
				{ targetId: "Hidden.md", type: "FF" },
			],
		};
		const missing = findMissingPredecessors([task("A.md"), successor], new Set(), []);
		expect([...missing]).toEqual([["B.md", [{ target: "Hidden.md", reason: "hidden" }]]]);
	});

	it("classifies open undated notes under their predecessor and phase", () => {
		const coverage = buildLinkCoverage({
			tasks: [task("A.md"), task("Phase.md")],
			unscheduledIds: new Set(["U.md", "Done.md"]),
			unresolved: [],
			undated: new Map([
				["U.md", { dependencies: fs("A.md"), parentId: "Phase.md" }],
				["Done.md", { dependencies: fs("A.md"), parentId: "Phase.md" }],
			]),
			finishedIds: new Set(["Done.md"]),
		});
		expect([...coverage.undatedSuccessors]).toEqual([["A.md", ["U.md"]]]);
		expect([...coverage.undatedChildren]).toEqual([["Phase.md", ["U.md"]]]);
	});

	it("ignores missing predecessors of finished work", () => {
		const coverage = buildLinkCoverage({
			tasks: [task("A.md"), task("B.md", ["Hidden.md"])],
			unscheduledIds: new Set(),
			unresolved: [],
			undated: new Map(),
			finishedIds: new Set(["B.md"]),
		});
		expect([...coverage.missing]).toEqual([]);
	});
});
