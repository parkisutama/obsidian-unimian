// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Parkis Utama

import type { GanttDependencyChange, GanttTaskMoveChange, Task } from "@jaeungkim/gantt-chart";
import { describe, expect, it, vi } from "vitest";
import type { TypedLink } from "../src/core/gantt/linkEdit";
import { GanttWriteBack } from "../src/views/gantt/writeBack";

const task = (id: string, overrides: Partial<Task> = {}): Task => ({
	id,
	name: id,
	startDate: "2026-10-01",
	endDate: "2026-10-03",
	parentId: null,
	sequence: "1",
	...overrides,
});

function harness(overrides: Record<string, unknown> = {}) {
	const date = { updateRange: vi.fn().mockResolvedValue({ ok: true }) };
	const property = {
		setProperty: vi.fn().mockResolvedValue({ ok: true }),
		setProperties: vi.fn().mockResolvedValue({ ok: true }),
	};
	const dependency = { setDependencies: vi.fn().mockResolvedValue({ ok: true }) };
	const revertTasks = vi.fn();
	const renderTasks = vi.fn();
	const notice = vi.fn();
	const gate = { begin: vi.fn(), end: vi.fn() };
	const confirmShift = vi.fn().mockResolvedValue("all");
	const before = [task("Tasks/A.md", { progress: 20 }), task("Tasks/B.md", { sequence: "2" })];
	const writer = new GanttWriteBack(before, {
		mutations: { date, property, dependency },
		properties: {
			start: { id: "note.start", type: "date" },
			end: { id: "note.end", type: "date" },
			progress: "note.progress",
			parent: "note.parent",
			order: "note.order",
			dependsOn: "note.depends_on",
			currentOrder: new Map([
				["Tasks/A.md", 10],
				["Tasks/B.md", 20],
			]),
			currentDependsOn: new Map(),
		},
		revertTasks,
		renderTasks,
		notice,
		gate,
		confirmShift,
		...overrides,
	});
	return {
		writer,
		before,
		date,
		property,
		dependency,
		revertTasks,
		renderTasks,
		notice,
		gate,
		confirmShift,
	};
}

