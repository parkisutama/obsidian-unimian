// @vitest-environment happy-dom
// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Parkis Utama

import type {
	GanttDetailRenderProps,
	GanttHandle,
	GanttSecondaryBarChange,
} from "@jaeungkim/gantt-chart";
import type { ComponentChild, VNode } from "preact";
import { render as renderPreact } from "preact/compat";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as criticalPath from "../src/core/gantt/criticalPath";
import * as linkCoverage from "../src/core/gantt/linkCoverage";
import type { GrantedMutations } from "../src/platform/mutations/grants";
import {
	BASES_GANTT_VIEW_ID,
	BasesGanttView,
	createGanttViewRegistration,
} from "../src/views/gantt";
import { localTodayOffsetPx } from "../src/views/gantt/BasesGanttView";
import type { ChartRender } from "../src/views/gantt/chartHost";
import {
	DateValue,
	LinkValue,
	NumberValue,
	notices,
	StringValue,
	Value,
} from "./fixtures/obsidian";

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

interface Harness {
	view: BasesGanttView;
	host: HTMLElement;
	renders: ComponentChild[];
	configWrites: Array<[string, unknown]>;
	openLinkText: ReturnType<typeof vi.fn>;
	handle: { [K in keyof GanttHandle]: ReturnType<typeof vi.fn> };
	setConfig(key: string, value: unknown): void;
	filterEntries(paths: readonly string[]): void;
	/** Simulates Bases delivering a new result set (new group objects) for the same entries. */
	refreshData(): void;
}

function mount(
	configOverrides: Record<string, unknown> = {},
	mutations: GrantedMutations = {},
	entryValues: Record<string, Value | null> = {},
	propertyTypes: Record<string, string> = {},
	extraEntries: Array<{ path: string; values: Record<string, Value | null> }> = [],
): Harness {
	const host = document.createElement("div");
	document.body.appendChild(host);
	const renders: ComponentChild[] = [];
	const configWrites: Array<[string, unknown]> = [];
	const handle = {
		scrollToDate: vi.fn(),
		scrollToToday: vi.fn(),
		scrollToTask: vi.fn(),
		setScale: vi.fn(),
		zoomToFit: vi.fn(),
		getScrollElement: vi.fn().mockReturnValue(null),
		openDetail: vi.fn(),
		closeDetail: vi.fn(),
		addTask: vi.fn(),
	};
	const renderChart: ChartRender = (node, container) => {
		renders.push(node);
		container.replaceChildren();
		if (node !== null && node !== undefined && node !== false) {
			const ref = (node as VNode & { ref?: (value: GanttHandle | null) => void }).ref;
			ref?.(handle);
			const marker = document.createElement("div");
			marker.dataset.preactTree = "mounted";
			container.appendChild(marker);
		}
	};
	const makeEntry = (path: string, valuesForEntry: Record<string, Value | null>) => {
		const entry: {
			file: {
				path: string;
				basename: string;
				extension: string;
				parent: null;
				stat: { ctime: number; mtime: number };
			};
			getValue(id: string): Value | null;
		} = {
			file: {
				path,
				basename: path.replace(/\.md$/, "").split("/").at(-1)!,
				extension: "md",
				parent: null,
				stat: { ctime: 1, mtime: 2 },
			},
			getValue: () => null,
		};
		entry.getValue = (id: string) =>
			valuesForEntry[id] ??
			(id === "note.start" && path === "A.md" ? new DateValue("2026-01-01") : null);
		return entry;
	};
	const entries = [
		makeEntry("A.md", entryValues),
		...extraEntries.map(({ path, values: valuesForEntry }) => makeEntry(path, valuesForEntry)),
	];
	const values: Record<string, unknown> = { ganttStart: "note.start", ...configOverrides };
	const openLinkText = vi.fn().mockResolvedValue(undefined);
	const app = {
		metadataCache: {
			getFirstLinkpathDest: (target: string) =>
				entries.find((item) => item.file.path === target || item.file.path === `${target}.md`)
					?.file ?? null,
		},
		vault: { getAbstractFileByPath: () => null },
		workspace: { openLinkText },
		metadataTypeManager: {
			properties: Object.fromEntries(
				Object.entries(propertyTypes).map(([key, type]) => [key.toLowerCase(), { type }]),
			),
		},
	};
	const controller = {
		app,
		config: {
			get: (key: string) => values[key],
			set: (key: string, value: unknown) => {
				values[key] = value;
				configWrites.push([key, value]);
			},
			getAsPropertyId: (key: string) => values[key] ?? null,
			getOrder: () => (values.__order as string[] | undefined) ?? [],
			getDisplayName: (id: string) => (id === "note.owner" ? "Owner" : id),
		},
		data: { groupedData: [{ entries, hasKey: () => false }] },
	};
	const plugin = { app, settings: { valueStyles: {} } };
	const view = new BasesGanttView(
		controller as never,
		host,
		plugin as never,
		renderChart,
		mutations,
	);
	view.onDataUpdated();
	return {
		view,
		host,
		renders,
		configWrites,
		handle,
		openLinkText,
		setConfig: (key, value) => {
			values[key] = value;
		},
		filterEntries: (paths) => {
			const included = new Set(paths);
			for (let index = entries.length - 1; index >= 0; index--)
				if (!included.has(entries[index]!.file.path)) entries.splice(index, 1);
		},
		refreshData: () => {
			(view as unknown as { data: unknown }).data = {
				groupedData: [{ entries, hasKey: () => false }],
			};
		},
	};
}

function lastProps(harness: Harness): Record<string, unknown> {
	return (harness.renders.at(-1) as VNode<Record<string, unknown>>).props;
}

afterEach(() => {
	document.body.classList.remove("theme-dark");
	document.body.replaceChildren();
});

