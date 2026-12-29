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
	TFile,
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
	frontmatterByPath: Record<string, Record<string, unknown>> = {},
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
			const ref = (node as VNode<{ ref?: (value: GanttHandle | null) => void }>).props.ref;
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
			file: Object.assign(new TFile(path), {
				extension: "md",
				parent: null,
				stat: { ctime: 1, mtime: 2 },
			}),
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
			getFirstLinkpathDest: (target: string, sourcePath = "") => {
				const raw = target.replace(/^\[\[|\]\]$/g, "").split("|")[0]!;
				const withExtension = raw.endsWith(".md") ? raw : `${raw}.md`;
				const folder = sourcePath.includes("/")
					? sourcePath.slice(0, sourcePath.lastIndexOf("/") + 1)
					: "";
				const relative = raw.startsWith("/") ? raw.slice(1) : `${folder}${withExtension}`;
				return (
					entries.find(
						(item) =>
							item.file.path === raw ||
							item.file.path === withExtension ||
							item.file.path === relative,
					)?.file ?? null
				);
			},
			getFileCache: (file: { path: string }) =>
				frontmatterByPath[file.path] ? { frontmatter: frontmatterByPath[file.path] } : null,
		},
		vault: {
			getAbstractFileByPath: (path: string) =>
				entries.find((item) => item.file.path === path)?.file ?? null,
		},
		fileManager: {
			generateMarkdownLink: (file: { basename: string }) => `[[${file.basename}]]`,
		},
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
	it("saves FS without a menu in an FS-only view and refuses another type", async () => {
		const dependency = { setDependencies: vi.fn().mockResolvedValue({ ok: true }) };
		const harness = mount(
			{ ganttDependencyFS: "note.depends", ganttReadOnly: false },
			{ dependency },
			{},
			{},
			[{ path: "B.md", values: { "note.start": new DateValue("2026-01-02") } }],
		);
		const pair = { predecessorId: "A.md", successorId: "B.md", type: "FS" };
		const create = lastProps(harness).onDependencyCreate as (value: typeof pair) => boolean;
		expect(create(pair)).toBe(false);
		await flush();
		expect(dependency.setDependencies.mock.calls).toEqual([["B.md", "note.depends", ["[[A]]"]]]);
		expect(create({ ...pair, type: "SS" })).toBe(false);
		expect(harness.host.querySelector(".unimian-gantt-link-menu")).toBeNull();
		expect(notices.at(-1)).toContain("FS");
		harness.view.onunload();
	});

	it("queues a second link while the first write and its refresh are still pending", async () => {
		let finish!: (result: { ok: true }) => void;
		const dependency = {
			setDependencies: vi
				.fn()
				.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)))
				.mockResolvedValue({ ok: true }),
		};
		const harness = mount(
			{ ganttDependencyFS: "note.depends", ganttReadOnly: false },
			{ dependency },
			{},
			{},
			[
				{ path: "B.md", values: { "note.start": new DateValue("2026-01-02") } },
				{ path: "C.md", values: { "note.start": new DateValue("2026-01-03") } },
			],
		);
		const create = lastProps(harness).onDependencyCreate as (value: object) => boolean;
		create({ predecessorId: "A.md", successorId: "B.md", type: "FS" });
		await flush();
		harness.refreshData();
		harness.view.onDataUpdated();
		const before = notices.length;
		create({ predecessorId: "C.md", successorId: "B.md", type: "FS" });
		finish({ ok: true });
		await flush();
		expect(dependency.setDependencies.mock.calls.map(([, , value]) => value)).toEqual([
			["[[A]]"],
			["[[A]]", "[[C]]"],
		]);
		expect(notices).toHaveLength(before);
		harness.view.onunload();
	});

	it("saves the only mapped non-FS type through changeLink without opening a menu", async () => {
		const dependency = { setDependencies: vi.fn().mockResolvedValue({ ok: true }) };
		const harness = mount(
			{ ganttDependencySS: "note.depends_ss", ganttReadOnly: false },
			{ dependency },
			{},
			{},
			[{ path: "B.md", values: { "note.start": new DateValue("2026-01-02") } }],
		);
		const props = lastProps(harness);
		const pair = { predecessorId: "A.md", successorId: "B.md", type: "SS" };
		expect((props.onDependencyCreate as (value: typeof pair) => boolean)(pair)).toBe(false);
		await flush();
		expect(dependency.setDependencies).toHaveBeenCalledWith("B.md", "note.depends_ss", ["[[A]]"]);
		expect(harness.host.querySelector(".unimian-gantt-link-menu")).toBeNull();
		expect(
			(props.onDependencyCreate as (value: typeof pair) => boolean)({ ...pair, type: "FF" }),
		).toBe(false);
		expect(notices.at(-1)).toContain("SS");
		harness.view.onunload();
	});

	it("opens all relation choices for a multi-type create and preselects only a writable implied type", () => {
		const harness = mount(
			{
				ganttDependencyFS: "note.depends",
				ganttDependencySS: "note.depends_ss",
				ganttReadOnly: false,
			},
			{ dependency: { setDependencies: vi.fn().mockResolvedValue({ ok: true }) } },
		);
		const props = lastProps(harness);
		expect(
			(
				props.onDependencyCreate as (value: {
					predecessorId: string;
					successorId: string;
					type: "SS";
				}) => boolean
			)({ predecessorId: "A.md", successorId: "B.md", type: "SS" }),
		).toBe(false);
		const menu = harness.host.querySelector(".unimian-gantt-link-menu")!;
		expect(
			[...menu.querySelectorAll<HTMLInputElement>('input[type="radio"]')].map(
				(radio) => radio.value,
			),
		).toEqual(["FS", "SS", "FF", "SF"]);
		expect(menu.textContent).toContain("starts after the predecessor starts");
		expect(menu.querySelector("h2")?.textContent).toMatch(/^A → B/);
		expect(menu.textContent).toContain("note.depends_ss");
		expect(menu.querySelector<HTMLInputElement>('input[value="SS"]')?.checked).toBe(true);
		harness.view.onunload();
	});

	it("disables formula and shared relation choices with an explanation", () => {
		const dependency = { setDependencies: vi.fn().mockResolvedValue({ ok: true }) };
		const harness = mount(
			{
				ganttDependencyFS: "note.depends",
				ganttDependencySS: "note.shared",
				ganttDependencyFF: "note.shared",
				ganttDependencySF: "formula.depends_sf",
				ganttReadOnly: false,
			},
			{ dependency },
		);
		(
			lastProps(harness).onDependencyCreate as (value: {
				predecessorId: string;
				successorId: string;
				type: "SS";
			}) => boolean
		)({ predecessorId: "A.md", successorId: "B.md", type: "SS" });
		const menu = harness.host.querySelector(".unimian-gantt-link-menu")!;
		expect(menu.querySelector<HTMLInputElement>('input[value="SS"]')?.disabled).toBe(true);
		expect(menu.querySelector<HTMLInputElement>('input[value="FF"]')?.disabled).toBe(true);
		expect(menu.querySelector<HTMLInputElement>('input[value="SF"]')?.disabled).toBe(true);
		expect(
			[...menu.querySelectorAll<HTMLInputElement>('input[type="radio"]')].some(
				(radio) => radio.checked,
			),
		).toBe(false);
		expect(menu.textContent).toContain("This property cannot be written.");
		expect(menu.textContent).toContain("Another relation type uses the same property.");
		expect(menu.querySelector<HTMLButtonElement>(".unimian-gantt-link-menu__save")?.disabled).toBe(
			true,
		);
		harness.view.onunload();
		expect(dependency.setDependencies).not.toHaveBeenCalled();
	});

	it("disables unmapped relation choices with a reason", () => {
		const harness = mount(
			{
				ganttDependencyFS: "note.depends",
				ganttDependencySS: "note.depends_ss",
				ganttReadOnly: false,
			},
			{ dependency: { setDependencies: vi.fn().mockResolvedValue({ ok: true }) } },
		);
		(
			lastProps(harness).onDependencyCreate as (value: {
				predecessorId: string;
				successorId: string;
				type: "SS";
			}) => boolean
		)({ predecessorId: "A.md", successorId: "B.md", type: "SS" });
		const menu = harness.host.querySelector(".unimian-gantt-link-menu")!;
		expect(menu.querySelector<HTMLInputElement>('input[value="FF"]')?.disabled).toBe(true);
		expect(menu.textContent).toContain("No property is mapped for this type");
		harness.view.onunload();
	});

	it("removes a single multi-view arrow relation directly, using stored relation types", async () => {
		const dependency = { setDependencies: vi.fn().mockResolvedValue({ ok: true }) };
		const harness = mount(
			{
				ganttDependencyFS: "note.depends",
				ganttDependencySS: "note.depends_ss",
				ganttReadOnly: false,
			},
			{ dependency },
			{},
			{},
			[
				{
					path: "B.md",
					values: {
						"note.start": new DateValue("2026-01-02"),
						"note.depends_ss": new LinkValue("A"),
					},
				},
			],
		);
		const props = lastProps(harness);
		expect(
			(
				props.onDependencyDelete as (value: {
					predecessorId: string;
					successorId: string;
					type: "FS";
				}) => boolean
			)({ predecessorId: "A.md", successorId: "B.md", type: "FS" }),
		).toBe(false);
		await flush();
		expect(dependency.setDependencies).toHaveBeenCalledWith("B.md", "note.depends_ss", "");
		expect(harness.host.querySelector(".unimian-gantt-link-menu")).toBeNull();
		harness.view.onunload();
	});

	it("offers only existing multi-relations for arrow deletion without preselecting the chart type", () => {
		const harness = mount(
			{
				ganttDependencyFS: "note.depends",
				ganttDependencySS: "note.depends_ss",
				ganttReadOnly: false,
			},
			{ dependency: { setDependencies: vi.fn().mockResolvedValue({ ok: true }) } },
			{},
			{},
			[
				{
					path: "B.md",
					values: {
						"note.start": new DateValue("2026-01-02"),
						"note.depends": new LinkValue("A"),
						"note.depends_ss": new LinkValue("A"),
					},
				},
			],
		);
		const props = lastProps(harness);
		(
			props.onDependencyDelete as (value: {
				predecessorId: string;
				successorId: string;
				type: "FS";
			}) => boolean
		)({ predecessorId: "A.md", successorId: "B.md", type: "FS" });
		const menu = harness.host.querySelector(".unimian-gantt-link-menu")!;
		expect(menu.querySelector<HTMLInputElement>('input[value="FS"]')?.checked).toBe(false);
		expect(menu.querySelector<HTMLInputElement>('input[value="SS"]')?.checked).toBe(false);
		expect(menu.querySelector<HTMLInputElement>('input[value="FF"]')?.disabled).toBe(true);
		harness.view.onunload();
	});

	it("cancels relation menus on Escape and unload without writing", async () => {
		const dependency = { setDependencies: vi.fn().mockResolvedValue({ ok: true }) };
		const harness = mount(
			{
				ganttDependencyFS: "note.depends",
				ganttDependencySS: "note.depends_ss",
				ganttReadOnly: false,
			},
			{ dependency },
		);
		const props = lastProps(harness);
		(
			props.onDependencyCreate as (value: {
				predecessorId: string;
				successorId: string;
				type: "SS";
			}) => boolean
		)({ predecessorId: "A.md", successorId: "B.md", type: "SS" });
		harness.host
			.querySelector(".unimian-gantt-link-menu")!
			.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
		await flush();
		(
			props.onDependencyCreate as (value: {
				predecessorId: string;
				successorId: string;
				type: "SS";
			}) => boolean
		)({ predecessorId: "A.md", successorId: "B.md", type: "SS" });
		harness.view.onunload();
		await flush();
		expect(dependency.setDependencies).not.toHaveBeenCalled();
	});

	it("closes a previous relation menu when another opens and cancels on outside click", async () => {
		const dependency = { setDependencies: vi.fn().mockResolvedValue({ ok: true }) };
		const harness = mount(
			{
				ganttDependencyFS: "note.depends",
				ganttDependencySS: "note.depends_ss",
				ganttReadOnly: false,
			},
			{ dependency },
		);
		const create = lastProps(harness).onDependencyCreate as (value: {
			predecessorId: string;
			successorId: string;
			type: "SS";
		}) => boolean;
		create({ predecessorId: "A.md", successorId: "B.md", type: "SS" });
		const oldMenu = harness.host.querySelector(".unimian-gantt-link-menu")!;
		create({ predecessorId: "A.md", successorId: "B.md", type: "SS" });
		expect(oldMenu.isConnected).toBe(false);
		document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
		await flush();
		expect(dependency.setDependencies).not.toHaveBeenCalled();
		harness.view.onunload();
	});

	it("uses fresh read-only state after a relation menu opens", async () => {
		const dependency = { setDependencies: vi.fn().mockResolvedValue({ ok: true }) };
		const harness = mount(
			{
				ganttDependencyFS: "note.depends",
				ganttDependencySS: "note.depends_ss",
				ganttReadOnly: false,
			},
			{ dependency },
			{},
			{},
			[
				{ path: "B.md", values: { "note.start": new DateValue("2026-01-02") } },
				{ path: "C.md", values: { "note.start": new DateValue("2026-01-03") } },
			],
		);
		const props = lastProps(harness);
		(
			props.onDependencyCreate as (value: {
				predecessorId: string;
				successorId: string;
				type: "SS";
			}) => boolean
		)({ predecessorId: "A.md", successorId: "B.md", type: "SS" });
		harness.setConfig("ganttReadOnly", true);
		harness.refreshData();
		harness.view.onDataUpdated();
		const save = harness.host.querySelector<HTMLButtonElement>(".unimian-gantt-link-menu__save")!;
		const ss = harness.host.querySelector<HTMLInputElement>(
			'.unimian-gantt-link-menu input[value="SS"]',
		)!;
		ss.checked = true;
		ss.dispatchEvent(new Event("change", { bubbles: true }));
		save.click();
		await flush();
		expect(dependency.setDependencies).not.toHaveBeenCalled();
		expect(notices.at(-1)).toContain("does not allow");
		harness.view.onunload();
	});

	it("refuses a selected relation when refresh removes its successor or mapping", async () => {
		for (const stale of ["successor", "mapping"] as const) {
			const dependency = { setDependencies: vi.fn().mockResolvedValue({ ok: true }) };
			const harness = mount(
				{
					ganttDependencyFS: "note.depends",
					ganttDependencySS: "note.depends_ss",
					ganttReadOnly: false,
				},
				{ dependency },
				{},
				{},
				[{ path: "B.md", values: { "note.start": new DateValue("2026-01-02") } }],
			);
			(
				lastProps(harness).onDependencyCreate as (value: {
					predecessorId: string;
					successorId: string;
					type: "SS";
				}) => boolean
			)({ predecessorId: "A.md", successorId: "B.md", type: "SS" });
			if (stale === "successor") harness.filterEntries(["A.md"]);
			else harness.setConfig("ganttDependencySS", null);
			harness.refreshData();
			harness.view.onDataUpdated();
			const ss = harness.host.querySelector<HTMLInputElement>(
				'.unimian-gantt-link-menu input[value="SS"]',
			)!;
			ss.checked = true;
			ss.dispatchEvent(new Event("change", { bubbles: true }));
			harness.host.querySelector<HTMLButtonElement>(".unimian-gantt-link-menu__save")!.click();
			await flush();
			expect(dependency.setDependencies).not.toHaveBeenCalled();
			harness.view.onunload();
		}
	});

	it("writes only the selected successor relation property and no dates", async () => {
		const dependency = { setDependencies: vi.fn().mockResolvedValue({ ok: true }) };
		const date = { updateRange: vi.fn(), updateExactDate: vi.fn() };
		const harness = mount(
			{
				ganttStart: "note.start",
				ganttDependencyFS: "note.depends",
				ganttDependencySS: "note.depends_ss",
				ganttReadOnly: false,
			},
			{ dependency, date },
			{},
			{},
			[{ path: "B.md", values: { "note.start": new DateValue("2026-01-02") } }],
		);
		const props = lastProps(harness);
		(
			props.onDependencyCreate as (value: {
				predecessorId: string;
				successorId: string;
				type: "SS";
			}) => boolean
		)({ predecessorId: "A.md", successorId: "B.md", type: "SS" });
		const ss = harness.host.querySelector<HTMLInputElement>(
			'.unimian-gantt-link-menu input[value="SS"]',
		)!;
		ss.checked = true;
		ss.dispatchEvent(new Event("change", { bubbles: true }));
		harness.host.querySelector<HTMLButtonElement>(".unimian-gantt-link-menu__save")!.click();
		await flush();
		expect(dependency.setDependencies).toHaveBeenCalledTimes(1);
		expect(dependency.setDependencies).toHaveBeenCalledWith("B.md", "note.depends_ss", ["[[A]]"]);
		expect(date.updateRange).not.toHaveBeenCalled();
		harness.view.onunload();
	});

	it("preserves aliases and unresolved sibling links from frontmatter when removing one relation", async () => {
		const dependency = { setDependencies: vi.fn().mockResolvedValue({ ok: true }) };
		const harness = mount(
			{
				ganttDependencySS: "note.depends_ss",
				ganttReadOnly: false,
			},
			{ dependency },
			{},
			{},
			[
				{
					path: "B.md",
					values: {
						"note.start": new DateValue("2026-01-02"),
						"note.depends_ss": new StringValue(
							"[[A|Alpha]], [[Missing|Unresolved]], [[Sibling|Other label]]",
						),
					},
				},
				{ path: "Sibling.md", values: { "note.start": new DateValue("2026-01-03") } },
			],
			{
				"B.md": {
					depends_ss: "[[A|Alpha]], [[Missing|Unresolved]], [[Sibling|Other label]]",
				},
			},
		);
		const props = lastProps(harness);
		(
			props.onDependencyDelete as (value: {
				predecessorId: string;
				successorId: string;
				type: "SS";
			}) => boolean
		)({ predecessorId: "A.md", successorId: "B.md", type: "SS" });
		await flush();
		expect(dependency.setDependencies).toHaveBeenCalledWith(
			"B.md",
			"note.depends_ss",
			"[[Missing|Unresolved]], [[Sibling|Other label]]",
		);
		harness.view.onunload();
	});

	it("preserves relation order and list storage from frontmatter", async () => {
		const dependency = { setDependencies: vi.fn().mockResolvedValue({ ok: true }) };
		const harness = mount(
			{ ganttDependencySS: "note.depends_ss", ganttReadOnly: false },
			{ dependency },
			{},
			{},
			[
				{
					path: "B.md",
					values: {
						"note.start": new DateValue("2026-01-02"),
						"note.depends_ss": new StringValue("[[A|Alpha]], [[C|Charlie]]"),
					},
				},
			],
			{ "B.md": { depends_ss: ["[[A|Alpha]]", "[[C|Charlie]]"] } },
		);
		(
			lastProps(harness).onDependencyDelete as (value: {
				predecessorId: string;
				successorId: string;
				type: "SS";
			}) => boolean
		)({ predecessorId: "A.md", successorId: "B.md", type: "SS" });
		await flush();
		expect(dependency.setDependencies).toHaveBeenCalledWith("B.md", "note.depends_ss", [
			"[[C|Charlie]]",
		]);
		harness.view.onunload();
	});

	it("uses present null and empty frontmatter values instead of normalized Bases links", async () => {
		const write = async (stored: null | "", expected: unknown, propertyType?: string) => {
			const dependency = { setDependencies: vi.fn().mockResolvedValue({ ok: true }) };
			const harness = mount(
				{ ganttDependencySS: "note.depends_ss", ganttReadOnly: false },
				{ dependency },
				{},
				propertyType ? { depends_ss: propertyType } : {},
				[
					{
						path: "B.md",
						values: {
							"note.start": new DateValue("2026-01-02"),
							"note.depends_ss": new LinkValue("Unrelated"),
						},
					},
				],
				{ "B.md": { depends_ss: stored } },
			);
			(
				lastProps(harness).onDependencyCreate as (value: {
					predecessorId: string;
					successorId: string;
					type: "SS";
				}) => boolean
			)({ predecessorId: "A.md", successorId: "B.md", type: "SS" });
			await flush();
			expect(dependency.setDependencies).toHaveBeenCalledWith("B.md", "note.depends_ss", expected);
			harness.view.onunload();
		};
		await write(null, ["[[A]]"]);
		await write("", "[[A]]", "text");
	});

	it("resolves identical relation text relative to each successor note", async () => {
		const dependency = { setDependencies: vi.fn().mockResolvedValue({ ok: true }) };
		const harness = mount(
			{ ganttDependencySS: "note.depends_ss", ganttReadOnly: false },
			{ dependency },
			{},
			{},
			[
				{
					path: "Folder1/Successor.md",
					values: {
						"note.start": new DateValue("2026-01-02"),
						"note.depends_ss": new LinkValue("same"),
					},
				},
				{
					path: "Folder2/Successor.md",
					values: {
						"note.start": new DateValue("2026-01-03"),
						"note.depends_ss": new LinkValue("same"),
					},
				},
				{ path: "Folder1/same.md", values: { "note.start": new DateValue("2026-01-01") } },
				{ path: "Folder2/same.md", values: { "note.start": new DateValue("2026-01-01") } },
			],
			{
				"Folder1/Successor.md": { depends_ss: "[[same]]" },
				"Folder2/Successor.md": { depends_ss: "[[same]]" },
			},
		);
		const remove = lastProps(harness).onDependencyDelete as (value: {
			predecessorId: string;
			successorId: string;
			type: "SS";
		}) => boolean;
		remove({
			predecessorId: "Folder1/same.md",
			successorId: "Folder1/Successor.md",
			type: "SS",
		});
		remove({
			predecessorId: "Folder2/same.md",
			successorId: "Folder2/Successor.md",
			type: "SS",
		});
		await flush();
		expect(dependency.setDependencies.mock.calls.map(([path]) => path)).toEqual([
			"Folder1/Successor.md",
			"Folder2/Successor.md",
		]);
		harness.view.onunload();
	});

	it("keeps mixed FS writes ordered after a typed relation before Bases echoes", async () => {
		const dependency = { setDependencies: vi.fn().mockResolvedValue({ ok: true }) };
		const harness = mount(
			{
				ganttDependencyFS: "note.depends",
				ganttDependencySS: "note.depends_ss",
				ganttReadOnly: false,
			},
			{ dependency },
			{},
			{},
			[
				{ path: "B.md", values: { "note.start": new DateValue("2026-01-02") } },
				{ path: "C.md", values: { "note.start": new DateValue("2026-01-03") } },
			],
		);
		const create = lastProps(harness).onDependencyCreate as (value: {
			predecessorId: string;
			successorId: string;
			type: "FS" | "SS";
		}) => boolean;
		create({ predecessorId: "A.md", successorId: "B.md", type: "SS" });
		const ss = harness.host.querySelector<HTMLInputElement>(
			'.unimian-gantt-link-menu input[value="SS"]',
		)!;
		ss.checked = true;
		ss.dispatchEvent(new Event("change", { bubbles: true }));
		harness.host.querySelector<HTMLButtonElement>(".unimian-gantt-link-menu__save")!.click();
		await flush();
		create({ predecessorId: "A.md", successorId: "B.md", type: "FS" });
		const fs = harness.host.querySelector<HTMLInputElement>(
			'.unimian-gantt-link-menu input[value="FS"]',
		)!;
		fs.checked = true;
		fs.dispatchEvent(new Event("change", { bubbles: true }));
		harness.host.querySelector<HTMLButtonElement>(".unimian-gantt-link-menu__save")!.click();
		await flush();
		create({ predecessorId: "C.md", successorId: "B.md", type: "FS" });
		const nextFs = harness.host.querySelector<HTMLInputElement>(
			'.unimian-gantt-link-menu input[value="FS"]',
		)!;
		nextFs.checked = true;
		nextFs.dispatchEvent(new Event("change", { bubbles: true }));
		harness.host.querySelector<HTMLButtonElement>(".unimian-gantt-link-menu__save")!.click();
		await flush();
		expect(dependency.setDependencies.mock.calls.map(([, property]) => property)).toEqual([
			"note.depends_ss",
			"note.depends",
			"note.depends",
		]);
		expect(dependency.setDependencies.mock.calls[2]?.[2]).toEqual(["[[A]]", "[[C]]"]);
		harness.view.onunload();
	});

	it("places the relation menu at the last pointer position in the chart window", () => {
		const harness = mount(
			{
				ganttDependencyFS: "note.depends",
				ganttDependencySS: "note.depends_ss",
				ganttReadOnly: false,
			},
			{ dependency: { setDependencies: vi.fn().mockResolvedValue({ ok: true }) } },
		);
		const chart = harness.host.querySelector(".unimian-gantt-chart")!;
		Object.defineProperties(harness.host, {
			clientWidth: { configurable: true, value: 500 },
			clientHeight: { configurable: true, value: 500 },
		});
		vi.spyOn(harness.host, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 500, 500));
		chart.dispatchEvent(new MouseEvent("pointermove", { clientX: 123, clientY: 89 }));
		(
			lastProps(harness).onDependencyCreate as (value: {
				predecessorId: string;
				successorId: string;
				type: "SS";
			}) => boolean
		)({ predecessorId: "A.md", successorId: "B.md", type: "SS" });
		const menu = harness.host.querySelector<HTMLElement>(".unimian-gantt-link-menu")!;
		expect(menu.style.left).toBe("123px");
		expect(menu.style.top).toBe("89px");
		harness.view.onunload();
	});

	it("anchors a relation menu to the successor bar when no pointer position exists", () => {
		const harness = mount(
			{
				ganttDependencyFS: "note.depends",
				ganttDependencySS: "note.depends_ss",
				ganttReadOnly: false,
			},
			{ dependency: { setDependencies: vi.fn().mockResolvedValue({ ok: true }) } },
		);
		Object.defineProperties(harness.host, {
			clientWidth: { configurable: true, value: 500 },
			clientHeight: { configurable: true, value: 500 },
		});
		vi.spyOn(harness.host, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 500, 500));
		const chart = harness.host.querySelector(".unimian-gantt-chart")!;
		const bar = document.createElement("div");
		bar.className = "gantt-task-bar";
		bar.dataset.taskId = "B.md";
		vi.spyOn(bar, "getBoundingClientRect").mockReturnValue(new DOMRect(200, 120, 80, 20));
		chart.append(bar);
		(
			lastProps(harness).onDependencyCreate as (value: {
				predecessorId: string;
				successorId: string;
				type: "SS";
			}) => boolean
		)({ predecessorId: "A.md", successorId: "B.md", type: "SS" });
		const menu = harness.host.querySelector<HTMLElement>(".unimian-gantt-link-menu")!;
		expect(menu.style.left).toBe("240px");
		expect(menu.style.top).toBe("130px");
		const { relations } = harness.view as unknown as { relations: { pointer: unknown } };
		harness.view.onunload();
		chart.dispatchEvent(new MouseEvent("pointermove", { clientX: 99, clientY: 99 }));
		expect(relations.pointer).toBeNull();
	});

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

	it("enables mapped relation edits in mixed views while preserving FS-only permissions", () => {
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
		expect(lastProps(mixed)).toMatchObject({ allowLinkCreate: true, allowLinkDelete: true });
		mixed.view.onunload();
	});

	/** A.md 2–6 Mar leads into B.md 9–12 Mar; `moveA` drags A to finish on 10 Mar. */
	function mountShift(
		b: Record<string, Value | null> = {},
		config: Record<string, unknown> = {},
		more: Array<{ path: string; values: Record<string, Value | null> }> = [],
	) {
		const updateRange = vi.fn().mockResolvedValue({ ok: true });
		const values: Record<string, Value | null> = {
			"note.start": new DateValue("2026-03-09"),
			"note.end": new DateValue("2026-03-12"),
			"note.depends": new LinkValue("A"),
			...b,
		};
		const harness = mount(
			{
				ganttReadOnly: false,
				ganttStart: "note.start",
				ganttEnd: "note.end",
				ganttProgress: "note.progress",
				ganttDependencyFS: "note.depends",
				ganttDependencyShift: "overlap",
				...config,
			},
			{ date: { updateRange } },
			{ "note.start": new DateValue("2026-03-02"), "note.end": new DateValue("2026-03-06") },
			{},
			[{ path: "B.md", values }, ...more],
		);
		const moveA = async (days = 0) => {
			const props = lastProps(harness);
			const tasks = props.tasks as Array<Record<string, unknown>>;
			(props.onTasksChange as (tasks: unknown) => void)(
				tasks.map((task) =>
					task.id === "A.md"
						? {
								...task,
								startDate: new Date(Date.UTC(2026, 2, 6 + days)).toISOString(),
								endDate: new Date(Date.UTC(2026, 2, 11 + days)).toISOString(),
							}
						: task,
				),
			);
			await flush();
			await flush();
		};
		const press = async (label: string) => {
			[...document.querySelectorAll("button")]
				.find((button) => button.textContent?.startsWith(label))!
				.click();
			await flush();
			await flush();
		};
		const written = () => updateRange.mock.calls.map(([path]) => path);
		return { harness, values, updateRange, moveA, press, written };
	}

	it("writes every listed note once, in order, only after the second step", async () => {
		const h = mountShift();
		await h.moveA();
		const dialog = document.querySelector('[role="dialog"]')!;
		expect(dialog.textContent).toContain("12 Mar → 14 Mar");
		expect(dialog.textContent).toContain("FS · A");
		await h.press("Continue");
		expect(h.written()).toEqual([]);
		await h.press("Shift 2 notes");
		expect(h.written()).toEqual(["A.md", "B.md"]);
		h.harness.view.onunload();
	});

	it("writes only the edited note when the user moves only that", async () => {
		const h = mountShift();
		await h.moveA();
		await h.press("Move only A");
		expect(h.written()).toEqual(["A.md"]);
		h.harness.view.onunload();
	});

	it("shifts by the latest render, not the one that created the writer", async () => {
		const h = mountShift({ "note.progress": new NumberValue(20) });
		h.values["note.progress"] = new NumberValue(100);
		h.harness.refreshData();
		h.harness.view.onDataUpdated();
		await h.moveA();
		expect(document.querySelector('[role="dialog"]')).toBeNull();
		expect(h.written()).toEqual(["A.md"]);
		h.harness.view.onunload();
	});

	it("previews the dates of the latest render", async () => {
		const h = mountShift();
		h.values["note.end"] = new DateValue("2026-03-20");
		h.harness.refreshData();
		h.harness.view.onDataUpdated();
		await h.moveA();
		expect(document.querySelector('[role="dialog"]')!.textContent).toContain("20 Mar → 22 Mar");
		await h.press("Continue");
		await h.press("Shift 2 notes");
		expect(h.written()).toEqual(["A.md", "B.md"]);
		h.harness.view.onunload();
	});

	it("lists a successor without a stored finish and never writes one", async () => {
		const h = mountShift({}, {}, [
			{
				path: "C.md",
				values: { "note.start": new DateValue("2026-03-09"), "note.depends": new LinkValue("A") },
			},
		]);
		await h.moveA();
		expect(document.querySelector('[role="dialog"]')!.textContent).toContain("C: No finish date");
		await h.press("Continue");
		await h.press("Shift 2 notes");
		expect(h.written()).toEqual(["A.md", "B.md"]);
		h.harness.view.onunload();
	});

	it("shifts Date & time notes twice in a row without calling its own write an outside change", async () => {
		const h = mountShift({
			"note.start": new DateValue("2026-03-09T09:00"),
			"note.end": new DateValue("2026-03-12T17:00"),
		});
		await h.moveA();
		expect(document.querySelector('[role="dialog"]')).not.toBeNull();
		await h.press("Continue");
		await h.press("Shift 2 notes");
		expect(h.written()).toEqual(["A.md", "B.md"]);
		// The note already holds the written dates, while the refresh has not been rendered yet.
		const last = h.updateRange.mock.calls.at(-1)! as string[];
		expect(last).toEqual([
			"B.md",
			"note.start",
			"2026-03-11T00:00",
			"note.end",
			"2026-03-14T08:00",
		]);
		h.values["note.start"] = new DateValue(last[2]!);
		h.values["note.end"] = new DateValue(last[4]!);
		h.harness.refreshData();
		await h.moveA(2);
		await h.press("Continue");
		await h.press("Shift 2 notes");
		expect(h.written()).toEqual(["A.md", "B.md", "A.md", "B.md"]);
		h.harness.view.onunload();
	});

	it("shows critical path impact only while that option is on", async () => {
		for (const on of [false, true]) {
			const h = mountShift({}, { ganttCriticalPath: on });
			await h.moveA();
			const text = document.querySelector('[role="dialog"]')!.textContent!;
			expect(text).toContain("Notes hidden by the filter");
			expect(text.includes("critical")).toBe(on);
			await h.press("Cancel");
			h.harness.view.onunload();
		}
	});

	it("asks before an FS successor shift and writes nothing when the preview is cancelled", async () => {
		const date = { updateRange: vi.fn().mockResolvedValue({ ok: true }) };
		const harness = mount(
			{
				ganttReadOnly: false,
				ganttStart: "note.start",
				ganttEnd: "note.end",
				ganttDependencyFS: "note.depends",
				ganttDependencyShift: "overlap",
			},
			{ date },
			{
				"note.start": new DateValue("2026-03-02"),
				"note.end": new DateValue("2026-03-06"),
			},
			{},
			[
				{
					path: "B.md",
					values: {
						"note.start": new DateValue("2026-03-09"),
						"note.end": new DateValue("2026-03-12"),
						"note.depends": new LinkValue("A"),
					},
				},
			],
		);
		const props = lastProps(harness);
		const tasks = props.tasks as Array<Record<string, unknown>>;
		expect(tasks.find((task) => task.id === "B.md")?.dependencies).toEqual([
			{ targetId: "A.md", type: "FS" },
		]);
		const moved = tasks.map((task) =>
			task.id === "A.md"
				? { ...task, startDate: "2026-03-05T00:00:00.000Z", endDate: "2026-03-10T00:00:00.000Z" }
				: task,
		);
		(props.onTasksChange as (tasks: typeof moved) => void)(moved);
		const writer = (
			harness.view as unknown as {
				writer: {
					options: { readStored?: (ids: readonly string[]) => ReadonlyMap<string, unknown> };
				};
			}
		).writer;
		expect(writer.options.readStored?.(["A.md", "B.md"])).toEqual(
			new Map([
				["A.md", { start: "2026-03-02", end: "2026-03-06", links: "" }],
				["B.md", { start: "2026-03-09", end: "2026-03-12", links: "FS:A.md" }],
			]),
		);
		await flush();
		await flush();
		expect(document.querySelector('[role="dialog"]')).not.toBeNull();
		expect(date.updateRange).not.toHaveBeenCalled();
		[...document.querySelectorAll("button")]
			.find((button) => button.textContent === "Cancel")
			?.click();
		await flush();
		expect(date.updateRange).not.toHaveBeenCalled();
		expect((lastProps(harness).tasks as Array<Record<string, unknown>>)[0]).toMatchObject({
			startDate: "2026-03-02",
		});
		harness.view.onunload();
	});

	it("aborts through the view when frontmatter changes while the confirmation is open", async () => {
		const date = { updateRange: vi.fn().mockResolvedValue({ ok: true }) };
		const frontmatterByPath = {
			"A.md": { start: "2026-03-02", end: "2026-03-06" },
			"B.md": { start: "2026-03-09", end: "2026-03-12", depends: "[[A]]" },
		};
		const noticeStart = notices.length;
		const harness = mount(
			{
				ganttReadOnly: false,
				ganttStart: "note.start",
				ganttEnd: "note.end",
				ganttDependencyFS: "note.depends",
				ganttDependencyShift: "overlap",
			},
			{ date },
			{
				"note.start": new DateValue("2026-03-02"),
				"note.end": new DateValue("2026-03-06"),
			},
			{},
			[
				{
					path: "B.md",
					values: {
						"note.start": new DateValue("2026-03-09"),
						"note.end": new DateValue("2026-03-12"),
						"note.depends": new LinkValue("A"),
					},
				},
			],
			frontmatterByPath,
		);
		const props = lastProps(harness);
		const tasks = props.tasks as Array<Record<string, unknown>>;
		const moved = tasks.map((task) =>
			task.id === "A.md"
				? { ...task, startDate: "2026-03-05T00:00:00.000Z", endDate: "2026-03-10T00:00:00.000Z" }
				: task,
		);
		(props.onTasksChange as (tasks: typeof moved) => void)(moved);
		await flush();
		await flush();
		expect(document.querySelector('[role="dialog"]')).not.toBeNull();
		frontmatterByPath["A.md"].start = "2026-03-03";
		[...document.querySelectorAll("button")]
			.find((button) => button.textContent === "Continue")
			?.click();
		[...document.querySelectorAll("button")]
			.find((button) => button.textContent?.startsWith("Shift "))
			?.click();
		await flush();
		expect(date.updateRange).not.toHaveBeenCalled();
		expect(notices.slice(noticeStart).at(-1)).toContain("outside the chart");
		harness.view.onunload();
	});

	it("holds Bases updates during the dialog and renders once after Cancel", async () => {
		const date = { updateRange: vi.fn().mockResolvedValue({ ok: true }) };
		const harness = mount(
			{
				ganttReadOnly: false,
				ganttStart: "note.start",
				ganttEnd: "note.end",
				ganttDependencyFS: "note.depends",
				ganttDependencyShift: "overlap",
			},
			{ date },
			{
				"note.start": new DateValue("2026-03-02"),
				"note.end": new DateValue("2026-03-06"),
			},
			{},
			[
				{
					path: "B.md",
					values: {
						"note.start": new DateValue("2026-03-09"),
						"note.end": new DateValue("2026-03-12"),
						"note.depends": new LinkValue("A"),
					},
				},
			],
		);
		const props = lastProps(harness);
		const moved = (props.tasks as Array<Record<string, unknown>>).map((task) =>
			task.id === "A.md"
				? { ...task, startDate: "2026-03-05T00:00:00.000Z", endDate: "2026-03-10T00:00:00.000Z" }
				: task,
		);
		(props.onTasksChange as (tasks: typeof moved) => void)(moved);
		await flush();
		await flush();
		const beforeRefresh = harness.renders.length;
		harness.view.onDataUpdated();
		expect(harness.renders).toHaveLength(beforeRefresh);
		[...document.querySelectorAll("button")]
			.find((button) => button.textContent === "Cancel")
			?.click();
		await flush();
		expect(harness.renders).toHaveLength(beforeRefresh + 1);
		harness.view.onunload();
	});

	it("disposes the writer and closes the confirmation before unloading the chart", async () => {
		const date = { updateRange: vi.fn().mockResolvedValue({ ok: true }) };
		const harness = mount(
			{
				ganttReadOnly: false,
				ganttStart: "note.start",
				ganttEnd: "note.end",
				ganttDependencyFS: "note.depends",
				ganttDependencyShift: "overlap",
			},
			{ date },
			{
				"note.start": new DateValue("2026-03-02"),
				"note.end": new DateValue("2026-03-06"),
			},
			{},
			[
				{
					path: "B.md",
					values: {
						"note.start": new DateValue("2026-03-09"),
						"note.end": new DateValue("2026-03-12"),
						"note.depends": new LinkValue("A"),
					},
				},
			],
		);
		const props = lastProps(harness);
		const moved = (props.tasks as Array<Record<string, unknown>>).map((task) =>
			task.id === "A.md"
				? { ...task, startDate: "2026-03-05T00:00:00.000Z", endDate: "2026-03-10T00:00:00.000Z" }
				: task,
		);
		(props.onTasksChange as (tasks: typeof moved) => void)(moved);
		await flush();
		await flush();
		expect(document.querySelector('[role="dialog"]')).not.toBeNull();
		const order: string[] = [];
		const internals = harness.view as unknown as {
			writer: { dispose: () => void };
			chart: { dispose: () => void };
			shiftDialog: { close: () => void } | null;
		};
		const originalWriterDispose = internals.writer.dispose.bind(internals.writer);
		const originalChartDispose = internals.chart.dispose.bind(internals.chart);
		const originalDialogClose = internals.shiftDialog!.close.bind(internals.shiftDialog);
		const dispose = vi.spyOn(internals.writer, "dispose").mockImplementation(() => {
			order.push("writer");
			originalWriterDispose();
		});
		const chartDispose = vi.spyOn(internals.chart, "dispose").mockImplementation(() => {
			order.push("chart");
			originalChartDispose();
		});
		const close = vi.spyOn(internals.shiftDialog!, "close").mockImplementation(() => {
			order.push("dialog");
			originalDialogClose();
		});
		const renders = harness.renders.length;
		harness.view.onunload();
		await flush();
		expect(dispose).toHaveBeenCalledOnce();
		expect(close).toHaveBeenCalledOnce();
		expect(chartDispose).toHaveBeenCalledOnce();
		expect(order).toEqual(["writer", "dialog", "chart"]);
		expect(document.querySelector('[role="dialog"]')).toBeNull();
		expect(harness.renders).toHaveLength(renders + 1);
		expect(harness.renders.at(-1)).toBeNull();
		expect(date.updateRange).not.toHaveBeenCalled();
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