describe("Gantt write-back (GBETA-010)", () => {
	it("writes only the chosen type and keeps siblings", async () => {
		const h = harness();
		const before = [
			task("Tasks/A.md"),
			task("Tasks/B.md", {
				sequence: "2",
				dependencies: [
					{ targetId: "Tasks/A.md", type: "FS" },
					{ targetId: "Tasks/A.md", type: "FF" },
				],
			}),
		];
		h.writer.replaceProperties({
			...h.writer["properties"],
			typedLinks: {
				FF: {
					id: "note.depends_on_ff",
					storage: "list",
					current: new Map([["Tasks/B.md", ["[[A]]"]]]),
				},
			},
			resolveLink: (target) => (target.endsWith(".md") ? target : `Tasks/${target}.md`),
		});
		h.writer.replaceBaseline(before);
		await h.writer.changeLink(
			{ predecessorId: "Tasks/A.md", successorId: "Tasks/B.md", type: "FF" },
			"remove",
		);
		expect(h.dependency.setDependencies.mock.calls).toEqual([
			["Tasks/B.md", "note.depends_on_ff", []],
		]);
		expect(h.writer.tasks[1]!.dependencies).toEqual([{ targetId: "Tasks/A.md", type: "FS" }]);
		expect(h.date.updateRange).not.toHaveBeenCalled();
	});

	it.each(["FS", "FF"] as const)(
		"a drag queued behind an added %s link keeps that link",
		async (type) => {
			const h = harness();
			const link: TypedLink = { predecessorId: "Tasks/A.md", successorId: "Tasks/B.md", type };
			h.writer.replaceProperties({
				...h.writer["properties"],
				typedLinks: {
					[type]: {
						id: `note.depends_on_${type.toLowerCase()}`,
						storage: "list",
						current: new Map(),
					},
				},
				resolveLink: (target) => (target.endsWith(".md") ? target : `Tasks/${target}.md`),
			});
			const added = h.writer.changeLink(link, "add");
			const dragged = h.writer.onTasksChange([
				h.before[0]!,
				{ ...h.before[1]!, startDate: "2026-10-02", endDate: "2026-10-04" },
			]);
			await Promise.all([added, dragged]);
			expect(h.dependency.setDependencies).toHaveBeenCalledOnce();
			expect(h.writer.tasks[1]!.dependencies).toContainEqual({ targetId: "Tasks/A.md", type });
			expect(h.date.updateRange).toHaveBeenCalledOnce();
		},
	);

	it("resolves stored links from the successor's folder", async () => {
		const resolveLink = vi.fn((target: string, sourcePath?: string) =>
			target.endsWith(".md")
				? target
				: `${sourcePath?.split("/").slice(0, -1).join("/")}/${target}.md`,
		);
		const h = harness();
		h.writer.replaceProperties({
			...h.writer["properties"],
			typedLinks: {
				SS: {
					id: "note.depends_on_ss",
					storage: "list",
					current: new Map([["Tasks/B.md", ["[[A]]"]]]),
				},
			},
			resolveLink,
		});
		h.writer.replaceBaseline([
			task("Tasks/A.md"),
			task("Tasks/B.md", { sequence: "2", dependencies: [{ targetId: "Tasks/A.md", type: "SS" }] }),
		]);
		await h.writer.changeLink(
			{ predecessorId: "Tasks/A.md", successorId: "Tasks/B.md", type: "SS" },
			"remove",
		);
		expect(resolveLink).toHaveBeenCalledWith("A", "Tasks/B.md");
	});

	it("builds a second link on the first before Bases echoes it", async () => {
		const h = harness();
		h.writer.replaceProperties({
			...h.writer["properties"],
			typedLinks: { SS: { id: "note.depends_on_ss", storage: "list", current: new Map() } },
			resolveLink: (target) => (target.endsWith(".md") ? target : `Tasks/${target}.md`),
		});
		h.writer.replaceBaseline([...h.before, task("Tasks/C.md", { sequence: "3" })]);
		const a = { predecessorId: "Tasks/A.md", successorId: "Tasks/B.md", type: "SS" as const };
		const c = { predecessorId: "Tasks/C.md", successorId: "Tasks/B.md", type: "SS" as const };
		await Promise.all([h.writer.changeLink(a, "add"), h.writer.changeLink(c, "add")]);
		expect(h.dependency.setDependencies.mock.calls).toEqual([
			["Tasks/B.md", "note.depends_on_ss", ["[[Tasks/A]]"]],
			["Tasks/B.md", "note.depends_on_ss", ["[[Tasks/A]]", "[[Tasks/C]]"]],
		]);
	});

	it("refuses to add a cycle or a link to a missing note", async () => {
		const h = harness();
		h.writer.replaceProperties({
			...h.writer["properties"],
			typedLinks: { SS: { id: "note.depends_on_ss", storage: "list", current: new Map() } },
			resolveLink: (target) => (target.endsWith(".md") ? target : `Tasks/${target}.md`),
		});
		h.writer.replaceBaseline([
			task("Tasks/A.md", { dependencies: [{ targetId: "Tasks/B.md", type: "FS" }] }),
			task("Tasks/B.md", { sequence: "2" }),
		]);
		expect(
			await h.writer.changeLink(
				{ predecessorId: "Tasks/A.md", successorId: "Tasks/B.md", type: "SS" },
				"add",
			),
		).toBe(false);
		expect(
			await h.writer.changeLink(
				{ predecessorId: "Tasks/Missing.md", successorId: "Tasks/B.md", type: "SS" },
				"add",
			),
		).toBe(false);
		expect(h.notice).toHaveBeenCalledTimes(2);
		expect(h.dependency.setDependencies).not.toHaveBeenCalled();
	});

	it("removes a link whose predecessor is hidden by the filter", async () => {
		const h = harness();
		h.writer.replaceProperties({
			...h.writer["properties"],
			typedLinks: {
				SS: {
					id: "note.depends_on_ss",
					storage: "list",
					current: new Map([["Tasks/B.md", ["[[Hidden]]"]]]),
				},
			},
			resolveLink: (target) => (target.endsWith(".md") ? target : `Tasks/${target}.md`),
		});
		h.writer.replaceBaseline([task("Tasks/B.md")]);
		expect(
			await h.writer.changeLink(
				{ predecessorId: "Tasks/Hidden.md", successorId: "Tasks/B.md", type: "SS" },
				"remove",
			),
		).toBe(true);
		expect(h.dependency.setDependencies).toHaveBeenCalledWith(
			"Tasks/B.md",
			"note.depends_on_ss",
			[],
		);
	});

	it("keeps the chart unchanged when the write fails", async () => {
		const h = harness();
		h.writer.replaceProperties({
			...h.writer["properties"],
			typedLinks: { SS: { id: "note.depends_on_ss", storage: "list", current: new Map() } },
			resolveLink: (target) => (target.endsWith(".md") ? target : `Tasks/${target}.md`),
		});
		h.dependency.setDependencies.mockResolvedValue({
			ok: false,
			reason: "error",
			message: "Locked",
		});
		await expect(
			h.writer.changeLink(
				{ predecessorId: "Tasks/A.md", successorId: "Tasks/B.md", type: "SS" },
				"add",
			),
		).resolves.toBe(false);
		expect(h.renderTasks).not.toHaveBeenCalled();
		expect(h.notice).toHaveBeenCalledWith(expect.stringContaining("Locked"));
	});

	it("releases the gate after a rejected relation write and runs the next queued change", async () => {
		const h = harness();
		h.writer.replaceProperties({
			...h.writer["properties"],
			typedLinks: { SS: { id: "note.depends_on_ss", storage: "list", current: new Map() } },
			resolveLink: (target) => (target.endsWith(".md") ? target : `Tasks/${target}.md`),
		});
		h.writer.replaceBaseline([...h.before, task("Tasks/C.md", { sequence: "3" })]);
		h.dependency.setDependencies.mockRejectedValueOnce(new Error("vault locked"));
		const first = h.writer.changeLink(
			{ predecessorId: "Tasks/A.md", successorId: "Tasks/B.md", type: "SS" },
			"add",
		);
		const next = h.writer.changeLink(
			{ predecessorId: "Tasks/C.md", successorId: "Tasks/B.md", type: "SS" },
			"add",
		);
		await expect(first).resolves.toBe(false);
		await expect(next).resolves.toBe(true);
		expect(h.gate.end).toHaveBeenCalledTimes(2);
		expect(h.dependency.setDependencies).toHaveBeenCalledTimes(2);
	});

	it("removes different relation types independently on one pair", async () => {
		const h = harness();
		h.writer.replaceProperties({
			...h.writer["properties"],
			typedLinks: {
				SS: {
					id: "note.depends_on_ss",
					storage: "list",
					current: new Map([["Tasks/B.md", ["[[A]]"]]]),
				},
				FF: {
					id: "note.depends_on_ff",
					storage: "list",
					current: new Map([["Tasks/B.md", ["[[A]]"]]]),
				},
			},
			resolveLink: (target) => (target.endsWith(".md") ? target : `Tasks/${target}.md`),
		});
		h.writer.replaceBaseline([
			task("Tasks/A.md"),
			task("Tasks/B.md", {
				sequence: "2",
				dependencies: [
					{ targetId: "Tasks/A.md", type: "SS" },
					{ targetId: "Tasks/A.md", type: "FF" },
				],
			}),
		]);
		await h.writer.changeLink(
			{ predecessorId: "Tasks/A.md", successorId: "Tasks/B.md", type: "SS" },
			"remove",
		);
		await h.writer.changeLink(
			{ predecessorId: "Tasks/A.md", successorId: "Tasks/B.md", type: "FF" },
			"remove",
		);
		expect(h.dependency.setDependencies.mock.calls).toEqual([
			["Tasks/B.md", "note.depends_on_ss", []],
			["Tasks/B.md", "note.depends_on_ff", []],
		]);
	});

	it("does not bring back a removed link when a later drag fails", async () => {
		const h = harness();
		h.writer.replaceProperties({
			...h.writer["properties"],
			typedLinks: {
				FF: {
					id: "note.depends_on_ff",
					storage: "list",
					current: new Map([["Tasks/B.md", ["[[A]]"]]]),
				},
			},
			resolveLink: (target) => (target.endsWith(".md") ? target : `Tasks/${target}.md`),
		});
		const linked = task("Tasks/B.md", {
			sequence: "2",
			dependencies: [{ targetId: "Tasks/A.md", type: "FF" }],
		});
		h.writer.replaceBaseline([task("Tasks/A.md"), linked]);
		h.date.updateRange.mockResolvedValue({ ok: false, reason: "error", message: "Locked" });
		await Promise.all([
			h.writer.changeLink(
				{ predecessorId: "Tasks/A.md", successorId: "Tasks/B.md", type: "FF" },
				"remove",
			),
			h.writer.onTasksChange([
				task("Tasks/A.md"),
				{ ...linked, startDate: "2026-10-02", endDate: "2026-10-04" },
			]),
		]);
		expect(h.writer.tasks[1]!.dependencies).toEqual([]);
		expect(h.dependency.setDependencies).toHaveBeenCalledOnce();
	});

	it("does not add when the relation type is not mapped", async () => {
		const h = harness();
		h.writer.replaceProperties({ ...h.writer["properties"], typedLinks: {} });
		expect(
			await h.writer.changeLink(
				{ predecessorId: "Tasks/A.md", successorId: "Tasks/B.md", type: "SS" },
				"add",
			),
		).toBe(false);
		expect(h.dependency.setDependencies).not.toHaveBeenCalled();
		expect(h.notice).toHaveBeenCalledOnce();
	});

	it("rejects synthetic ids and relation properties outside note properties", async () => {
		const h = harness();
		h.writer.replaceProperties({
			...h.writer["properties"],
			typedLinks: {
				SS: { id: "formula.depends_on_ss", storage: "list", current: new Map() },
			},
		});
		expect(
			await h.writer.changeLink(
				{
					predecessorId: "Tasks/A.md",
					successorId: "unimian-synthetic://group/Phase",
					type: "SS",
				},
				"add",
			),
		).toBe(false);
		expect(
			await h.writer.changeLink(
				{ predecessorId: "Tasks/A.md", successorId: "Tasks/B.md", type: "SS" },
				"add",
			),
		).toBe(false);
		expect(h.dependency.setDependencies).not.toHaveBeenCalled();
		expect(h.notice).toHaveBeenCalledTimes(2);
	});

	it("does not rewrite a relation property containing an unreadable entry", async () => {
		const h = harness();
		h.writer.replaceProperties({
			...h.writer["properties"],
			typedLinks: {
				SS: {
					id: "note.depends_on_ss",
					storage: "list",
					current: new Map([["Tasks/B.md", [["Nested"]]]]),
				},
			},
			resolveLink: (target) => (target.endsWith(".md") ? target : `Tasks/${target}.md`),
		});
		expect(
			await h.writer.changeLink(
				{ predecessorId: "Tasks/A.md", successorId: "Tasks/B.md", type: "SS" },
				"add",
			),
		).toBe(false);
		expect(h.dependency.setDependencies).not.toHaveBeenCalled();
		expect(h.notice).toHaveBeenCalledOnce();
	});

	it("keeps text storage when removing one of several links", async () => {
		const h = harness();
		h.writer.replaceProperties({
			...h.writer["properties"],
			typedLinks: {
				SS: {
					id: "note.depends_on_ss",
					storage: "text",
					current: new Map([["Tasks/B.md", "[[A]], [[C]]"]]),
				},
			},
			resolveLink: (target) => (target.endsWith(".md") ? target : `Tasks/${target}.md`),
		});
		h.writer.replaceBaseline([
			task("Tasks/A.md"),
			task("Tasks/B.md", {
				sequence: "2",
				dependencies: [
					{ targetId: "Tasks/A.md", type: "SS" },
					{ targetId: "Tasks/C.md", type: "SS" },
				],
			}),
		]);
		await h.writer.changeLink(
			{ predecessorId: "Tasks/A.md", successorId: "Tasks/B.md", type: "SS" },
			"remove",
		);
		expect(h.dependency.setDependencies).toHaveBeenCalledWith(
			"Tasks/B.md",
			"note.depends_on_ss",
			"[[C]]",
		);
	});
	it("routes date and progress changes to the exact scoped capabilities", async () => {
		const h = harness();
		await h.writer.onTasksChange([
			{ ...h.before[0]!, startDate: "2026-10-02", endDate: "2026-10-06", progress: 35 },
			h.before[1]!,
		]);

		expect(h.date.updateRange).toHaveBeenCalledOnce();
		expect(h.date.updateRange).toHaveBeenCalledWith(
			"Tasks/A.md",
			"note.start",
			"2026-10-02",
			"note.end",
			"2026-10-05",
		);
		expect(h.property.setProperties).toHaveBeenCalledWith("Tasks/A.md", { "note.progress": 35 });
		expect(h.dependency.setDependencies).not.toHaveBeenCalled();
	});

	// The real library reports every edited date as `toISOString()`, never as the plain strings the
	// other tests feed in. Both storage types must survive that, in any local time zone.
	it("persists the ISO strings the library emits for a moved Date task", async () => {
		const h = harness();
		await h.writer.onTasksChange([
			{
				...h.before[0]!,
				startDate: "2026-10-02T00:00:00.000Z",
				endDate: "2026-10-05T00:00:00.000Z",
			},
			h.before[1]!,
		]);

		expect(h.date.updateRange).toHaveBeenCalledWith(
			"Tasks/A.md",
			"note.start",
			"2026-10-02",
			"note.end",
			"2026-10-04",
		);
	});

	it("canonicalizes sub-day Date gestures before rendering and scheduling", async () => {
		const h = harness({ dependencyPolicy: "overlap" });
		const before = [
			task("Tasks/A.md", { startDate: "2026-10-01", endDate: "2026-10-04" }),
			task("Tasks/B.md", {
				startDate: "2026-10-04",
				endDate: "2026-10-07",
				sequence: "2",
				dependencies: [{ targetId: "Tasks/A.md", type: "FS" }],
			}),
		];
		h.writer.replaceBaseline(before);
		await h.writer.onTasksChange([
			{ ...before[0]!, startDate: "2026-10-02T06:00:00.000Z", endDate: "2026-10-05T06:00:00.000Z" },
			before[1]!,
		]);

		expect(h.writer.tasks[0]).toMatchObject({ startDate: "2026-10-02", endDate: "2026-10-05" });
		expect(h.writer.tasks[1]).toMatchObject({ startDate: "2026-10-05", endDate: "2026-10-08" });
		expect(h.renderTasks).toHaveBeenCalledWith(h.writer.tasks);
	});

	it("persists a moved Date & time task at the same wall-clock time in a non-UTC zone", async () => {
		const original = process.env.TZ;
		process.env.TZ = "Asia/Jakarta";
		try {
			const h = harness();
			h.writer.replaceProperties({
				start: { id: "note.start", type: "datetime" },
				end: { id: "note.end", type: "datetime" },
			});
			h.writer.replaceBaseline([
				task("Tasks/A.md", { startDate: "2026-10-01T09:00", endDate: "2026-10-01T10:30" }),
			]);
			await h.writer.onTasksChange([
				task("Tasks/A.md", {
					startDate: "2026-10-02T09:00:00.000Z",
					endDate: "2026-10-02T10:30:00.000Z",
				}),
			]);

			expect(h.date.updateRange).toHaveBeenCalledWith(
				"Tasks/A.md",
				"note.start",
				"2026-10-02T09:00",
				"note.end",
				"2026-10-02T10:30",
			);
		} finally {
			if (original === undefined) delete process.env.TZ;
			else process.env.TZ = original;
		}
	});

	it("keeps hour-level movement only at Hours resolution", async () => {
		const h = harness({ scale: "day" });
		h.writer.replaceProperties({
			start: { id: "note.start", type: "datetime" },
			end: { id: "note.end", type: "datetime" },
		});
		h.writer.replaceBaseline([
			task("Tasks/A.md", {
				startDate: "2026-10-01T09:00",
				endDate: "2026-10-01T10:30",
			}),
		]);

		await h.writer.onTasksChange([
			task("Tasks/A.md", {
				startDate: "2026-10-01T11:00",
				endDate: "2026-10-01T12:30",
			}),
		]);

		expect(h.date.updateRange).toHaveBeenCalledWith(
			"Tasks/A.md",
			"note.start",
			"2026-10-01T11:00",
			"note.end",
			"2026-10-01T12:30",
		);
	});

	it("snaps Date & time movement to whole days while preserving wall time and duration", async () => {
		const h = harness({ scale: "week" });
		h.writer.replaceProperties({
			start: { id: "note.start", type: "datetime" },
			end: { id: "note.end", type: "datetime" },
		});
		h.writer.replaceBaseline([
			task("Tasks/A.md", {
				startDate: "2026-10-01T09:15",
				endDate: "2026-10-01T10:45",
			}),
		]);

		await h.writer.onTasksChange([
			task("Tasks/A.md", {
				startDate: "2026-10-02T03:15:00.000Z",
				endDate: "2026-10-02T04:45:00.000Z",
			}),
		]);

		expect(h.date.updateRange).toHaveBeenCalledWith(
			"Tasks/A.md",
			"note.start",
			"2026-10-02T09:15",
			"note.end",
			"2026-10-02T10:45",
		);
	});

	it("renders the snapped baseline back when a sub-day gesture rounds to no movement", async () => {
		const h = harness({ scale: "week" });
		h.writer.replaceProperties({
			start: { id: "note.start", type: "datetime" },
			end: { id: "note.end", type: "datetime" },
		});
		const before = [
			task("Tasks/A.md", {
				startDate: "2026-10-01T09:00",
				endDate: "2026-10-01T10:00",
			}),
		];
		h.writer.replaceBaseline(before);

		await h.writer.onTasksChange([
			task("Tasks/A.md", {
				startDate: "2026-10-01T15:00",
				endDate: "2026-10-01T16:00",
			}),
		]);

		expect(h.date.updateRange).not.toHaveBeenCalled();
		expect(h.renderTasks).toHaveBeenCalledWith(
			expect.arrayContaining([
				expect.objectContaining({ startDate: "2026-10-01T09:00", endDate: "2026-10-01T10:00" }),
			]),
		);
	});

	it("snaps Date & time movement to whole weeks at Weeks resolution", async () => {
		const h = harness({ scale: "month" });
		h.writer.replaceProperties({
			start: { id: "note.start", type: "datetime" },
			end: { id: "note.end", type: "datetime" },
		});
		h.writer.replaceBaseline([
			task("Tasks/A.md", {
				startDate: "2026-10-01T09:00",
				endDate: "2026-10-02T09:00",
			}),
		]);

		await h.writer.onTasksChange([
			task("Tasks/A.md", {
				startDate: "2026-10-05T09:00",
				endDate: "2026-10-06T09:00",
			}),
		]);

		expect(h.date.updateRange).toHaveBeenCalledWith(
			"Tasks/A.md",
			"note.start",
			"2026-10-08T09:00",
			"note.end",
			"2026-10-09T09:00",
		);
	});

	it("keeps an exact detail-panel date edit independent of the visible resolution", async () => {
		const h = harness({ scale: "month" });
		h.writer.replaceBaseline([
			task("Tasks/A.md", { startDate: "2026-10-01", endDate: "2026-10-03" }),
		]);
		h.writer.onExactDateUpdate("Tasks/A.md", "end", "date");

		await h.writer.onTasksChange([
			task("Tasks/A.md", { startDate: "2026-10-01", endDate: "2026-10-04" }),
		]);

		expect(h.date.updateRange).toHaveBeenCalledWith(
			"Tasks/A.md",
			"note.start",
			"2026-10-01",
			"note.end",
			"2026-10-03",
		);
	});

	it("persists a detail-panel End as Date & time when a mixed range is promoted", async () => {
		const h = harness({ scale: "month" });
		h.writer.replaceProperties({
			start: { id: "note.start", type: "datetime" },
			end: { id: "note.end", type: "date" },
			dateTypes: new Map([["Tasks/A.md", { start: "datetime", end: "date" }]]),
		});
		h.writer.replaceBaseline([
			task("Tasks/A.md", { startDate: "2026-09-21T23:00", endDate: "2026-09-22T00:00" }),
		]);
		h.writer.onExactDateUpdate("Tasks/A.md", "end", "datetime");

		await h.writer.onTasksChange([
			task("Tasks/A.md", {
				startDate: "2026-09-21T23:00",
				endDate: "2026-09-22T01:00:00.000Z",
			}),
		]);

		expect(h.date.updateRange).toHaveBeenCalledWith(
			"Tasks/A.md",
			"note.start",
			"2026-09-21T23:00",
			"note.end",
			"2026-09-22T01:00",
		);
	});

	it("snaps coarser Date & time movement by calendar month without changing the hour", async () => {
		const h = harness({ scale: "quarter" });
		h.writer.replaceProperties({
			start: { id: "note.start", type: "datetime" },
			end: { id: "note.end", type: "datetime" },
		});
		h.writer.replaceBaseline([
			task("Tasks/A.md", {
				startDate: "2026-01-31T09:00",
				endDate: "2026-02-01T09:00",
			}),
		]);

		await h.writer.onTasksChange([
			task("Tasks/A.md", {
				startDate: "2026-02-20T09:00",
				endDate: "2026-02-21T09:00",
			}),
		]);

		expect(h.date.updateRange).toHaveBeenCalledWith(
			"Tasks/A.md",
			"note.start",
			"2026-02-28T09:00",
			"note.end",
			"2026-03-01T09:00",
		);
	});

	it("keeps Date properties on whole-day boundaries even at Hours resolution", async () => {
		const h = harness({ scale: "day" });
		await h.writer.onTasksChange([
			{
				...h.before[0]!,
				startDate: "2026-10-02T01:00:00.000Z",
				endDate: "2026-10-04T01:00:00.000Z",
			},
			h.before[1]!,
		]);

		expect(h.date.updateRange).toHaveBeenCalledWith(
			"Tasks/A.md",
			"note.start",
			"2026-10-02",
			"note.end",
			"2026-10-03",
		);
	});

	it("uses the date capability for an end-only resize and keeps the existing start", async () => {
		const h = harness();
		await h.writer.onTasksChange([{ ...h.before[0]!, endDate: "2026-10-06" }, h.before[1]!]);

		expect(h.date.updateRange).toHaveBeenCalledWith(
			"Tasks/A.md",
			"note.start",
			"2026-10-01",
			"note.end",
			"2026-10-05",
		);
		expect(h.property.setProperty).not.toHaveBeenCalled();
	});

	it("rejects a Date range whose inclusive end would precede its start", async () => {
		const h = harness();
		await h.writer.onTasksChange([
			{ ...h.before[0]!, startDate: "2026-10-03", endDate: "2026-10-03" },
			h.before[1]!,
		]);

		expect(h.date.updateRange).not.toHaveBeenCalled();
		expect(h.revertTasks).toHaveBeenCalledWith(h.before);
		expect(h.notice).toHaveBeenCalledWith(
			"Could not save Tasks/A.md: end must not be earlier than start.",
		);
		expect(h.writer.tasks).toBe(h.before);
	});

	it("allows a progress-only edit when the existing note already has a reversed range", async () => {
		const h = harness();
		const before = [
			task("Tasks/A.md", {
				startDate: "2026-10-03",
				endDate: "2026-10-03",
				progress: 20,
			}),
		];
		h.writer.replaceBaseline(before);

		await h.writer.onTasksChange([{ ...before[0]!, progress: 45 }]);

		expect(h.date.updateRange).not.toHaveBeenCalled();
		expect(h.property.setProperties).toHaveBeenCalledWith("Tasks/A.md", { "note.progress": 45 });
		expect(h.revertTasks).not.toHaveBeenCalled();
		expect(h.notice).not.toHaveBeenCalled();
	});

	it("rejects reversed Date & time ranges but permits a zero-duration milestone", async () => {
		const h = harness();
		h.writer.replaceProperties({
			start: { id: "note.start", type: "datetime" },
			end: { id: "note.end", type: "datetime" },
		});
		h.writer.replaceBaseline([
			task("Tasks/A.md", { startDate: "2026-10-01T09:00", endDate: "2026-10-01T10:00" }),
		]);

		await h.writer.onTasksChange([
			task("Tasks/A.md", { startDate: "2026-10-01T11:00", endDate: "2026-10-01T10:00" }),
		]);
		expect(h.date.updateRange).not.toHaveBeenCalled();
		expect(h.revertTasks).toHaveBeenCalledOnce();

		await h.writer.onTasksChange([
			task("Tasks/A.md", { startDate: "2026-10-01T11:00", endDate: "2026-10-01T11:00" }),
		]);
		expect(h.date.updateRange).toHaveBeenCalledWith(
			"Tasks/A.md",
			"note.start",
			"2026-10-01T11:00",
			"note.end",
			"2026-10-01T11:00",
		);
	});

	it("validates a mixed Date & time start and Date end by the exclusive end boundary", async () => {
		const h = harness();
		h.writer.replaceProperties({
			start: { id: "note.start", type: "datetime" },
			end: { id: "note.end", type: "date" },
			dateTypes: new Map([["Tasks/A.md", { start: "datetime", end: "date" }]]),
		});
		h.writer.replaceBaseline([
			task("Tasks/A.md", {
				startDate: "2026-10-01T12:00",
				endDate: "2026-10-02",
			}),
		]);

		await h.writer.onTasksChange([
			task("Tasks/A.md", {
				startDate: "2026-10-02T12:00",
				endDate: "2026-10-03",
			}),
		]);

		expect(h.date.updateRange).toHaveBeenCalledWith(
			"Tasks/A.md",
			"note.start",
			"2026-10-02T12:00",
			"note.end",
			"2026-10-02",
		);
		expect(h.notice).not.toHaveBeenCalled();
	});

	it("does not validate a moved phase summary when phase-date writing is disabled", async () => {
		const before = [
			task("Phase.md", { startDate: "2026-10-01", endDate: "2026-10-03" }),
			task("Child.md", { parentId: "Phase.md", sequence: "1.1" }),
		];
		const h = harness({ writePhaseDates: false, dependencyPolicy: "maintain-gap" });
		h.writer.replaceBaseline(before);

		await h.writer.onTasksChange([
			{ ...before[0]!, startDate: "2026-10-05", endDate: "2026-10-05" },
			{ ...before[1]!, startDate: "2026-10-05", endDate: "2026-10-07" },
		]);

		expect(h.date.updateRange).toHaveBeenCalledOnce();
		expect(h.date.updateRange).toHaveBeenCalledWith(
			"Child.md",
			"note.start",
			"2026-10-05",
			"note.end",
			"2026-10-06",
		);
		expect(h.revertTasks).not.toHaveBeenCalled();
		expect(h.notice).not.toHaveBeenCalled();
	});

	it("rebuilds a clamped Date phase from normalized descendants before validating the batch", async () => {
		const before = [
			task("Phase.md", { startDate: "2026-09-19", endDate: "2026-09-21" }),
			task("Child.md", {
				parentId: "Phase.md",
				sequence: "1.1",
				startDate: "2026-09-19",
				endDate: "2026-09-21",
			}),
		];
		const h = harness({ writePhaseDates: true, scale: "day" });
		h.writer.replaceBaseline(before);

		await h.writer.onTasksChange([
			{ ...before[0]!, startDate: "2026-09-20T11:25:00.000Z", endDate: "2026-09-20T12:30:00.000Z" },
			{ ...before[1]!, startDate: "2026-09-20T00:00:00.000Z", endDate: "2026-09-22T00:00:00.000Z" },
		]);

		expect(h.revertTasks).not.toHaveBeenCalled();
		expect(h.notice).not.toHaveBeenCalled();
		expect(h.date.updateRange).toHaveBeenCalledWith(
			"Phase.md",
			"note.start",
			"2026-09-20",
			"note.end",
			"2026-09-21",
		);
		expect(h.date.updateRange).toHaveBeenCalledWith(
			"Child.md",
			"note.start",
			"2026-09-20",
			"note.end",
			"2026-09-21",
		);
		expect(h.writer.tasks[0]).toMatchObject({ startDate: "2026-09-20", endDate: "2026-09-22" });
	});

	it("rejects a reversed task draft before note creation", async () => {
		const createTask = vi.fn().mockResolvedValue(undefined);
		const h = harness({ createTask });
		await h.writer.onTaskCreate({ startDate: "2026-10-05T00:00", endDate: "2026-10-04T00:00" });

		expect(createTask).not.toHaveBeenCalled();
		expect(h.notice).toHaveBeenCalledWith("End must not be earlier than start.");
	});

	it("batches a summary drag into one date write per real descendant", async () => {
		const before = [
			task("unimian-synthetic://group/Project", { endDate: "2026-10-05" }),
			task("Tasks/A.md", { parentId: "unimian-synthetic://group/Project", sequence: "1.1" }),
			task("Tasks/B.md", { parentId: "unimian-synthetic://group/Project", sequence: "1.2" }),
		];
		const h = harness();
		h.writer.replaceBaseline(before);
		await h.writer.onTasksChange(
			before.map((item) => ({
				...item,
				startDate: "2026-10-02",
				endDate: item.id.includes("synthetic") ? "2026-10-06" : "2026-10-04",
			})),
		);

		expect(h.date.updateRange).toHaveBeenCalledTimes(2);
		expect(h.date.updateRange).toHaveBeenCalledWith(
			"Tasks/A.md",
			"note.start",
			"2026-10-02",
			"note.end",
			"2026-10-03",
		);
		expect(h.date.updateRange).toHaveBeenCalledWith(
			"Tasks/B.md",
			"note.start",
			"2026-10-02",
			"note.end",
			"2026-10-03",
		);
	});

	it("accepts only FS dependency drawing and persists the successor link once", async () => {
		const h = harness();
		const fs: GanttDependencyChange = {
			predecessorId: "Tasks/A.md",
			successorId: "Tasks/B.md",
			type: "FS",
		};
		const ss: GanttDependencyChange = { ...fs, type: "SS" };

		expect(h.writer.onDependencyCreate(fs)).toBe(true);
		expect(h.writer.onDependencyCreate(ss)).toBe(false);
		await h.writer.onTasksChange([
			h.before[0]!,
			{ ...h.before[1]!, dependencies: [{ targetId: "Tasks/A.md", type: "FS" }] },
		]);

		expect(h.dependency.setDependencies).toHaveBeenCalledOnce();
		expect(h.dependency.setDependencies).toHaveBeenCalledWith("Tasks/B.md", "note.depends_on", [
			"[[Tasks/A]]",
		]);
	});

	it("writes dependency and parent links in the form the caller generates", async () => {
		const before = [task("Tasks/A.md"), task("Tasks/B.md", { sequence: "2" })];
		const formatLink = vi.fn(
			(target: string) => "[[" + target.split("/").at(-1)!.replace(/\.md$/i, "") + "]]",
		);
		const h = harness();
		h.writer.replaceBaseline(before, { currentDependsOn: new Map() });
		h.writer.replaceProperties({ ...h.writer["properties"], formatLink });

		h.writer.onDependencyCreate({
			predecessorId: "Tasks/A.md",
			successorId: "Tasks/B.md",
			type: "FS",
		});
		await h.writer.onTasksChange([
			before[0]!,
			{ ...before[1]!, dependencies: [{ targetId: "Tasks/A.md", type: "FS" }] },
		]);

		expect(h.dependency.setDependencies).toHaveBeenCalledWith("Tasks/B.md", "note.depends_on", [
			"[[A]]",
		]);
		expect(formatLink).toHaveBeenCalledWith("Tasks/A.md", "Tasks/B.md");
	});

	it("gives one task two dependencies, even when the second is drawn before Bases echoes the first", async () => {
		const before = [
			task("Tasks/A.md"),
			task("Tasks/B.md", { sequence: "2" }),
			task("Tasks/C.md", { sequence: "3" }),
		];
		const h = harness();
		h.writer.replaceBaseline(before, { currentDependsOn: new Map() });
		const fs = (predecessorId: string) => ({
			predecessorId,
			successorId: "Tasks/C.md",
			type: "FS" as const,
		});
		const withLinks = (targets: string[]) =>
			before.map((item) =>
				item.id === "Tasks/C.md"
					? {
							...item,
							dependencies: targets.map((targetId) => ({ targetId, type: "FS" as const })),
						}
					: item,
			);

		expect(h.writer.onDependencyCreate(fs("Tasks/A.md"))).toBe(true);
		await h.writer.onTasksChange(withLinks(["Tasks/A.md"]));
		expect(h.writer.onDependencyCreate(fs("Tasks/B.md"))).toBe(true);
		await h.writer.onTasksChange(withLinks(["Tasks/A.md", "Tasks/B.md"]));

		expect(h.dependency.setDependencies).toHaveBeenNthCalledWith(
			1,
			"Tasks/C.md",
			"note.depends_on",
			["[[Tasks/A]]"],
		);
		expect(h.dependency.setDependencies).toHaveBeenNthCalledWith(
			2,
			"Tasks/C.md",
			"note.depends_on",
			["[[Tasks/A]]", "[[Tasks/B]]"],
		);
	});

	it("preserves dependencies when a date gesture omits them from the library task array", async () => {
		const h = harness();
		const before = [
			task("Tasks/A.md"),
			task("Tasks/B.md", { sequence: "2", dependencies: [{ targetId: "Tasks/A.md", type: "FS" }] }),
		];
		h.writer.replaceBaseline(before, {
			currentDependsOn: new Map([["Tasks/B.md", "[[Tasks/A]]"]]),
		});

		await h.writer.onTasksChange([
			{ ...before[0]!, startDate: "2026-10-02", endDate: "2026-10-04" },
			{ ...before[1]!, dependencies: undefined },
		]);

		expect(h.dependency.setDependencies).not.toHaveBeenCalled();
		expect(h.writer.tasks[1]?.dependencies).toEqual([{ targetId: "Tasks/A.md", type: "FS" }]);
	});

	it("routes dependency deletion, reparenting, and sibling ordering without unrelated writes", async () => {
		const before = [
			task("Tasks/A.md", {
				dependencies: [{ targetId: "Tasks/B.md", type: "FS" }],
				parentId: "Phase/One.md",
				sequence: "1.1",
			}),
			task("Tasks/B.md", { parentId: "Phase/Two.md", sequence: "2.1" }),
		];
		const h = harness({});
		h.writer.replaceBaseline(before, {
			currentOrder: new Map([
				["Tasks/A.md", 10],
				["Tasks/B.md", 10],
			]),
			currentDependsOn: new Map([["Tasks/A.md", "[[Tasks/B]]"]]),
		});
		const move: GanttTaskMoveChange = {
			taskId: "Tasks/A.md",
			fromParentId: "Phase/One.md",
			fromIndex: 0,
			toParentId: "Phase/Two.md",
			toIndex: 1,
			afterId: "Tasks/B.md",
			beforeId: null,
		};
		expect(h.writer.onTaskMove(move)).toBe(true);
		expect(
			h.writer.onDependencyDelete({
				predecessorId: "Tasks/B.md",
				successorId: "Tasks/A.md",
				type: "FS",
			}),
		).toBe(true);
		await h.writer.onTasksChange([
			before[1]!,
			{ ...before[0]!, dependencies: [], parentId: "Phase/Two.md", sequence: "2.2" },
		]);

		expect(h.dependency.setDependencies).toHaveBeenCalledWith("Tasks/A.md", "note.depends_on", "");
		expect(h.property.setProperties).toHaveBeenCalledWith("Tasks/A.md", {
			"note.parent": "[[Phase/Two]]",
			"note.order": 20,
		});
	});

	it("rejects synthetic reparenting and reorder without an Order property", () => {
		const h = harness();
		const synthetic = {
			taskId: "Tasks/A.md",
			fromParentId: null,
			fromIndex: 0,
			toParentId: "unimian-synthetic://group/X",
			toIndex: 0,
			afterId: null,
			beforeId: null,
		};
		expect(h.writer.onTaskMove(synthetic)).toBe(false);

		const noOrder = harness({ properties: undefined });
		noOrder.writer.replaceProperties({ start: { id: "note.start", type: "date" } });
		expect(
			noOrder.writer.onTaskMove({ ...synthetic, toParentId: null, fromParentId: null, toIndex: 1 }),
		).toBe(false);
	});

	it("reverts the previous array and reports a failed write", async () => {
		const h = harness();
		h.date.updateRange.mockResolvedValue({ ok: false, reason: "error", message: "disk full" });
		await h.writer.onTasksChange([{ ...h.before[0]!, startDate: "2026-10-02" }, h.before[1]!]);

		expect(h.revertTasks).toHaveBeenCalledWith(h.before);
		expect(h.notice).toHaveBeenCalledWith("Could not save Gantt change: disk full");
		expect(h.writer.tasks).toBe(h.before);
	});

	it("turns a thrown capability error into a revert instead of an unhandled rejection", async () => {
		const h = harness();
		h.date.updateRange.mockRejectedValue(new Error("vault locked"));
		await expect(
			h.writer.onTasksChange([{ ...h.before[0]!, startDate: "2026-10-02" }, h.before[1]!]),
		).resolves.toBeUndefined();

		expect(h.revertTasks).toHaveBeenCalledWith(h.before);
		expect(h.notice).toHaveBeenCalledWith("Could not save Gantt change: vault locked");
	});

	it("applies gestures in order, each diffed against the previous result", async () => {
		const h = harness();
		let release!: () => void;
		h.date.updateRange.mockImplementationOnce(
			() =>
				new Promise((resolve) => {
					release = () => resolve({ ok: true });
				}),
		);
		const first = [
			{ ...h.before[0]!, startDate: "2026-10-02", endDate: "2026-10-04" },
			h.before[1]!,
		];
		const second = [{ ...first[0]!, progress: 60 }, h.before[1]!];

		const one = h.writer.onTasksChange(first);
		const two = h.writer.onTasksChange(second);
		await Promise.resolve();
		expect(h.property.setProperties).not.toHaveBeenCalled();
		release();
		await Promise.all([one, two]);

		expect(h.date.updateRange).toHaveBeenCalledOnce();
		expect(h.property.setProperties).toHaveBeenCalledOnce();
		expect(h.property.setProperties).toHaveBeenCalledWith("Tasks/A.md", { "note.progress": 60 });
		expect(h.writer.tasks).toBe(second);
	});

	it("voids gestures queued behind a failed one, since the chart is rebuilt from the old baseline", async () => {
		const h = harness();
		h.date.updateRange.mockResolvedValueOnce({ ok: false, reason: "error", message: "nope" });
		const first = [{ ...h.before[0]!, startDate: "2026-10-02" }, h.before[1]!];
		const second = [{ ...first[0]!, progress: 60 }, h.before[1]!];

		await Promise.all([h.writer.onTasksChange(first), h.writer.onTasksChange(second)]);

		expect(h.revertTasks).toHaveBeenCalledOnce();
		expect(h.property.setProperties).not.toHaveBeenCalled();
		expect(h.writer.tasks).toBe(h.before);
		expect(h.gate.begin).toHaveBeenCalledTimes(2);
		expect(h.gate.end).toHaveBeenCalledTimes(2);
	});

	it("brackets every gesture with the echo gate, including ones that write nothing", async () => {
		const h = harness();
		await h.writer.onTasksChange(h.before);
		await h.writer.onTasksChange([{ ...h.before[0]!, progress: 35 }, h.before[1]!]);

		expect(h.gate.begin).toHaveBeenCalledTimes(2);
		expect(h.gate.end).toHaveBeenCalledTimes(2);
	});

	it("delegates a task draft to the configured note creator", async () => {
		const createTask = vi.fn().mockResolvedValue(undefined);
		const h = harness({ createTask });
		await h.writer.onTaskCreate({ startDate: "2026-10-04T00:00", endDate: "2026-10-05T00:00" });
		expect(createTask).toHaveBeenCalledWith({
			startDate: "2026-10-04T00:00",
			endDate: "2026-10-05T00:00",
		});
	});
});