describe("Gantt skeleton (GBETA-004)", () => {
	it("calculates critical path only while enabled and toggles its class without disturbing dependency classes", () => {
		const analyze = vi.spyOn(criticalPath, "analyzeCriticalPath");
		const coverage = vi.spyOn(linkCoverage, "buildLinkCoverage");
		const harness = mount(
			{
				ganttEnd: "note.end",
				ganttDependencyFS: "note.depends",
				ganttCriticalPath: false,
				ganttTracking: true,
				ganttActualEnd: "note.actual_end",
			},
			{},
			{
				"note.start": new DateValue("2026-01-01"),
				"note.end": new DateValue("2026-01-01"),
			},
			{},
			[
				{
					path: "B.md",
					values: {
						"note.start": new DateValue("2026-01-01"),
						"note.end": new DateValue("2026-01-01"),
						"note.depends": new LinkValue("A"),
					},
				},
			],
		);
		const readB = () =>
			(lastProps(harness).tasks as Array<Record<string, unknown>>).find(
				(task) => task.id === "B.md",
			)!;
		const readInspector = () => {
			const host = document.createElement("div");
			renderPreact(
				(lastProps(harness).renderDetail as (value: GanttDetailRenderProps) => ComponentChild)({
					task: readB() as never,
					scale: "month",
					update: vi.fn(),
					close: vi.fn(),
				}),
				host,
			);
			return host.textContent ?? "";
		};
		expect(analyze).not.toHaveBeenCalled();
		expect(coverage).not.toHaveBeenCalled();
		expect(readB().className).toContain("unimian-gantt-conflict");
		expect(readB().className).toContain("unimian-gantt-blocked");
		const initialInspector = readInspector();
		expect(initialInspector).not.toContain("Critical path (in this view)");

		harness.setConfig("ganttCriticalPath", true);
		harness.view.onDataUpdated();
		expect(analyze).toHaveBeenCalledOnce();
		expect(coverage).toHaveBeenCalledOnce();
		expect(readB().className).toContain("unimian-gantt-critical");
		expect(readB().className).toContain("unimian-gantt-conflict");
		expect(readB().className).toContain("unimian-gantt-blocked");
		expect(readInspector()).toContain("Critical path (in this view)");

		harness.setConfig("ganttCriticalPath", false);
		harness.view.onDataUpdated();
		expect(readB().className).not.toContain("unimian-gantt-critical");
		expect(readB().className).toContain("unimian-gantt-conflict");
		expect(readB().className).toContain("unimian-gantt-blocked");
		expect(readInspector()).toBe(initialInspector);
		harness.view.onunload();
		analyze.mockRestore();
		coverage.mockRestore();
	});

	it("keeps rolled-up phase dates and phase links out of the writer baseline", () => {
		const mutations = {
			date: { updateRange: vi.fn(), updateExactDate: vi.fn() },
			property: { setProperty: vi.fn(), setProperties: vi.fn() },
			dependency: { setDependencies: vi.fn() },
		};
		const harness = mount(
			{
				ganttEnd: "note.end",
				ganttParent: "note.parent",
				ganttDependencyFS: "note.depends",
				ganttCriticalPath: true,
				ganttWritePhaseDates: true,
			},
			mutations,
			{
				"note.start": new DateValue("2026-03-01"),
				"note.end": new DateValue("2026-03-05"),
			},
			{},
			[
				{ path: "Phase.md", values: { "note.depends": new LinkValue("A") } },
				{
					path: "Stored phase.md",
					values: {
						"note.start": new DateValue("2026-03-01"),
						"note.end": new DateValue("2026-03-31"),
					},
				},
				{
					path: "Child.md",
					values: {
						"note.start": new DateValue("2026-03-02"),
						"note.end": new DateValue("2026-03-08"),
						"note.parent": new LinkValue("Phase"),
					},
				},
				{
					path: "Stored child.md",
					values: {
						"note.start": new DateValue("2026-03-02"),
						"note.end": new DateValue("2026-03-08"),
						"note.parent": new LinkValue("Stored phase"),
					},
				},
			],
		);
		const writer = (
			harness.view as unknown as { writer: { tasks: Array<Record<string, unknown>> } }
		).writer;
		const chartPhase = (lastProps(harness).tasks as Array<Record<string, unknown>>).find(
			(task) => task.id === "Phase.md",
		)!;
		expect(writer.tasks.find((task) => task.id === "Phase.md")).toMatchObject({
			startDate: chartPhase.startDate,
			endDate: chartPhase.endDate,
		});
		expect(writer.tasks.find((task) => task.id === "Phase.md")?.dependencies).toBeUndefined();
		expect(chartPhase.dependencies).toBeUndefined();
		expect(writer.tasks.find((task) => task.id === "Stored phase.md")).toMatchObject({
			startDate: "2026-03-01",
			endDate: "2026-04-01",
		});
		harness.refreshData();
		harness.view.onDataUpdated();
		harness.setConfig("ganttCriticalPath", false);
		harness.view.onDataUpdated();
		for (const spy of Object.values(mutations).flatMap((capability) => Object.values(capability)))
			expect(spy).not.toHaveBeenCalled();
		harness.view.onunload();
	});

	it("works with schedule tracking off", () => {
		const harness = mount(
			{ ganttDependencyFS: "note.depends", ganttCriticalPath: true },
			{},
			{},
			{},
			[
				{
					path: "B.md",
					values: {
						"note.start": new DateValue("2026-01-02"),
						"note.depends": new LinkValue("A"),
					},
				},
			],
		);
		const tasks = lastProps(harness).tasks as Array<Record<string, unknown>>;
		expect(
			tasks.every((task) => String(task.className ?? "").includes("unimian-gantt-critical")),
		).toBe(true);
		harness.view.onunload();
	});

	it("registers the permanent id and display name", () => {
		const registration = createGanttViewRegistration({} as never);
		expect(BASES_GANTT_VIEW_ID).toBe("unimian-gantt");
		expect(registration.name).toBe("Gantt");
		expect(registration.factory).toBeTypeOf("function");
	});

	it("marks an FF conflict without sending check-only phase dates to the chart", () => {
		const harness = mount(
			{ ganttEnd: "note.end", ganttDependencyFF: "note.ff" },
			{},
			{
				"note.start": new DateValue("2026-01-01"),
				"note.end": new DateValue("2026-01-05"),
			},
			{},
			[
				{
					path: "B.md",
					values: {
						"note.start": new DateValue("2026-01-02"),
						"note.end": new DateValue("2026-01-04"),
						"note.ff": new LinkValue("A"),
					},
				},
			],
		);
		const tasks = lastProps(harness).tasks as Array<Record<string, unknown>>;
		expect(tasks.find((task) => task.id === "B.md")?.className).toContain("unimian-gantt-conflict");
		expect(tasks.find((task) => task.id === "A.md")).toMatchObject({
			startDate: "2026-01-01",
			endDate: "2026-01-06",
		});
		harness.view.onunload();
	});

	it("keeps rolled-up phase dates out of the chart and writer baseline", () => {
		const harness = mount(
			{
				ganttEnd: "note.end",
				ganttParent: "note.parent",
				ganttDependencyFS: "note.depends",
				ganttWritePhaseDates: true,
			},
			{},
			{
				"note.start": new DateValue("2026-03-01"),
				"note.end": new DateValue("2026-03-05"),
			},
			{},
			[
				{
					path: "Phase.md",
					values: {
						"note.start": new DateValue("2026-03-01"),
						"note.end": new DateValue("2026-03-31"),
						"note.depends": new LinkValue("A"),
					},
				},
				{
					path: "Child.md",
					values: {
						"note.start": new DateValue("2026-03-02"),
						"note.end": new DateValue("2026-03-05"),
						"note.parent": new LinkValue("Phase"),
					},
				},
			],
		);
		const chartPhase = (lastProps(harness).tasks as Array<Record<string, unknown>>).find(
			(task) => task.id === "Phase.md",
		)!;
		const writer = (
			harness.view as unknown as { writer: { tasks: Array<Record<string, unknown>> } }
		).writer;
		expect(chartPhase).toMatchObject({
			startDate: "2026-03-01",
			endDate: "2026-04-01",
			className: "unimian-gantt-conflict",
		});
		expect(chartPhase.dependencies).toEqual([{ targetId: "A.md", type: "FS" }]);
		expect(writer.tasks.find((task) => task.id === "Phase.md")).toMatchObject({
			startDate: "2026-03-01",
			endDate: "2026-04-01",
		});
		expect(writer.tasks).toEqual(lastProps(harness).tasks);
		harness.view.onunload();
	});

	it("never calls mutation capabilities while loading, refreshing, or filtering", () => {
		const mutations = {
			date: { updateRange: vi.fn(), updateExactDate: vi.fn() },
			property: { setProperty: vi.fn(), setProperties: vi.fn() },
			dependency: { setDependencies: vi.fn() },
			fileCreate: { createNote: vi.fn() },
		};
		const harness = mount({}, mutations, {}, {}, [
			{ path: "B.md", values: { "note.start": new DateValue("2026-01-02") } },
		]);
		harness.refreshData();
		harness.view.onDataUpdated();
		harness.filterEntries(["A.md"]);
		harness.refreshData();
		harness.view.onDataUpdated();
		for (const spy of Object.values(mutations).flatMap((capability) => Object.values(capability)))
			expect(spy).not.toHaveBeenCalled();
		harness.view.onunload();
	});

	it("uses stored progress for waiting even when chart progress is hidden", () => {
		const harness = mount(
			{
				ganttDependencyFS: "note.depends",
				ganttProgress: "note.progress",
				ganttShowProgress: false,
			},
			{},
			{ "note.progress": new NumberValue(100) },
			{},
			[
				{
					path: "B.md",
					values: {
						"note.start": new DateValue("2026-01-02"),
						"note.depends": new LinkValue("A"),
					},
				},
			],
		);
		harness.refreshData();
		harness.view.onDataUpdated();
		const tasks = lastProps(harness).tasks as Array<Record<string, unknown>>;
		expect(
			(tasks.find((task) => task.id === "B.md")?.className as string | undefined) ?? "",
		).not.toContain("unimian-gantt-blocked");
		harness.view.onunload();
	});

	it("uses an observed Actual end to clear waiting with tracking on", () => {
		const harness = mount(
			{
				ganttDependencyFS: "note.depends",
				ganttTracking: true,
				ganttActualEnd: "note.actual_end",
			},
			{},
			{ "note.actual_end": new DateValue("2026-01-01") },
			{},
			[
				{
					path: "B.md",
					values: {
						"note.start": new DateValue("2026-01-02"),
						"note.depends": new LinkValue("A"),
					},
				},
			],
		);
		harness.refreshData();
		harness.view.onDataUpdated();
		const tasks = lastProps(harness).tasks as Array<Record<string, unknown>>;
		expect(
			(tasks.find((task) => task.id === "B.md")?.className as string | undefined) ?? "",
		).not.toContain("unimian-gantt-blocked");
		harness.view.onunload();
	});

	it("keeps waiting when tracking maps Actual end but no finish is observed", () => {
		const harness = mount(
			{
				ganttDependencyFS: "note.depends",
				ganttTracking: true,
				ganttActualEnd: "note.actual_end",
			},
			{},
			{},
			{},
			[
				{
					path: "B.md",
					values: {
						"note.start": new DateValue("2026-01-02"),
						"note.depends": new LinkValue("A"),
					},
				},
			],
		);
		const successor = (lastProps(harness).tasks as Array<Record<string, unknown>>).find(
			(task) => task.id === "B.md",
		)!;
		expect(successor.className).toContain("unimian-gantt-blocked");
		harness.view.onunload();
	});

	it("keeps FS editing while mixed SS, FF and SF links remain read-only", () => {
		const dependency = { setDependencies: vi.fn() };
		const fs = mount({ ganttReadOnly: false, ganttDependencyFS: "note.fs" }, { dependency });
		expect(lastProps(fs)).toMatchObject({ allowLinkCreate: true, allowLinkDelete: true });
		fs.view.onunload();
		const mixed = mount(
			{
				ganttReadOnly: false,
				ganttDependencyFS: "note.fs",
				ganttDependencySS: "note.ss",
				ganttDependencyFF: "note.ff",
				ganttDependencySF: "note.sf",
			},
			{ dependency },
		);
		expect(lastProps(mixed)).toMatchObject({ allowLinkCreate: false, allowLinkDelete: false });
		mixed.view.onunload();
	});

	it("keeps an undated phase link in checks and the inspector without a chart arrow or remove action", () => {
		const harness = mount(
			{
				ganttEnd: "note.end",
				ganttParent: "note.parent",
				ganttDependencyFS: "note.depends",
				ganttReadOnly: false,
			},
			{ dependency: { setDependencies: vi.fn() } },
			{
				"note.start": new DateValue("2026-03-01"),
				"note.end": new DateValue("2026-03-05"),
			},
			{},
			[
				{ path: "Phase.md", values: { "note.depends": new LinkValue("A") } },
				{
					path: "Child.md",
					values: {
						"note.start": new DateValue("2026-03-02"),
						"note.end": new DateValue("2026-03-05"),
						"note.parent": new LinkValue("Phase"),
					},
				},
			],
		);
		const tasks = lastProps(harness).tasks as Array<Record<string, unknown>>;
		const phase = tasks.find((task) => task.id === "Phase.md")!;
		expect(phase.className).toContain("unimian-gantt-conflict");
		expect(phase.dependencies).toBeUndefined();
		const renderDetail = lastProps(harness).renderDetail as (
			detail: GanttDetailRenderProps,
		) => ComponentChild;
		const detail = document.createElement("div");
		renderPreact(
			renderDetail({
				task: phase as never,
				scale: "month",
				update: vi.fn(),
				close: vi.fn(),
			} as GanttDetailRenderProps),
			detail,
		);
		expect(detail.querySelector(".unimian-gantt-detail__dependencies")?.textContent).toContain(
			"Starts 4 days too early",
		);
		expect(
			detail.querySelector<HTMLButtonElement>('[aria-label="Remove dependency A.md"]')?.disabled,
		).toBe(true);
		harness.view.onunload();
	});

	it("never calls an unchecked predecessor of finished work satisfied", () => {
		const harness = mount(
			{ ganttDependencyFS: "note.depends", ganttProgress: "note.progress" },
			{},
			{},
			{},
			[
				{
					path: "B.md",
					values: {
						"note.start": new DateValue("2026-01-02"),
						"note.progress": new NumberValue(100),
						"note.depends": new LinkValue("A"),
					},
				},
			],
		);
		const resolve = harness.view as unknown as {
			app: { metadataCache: { getFirstLinkpathDest(target: string): unknown } };
		};
		resolve.app.metadataCache.getFirstLinkpathDest = (target) => ({
			path: `${target}.md`,
			basename: target,
		});
		harness.filterEntries(["B.md"]);
		harness.refreshData();
		harness.view.onDataUpdated();
		const props = lastProps(harness);
		const detail = document.createElement("div");
		renderPreact(
			(props.renderDetail as (detail: GanttDetailRenderProps) => ComponentChild)({
				task: (props.tasks as unknown[])[0],
				scale: "month",
				update: vi.fn(),
				close: vi.fn(),
			} as GanttDetailRenderProps),
			detail,
		);
		const section = detail.querySelector(".unimian-gantt-detail__dependencies")?.textContent;
		expect(section).toContain("Not checked · outside this view");
		expect(section).not.toContain("Satisfied");
		harness.view.onunload();
	});

	it("reports deadline date conflicts without marking successors as waiting", () => {
		const harness = mount(
			{
				ganttEnd: "note.end",
				ganttDependencyFS: "note.depends",
				ganttProgress: "note.progress",
				ganttTracking: true,
				ganttMilestoneProperty: "note.kind",
				ganttMilestoneValue: "Deadline",
			},
			{},
			{
				"note.start": new DateValue("2026-03-05"),
				"note.end": new DateValue("2026-03-05"),
				"note.kind": new StringValue("Deadline"),
			},
			{},
			[
				{
					path: "B.md",
					values: {
						"note.start": new DateValue("2026-03-03"),
						"note.end": new DateValue("2026-03-04"),
						"note.depends": new LinkValue("A"),
					},
				},
			],
		);
		const successor = (lastProps(harness).tasks as Array<Record<string, unknown>>).find(
			(task) => task.id === "B.md",
		)!;
		expect(successor.className).toContain("unimian-gantt-conflict");
		expect((successor.className as string | undefined) ?? "").not.toContain(
			"unimian-gantt-blocked",
		);
		harness.view.onunload();
	});

	it("mounts a static, read-only chart", () => {
		const harness = mount();
		expect(harness.host.dataset.preactTree).toBeUndefined();
		expect(harness.host.querySelector('[data-preact-tree="mounted"]')).not.toBeNull();
		expect(lastProps(harness)).toMatchObject({
			theme: "light",
			readOnly: true,
			hierarchy: true,
			showTaskList: true,
		});
		expect(lastProps(harness).tasks).toHaveLength(1);
		harness.view.onunload();
	});

	it("repaints when the owning document switches theme", async () => {
		const harness = mount();
		const initialRenderCount = harness.renders.length;

		document.body.classList.add("theme-dark");
		await flush();

		expect(harness.renders.length).toBe(initialRenderCount + 1);
		expect(lastProps(harness).theme).toBe("dark");
		harness.view.onunload();
	});

	it("updates chart layout without rebuilding tasks", () => {
		const harness = mount();
		const firstTasks = lastProps(harness).tasks;
		const renderCount = harness.renders.length;
		harness.setConfig("ganttRowHeight", 64);
		harness.view.onDataUpdated();

		expect(harness.host.style.getPropertyValue("--gantt-row-height")).toBe("64px");
		expect(harness.renders).toHaveLength(renderCount + 1);
		expect(lastProps(harness).rowHeight).toBe(64);
		expect(lastProps(harness).tasks).toBe(firstTasks);
		harness.view.onunload();
	});

	it("unmounts the Preact tree and disconnects theme repainting on unload", async () => {
		const harness = mount();
		harness.view.onunload();
		const renderCountAfterUnload = harness.renders.length;

		expect(harness.renders.at(-1)).toBeNull();
		expect(harness.host.childElementCount).toBe(0);
		expect(harness.host.classList.contains("unimian-gantt")).toBe(false);

		document.body.classList.add("theme-dark");
		await flush();
		expect(harness.renders).toHaveLength(renderCountAfterUnload);
	});

	it("enables only configured, granted edits and keeps callbacks on the same chart instance", async () => {
		const updateRange = vi.fn().mockResolvedValue({ ok: true });
		const harness = mount({ ganttReadOnly: false }, { date: { updateRange } });
		const props = lastProps(harness);
		// Resize edits the end date, so it stays off until an End property is configured.
		expect(props).toMatchObject({
			readOnly: false,
			allowMove: true,
			allowResize: false,
			allowProgressChange: false,
			showProgressLabel: true,
			editProgressOnBar: false,
		});

		const tasks = props.tasks as Array<Record<string, unknown>>;
		(props.onTasksChange as (tasks: unknown[]) => void)([
			{ ...tasks[0]!, startDate: "2026-01-02" },
		]);
		await flush();

		expect(updateRange).toHaveBeenCalledWith("A.md", "note.start", "2026-01-02", undefined, null);
		// A successful echo is handled by the existing Preact component; no rollback repaint is issued.
		expect(harness.renders.at(-1)).toBeDefined();
		harness.view.onunload();
	});

	it("switches off edits that need a frontmatter field a formula cannot provide", () => {
		const mutations = {
			date: { updateRange: vi.fn() },
			property: { setProperty: vi.fn(), setProperties: vi.fn() },
			dependency: { setDependencies: vi.fn() },
			fileCreate: { createNote: vi.fn() },
		};
		const writable = mount(
			{
				ganttReadOnly: false,
				ganttEnd: "note.end",
				ganttProgress: "note.progress",
				ganttDependencyFS: "note.depends",
			},
			mutations,
		);
		expect(lastProps(writable)).toMatchObject({
			allowMove: true,
			allowResize: true,
			allowProgressChange: true,
			showProgressLabel: true,
			editProgressOnBar: true,
			allowLinkCreate: true,
			allowLinkDelete: true,
			allowTaskCreate: true,
		});
		writable.setConfig("ganttShowProgress", false);
		writable.view.onDataUpdated();
		expect(lastProps(writable)).toMatchObject({
			allowProgressChange: true,
			showProgressLabel: false,
			editProgressOnBar: false,
		});
		writable.view.onunload();

		const formulas = mount(
			{
				ganttReadOnly: false,
				ganttEnd: "formula.end",
				ganttProgress: "formula.progress",
				ganttDependencyFS: "formula.depends",
			},
			mutations,
		);
		expect(lastProps(formulas)).toMatchObject({
			allowMove: true,
			allowResize: false,
			allowProgressChange: false,
			showProgressLabel: true,
			editProgressOnBar: false,
			allowLinkCreate: false,
			allowLinkDelete: false,
			allowTaskCreate: true,
		});
		formulas.view.onunload();
	});

	it("enables resize once an End property is configured and a date grant exists", () => {
		const harness = mount(
			{ ganttReadOnly: false, ganttEnd: "note.end" },
			{ date: { updateRange: vi.fn() } },
		);
		expect(lastProps(harness)).toMatchObject({ allowMove: true, allowResize: true });
		harness.view.onunload();
	});

	it("formats Date tooltips as calendar dates without exposing the library UTC model", () => {
		const harness = mount({ ganttScale: "week" });
		const formats = lastProps(harness).formats as Record<string, { tooltip(date: Date): string }>;
		const date = new Date("2026-01-05T23:30:00Z");
		expect(formats.week?.tooltip(date)).toBe("2026-01-05");
		harness.view.onunload();
	});

	it("drives toolbar actions through the chart ref and persists scale changes", () => {
		const harness = mount(
			{ ganttReadOnly: false, ganttAllowTaskCreate: true },
			{ fileCreate: { createNote: vi.fn() } },
		);
		const select = harness.host.querySelector<HTMLSelectElement>('[aria-label="Time resolution"]')!;
		select.value = "week";
		select.dispatchEvent(new Event("change"));
		harness.host.querySelector<HTMLButtonElement>('[aria-label="Today"]')!.click();
		harness.host.querySelector<HTMLButtonElement>('[aria-label="Zoom to fit"]')!.click();
		harness.host.querySelector<HTMLButtonElement>('[aria-label="Add task"]')!.click();

		expect(harness.handle.setScale).toHaveBeenCalledWith("week");
		expect(harness.handle.scrollToToday).toHaveBeenCalledOnce();
		expect(harness.handle.zoomToFit).toHaveBeenCalledOnce();
		expect(harness.handle.addTask).toHaveBeenCalledOnce();
		expect(harness.configWrites).toContainEqual(["ganttScale", "week"]);
		harness.view.onunload();
	});

	it("tracks wheel scale and persists controlled collapse state across a remount", () => {
		const harness = mount();
		(lastProps(harness).onScaleChange as (scale: string) => void)("day");
		(lastProps(harness).onCollapsedChange as (ids: string[]) => void)(["Phase.md"]);

		expect(
			harness.host.querySelector<HTMLSelectElement>('[aria-label="Time resolution"]')?.value,
		).toBe("day");
		expect(harness.configWrites).toContainEqual(["ganttScale", "day"]);
		expect(harness.configWrites).toContainEqual(["ganttCollapsedIds", '["Phase.md"]']);
		harness.view.onunload();

		const reopened = mount({ ganttScale: "day", ganttCollapsedIds: '["Phase.md"]' });
		expect(lastProps(reopened)).toMatchObject({ defaultScale: "day", collapsedIds: ["Phase.md"] });
		expect(
			reopened.host.querySelector<HTMLSelectElement>('[aria-label="Time resolution"]')?.value,
		).toBe("day");
		reopened.view.onunload();
	});

	it("labels scales by visible resolution and shifts the UTC marker to local wall time", () => {
		const harness = mount({ ganttScale: "week" });
		const select = harness.host.querySelector<HTMLSelectElement>('[aria-label="Time resolution"]')!;
		expect([...select.options].map((option) => option.textContent)).toEqual([
			"Hours",
			"Days",
			"Weeks",
			"Months",
			"Quarters",
		]);
		expect(localTodayOffsetPx("week", -420)).toBe(21);
		expect(harness.host.style.getPropertyValue("--gantt-local-today-offset")).toBe(
			`${localTodayOffsetPx("week", new Date().getTimezoneOffset())}px`,
		);
		harness.view.onunload();
	});

	it("wires the custom detail renderer to ordered visible-property snapshots and note navigation", () => {
		const harness = mount(
			{
				ganttShowDetail: true,
				__order: ["note.owner"],
			},
			{},
			{ "note.owner": new StringValue("Parkis") },
		);
		const props = lastProps(harness);
		expect(props.renderDetail).toBeTypeOf("function");
		const update = vi.fn();
		const detail = (props.renderDetail as (value: unknown) => ComponentChild)({
			task: { ...(props.tasks as Array<Record<string, unknown>>)[0], name: "A" },
			scale: "week",
			update,
			close: vi.fn(),
		});
		const detailHost = document.createElement("div");
		renderPreact(detail, detailHost);
		expect(detailHost.querySelector(".unimian-gantt-detail__property-value")?.textContent).toBe(
			"Parkis",
		);
		(detailHost.querySelector(".unimian-gantt-detail__title") as HTMLButtonElement).click();
		expect(harness.openLinkText).toHaveBeenCalledWith("A.md", "", false);
		const rendersBeforePropertyChange = harness.renders.length;
		harness.setConfig("__order", []);
		harness.view.onDataUpdated();
		expect(harness.renders).toHaveLength(rendersBeforePropertyChange + 1);
		harness.view.onunload();
	});

	it("remounts the chart on a failed write, because the library ignores a re-passed identical array", async () => {
		const updateRange = vi
			.fn()
			.mockResolvedValue({ ok: false, reason: "error", message: "disk full" });
		const harness = mount({ ganttReadOnly: false }, { date: { updateRange } });
		const before = harness.renders.length;
		const firstKey = (harness.renders.at(-1) as VNode).key;
		const props = lastProps(harness);
		const tasks = props.tasks as Array<Record<string, unknown>>;

		(props.onTasksChange as (tasks: unknown[]) => void)([
			{ ...tasks[0]!, startDate: "2026-01-02" },
		]);
		await flush();

		expect(harness.renders.length).toBe(before + 1);
		const reverted = harness.renders.at(-1) as VNode;
		expect(reverted.key).not.toBe(firstKey);
		expect((reverted.props as Record<string, unknown>).tasks).toEqual(tasks);
		harness.view.onunload();
	});

	it("holds Bases re-renders while our own write lands, then renders once from the latest data", async () => {
		const updateRange = vi.fn().mockResolvedValue({ ok: true });
		const harness = mount({ ganttReadOnly: false }, { date: { updateRange } });
		const props = lastProps(harness);
		const tasks = props.tasks as Array<Record<string, unknown>>;

		(props.onTasksChange as (tasks: unknown[]) => void)([
			{ ...tasks[0]!, startDate: "2026-01-02" },
		]);
		await flush();
		const afterWrite = harness.renders.length;

		harness.refreshData();
		harness.view.onDataUpdated();
		harness.refreshData();
		harness.view.onDataUpdated();
		expect(harness.renders.length).toBe(afterWrite);

		// The view's timers belong to the happy-dom window, so wait out the real settle window.
		await new Promise((resolve) => setTimeout(resolve, 500));
		expect(harness.renders.length).toBe(afterWrite + 1);
		harness.view.onunload();
	});

	it("warns once when Start date and End date are mapped to the same property, instead of silently collapsing every task to one day", () => {
		notices.length = 0;
		const harness = mount({ ganttEnd: "note.start" });

		expect(notices).toEqual([
			'Gantt: Start date and End date are both mapped to "note.start". Every task will show as one day until End date points to a different property.',
		]);

		harness.view.onDataUpdated();
		expect(notices).toHaveLength(1);
		harness.view.onunload();
	});

	it("warns again if the same-property mistake is fixed and then reintroduced, but not on an unrelated config change in between", () => {
		notices.length = 0;
		const harness = mount({ ganttEnd: "note.start" });
		expect(notices).toHaveLength(1);

		harness.setConfig("ganttEnd", "note.end");
		harness.view.onDataUpdated();
		expect(notices).toHaveLength(1);

		harness.setConfig("ganttEnd", "note.start");
		harness.view.onDataUpdated();
		expect(notices).toHaveLength(2);
		harness.view.onunload();
	});

	it("does not warn when End date is left unmapped, the normal way to get single-day tasks", () => {
		notices.length = 0;
		const harness = mount();

		expect(notices).toEqual([]);
		harness.view.onunload();
	});
});

