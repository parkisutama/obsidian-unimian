// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Parkis Utama

import type { DependencyType, Task } from "@jaeungkim/gantt-chart";
import { describe, expect, it } from "vitest";
import {
	planDependencyShift,
	type ShiftPlanInput,
	type ViewShiftBlock,
} from "../src/core/gantt/shiftPlan";
import type { TaskFacts } from "../src/core/gantt/taskFacts";

const DAY = 86_400_000;
const HOUR = 3_600_000;

const task = (
	id: string,
	startDate: string,
	endDate: string,
	predecessors: { id: string; type?: DependencyType }[] = [],
	parentId: string | null = null,
): Task => ({
	id,
	name: id,
	startDate,
	endDate,
	parentId,
	sequence: id,
	...(predecessors.length
		? {
				dependencies: predecessors.map(({ id: targetId, type = "FS" }) => ({
					targetId,
					type,
				})),
			}
		: {}),
});

const byId = (tasks: Task[], id: string) => tasks.find((item) => item.id === id)!;
const find = (plan: ReturnType<typeof planDependencyShift>, id: string) => byId(plan.tasks, id);
const facts = (kind: TaskFacts["kind"], finished = false): TaskFacts => ({
	kind,
	finished,
	startObserved: false,
	outdated: false,
	unreadable: false,
});
const input = (
	before: Task[],
	after: Task[],
	options: Partial<Omit<ShiftPlanInput, "before" | "after">> = {},
): ShiftPlanInput => ({
	before,
	after,
	policy: "overlap",
	facts: new Map(),
	phaseIds: new Set(),
	blocked: new Map(),
	wholeDay: () => true,
	...options,
});
const plan = (value: ShiftPlanInput) => planDependencyShift(value);

