// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Parkis Utama

import { describe, expect, it } from "vitest";
import type { EntrySnapshot } from "../src/core/entries/EntrySnapshot";
import type { NormalizedValue } from "../src/core/entries/NormalizedValue";
import {
	annotateDependencyStatus,
	computeDependencyStatus,
} from "../src/core/gantt/dependencyStatus";
import type { EntrySnapshotGroup } from "../src/platform/bases/entrySnapshotAdapter";
import {
	editableScheduleFields,
	getGanttViewOptions,
	readGanttOptions,
} from "../src/views/gantt/options";
import { MILESTONE_CLASS, mapSnapshotsToGanttTasks } from "../src/views/gantt/taskMapping";

const snapshot = (path: string, values: Record<string, NormalizedValue>): EntrySnapshot => ({
	path,
	basename: path.replace(/\.md$/, "").split("/").at(-1)!,
	extension: "md",
	folder: "",
	ctime: 1,
	mtime: 2,
	values: new Map(Object.entries(values)),
});
const date = (value: string, hasTime = false): NormalizedValue => ({
	kind: "date",
	value,
	hasTime,
});
const text = (value: string): NormalizedValue => ({ kind: "text", value });
const link = (target: string): NormalizedValue => ({
	kind: "link",
	target,
	display: null,
	external: false,
});
const number = (value: number): NormalizedValue => ({ kind: "number", value });
const group = (
	entries: EntrySnapshot[],
	key: NormalizedValue = { kind: "missing" },
): EntrySnapshotGroup => ({ entries, key });

function options(values: Record<string, unknown> = {}) {
	const config = {
		get: (key: string) => values[key],
		getAsPropertyId: (key: string) =>
			typeof values[key] === "string" && String(values[key]).includes(".") ? values[key] : null,
		getOrder: () => [],
		getDisplayName: (id: string) => id,
	};
	return readGanttOptions(config as never);
}
const services = {
	resolveLink: (target: string) => ({
		path: target.endsWith(".md") ? target : `${target}.md`,
		name: target.split("/").at(-1)!,
	}),
	resolveColor: (_entry: EntrySnapshot, category: string | null) =>
		category === "Urgent" ? "#ff0000" : null,
};