describe("Gantt schedule evidence editing (P1-T8)", () => {
	// Browsers fire both, and Preact listens to focusout once its compat layer is loaded.
	const leave = (input: HTMLInputElement) => {
		input.dispatchEvent(new FocusEvent("blur"));
		input.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
	};
	const editConfig = {
		ganttTracking: true,
		ganttReadOnly: false,
		ganttEditActual: true,
		ganttBaselineStart: "note.baseline_start",
		ganttBaselineEnd: "note.baseline_end",
		ganttActualStart: "note.actual_start",
		ganttActualEnd: "note.actual_end",
		ganttForecastEnd: "note.forecast_end",
	};
	const values = {
		"note.baseline_start": new DateValue("2026-03-02"),
		"note.baseline_end": new DateValue("2026-03-10"),
		"note.actual_start": new DateValue("2026-03-04"),
	};
	const detail = (harness: Harness) => {
		const host = document.createElement("div");
		const props = lastProps(harness);
		renderPreact(
			(props.renderDetail as (value: unknown) => ComponentChild)({
				task: (props.tasks as unknown[])[0],
				update: vi.fn(),
				close: vi.fn(),
			}),
			host,
		);
		return host;
	};

	it("writes a native actual bar edit as an inclusive range and rejects future dates", async () => {
		const updateRange = vi.fn().mockResolvedValue({ ok: true });
		const h = mount(
			editConfig,
			{ date: { updateRange } },
			{
				...values,
				"note.actual_end": new DateValue("2026-03-05"),
			},
		);
		const props = lastProps(h);
		expect(props.secondaryBars).toMatchObject({ "A.md": { editable: true } });
		const commit = props.onSecondaryBarChange as GanttSecondaryBarChange;
		commit("A.md", { startDate: "2026-03-05T00:00:00Z", endDate: "2026-03-07T00:00:00Z" });
		commit("A.md", { startDate: "2026-03-05T00:00:00Z", endDate: "9999-01-01T00:00:00Z" });
		await flush();
		expect(updateRange).toHaveBeenCalledExactlyOnceWith(
			"A.md",
			"note.actual_start",
			"2026-03-05",
			"note.actual_end",
			"2026-03-06",
		);
		h.view.onunload();
	});

	it("writes only the actual finish property through the schedule write path", async () => {
		const updateRange = vi.fn().mockResolvedValue({ ok: true });
		const setProperty = vi.fn().mockResolvedValue({ ok: true });
		const setProperties = vi.fn().mockResolvedValue({ ok: true });
		const h = mount(
			editConfig,
			{
				date: { updateRange },
				property: { setProperty, setProperties },
			},
			values,
		);
		const host = detail(h);
		const finish = host.querySelector<HTMLInputElement>('[aria-label="Actual finish"]')!;
		expect(finish.disabled).toBe(false);
		finish.value = "2026-03-05";
		finish.dispatchEvent(new Event("input", { bubbles: true }));
		leave(finish);
		await new Promise((resolve) => setTimeout(resolve, 0));
		expect(updateRange.mock.calls).toEqual([["A.md", "note.actual_end", "2026-03-05"]]);
		expect(setProperty).not.toHaveBeenCalled();
		expect(setProperties).not.toHaveBeenCalled();
		h.view.onunload();
	});

	it("writes a fixed-start milestone finish only through the schedule queue", async () => {
		const updateRange = vi.fn().mockResolvedValue({ ok: true });
		const h = mount(
			{
				ganttTracking: true,
				ganttReadOnly: false,
				ganttStart: "note.missing_start",
				ganttEnd: "note.end",
				ganttMilestoneProperty: "note.kind",
				ganttMilestoneEventValue: "Event",
			},
			{
				date: { updateRange },
				property: { setProperty: vi.fn(), setProperties: vi.fn() },
			},
			{
				"note.kind": new StringValue("Event"),
				"note.end": new DateValue("2026-03-12"),
			},
		);
		expect(updateRange).not.toHaveBeenCalled();
		const props = lastProps(h);
		expect(props.tasks).toMatchObject([
			{ startDate: "2026-03-12", endDate: "2026-03-13", allowResize: false },
		]);
		const update = vi.fn();
		const host = document.createElement("div");
		renderPreact(
			(props.renderDetail as (value: unknown) => ComponentChild)({
				task: (props.tasks as unknown[])[0],
				update,
				close: vi.fn(),
			}),
			host,
		);
		const finish = host.querySelector<HTMLInputElement>('[aria-label="Finish"]')!;
		expect(finish.disabled).toBe(false);
		expect(finish.parentElement?.classList.contains("unimian-gantt-detail__schedule-editor")).toBe(
			true,
		);
		finish.value = "2026-03-13";
		finish.dispatchEvent(new Event("input", { bubbles: true }));
		finish.dispatchEvent(new FocusEvent("blur"));
		finish.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
		await flush();
		expect(host.querySelector(".unimian-gantt-detail__schedule-error")?.textContent).toBeFalsy();
		expect(updateRange.mock.calls).toEqual([["A.md", "note.end", "2026-03-13"]]);
		expect(update).not.toHaveBeenCalled();
		h.view.onunload();
	});

	it("validates a later save against the earlier successful write before a Bases echo", async () => {
		const updateRange = vi.fn().mockResolvedValue({ ok: true });
		const h = mount(editConfig, { date: { updateRange } }, values);
		const host = detail(h);
		const finish = host.querySelector<HTMLInputElement>('[aria-label="Actual finish"]')!;
		expect(finish.disabled).toBe(false);
		finish.value = "2026-03-05";
		finish.dispatchEvent(new Event("input", { bubbles: true }));
		leave(finish);
		await new Promise((resolve) => setTimeout(resolve, 0));
		const start = host.querySelector<HTMLInputElement>('[aria-label="Actual start"]')!;
		expect(start.disabled).toBe(false);
		start.value = "2026-03-06";
		start.dispatchEvent(new Event("input", { bubbles: true }));
		leave(start);
		await new Promise((resolve) => setTimeout(resolve, 0));
		expect(updateRange.mock.calls).toEqual([["A.md", "note.actual_end", "2026-03-05"]]);
		expect(host.querySelector(".unimian-gantt-detail__schedule-error")?.textContent).toBe(
			"Actual finish must not be before actual start.",
		);
		h.view.onunload();
	});

	it("chains validation behind an unresolved write and does not issue a reversed second write", async () => {
		let finishWrite!: (result: { ok: true }) => void;
		const updateRange = vi
			.fn()
			.mockImplementationOnce(
				() =>
					new Promise<{ ok: true }>((resolve) => {
						finishWrite = resolve;
					}),
			)
			.mockResolvedValue({ ok: true });
		const h = mount(editConfig, { date: { updateRange } }, values);
		const host = detail(h);
		const finish = host.querySelector<HTMLInputElement>('[aria-label="Actual finish"]')!;
		finish.value = "2026-03-05";
		finish.dispatchEvent(new Event("input", { bubbles: true }));
		leave(finish);
		await Promise.resolve();
		const start = host.querySelector<HTMLInputElement>('[aria-label="Actual start"]')!;
		start.value = "2026-03-06";
		start.dispatchEvent(new Event("input", { bubbles: true }));
		leave(start);
		await new Promise((resolve) => setTimeout(resolve, 0));
		expect(updateRange).toHaveBeenCalledTimes(1);
		finishWrite({ ok: true });
		await new Promise((resolve) => setTimeout(resolve, 0));
		expect(updateRange).toHaveBeenCalledTimes(1);
		expect(host.querySelector(".unimian-gantt-detail__schedule-error")?.textContent).toBe(
			"Actual finish must not be before actual start.",
		);
		h.view.onunload();
	});

	it("does not advance evidence after a failed write", async () => {
		const updateRange = vi
			.fn()
			.mockResolvedValueOnce({ ok: false, reason: "error", message: "disk full" })
			.mockResolvedValue({ ok: true });
		const h = mount(editConfig, { date: { updateRange } }, values);
		const host = detail(h);
		const finish = host.querySelector<HTMLInputElement>('[aria-label="Actual finish"]')!;
		expect(finish.disabled).toBe(false);
		finish.value = "2026-03-05";
		finish.dispatchEvent(new Event("input", { bubbles: true }));
		leave(finish);
		await new Promise((resolve) => setTimeout(resolve, 0));
		expect(host.querySelector(".unimian-gantt-detail__schedule-error")?.textContent).toBe(
			"disk full",
		);
		expect(finish.value).toBe("");
		const start = host.querySelector<HTMLInputElement>('[aria-label="Actual start"]')!;
		start.value = "2026-03-06";
		start.dispatchEvent(new Event("input", { bubbles: true }));
		leave(start);
		await new Promise((resolve) => setTimeout(resolve, 0));
		expect(updateRange).toHaveBeenCalledTimes(2);
		expect(updateRange).toHaveBeenNthCalledWith(1, "A.md", "note.actual_end", "2026-03-05");
		expect(updateRange).toHaveBeenNthCalledWith(2, "A.md", "note.actual_start", "2026-03-06");
		h.view.onunload();
	});

	it("shows zoned and malformed evidence verbatim and disables those fields", () => {
		const h = mount(
			editConfig,
			{ date: { updateRange: vi.fn() } },
			{
				...values,
				"note.actual_end": new DateValue("2026-03-05T09:00Z"),
				"note.forecast_end": new StringValue("not-a-date"),
			},
		);
		const host = detail(h);
		const zoned = host.querySelector<HTMLInputElement>('[aria-label="Actual finish"]')!;
		const malformed = host.querySelector<HTMLInputElement>('[aria-label="Forecast finish"]')!;
		expect(zoned.value).toBe("2026-03-05T09:00Z");
		expect(zoned.disabled).toBe(true);
		expect(malformed.value).toBe("not-a-date");
		expect(malformed.disabled).toBe(true);
		h.view.onunload();
	});

	it("edits a time stored with zero seconds and explains a shared lock once", () => {
		const timed = { ...values, "note.actual_start": new DateValue("2026-03-04T09:15:00") };
		const h = mount(editConfig, { date: { updateRange: vi.fn() } }, timed);
		const start = detail(h).querySelector<HTMLInputElement>('[aria-label="Actual start"]')!;
		expect([start.value, start.disabled]).toEqual(["2026-03-04T09:15", false]);
		h.view.onunload();
		const locked = mount(
			{ ...editConfig, ganttEditActual: false },
			{ date: { updateRange: vi.fn() } },
			values,
		);
		const notes = detail(locked).querySelectorAll(".unimian-gantt-detail__schedule-reason");
		expect([...notes].map((note) => note.textContent)).toEqual([
			"Turn on Edit actual and forecast dates to edit this field.",
		]);
		locked.view.onunload();
	});

	it("uses stored precision, then the Obsidian property type, then Date", () => {
		const h = mount(
			{ ...editConfig, ganttCutoff: "" },
			{ date: { updateRange: vi.fn() } },
			{
				...values,
				"note.actual_start": new DateValue("2026-03-04T09:15"),
				"note.actual_end": null,
			},
			{ actual_end: "datetime" },
		);
		const host = detail(h);
		expect(host.querySelector('[aria-label="Actual start"]')?.getAttribute("type")).toBe(
			"datetime-local",
		);
		expect(host.querySelector('[aria-label="Actual finish"]')?.getAttribute("type")).toBe(
			"datetime-local",
		);
		expect(host.querySelector('[aria-label="Forecast finish"]')?.getAttribute("type")).toBe("date");
		h.view.onunload();
	});
});

