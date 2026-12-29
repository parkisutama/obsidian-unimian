// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Parkis Utama

import type { Task } from "@jaeungkim/gantt-chart";
import { describe, expect, it } from "vitest";
import type { CriticalPathInput } from "../src/core/gantt/criticalPath";
import type { ShiftPlan } from "../src/core/gantt/shiftPlan";
import { scheduleText } from "../src/views/gantt/scheduleText";
import {
	buildShiftPreview,
	compareCriticalPath,
	viewShiftBlocks,
} from "../src/views/gantt/shiftPreview";

const task = (id: string, startDate: string, endDate: string): Task => ({
	id,
	name: id,
	startDate,
	endDate,
	parentId: null,
	sequence: "",
	dependencies: [],
});

describe("Gantt shift preview", () => {
	it("assigns calculated, missing-start and missing-finish view boundaries", () => {
		expect(
			Object.fromEntries(
				viewShiftBlocks({
					taskIds: ["Calculated", "Fixed", "Open"],
					calculatedDates: false,
					fixedStart: new Set(["Fixed"]),
					missingFinish: new Set(["Open"]),
				}),
			),
		).toEqual({ Fixed: "no-start", Open: "no-finish" });
		expect(
			Object.fromEntries(
				viewShiftBlocks({
					taskIds: ["Calculated"],
					calculatedDates: true,
					fixedStart: new Set(),
					missingFinish: new Set(),
				}),
			),
		).toEqual({ Calculated: "calculated" });
	});

	it("compares reserve impact on separately supplied critical path inputs", () => {
		const coverage = {
			missing: new Map(),
			undatedSuccessors: new Map(),
			undatedChildren: new Map(),
		};
		const before: CriticalPathInput = {
			tasks: [task("A", "2026-03-02", "2026-03-06"), task("B", "2026-03-09", "2026-03-11")],
			facts: new Map(),
			coverage,
		};
		const after: CriticalPathInput = {
			...before,
			tasks: [before.tasks[0]!, task("B", "2026-03-14", "2026-03-16")],
		};
		expect(compareCriticalPath(before, after, ["A", "B"])).toMatchObject({
			reserves: [],
			incomplete: false,
		});
	});

	it("shows direct edits and shifted task dates with a signed duration and relation", () => {
		const before = [task("A", "2026-03-02", "2026-03-06"), task("B", "2026-03-09", "2026-03-13")];
		const plan: ShiftPlan = {
			tasks: [task("A", "2026-03-04", "2026-03-08"), task("B", "2026-03-12", "2026-03-16")],
			directIds: ["A"],
			shifts: [
				{ id: "B", delta: 3 * 86_400_000, controlledBy: { predecessorId: "A", type: "FF" } },
			],
			blocked: [],
		};
		expect(buildShiftPreview(before, plan, 2, null, scheduleText(false))).toMatchObject({
			directCount: 1,
			noteCount: 2,
			rows: [
				{ name: "A", delta: "+2 days" },
				{
					name: "B",
					from: "12 Mar",
					to: "15 Mar",
					delta: "+3 days",
					relation: "FF · A",
				},
			],
		});
	});

	it("always names excluded notes and explains blocked deadline overruns", () => {
		const before = [task("A", "2026-03-02", "2026-03-06"), task("D", "2026-03-07", "2026-03-08")];
		const plan: ShiftPlan = {
			tasks: [task("A", "2026-03-04", "2026-03-08"), before[1]!],
			directIds: ["A"],
			shifts: [],
			blocked: [{ id: "D", reason: "deadline", shortfall: 86_400_000 }],
		};
		const preview = buildShiftPreview(before, plan, 1, null, scheduleText(false));
		expect(preview.notMoved).toEqual([{ name: "D", reason: expect.stringContaining("1 day") }]);
		expect(scheduleText(false).shift.hiddenNotes).toContain("not included");
	});

	it("shows Date & time finishes as floating times and uses the localized signed duration", () => {
		const before = [task("A", "2026-03-02T09:00", "2026-03-03T09:00")];
		const plan: ShiftPlan = {
			tasks: [task("A", "2026-03-02T11:00", "2026-03-03T11:00")],
			directIds: ["A"],
			shifts: [],
			blocked: [],
		};
		expect(buildShiftPreview(before, plan, 1, null, scheduleText(true)).rows[0]).toEqual({
			name: "A",
			from: "3 Mar, 09.00",
			to: "3 Mar, 11.00",
			delta: "+2 jam",
		});
	});

	it("marks incomplete critical impact and withholds reserve numbers", () => {
		const coverage = {
			missing: new Map([["A", [{ target: "Hidden.md", reason: "hidden" as const }]]]),
			undatedSuccessors: new Map(),
			undatedChildren: new Map(),
		};
		const input: CriticalPathInput = {
			tasks: [task("A", "2026-03-02", "2026-03-06")],
			facts: new Map(),
			coverage,
		};
		const impact = compareCriticalPath(input, input, ["A"]);
		expect(impact).toEqual({ reserves: [], newlyCritical: [], incomplete: true });
	});

	it("compares deadline reserve after a planned successor shift", () => {
		const dependencies = (targetId: string) => [{ targetId, type: "FS" as const }];
		const beforeTasks = [
			task("A", "2026-03-02", "2026-03-06"),
			{ ...task("B", "2026-03-07", "2026-03-10"), dependencies: dependencies("A") },
			{ ...task("Deadline", "2026-03-14", "2026-03-14"), dependencies: dependencies("B") },
		];
		const afterTasks = [beforeTasks[0]!, task("B", "2026-03-12", "2026-03-15"), beforeTasks[2]!];
		const coverage = {
			missing: new Map(),
			undatedSuccessors: new Map(),
			undatedChildren: new Map(),
		};
		const facts = new Map([
			[
				"Deadline",
				{
					kind: "deadline" as const,
					finished: false,
					startObserved: false,
					outdated: false,
					unreadable: false,
				},
			],
		]);
		const impact = compareCriticalPath(
			{ tasks: beforeTasks, facts, coverage },
			{ tasks: afterTasks, facts, coverage },
			["B"],
		);
		expect(impact.incomplete).toBe(false);
		const day = 86_400_000;
		expect(impact.reserves).toEqual([{ deadlineId: "Deadline", before: 4 * day, after: -day }]);
	});

	it("ignores an incomplete network that no changed task belongs to", () => {
		const link = [{ targetId: "A", type: "FS" as const }];
		const tasks = [
			task("A", "2026-03-02", "2026-03-06"),
			{ ...task("B", "2026-03-06", "2026-03-10"), dependencies: link },
			task("Other", "2026-03-02", "2026-03-06"),
			{
				...task("Other next", "2026-03-06", "2026-03-10"),
				dependencies: [{ targetId: "Other", type: "FS" as const }],
			},
		];
		const input: CriticalPathInput = {
			tasks,
			facts: new Map(),
			coverage: {
				missing: new Map([["Other", [{ target: "Hidden.md", reason: "hidden" as const }]]]),
				undatedSuccessors: new Map(),
				undatedChildren: new Map(),
			},
		};
		expect(compareCriticalPath(input, input, ["B"]).incomplete).toBe(false);
		expect(compareCriticalPath(input, input, ["Other"]).incomplete).toBe(true);
	});

	it("names a single edited task and shows the start when only that moved", () => {
		const before = [task("A", "2026-03-02", "2026-03-06")];
		const plan: ShiftPlan = {
			tasks: [task("A", "2026-03-01T00:00:00.000Z", "2026-03-06")],
			directIds: ["A"],
			shifts: [],
			blocked: [],
		};
		const { shift } = scheduleText(false);
		const preview = buildShiftPreview(before, plan, 1, null, scheduleText(false));
		expect(preview.rows).toEqual([{ name: "A", from: "2 Mar", to: "1 Mar", delta: "−1 day" }]);
		expect(shift.moveOnly(preview)).toBe("Move only A");
		expect(shift.moveOnly({ ...preview, directCount: 3 })).toBe("Move only the edited tasks (3)");
	});
});