describe("Gantt guarded shifts (P3-T6)", () => {
	const shiftTasks = () => {
		const a = task("Tasks/A.md", { startDate: "2026-10-01", endDate: "2026-10-03", name: "A" });
		const b = task("Tasks/B.md", {
			startDate: "2026-10-03",
			endDate: "2026-10-05",
			sequence: "2",
			name: "B",
			dependencies: [{ targetId: a.id, type: "FS" }],
		});
		return {
			before: [a, b],
			moved: [{ ...a, startDate: "2026-10-03", endDate: "2026-10-05" }, b],
		};
	};

	it("writes nothing until the shift is confirmed", async () => {
		let answer!: (choice: "all" | "direct" | "cancel") => void;
		const confirmShift = vi.fn(
			() => new Promise<"all" | "direct" | "cancel">((resolve) => (answer = resolve)),
		);
		const h = harness({ dependencyPolicy: "overlap", confirmShift });
		const { before, moved } = shiftTasks();
		h.writer.replaceBaseline(before, {
			stored: new Map([
				[before[0]!.id, { start: "2026-10-01", end: "2026-10-02", links: "" }],
				[before[1]!.id, { start: "2026-10-03", end: "2026-10-04", links: "FS:Tasks/A.md" }],
			]),
		});
		const job = h.writer.onTasksChange(moved);
		await Promise.resolve();
		await Promise.resolve();
		expect(confirmShift).toHaveBeenCalledOnce();
		expect(h.date.updateRange).not.toHaveBeenCalled();
		expect(h.gate.end).not.toHaveBeenCalled();
		answer("all");
		await job;
		expect(h.date.updateRange.mock.calls.map(([path]) => path)).toEqual([
			"Tasks/A.md",
			"Tasks/B.md",
		]);
		expect(h.gate.end).toHaveBeenCalledOnce();
	});

	it("cancel restores the chart and writes nothing", async () => {
		const h = harness({
			dependencyPolicy: "overlap",
			confirmShift: vi.fn().mockResolvedValue("cancel"),
		});
		const { before, moved } = shiftTasks();
		h.writer.replaceBaseline(before);
		await h.writer.onTasksChange(moved);
		expect(h.revertTasks).toHaveBeenCalledWith(before);
		expect(h.date.updateRange).not.toHaveBeenCalled();
	});

	it("treats a rejected confirmation as cancel and runs the later queued gesture", async () => {
		const h = harness({
			dependencyPolicy: "overlap",
			confirmShift: vi.fn().mockRejectedValue(new Error("dialog failed")),
		});
		const { before, moved } = shiftTasks();
		h.writer.replaceBaseline(before);
		await h.writer.onTasksChange(moved);
		await h.writer.onTasksChange([{ ...before[0]!, progress: 45 }, before[1]!]);
		expect(h.date.updateRange).not.toHaveBeenCalled();
		expect(h.property.setProperties).toHaveBeenCalledWith("Tasks/A.md", { "note.progress": 45 });
		expect(h.notice).toHaveBeenCalledOnce();
	});

	it("direct writes only the edited note", async () => {
		const h = harness({
			dependencyPolicy: "overlap",
			confirmShift: vi.fn().mockResolvedValue("direct"),
		});
		const { before, moved } = shiftTasks();
		h.writer.replaceBaseline(before);
		await h.writer.onTasksChange(moved);
		expect(h.date.updateRange.mock.calls.map(([path]) => path)).toEqual(["Tasks/A.md"]);
		expect(h.writer.tasks[1]).toMatchObject({ startDate: before[1]!.startDate });
	});

	it("does not prompt when no successor moves", async () => {
		const h = harness({ dependencyPolicy: "overlap" });
		const { before } = shiftTasks();
		const farSuccessor = { ...before[1]!, startDate: "2026-11-01", endDate: "2026-11-03" };
		const tasks = [before[0]!, farSuccessor];
		h.writer.replaceBaseline(tasks);
		await h.writer.onTasksChange([{ ...tasks[0]!, endDate: "2026-10-04" }, tasks[1]!]);
		expect(h.confirmShift).not.toHaveBeenCalled();
		expect(h.date.updateRange).toHaveBeenCalledOnce();
	});

	it("does not shift without a confirmation handler", async () => {
		const h = harness({ dependencyPolicy: "overlap", confirmShift: undefined });
		const { before, moved } = shiftTasks();
		h.writer.replaceBaseline(before);
		await h.writer.onTasksChange(moved);
		expect(h.date.updateRange.mock.calls.map(([path]) => path)).toEqual(["Tasks/A.md"]);
	});

	it("aborts before the dialog when an external edit was already waiting", async () => {
		const stored = new Map<string, { start?: string; end?: string; links: string }>();
		const confirmShift = vi.fn().mockResolvedValue("all");
		const h = harness({
			dependencyPolicy: "overlap",
			confirmShift,
			readStored: () => stored,
		});
		const { before, moved } = shiftTasks();
		h.writer.replaceBaseline(before, {
			stored: new Map([
				["Tasks/A.md", { start: "2026-10-01", end: "2026-10-02", links: "" }],
				["Tasks/B.md", { start: "2026-10-03", end: "2026-10-04", links: "FS:Tasks/A.md" }],
			]),
		});
		stored.set("Tasks/A.md", { start: "2026-10-02", end: "2026-10-03", links: "" });
		stored.set("Tasks/B.md", { start: "2026-10-03", end: "2026-10-04", links: "FS:Tasks/A.md" });
		await h.writer.onTasksChange(moved);
		expect(confirmShift).not.toHaveBeenCalled();
		expect(h.date.updateRange).not.toHaveBeenCalled();
		expect(h.revertTasks).toHaveBeenCalledOnce();
	});

	it("treats a missing note from readStored as stale", async () => {
		const h = harness({
			dependencyPolicy: "overlap",
			readStored: () =>
				new Map([["Tasks/A.md", { start: "2026-10-01", end: "2026-10-02", links: "" }]]),
		});
		const { before, moved } = shiftTasks();
		h.writer.replaceBaseline(before);
		await h.writer.onTasksChange(moved);
		expect(h.confirmShift).not.toHaveBeenCalled();
		expect(h.date.updateRange).not.toHaveBeenCalled();
	});

	it("aborts when a stored date changed during the dialog", async () => {
		const stored = new Map<string, { start?: string; end?: string; links: string }>();
		let answer!: (choice: "all" | "direct" | "cancel") => void;
		const h = harness({
			dependencyPolicy: "overlap",
			confirmShift: () => new Promise((resolve) => (answer = resolve)),
			readStored: () => stored,
		});
		const { before, moved } = shiftTasks();
		const accepted = new Map<string, { start?: string; end?: string; links: string }>([
			["Tasks/A.md", { start: "2026-10-01", end: "2026-10-02", links: "" }],
			["Tasks/B.md", { start: "2026-10-03", end: "2026-10-04", links: "FS:Tasks/A.md" }],
		]);
		h.writer.replaceBaseline(before, { stored: accepted });
		for (const [id, value] of accepted) stored.set(id, value);
		const job = h.writer.onTasksChange(moved);
		await Promise.resolve();
		await Promise.resolve();
		stored.set("Tasks/B.md", { start: "2026-12-01", end: "2026-12-02", links: "FS:Tasks/A.md" });
		answer("all");
		await job;
		expect(h.date.updateRange).not.toHaveBeenCalled();
		expect(h.revertTasks).toHaveBeenCalledOnce();
	});

	it.each(["before echo", "after echo"] as const)(
		"accepts a prior view write %s",
		async (echoTiming) => {
			const current = new Map<string, { start?: string; end?: string; links: string }>();
			const h = harness({
				dependencyPolicy: "overlap",
				readStored: () => current,
			});
			const { before } = shiftTasks();
			const accepted = new Map([
				["Tasks/A.md", { start: "2026-10-01", end: "2026-10-02", links: "" }],
				["Tasks/B.md", { start: "2026-10-03", end: "2026-10-04", links: "FS:Tasks/A.md" }],
			]);
			h.writer.replaceBaseline(before, { stored: accepted });
			for (const [id, value] of accepted) current.set(id, value);
			await h.writer.onTasksChange([
				{ ...before[0]!, startDate: "2026-10-03", endDate: "2026-10-05" },
				before[1]!,
			]);
			if (echoTiming === "after echo") {
				current.set("Tasks/A.md", { start: "2026-10-03", end: "2026-10-04", links: "" });
				current.set("Tasks/B.md", {
					start: "2026-10-05",
					end: "2026-10-06",
					links: "FS:Tasks/A.md",
				});
			}
			await h.writer.onTasksChange([
				{ ...before[0]!, startDate: "2026-10-04", endDate: "2026-10-06" },
				{ ...before[1]!, startDate: "2026-10-05", endDate: "2026-10-07" },
			]);
			expect(h.date.updateRange).toHaveBeenCalledTimes(4);
		},
	);

	it("accepts its successful relation write in a later guarded shift", async () => {
		const stored = new Map<string, { start?: string; end?: string; links: string }>();
		const h = harness({
			dependencyPolicy: "overlap",
			readStored: () => stored,
		});
		h.writer.replaceProperties({
			...h.writer["properties"],
			typedLinks: { SS: { id: "note.depends_on_ss", storage: "list", current: new Map() } },
			resolveLink: (target) => (target.endsWith(".md") ? target : `Tasks/${target}.md`),
		});
		const { before, moved } = shiftTasks();
		const accepted = new Map([
			["Tasks/A.md", { start: "2026-10-01", end: "2026-10-02", links: "" }],
			["Tasks/B.md", { start: "2026-10-03", end: "2026-10-04", links: "FS:Tasks/A.md" }],
		]);
		h.writer.replaceBaseline(before, { stored: accepted });
		for (const [id, value] of accepted) stored.set(id, value);
		await h.writer.changeLink(
			{ predecessorId: "Tasks/A.md", successorId: "Tasks/B.md", type: "SS" },
			"add",
		);
		stored.set("Tasks/B.md", {
			start: "2026-10-03",
			end: "2026-10-04",
			links: "FS:Tasks/A.md|SS:Tasks/A.md",
		});
		await h.writer.onTasksChange(moved);
		expect(h.confirmShift).toHaveBeenCalledOnce();
		expect(h.date.updateRange.mock.calls.map(([path]) => path)).toEqual([
			"Tasks/A.md",
			"Tasks/B.md",
		]);
	});

	it("stops at the first failed note and names both groups", async () => {
		const h = harness({
			dependencyPolicy: "overlap",
			confirmShift: vi.fn().mockResolvedValue("all"),
		});
		const a = task("Tasks/A.md", { name: "A", startDate: "2026-10-01", endDate: "2026-10-03" });
		const b = task("Tasks/B.md", {
			name: "B",
			startDate: "2026-10-03",
			endDate: "2026-10-05",
			dependencies: [{ targetId: a.id, type: "FS" }],
		});
		const c = task("Tasks/C.md", {
			name: "C",
			startDate: "2026-10-05",
			endDate: "2026-10-07",
			dependencies: [{ targetId: b.id, type: "FS" }],
		});
		const before = [a, b, c];
		h.writer.replaceBaseline(before);
		h.date.updateRange
			.mockResolvedValueOnce({ ok: true })
			.mockResolvedValueOnce({ ok: false, reason: "error", message: "Locked" });
		await h.writer.onTasksChange([{ ...a, endDate: "2026-10-05" }, b, c]);
		expect(h.date.updateRange.mock.calls.map(([path]) => path)).toEqual([a.id, b.id]);
		expect(h.revertTasks).toHaveBeenCalledWith([{ ...a, endDate: "2026-10-05" }, b, c]);
		expect(h.notice).toHaveBeenCalledWith(expect.stringMatching(/Changed: A.*Not changed: B, C/));
	});

	it("treats a thrown shift write as a failure and still ends the gate", async () => {
		const h = harness({
			dependencyPolicy: "overlap",
			confirmShift: vi.fn().mockResolvedValue("all"),
		});
		const { before, moved } = shiftTasks();
		h.writer.replaceBaseline(before);
		h.date.updateRange.mockRejectedValueOnce(new Error("vault locked"));
		await expect(h.writer.onTasksChange(moved)).resolves.toBeUndefined();
		expect(h.revertTasks).toHaveBeenCalledOnce();
		expect(h.gate.begin).toHaveBeenCalledOnce();
		expect(h.gate.end).toHaveBeenCalledOnce();
	});

	it("cancels an unanswered dialog on dispose even if all arrives later", async () => {
		let answer!: (choice: "all" | "direct" | "cancel") => void;
		const h = harness({
			dependencyPolicy: "overlap",
			confirmShift: () => new Promise((resolve) => (answer = resolve)),
		});
		const { before, moved } = shiftTasks();
		h.writer.replaceBaseline(before);
		const job = h.writer.onTasksChange(moved);
		await Promise.resolve();
		await Promise.resolve();
		h.writer.dispose();
		answer("all");
		await job;
		expect(h.date.updateRange).not.toHaveBeenCalled();
		expect(h.renderTasks).not.toHaveBeenCalled();
		expect(h.revertTasks).not.toHaveBeenCalled();
	});

	it("finishes confirmed writes after dispose without rendering", async () => {
		const releases: Array<() => void> = [];
		const h = harness({
			dependencyPolicy: "overlap",
			confirmShift: vi.fn().mockResolvedValue("all"),
		});
		const { before, moved } = shiftTasks();
		h.writer.replaceBaseline(before);
		h.date.updateRange.mockImplementation(
			() =>
				new Promise((resolve) => {
					releases.push(() => resolve({ ok: true }));
				}),
		);
		const job = h.writer.onTasksChange(moved);
		await vi.waitFor(() => expect(h.date.updateRange).toHaveBeenCalledOnce());
		h.writer.dispose();
		releases.shift()?.();
		await vi.waitFor(() => expect(h.date.updateRange).toHaveBeenCalledTimes(2));
		releases.shift()?.();
		await job;
		expect(h.date.updateRange).toHaveBeenCalledTimes(2);
		expect(h.renderTasks).not.toHaveBeenCalled();
		expect(h.revertTasks).not.toHaveBeenCalled();
	});

	it("still runs a queued schedule write after a cancelled dialog", async () => {
		const h = harness({
			dependencyPolicy: "overlap",
			confirmShift: vi.fn().mockResolvedValue("cancel"),
		});
		const { before, moved } = shiftTasks();
		h.writer.replaceBaseline(before);
		h.writer.replaceScheduleGuards({
			writable: new Set(["note.actual_end"]),
			fixedStart: new Set(),
		});
		const job = h.writer.onTasksChange(moved);
		const schedule = h.writer.writeScheduleDate("Tasks/A.md", "note.actual_end", "2026-10-08");
		await Promise.all([job, schedule]);
		expect(h.date.updateRange).toHaveBeenCalledWith("Tasks/A.md", "note.actual_end", "2026-10-08");
		expect(h.date.updateRange).toHaveBeenCalledTimes(1);
	});

	it("discards a gesture queued during confirmation with one notice", async () => {
		let answer!: (choice: "all" | "direct" | "cancel") => void;
		const h = harness({
			dependencyPolicy: "overlap",
			confirmShift: () => new Promise((resolve) => (answer = resolve)),
		});
		const { before, moved } = shiftTasks();
		h.writer.replaceBaseline(before);
		const first = h.writer.onTasksChange(moved);
		await vi.waitFor(() => expect(answer).toBeTypeOf("function"));
		const stale = h.writer.onTasksChange([
			{ ...before[0]!, startDate: "2026-10-01", endDate: "2026-10-03" },
			{ ...before[1]!, startDate: "2026-10-03", endDate: "2026-10-05" },
		]);
		answer("all");
		await Promise.all([first, stale]);
		expect(h.date.updateRange.mock.calls.map(([path]) => path)).toEqual([
			"Tasks/A.md",
			"Tasks/B.md",
		]);
		expect(h.notice).toHaveBeenCalledOnce();
		expect(h.writer.tasks[1]).toMatchObject({ startDate: "2026-10-05" });
	});

	it("restores the chart when a gesture was queued behind a direct-only answer", async () => {
		let answer!: (choice: "all" | "direct" | "cancel") => void;
		const h = harness({
			dependencyPolicy: "overlap",
			confirmShift: () => new Promise((resolve) => (answer = resolve)),
		});
		const { before, moved } = shiftTasks();
		h.writer.replaceBaseline(before);
		const first = h.writer.onTasksChange(moved);
		await vi.waitFor(() => expect(answer).toBeTypeOf("function"));
		const stale = h.writer.onTasksChange([moved[0]!, { ...before[1]!, progress: 80 }]);
		answer("direct");
		await Promise.all([first, stale]);
		expect(h.revertTasks).toHaveBeenCalledExactlyOnceWith(h.writer.tasks);
		expect(h.writer.tasks[1]).toMatchObject({ startDate: "2026-10-03" });
		expect(h.property.setProperties).not.toHaveBeenCalled();
	});

	it("writes the dates and the new order of a successor changed by the same gesture", async () => {
		const h = harness({ dependencyPolicy: "overlap" });
		const { before, moved } = shiftTasks();
		h.writer.replaceBaseline(before);
		await h.writer.onTasksChange([
			{ ...moved[0]!, sequence: "2" },
			{ ...moved[1]!, sequence: "1" },
		]);
		expect(h.date.updateRange.mock.calls.map((call) => [call[0], call[2]])).toEqual([
			["Tasks/A.md", "2026-10-03"],
			["Tasks/B.md", "2026-10-05"],
		]);
		expect(h.property.setProperties.mock.calls).toEqual([
			["Tasks/A.md", { "note.order": 20 }],
			["Tasks/B.md", { "note.order": 10 }],
		]);
		// The order just written is known before Bases echoes it, so it is not written again.
		h.property.setProperties.mockClear();
		await h.writer.onTasksChange(
			h.writer.tasks.map((item) => ({ ...item, progress: item.id === "Tasks/A.md" ? 90 : 0 })),
		);
		for (const [, values] of h.property.setProperties.mock.calls)
			expect(values).not.toHaveProperty("note.order");
	});

	it("accepts a drawn FS link in a later guarded shift", async () => {
		const stored = new Map([
			["Tasks/A.md", { start: "2026-10-01", end: "2026-10-02", links: "" }],
			["Tasks/B.md", { start: "2026-10-03", end: "2026-10-04", links: "" }],
		]);
		const h = harness({ dependencyPolicy: "overlap", readStored: () => stored });
		const { before, moved } = shiftTasks();
		const unlinked = [before[0]!, { ...before[1]!, dependencies: [] }];
		h.writer.replaceBaseline(unlinked, { stored: new Map(stored) });
		h.writer.onDependencyCreate({
			fromId: "Tasks/A.md",
			toId: "Tasks/B.md",
			type: "FS",
		} as unknown as Parameters<typeof h.writer.onDependencyCreate>[0]);
		await h.writer.onTasksChange(before);
		expect(h.dependency.setDependencies).toHaveBeenCalledOnce();
		stored.set("Tasks/B.md", { ...stored.get("Tasks/B.md")!, links: "FS:Tasks/A.md" });
		await h.writer.onTasksChange(moved);
		expect(h.confirmShift).toHaveBeenCalledOnce();
		expect(h.date.updateRange).toHaveBeenCalledTimes(2);
	});

	it("reports only the failure when an ordinary save fails with a gesture behind it", async () => {
		const h = harness();
		h.date.updateRange.mockResolvedValueOnce({ ok: false, reason: "error", message: "nope" });
		const first = [{ ...h.before[0]!, startDate: "2026-10-02" }, h.before[1]!];
		await Promise.all([
			h.writer.onTasksChange(first),
			h.writer.onTasksChange([{ ...first[0]!, progress: 60 }, h.before[1]!]),
		]);
		expect(h.notice.mock.calls).toEqual([["Could not save Gantt change: nope"]]);
	});

	it("still saves an ordinary edit queued before the view closed", async () => {
		const h = harness();
		const job = h.writer.onTasksChange([{ ...h.before[0]!, progress: 60 }, h.before[1]!]);
		h.writer.dispose();
		await job;
		expect(h.property.setProperties).toHaveBeenCalledExactlyOnceWith("Tasks/A.md", {
			"note.progress": 60,
		});
		expect(h.renderTasks).not.toHaveBeenCalled();
	});

	it("runs actual-date and relation writes queued behind confirmation in order", async () => {
		let answer!: (choice: "all" | "direct" | "cancel") => void;
		const h = harness({
			dependencyPolicy: "overlap",
			confirmShift: () => new Promise((resolve) => (answer = resolve)),
		});
		h.writer.replaceScheduleGuards({
			writable: new Set(["note.actual_end"]),
			fixedStart: new Set(),
		});
		h.writer.replaceProperties({
			...h.writer["properties"],
			typedLinks: { SS: { id: "note.depends_on_ss", storage: "list", current: new Map() } },
			resolveLink: (target) => (target.endsWith(".md") ? target : `Tasks/${target}.md`),
		});
		const { before, moved } = shiftTasks();
		h.writer.replaceBaseline(before);
		const shift = h.writer.onTasksChange(moved);
		await vi.waitFor(() => expect(answer).toBeTypeOf("function"));
		const actual = h.writer.writeScheduleDate("Tasks/A.md", "note.actual_end", "2026-10-08");
		const relation = h.writer.changeLink(
			{ predecessorId: "Tasks/A.md", successorId: "Tasks/B.md", type: "SS" },
			"add",
		);
		answer("all");
		await Promise.all([shift, actual, relation]);
		expect(h.date.updateRange.mock.calls.map(([path, property]) => [path, property])).toEqual([
			["Tasks/A.md", "note.start"],
			["Tasks/B.md", "note.start"],
			["Tasks/A.md", "note.actual_end"],
		]);
		expect(h.dependency.setDependencies).toHaveBeenCalledWith("Tasks/B.md", "note.depends_on_ss", [
			"[[Tasks/A]]",
		]);
	});

	it("direct writes every edited child in a phase drag and no successor", async () => {
		const h = harness({
			dependencyPolicy: "overlap",
			confirmShift: vi.fn().mockResolvedValue("direct"),
		});
		const phase = task("Phase.md", { startDate: "2026-10-01", endDate: "2026-10-05" });
		const first = task("Tasks/A.md", {
			parentId: phase.id,
			startDate: "2026-10-01",
			endDate: "2026-10-03",
			sequence: "1.1",
		});
		const second = task("Tasks/B.md", {
			parentId: phase.id,
			startDate: "2026-10-03",
			endDate: "2026-10-05",
			sequence: "1.2",
		});
		const successor = task("Tasks/C.md", {
			startDate: "2026-10-05",
			endDate: "2026-10-07",
			sequence: "2",
			dependencies: [{ targetId: phase.id, type: "FS" }],
		});
		const before = [phase, first, second, successor];
		h.writer.replaceBaseline(before);
		await h.writer.onTasksChange([
			phase,
			{ ...first, startDate: "2026-10-03", endDate: "2026-10-05" },
			{ ...second, startDate: "2026-10-05", endDate: "2026-10-07" },
			successor,
		]);
		expect(h.date.updateRange.mock.calls.map(([path]) => path)).toEqual([
			"Tasks/A.md",
			"Tasks/B.md",
		]);
		expect(h.date.updateRange).not.toHaveBeenCalledWith(
			"Tasks/C.md",
			expect.anything(),
			expect.anything(),
			expect.anything(),
			expect.anything(),
		);
	});

	it("keeps Date & time minutes when shifting a successor", async () => {
		const h = harness({ dependencyPolicy: "maintain-gap" });
		h.writer.replaceProperties({
			start: { id: "note.start", type: "datetime" },
			end: { id: "note.end", type: "datetime" },
		});
		const before = [
			task("Tasks/A.md", {
				startDate: "2026-10-01T09:15",
				endDate: "2026-10-03T10:45",
			}),
			task("Tasks/B.md", {
				startDate: "2026-10-03T10:45",
				endDate: "2026-10-05T11:15",
				dependencies: [{ targetId: "Tasks/A.md", type: "FS" }],
			}),
		];
		h.writer.replaceBaseline(before);
		await h.writer.onTasksChange([{ ...before[0]!, endDate: "2026-10-04T10:45" }, before[1]!]);
		expect(h.date.updateRange).toHaveBeenLastCalledWith(
			"Tasks/B.md",
			"note.start",
			"2026-10-04T10:45",
			"note.end",
			"2026-10-06T11:15",
		);
	});

	it("passes a blocked deadline in the confirmation plan when another successor shifts", async () => {
		const confirmShift = vi.fn().mockResolvedValue("all");
		const h = harness({
			dependencyPolicy: "overlap",
			confirmShift,
			shiftContext: () => ({
				facts: new Map([
					[
						"Tasks/D.md",
						{
							kind: "deadline",
							finished: false,
							startObserved: false,
							outdated: false,
							unreadable: false,
						},
					],
				]),
				blocked: new Map(),
			}),
		});
		const a = task("Tasks/A.md", { endDate: "2026-10-03" });
		const movable = task("Tasks/B.md", {
			startDate: "2026-10-03",
			endDate: "2026-10-05",
			dependencies: [{ targetId: a.id, type: "FS" }],
		});
		const deadline = task("Tasks/D.md", {
			startDate: "2026-10-03",
			endDate: "2026-10-03",
			dependencies: [{ targetId: a.id, type: "FS" }],
		});
		const before = [a, movable, deadline];
		h.writer.replaceBaseline(before);
		await h.writer.onTasksChange([{ ...a, endDate: "2026-10-05" }, movable, deadline]);
		expect(confirmShift.mock.calls[0]?.[0].blocked).toEqual([
			{ id: "Tasks/D.md", reason: "deadline", shortfall: 2 * 86_400_000 },
		]);
	});

	it("counts phase writes only when Write phase dates is enabled", async () => {
		const before = [
			task("Phase.md", { startDate: "2026-10-01", endDate: "2026-10-03" }),
			task("Tasks/A.md", {
				parentId: "Phase.md",
				startDate: "2026-10-01",
				endDate: "2026-10-03",
				sequence: "1.1",
			}),
			task("Tasks/B.md", {
				startDate: "2026-10-03",
				endDate: "2026-10-05",
				dependencies: [{ targetId: "Phase.md", type: "FS" }],
			}),
		];
		const after = [
			before[0]!,
			{ ...before[1]!, startDate: "2026-10-03", endDate: "2026-10-05" },
			before[2]!,
		];
		const confirmOff = vi.fn().mockResolvedValue("cancel");
		const off = harness({
			dependencyPolicy: "overlap",
			confirmShift: confirmOff,
			writePhaseDates: false,
		});
		off.writer.replaceBaseline(before);
		await off.writer.onTasksChange(after);
		expect(confirmOff.mock.calls[0]?.[1]).toBe(2);

		const confirmOn = vi.fn().mockResolvedValue("cancel");
		const on = harness({
			dependencyPolicy: "overlap",
			confirmShift: confirmOn,
			writePhaseDates: true,
		});
		on.writer.replaceBaseline(before);
		await on.writer.onTasksChange(after);
		expect(confirmOn.mock.calls[0]?.[1]).toBe(3);
	});

	it("discards a gesture queued between shift writes with one notice", async () => {
		let release!: () => void;
		const h = harness({
			dependencyPolicy: "overlap",
			confirmShift: vi.fn().mockResolvedValue("all"),
		});
		const { before, moved } = shiftTasks();
		h.writer.replaceBaseline(before);
		h.date.updateRange.mockImplementationOnce(
			() => new Promise((resolve) => (release = () => resolve({ ok: true }))),
		);
		const first = h.writer.onTasksChange(moved);
		await vi.waitFor(() => expect(h.date.updateRange).toHaveBeenCalledOnce());
		const stale = h.writer.onTasksChange([
			{ ...before[0]!, progress: 60 },
			{ ...before[1]!, startDate: "2026-10-04" },
		]);
		release();
		await Promise.all([first, stale]);
		expect(h.date.updateRange.mock.calls.map(([path]) => path)).toEqual([
			"Tasks/A.md",
			"Tasks/B.md",
		]);
		expect(h.notice).toHaveBeenCalledOnce();
	});

	it("catches a thrown second write without attempting rollback", async () => {
		const h = harness({
			dependencyPolicy: "overlap",
			confirmShift: vi.fn().mockResolvedValue("all"),
		});
		const a = task("Tasks/A.md", { name: "A", endDate: "2026-10-03" });
		const b = task("Tasks/B.md", {
			name: "B",
			startDate: "2026-10-03",
			endDate: "2026-10-05",
			dependencies: [{ targetId: a.id, type: "FS" }],
		});
		const c = task("Tasks/C.md", {
			name: "C",
			startDate: "2026-10-05",
			endDate: "2026-10-07",
			dependencies: [{ targetId: b.id, type: "FS" }],
		});
		const before = [a, b, c];
		h.writer.replaceBaseline(before);
		h.date.updateRange
			.mockResolvedValueOnce({ ok: true })
			.mockRejectedValueOnce(new Error("second locked"));
		await h.writer.onTasksChange([{ ...a, endDate: "2026-10-05" }, b, c]);
		expect(h.date.updateRange.mock.calls.map(([path]) => path)).toEqual([a.id, b.id]);
		expect(h.revertTasks.mock.calls).toEqual([[[{ ...a, endDate: "2026-10-05" }, b, c]]]);
		expect(h.notice).toHaveBeenCalledWith(expect.stringMatching(/Changed: A.*Not changed: B, C/));
	});

	it.each(["cancel", "rejection", "stale", "failure", "dispose"] as const)(
		"balances the echo gate on %s",
		async (outcome) => {
			const stored = new Map<string, { start?: string; end?: string; links: string }>();
			let answer: ((choice: "all" | "direct" | "cancel") => void) | undefined;
			const confirmation =
				outcome === "rejection"
					? vi.fn().mockRejectedValue(new Error("dialog failed"))
					: outcome === "failure"
						? vi.fn().mockResolvedValue("all")
						: () =>
								new Promise<"all" | "direct" | "cancel">((resolve) => {
									answer = resolve;
								});
			const h = harness({
				dependencyPolicy: "overlap",
				confirmShift: confirmation,
				...(outcome === "stale" ? { readStored: () => stored } : {}),
			});
			const { before, moved } = shiftTasks();
			if (outcome === "stale") {
				h.writer.replaceBaseline(before, {
					stored: new Map([
						["Tasks/A.md", { start: "2026-10-01", end: "2026-10-02", links: "" }],
						["Tasks/B.md", { start: "2026-10-03", end: "2026-10-04", links: "FS:Tasks/A.md" }],
					]),
				});
				stored.set("Tasks/A.md", { start: "2026-11-01", end: "2026-11-02", links: "" });
				stored.set("Tasks/B.md", {
					start: "2026-10-03",
					end: "2026-10-04",
					links: "FS:Tasks/A.md",
				});
			} else h.writer.replaceBaseline(before);
			if (outcome === "failure")
				h.date.updateRange.mockResolvedValue({ ok: false, reason: "error", message: "locked" });
			const job = h.writer.onTasksChange(moved);
			if (outcome === "dispose") {
				await vi.waitFor(() => expect(answer).toBeTypeOf("function"));
				h.writer.dispose();
				answer?.("all");
			} else if (outcome === "cancel") {
				await vi.waitFor(() => expect(answer).toBeTypeOf("function"));
				answer?.("cancel");
			} else if (outcome === "failure") {
				await vi.waitFor(() => expect(h.date.updateRange).toHaveBeenCalled());
			}
			await job;
			expect(h.gate.begin).toHaveBeenCalledOnce();
			expect(h.gate.end).toHaveBeenCalledOnce();
		},
	);
});