it("refreshes nested tracking settings without a data echo and clears comparisons when disabled", () => {
	const harness = mount({ ganttTracking: true, ganttCutoff: "2026-01-05" });
	expect(harness.host.textContent).not.toContain("Schedule comparisons");
	expect(harness.host.querySelector(".unimian-schedule-legend")).toBeNull();
	const count = harness.renders.length;
	harness.setConfig("ganttCutoff", "2026-01-06");
	harness.view.onDataUpdated();
	expect(harness.renders.length).toBe(count + 1);
	harness.setConfig("ganttTracking", false);
	harness.view.onDataUpdated();
	expect(harness.host.textContent).not.toContain("Schedule comparisons");
	harness.view.onunload();
});

it("reserves a second lane only while actuals are visible and offers a plan-only toggle", () => {
	const h = mount({
		ganttTracking: true,
		ganttShowLegend: true,
		ganttTrackingLanguage: "id",
		ganttCutoff: "2026-12-26",
	});
	expect(lastProps(h).rowHeight).toBe(80);
	expect(lastProps(h).barHeight).toBe(26);
	const toggle = h.host.querySelector<HTMLButtonElement>(".unimian-schedule-legend button");
	expect(toggle?.textContent).toBe("Rencana vs Aktual");
	toggle?.click();
	expect(h.configWrites).toContainEqual(["ganttShowActual", false]);
	h.setConfig("ganttShowActual", false);
	h.view.onDataUpdated();
	expect(lastProps(h).rowHeight).toBe(40);
	h.setConfig("ganttTracking", false);
	h.view.onDataUpdated();
	expect(h.host.querySelector(".unimian-schedule-legend button")).toBeNull();
	h.view.onunload();
});

