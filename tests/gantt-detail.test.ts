// @vitest-environment happy-dom
// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Parkis Utama

import type { GanttDetailRenderProps, Task } from "@jaeungkim/gantt-chart";
import { render } from "preact";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CriticalNetwork } from "../src/core/gantt/criticalPath";
import { type GanttDetailPanelOptions, renderGanttDetail } from "../src/views/gantt/detailPanel";
import { formatShift, scheduleText } from "../src/views/gantt/scheduleText";

type DependencyInfo = ReturnType<NonNullable<GanttDetailPanelOptions["dependencyInfo"]>>;

const info = (overrides: Partial<DependencyInfo> = {}): DependencyInfo => ({
	blocks: [],
	incomplete: 0,
	conflicts: 0,
	dependencies: [],
	violations: [],
	missing: [],
	...overrides,
});

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

const task = (overrides: Partial<Task> = {}): Task => ({
	id: "Task.md",
	name: "Task",
	startDate: "2026-09-20",
	endDate: "2026-09-22",
	parentId: null,
	sequence: "1",
	dependencies: [{ targetId: "Before.md", type: "FS" }],
	progress: 25,
	...overrides,
});

function mount(taskValue: Task, overrides: Partial<GanttDetailPanelOptions> = {}) {
	const host = document.createElement("div");
	const update = vi.fn();
	const close = vi.fn();
	const open = vi.fn();
	const remove = vi.fn();
	const exactDate = vi.fn();
	const options: GanttDetailPanelOptions = {
		canEditStart: true,
		canEditEnd: true,
		removableLinkTypes: ["FS", "SS", "FF", "SF"],
		canEditProgress: true,
		openSections: new Set(),
		dependsOnProperty: "note.depends_on",
		progressProperty: "note.progress",
		localTimeZone: "Asia/Jakarta",
		entry: {
			dateProperties: { start: "note.start", end: "note.end" },
			dateTypes: { start: "date", end: "date" },
			propertyNames: new Map([
				["note.status", "Status"],
				["note.owner", "Owner"],
			]),
			values: new Map([
				["note.status", { kind: "text", value: "Doing" }],
				["note.owner", { kind: "text", value: "Parkis" }],
			]),
			visibleProperties: ["note.owner", "note.status"],
		},
		onOpenNote: open,
		onExactDateUpdate: exactDate,
		onRemoveDependency: remove,
		...overrides,
	};
	const detailProps = {
		task: taskValue as never,
		scale: "week",
		update,
		close,
	} as GanttDetailRenderProps;
	const rerender = () => render(renderGanttDetail(detailProps, options), host);
	rerender();
	return { host, update, close, open, remove, exactDate, options, rerender };
}

afterEach(() => document.body.replaceChildren());

describe("Gantt dependency text", () => {
	it("localizes critical path labels without pluralizing Indonesian counts", () => {
		expect(scheduleText(false).labels.criticalHeading).toBe("Critical");
		expect(scheduleText(true).labels.criticalHeading).toBe("Kritis");
		expect(scheduleText(false).criticalFloat("22 Mar")).toBe("Float to 22 Mar");
		expect(scheduleText(true).criticalFloat("22 Mar")).toBe("Kelonggaran ke 22 Mar");
		expect(scheduleText(false).criticalPushed(5 * 86_400_000)).toBe(
			"Pushed 5 days by earlier work",
		);
		expect(scheduleText(true).criticalPushed(5 * 86_400_000)).toBe(
			"Didorong 5 hari oleh pekerjaan sebelumnya",
		);
	});

	it.each([
		[86_400_000, false, "1 day"],
		[172_800_000, false, "2 days"],
		[61_200_000, false, "17 h"],
		[5_400_000, false, "1 h 30 min"],
		[-5_400_000, false, "−1 h 30 min"],
		[-86_400_000, true, "−1 hari"],
		[172_800_000, true, "2 hari"],
		[61_200_000, true, "17 jam"],
		[5_400_000, true, "1 jam 30 mnt"],
	])("formats shift %s in Indonesian=%s", (milliseconds, indonesian, expected) => {
		expect(formatShift(milliseconds, indonesian)).toBe(expected);
	});

	it.each([
		[false, "Starts 2 days too early", "Finishes 1 h 30 min too early", "Satisfied"],
		[true, "Mulai 2 hari terlalu awal", "Selesai 1 jam 30 mnt terlalu awal", "Terpenuhi"],
	])("renders dependency results in Indonesian=%s", (indonesian, start, finish, satisfied) => {
		const text = scheduleText(indonesian);
		expect(text.dependencyViolation("SS", 2 * 86_400_000)).toBe(start);
		expect(text.dependencyViolation("FF", 5_400_000)).toBe(finish);
		expect(text.dependencySatisfied).toBe(satisfied);
		expect(text.dependencyMissing("hidden")).toBe(
			indonesian ? "Tidak diperiksa · di luar tampilan ini" : "Not checked · outside this view",
		);
		expect(text.dependencyMissing("unscheduled")).not.toBe(text.dependencySatisfied);
	});

	it("explains relation types and refusals in both languages", () => {
		expect(scheduleText(false).linkMeaning("SS")).toBe("starts after the predecessor starts");
		expect(scheduleText(true).linkMeaning("SF")).toBe("selesai setelah pendahulu mulai");
		expect(scheduleText(true).linkDisabledReason("shared")).toContain("properti yang sama");
		expect(scheduleText(true).linkError("delete-disabled")).toContain("penghapusan hubungan");
	});
});