describe("Gantt schedule write-back (GBETA-011)", () => {
	it("adds the minimum overlap repair to the same write batch", async () => {
		const h = harness({ dependencyPolicy: "overlap" });
		const before = [
			task("Tasks/A.md", { startDate: "2026-10-01", endDate: "2026-10-03" }),
			task("Tasks/B.md", {
				startDate: "2026-10-04",
				endDate: "2026-10-06",
				sequence: "2",
				dependencies: [{ targetId: "Tasks/A.md", type: "FS" }],
			}),
		];
		h.writer.replaceBaseline(before);
		await h.writer.onTasksChange([
			{ ...before[0]!, startDate: "2026-10-04", endDate: "2026-10-06" },
			before[1]!,
		]);

		expect(h.date.updateRange).toHaveBeenCalledTimes(2);
		expect(h.date.updateRange).toHaveBeenCalledWith(
			"Tasks/B.md",
			"note.start",
			"2026-10-06",
			"note.end",
			"2026-10-07",
		);
	});

	it("does not write unchanged successors when automatic shifting is off", async () => {
		const h = harness({ dependencyPolicy: "none" });
		const before = [
			task("Tasks/A.md"),
			task("Tasks/B.md", { sequence: "2", dependencies: [{ targetId: "Tasks/A.md", type: "FS" }] }),
		];
		h.writer.replaceBaseline(before);
		await h.writer.onTasksChange([
			{ ...before[0]!, startDate: "2026-10-02", endDate: "2026-10-04" },
			before[1]!,
		]);

		expect(h.date.updateRange).toHaveBeenCalledOnce();
		expect(h.date.updateRange).not.toHaveBeenCalledWith(
			"Tasks/B.md",
			expect.anything(),
			expect.anything(),
			expect.anything(),
			expect.anything(),
		);
	});

	it("skips phase dates by default and writes them with the phase own date types when enabled", async () => {
		const before = [
			task("Phase.md", { startDate: "2026-10-01T09:00", endDate: "2026-10-02T09:00" }),
			task("Child.md", { parentId: "Phase.md", sequence: "1.1" }),
		];
		const after = [
			{ ...before[0]!, startDate: "2026-10-02T09:00", endDate: "2026-10-03T09:00" },
			{ ...before[1]!, startDate: "2026-10-02", endDate: "2026-10-04" },
		];
		const off = harness({ writePhaseDates: false });
		off.writer.replaceBaseline(before);
		await off.writer.onTasksChange(after);
		expect(off.date.updateRange).toHaveBeenCalledTimes(1);
		expect(off.date.updateRange).toHaveBeenCalledWith(
			"Child.md",
			"note.start",
			"2026-10-02",
			"note.end",
			"2026-10-03",
		);

		const on = harness({ writePhaseDates: true });
		on.writer.replaceProperties({
			start: { id: "note.start", type: "date" },
			end: { id: "note.end", type: "date" },
			dateTypes: new Map([
				["Phase.md", { start: "datetime" as const, end: "datetime" as const }],
				["Child.md", { start: "date" as const, end: "date" as const }],
			]),
		});
		on.writer.replaceBaseline(before);
		await on.writer.onTasksChange(after);
		expect(on.date.updateRange).toHaveBeenCalledWith(
			"Phase.md",
			"note.start",
			"2026-10-02T00:00",
			"note.end",
			"2026-10-04T00:00",
		);
	});
});

