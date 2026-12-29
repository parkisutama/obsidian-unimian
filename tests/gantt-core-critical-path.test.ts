// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Parkis Utama

import type { DependencyType, Task } from "@jaeungkim/gantt-chart";
import { describe, expect, it } from "vitest";
import {
	analyzeCriticalPath,
	annotateCriticalPath,
	CRITICAL_CLASS,
	type CriticalPathInput,
} from "../src/core/gantt/criticalPath";
import type { LinkCoverage, TaskFacts } from "../src/core/gantt/taskFacts";

const DAY = 86_400_000;
const fs = (...ids: string[]) => ids.map((targetId) => ({ targetId, type: "FS" as const }));
const date = (day: number) => new Date(Date.UTC(2026, 2, day)).toISOString().slice(0, 10);
const t = (
	id: string,
	start: number,
	inclusiveEnd: number,
	dependencies: Task["dependencies"] = [],
	overrides: {
		parentId?: string | null;
		startDate?: string;
		endDate?: string;
		dependencies?: Task["dependencies"];
	} = {},
): Task => ({
	id,
	name: id,
	sequence: "",
	startDate: date(start),
	endDate: date(inclusiveEnd + 1),
	parentId: null,
	dependencies,
	...overrides,
});
const fact = (value: Partial<TaskFacts> = {}): TaskFacts => ({
	kind: "work",
	finished: false,
	startObserved: false,
	outdated: false,
	unreadable: false,
	...value,
});
const run = (
	tasks: readonly Task[],
	facts: Record<string, TaskFacts> = {},
	coverage: Partial<LinkCoverage> = {},
) =>
	analyzeCriticalPath({
		tasks,
		facts: new Map(Object.entries(facts)),
		coverage: {
			missing: new Map(),
			undatedSuccessors: new Map(),
			undatedChildren: new Map(),
			...coverage,
		},
	} satisfies CriticalPathInput);
const days = (ms: number) => ms / DAY;
const values = (result: ReturnType<typeof run>) =>
	Object.fromEntries(
		[...result.tasks].map(([id, value]) => [
			id,
			[
				value.float === undefined ? undefined : days(value.float),
				value.reserve === undefined ? undefined : days(value.reserve.value),
			],
		]),
	);
const project = [
	t("Survei", 2, 5),
	t("Desain", 6, 10, fs("Survei")),
	t("Izin", 6, 8),
	t("Konstruksi", 11, 20, fs("Desain", "Izin")),
	t("Serah terima", 21, 22, fs("Konstruksi")),
	t("Tenggat", 25, 25, fs("Serah terima")),
];
const deadline = { Tenggat: fact({ kind: "deadline" }) };