describe("Gantt detail panel (GBETA-014)", () => {
	// Straight after an edit the chart's store holds the ISO strings the library emits.
	it("shows and edits Duration on the ISO strings the library emits right after an edit", () => {
		const h = mount(
			task({ startDate: "2026-09-20T00:00:00.000Z", endDate: "2026-09-23T00:00:00.000Z" }),
		);
		const duration = h.host.querySelector<HTMLInputElement>('input[aria-label="Duration"]')!;
		expect(duration.value).toBe("3d");

		duration.value = "5d";
		duration.dispatchEvent(new Event("change"));
		expect(h.update).toHaveBeenCalledWith({ endDate: "2026-09-25T00:00:00.000Z" });
	});

	it("uses day precision, edits duration through the chart update path, and preserves property order", () => {
		const h = mount(task());
		const dateInputs = h.host.querySelectorAll<HTMLInputElement>('input[type="date"]');
		expect([...dateInputs].map((input) => input.value)).toEqual(["2026-09-20", "2026-09-21"]);
		const duration = h.host.querySelector<HTMLInputElement>('[aria-label="Duration"]')!;
		expect(duration.value).toBe("2d");
		duration.value = "3d";
		duration.dispatchEvent(new Event("change", { bubbles: true }));
		expect(h.update).toHaveBeenCalledWith({ endDate: "2026-09-23T00:00:00.000Z" });
		expect(h.exactDate).toHaveBeenCalledWith("Task.md", "end", "date");
		expect(
			[...h.host.querySelectorAll(".unimian-gantt-detail__property-name")].map(
				(node) => node.textContent,
			),
		).toEqual(["Owner", "Status"]);
	});

	it("promotes End and Duration to minute precision when Start already has time", () => {
		const h = mount(task({ startDate: "2026-09-21T23:00", endDate: "2026-09-22T00:00" }), {
			entry: {
				dateProperties: { start: "note.start", end: "note.end" },
				dateTypes: { start: "datetime", end: "date" },
				propertyNames: new Map(),
				visibleProperties: [],
				values: new Map(),
			},
		});
		const end = h.host.querySelectorAll<HTMLInputElement>('input[type="datetime-local"]')[1]!;
		expect(end.value).toBe("2026-09-22T00:00");
		const duration = h.host.querySelector<HTMLInputElement>('[aria-label="Duration"]')!;
		duration.value = "2h";
		duration.dispatchEvent(new Event("change", { bubbles: true }));
		expect(h.exactDate).toHaveBeenCalledWith("Task.md", "end", "datetime");
		expect(h.update).toHaveBeenCalledWith({ endDate: "2026-09-22T01:00:00.000Z" });
	});

	it("keeps minute precision and discloses local time only for zoned input", () => {
		const zoned = mount(task({ startDate: "2026-09-20T09:15", endDate: "2026-09-20T10:45" }), {
			entry: {
				dateProperties: { start: "note.start", end: "note.end" },
				dateTypes: { start: "datetime", end: "datetime" },
				propertyNames: new Map(),
				visibleProperties: [],
				values: new Map([
					["note.start", { kind: "date", value: "2026-09-20T02:15:00Z", hasTime: true }],
				]),
			},
		});
		expect(
			[...zoned.host.querySelectorAll<HTMLInputElement>('input[type="datetime-local"]')].map(
				(input) => input.value,
			),
		).toEqual(["2026-09-20T09:15", "2026-09-20T10:45"]);
		expect(zoned.host.querySelector(".unimian-gantt-detail__timezone")?.textContent).toBe(
			"Local time · Asia/Jakarta",
		);

		const floating = mount(task({ startDate: "2026-09-20T09:15", endDate: "2026-09-20T10:45" }), {
			entry: {
				dateProperties: { start: "note.start", end: "note.end" },
				dateTypes: { start: "datetime", end: "datetime" },
				propertyNames: new Map(),
				visibleProperties: [],
				values: new Map([
					["note.start", { kind: "date", value: "2026-09-20T09:15", hasTime: true }],
				]),
			},
		});
		expect(floating.host.querySelector(".unimian-gantt-detail__timezone")).toBeNull();
	});

	it("routes progress through task updates, relation removal through its writer, and opens the note title", () => {
		const h = mount(task());
		(h.host.querySelector(".unimian-gantt-detail__title") as HTMLButtonElement).click();
		expect(h.open).toHaveBeenCalledWith("Task.md", expect.any(MouseEvent));
		const progress = h.host.querySelector<HTMLInputElement>('input[type="number"]')!;
		progress.value = "61";
		progress.dispatchEvent(new Event("change", { bubbles: true }));
		expect(h.update).toHaveBeenCalledWith({ progress: 61 });
		(
			h.host.querySelector('[aria-label="Remove dependency Before.md"]') as HTMLButtonElement
		).click();
		expect(h.remove).toHaveBeenCalledWith("Task.md", { targetId: "Before.md", type: "FS" });
		expect(h.update).toHaveBeenCalledTimes(1);
	});

	it("removes exactly the listed dependency without calling the chart update path", () => {
		const dependency = { targetId: "Hidden/Before.md", type: "SS" as const };
		const h = mount(task({ dependencies: [dependency] }), {
			dependencyInfo: () => info({ dependencies: [dependency] }),
		});
		(
			h.host.querySelector('[aria-label="Remove dependency Hidden/Before.md"]') as HTMLButtonElement
		).click();
		expect(h.remove).toHaveBeenCalledWith("Task.md", dependency);
		expect(h.update).not.toHaveBeenCalled();
	});

	it("offers no remove action for an unresolved link without a note path", () => {
		const h = mount(task({ dependencies: [] }), {
			dependencyInfo: () => info({ missing: [{ target: "Gone", reason: "unresolved" }] }),
		});
		expect(h.host.querySelector('[aria-label^="Remove dependency"]')).toBeNull();
	});

	it("offers removal only for relation types that can be written", () => {
		const h = mount(task(), { removableLinkTypes: ["SS"] });
		expect(
			(h.host.querySelector('[aria-label="Remove dependency Before.md"]') as HTMLButtonElement)
				.disabled,
		).toBe(true);
	});
});