it("refreshes actual dates even when Bases reuses groups and file mtime", () => {
	const values = { "note.finish": new DateValue("2026-12-25") };
	const h = mount(
		{ ganttTracking: true, ganttActualEnd: "note.finish", ganttCutoff: "2026-12-26" },
		{},
		values,
	);
	const read = () => {
		const host = document.createElement("div");
		const detail = lastProps(h).renderDetail as (props: unknown) => ComponentChild;
		renderPreact(detail({ task: (lastProps(h).tasks as unknown[])[0] }), host);
		return host.textContent;
	};
	expect(read()).toContain("Actual end 2026-12-25");
	values["note.finish"] = new DateValue("2026-12-26");
	h.view.onDataUpdated();
	expect(read()).toContain("Actual end 2026-12-26");
	h.view.onunload();
});

it("keeps inspector section state for the view and passes only a fixed Status date", () => {
	const h = mount({
		ganttShowDetail: true,
		ganttTracking: true,
		ganttCutoff: "2026-01-05",
		ganttBaselineEnd: "note.baseline",
	});
	const renderDetail = () => {
		const detailHost = document.createElement("div");
		renderPreact(
			(lastProps(h).renderDetail as (value: unknown) => ComponentChild)({
				task: (lastProps(h).tasks as unknown[])[0],
				update: vi.fn(),
				close: vi.fn(),
			}),
			detailHost,
		);
		return detailHost;
	};
	const first = renderDetail();
	expect(first.querySelector(".unimian-gantt-detail__summary")?.textContent).toContain(
		"Status date · 2026-01-05",
	);
	const performance = first.querySelector<HTMLDetailsElement>("details")!;
	performance.open = true;
	performance.dispatchEvent(new Event("toggle"));

	h.setConfig("ganttCutoff", "");
	h.view.onDataUpdated();
	const refreshed = renderDetail();
	expect(refreshed.querySelector(".unimian-gantt-detail__summary")?.textContent).not.toContain(
		"Status date",
	);
	expect(refreshed.querySelector<HTMLDetailsElement>("details")?.open).toBe(true);
	h.view.onunload();
});