describe("Gantt critical path", () => {
	it("adds and removes only the critical path class", () => {
		const tasks = [
			{ ...t("Konstruksi", 11, 20), className: "unimian-gantt-conflict unimian-gantt-blocked" },
			{
				...t("Izin", 6, 8, [], { dependencies: fs("Konstruksi") }),
				className: "unimian-gantt-milestone",
			},
		];
		const result = {
			tasks: new Map([
				["Konstruksi", { network: 0, state: "critical" as const }],
				["Izin", { network: 0, state: "float" as const }],
			]),
			networks: [],
		};
		const annotated = annotateCriticalPath(tasks, result);
		expect(annotated.find((task) => task.id === "Konstruksi")?.className).toContain(CRITICAL_CLASS);
		expect(annotated.find((task) => task.id === "Konstruksi")?.className).toContain(
			"unimian-gantt-conflict unimian-gantt-blocked",
		);
		expect(annotated.find((task) => task.id === "Izin")).toBe(tasks[1]);
		const cleared = annotateCriticalPath(annotated, null);
		expect(cleared.some((task) => task.className?.includes(CRITICAL_CLASS))).toBe(false);
		expect(cleared.find((task) => task.id === "Konstruksi")?.className).toBe(
			"unimian-gantt-conflict unimian-gantt-blocked",
		);
		expect(cleared.find((task) => task.id === "Izin")?.className).toBe("unimian-gantt-milestone");
	});

	it("matches the specified project", () => {
		const { tasks, networks } = run(project, deadline);
		const read = (id: string) => [days(tasks.get(id)!.float!), days(tasks.get(id)!.reserve!.value)];
		expect(["Survei", "Desain", "Izin", "Konstruksi", "Serah terima"].map(read)).toEqual([
			[0, 3],
			[0, 3],
			[2, 5],
			[0, 3],
			[0, 3],
		]);
		expect(tasks.get("Izin")!.state).toBe("float");
		expect(tasks.get("Konstruksi")!.state).toBe("critical");
		expect(tasks.has("Tenggat")).toBe(false);
		expect(networks[0]!.finish).toBe(Date.UTC(2026, 2, 23));
	});
	it("is independent of input task order", () => {
		expect(run([...project].reverse(), deadline)).toEqual(run(project, deadline));
	});
	it("uses an event's chosen finish as its start and finish", () => {
		const result = run([t("A", 2, 6), t("E", 4, 4, fs("A"))], {
			E: fact({ kind: "event", finish: Date.UTC(2026, 2, 7) }),
		});
		expect(result.tasks.get("E")).toMatchObject({ float: 0 });
		expect(result.tasks.get("E")!.push ?? 0).toBe(0);
	});
	it("uses the chosen finish when a task's chosen start is later", () => {
		const result = run([t("A", 2, 10), t("B", 7, 7, [{ targetId: "A", type: "SF" }])], {
			A: fact({ startObserved: true, start: Date.UTC(2026, 2, 10), finish: Date.UTC(2026, 2, 7) }),
		});
		expect(result.tasks.get("B")!.float).toBe(0);
		expect(result.tasks.get("B")!.push ?? 0).toBe(0);
	});
	it("pushes delay through a broken link and reports every task", () => {
		const moved = project.map((task) =>
			task.id === "Konstruksi" ? t("Konstruksi", 16, 25, fs("Desain", "Izin")) : task,
		);
		const result = run(moved, deadline);
		expect(values(result)).toEqual({
			Survei: [3, 3],
			Desain: [3, 3],
			Izin: [5, 5],
			Konstruksi: [-2, -2],
			"Serah terima": [-2, -2],
		});
		expect(result.networks[0]!.finish).toBe(Date.UTC(2026, 2, 26));
		expect(days(result.tasks.get("Serah terima")!.push!)).toBe(5);
		expect(result.tasks.get("Serah terima")!.state).toBe("critical");
	});
	it("pushes delay from a current forecast", () => {
		const done = fact({ finished: true, startObserved: true });
		const result = run(project, {
			...deadline,
			Survei: done,
			Desain: done,
			Izin: done,
			Konstruksi: fact({
				startObserved: true,
				start: Date.UTC(2026, 2, 11),
				finish: Date.UTC(2026, 2, 26),
			}),
		});
		expect(values(result)).toEqual({
			Survei: [undefined, undefined],
			Desain: [undefined, undefined],
			Izin: [undefined, undefined],
			Konstruksi: [-2, -2],
			"Serah terima": [-2, -2],
		});
	});
	it("withholds values before work that started out of sequence", () => {
		const result = run(project, {
			...deadline,
			Izin: fact({ finished: true, startObserved: true }),
			Konstruksi: fact({ startObserved: true, start: Date.UTC(2026, 2, 11) }),
		});
		expect(values(result)).toEqual({
			Survei: [undefined, undefined],
			Desain: [undefined, undefined],
			Izin: [undefined, undefined],
			Konstruksi: [0, 3],
			"Serah terima": [0, 3],
		});
		expect(result.tasks.get("Desain")!.state).toBe("out-of-sequence");
		expect(result.tasks.get("Survei")!.state).toBe("out-of-sequence");
		expect(result.networks[0]!.outOfSequence).toEqual([
			{ predecessorId: "Desain", successorId: "Konstruksi", type: "FS" },
		]);
	});
	it("rounds each Date task before its predecessors use it", () => {
		const timed = (id: string, startDate: string, endDate: string, dependencies = fs()) => ({
			...t(id, 1, 1, dependencies),
			startDate,
			endDate,
		});
		const result = run([
			timed("A", "2026-03-05T00:00", "2026-03-06T00:00"),
			t("B", 6, 6, fs("A")),
			timed("C", "2026-03-07T17:00", "2026-03-07T18:00", fs("B")),
		]);
		expect(["A", "B", "C"].map((id) => result.tasks.get(id)!.float)).toEqual([0, 0, 0]);
	});
	it.each([
		["FS", -2],
		["SS", 2],
		["FF", 3],
		["SF", 7],
	] as const)("uses the %s boundaries", (type, expected) => {
		const result = run([
			t("A", 2, 5),
			t("B", 4, 8, [{ targetId: "A", type }]),
			t("C", 9, 20, fs("B")),
		]);
		expect(days(result.tasks.get("A")!.float!)).toBe(expected);
		expect(["B", "C"].map((id) => days(result.tasks.get(id)!.float!))).toEqual(
			type === "FS" ? [-2, -2] : [0, 0],
		);
	});
	it("ignores fixed starts", () => {
		const result = run(
			[t("A", 2, 5), t("B", 4, 8, [{ targetId: "A", type: "SS" }]), t("C", 9, 20, fs("B"))],
			{ A: fact({ startObserved: true }) },
		);
		expect(days(result.tasks.get("A")!.float!)).toBe(15);
	});
	it("excludes finished work", () => {
		const result = run(project, { ...deadline, Survei: fact({ finished: true }) });
		expect(result.tasks.get("Survei")!.state).toBe("finished");
		expect(result.tasks.get("Survei")!.float).toBeUndefined();
		expect(result.tasks.get("Desain")!.float).toBe(0);
	});
	it("pushes from a late actual finish", () => {
		const result = run(project, {
			...deadline,
			Survei: fact({ finished: true, startObserved: true }),
			Izin: fact({ finished: true, startObserved: true }),
			Desain: fact({ finished: true, startObserved: true, finish: Date.UTC(2026, 2, 16) }),
		});
		for (const id of ["Konstruksi", "Serah terima"]) {
			expect(days(result.tasks.get(id)!.push!)).toBe(5);
			expect(days(result.tasks.get(id)!.float!)).toBe(-5);
			expect(days(result.tasks.get(id)!.reserve!.value)).toBe(-2);
		}
	});
	it("keeps outdated work", () => {
		const result = run(project, { ...deadline, Izin: fact({ outdated: true }) });
		expect(days(result.tasks.get("Izin")!.float!)).toBe(2);
		expect(result.networks[0]!.outdated).toEqual(["Izin"]);
	});
	it("separates networks", () => {
		const result = run([...project, t("X", 2, 3), t("Y", 4, 31, fs("X"))], deadline);
		expect(days(result.tasks.get("Izin")!.float!)).toBe(2);
		expect(result.networks).toHaveLength(2);
	});
	it("does not merge at a deadline", () => {
		const sharedDeadline = project.map((task) =>
			task.id === "Tenggat" ? t("Tenggat", 25, 25, fs("Serah terima", "X")) : task,
		);
		const result = run([...sharedDeadline, t("X", 2, 3)], deadline);
		expect(result.tasks.get("X")!.state).toBe("single");
		expect(result.tasks.get("X")!.reserve).toEqual({
			deadlineId: "Tenggat",
			value: 22 * DAY,
		});
		expect(values(result)).toMatchObject({
			Survei: [0, 3],
			Desain: [0, 3],
			Izin: [2, 5],
			Konstruksi: [0, 3],
			"Serah terima": [0, 3],
		});
		expect(result.networks).toHaveLength(2);
	});
	it.each(["FS", "SS", "FF", "SF"] as const)("checks %s phase links into a deadline", (type) => {
		const result = run(
			[
				t("P", 2, 8),
				t("L1", 2, 5, [], { parentId: "P" }),
				t("L2", 2, 8, [], { parentId: "P" }),
				t("D", 15, 15, [{ targetId: "P", type }]),
			],
			{ D: fact({ kind: "deadline" }) },
		);
		if (type === "SS" || type === "SF")
			expect(result.networks[0]!.incomplete).toContainEqual({
				kind: "phase-link",
				taskId: "D",
				predecessorId: "P",
				type,
			});
		else expect(result.networks[0]!.incomplete).toEqual([]);
	});
	it("merges at an event", () => {
		const result = run([t("X", 2, 3), t("Event", 4, 4, fs("X")), t("Survei", 6, 8, fs("Event"))], {
			Event: fact({ kind: "event" }),
		});
		expect(result.networks).toHaveLength(1);
	});
	it("excludes unlinked work", () => {
		expect(run([t("A", 2, 3)]).tasks.has("A")).toBe(false);
	});
	it("keeps work before a fixed boundary out of the out-of-sequence walk", () => {
		const result = run(
			[t("A", 2, 3), t("B", 5, 6, [{ targetId: "A", type: "SS" }]), t("C", 7, 8, fs("B"))],
			{
				A: fact({ startObserved: true }),
				C: fact({ startObserved: true }),
			},
		);
		expect(result.tasks.get("B")!.state).toBe("out-of-sequence");
		expect(result.tasks.get("A")!.state).toBe("float");
		expect(result.tasks.get("A")!.float).toBeDefined();
	});
	it("rejects cycles", () => {
		const result = run([...project, t("A", 2, 3, fs("B")), t("B", 4, 5, fs("A"))], deadline);
		expect(result.tasks.get("A")!.state).toBe("incomplete");
		expect(result.tasks.get("B")!.state).toBe("incomplete");
		expect(days(result.tasks.get("Izin")!.float!)).toBe(2);
	});
	it("lists only cycle members, not downstream tasks", () => {
		const result = run([
			t("A", 2, 3, fs("B")),
			t("B", 4, 5, fs("A")),
			t("C", 6, 7, fs("B")),
			t("D", 8, 9, fs("C")),
		]);
		expect(result.networks[0]!.incomplete).toEqual([{ kind: "cycle", taskIds: ["A", "B"] }]);
		expect([...result.tasks.values()].map((task) => task.state)).toEqual([
			"incomplete",
			"incomplete",
			"incomplete",
			"incomplete",
		]);
	});
	it("detects a cycle through a phase link", () => {
		const result = run([
			t("P", 2, 5, fs("A")),
			t("L", 2, 5, [], { parentId: "P" }),
			t("A", 6, 8, fs("P")),
		]);
		expect(result.networks[0]!.incomplete).toContainEqual({ kind: "cycle", taskIds: ["A", "L"] });
	});
	it("rejects a self-link", () => {
		const result = run([t("A", 2, 3, fs("A"))]);
		expect(result.tasks.get("A")!.state).toBe("incomplete");
		expect(result.networks[0]!.incomplete[0]!.kind).toBe("cycle");
	});
	it("reports missing work", () => {
		const result = run(
			project,
			{},
			{ missing: new Map([["Desain", [{ target: "Hidden", reason: "hidden" }]]]) },
		);
		expect(result.networks[0]!.incomplete).toContainEqual({
			kind: "missing",
			taskId: "Desain",
			target: "Hidden",
			reason: "hidden",
		});
		expect(result.networks[0]!.finish).toBeUndefined();
		expect(
			[...result.tasks.values()].every(
				(task) =>
					task.state === "incomplete" &&
					task.float === undefined &&
					task.push === undefined &&
					task.reserve === undefined,
			),
		).toBe(true);
	});
	it("reports undated successors", () => {
		const result = run(project, {}, { undatedSuccessors: new Map([["Izin", ["U"]]]) });
		expect(result.networks[0]!.incomplete).toContainEqual({
			kind: "undated-successor",
			taskId: "Izin",
			target: "U",
		});
		expect(result.networks[0]!.finish).toBeUndefined();
		expect(
			[...result.tasks.values()].every(
				(task) =>
					task.state === "incomplete" &&
					task.float === undefined &&
					task.push === undefined &&
					task.reserve === undefined,
			),
		).toBe(true);
	});
	it("reports a leaf missing reason once", () => {
		const result = run(
			[t("A", 2, 3), t("B", 4, 5, fs("A"))],
			{},
			{
				missing: new Map([["B", [{ target: "Hidden", reason: "hidden" }]]]),
			},
		);
		expect(result.networks[0]!.incomplete).toEqual([
			{ kind: "missing", taskId: "B", target: "Hidden", reason: "hidden" },
		]);
	});
	it("applies a phase's missing link to its leaves", () => {
		const result = run(
			[t("P", 2, 10), t("L1", 2, 4, [], { parentId: "P" }), t("L2", 2, 6, [], { parentId: "P" })],
			{},
			{ missing: new Map([["P", [{ target: "Hidden", reason: "hidden" }]]]) },
		);
		expect(result.tasks.get("L1")!.state).toBe("incomplete");
		expect(result.tasks.get("L2")!.state).toBe("incomplete");
		expect(result.networks).toHaveLength(1);
	});
	it("rejects undated children in either phase-link direction", () => {
		for (const tasks of [
			[t("P", 2, 5), t("L", 2, 5, [], { parentId: "P" }), t("B", 6, 8, fs("P"))],
			[t("P", 2, 5, fs("B")), t("L", 2, 5, [], { parentId: "P" }), t("B", 6, 8)],
		]) {
			const result = run(tasks, {}, { undatedChildren: new Map([["P", ["U"]]]) });
			expect(result.networks[0]!.incomplete.some((reason) => reason.kind === "undated-child")).toBe(
				true,
			);
		}
	});
	it("checks undated children under every descendant phase", () => {
		for (const phaseIsPredecessor of [true, false]) {
			const tasks = [
				t("P", 2, 8, phaseIsPredecessor ? [] : fs("B")),
				t("Q", 2, 8, [], { parentId: "P" }),
				t("L", 2, 5, [], { parentId: "Q" }),
				t("S", 2, 8, [], { parentId: "P" }),
				t("B", 9, 10, phaseIsPredecessor ? fs("P") : []),
			];
			const result = run(tasks, {}, { undatedChildren: new Map([["Q", ["U"]]]) });
			expect(result.networks[0]!.incomplete).toContainEqual({
				kind: "undated-child",
				taskId: "Q",
				target: "U",
			});
		}
	});
	it("rejects unreadable evidence", () => {
		const result = run(project, { Izin: fact({ unreadable: true }) });
		expect(result.networks[0]!.incomplete).toContainEqual({
			kind: "unreadable-date",
			taskId: "Izin",
		});
		expect(result.networks[0]!.finish).toBeUndefined();
		expect(
			[...result.tasks.values()].every(
				(task) =>
					task.state === "incomplete" &&
					task.float === undefined &&
					task.push === undefined &&
					task.reserve === undefined,
			),
		).toBe(true);
	});
	it("ignores missing history", () => {
		const result = run(
			project,
			{ Desain: fact({ finished: true }) },
			{
				missing: new Map([["Desain", [{ target: "Hidden", reason: "hidden" }]]]),
			},
		);
		expect(result.networks[0]!.incomplete).toEqual([]);
	});
	it("expands exact phase links", () => {
		const result = run([
			t("P", 2, 8),
			t("L1", 2, 5, [], { parentId: "P" }),
			t("L2", 2, 8, [], { parentId: "P" }),
			t("B", 9, 10, fs("P")),
		]);
		expect(days(result.tasks.get("L1")!.float!)).toBe(3);
		expect(days(result.tasks.get("L2")!.float!)).toBe(0);
		expect(result.tasks.has("P")).toBe(false);
	});
	it("rejects inexact phase links", () => {
		const result = run([
			t("P", 2, 8),
			t("L", 2, 8, [], { parentId: "P" }),
			t("B", 9, 10, [{ targetId: "P", type: "SS" }]),
		]);
		expect(result.networks[0]!.incomplete).toContainEqual({
			kind: "phase-link",
			taskId: "B",
			predecessorId: "P",
			type: "SS",
		});
	});
	it("ignores a phase's deadline", () => {
		const result = run(
			[
				t("P", 2, 30),
				t("L1", 2, 5, [], { parentId: "P" }),
				t("L2", 2, 8, [], { parentId: "P" }),
				t("D", 30, 30, [], { parentId: "P" }),
				t("B", 9, 10, fs("P")),
			],
			{ D: fact({ kind: "deadline" }) },
		);
		expect(days(result.tasks.get("L2")!.float!)).toBe(0);
		expect(result.tasks.get("L2")!.reserve).toBeUndefined();
	});
	it("rounds Date push up", () => {
		const result = run([{ ...t("A", 5, 5), endDate: "2026-03-06T17:00" }, t("B", 6, 6, fs("A"))]);
		expect(days(result.tasks.get("B")!.push!)).toBe(1);
	});
	it("pushes an event", () => {
		const result = run([t("A", 2, 8), t("E", 5, 5, fs("A"))], { E: fact({ kind: "event" }) });
		expect(days(result.tasks.get("E")!.push!)).toBe(3);
	});
	it("keeps deadlines fixed", () => {
		const result = run([t("D", 5, 5), t("B", 3, 4, fs("D"))], { D: fact({ kind: "deadline" }) });
		expect(result.tasks.get("B")).toBeUndefined();
		expect(result.tasks.has("B")).toBe(false);
		expect(result.tasks.has("D")).toBe(false);
	});
	it("pushes across a phase link", () => {
		const result = run([
			t("P", 2, 8),
			t("L1", 2, 5, [], { parentId: "P" }),
			t("L2", 2, 8, [], { parentId: "P" }),
			t("B", 7, 8, fs("P")),
		]);
		expect(days(result.tasks.get("L1")!.float!)).toBe(1);
		expect(days(result.tasks.get("L2")!.float!)).toBe(-2);
		expect(days(result.tasks.get("B")!.push!)).toBe(2);
		expect(days(result.tasks.get("B")!.float!)).toBe(-2);
	});
	it("keeps minutes", () => {
		const result = run([
			{ ...t("A", 5, 5), startDate: "2026-03-06T08:00", endDate: "2026-03-06T09:00" },
			{ ...t("B", 6, 6, fs("A")), startDate: "2026-03-06T09:30", endDate: "2026-03-06T10:30" },
		]);
		expect(result.tasks.get("B")!.float).toBe(0);
		expect(result.tasks.get("A")!.float).toBe(30 * 60_000);
	});
	it("handles 5,000 tasks without recursion overflow", () => {
		const tasks = Array.from({ length: 5_000 }, (_, index) =>
			t(`T${index}`, 2, 2, index ? fs(`T${index - 1}`) : []),
		);
		expect(() => run(tasks)).not.toThrow();
		expect(run(tasks).tasks.size).toBe(5_000);
	});
	it("calculates phase networks without expanding leaf pairs", () => {
		const tasks = [
			...Array.from({ length: 1_000 }, (_, index) => t(`A${index}`, 2, 3, [], { parentId: "PA" })),
			...Array.from({ length: 1_000 }, (_, index) => t(`B${index}`, 4, 5, [], { parentId: "PB" })),
			t("PA", 2, 3),
			t("PB", 4, 5, fs("PA")),
		];
		const started = performance.now();
		let result = run(tasks);
		for (let index = 1; index < 20; index++) result = run(tasks);
		expect(result.tasks.get("A999")!.float).toBe(0);
		expect(result.tasks.get("B999")!.float).toBe(0);
		expect(performance.now() - started).toBeLessThan(2_000);
	});
	it("handles many disconnected components without quadratic grouping", () => {
		const unlinked = Array.from({ length: 5_000 }, (_, index) => t(`U${index}`, 2, 3));
		const chains = Array.from({ length: 1_000 }, (_, index) => [
			t(`A${index}`, 2, 3),
			t(`B${index}`, 4, 5, fs(`A${index}`)),
		]).flat();
		const started = performance.now();
		const result = run([...unlinked, ...chains]);
		expect(result.tasks.size).toBe(2_000);
		expect(result.networks).toHaveLength(1_000);
		expect(result.tasks.has("U4999")).toBe(false);
		expect(
			[...result.tasks.values()].every((task) => task.state === "critical" && task.float === 0),
		).toBe(true);
		expect(performance.now() - started).toBeLessThan(2_000);
	});
	it("rejects work that depends on its own phase", () => {
		const result = run([
			t("P", 2, 5),
			t("L1", 2, 3, fs("P"), { parentId: "P" }),
			t("L2", 2, 5, [], { parentId: "P" }),
		]);
		expect(result.networks[0]!.incomplete).toEqual([{ kind: "cycle", taskIds: ["L1"] }]);
		expect(result.tasks.get("L1")!.state).toBe("incomplete");
	});
	it("does not join projects through an unlinked phase with an undated child", () => {
		const result = run(
			[
				t("P", 2, 20),
				t("A", 2, 3, [], { parentId: "P" }),
				t("B", 4, 5, fs("A"), { parentId: "P" }),
				t("X", 2, 3, [], { parentId: "P" }),
				t("Y", 4, 20, fs("X"), { parentId: "P" }),
			],
			{},
			{ undatedChildren: new Map([["P", ["U"]]]) },
		);
		expect(result.networks.map((network) => network.taskIds)).toEqual([
			["A", "B"],
			["X", "Y"],
		]);
		expect(result.tasks.get("B")!.float).toBe(0);
	});
	it("withholds open phase work before out-of-sequence work when a sibling is finished", () => {
		const result = run(
			[
				t("P", 2, 5),
				t("L1", 2, 3, [], { parentId: "P" }),
				t("L2", 2, 5, [], { parentId: "P" }),
				t("B", 6, 8, fs("P")),
				t("C", 9, 12, fs("B")),
			],
			{ L1: fact({ finished: true, startObserved: true }), C: fact({ startObserved: true }) },
		);
		expect(result.tasks.get("B")!.state).toBe("out-of-sequence");
		expect(result.tasks.get("L2")!.state).toBe("out-of-sequence");
	});
});