describe("Gantt detail panel: minimal layout", () => {
	it("keeps the title and close action together in the header", () => {
		const h = mount(task());
		const panel = h.host.querySelector(".unimian-gantt-detail")!;
		const children = Array.from(panel.children);
		expect(children[0]?.className).toBe("unimian-gantt-detail__header");
		expect(children[0]?.querySelector(".unimian-gantt-detail__close")).not.toBeNull();
		expect(children[0]?.querySelector(".unimian-gantt-detail__title")).not.toBeNull();
	});

	it("places Start and Finish in the schedule grid beside the Duration row", () => {
		const h = mount(task());
		const rows = Array.from(
			h.host.querySelectorAll(
				".unimian-gantt-detail__schedule-row:not(.unimian-gantt-detail__schedule-heading)",
			),
		);
		expect(
			rows.map((row) => row.querySelector(".unimian-gantt-detail__schedule-name")?.textContent),
		).toEqual(["Plan", "Duration"]);
		expect(h.host.querySelector('[aria-label="Start"]')).not.toBeNull();
		expect(h.host.querySelector('[aria-label="Finish"]')).not.toBeNull();
		expect(h.host.querySelector('[aria-label="Duration"]')).not.toBeNull();
	});

	it("marks the title and every note link so hover preview and the open menu can find them", () => {
		const h = mount(task(), {
			dependencyInfo: () =>
				info({
					dependencies: [{ targetId: "Before.md", type: "FS" }],
					blocks: [{ id: "After.md", name: "Launch" }],
					incomplete: 0,
					conflicts: 0,
				}),
		});
		const paths = Array.from(
			h.host.querySelectorAll<HTMLElement>("[data-note-path]:not(.unimian-gantt-detail__open)"),
		).map((el) => el.dataset.notePath);
		expect(paths).toEqual(["Task.md", "Before.md", "After.md"]);
	});

	it("passes the click event so Ctrl/Cmd opens in a new tab", () => {
		const h = mount(task());
		h.host
			.querySelector<HTMLElement>(".unimian-gantt-detail__title")!
			.dispatchEvent(new MouseEvent("click", { ctrlKey: true, bubbles: true }));
		expect(h.open.mock.calls[0]?.[1]).toMatchObject({ ctrlKey: true });
	});
});