it("shows comparisons on hover and keyboard focus without a separate tree", () => {
	const config = {
		ganttTracking: true,
		ganttCutoff: "2026-12-26",
		ganttBaselineEnd: "note.baseline",
		ganttComparison: "baseline",
		ganttActualEnd: "note.finish",
	};
	const values = {
		"note.baseline": new DateValue("2026-11-30"),
		"note.finish": new DateValue("2026-12-26"),
	};
	const h = mount(config, {}, values);
	const bar = document.createElement("div");
	bar.className = "gantt-task-bar";
	bar.dataset.taskId = "A.md";
	h.host.appendChild(bar);
	bar.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
	const tooltip = h.host.querySelector("[role=tooltip]")?.textContent;
	expect(tooltip).toContain("Late finish");
	expect(tooltip).toContain("+26d");
	bar.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
	expect(h.host.querySelector("[role=tooltip]")).toBeNull();
	bar.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
	expect(h.host.querySelector("[role=tooltip]")).not.toBeNull();
	h.view.onunload();
	expect(h.host.querySelector("[role=tooltip]")).toBeNull();

	const hover = (overrides: Record<string, unknown>, data: Record<string, DateValue> = values) => {
		const mounted = mount({ ...config, ...overrides }, {}, data);
		const target = document.createElement("div");
		target.className = "gantt-task-bar";
		target.dataset.taskId = "A.md";
		mounted.host.appendChild(target);
		target.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
		const text = mounted.host.querySelector("[role=tooltip]")?.textContent ?? "";
		mounted.view.onunload();
		return text;
	};
	const indonesian = hover({ ganttTrackingLanguage: "id" });
	expect(indonesian).toContain("Late finish");
	expect(indonesian).toContain("+26 hari");
	const noBaseline = hover(
		{ ganttBaselineEnd: undefined },
		{ "note.finish": new DateValue("2026-12-26") },
	);
	expect(noBaseline).toContain("No baseline");
	const hidden = hover({ ganttShowPerformance: false });
	expect(hidden).toContain("+26d");
	expect(hidden).not.toContain("Late finish");
});