describe("Bases to Gantt task mapping (GBETA-008)", () => {
	it("defaults critical path display to off and exposes the layout option", () => {
		expect(options().criticalPath).toBe(false);
		expect(JSON.stringify(getGanttViewOptions({} as never))).toContain(
			'"key":"ganttCriticalPath","displayName":"Show critical path","default":false',
		);
	});

	it("defines every spec §3.6 option under Gantt-Beta-specific keys", () => {
		const serialized = JSON.stringify(getGanttViewOptions({} as never));
		for (const key of [
			"Start",
			"End",
			"Label",
			"Parent",
			"Order",
			"Progress",
			"ColorBy",
			"DependencyFS",
			"Scale",
			"ShowNonWorkingDays",
			"WorkingWeekdays",
			"Holidays",
			"SnapToWorkingDays",
			"FirstDayOfWeek",
			"ZoomOnWheel",
			"InfiniteScroll",
			"ScrollToToday",
			"Phases",
			"ShowTaskList",
			"ShowRowNumbers",
			"ShowDetail",
			"ShowProgress",
			"ShowTooltip",
			"RowHeight",
			"ReadOnly",
			"AllowMove",
			"AllowResize",
			"AllowProgress",
			"AllowLinkCreate",
			"AllowLinkDelete",
			"AllowReorder",
			"AllowTaskCreate",
			"DependencyShift",
			"WritePhaseDates",
			"TemplatePath",
			"TargetFolder",
			"TitleFormat",
		])
			expect(serialized).toContain(`gantt${key}`);
		expect(serialized).not.toMatch(/"key":"(?:type|name|filters|groupBy|order|summaries)"/);
	});
	it("maps every §3.2 task field and normalizes date/progress/dependencies", () => {
		const result = mapSnapshotsToGanttTasks(
			[
				group([
					snapshot("Tasks/A.md", {
						"note.start": date("2026-01-31"),
						"note.end": date("2026-02-02"),
						"note.label": text("Custom A"),
						"note.progress": text("125"),
						"note.color": text("Urgent"),
						"note.parent": link("Tasks/Parent"),
						"note.order": number(20),
						"note.depends": { kind: "list", items: [link("Tasks/B"), link("Tasks/C")] },
					}),
					snapshot("Tasks/Parent.md", { "note.start": date("2026-01-01") }),
				]),
			],
			options({
				ganttStart: "note.start",
				ganttEnd: "note.end",
				ganttLabel: "note.label",
				ganttProgress: "note.progress",
				ganttColorBy: "note.color",
				ganttParent: "note.parent",
				ganttOrder: "note.order",
				ganttDependencyFS: "note.depends",
				ganttReadOnly: false,
			}),
			services,
		);
		const task = result.tasks.find((item) => item.id === "Tasks/A.md")!;
		expect(task).toMatchObject({
			id: "Tasks/A.md",
			name: "Custom A",
			startDate: "2026-01-31",
			endDate: "2026-02-03",
			progress: 100,
			color: "#ff0000",
			parentId: "Tasks/Parent.md",
			sequence: "1.1",
		});
		expect(task.dependencies).toEqual([
			{ targetId: "Tasks/B.md", type: "FS" },
			{ targetId: "Tasks/C.md", type: "FS" },
		]);
	});

	// A text value stored in a List-type property comes back from Bases as one item holding every link.
	it("reads two dependencies out of a single list item", () => {
		const result = mapSnapshotsToGanttTasks(
			[
				group([
					snapshot("Tasks/A.md", { "note.start": date("2026-01-01") }),
					snapshot("Tasks/B.md", { "note.start": date("2026-01-02") }),
					snapshot("Tasks/C.md", {
						"note.start": date("2026-01-03"),
						"note.depends": { kind: "list", items: [text("[[Tasks/A]], [[Tasks/B]]")] },
					}),
				]),
			],
			options({ ganttStart: "note.start", ganttDependencyFS: "note.depends" }),
			services,
		);

		expect(result.tasks.find((item) => item.id === "Tasks/C.md")?.dependencies).toEqual([
			{ targetId: "Tasks/A.md", type: "FS" },
			{ targetId: "Tasks/B.md", type: "FS" },
		]);
	});

	it("lists dependency links that name no note so the view can say so", () => {
		const result = mapSnapshotsToGanttTasks(
			[
				group([
					snapshot("Tasks/A.md", { "note.start": date("2026-01-01") }),
					snapshot("Tasks/B.md", {
						"note.start": date("2026-01-02"),
						"note.depends": { kind: "list", items: [link("Tasks/A"), link("Deleted note")] },
					}),
				]),
			],
			options({ ganttStart: "note.start", ganttDependencyFS: "note.depends" }),
			{
				...services,
				resolveLink: (target: string) =>
					target === "Deleted note" ? null : services.resolveLink(target),
			},
		);

		expect(result.unresolved).toEqual([{ path: "Tasks/B.md", target: "Deleted note" }]);
		expect(result.tasks.find((item) => item.id === "Tasks/B.md")?.dependencies).toEqual([
			{ targetId: "Tasks/A.md", type: "FS" },
		]);
	});

	it("keeps the stable FS config key while presenting the relation as Depends on", () => {
		const value = options({ ganttDependencyFS: "note.fs" });
		expect(value.dependsOn).toBe("note.fs");
		expect(value.dependencyShift).toBe("none");
		const schema = JSON.stringify(getGanttViewOptions({} as never));
		expect(schema).toContain('"key":"ganttDependencyFS","displayName":"Depends on"');
	});

	it("honors the stored shift policy when multiple relation types are mapped", () => {
		const value = options({
			ganttDependencySS: "note.ss",
			ganttDependencyShift: "overlap",
		});
		expect(value.dependencyShift).toBe("overlap");
	});

	it("labels all mapped dependency types for relation editing", () => {
		const schema = JSON.stringify(getGanttViewOptions({} as never));
		expect(schema).toContain('"key":"ganttDependencySS","displayName":"Start to start"');
		expect(schema).toContain('"key":"ganttDependencyFF","displayName":"Finish to finish"');
		expect(schema).toContain('"key":"ganttDependencySF","displayName":"Start to finish"');
		expect(schema).not.toContain("display only");
	});

	it("lists mapped relation types in order and excludes formula or shared properties from editing", () => {
		expect(
			options({
				ganttDependencyFS: "note.fs",
				ganttDependencySS: "note.ss",
				ganttDependencyFF: "formula.ff",
				ganttDependencySF: "note.fs",
				ganttReadOnly: false,
			}),
		).toMatchObject({
			linkTypes: ["FS", "SS", "FF", "SF"],
			editableLinkTypes: ["SS"],
		});
	});

	it("respects create and delete link permissions separately", () => {
		expect(
			options({
				ganttDependencyFS: "note.fs",
				ganttDependencySS: "note.ss",
				ganttReadOnly: false,
				ganttAllowLinkCreate: false,
				ganttAllowLinkDelete: true,
			}),
		).toMatchObject({ allowLinkCreate: false, allowLinkDelete: true });
		expect(
			options({
				ganttDependencySS: "note.ss",
				ganttReadOnly: true,
				ganttAllowLinkCreate: true,
				ganttAllowLinkDelete: true,
			}),
		).toMatchObject({ allowLinkCreate: false, allowLinkDelete: false });
	});

	it("flags SS, FF, and SF tracking-property collisions", () => {
		for (const key of ["ganttDependencySS", "ganttDependencyFF", "ganttDependencySF"])
			expect(
				options({
					ganttTracking: true,
					ganttBaselineStart: "note.shared",
					[key]: "note.shared",
				}).tracking.conflict,
			).toBe(true);
	});

	it("uses basename, supplies one scale step for missing end, and lists missing-start entries", () => {
		const result = mapSnapshotsToGanttTasks(
			[
				group([
					snapshot("Alpha.md", { "note.start": date("2026-03-08T01:30", true) }),
					snapshot("Unscheduled.md", { "note.label": text("Waiting") }),
				]),
			],
			options({ ganttStart: "note.start", ganttScale: "day" }),
			services,
		);
		expect(result.tasks[0]).toMatchObject({
			name: "Alpha",
			startDate: "2026-03-08T01:30",
			endDate: "2026-03-09T01:30",
		});
		expect(result.unscheduled.map((entry) => entry.path)).toEqual(["Unscheduled.md"]);
	});

	it("renders grouped and external parents as read-only synthetic phases", () => {
		const result = mapSnapshotsToGanttTasks(
			[
				group(
					[
						snapshot("Child.md", {
							"note.start": date("2026-01-01"),
							"note.parent": link("Outside"),
						}),
					],
					text("Group A"),
				),
			],
			options({ ganttStart: "note.start", ganttParent: "note.parent" }),
			services,
			true,
		);
		expect(result.tasks.map((task) => task.name)).toEqual(["Group A", "Outside", "Child"]);
		expect(result.tasks.slice(0, 2).every((task) => task.readOnly)).toBe(true);
		expect(result.tasks[2]?.parentId).toBe(result.tasks[1]?.id);
	});

	it("disables date interactions for formula-backed properties and omits hidden progress", () => {
		const result = mapSnapshotsToGanttTasks(
			[
				group([
					snapshot("A.md", {
						"formula.start": date("2026-01-01"),
						"note.progress": number(50),
					}),
				]),
			],
			options({
				ganttStart: "formula.start",
				ganttProgress: "note.progress",
				ganttShowProgress: false,
			}),
			services,
		);
		expect(result.tasks[0]).toMatchObject({ allowMove: false, allowResize: false });
		expect(result.tasks[0]).not.toHaveProperty("progress");
	});
});