describe("Gantt detail inspector layout (P1-T7)", () => {
	const schedule = {
		baselineStart: "2026-03-02",
		baselineEnd: "2026-03-10",
		plannedStart: "2026-03-02",
		plannedEnd: "2026-03-10",
		cutoff: "2026-03-06",
	};

	it("puts the title, open-note action, and close button in the first header row", () => {
		const h = mount(task(), { schedule: { input: schedule, comparison: "both" } });
		const header = h.host.querySelector(".unimian-gantt-detail__header")!;
		expect(header.children[0]?.classList.contains("unimian-gantt-detail__title")).toBe(true);
		expect(header.querySelector('[aria-label="Open note"]')?.getAttribute("data-note-path")).toBe(
			"Task.md",
		);
		expect(header.querySelector('[aria-label="Close details"]')).not.toBeNull();
		header
			.querySelector<HTMLButtonElement>('[aria-label="Open note"]')
			?.dispatchEvent(new MouseEvent("click", { ctrlKey: true, bubbles: true }));
		expect(h.open.mock.calls.at(-1)?.[1]).toMatchObject({ ctrlKey: true });
	});

	it("summarizes late start evidence and the missing forecast prompt", () => {
		const h = mount(task(), {
			schedule: {
				input: { ...schedule, actualStart: "2026-03-04", progress: 60 },
				comparison: "baseline",
			},
			trackingProperties: { actualStart: "note.actual_start", forecastEnd: "note.forecast" },
		});
		const summary = h.host.querySelector(".unimian-gantt-detail__summary")?.textContent;
		expect(summary).toContain("Late start");
		expect(summary).toContain("vs baseline");
		expect(summary).toContain("start +2d");
		expect(summary).toContain("No forecast finish");
	});

	it("prefers finish, then forecast, then start variance in the summary", () => {
		const renderSummary = (input: typeof schedule & Record<string, unknown>) =>
			mount(task(), { schedule: { input, comparison: "baseline" } }).host.querySelector(
				".unimian-gantt-detail__summary",
			)?.textContent;
		expect(
			renderSummary({
				...schedule,
				cutoff: "2026-03-12",
				actualStart: "2026-03-04",
				actualEnd: "2026-03-11",
				forecastEnd: "2026-03-12",
			}),
		).toContain("finish +1d");
		expect(
			renderSummary({ ...schedule, actualStart: "2026-03-04", forecastEnd: "2026-03-12" }),
		).toContain("forecast +2d");
		expect(renderSummary({ ...schedule, actualStart: "2026-03-04" })).toContain("start +2d");
	});

	it("shows a fixed Status date only when the view supplies one", () => {
		const withDate = mount(task(), {
			schedule: { input: schedule, comparison: "both" },
			statusDate: "2026-03-06",
		});
		expect(withDate.host.querySelector(".unimian-gantt-detail__summary")?.textContent).toContain(
			"Status date · 2026-03-06",
		);
		const withoutDate = mount(task(), { schedule: { input: schedule, comparison: "both" } });
		expect(
			withoutDate.host.querySelector(".unimian-gantt-detail__summary")?.textContent,
		).not.toContain("Status date");
	});

	it("renders Baseline, Plan, Duration, Actual, and Forecast rows with locked baseline text", () => {
		const h = mount(task(), {
			schedule: {
				input: {
					...schedule,
					cutoff: "2026-03-12",
					actualStart: "2026-03-04",
					forecastEnd: "2026-03-12",
				},
				comparison: "both",
			},
			trackingProperties: {
				baselineStart: "note.baseline_start",
				baselineEnd: "note.baseline_end",
				actualStart: "note.actual_start",
				forecastEnd: "note.forecast",
			},
		});
		const grid = h.host.querySelector(".unimian-gantt-detail__schedule-grid")!;
		expect(
			[
				...grid.querySelectorAll(
					".unimian-gantt-detail__schedule-row:not(.unimian-gantt-detail__schedule-heading)",
				),
			].map((row) => row.querySelector(".unimian-gantt-detail__schedule-name")?.textContent),
		).toEqual(["Baseline", "Plan", "Duration", "Actual", "Forecast"]);
		const baseline = grid.querySelector(".unimian-gantt-detail__schedule-row:nth-child(2)")!;
		expect(baseline.querySelector("input")).toBeNull();
		expect(baseline.textContent).toContain("locked");
		expect(grid.textContent).toContain("2026-03-04");
		expect(grid.textContent).toContain("2026-03-12");
	});

	it("starts three lower sections closed and remembers a section toggle across renders", () => {
		const h = mount(task(), {
			schedule: { input: schedule, comparison: "both" },
			openSections: new Set(),
		});
		const sections = h.host.querySelectorAll<HTMLDetailsElement>(
			".unimian-gantt-detail__lower details",
		);
		expect(sections).toHaveLength(3);
		expect([...sections].every((section) => !section.open)).toBe(true);
		sections[0]!.open = true;
		sections[0]!.dispatchEvent(new Event("toggle"));
		expect(h.options.openSections.has("performance")).toBe(true);
		h.rerender();
		expect(h.host.querySelector<HTMLDetailsElement>("details")?.open).toBe(true);
	});

	it("puts conflict and waiting counts in the collapsed dependency heading", () => {
		const h = mount(task(), {
			dependencyInfo: () => info({ conflicts: 1, incomplete: 2 }),
			openSections: new Set(),
		});
		expect(h.host.querySelector("summary")?.textContent).toContain(
			"Dependencies · 1 conflict · 2 waiting",
		);
	});

	it("omits properties already represented by schedule, progress, or dependencies", () => {
		const h = mount(task(), {
			trackingProperties: {
				baselineStart: "note.baseline_start",
				baselineEnd: "note.baseline_end",
				actualStart: "note.actual_start",
				forecastEnd: "note.forecast",
			},
			entry: {
				dateProperties: { start: "note.start", end: "note.end" },
				dateTypes: { start: "date", end: "date" },
				propertyNames: new Map([
					["note.owner", "Owner"],
					["note.start", "Start"],
					["note.end", "End"],
					["note.progress", "Progress"],
					["note.depends_on", "Depends on"],
					["note.actual_start", "Actual start"],
					["note.baseline_start", "Baseline start"],
				]),
				values: new Map(),
				visibleProperties: [
					"note.owner",
					"note.start",
					"note.end",
					"note.progress",
					"note.depends_on",
					"note.actual_start",
					"note.baseline_start",
				],
			},
		});
		expect(
			[...h.host.querySelectorAll(".unimian-gantt-detail__property-name")].map(
				(node) => node.textContent,
			),
		).toEqual(["Owner"]);
	});

	it("hides tracking-only wording when tracking is disabled", () => {
		const h = mount(task(), { openSections: new Set() });
		expect(h.host.textContent).not.toMatch(/health|baseline|actual|forecast|performance/i);
	});

	it("shows milestone finish only, omitting duration, start variance, and actual start", () => {
		const h = mount(task(), {
			schedule: {
				input: { ...schedule, milestone: "event", actualStart: "2026-03-04" },
				comparison: "both",
			},
		});
		expect(h.host.querySelector('[aria-label="Duration"]')).toBeNull();
		expect(h.host.textContent).not.toContain("Actual start");
		expect(h.host.textContent).not.toContain("start +");
		const report = h.host.querySelector(".unimian-schedule-report")?.textContent;
		expect(report).toContain("Upcoming");
		expect(report).not.toContain("Duration");
		expect(h.host.textContent).toContain("2026-03-10");
		expect(h.host.textContent).not.toContain("2026-03-02");
	});

	it("explains that a fixed-start milestone does not shift successors only for an active policy", () => {
		const fixed = {
			input: { milestone: "event" as const, plannedEnd: "2026-03-10", cutoff: "2026-03-06" },
			comparison: "both" as const,
		};
		const active = mount(task(), {
			schedule: fixed,
			fixedStartMilestone: true,
			dependencyShiftActive: true,
		});
		expect(active.host.textContent).toContain(
			"Successors will not shift when this finish changes.",
		);
		const inactive = mount(task(), {
			schedule: fixed,
			fixedStartMilestone: true,
			dependencyShiftActive: false,
		});
		expect(inactive.host.textContent).not.toContain("Successors will not shift");
		const movable = mount(task(), {
			schedule: {
				input: { ...fixed.input, plannedStart: "2026-03-09" },
				comparison: fixed.comparison,
			},
			fixedStartMilestone: false,
			dependencyShiftActive: true,
		});
		expect(movable.host.textContent).not.toContain("Successors will not shift");
	});

	it("edits a fixed-start milestone finish through its stored schedule field", async () => {
		const onPlanFinish = vi.fn().mockResolvedValue(null);
		const h = mount(task({ allowResize: false }), {
			schedule: {
				input: {
					milestone: "event",
					plannedEnd: "2026-03-10",
					cutoff: "2026-03-06",
				},
				comparison: "both",
			},
			fixedStartMilestone: true,
			onPlanFinish,
			canEditEnd: true,
		});
		const finish = h.host.querySelector<HTMLInputElement>('[aria-label="Finish"]')!;
		expect(finish.disabled).toBe(false);
		expect(finish.parentElement?.classList.contains("unimian-gantt-detail__schedule-editor")).toBe(
			true,
		);
		finish.value = "2026-03-11";
		finish.dispatchEvent(new Event("input", { bubbles: true }));
		finish.dispatchEvent(new FocusEvent("blur"));
		finish.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
		await flush();
		expect(onPlanFinish).toHaveBeenCalledWith("Task.md", "2026-03-11");
		finish.value = "";
		finish.dispatchEvent(new Event("input", { bubbles: true }));
		finish.dispatchEvent(new FocusEvent("blur"));
		finish.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
		await flush();
		expect(onPlanFinish).toHaveBeenCalledTimes(1);
	});

	it("localizes the fixed-start successor note in Indonesian", () => {
		const h = mount(task(), {
			schedule: {
				input: {
					milestone: "event",
					plannedEnd: "2026-03-10",
					cutoff: "2026-03-06",
					indonesian: true,
				},
				comparison: "both",
			},
			fixedStartMilestone: true,
			dependencyShiftActive: true,
		});
		expect(h.host.textContent).toContain(
			"Penerus tidak akan bergeser saat tanggal selesai ini diubah.",
		);
		expect(h.host.textContent).not.toContain("Successors will not shift");
	});

	it("locks a fixed-start milestone finish when End is not an editable note field", () => {
		const h = mount(task({ allowResize: false }), {
			schedule: {
				input: { milestone: "event", plannedEnd: "2026-03-10", cutoff: "2026-03-06" },
				comparison: "both",
			},
			fixedStartMilestone: true,
			canEditEnd: true,
			entry: {
				dateProperties: { start: null, end: "formula.end" },
				dateTypes: { start: "date", end: "date" },
				propertyNames: new Map(),
				values: new Map(),
				visibleProperties: [],
			},
		});
		expect(h.host.querySelector<HTMLInputElement>('[aria-label="Finish"]')?.disabled).toBe(true);
	});

	it("uses local inspector copy with English schedule performance labels", () => {
		const h = mount(task(), {
			schedule: {
				input: { ...schedule, indonesian: true, actualStart: "2026-03-04", progress: 60 },
				comparison: "both",
			},
			trackingProperties: { actualStart: "note.actual_start", forecastEnd: "note.forecast" },
			openSections: new Set(),
		});
		expect(h.host.textContent).toContain("Late start");
		expect(h.host.textContent).toContain("Tidak ada prakiraan selesai");
		expect(h.host.textContent).toContain("Schedule performance");
		expect(h.host.textContent).toContain("dibanding baseline");
		expect(h.host.textContent).not.toContain("No forecast finish");
	});

	it("names no reference without a baseline and keeps Indonesian counts unpluralized", () => {
		const h = mount(task({ dependencies: [{ targetId: "A.md", type: "SS" }] }), {
			schedule: {
				input: { plannedEnd: "2026-03-10", cutoff: "2026-03-06", indonesian: true },
				comparison: "both",
			},
			dependencyInfo: () =>
				info({ conflicts: 2, dependencies: [{ targetId: "A.md", type: "SS" }] }),
		});
		expect(h.host.querySelector(".unimian-gantt-detail__health")?.textContent).toBe(
			"○No baseline finish",
		);
		const headings = [...h.host.querySelectorAll("summary")].map((node) => node.textContent);
		expect(headings).toContain("Dependensi · 2 konflik");
		expect(h.host.querySelector('[aria-label="Hapus dependensi A.md"]')).not.toBeNull();
	});

	it("omits every mapped relation property from Other properties", () => {
		const h = mount(task(), {
			dependencyProperties: ["note.depends_on", null, "note.depends_on_ff", null],
			entry: {
				dateProperties: { start: "note.start", end: "note.end" },
				dateTypes: { start: "date", end: "date" },
				propertyNames: new Map(),
				values: new Map(),
				visibleProperties: ["note.depends_on_ff", "note.owner"],
			},
		});
		expect(
			[...h.host.querySelectorAll(".unimian-gantt-detail__property-name")].map(
				(node) => node.textContent,
			),
		).toEqual(["note.owner"]);
	});

	it("keeps unset progress empty and does not write empty commits while preserving zero", () => {
		const h = mount(task({ progress: undefined }));
		const progress = h.host.querySelector<HTMLInputElement>('input[type="number"]')!;
		expect(progress.value).toBe("");
		progress.value = "";
		progress.dispatchEvent(new Event("change", { bubbles: true }));
		expect(h.update).not.toHaveBeenCalled();
		progress.value = "0";
		progress.dispatchEvent(new Event("change", { bubbles: true }));
		expect(h.update).toHaveBeenCalledWith({ progress: 0 });
	});

	it("commits schedule fields only on blur, once after Enter, and clears with null", async () => {
		const save = vi.fn().mockResolvedValue(null);
		const h = mount(task(), {
			schedule: {
				input: { ...schedule, actualEnd: "2026-03-04", forecastEnd: "2026-03-04" },
				comparison: "baseline",
			},
			scheduleFields: {
				actualStart: { type: "date", editable: true },
				actualEnd: { type: "date", editable: true },
				forecastEnd: { type: "date", editable: true },
			},
			onScheduleDate: save,
		});
		const finish = h.host.querySelector<HTMLInputElement>('[aria-label="Actual finish"]')!;
		finish.value = "2026-03-05";
		finish.dispatchEvent(new Event("input", { bubbles: true }));
		expect(save).not.toHaveBeenCalled();
		finish.dispatchEvent(new FocusEvent("blur"));
		await Promise.resolve();
		expect(save).toHaveBeenCalledExactlyOnceWith("actualEnd", "2026-03-05");

		const start = h.host.querySelector<HTMLInputElement>('[aria-label="Actual start"]')!;
		start.value = "2026-03-03";
		start.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
		start.dispatchEvent(new FocusEvent("blur"));
		await Promise.resolve();
		expect(save).toHaveBeenNthCalledWith(2, "actualStart", "2026-03-03");
		expect(save).toHaveBeenCalledTimes(2);

		const forecast = h.host.querySelector<HTMLInputElement>('[aria-label="Forecast finish"]')!;
		forecast.value = "";
		forecast.dispatchEvent(new FocusEvent("blur"));
		await Promise.resolve();
		expect(save).toHaveBeenNthCalledWith(3, "forecastEnd", null);
		expect(save).toHaveBeenCalledTimes(3);
	});

	it("restores on Escape, ignores invalid or unchanged commits, and shows write failures beside the field", async () => {
		const save = vi.fn().mockResolvedValue("Could not save");
		const h = mount(task(), {
			schedule: { input: { ...schedule, actualEnd: "2026-03-04" }, comparison: "baseline" },
			scheduleFields: {
				actualStart: { type: "date", editable: true },
				actualEnd: { type: "date", editable: true },
				forecastEnd: { type: "date", editable: true },
			},
			onScheduleDate: save,
		});
		const finish = h.host.querySelector<HTMLInputElement>('[aria-label="Actual finish"]')!;
		finish.value = "2026-03-05";
		finish.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
		expect(finish.value).toBe("2026-03-04");
		expect(h.close).not.toHaveBeenCalled();
		finish.value = "2026-03-04";
		finish.dispatchEvent(new FocusEvent("blur"));
		expect(save).not.toHaveBeenCalled();
		Object.defineProperty(finish, "validity", {
			value: { badInput: true },
			configurable: true,
		});
		finish.value = "";
		finish.dispatchEvent(new FocusEvent("blur"));
		expect(save).not.toHaveBeenCalled();
		Object.defineProperty(finish, "validity", {
			value: { badInput: false },
			configurable: true,
		});
		finish.value = "2026-03-05";
		finish.dispatchEvent(new Event("input", { bubbles: true }));
		finish.dispatchEvent(new FocusEvent("blur"));
		await new Promise((resolve) => setTimeout(resolve, 0));
		const error = h.host.querySelector(".unimian-gantt-detail__schedule-error")!;
		expect(error.textContent).toBe("Could not save");
		expect(finish.value).toBe("2026-03-04");
		expect(finish.getAttribute("aria-describedby")).toBe(error.id);
	});

	it("shows disabled reasons and focuses only editable fields from prompts", () => {
		const h = mount(task(), {
			schedule: {
				input: { ...schedule, actualStart: "2026-03-04", progress: 60 },
				comparison: "baseline",
			},
			trackingProperties: { actualStart: "note.actual_start", forecastEnd: "note.forecast" },
			scheduleFields: {
				actualStart: { type: "date", editable: false, reason: "Read only view" },
				actualEnd: { type: "date", editable: true },
				forecastEnd: { type: "date", editable: false, reason: "Status date is fixed" },
			},
		});
		const start = h.host.querySelector<HTMLInputElement>('[aria-label="Actual start"]')!;
		expect(start.disabled).toBe(true);
		expect(start.title).toBe("Read only view");
		expect(h.host.querySelector('[aria-label="Forecast finish"]')?.getAttribute("disabled")).toBe(
			"",
		);
		const prompt = h.host.querySelector<HTMLButtonElement>(".unimian-gantt-detail__prompt button");
		expect(prompt).toBeNull();
		expect(h.host.querySelector(".unimian-gantt-detail__prompt")?.textContent).toContain(
			"No forecast finish",
		);
	});

	it("keeps text typed while an earlier save is still running", async () => {
		let settle!: (error: string | null) => void;
		const save = vi.fn(() => new Promise<string | null>((resolve) => (settle = resolve)));
		const h = mount(task(), {
			schedule: { input: { ...schedule, actualEnd: "2026-03-04" }, comparison: "baseline" },
			scheduleFields: {
				actualStart: { type: "date", editable: true },
				actualEnd: { type: "date", editable: true },
				forecastEnd: { type: "date", editable: true },
			},
			onScheduleDate: save,
		});
		const finish = h.host.querySelector<HTMLInputElement>('[aria-label="Actual finish"]')!;
		const type = async (value: string) => {
			finish.value = value;
			finish.dispatchEvent(new Event("input", { bubbles: true }));
			await new Promise((resolve) => setTimeout(resolve, 0));
		};
		await type("2026-03-05");
		finish.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
		await type("2026-03-06");
		settle(null);
		await new Promise((resolve) => setTimeout(resolve, 0));
		expect(finish.value).toBe("2026-03-06");
	});

	it("focuses an editable field from its prompt", () => {
		const h = mount(task(), {
			schedule: {
				input: { ...schedule, actualStart: "2026-03-04", progress: 60 },
				comparison: "baseline",
			},
			trackingProperties: { actualStart: "note.actual_start", forecastEnd: "note.forecast" },
			scheduleFields: {
				actualStart: { type: "date", editable: true },
				actualEnd: { type: "date", editable: true },
				forecastEnd: { type: "date", editable: true },
			},
		});
		const focus = vi.spyOn(
			h.host.querySelector<HTMLInputElement>('[aria-label="Forecast finish"]')!,
			"focus",
		);
		h.host.querySelector<HTMLButtonElement>(".unimian-gantt-detail__prompt")?.click();
		expect(focus).toHaveBeenCalledOnce();
	});

	it("shows malformed stored schedule text verbatim and disabled", () => {
		const h = mount(task(), {
			schedule: {
				input: { ...schedule, actualEnd: "2026-03-05T09:00Z", forecastEnd: "not-a-date" },
				comparison: "baseline",
			},
			scheduleFields: {
				actualStart: { type: "datetime", editable: true },
				actualEnd: { type: "datetime", editable: true },
				forecastEnd: { type: "date", editable: true },
			},
		});
		const finish = h.host.querySelector<HTMLInputElement>('[aria-label="Actual finish"]')!;
		expect(finish.type).toBe("text");
		expect(finish.value).toBe("2026-03-05T09:00Z");
		expect(finish.disabled).toBe(true);
		const forecast = h.host.querySelector<HTMLInputElement>('[aria-label="Forecast finish"]')!;
		expect(forecast.type).toBe("text");
		expect(forecast.value).toBe("not-a-date");
		expect(forecast.disabled).toBe(true);
	});
});