describe("Gantt dependency shift plan", () => {
	it("does not alter successors when automatic shifting is off", () => {
		const before = [
			task("A", "2026-10-01", "2026-10-03"),
			task("B", "2026-10-05", "2026-10-07", [{ id: "A" }]),
		];
		const after = [{ ...before[0]!, startDate: "2026-10-03", endDate: "2026-10-05" }, before[1]!];
		const result = plan(input(before, after, { policy: "none" }));
		expect(result.tasks).toBe(after);
		expect(result.shifts).toEqual([]);
	});

	it("repairs only an overlap and preserves the successor duration", () => {
		const before = [
			task("A", "2026-10-01", "2026-10-03"),
			task("B", "2026-10-04", "2026-10-07", [{ id: "A" }]),
		];
		const after = [{ ...before[0]!, startDate: "2026-10-04", endDate: "2026-10-06" }, before[1]!];
		const result = plan(input(before, after));
		expect(find(result, "B")).toMatchObject({ startDate: "2026-10-06", endDate: "2026-10-09" });
	});

	it("repairs overlap once per link through a chain", () => {
		const before = [
			task("A", "2026-10-01", "2026-10-03"),
			task("B", "2026-10-03", "2026-10-05", [{ id: "A" }]),
			task("C", "2026-10-05", "2026-10-07", [{ id: "B" }]),
		];
		const after = [
			{ ...before[0]!, startDate: "2026-10-03", endDate: "2026-10-05" },
			before[1]!,
			before[2]!,
		];
		const result = plan(input(before, after));
		expect(find(result, "B")).toMatchObject({ startDate: "2026-10-05", endDate: "2026-10-07" });
		expect(find(result, "C")).toMatchObject({ startDate: "2026-10-07", endDate: "2026-10-09" });
	});

	it("keeps an existing positive gap unchanged through a chain", () => {
		const before = [
			task("A", "2026-10-01", "2026-10-03"),
			task("B", "2026-10-05", "2026-10-07", [{ id: "A" }]),
			task("C", "2026-10-10", "2026-10-11", [{ id: "B" }]),
		];
		const after = [
			{ ...before[0]!, startDate: "2026-10-04", endDate: "2026-10-06" },
			before[1]!,
			before[2]!,
		];
		const result = plan(input(before, after, { policy: "maintain-gap" }));
		expect(find(result, "B")).toMatchObject({ startDate: "2026-10-08", endDate: "2026-10-10" });
		expect(find(result, "C")).toMatchObject({ startDate: "2026-10-13", endDate: "2026-10-14" });
	});

	it("uses the latest required start at a diamond join", () => {
		const before = [
			task("A", "2026-10-01", "2026-10-02"),
			task("B", "2026-10-03", "2026-10-05", [{ id: "A" }]),
			task("C", "2026-10-03", "2026-10-05", [{ id: "A" }]),
			task("D", "2026-10-06", "2026-10-08", [{ id: "B" }, { id: "C" }]),
		];
		const after = [
			{ ...before[0]!, startDate: "2026-10-03", endDate: "2026-10-04" },
			before[1]!,
			{ ...before[2]!, startDate: "2026-10-07", endDate: "2026-10-09" },
			before[3]!,
		];
		const result = plan(input(before, after, { policy: "maintain-gap" }));
		expect(find(result, "B").startDate).toBe("2026-10-05");
		expect(find(result, "C").startDate).toBe("2026-10-07");
		expect(find(result, "D")).toMatchObject({ startDate: "2026-10-10", endDate: "2026-10-12" });
	});

	it.each(["overlap", "maintain-gap"] as const)(
		"keeps a fixed task's dates and passes no movement to its successor under %s",
		(policy) => {
			const before = [
				task("A", "2026-10-01", "2026-10-03"),
				task("B", "2026-10-04", "2026-10-06", [{ id: "A" }]),
				task("C", "2026-10-07", "2026-10-08", [{ id: "B" }]),
			];
			const after = [
				{ ...before[0]!, startDate: "2026-10-03", endDate: "2026-10-05" },
				before[1]!,
				before[2]!,
			];
			const result = plan(
				input(before, after, {
					policy,
					blocked: new Map([["B", "no-start"]]),
				}),
			);
			expect(find(result, "B")).toMatchObject({
				startDate: "2026-10-04",
				endDate: "2026-10-06",
			});
			expect(find(result, "C")).toMatchObject({
				startDate: "2026-10-07",
				endDate: "2026-10-08",
			});
		},
	);

	it.each([
		["FS", "2026-01-12"],
		["SS", "2026-01-07"],
		["FF", "2026-01-09"],
		["SF", "2026-01-04"],
	] as const)("repairs a violated %s link by the minimum", (type, start) => {
		const before = [
			task("A", "2026-01-05", "2026-01-10"),
			task(
				"B",
				type === "SF"
					? "2026-01-02"
					: type === "FF"
						? "2026-01-07"
						: type === "FS"
							? "2026-01-10"
							: "2026-01-05",
				type === "SF"
					? "2026-01-05"
					: type === "FF"
						? "2026-01-10"
						: type === "FS"
							? "2026-01-13"
							: "2026-01-08",
				[{ id: "A", type }],
			),
		];
		const after = [{ ...before[0]!, startDate: "2026-01-07", endDate: "2026-01-12" }, before[1]!];
		const result = plan(input(before, after));
		expect(find(result, "B").startDate).toBe(start);
		expect(result.shifts[0]!.controlledBy).toEqual({ predecessorId: "A", type });
	});

	it("returns no shifts and the same task objects when nothing downstream is affected", () => {
		const before = [task("A", "2026-01-05", "2026-01-10"), task("B", "2026-01-12", "2026-01-15")];
		const after = [{ ...before[0]!, startDate: "2026-01-07", endDate: "2026-01-12" }, before[1]!];
		const result = plan(input(before, after));
		expect(result.shifts).toEqual([]);
		expect(result.tasks).toBe(after);
	});

	it("does not repair an unrelated older conflict when the moved predecessor is satisfied", () => {
		const before = [
			task("A", "2026-01-01", "2026-01-03"),
			task("U", "2026-01-04", "2026-01-06"),
			task("B", "2026-01-04", "2026-01-06", [{ id: "A" }, { id: "U" }]),
		];
		const after = [
			{ ...before[0]!, startDate: "2026-01-02", endDate: "2026-01-04" },
			before[1]!,
			before[2]!,
		];
		expect(plan(input(before, after)).shifts).toEqual([]);
	});

	it("moves FS and FF successors on a finish resize under maintain-gap, but not SS and SF", () => {
		const before = [
			task("A", "2026-01-01", "2026-01-05"),
			task("FS", "2026-01-05", "2026-01-07", [{ id: "A", type: "FS" }]),
			task("FF", "2026-01-03", "2026-01-05", [{ id: "A", type: "FF" }]),
			task("SS", "2026-01-01", "2026-01-03", [{ id: "A", type: "SS" }]),
			task("SF", "2026-01-01", "2026-01-03", [{ id: "A", type: "SF" }]),
		];
		const after = [{ ...before[0]!, endDate: "2026-01-07" }, ...before.slice(1)];
		const result = plan(input(before, after, { policy: "maintain-gap" }));
		expect(result.shifts.map(({ id, delta }) => [id, delta])).toEqual([
			["FF", 2 * DAY],
			["FS", 2 * DAY],
		]);
		expect(find(result, "SS")).toBe(before[3]);
		expect(find(result, "SF")).toBe(before[4]);
	});

	it("does not pull a successor earlier than another satisfied predecessor allows", () => {
		const before = [
			task("A", "2026-01-01", "2026-01-03"),
			task("U", "2026-01-07", "2026-01-09"),
			task("B", "2026-01-10", "2026-01-12", [{ id: "A" }, { id: "U" }]),
		];
		const after = [{ ...before[0]!, endDate: "2026-01-01" }, before[1]!, before[2]!];
		const result = plan(input(before, after, { policy: "maintain-gap" }));
		expect(find(result, "B").startDate).toBe("2026-01-09");
		expect(result.shifts).toMatchObject([{ id: "B", delta: -DAY }]);
	});

	it("returns a Date successor to its date after +5h then -5h", () => {
		const setup = (edits: number[], successor: Task, wholeDay: boolean) => {
			const before = [task("A", "2026-01-05T09:00", "2026-01-10T21:00"), successor];
			let current = before[0]!;
			for (const hours of edits) {
				current = {
					...current,
					endDate: new Date(Date.parse(`${current.endDate}Z`) + hours * HOUR)
						.toISOString()
						.slice(0, 16),
				};
			}
			const result = plan(
				input(before, [current, before[1]!], {
					policy: "maintain-gap",
					wholeDay: () => wholeDay,
				}),
			);
			return { start: find(result, "B").startDate, delta: result.shifts[0]?.delta };
		};
		const dateSuccessor = task("B", "2026-01-12", "2026-01-14", [{ id: "A" }]);
		expect(setup([5], dateSuccessor, true).start).toBe("2026-01-13");
		expect(setup([5, -5], dateSuccessor, true).start).toBe("2026-01-12");
		const timedSuccessor = task("B", "2026-01-12T09:00", "2026-01-14T09:00", [{ id: "A" }]);
		expect(setup([5], timedSuccessor, false).delta).toBe(5 * HOUR);
	});

	it("treats a milestone as the end of its day", () => {
		const shiftOf = (finish: string) => {
			const before = [
				task("A", "2026-01-05", "2026-01-12"),
				task("M", "2026-01-12", "2026-01-13", [{ id: "A" }]),
			];
			const after = [{ ...before[0]!, endDate: finish }, before[1]!];
			const result = plan(input(before, after, { facts: new Map([["M", facts("event")]]) }));
			return result.shifts.find((shift) => shift.id === "M")?.delta ?? 0;
		};
		expect(shiftOf("2026-01-13")).toBe(0);
		expect(shiftOf("2026-01-14")).toBe(DAY);
		const before = [
			task("M", "2026-01-11", "2026-01-12"),
			task("B", "2026-01-12", "2026-01-14", [{ id: "M", type: "SS" }]),
		];
		const after = [{ ...before[0]!, startDate: "2026-01-12", endDate: "2026-01-13" }, before[1]!];
		const ssPlan = plan(
			input(before, after, {
				facts: new Map([["M", facts("event")]]),
			}),
		);
		expect(find(ssPlan, "B").startDate).toBe("2026-01-13");
	});

	it("shifts the FS successor of a phase whose range grew because a child moved", () => {
		const before = [
			task("P", "2026-01-01", "2026-01-05"),
			task("Child", "2026-01-01", "2026-01-05", [], "P"),
			task("X", "2026-01-05", "2026-01-07", [{ id: "P" }]),
		];
		const after = [before[0]!, { ...before[1]!, endDate: "2026-01-07" }, before[2]!];
		const result = plan(input(before, after, { phaseIds: new Set(["P"]) }));
		expect(result.directIds).toEqual(["Child"]);
		expect(result.shifts).toMatchObject([
			{ id: "X", delta: 2 * DAY, controlledBy: { predecessorId: "P", type: "FS" } },
		]);
	});

	it("ignores a phase whose stored range was already stale", () => {
		const before = [
			task("P", "2026-01-01", "2026-01-02"),
			task("Child", "2026-01-05", "2026-01-09", [], "P"),
			task("X", "2026-01-02", "2026-01-04", [{ id: "P" }]),
			task("Other", "2026-01-01", "2026-01-03"),
		];
		const options = { phaseIds: new Set(["P"]) };
		expect(
			plan(input(before, [...before.slice(0, 3), { ...before[3]!, progress: 30 }], options)).shifts,
		).toEqual([]);
		expect(
			plan(
				input(before, [...before.slice(0, 3), { ...before[3]!, endDate: "2026-01-04" }], options),
			).shifts,
		).toEqual([]);
	});

	it.each(["progress", "reorder", "reparent", "link added"])(
		"plans nothing for a %s edit",
		(edit) => {
			const before = [
				task("A", "2026-01-01", "2026-01-03"),
				task("B", "2026-01-03", "2026-01-05"),
				task("C", "2026-01-05", "2026-01-07"),
			];
			const after = before.map((item) => ({ ...item }));
			if (edit === "progress") after[0]!.progress = 30;
			if (edit === "reorder") after[1]!.sequence = "3";
			if (edit === "reparent") after[1]!.parentId = "C";
			if (edit === "link added") after[1]!.dependencies = [{ targetId: "A", type: "FS" }];
			const result = plan(input(before, after));
			expect(result.directIds).toEqual([]);
			expect(result.shifts).toEqual([]);
		},
	);

	it("does not roll a fixed-start phase around a changed child", () => {
		const before = [
			task("P", "2026-01-01", "2026-01-03"),
			task("Child", "2026-01-01", "2026-01-03", [], "P"),
			task("X", "2026-01-03", "2026-01-05", [{ id: "P" }]),
		];
		const after = [
			before[0]!,
			{ ...before[1]!, startDate: "2026-01-05", endDate: "2026-01-07" },
			before[2]!,
		];
		const result = plan(
			input(before, after, {
				phaseIds: new Set(["P"]),
				blocked: new Map([["P", "no-start"]]),
			}),
		);
		expect(result.directIds).toEqual(["Child"]);
		expect(result.shifts).toEqual([]);
		expect(find(result, "P")).toBe(before[0]);
	});

	it.each(["no-start", "no-finish", "calculated", "phase", "finished", "deadline"] as const)(
		"leaves a %s task in place and stops there",
		(reason) => {
			const before = [
				task("A", "2026-01-01", "2026-01-03"),
				reason === "deadline"
					? task("B", "2026-01-03", "2026-01-03", [{ id: "A" }])
					: task("B", "2026-01-03", "2026-01-05", [{ id: "A" }]),
				task("C", "2026-01-05", "2026-01-07", [{ id: "B" }]),
			];
			const after = [{ ...before[0]!, endDate: "2026-01-05" }, before[1]!, before[2]!];
			const blocked = new Map<string, ViewShiftBlock>();
			if (reason === "no-start" || reason === "no-finish" || reason === "calculated")
				blocked.set("B", reason);
			const result = plan(
				input(before, after, {
					blocked,
					phaseIds: reason === "phase" ? new Set(["B"]) : new Set(),
					facts:
						reason === "deadline" || reason === "finished"
							? new Map([
									["B", facts(reason === "deadline" ? "deadline" : "work", reason === "finished")],
								])
							: new Map(),
				}),
			);
			expect(result.blocked).toEqual([{ id: "B", reason, shortfall: 2 * DAY }]);
			expect(find(result, "C")).toBe(before[2]);
		},
	);

	it("never shifts cycle members but still shifts an unrelated branch", () => {
		const before = [
			task("A", "2026-01-01", "2026-01-03", [{ id: "B" }]),
			task("B", "2026-01-03", "2026-01-05", [{ id: "A" }, { id: "C" }]),
			task("C", "2026-01-03", "2026-01-05", [{ id: "A" }, { id: "B" }]),
			task("D", "2026-01-03", "2026-01-05", [{ id: "A" }]),
		];
		const after = [{ ...before[0]!, endDate: "2026-01-05" }, before[1]!, before[2]!, before[3]!];
		const result = plan(input(before, after));
		expect(result.blocked.map(({ reason }) => reason)).toEqual(["cycle", "cycle"]);
		expect(result.shifts.map(({ id }) => id)).toEqual(["D"]);
	});

	it("shifts the join in a diamond once by the larger need", () => {
		const before = [
			task("A", "2026-01-01", "2026-01-03"),
			task("B", "2026-01-03", "2026-01-05", [{ id: "A" }]),
			task("C", "2026-01-03", "2026-01-05", [{ id: "A" }]),
			task("D", "2026-01-05", "2026-01-07", [{ id: "B" }, { id: "C" }]),
		];
		const after = [
			{ ...before[0]!, endDate: "2026-01-05" },
			before[1]!,
			{ ...before[2]!, startDate: "2026-01-05", endDate: "2026-01-07" },
			before[3]!,
		];
		const result = plan(input(before, after));
		expect(result.shifts.filter(({ id }) => id === "D")).toHaveLength(1);
		expect(find(result, "D").startDate).toBe("2026-01-07");
	});

	it("completes a 5,000-task chain iteratively", () => {
		const before: Task[] = [];
		for (let index = 0; index < 5_000; index += 1) {
			const start = new Date(Date.UTC(2026, 0, 1 + index)).toISOString().slice(0, 10);
			const end = new Date(Date.UTC(2026, 0, 2 + index)).toISOString().slice(0, 10);
			before.push(task(`T${index}`, start, end, index ? [{ id: `T${index - 1}` }] : []));
		}
		const after = [{ ...before[0]!, endDate: "2026-01-04" }, ...before.slice(1)];
		const result = plan(input(before, after));
		expect(result.shifts).toHaveLength(4_999);
		expect(find(result, "T4999").startDate).toBe(
			new Date(Date.UTC(2026, 0, 1 + 4_999 + 2)).toISOString().slice(0, 10),
		);
	});

	it("produces the same shifts when input tasks are reversed", () => {
		const before = [
			task("A", "2026-01-01", "2026-01-03"),
			task("B", "2026-01-03", "2026-01-05", [{ id: "A" }]),
			task("C", "2026-01-03", "2026-01-05", [{ id: "A" }]),
			task("D", "2026-01-05", "2026-01-07", [{ id: "B" }, { id: "C" }]),
		];
		const after = [{ ...before[0]!, endDate: "2026-01-05" }, ...before.slice(1)];
		const first = plan(input(before, after));
		const reverse = plan(input([...before].reverse(), [...after].reverse()));
		expect(reverse.shifts).toEqual(first.shifts);
		const dateRows = (tasks: Task[]) =>
			tasks
				.map(({ id, startDate, endDate }) => [id, startDate, endDate])
				.sort(([left], [right]) => String(left).localeCompare(String(right)));
		expect(dateRows(reverse.tasks)).toEqual(dateRows(first.tasks));
	});

	it("never includes a phase in directIds or shifts", () => {
		const before = [
			task("P", "2026-01-01", "2026-01-05"),
			task("Child", "2026-01-01", "2026-01-05", [], "P"),
			task("X", "2026-01-05", "2026-01-07", [{ id: "P" }]),
		];
		const after = [before[0]!, { ...before[1]!, endDate: "2026-01-07" }, before[2]!];
		const result = plan(input(before, after, { phaseIds: new Set(["P"]) }));
		expect(result.directIds).not.toContain("P");
		expect(result.shifts.map(({ id }) => id)).not.toContain("P");
	});

	it("orders tasks after a cycle by their links, not by id", () => {
		const before = [
			task("S", "2026-01-01", "2026-01-03"),
			task("X", "2026-01-03", "2026-01-05", [{ id: "S" }, { id: "Y" }]),
			task("Y", "2026-01-03", "2026-01-05", [{ id: "X" }]),
			task("M", "2026-01-05", "2026-01-07", [{ id: "S" }, { id: "X" }]),
			task("A", "2026-01-07", "2026-01-09", [{ id: "M" }]),
		];
		const after = [{ ...before[0]!, endDate: "2026-01-07" }, ...before.slice(1)];
		const result = plan(input(before, after));
		expect(result.shifts.map(({ id, delta }) => [id, delta])).toEqual([
			["M", 2 * DAY],
			["A", 2 * DAY],
		]);
		expect(result.blocked).toMatchObject([{ id: "X", reason: "cycle" }]);
	});

	it("treats a self-link as a cycle", () => {
		const before = [
			task("A", "2026-01-01", "2026-01-03"),
			task("B", "2026-01-03", "2026-01-06", [{ id: "A" }, { id: "B" }]),
		];
		const after = [{ ...before[0]!, endDate: "2026-01-04" }, before[1]!];
		const result = plan(input(before, after));
		expect(result.shifts).toEqual([]);
		expect(result.blocked).toEqual([{ id: "B", reason: "cycle", shortfall: DAY }]);
	});

	it.each([
		["2026-01-10", 0],
		["2026-01-05", DAY],
	])("reports how far a deadline ending %s is exceeded, not how far work moved", (end, over) => {
		const before = [
			task("A", "2026-01-01", "2026-01-03"),
			task("D", "2026-01-04", end, [{ id: "A" }]),
		];
		const after = [{ ...before[0]!, startDate: "2026-01-04", endDate: "2026-01-06" }, before[1]!];
		const options = {
			policy: "maintain-gap" as const,
			facts: new Map([["D", facts("deadline")]]),
		};
		expect(plan(input(before, after, options)).blocked).toEqual([
			{ id: "D", reason: "deadline", shortfall: over },
		]);
	});

	it("ignores a date rewritten in another form", () => {
		const before = [
			task("A", "2026-01-01T09:00", "2026-01-05T09:00"),
			task("B", "2026-01-03T09:00", "2026-01-04T09:00", [{ id: "A" }]),
		];
		const after = [
			{
				...before[0]!,
				startDate: "2026-01-01T09:00:00.000Z",
				endDate: "2026-01-05T09:00:00.000Z",
			},
			before[1]!,
		];
		const result = plan(input(before, after));
		expect(result.directIds).toEqual([]);
		expect(result.shifts).toEqual([]);
	});

	it("does not report a phase that already follows its moved child", () => {
		const before = [
			task("A", "2026-01-01", "2026-01-03"),
			task("P", "2026-01-03", "2026-01-05", [{ id: "A" }]),
			task("Child", "2026-01-03", "2026-01-05", [], "P"),
		];
		const after = [
			{ ...before[0]!, endDate: "2026-01-07" },
			before[1]!,
			{ ...before[2]!, endDate: "2026-01-06" },
		];
		expect(plan(input(before, after, { phaseIds: new Set(["P"]) })).blocked).toEqual([]);
	});

	it("names the link that limited the shift", () => {
		const before = [
			task("A", "2026-01-01", "2026-01-05"),
			task("U", "2026-01-07", "2026-01-09"),
			task("B", "2026-01-10", "2026-01-12", [{ id: "A" }, { id: "U" }]),
		];
		const after = [{ ...before[0]!, endDate: "2026-01-02" }, before[1]!, before[2]!];
		expect(plan(input(before, after, { policy: "maintain-gap" })).shifts).toEqual([
			{ id: "B", delta: -DAY, controlledBy: { predecessorId: "U", type: "FS" } },
		]);
	});
});