describe("Schedule tracking options", () => {
	it("limits actual and forecast editing to independently writable, unambiguous fields", () => {
		const base = options({
			ganttTracking: true,
			ganttReadOnly: false,
			ganttEditActual: true,
			ganttActualStart: "note.actual_start",
			ganttActualEnd: "note.actual_end",
			ganttForecastEnd: "note.forecast_end",
		});
		expect([...editableScheduleFields(base)]).toEqual([
			["actualStart", "note.actual_start"],
			["actualEnd", "note.actual_end"],
			["forecastEnd", "note.forecast_end"],
		]);
		expect(
			editableScheduleFields(
				options({
					ganttTracking: true,
					ganttReadOnly: true,
					ganttEditActual: true,
					ganttActualStart: "note.actual_start",
					ganttActualEnd: "note.actual_end",
					ganttForecastEnd: "note.forecast_end",
				}),
			).size,
		).toBe(0);
		for (const overrides of [
			{ ganttEditActual: false },
			{ ganttCutoff: "2026-03-06" },
			{ ganttTracking: false },
			{ ganttActualStart: "note.start" },
		]) {
			expect(
				editableScheduleFields(
					options({
						ganttTracking: true,
						ganttReadOnly: false,
						ganttEditActual: true,
						ganttStart: "note.start",
						ganttActualStart: "note.actual_start",
						ganttActualEnd: "note.actual_end",
						ganttForecastEnd: "note.forecast_end",
						...overrides,
					}),
				).size,
			).toBe(0);
		}
		for (const [field, property] of [
			["actualStart", "formula.actual_start"],
			["actualEnd", "file.mtime"],
		] as const) {
			const fields = editableScheduleFields(
				options({
					ganttTracking: true,
					ganttReadOnly: false,
					ganttEditActual: true,
					[field === "actualStart" ? "ganttActualStart" : "ganttActualEnd"]: property,
					ganttForecastEnd: "note.forecast_end",
				}),
			);
			expect(fields.has(field)).toBe(false);
			expect(fields.get("forecastEnd")).toBe("note.forecast_end");
		}
		for (const collision of [
			"ganttBaselineStart",
			"ganttBaselineEnd",
			"ganttActualEnd",
			"ganttForecastEnd",
			"ganttMilestoneProperty",
			"ganttLabel",
			"ganttColorBy",
			"ganttDependencySS",
			"ganttDependencyFF",
			"ganttDependencySF",
		]) {
			const fields = editableScheduleFields(
				options({
					ganttTracking: true,
					ganttReadOnly: false,
					ganttEditActual: true,
					ganttActualStart: "note.actual_start",
					ganttActualEnd: "note.actual_end",
					ganttForecastEnd: "note.forecast_end",
					[collision]: "note.actual_start",
				}),
			);
			expect(fields.has("actualStart")).toBe(false);
			expect(fields.has("actualEnd")).toBe(
				!["ganttActualEnd", "ganttDependencySS", "ganttDependencyFF", "ganttDependencySF"].includes(
					collision,
				),
			);
			expect(fields.has("forecastEnd")).toBe(
				![
					"ganttForecastEnd",
					"ganttDependencySS",
					"ganttDependencyFF",
					"ganttDependencySF",
				].includes(collision),
			);
		}
		expect(JSON.stringify(getGanttViewOptions({} as never))).toContain(
			'"key":"ganttEditActual","displayName":"Edit actual and forecast dates"',
		);
	});

	it("requires explicit progress editing and keeps the chart's native progress", () => {
		const settings = {
			ganttTracking: true,
			ganttReadOnly: false,
			ganttProgress: "note.progress",
			ganttStart: "note.start",
		};
		const defaults = options(settings);
		expect(defaults.tracking).toMatchObject({
			editActual: false,
			showLegend: false,
			showPerformance: true,
		});
		expect(defaults.allowProgress).toBe(false);
		const config = options({
			...settings,
			ganttAllowProgress: true,
			ganttEditActual: true,
			ganttShowLegend: true,
			ganttShowPerformance: false,
		});
		expect(config.allowProgress).toBe(true);
		expect(config.tracking).toMatchObject({
			editActual: true,
			showLegend: true,
			showPerformance: false,
		});
		const result = mapSnapshotsToGanttTasks(
			[
				group([
					snapshot("A.md", { "note.start": date("2026-01-07"), "note.progress": number(45) }),
				]),
			],
			config,
			services,
		);
		expect(result.tasks[0]?.progress).toBe(45);
	});

	it("honors the stored shift policy in mixed views", () => {
		const config = options({
			ganttStart: "note.start",
			ganttDependencyFS: "note.fs",
			ganttDependencySS: "note.ss",
			ganttDependencyFF: "note.ff",
			ganttDependencySF: "note.sf",
			ganttReadOnly: false,
			ganttDependencyShift: "overlap",
		});
		expect(config).toMatchObject({
			linkTypes: ["FS", "SS", "FF", "SF"],
			editableLinkTypes: ["FS", "SS", "FF", "SF"],
			dependencyShift: "overlap",
		});
		const result = mapSnapshotsToGanttTasks(
			[
				group([
					snapshot("A.md", {
						"note.start": date("2026-01-07"),
						"note.fs": link("B"),
						"note.ss": link("C"),
						"note.ff": link("D"),
						"note.sf": link("E"),
					}),
				]),
			],
			config,
			services,
		);
		expect(result.tasks[0]?.dependencies).toEqual([
			{ targetId: "B.md", type: "FS" },
			{ targetId: "C.md", type: "SS" },
			{ targetId: "D.md", type: "FF" },
			{ targetId: "E.md", type: "SF" },
		]);
	});

	it("matches the configured milestone value and selects the reporting language", () => {
		const config = options({
			ganttTracking: true,
			ganttMilestoneProperty: "note.jenis",
			ganttMilestoneValue: "Kontrak",
			ganttTrackingLanguage: "id",
		});
		const result = mapSnapshotsToGanttTasks(
			[
				group([
					snapshot("A.md", { "note.jenis": text("Kontrak") }),
					snapshot("B.md", { "note.jenis": text("Kontrak tambahan") }),
				]),
			],
			config,
			services,
		);
		expect(result.schedules.get("A.md")).toMatchObject({ milestone: "deadline", indonesian: true });
		expect(result.schedules.get("B.md")?.milestone).toBeFalsy();
		expect(options({ ganttTrackingLanguage: "en" }).tracking.indonesian).toBe(false);
	});

	it("separates deadlines from events and lets the deadline win a tie", () => {
		const kinds = (values: Record<string, unknown>) => {
			const result = mapSnapshotsToGanttTasks(
				[
					group(
						["Kontrak", "Persetujuan", "Lain"].map((kind) =>
							snapshot(`${kind}.md`, { "note.jenis": text(kind) }),
						),
					),
				],
				options({ ganttTracking: true, ganttMilestoneProperty: "note.jenis", ...values }),
				services,
			);
			return ["Kontrak", "Persetujuan", "Lain"].map(
				(kind) => result.schedules.get(`${kind}.md`)?.milestone,
			);
		};
		expect(
			kinds({ ganttMilestoneValue: "Kontrak", ganttMilestoneEventValue: "Persetujuan" }),
		).toEqual(["deadline", "event", undefined]);
		expect(kinds({ ganttMilestoneValue: "Kontrak", ganttMilestoneEventValue: "Kontrak" })).toEqual([
			"deadline",
			undefined,
			undefined,
		]);
		expect(kinds({ ganttMilestoneValue: "Kontrak" })).toEqual(["deadline", undefined, undefined]);
		expect(kinds({})).toEqual([undefined, undefined, undefined]);
	});

	it("maps finish-only milestone starts temporarily and marks scheduled milestones", () => {
		const result = mapSnapshotsToGanttTasks(
			[
				group([
					snapshot("Date.md", {
						"note.kind": text("Event"),
						"note.end": date("2026-03-12"),
					}),
					snapshot("Minute.md", {
						"note.kind": text("Event"),
						"note.end": date("2026-03-12T09:00", true),
					}),
					snapshot("Both.md", {
						"note.kind": text("Event"),
						"note.start": date("2026-03-10"),
						"note.end": date("2026-03-12"),
					}),
					snapshot("Start.md", {
						"note.kind": text("Event"),
						"note.start": date("2026-03-10"),
					}),
					snapshot("Broken.md", {
						"note.kind": text("Event"),
						"note.start": date("broken"),
						"note.end": date("2026-03-12"),
					}),
					snapshot("Ordinary.md", { "note.end": date("2026-03-12") }),
				]),
			],
			options({
				ganttTracking: true,
				ganttMilestoneProperty: "note.kind",
				ganttMilestoneEventValue: "Event",
				ganttStart: "note.start",
				ganttEnd: "note.end",
				ganttReadOnly: false,
			}),
			services,
		);
		const task = (id: string) => result.tasks.find((item) => item.id === id)!;
		expect(task("Date.md")).toMatchObject({
			startDate: "2026-03-12",
			endDate: "2026-03-13",
			allowMove: false,
			allowResize: false,
			className: MILESTONE_CLASS,
		});
		expect(result.fixedStart).toEqual(new Set(["Date.md", "Minute.md"]));
		expect(task("Minute.md")).toMatchObject({
			startDate: "2026-03-12T09:00",
			endDate: "2026-03-12T09:00",
			className: MILESTONE_CLASS,
		});
		expect(task("Both.md")).toMatchObject({
			startDate: "2026-03-10",
			endDate: "2026-03-13",
			className: MILESTONE_CLASS,
		});
		expect(result.fixedStart.has("Both.md")).toBe(false);
		expect(task("Start.md").className).toBe(MILESTONE_CLASS);
		expect(result.unscheduled.map((entry) => entry.path)).toEqual(["Broken.md", "Ordinary.md"]);
		expect(
			annotateDependencyStatus(
				result.tasks,
				computeDependencyStatus(result.tasks, { trackCompletion: false }),
			).find((item) => item.id === "Date.md")?.className,
		).toContain(MILESTONE_CLASS);
	});

	it("does not classify finish-only notes when tracking is off or draw milestone phases", () => {
		const untracked = mapSnapshotsToGanttTasks(
			[group([snapshot("Off.md", { "note.end": date("2026-03-12") })])],
			options({ ganttEnd: "note.end", ganttMilestoneProperty: "note.kind" }),
			services,
		);
		expect(untracked.unscheduled.map((entry) => entry.path)).toEqual(["Off.md"]);

		const phase = mapSnapshotsToGanttTasks(
			[
				group([
					snapshot("Phase.md", {
						"note.kind": text("Event"),
						"note.start": date("2026-03-10"),
						"note.end": date("2026-03-10"),
					}),
					snapshot("Child.md", {
						"note.parent": link("Phase"),
						"note.start": date("2026-03-11"),
					}),
				]),
			],
			options({
				ganttTracking: true,
				ganttMilestoneProperty: "note.kind",
				ganttMilestoneEventValue: "Event",
				ganttPhases: true,
				ganttParent: "note.parent",
				ganttStart: "note.start",
				ganttEnd: "note.end",
			}),
			services,
		);
		expect(phase.schedules.get("Phase.md")?.milestone).toBe("event");
		expect(phase.tasks.find((item) => item.id === "Phase.md")?.className).toBeUndefined();
	});

	it("never treats a finish-only milestone with child tasks as a fixed milestone", () => {
		const result = mapSnapshotsToGanttTasks(
			[
				group([
					snapshot("Phase.md", { "note.kind": text("Event"), "note.end": date("2026-03-20") }),
					snapshot("Child.md", {
						"note.parent": link("Phase"),
						"note.start": date("2026-03-11"),
						"note.end": date("2026-03-12"),
					}),
				]),
			],
			options({
				ganttTracking: true,
				ganttMilestoneProperty: "note.kind",
				ganttMilestoneEventValue: "Event",
				ganttPhases: true,
				ganttParent: "note.parent",
				ganttStart: "note.start",
				ganttEnd: "note.end",
			}),
			services,
		);
		expect(result.fixedStart.size).toBe(0);
		const phase = result.tasks.find((item) => item.id === "Phase.md");
		expect(phase?.className).toBeUndefined();
		if (phase) expect(phase).toMatchObject({ startDate: "2026-03-11", endDate: "2026-03-13" });
	});

	it("keeps links on undated phases for checks and records undated leaf links", () => {
		const result = mapSnapshotsToGanttTasks(
			[
				group([
					snapshot("Phase.md", { "note.depends": link("A") }),
					snapshot("Child.md", {
						"note.parent": link("Phase"),
						"note.start": date("2026-03-02"),
					}),
					snapshot("A.md", { "note.start": date("2026-03-01") }),
					snapshot("Undated.md", {
						"note.parent": link("Phase"),
						"note.depends": link("A"),
					}),
				]),
			],
			options({
				ganttStart: "note.start",
				ganttParent: "note.parent",
				ganttDependencyFS: "note.depends",
			}),
			{
				...services,
				resolveLink: (target: string) =>
					target === "Missing" ? null : services.resolveLink(target),
			},
		);
		expect(result.phaseDependencies.get("Phase.md")).toEqual([{ targetId: "A.md", type: "FS" }]);
		expect(result.undated.get("Undated.md")).toEqual({
			dependencies: [{ targetId: "A.md", type: "FS" }],
			parentId: "Phase.md",
		});
		expect(result.tasks.find((item) => item.id === "Phase.md")?.dependencies).toBeUndefined();
		expect(result.unresolved).toEqual([]);
	});

	it("keeps links of a dated phase on its chart task and treats a phase without a row as undated", () => {
		const result = mapSnapshotsToGanttTasks(
			[
				group([
					snapshot("Dated.md", {
						"note.start": date("2026-03-01"),
						"note.depends": link("A"),
					}),
					snapshot("Child.md", {
						"note.parent": link("Dated"),
						"note.start": date("2026-03-02"),
					}),
					snapshot("Empty.md", { "note.parent": link("Dated"), "note.depends": link("A") }),
					snapshot("Waiting.md", { "note.parent": link("Empty") }),
					snapshot("A.md", { "note.start": date("2026-03-01") }),
				]),
			],
			options({
				ganttStart: "note.start",
				ganttParent: "note.parent",
				ganttDependencyFS: "note.depends",
			}),
			services,
		);
		const toA = [{ targetId: "A.md", type: "FS" }];
		expect(result.tasks.find((item) => item.id === "Dated.md")?.dependencies).toEqual(toA);
		expect(result.phaseDependencies.size).toBe(0);
		expect(result.undated.get("Empty.md")).toEqual({ dependencies: toA, parentId: "Dated.md" });
		expect(result.undated.get("Waiting.md")?.parentId).toBe("Dated.md");
	});

	it("reports unresolved links on undated phase notes but not childless undated notes", () => {
		const result = mapSnapshotsToGanttTasks(
			[
				group([
					snapshot("Phase.md", { "note.depends": link("Missing") }),
					snapshot("Child.md", {
						"note.parent": link("Phase"),
						"note.start": date("2026-03-02"),
					}),
					snapshot("Orphan.md", { "note.depends": link("Missing") }),
				]),
			],
			options({
				ganttStart: "note.start",
				ganttParent: "note.parent",
				ganttDependencyFS: "note.depends",
			}),
			{
				...services,
				resolveLink: (target: string) =>
					target === "Missing" ? null : services.resolveLink(target),
			},
		);
		expect(result.unresolved).toEqual([{ path: "Phase.md", target: "Missing" }]);
		expect(result.phaseDependencies.size).toBe(0);
		expect(result.undated.get("Orphan.md")?.dependencies).toEqual([]);
	});

	it("preserves missing commitments and unscheduled evidence", () => {
		const config = options({
			ganttTracking: true,
			ganttStart: "note.start",
			ganttEnd: "note.end",
			ganttBaselineStart: "note.approved",
			ganttBaselineEnd: "note.due",
			ganttActualEnd: "note.finished",
			ganttProgress: "note.progress",
			ganttShowProgress: false,
		});
		expect(config.tracking.comparison).toBe("both");
		const result = mapSnapshotsToGanttTasks(
			[
				group([
					snapshot("A.md", { "note.start": date("2026-01-07"), "note.progress": number(100) }),
					snapshot("B.md", { "note.finished": text("malformed") }),
				]),
			],
			config,
			services,
		);
		expect(result.schedules.get("A.md")).toEqual({ plannedStart: "2026-01-07", progress: 100 });
		expect(result.schedules.get("B.md")).toEqual({ actualEnd: "malformed" });
	});

	it("blocks edits when tracking aliases a writable property", () => {
		for (const key of [
			"ganttStart",
			"ganttEnd",
			"ganttProgress",
			"ganttDependencyFS",
			"ganttOrder",
			"ganttParent",
		]) {
			const settings = {
				ganttReadOnly: false,
				[key]: "note.shared",
				ganttActualStart: "note.shared",
			};
			expect(options(settings).readOnly).toBe(false);
			expect(options({ ...settings, ganttTracking: true }).readOnly).toBe(true);
		}
	});
});