describe("Gantt detail panel: derived blocking", () => {
	it("shows float, signed reserve, push, and the critical heading in the inspector", () => {
		const h = mount(task({ startDate: "2026-03-20", endDate: "2026-03-23" }), {
			dependencyInfo: () =>
				info({
					critical: {
						task: {
							network: 0,
							state: "critical",
							float: 0,
							push: 5 * 86_400_000,
							reserve: { deadlineId: "Deadline.md", value: -2 * 86_400_000 },
						},
						network: {
							taskIds: ["Task.md"],
							finish: Date.UTC(2026, 2, 23),
							incomplete: [],
							outdated: [],
							outOfSequence: [],
						},
						name: (id) => (id === "Deadline.md" ? "Tenggat" : id),
					},
				}),
		});
		const section = h.host.querySelector(".unimian-gantt-detail__dependencies")!;
		expect(section.textContent).toContain("Critical path (in this view)");
		expect(section.textContent).toContain("Float to 22 Mar");
		expect(section.textContent).toContain("0 days");
		expect(section.textContent).toContain("Reserve to Tenggat");
		expect(section.textContent).toContain("−2 days");
		expect(section.textContent).toContain("Pushed 5 days by earlier work");
		expect(h.host.querySelector("summary")?.textContent).toContain("Critical");
	});

	it("shows every incomplete reason without any numeric float, reserve, or push", () => {
		const reasons = [
			{ kind: "cycle", taskIds: ["Task.md"] },
			{ kind: "phase-link", taskId: "Task.md", predecessorId: "Before.md", type: "SS" },
			{ kind: "missing", taskId: "Task.md", target: "Hidden.md", reason: "hidden" },
			{ kind: "undated-successor", taskId: "Task.md", target: "Later.md" },
			{ kind: "undated-child", taskId: "Task.md", target: "Child.md" },
			{ kind: "unreadable-date", taskId: "Task.md" },
		] as CriticalNetwork["incomplete"];
		const h = mount(task(), {
			dependencyInfo: () =>
				info({
					critical: {
						task: { network: 0, state: "incomplete", push: 5 * 86_400_000 },
						network: {
							taskIds: ["Task.md"],
							incomplete: reasons,
							outdated: [],
							outOfSequence: [],
						},
						name: (id) => id,
					},
				}),
		});
		const section = h.host.querySelector(".unimian-gantt-detail__dependencies")!;
		for (const reason of [
			"cycle: Task",
			"phase link cannot be measured: SS Before → Task",
			"missing predecessor: Hidden · outside this view",
			"successor without dates: Later",
			"phase task without dates: Child",
			"unreadable date: Task",
		])
			expect(section.textContent).toContain(reason);
		expect(section.textContent).not.toContain("days");
		expect(section.textContent).not.toContain("Reserve to");
	});

	it("shows an out-of-sequence link without numbers and names passed dates", () => {
		const h = mount(task(), {
			dependencyInfo: () =>
				info({
					critical: {
						task: { network: 0, state: "out-of-sequence" },
						network: {
							taskIds: ["Task.md", "Later.md"],
							incomplete: [],
							outdated: ["Later.md"],
							outOfSequence: [{ predecessorId: "Task.md", successorId: "Later.md", type: "FS" }],
						},
						name: (id) => (id === "Later.md" ? "Later work" : "Task"),
					},
				}),
			taskName: (id) => (id === "Later.md" ? "Later work" : null),
		});
		const section = h.host.querySelector(".unimian-gantt-detail__dependencies")!;
		expect(section.textContent).toContain("Out of sequence: FS Task → Later work");
		expect(section.textContent).toContain("Some dates have passed: Later work");
		expect(section.textContent).not.toContain("Float to");
		expect(section.textContent).not.toContain("Reserve to");
	});

	it("keeps outdated network values and names every outdated task", () => {
		const h = mount(task(), {
			dependencyInfo: () =>
				info({
					critical: {
						task: {
							network: 0,
							state: "float",
							float: 2 * 86_400_000,
							reserve: { deadlineId: "D.md", value: 3 * 86_400_000 },
						},
						network: {
							taskIds: ["Task.md", "Late.md"],
							finish: Date.UTC(2026, 2, 23),
							incomplete: [],
							outdated: ["Late.md"],
							outOfSequence: [],
						},
						name: (id) => (id === "Late.md" ? "Late work" : "Deadline"),
					},
				}),
		});
		const section = h.host.querySelector(".unimian-gantt-detail__dependencies")!;
		expect(section.textContent).toContain("Some dates have passed: Late work");
		expect(section.textContent).toContain("2 days");
		expect(section.textContent).toContain("3 days");
	});

	it("localizes critical labels and keeps Indonesian singular units", () => {
		const h = mount(task({ startDate: "2026-03-20T09:00", endDate: "2026-03-22T00:00" }), {
			schedule: { input: { indonesian: true }, comparison: "both" },
			dependencyInfo: () =>
				info({
					critical: {
						task: {
							network: 0,
							state: "critical",
							float: 0,
							reserve: { deadlineId: "D.md", value: 0 },
						},
						network: {
							taskIds: ["Task.md"],
							finish: Date.UTC(2026, 2, 22),
							incomplete: [],
							outdated: [],
							outOfSequence: [],
						},
						name: () => "Tenggat",
					},
				}),
		});
		const section = h.host.querySelector(".unimian-gantt-detail__dependencies")!;
		expect(
			[...h.host.querySelectorAll("summary")].find((node) =>
				node.textContent?.includes("Dependensi"),
			)?.textContent,
		).toContain("Kritis");
		expect(section.textContent).toContain("0 hari");
	});

	it("reads the network finish by its own precision and explains work before a broken link", () => {
		const network = {
			taskIds: ["Task.md", "Next.md", "Later.md"],
			finish: Date.UTC(2026, 2, 23, 17, 30),
			incomplete: [],
			outdated: [],
			outOfSequence: [{ predecessorId: "Next.md", successorId: "Later.md", type: "FS" as const }],
		};
		const text = (critical: NonNullable<DependencyInfo["critical"]>["task"]) =>
			mount(task({ endDate: "2026-03-11" }), {
				dependencyInfo: () => info({ critical: { task: critical, network, name: (id) => id } }),
			}).host.textContent;
		expect(text({ network: 0, state: "float", float: 86_400_000 })).toContain(
			"Float to 23 Mar, 17:30",
		);
		expect(text({ network: 0, state: "out-of-sequence" })).toContain(
			"Out of sequence: FS Next → Later",
		);
		expect(text({ network: 0, state: "finished" })).not.toContain("Critical path");
	});

	it("formats a timed network finish with its time", () => {
		const h = mount(task({ startDate: "2026-03-20T09:00", endDate: "2026-03-22T17:30" }), {
			dependencyInfo: () =>
				info({
					critical: {
						task: { network: 0, state: "critical", float: 0 },
						network: {
							taskIds: ["Task.md"],
							finish: Date.UTC(2026, 2, 23, 17, 30),
							incomplete: [],
							outdated: [],
							outOfSequence: [],
						},
						name: (id) => id,
					},
				}),
		});
		expect(h.host.textContent).toContain("Float to 23 Mar, 17:30");
	});

	it("omits the critical path block for tasks outside every dependency network", () => {
		const h = mount(task({ dependencies: [] }), {
			dependencyInfo: () => info(),
		});
		expect(h.host.textContent).not.toContain("Critical path (in this view)");
	});

	it("shows only a deadline reserve for a single-task network", () => {
		const h = mount(task(), {
			dependencyInfo: () =>
				info({
					critical: {
						task: {
							network: 0,
							state: "single",
							reserve: { deadlineId: "D.md", value: 0 },
						},
						network: {
							taskIds: ["Task.md"],
							incomplete: [],
							outdated: [],
							outOfSequence: [],
						},
						name: () => "Deadline",
					},
				}),
		});
		const section = h.host.querySelector(".unimian-gantt-detail__dependencies")!;
		expect(section.textContent).toContain("Reserve to Deadline");
		expect(section.textContent).toContain("0 days");
		expect(section.textContent).not.toContain("Float to");
	});

	it("shows each typed predecessor result and counts conflicts by row", () => {
		const h = mount(
			task({
				dependencies: [
					{ targetId: "Before.md", type: "FS" },
					{ targetId: "Before.md", type: "FF" },
				],
			}),
			{
				taskName: () => "Testing",
				dependencyInfo: () =>
					info({
						blocks: [],
						incomplete: 0,
						conflicts: 2,
						dependencies: [
							{ targetId: "Before.md", type: "FS" },
							{ targetId: "Before.md", type: "FF" },
						],
						violations: [
							{ type: "FS", predecessorId: "Before.md", shortfall: 86_400_000 },
							{ type: "FF", predecessorId: "Before.md", shortfall: 2 * 86_400_000 },
						],
						missing: [],
					}),
			},
		);
		const section = h.host.querySelector(".unimian-gantt-detail__dependencies")!;
		expect(section.textContent).toContain("FS Testing");
		expect(section.textContent).toContain("Starts 1 day too early");
		expect(section.textContent).toContain("FF Testing");
		expect(section.textContent).toContain("Finishes 2 days too early");
		expect(h.host.querySelector("summary")?.textContent).toContain("2 conflicts");
	});

	it("shows missing reasons instead of Satisfied and renders bilingual conflict text", () => {
		const h = mount(
			task({
				dependencies: [
					{ targetId: "Missing.md", type: "SS" },
					{ targetId: "Before.md", type: "FF" },
				],
			}),
			{
				taskName: (id) => (id === "Before.md" ? "Prueba" : null),
				schedule: {
					input: { indonesian: true },
					comparison: "both",
				},
				dependencyInfo: () =>
					info({
						blocks: [],
						incomplete: 0,
						conflicts: 1,
						dependencies: [
							{ targetId: "Missing.md", type: "SS" },
							{ targetId: "Before.md", type: "FF" },
						],
						violations: [{ type: "FF", predecessorId: "Before.md", shortfall: 2 * 86_400_000 }],
						missing: [{ target: "Missing.md", reason: "hidden" }],
					}),
			},
		);
		const section = h.host.querySelector(".unimian-gantt-detail__dependencies")!;
		expect(section.textContent).toContain("Tidak diperiksa · di luar tampilan ini");
		expect(section.textContent).toContain("Selesai 2 hari terlalu awal");
		expect(section.textContent).not.toContain("Terpenuhi");
	});

	it("shows Satisfied only for a checked predecessor without a violation", () => {
		const h = mount(task(), {
			dependencyInfo: () =>
				info({
					blocks: [],
					incomplete: 0,
					conflicts: 0,
					dependencies: [{ targetId: "Before.md", type: "FS" }],
					violations: [],
					missing: [],
				}),
		});
		expect(h.host.querySelector(".unimian-gantt-detail__dependencies")?.textContent).toContain(
			"Satisfied",
		);
	});

	it("lists an unresolved link on its own, without a note to open", () => {
		const h = mount(task(), {
			dependencyInfo: () => info({ missing: [{ target: "Gone", reason: "unresolved" }] }),
		});
		const section = h.host.querySelector(".unimian-gantt-detail__dependencies")!;
		expect(section.textContent).toContain("Gone");
		expect(section.textContent).toContain("Not checked · unresolved link");
		expect(section.querySelector("button")).toBeNull();
	});

	it("shows link types in the Blocks list", () => {
		const h = mount(task(), {
			dependencyInfo: () =>
				info({
					blocks: [{ id: "After.md", name: "Handover", types: ["FS", "FF"] }],
					incomplete: 0,
					conflicts: 0,
				}),
		});
		const blocks = h.host.querySelector(".unimian-gantt-detail__blocks")!;
		expect(blocks.textContent).toContain("FS");
		expect(blocks.textContent).toContain("FF");
		expect(blocks.textContent).toContain("Handover");
		expect(blocks.querySelectorAll(".unimian-gantt-detail__link")).toHaveLength(1);
	});

	it("names predecessors, opens them, and lists what this task blocks", () => {
		const h = mount(task(), {
			taskName: (id) => (id === "Before.md" ? "Design phase" : null),
			dependencyInfo: () =>
				info({
					dependencies: [{ targetId: "Before.md", type: "FS" }],
					violations: [{ type: "FS", predecessorId: "Before.md", shortfall: 86_400_000 }],
					blocks: [{ id: "After.md", name: "Launch" }],
					incomplete: 1,
					conflicts: 1,
				}),
		});
		const links = Array.from(
			h.host.querySelectorAll<HTMLButtonElement>(".unimian-gantt-detail__link"),
		);
		expect(links.map((link) => link.textContent)).toEqual(["Design phase", "Launch"]);

		links[1]!.click();
		expect(h.open).toHaveBeenCalledWith("After.md", expect.any(MouseEvent));
		expect(
			h.host.querySelector(".unimian-gantt-detail__blocks .unimian-gantt-detail__section-title")
				?.textContent,
		).toBe("Blocks");
		expect(h.host.textContent).toContain("Starts before 1 predecessor finishes.");
		expect(h.host.textContent).toContain("Waiting on 1 unfinished predecessor.");
	});

	it("falls back to the note name, not the vault path, when no task name is known", () => {
		const h = mount(task({ dependencies: [{ targetId: "Folder/Sub/Before.md", type: "FS" }] }));
		expect(h.host.querySelector(".unimian-gantt-detail__link")?.textContent).toBe("Before");
	});
});

it("shows both schedule references without adding editable fields", () => {
	const { host } = mount(task(), {
		schedule: {
			input: {
				baselineStart: "2026-01-05",
				baselineEnd: "2026-01-14",
				plannedStart: "2026-01-07",
				plannedEnd: "2026-01-16",
				actualStart: "2026-01-08",
				actualEnd: "2026-01-15",
				cutoff: "2026-01-16",
			},
			comparison: "both",
		},
	});
	const report = host.querySelector('[aria-label="Schedule tracking"]');
	expect(report?.textContent).toContain("Baseline");
	expect(report?.textContent).toContain("Current plan");
	expect(report?.textContent).toContain("+3d");
	expect(report?.querySelector("input")).toBeNull();
});
