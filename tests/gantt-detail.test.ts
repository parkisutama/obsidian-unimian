// @vitest-environment happy-dom
// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Parkis Utama

import type { GanttDetailRenderProps, Task } from "@jaeungkim/gantt-chart";
import { render } from "preact";
import { afterEach, describe, expect, it, vi } from "vitest";
import { type GanttDetailPanelOptions, renderGanttDetail } from "../src/views/gantt/detailPanel";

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
	const remove = vi.fn().mockReturnValue(true);
	const exactDate = vi.fn();
	const options: GanttDetailPanelOptions = {
		canEditStart: true,
		canEditEnd: true,
		canEditDependencies: true,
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

	it("routes progress and dependency removal through task updates and opens the note title", () => {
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
		expect(h.update).toHaveBeenCalledWith({ dependencies: [] });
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
			dependencyInfo: () => ({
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
		expect(summary).toContain("At risk");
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
			dependencyInfo: () => ({ blocks: [], conflicts: 1, incomplete: 2 }),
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

	it("uses Indonesian for inspector headings, prompts, and section names", () => {
		const h = mount(task(), {
			schedule: {
				input: { ...schedule, indonesian: true, actualStart: "2026-03-04", progress: 60 },
				comparison: "both",
			},
			trackingProperties: { actualStart: "note.actual_start", forecastEnd: "note.forecast" },
			openSections: new Set(),
		});
		expect(h.host.textContent).toContain("Berisiko");
		expect(h.host.textContent).toContain("Tidak ada prakiraan selesai");
		expect(h.host.textContent).toContain("Kinerja");
		expect(h.host.textContent).toContain("dibanding baseline");
		expect(h.host.textContent).not.toContain("No forecast finish");
		expect(h.host.textContent).not.toContain("Performance");
	});

	it("names no reference without a baseline and keeps Indonesian counts unpluralized", () => {
		const h = mount(task({ dependencies: [{ targetId: "A.md", type: "SS" }] }), {
			schedule: {
				input: { plannedEnd: "2026-03-10", cutoff: "2026-03-06", indonesian: true },
				comparison: "both",
			},
			dependencyInfo: () => ({ blocks: [], conflicts: 2, incomplete: 0 }),
		});
		expect(h.host.querySelector(".unimian-gantt-detail__health")?.textContent).toBe(
			"○Tanpa baseline",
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
});

describe("Gantt detail panel: derived blocking", () => {
	it("names predecessors, opens them, and lists what this task blocks", () => {
		const h = mount(task(), {
			taskName: (id) => (id === "Before.md" ? "Design phase" : null),
			dependencyInfo: () => ({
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