it("serializes actual ranges with plan edits and protects the plan and malformed dates", async () => {
	const h = harness();
	const save = (a: string, b: string, key = "note.actual_start") =>
		h.writer.onActualRange("Tasks/A.md", key, a, "note.actual_end", b);
	await Promise.all([save("2026-11-02", "2026-11-05"), save("2026-11-03", "2026-11-06")]);
	expect(h.date.updateRange).toHaveBeenLastCalledWith(
		"Tasks/A.md",
		"note.actual_start",
		"2026-11-03",
		"note.actual_end",
		"2026-11-06",
	);
	await save("2026-11-04", "2026-11-03");
	await save("2026-11-02", "2026-11-03", "note.start");
	await save("2026-11-02", "2026-11-03", "note.actual_end");
	await save("2026-02-30", "2026-03-04");
	expect(h.date.updateRange).toHaveBeenCalledTimes(2);
	expect(h.gate.begin).toHaveBeenCalledTimes(2);
	expect(h.gate.end).toHaveBeenCalledTimes(2);
	expect(h.property.setProperty).not.toHaveBeenCalled();
});

describe("Gantt guarded schedule writes (P1-T5)", () => {
	const shiftingPolicies = ["none", "overlap", "maintain-gap"] as const;

	it("writes one schedule property and clears it without touching the plan", async () => {
		const h = harness();
		h.writer.replaceScheduleGuards({
			writable: new Set(["note.actual_end"]),
			fixedStart: new Set(),
		});
		expect(await h.writer.writeScheduleDate("Tasks/A.md", "note.actual_end", "2026-10-02")).toEqual(
			{
				ok: true,
			},
		);
		expect(h.date.updateRange.mock.calls).toEqual([
			["Tasks/A.md", "note.actual_end", "2026-10-02"],
		]);
		await h.writer.writeScheduleDate("Tasks/A.md", "note.actual_end", null);
		expect(h.property.setProperty.mock.calls).toEqual([["Tasks/A.md", "note.actual_end", null]]);
		expect(h.gate.begin).toHaveBeenCalledTimes(2);
		expect(h.gate.end).toHaveBeenCalledTimes(2);
		expect(h.renderTasks).not.toHaveBeenCalled();
	});

	it.each([
		["Tasks/A.md", "note.end", "2026-10-02"],
		["Tasks/A.md", "note.baseline_end", "2026-10-02"],
		["Tasks/A.md", "formula.actual", "2026-10-02"],
		["Tasks/A.md", "file.mtime", "2026-10-02"],
		["Missing.md", "note.actual_end", "2026-10-02"],
		["Tasks/A.md", "note.actual_end", "2026-02-30"],
	])("refuses %s %s %s", async (path, property, value) => {
		const h = harness();
		h.writer.replaceScheduleGuards({
			writable: new Set(["note.actual_end", "formula.actual", "file.mtime"]),
			fixedStart: new Set(),
		});
		expect((await h.writer.writeScheduleDate(path, property, value)).ok).toBe(false);
		expect(h.date.updateRange).not.toHaveBeenCalled();
	});

	it("allows a plan finish only for a milestone without a start, and never clears it", async () => {
		const h = harness();
		h.writer.replaceScheduleGuards({ writable: new Set(), fixedStart: new Set(["Tasks/A.md"]) });
		expect((await h.writer.writeScheduleDate("Tasks/A.md", "note.end", "2026-10-09")).ok).toBe(
			true,
		);
		expect(h.date.updateRange.mock.calls).toEqual([["Tasks/A.md", "note.end", "2026-10-09"]]);
		expect((await h.writer.writeScheduleDate("Tasks/A.md", "note.end", null)).ok).toBe(false);
	});

	it("refuses a plan finish whose end property is not a note property", async () => {
		const h = harness();
		h.writer.replaceProperties({
			start: { id: "note.start", type: "date" },
			end: { id: "file.mtime", type: "date" },
		});
		h.writer.replaceScheduleGuards({ writable: new Set(), fixedStart: new Set(["Tasks/A.md"]) });
		expect((await h.writer.writeScheduleDate("Tasks/A.md", "file.mtime", "2026-10-09")).ok).toBe(
			false,
		);
		expect(h.date.updateRange).not.toHaveBeenCalled();
	});

	it("returns a failed result without a notice for rejected or thrown schedule writes and keeps the queue running", async () => {
		const h = harness();
		h.writer.replaceScheduleGuards({
			writable: new Set(["note.actual_end"]),
			fixedStart: new Set(),
		});
		h.date.updateRange.mockResolvedValueOnce({ ok: false, reason: "error", message: "disk full" });
		const rejected = await h.writer.writeScheduleDate(
			"Tasks/A.md",
			"note.actual_end",
			"2026-10-02",
		);
		expect(rejected).toEqual({ ok: false, reason: "error", message: "disk full" });
		expect(h.notice).not.toHaveBeenCalled();

		let reject!: (error: Error) => void;
		h.date.updateRange.mockImplementationOnce(
			() =>
				new Promise((_resolve, rejectPromise) => {
					reject = rejectPromise;
				}),
		);
		const thrown = h.writer.writeScheduleDate("Tasks/A.md", "note.actual_end", "2026-10-03");
		const later = h.writer.writeScheduleDate("Tasks/A.md", "note.actual_end", "2026-10-04");
		await Promise.resolve();
		reject(new Error("vault locked"));
		await expect(thrown).resolves.toEqual({
			ok: false,
			reason: "error",
			message: "vault locked",
		});
		await expect(later).resolves.toEqual({ ok: true });
		expect(h.notice).not.toHaveBeenCalled();
		expect(h.date.updateRange).toHaveBeenCalledTimes(3);
	});

	it.each(shiftingPolicies)(
		"never writes a planned date for a fixed-start successor under %s",
		async (policy) => {
			const h = harness({ dependencyPolicy: policy });
			const a = task("Tasks/A.md", {
				startDate: "2026-10-01",
				endDate: "2026-10-03",
				sequence: "1",
			});
			const b = task("Tasks/B.md", {
				startDate: "2026-10-04",
				endDate: "2026-10-05",
				sequence: "2",
				dependencies: [{ targetId: "Tasks/A.md", type: "FS" }],
			});
			h.writer.replaceBaseline([a, b]);
			h.writer.replaceScheduleGuards({ writable: new Set(), fixedStart: new Set([b.id]) });
			await h.writer.onTasksChange([{ ...a, startDate: "2026-10-04", endDate: "2026-10-06" }, b]);
			expect(h.date.updateRange.mock.calls.every(([path]) => path === "Tasks/A.md")).toBe(true);
			expect(h.date.updateRange).toHaveBeenCalled();
		},
	);

	it.each(shiftingPolicies)(
		"keeps a fixed-start child's dates during a phase drag under %s",
		async (policy) => {
			const h = harness({ dependencyPolicy: policy });
			const a = task("Tasks/A.md", {
				startDate: "2026-10-01",
				endDate: "2026-10-04",
				sequence: "1",
			});
			const b = task("Tasks/B.md", {
				parentId: "Tasks/A.md",
				startDate: "2026-10-01",
				endDate: "2026-10-03",
				sequence: "1.1",
			});
			h.writer.replaceBaseline([a, b]);
			h.writer.replaceScheduleGuards({ writable: new Set(), fixedStart: new Set([b.id]) });
			await h.writer.onTasksChange([
				a,
				{ ...b, startDate: "2026-10-05", endDate: "2026-10-07", progress: 40 },
			]);
			expect(h.date.updateRange).not.toHaveBeenCalledWith(
				"Tasks/B.md",
				expect.anything(),
				expect.anything(),
				expect.anything(),
				expect.anything(),
			);
			expect(h.property.setProperties).toHaveBeenCalledWith("Tasks/B.md", { "note.progress": 40 });
			expect(h.renderTasks.mock.lastCall?.[0][1]).toMatchObject({
				startDate: b.startDate,
				endDate: b.endDate,
				progress: 40,
			});
		},
	);

	it("reverts the chart when a gesture changes only a fixed-start task's dates", async () => {
		const h = harness({ dependencyPolicy: "overlap" });
		const a = task("Tasks/A.md", {
			startDate: "2026-10-01",
			endDate: "2026-10-03",
			sequence: "1",
		});
		const b = task("Tasks/B.md", {
			startDate: "2026-10-04",
			endDate: "2026-10-05",
			sequence: "2",
			dependencies: [{ targetId: "Tasks/A.md", type: "FS" }],
		});
		const baseline = [a, b];
		h.writer.replaceBaseline(baseline);
		h.writer.replaceScheduleGuards({ writable: new Set(), fixedStart: new Set([b.id]) });
		await h.writer.onTasksChange([a, { ...b, startDate: "2026-10-06", endDate: "2026-10-07" }]);
		expect(h.date.updateRange).not.toHaveBeenCalled();
		expect(h.revertTasks).toHaveBeenCalledWith(baseline);
	});

	it("writes no dates for a timed milestone without a start on an unrelated edit", async () => {
		const h = harness();
		const [a, b] = [
			h.before[0]!,
			{ ...h.before[1]!, startDate: "2026-10-02T09:00", endDate: "2026-10-02T09:00" },
		];
		h.writer.replaceBaseline([a, b]);
		h.writer.replaceProperties({
			start: { id: "note.start", type: "date" },
			end: { id: "note.end", type: "datetime" },
			progress: "note.progress",
			dateTypes: new Map([
				[a.id, { start: "date", end: "date" }],
				[b.id, { start: "date", end: "datetime" }],
			]),
		});
		h.writer.replaceScheduleGuards({ writable: new Set(), fixedStart: new Set([b.id]) });
		await h.writer.onTasksChange([{ ...a, progress: 40 }, b]);
		expect(h.date.updateRange).not.toHaveBeenCalled();
		expect(h.property.setProperties).toHaveBeenCalledExactlyOnceWith(a.id, { "note.progress": 40 });
	});

	it("writes only the child when a fixed milestone phase's child moves", async () => {
		const h = harness({ writePhaseDates: true });
		const b = task("Tasks/B.md", {
			startDate: "2026-10-01",
			endDate: "2026-10-03",
			sequence: "1",
		});
		const child = task("Tasks/Child.md", {
			parentId: "Tasks/B.md",
			startDate: "2026-10-01",
			endDate: "2026-10-02",
			sequence: "1.1",
		});
		h.writer.replaceBaseline([b, child]);
		h.writer.replaceScheduleGuards({ writable: new Set(), fixedStart: new Set([b.id]) });
		await h.writer.onTasksChange([b, { ...child, startDate: "2026-10-05", endDate: "2026-10-06" }]);
		expect(h.date.updateRange).toHaveBeenCalledOnce();
		expect(h.date.updateRange).toHaveBeenCalledWith(
			"Tasks/Child.md",
			"note.start",
			"2026-10-05",
			"note.end",
			"2026-10-05",
		);
		expect(h.writer.tasks.find((item) => item.id === b.id)).toMatchObject({
			startDate: "2026-10-01",
			endDate: "2026-10-03",
		});
	});

	it("includes a fixed milestone child's finish in its phase range", async () => {
		const h = harness({ writePhaseDates: true });
		const p = task("Phase/P.md", {
			startDate: "2026-10-01",
			endDate: "2026-10-04",
			sequence: "1",
		});
		const b = task("Tasks/B.md", {
			parentId: "Phase/P.md",
			startDate: "2026-10-08",
			endDate: "2026-10-10",
			sequence: "1.1",
		});
		const c = task("Tasks/C.md", {
			parentId: "Phase/P.md",
			startDate: "2026-10-01",
			endDate: "2026-10-02",
			sequence: "1.2",
		});
		h.writer.replaceBaseline([p, b, c]);
		h.writer.replaceScheduleGuards({ writable: new Set(), fixedStart: new Set([b.id]) });
		await h.writer.onTasksChange([p, b, { ...c, startDate: "2026-10-03", endDate: "2026-10-04" }]);
		expect(h.writer.tasks.find((item) => item.id === p.id)).toMatchObject({
			startDate: "2026-10-03",
			endDate: "2026-10-10",
		});
		expect(h.writer.tasks.find((item) => item.id === b.id)).toMatchObject({
			startDate: "2026-10-08",
			endDate: "2026-10-10",
		});
	});

	const phaseDrift = (dependencyPolicy: "none" | "overlap" | "maintain-gap") => {
		const h = harness({ dependencyPolicy, writePhaseDates: false });
		const p = task("Phase/P.md", {
			startDate: "2026-10-01",
			endDate: "2026-10-20",
			sequence: "1",
		});
		const c = task("Tasks/C.md", {
			parentId: "Phase/P.md",
			startDate: "2026-10-01",
			endDate: "2026-10-03",
			sequence: "1.1",
		});
		const s = task("Tasks/S.md", {
			startDate: "2026-10-21",
			endDate: "2026-10-22",
			sequence: "2",
			dependencies: [{ targetId: "Phase/P.md", type: "FS" }],
		});
		const r = task("Tasks/R.md", {
			startDate: "2026-10-01",
			endDate: "2026-10-03",
			sequence: "3",
		});
		h.writer.replaceBaseline([p, c, s, r]);
		return { h, p, c, s, r };
	};

	it.each(shiftingPolicies)(
		"writes no dates for a progress edit with a stale phase under %s",
		async (policy) => {
			const { h, p, c, s, r } = phaseDrift(policy);
			await h.writer.onTasksChange([p, c, s, { ...r, progress: 40 }]);
			expect(h.date.updateRange).not.toHaveBeenCalled();
		},
	);

	it.each(shiftingPolicies)(
		"writes no dates when two root tasks are reordered with a stale phase under %s",
		async (policy) => {
			const { h, p, c, s, r } = phaseDrift(policy);
			await h.writer.onTasksChange([p, c, { ...r, sequence: "2" }, { ...s, sequence: "3" }]);
			expect(h.date.updateRange).not.toHaveBeenCalled();
		},
	);

	it.each(shiftingPolicies)(
		"writes no dates when a child moves into another phase without changing dates under %s",
		async (policy) => {
			const { h, p, c, s, r } = phaseDrift(policy);
			await h.writer.onTasksChange([p, { ...c, parentId: r.id }, s, r]);
			expect(h.date.updateRange).not.toHaveBeenCalled();
		},
	);

	it.each(["overlap", "maintain-gap"] as const)(
		"shifts successors when a child move really changes the phase range under %s",
		async (policy) => {
			const { h, p, c, s, r } = phaseDrift(policy);
			await h.writer.onTasksChange([
				p,
				{ ...c, startDate: "2026-10-21", endDate: "2026-10-23" },
				s,
				r,
			]);
			expect(h.date.updateRange).toHaveBeenCalledWith(
				"Tasks/C.md",
				"note.start",
				"2026-10-21",
				"note.end",
				"2026-10-22",
			);
			expect(h.date.updateRange).toHaveBeenCalledWith(
				"Tasks/S.md",
				"note.start",
				policy === "overlap" ? "2026-10-23" : "2026-11-10",
				"note.end",
				policy === "overlap" ? "2026-10-23" : "2026-11-10",
			);
		},
	);
});
