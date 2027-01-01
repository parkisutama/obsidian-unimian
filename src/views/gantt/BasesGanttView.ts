// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Parkis Utama

import type {
	GanttDetailRenderProps,
	GanttProps,
	GanttTaskDraft,
	Task,
	TaskDependency,
} from "@jaeungkim/gantt-chart";
import { BasesView, Notice, type QueryController, TFile } from "obsidian";
import type { NormalizedValue } from "../../core/entries/NormalizedValue";
import {
	analyzeCriticalPath,
	annotateCriticalPath,
	type CriticalPathInput,
	type CriticalPathResult,
} from "../../core/gantt/criticalPath";
import { type GanttPropertyDateType, readGanttDate, writeGanttDate } from "../../core/gantt/dates";
import {
	parseGanttDependencies,
	toGanttWikiLink,
	wikiLinkText,
} from "../../core/gantt/dependencies";
import {
	annotateDependencyStatus,
	computeDependencyStatus,
	dependencyStatusOf,
} from "../../core/gantt/dependencyStatus";
import { buildLinkCoverage, findMissingPredecessors } from "../../core/gantt/linkCoverage";
import type { GanttMutationPlanOptions } from "../../core/gantt/mutationPlan";
import { rollUpPhaseDates } from "../../core/gantt/phaseRollup";
import { parseGanttProgress } from "../../core/gantt/progress";
import { type ScheduleField, validateScheduleEdit } from "../../core/gantt/scheduleEvidence";
import { withScheduleCutoff } from "../../core/gantt/scheduleTracking";
import type { ShiftPlan } from "../../core/gantt/shiftPlan";
import { buildTaskFacts, type TaskFacts } from "../../core/gantt/taskFacts";
import {
	resolveUnitieColor,
	type UnitieSnapshot,
	watchUnitie,
} from "../../integrations/UnitieAdapter";
import type UnimianPlugin from "../../main";
import {
	computeRenderSignature,
	type RenderSignatureInput,
} from "../../platform/bases/changeDetection";
import type { EntrySnapshotGroup } from "../../platform/bases/entrySnapshotAdapter";
import { createEntrySnapshotGroups } from "../../platform/bases/entrySnapshotAdapter";
import { createViewOptionSchema } from "../../platform/bases/viewOptionTypes";
import { resolveColor } from "../../platform/colors/ColorResolver";
import { RenderScheduler } from "../../platform/dom/RenderScheduler";
import { ViewRuntime } from "../../platform/dom/ViewRuntime";
import type { GrantedMutations } from "../../platform/mutations/grants";
import { activateEntry, openPath } from "../../platform/navigation/NavigationService";
import { NoteTemplateService } from "../../services/NoteTemplateService";
import { PropertyTypeService } from "../../services/PropertyTypeService";
import { mountActualGestures } from "./actualGestures";
import { type ChartRender, GanttChartHost, type GanttChartModel } from "./chartHost";
import { type GanttDetailEntry, renderGanttDetail } from "./detailPanel";
import { EchoGate } from "./echoGate";
import { migrateLegacyOptions } from "./legacyOptions";
import { installGanttNavigation } from "./navigation";
import type { GanttOptions } from "./options";
import {
	DEPENDENCY_TYPES,
	editableScheduleFields,
	ganttRequestedProperties,
	readGanttOptions,
	relationProperty,
} from "./options";
import { RelationEditor } from "./relationEditing";
import { mountScheduleHover, scheduleLegend } from "./scheduleReport";
import { scheduleText } from "./scheduleText";
import { mountScheduleTracks, nativeActualBars, scheduleRangeHandler } from "./scheduleTracks";
import { openShiftConfirm, type ShiftChoice, type ShiftConfirmHandle } from "./shiftConfirm";
import { buildShiftPreview, compareCriticalPath, viewShiftBlocks } from "./shiftPreview";
import { mapSnapshotsToGanttTasks } from "./taskMapping";
import { GanttToolbar } from "./toolbar";
import type { StoredPlan } from "./writeBack";
import { GanttWriteBack } from "./writeBack";

export const BASES_GANTT_VIEW_ID = "unimian-gantt";

const PIXELS_PER_MINUTE: Record<GanttOptions["scale"], number> = {
	day: 12 / 60,
	week: 18 / (6 * 60),
	month: 18 / (24 * 60),
	quarter: 28 / (7 * 24 * 60),
	year: 28 / (28 * 24 * 60),
};

export function localTodayOffsetPx(
	scale: GanttOptions["scale"],
	timezoneOffsetMinutes: number,
): number {
	return -timezoneOffsetMinutes * PIXELS_PER_MINUTE[scale];
}

/** rowHeight reuses mapped tasks (see onDataUpdated's `--gantt-row-height`); every other option affects the data model. */
const GANTT_OPTION_SCHEMA = createViewOptionSchema(["rowHeight"]);

type EntrySnapshot = EntrySnapshotGroup["entries"][number];

function storedValue(value: NormalizedValue | undefined): unknown {
	if (!value || value.kind === "missing") return undefined;
	switch (value.kind) {
		case "list":
			return value.items.map(storedValue).filter((item) => item !== undefined);
		case "link":
			return wikiLinkText(value.target);
		case "text":
		case "date":
		case "number":
		case "boolean":
			return value.value;
		case "file":
			return value.path;
		default:
			return undefined;
	}
}

export class BasesGanttView extends BasesView {
	type = BASES_GANTT_VIEW_ID;
	private unitie?: UnitieSnapshot;
	private readonly runtime: ViewRuntime;
	private readonly chart: GanttChartHost;
	private readonly relations: RelationEditor;
	private taskNames: ReadonlyMap<string, string> = new Map();
	private readonly legend: HTMLElement;
	private clearHover?: () => void;
	private clearGestures?: () => void;
	private clearTracks?: () => void;
	private refreshTimer?: number;
	private readonly toolbar: GanttToolbar;
	private reportedCycles = new Set<string>();
	private reportedUnresolved = new Set<string>();
	/**
	 * Start date and End date mapped to the same property id — always a misconfiguration, never a
	 * legitimate way to get single-day tasks (leaving End date unmapped already does that). Left
	 * unnoticed, every task's bar collapses to one day while its own End property (a different one,
	 * never read) still shows its real value in the detail panel, which reads as a data-corruption
	 * bug rather than the property-mapping mistake it actually is. Tracks the last warned property id
	 * so a fix-then-repeat of the same mistake warns again, but one config doesn't spam every render.
	 */
	private reportedSameStartEnd: string | null = null;
	private legacyOptionsChecked = false;
	/** PERF-002: decides skip/css-only/full for repeated `onDataUpdated()` calls, reusing the same infrastructure Timeline's tests exercise. */
	private renderScheduler = new RenderScheduler();
	/**
	 * The `groupedData` reference from the last `onDataUpdated()` that actually reached this
	 * decision (i.e. was not held by `echoGate`). Bases hands out a new array/group object every
	 * time it re-runs its query, even when the resulting values are unchanged, so this is a cheap
	 * "did Bases actually re-query" signal distinct from whether the *content* changed — needed
	 * because our own echoed write can otherwise look content-identical to the pre-write state.
	 */
	private lastGroupedData: unknown = null;
	private lastModel: GanttChartModel | null = null;
	private writer: GanttWriteBack | null = null;
	private shiftDialog: ShiftConfirmHandle | null = null;
	/** Of the latest render: the writer outlives many of them. */
	private shiftState: {
		facts: ReadonlyMap<string, TaskFacts>;
		blocked: ReturnType<typeof viewShiftBlocks>;
		criticalInput: ((tasks: readonly Task[]) => CriticalPathInput) | null;
	} = { facts: new Map(), blocked: new Map(), criticalInput: null };
	private currentOptions: GanttOptions | null = null;
	private currentStartType: GanttPropertyDateType = "date";
	private creationFolder = "";
	/** Paths of the notes currently in the chart; phase rows made up for grouping are not notes. */
	private notePaths: ReadonlySet<string> = new Set();
	private readonly echoGate: EchoGate;
	private activeScale: GanttOptions["scale"] | null = null;
	private readonly openSections = new Set<"performance" | "dependencies" | "properties">();
	private readonly scheduleSaveQueues = new Map<string, Promise<void>>();
	private scheduleEditsActive = true;
	/**
	 * Obsidian's Bases wrapper (the same element as containerEl) never resolves a definite height
	 * through plain CSS percentages here — its own parent chain ends up auto-sized to content, so
	 * `height: 100%` just cascades into "auto" and the whole pane grows to fit the chart instead of
	 * being clipped to the view. That leaves the toolbar and the chart's own sticky timeline header
	 * nothing to stay fixed against: the pane itself scrolls and carries them off-screen. Mirroring
	 * the real scrolling ancestor's pixel height here breaks that cycle (same technique as Timeline's
	 * BasesTimelineView).
	 */
	private scrollAncestor: HTMLElement | null = null;

	constructor(
		controller: QueryController,
		private readonly containerEl: HTMLElement,
		private readonly plugin: UnimianPlugin,
		renderChart?: ChartRender,
		private readonly mutations: GrantedMutations = {},
	) {
		super(controller);
		this.runtime = new ViewRuntime(containerEl);
		this.runtime.add(
			watchUnitie(plugin.app, (snapshot) => {
				this.unitie = snapshot;
				this.renderScheduler = new RenderScheduler();
				if (this.data?.groupedData) this.onDataUpdated();
			}),
		);
		this.containerEl.addClass("unimian-gantt");
		const toolbarEl = containerEl.createDiv();
		this.legend = containerEl.createDiv();

		const chartEl = containerEl.createDiv({ cls: "unimian-gantt-chart" });
		this.relations = new RelationEditor({
			container: containerEl,
			chart: chartEl,
			options: () => this.relationOptions(),
			writer: () => this.writer,
			canWrite: () => Boolean(this.mutations.dependency),
			taskName: (id) => this.taskNames.get(id) ?? id,
			indonesian: () => this.currentOptions?.tracking.indonesian ?? false,
		});
		for (const type of ["pointermove", "pointerdown"] as const)
			this.runtime.addEventListener(chartEl, type, (event) =>
				this.relations.trackPointer(event as PointerEvent),
			);
		this.chart = this.runtime.own(new GanttChartHost(chartEl, this.runtime, renderChart));
		installGanttNavigation({
			app: this.app,
			root: chartEl,
			runtime: this.runtime,
			hoverParent: this.plugin,
			sourceId: BASES_GANTT_VIEW_ID,
			isNote: (path) => this.notePaths.has(path),
		});
		this.toolbar = new GanttToolbar(toolbarEl, this.runtime, {
			onScale: (scale) => this.setScale(scale),
			onToday: () => this.chart.scrollToToday(),
			onZoomToFit: () => this.chart.zoomToFit(),
			onAddTask: () => this.chart.addTask(),
			onCollapseAll: () => this.setCollapsed(this.parentIds()),
			onExpandAll: () => this.setCollapsed([]),
		});
		this.echoGate = new EchoGate(
			{
				setTimeout: (handler, ms) => this.runtime.setTimeout(handler, ms),
				clearTimeout: (id) => this.runtime.win.clearTimeout(id),
				now: () => Date.now(),
			},
			() => this.onDataUpdated(),
		);
	}

	onload(): void {
		const ResizeObserverCtor = (
			this.runtime.win as Window & { ResizeObserver?: typeof ResizeObserver }
		).ResizeObserver;
		if (!ResizeObserverCtor) return;
		this.scrollAncestor = this.findScrollAncestor();
		if (!this.scrollAncestor) return;
		const syncHeight = (): void => {
			if (!this.scrollAncestor) return;
			this.containerEl.style.height = `${this.scrollAncestor.clientHeight}px`;
		};
		const heightObserver = new ResizeObserverCtor(syncHeight);
		heightObserver.observe(this.scrollAncestor);
		this.runtime.observe(heightObserver);
		syncHeight();
	}

	/**
	 * Walks up from containerEl to find the nearest ancestor Obsidian actually scrolls (identified
	 * by its own overflow-y, not by measuring current scroll overflow — at initial mount, before our
	 * content has inflated anything, scrollHeight/clientHeight can still be equal even on the right
	 * element). Same technique as Timeline's BasesTimelineView.findScrollAncestor().
	 */
	private findScrollAncestor(): HTMLElement | null {
		const view = this.runtime.win;
		let el = this.containerEl.parentElement;
		while (el) {
			const overflowY = view.getComputedStyle(el).overflowY;
			if (overflowY === "auto" || overflowY === "scroll" || overflowY === "overlay") return el;
			el = el.parentElement;
		}
		return null;
	}

	private relationOptions(): GanttOptions | null {
		const rendered = this.currentOptions;
		const configured = readGanttOptions(this.config);
		// A refresh held back during our own writes leaves the writer on the rendered mapping.
		const current = DEPENDENCY_TYPES.every(
			(type) => rendered && relationProperty(rendered, type) === relationProperty(configured, type),
		);
		return current ? configured : null;
	}

	onDataUpdated(): void {
		if (!this.data?.groupedData) return;
		// Bases echoes our own writes file by file; render once they have settled, from the latest data.
		if (this.echoGate.hold()) return;
		this.importLegacyOptions();
		const previousOptions = this.currentOptions;
		const options = readGanttOptions(this.config);
		const dual = options.tracking.enabled && options.tracking.showActual;
		if (dual) options.rowHeight = Math.max(80, options.rowHeight);
		this.currentOptions = options;
		this.containerEl.style.setProperty("--gantt-row-height", `${options.rowHeight}px`);
		if (options.criticalPath)
			this.containerEl.style.setProperty(
				"--unimian-gantt-critical-label",
				JSON.stringify(scheduleText(options.tracking.indonesian).labels.criticalHeading),
			);
		else this.containerEl.style.removeProperty("--unimian-gantt-critical-label");
		this.setTodayOffset(options.scale);
		const visibleProperties = this.config.getOrder();

		// PERF-002: an identical update (same entries/order/groups/config as last time) skips
		// rebuilding entirely; one where only rowHeight changed takes a
		// cheap fast path instead of remapping every entry, the same way Timeline's
		// RenderScheduler decides between 'skip'/'css-only'/'full'.
		const signature = computeRenderSignature(
			this.buildRenderSignatureInput(options, visibleProperties),
		);
		const changedConfigKeys = previousOptions
			? (Object.keys(options) as Array<keyof GanttOptions>).filter(
					(key) => JSON.stringify(options[key]) !== JSON.stringify(previousOptions[key]),
				)
			: (Object.keys(options) as Array<keyof GanttOptions>);
		const identicalGroupedData = this.lastGroupedData === this.data.groupedData;
		this.lastGroupedData = this.data.groupedData;
		let decision = this.renderScheduler.decide(signature, GANTT_OPTION_SCHEMA, changedConfigKeys);
		if (decision !== "full" && (!identicalGroupedData || options.tracking.enabled))
			decision = "full";
		if (decision === "skip") return;
		if (decision === "css-only" && this.lastModel) {
			this.lastModel = {
				...this.lastModel,
				rowHeight: options.rowHeight,
				props: { ...this.lastModel.props, rowHeight: options.rowHeight },
			};
			this.chart.update(this.lastModel);
			return;
		}
		const groups = createEntrySnapshotGroups(
			this.data.groupedData,
			ganttRequestedProperties(options, visibleProperties),
		);
		const entries = groups.flatMap((group) => group.entries);
		const entriesByPath = new Map(entries.map((entry) => [entry.path, entry]));
		this.notePaths = new Set(entriesByPath.keys());
		this.creationFolder = groups.flatMap((group) => group.entries)[0]?.folder ?? "";
		const grouped = this.data.groupedData.length > 1 || Boolean(this.data.groupedData[0]?.hasKey());
		const mapped = mapSnapshotsToGanttTasks(
			groups,
			options,
			{
				resolveLink: (target, sourcePath) => {
					const file = this.app.metadataCache.getFirstLinkpathDest(target, sourcePath);
					return file ? { path: file.path, name: file.basename } : null;
				},
				resolveColor: (_entry, category) => {
					if (!category || !options.colorBy) return null;
					const resolved = resolveColor({
						categoryValue: category,
						resolveUnitieColor: (value) =>
							resolveUnitieColor(this.unitie, this.runtime.doc, options.colorBy!, value),
						valueStyleColor:
							this.plugin.settings.valueStyles[options.colorBy]?.[category]?.color ?? null,
					});
					return resolved.background;
				},
			},
			grouped,
		);
		const tracking = options.tracking;
		scheduleLegend(this.legend, tracking, () =>
			this.config.set("ganttShowActual", !tracking.showActual),
		);
		if (tracking.conflict && !previousOptions?.tracking.conflict)
			new Notice("Gantt editing disabled. Map tracking dates separately from writable properties.");
		this.clearGestures?.();
		this.clearGestures = undefined;
		this.clearTracks?.();
		this.clearTracks = undefined;
		if (this.refreshTimer !== undefined) this.runtime.win.clearTimeout(this.refreshTimer);
		const now = new Date();
		for (const [path, input] of mapped.schedules)
			mapped.schedules.set(path, withScheduleCutoff(input, now));
		this.clearHover?.();
		if (mapped.schedules.size && !tracking.cutoff) {
			this.refreshTimer = this.runtime.win.setTimeout(
				() => this.onDataUpdated(),
				60000 - (now.getTime() % 60000),
			);
		}
		// Blocking is Depends on read from the other side: derived here, never stored.
		const phaseIds = new Set(
			mapped.tasks.map((task) => task.parentId).filter((id): id is string => id !== null),
		);
		// For checks only: phase ranges as shown, plus the links of undated phase notes. The chart and the
		// writer keep the mapped tasks.
		const forChecks = (tasks: readonly Task[]): Task[] =>
			rollUpPhaseDates([...tasks], phaseIds, mapped.fixedStart).map((task) => {
				const dependencies = mapped.phaseDependencies.get(task.id);
				return dependencies ? { ...task, dependencies: [...dependencies] } : task;
			});
		const checkTasks = forChecks(mapped.tasks);
		const progress = new Map(
			entries.map((entry) => {
				const value = options.progress ? entry.values.get(options.progress) : undefined;
				const raw = value?.kind === "number" || value?.kind === "text" ? value.value : undefined;
				return [entry.path, parseGanttProgress(raw) ?? 0];
			}),
		);
		const trackSchedules = new Map(
			[...mapped.schedules].map(([id, input]) => [
				id,
				phaseIds.has(id) ? { ...input, milestone: undefined } : input,
			]),
		);
		const factsFor = (tasks: Task[]) =>
			buildTaskFacts(tasks, trackSchedules, progress, {
				actualStartMapped: Boolean(tracking.enabled && tracking.actualStart),
			});
		const facts = factsFor(checkTasks);
		const unscheduledIds = new Set(mapped.unscheduled.map((entry) => entry.path));
		const missingPredecessors = findMissingPredecessors(
			checkTasks,
			unscheduledIds,
			mapped.unresolved,
		);
		const dependencyStatus = computeDependencyStatus(checkTasks, {
			trackCompletion: Boolean(options.progress || (tracking.enabled && tracking.actualEnd)),
			facts,
		});
		let criticalPath: CriticalPathResult | null = null;
		let criticalInput: ((tasks: readonly Task[]) => CriticalPathInput) | null = null;
		if (options.criticalPath) {
			const isFinished = ([, fact]: [string, TaskFacts]) => fact.finished;
			// Undated notes have no dates to compare, only evidence that they are finished.
			const undatedFacts = buildTaskFacts(
				[...mapped.undated.keys()].map((id) => ({
					id,
					name: id,
					startDate: "1970-01-01",
					endDate: "1970-01-02",
					parentId: null,
					sequence: "",
				})),
				trackSchedules,
				progress,
				{ actualStartMapped: false },
			);
			const coverage = buildLinkCoverage({
				tasks: checkTasks,
				unscheduledIds,
				unresolved: mapped.unresolved,
				undated: mapped.undated,
				finishedIds: new Set([...facts, ...undatedFacts].filter(isFinished).map(([id]) => id)),
			});
			criticalPath = analyzeCriticalPath({ tasks: checkTasks, facts, coverage });
			criticalInput = (tasks) => {
				const checked = forChecks(tasks);
				return { tasks: checked, facts: factsFor(checked), coverage };
			};
		}
		const chartTasks = annotateCriticalPath(
			annotateDependencyStatus(mapped.tasks, dependencyStatus),
			criticalPath,
		);
		const taskNames = new Map(chartTasks.map((task) => [task.id, task.name]));
		this.taskNames = taskNames;
		const checkTaskById = new Map(checkTasks.map((task) => [task.id, task]));
		const freshCycles = mapped.cycles.filter((path) => !this.reportedCycles.has(path));
		if (freshCycles.length) {
			freshCycles.forEach((path) => {
				this.reportedCycles.add(path);
			});
			new Notice(`Gantt ignored cyclic parent links: ${freshCycles.join(", ")}`);
		}
		const freshUnresolved = mapped.unresolved.filter(
			(link) => !this.reportedUnresolved.has(`${link.path}::${link.target}`),
		);
		if (freshUnresolved.length) {
			for (const link of freshUnresolved)
				this.reportedUnresolved.add(`${link.path}::${link.target}`);
			const shown = freshUnresolved
				.slice(0, 5)
				.map((link) => `[[${link.target}]] in ${link.path}`)
				.join("; ");
			const more = freshUnresolved.length > 5 ? ` (and ${freshUnresolved.length - 5} more)` : "";
			new Notice(
				`Gantt could not find ${freshUnresolved.length} dependency link${freshUnresolved.length === 1 ? "" : "s"}: ${shown}${more}`,
			);
		}
		if (options.start && options.end && options.start === options.end) {
			if (this.reportedSameStartEnd !== options.start) {
				this.reportedSameStartEnd = options.start;
				new Notice(
					`Gantt: Start date and End date are both mapped to "${this.config.getDisplayName(options.start)}". Every task will show as one day until End date points to a different property.`,
				);
			}
		} else {
			this.reportedSameStartEnd = null;
		}
		const mutationProperties = this.mutationProperties(groups, options);
		const noteProperty = (property: string | null) => property?.startsWith("note.") ?? false;
		const shiftPolicy =
			!options.readOnly &&
			options.allowMove &&
			noteProperty(options.start) &&
			(!options.end || noteProperty(options.end)) &&
			this.mutations.date
				? options.dependencyShift
				: "none";
		const stored = shiftPolicy === "none" ? undefined : this.storedPlans(entries, options);
		this.shiftState = {
			facts,
			criticalInput,
			blocked: viewShiftBlocks({
				taskIds: chartTasks.map((task) => task.id),
				calculatedDates:
					!noteProperty(options.start) || options.end?.startsWith("formula.") === true,
				fixedStart: mapped.fixedStart,
				missingFinish: new Set(
					[...(stored ?? [])]
						.filter(([, plan]) => options.end && plan.end === undefined)
						.map(([id]) => id),
				),
			}),
		};
		this.currentStartType = mutationProperties.start?.type ?? "date";
		if (this.writer) {
			this.writer.replaceProperties(mutationProperties);
			this.writer.replaceScheduleOptions(shiftPolicy, options.writePhaseDates, options.scale);
		} else {
			this.writer = new GanttWriteBack(chartTasks, {
				mutations: this.mutations,
				properties: mutationProperties,
				revertTasks: (tasks) => this.revertTaskArray(tasks),
				gate: this.echoGate,
				notice: (message) => new Notice(message),
				createTask: (draft) =>
					this.createTask(draft, this.currentOptions ?? options, this.currentStartType),
				dependencyPolicy: shiftPolicy,
				writePhaseDates: options.writePhaseDates,
				scale: options.scale,
				renderTasks: (tasks) => this.renderTaskArray(tasks),
				confirmShift: (plan, noteCount) => this.confirmShift(plan, noteCount),
				readStored: (ids) => this.readStored(ids),
				shiftContext: () => this.shiftState,
			});
		}
		this.writer.replaceBaseline(chartTasks, { ...mutationProperties, stored });
		const writer = this.writer;
		const editable = !options.readOnly;
		const editableFields = editableScheduleFields(options);
		writer.replaceScheduleGuards({
			writable: new Set(editableFields.values()),
			fixedStart: mapped.fixedStart,
		});
		// A formula has no frontmatter field to write, so an edit that needs one is switched off up front
		// instead of failing after the drag.
		const writable = (property: string | null): property is string =>
			property !== null && !property.startsWith("formula.");
		const canEditProgress =
			editable &&
			options.allowProgress &&
			writable(options.progress) &&
			Boolean(this.mutations.property);
		const canAddTask =
			editable &&
			options.allowTaskCreate &&
			writable(options.start) &&
			Boolean(this.mutations.fileCreate);
		const showTime =
			mutationProperties.start?.type === "datetime" || mutationProperties.end?.type === "datetime";
		const formats: GanttProps["formats"] = {
			[options.scale]: {
				tooltip: (date: Date) =>
					date
						.toISOString()
						.slice(0, showTime ? 16 : 10)
						.replace("T", " "),
			},
		};
		const dateTypes = mutationProperties.dateTypes;
		const propertyNames = new Map(
			visibleProperties.map((property) => [property, this.config.getDisplayName(property)]),
		);
		const timezone =
			(this.runtime.win as Window & { Intl?: typeof Intl }).Intl?.DateTimeFormat().resolvedOptions()
				.timeZone ?? "Local time";
		const scheduleProperties: Record<ScheduleField, string | null> = {
			actualStart: tracking.actualStart,
			actualEnd: tracking.actualEnd,
			forecastEnd: tracking.forecastEnd,
		};
		const scheduleType = (field: ScheduleField, path?: string): GanttPropertyDateType => {
			const stored = path ? mapped.schedules.get(path)?.[field] : undefined;
			if (typeof stored === "string" && /^\d{4}-\d{2}-\d{2}T/.test(stored)) return "datetime";
			if (typeof stored === "string" && /^\d{4}-\d{2}-\d{2}$/.test(stored)) return "date";
			const property = scheduleProperties[field];
			const type = property
				? PropertyTypeService.getObsidianPropertyType(property, this.app)
				: undefined;
			return type === "datetime" || type === "date-time" ? "datetime" : "date";
		};
		const scheduleTypes = {
			actualStart: scheduleType("actualStart"),
			actualEnd: scheduleType("actualEnd"),
			forecastEnd: scheduleType("forecastEnd"),
		} satisfies Record<ScheduleField, GanttPropertyDateType>;
		const scheduleReason = (field: ScheduleField): string | undefined => {
			if (editableFields.has(field) && this.mutations.date) return undefined;
			if (options.readOnly) return scheduleText(tracking.indonesian).editReason("read-only");
			if (!tracking.enabled) return scheduleText(tracking.indonesian).editReason("unmapped");
			if (tracking.cutoff) return scheduleText(tracking.indonesian).editReason("status-date");
			if (!tracking.editActual) return scheduleText(tracking.indonesian).editReason("toggle-off");
			const property = scheduleProperties[field];
			if (!property || !property.startsWith("note."))
				return scheduleText(tracking.indonesian).editReason("unmapped");
			if (!this.mutations.date) return scheduleText(tracking.indonesian).editReason("no-grant");
			return scheduleText(tracking.indonesian).editReason("conflict");
		};
		const scheduleFieldsFor = (path: string) =>
			Object.fromEntries(
				(["actualStart", "actualEnd", "forecastEnd"] as const).map((field) => [
					field,
					{
						type: scheduleType(field, path),
						editable: editableFields.has(field) && Boolean(this.mutations.date),
						reason: scheduleReason(field),
					},
				]),
			) as Record<
				ScheduleField,
				{ type: GanttPropertyDateType; editable: boolean; reason?: string }
			>;
		const localNow = (type: GanttPropertyDateType): string => {
			const now = new Date();
			const pad = (value: number) => String(value).padStart(2, "0");
			const day = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
			return type === "date" ? day : `${day}T${pad(now.getHours())}:${pad(now.getMinutes())}`;
		};
		const saveScheduleDate = (
			path: string,
			field: ScheduleField,
			value: string | null,
		): Promise<string | null> => {
			const previous = this.scheduleSaveQueues.get(path) ?? Promise.resolve();
			const save = previous.then(async () => {
				if (!this.scheduleEditsActive) return null;
				const input = mapped.schedules.get(path);
				if (!input || !editableFields.has(field))
					return scheduleText(tracking.indonesian).editReason("conflict");
				const error = validateScheduleEdit(
					input,
					field,
					value,
					localNow(scheduleType(field, path)),
				);
				if (error) return scheduleText(tracking.indonesian).editError(error);
				const property = scheduleProperties[field];
				if (!property) return scheduleText(tracking.indonesian).editReason("unmapped");
				const result = await writer.writeScheduleDate(path, property, value);
				if (!result.ok) return result.message;
				if (this.scheduleEditsActive) {
					const latest = mapped.schedules.get(path) ?? input;
					mapped.schedules.set(path, { ...latest, [field]: value ?? undefined });
				}
				return null;
			});
			this.scheduleSaveQueues.set(
				path,
				save.then(
					() => undefined,
					() => undefined,
				),
			);
			return save;
		};
		const saveMilestoneFinish = async (
			path: string,
			value: string | null,
		): Promise<string | null> => {
			const property = options.end;
			if (
				!mapped.fixedStart.has(path) ||
				!property?.startsWith("note.") ||
				!editable ||
				!options.allowResize ||
				!this.mutations.date
			)
				return scheduleText(tracking.indonesian).editReason("unmapped");
			if (value === null) return null;
			const result = await writer.writeScheduleDate(path, property, value);
			if (!result.ok) return result.message;
			const input = mapped.schedules.get(path);
			if (input) mapped.schedules.set(path, { ...input, plannedEnd: value });
			return null;
		};
		const detailEntry = (path: string): GanttDetailEntry | null => {
			const entry = entriesByPath.get(path);
			const types = dateTypes.get(path);
			return entry && types
				? {
						dateProperties: { start: options.start, end: options.end },
						dateTypes: types,
						propertyNames,
						values: entry.values,
						visibleProperties,
					}
				: null;
		};
		const renderDetail = (detailProps: GanttDetailRenderProps) =>
			renderGanttDetail(detailProps, {
				canEditStart:
					editable && options.allowMove && writable(options.start) && Boolean(this.mutations.date),
				canEditEnd:
					editable && options.allowResize && writable(options.end) && Boolean(this.mutations.date),
				canEditProgress,
				removableLinkTypes:
					editable && options.allowLinkDelete && this.mutations.dependency
						? options.editableLinkTypes
						: [],
				dependsOnProperty:
					options.dependsOn ?? options.dependsOnSS ?? options.dependsOnFF ?? options.dependsOnSF,
				dependencyProperties: [
					options.dependsOn,
					options.dependsOnSS,
					options.dependsOnFF,
					options.dependsOnSF,
				],
				progressProperty: options.progress,
				entry: detailEntry(detailProps.task.id),
				scheduleFields: tracking.enabled ? scheduleFieldsFor(detailProps.task.id) : undefined,
				onScheduleDate: (field, value) => saveScheduleDate(detailProps.task.id, field, value),
				onPlanFinish: saveMilestoneFinish,
				fixedStartMilestone: mapped.fixedStart.has(detailProps.task.id),
				dependencyShiftActive: options.dependencyShift !== "none",
				schedule: mapped.schedules.has(detailProps.task.id)
					? {
							input: mapped.schedules.get(detailProps.task.id)!,
							comparison: tracking.comparison,
						}
					: undefined,
				openSections: this.openSections,
				trackingProperties: tracking.enabled
					? {
							baselineStart: tracking.baselineStart ?? undefined,
							baselineEnd: tracking.baselineEnd ?? undefined,
							actualStart: tracking.actualStart ?? undefined,
							actualEnd: tracking.actualEnd ?? undefined,
							forecastEnd: tracking.forecastEnd ?? undefined,
							milestone: tracking.milestoneProperty ?? undefined,
						}
					: undefined,
				statusDate: tracking.enabled ? (tracking.cutoff ?? undefined) : undefined,
				localTimeZone: timezone,
				taskName: (id) => taskNames.get(id) ?? null,
				dependencyInfo: (id) => {
					const status = dependencyStatusOf(dependencyStatus, id);
					const critical = criticalPath?.tasks.get(id);
					const network = critical && criticalPath?.networks[critical.network];
					const taskName = (taskId: string) => taskNames.get(taskId) ?? taskId;
					return {
						blocks: status.blocks.map((blockedId) => ({
							id: blockedId,
							name: taskNames.get(blockedId) ?? blockedId,
							types: (checkTaskById.get(blockedId)?.dependencies ?? [])
								.filter((dependency) => dependency.targetId === id)
								.map((dependency) => dependency.type),
						})),
						incomplete: status.incomplete.length,
						conflicts: status.violations.length,
						dependencies: checkTaskById.get(id)?.dependencies ?? [],
						violations: status.violations,
						missing: missingPredecessors.get(id) ?? [],
						...(critical && network
							? { critical: { task: critical, network, name: taskName } }
							: {}),
					};
				},
				onOpenNote: (path, event) => {
					if (!entriesByPath.has(path)) return;
					activateEntry({
						app: this.app,
						settings: this.plugin.settings,
						path,
						event,
						openFull: (p, e) => openPath(this.app, p, e),
					});
				},
				onExactDateUpdate: (taskId, boundary, type) =>
					writer.onExactDateUpdate(taskId, boundary, type),
				onRemoveDependency: (successorId, { targetId, type }) =>
					this.relations.save({ predecessorId: targetId, successorId, type }, "remove"),
			});
		const { actualStart, actualEnd } = tracking;
		const mayEditActual =
			dual &&
			editableFields.has("actualStart") &&
			editableFields.has("actualEnd") &&
			Boolean(actualStart && actualEnd && actualStart !== actualEnd) &&
			scheduleTypes.actualStart === "date" &&
			scheduleTypes.actualEnd === "date";
		const today = new Date(now.getTime() - now.getTimezoneOffset() * 60_000)
			.toISOString()
			.slice(0, 10);
		const actualBars = dual
			? nativeActualBars(
					trackSchedules,
					tracking.showPerformance,
					today,
					(id) => mayEditActual && !phaseIds.has(id),
				)
			: undefined;
		const nativeActualIds = new Set(Object.keys(actualBars ?? {}));
		const saveActualRange = (id: string, start: string, end: string): void => {
			if (this.currentOptions === options && actualStart && actualEnd && end <= today)
				void writer.onActualRange(id, actualStart, start, actualEnd, end);
		};
		const model: GanttChartModel = {
			tasks: chartTasks,
			unscheduledCount: mapped.unscheduled.length,
			rowHeight: options.rowHeight,
			props: {
				defaultScale: options.scale,
				...(dual
					? {
							barHeight: 26,
							secondaryBars: actualBars,
							onSecondaryBarChange: (id, dates) => {
								if (!actualBars?.[id]?.editable) return;
								const start = writeGanttDate(dates.startDate, "date", "start");
								const end = writeGanttDate(dates.endDate, "date", "end");
								if (start && end) saveActualRange(id, start, end);
							},
						}
					: {}),
				rowHeight: options.rowHeight,
				readOnly: options.readOnly,
				hierarchy: options.phases,
				showTaskList: options.showTaskList,
				collapsedIds: options.collapsedIds,
				onScaleChange: (scale) => this.persistScale(scale),
				onCollapsedChange: (ids) => this.setCollapsed(ids),
				formats,
				showRowNumbers: options.showRowNumbers,
				showDetail: options.showDetail,
				showTooltip: options.showTooltip && !tracking.enabled,
				...(options.showDetail ? { renderDetail } : {}),
				showNonWorkingDays: options.showNonWorkingDays,
				workingWeekdays: options.workingWeekdays
					.split(",")
					.map(Number)
					.filter((day) => day >= 0 && day <= 6),
				holidays: options.holidays
					.split(",")
					.map((value) => value.trim())
					.filter(Boolean),
				firstDayOfWeek: options.firstDayOfWeek,
				zoomOnWheel: options.zoomOnWheel,
				infiniteScroll: tracking.enabled || options.infiniteScroll,
				...(tracking.enabled ? { onRangeChange: scheduleRangeHandler(this.containerEl) } : {}),
				...(options.scrollToToday ? { initialScrollTo: "today" as const } : {}),
				allowMove:
					editable && options.allowMove && writable(options.start) && Boolean(this.mutations.date),
				allowResize:
					editable && options.allowResize && writable(options.end) && Boolean(this.mutations.date),
				allowProgressChange: canEditProgress,
				showProgressLabel: options.showProgress,
				editProgressOnBar: options.showProgress && canEditProgress,
				allowLinkCreate: editable && options.allowLinkCreate && Boolean(this.mutations.dependency),
				allowLinkDelete: editable && options.allowLinkDelete && Boolean(this.mutations.dependency),
				allowReorder:
					editable &&
					options.allowReorder &&
					(writable(options.order) || writable(options.parent)) &&
					Boolean(this.mutations.property),
				allowTaskCreate: canAddTask,
				onTasksChange: (tasks) => {
					if (!this.currentOptions?.tracking.conflict) void writer.onTasksChange(tasks);
				},
				onDependencyCreate: (change) => this.relations.fromChart(change, "add"),
				onDependencyDelete: (change) => this.relations.fromChart(change, "remove"),
				onTaskMove: (change) =>
					!this.currentOptions?.tracking.conflict && writer.onTaskMove(change),
				onTaskCreate: (draft) => {
					if (!this.currentOptions?.tracking.conflict) void writer.onTaskCreate(draft);
				},
			},
		};
		this.lastModel = model;
		this.chart.update(model);
		if (tracking.enabled && options.showTooltip)
			this.clearHover = mountScheduleHover(
				this.containerEl,
				mapped.schedules,
				tracking.comparison,
				taskNames,
				new Map(
					chartTasks.map((task) => [
						task.id,
						task.dependencies
							?.map((dep) => dep.type + " · " + (taskNames.get(dep.targetId) ?? dep.targetId))
							.join(", ") ?? "",
					]),
				),
				tracking.showPerformance,
			);
		if (tracking.enabled)
			this.clearTracks = mountScheduleTracks(this.containerEl, trackSchedules, {
				...tracking,
				showProgress: false,
				nativeActualIds,
				showForecast: dual && tracking.showForecast,
				taskNames,
			});
		if (mayEditActual) {
			const allowed = new Map(
				[...mapped.schedules].filter(
					([id, input]) => !nativeActualIds.has(id) && !phaseIds.has(id) && !input.milestone,
				),
			);
			this.clearGestures = mountActualGestures(this.containerEl, allowed, saveActualRange);
		}
		if (this.activeScale === null) this.activeScale = options.scale;
		else if (this.activeScale !== options.scale) {
			this.activeScale = options.scale;
			this.chart.setScale(options.scale);
		}
		this.toolbar.update(this.activeScale, canAddTask);
	}

	private setScale(scale: GanttOptions["scale"]): void {
		this.chart.setScale(scale);
		this.persistScale(scale);
	}

	private persistScale(scale: GanttOptions["scale"]): void {
		this.activeScale = scale;
		this.setTodayOffset(scale);
		this.toolbar.update(scale, Boolean(this.lastModel?.props.allowTaskCreate));
		if (this.config.get("ganttScale") !== scale) this.config.set("ganttScale", scale);
	}

	private setTodayOffset(scale: GanttOptions["scale"]): void {
		this.containerEl.style.setProperty(
			"--gantt-local-today-offset",
			`${localTodayOffsetPx(scale, new Date().getTimezoneOffset())}px`,
		);
	}

	private parentIds(): string[] {
		if (!this.lastModel) return [];
		const ids = new Set(
			this.lastModel.tasks.map((task) => task.parentId).filter((id): id is string => id !== null),
		);
		return this.lastModel.tasks.map((task) => task.id).filter((id) => ids.has(id));
	}

	private setCollapsed(ids: string[]): void {
		if (!this.lastModel) return;
		this.lastModel = { ...this.lastModel, props: { ...this.lastModel.props, collapsedIds: ids } };
		this.chart.update(this.lastModel);
		this.persistCollapsed(ids);
	}

	private persistCollapsed(ids: string[]): void {
		const value = JSON.stringify(ids);
		if (this.config.get("ganttCollapsedIds") !== value) this.config.set("ganttCollapsedIds", value);
	}

	/**
	 * A base saved by an earlier version of this view (the released Frappe Gantt, or a development build)
	 * keeps its settings under other names. Copy them to the permanent keys once, and say so, so the option
	 * panel matches what the chart shows.
	 */
	private importLegacyOptions(): void {
		if (this.legacyOptionsChecked) return;
		this.legacyOptionsChecked = true;
		const imported = migrateLegacyOptions(this.config);
		if (imported.length > 0) {
			new Notice(
				`Gantt imported ${imported.length} setting${imported.length === 1 ? "" : "s"} from an earlier version of this view. ${this.config.get("ganttReadOnly") === false ? "" : " The chart stays read-only until you turn off Read only."}`,
			);
		}
	}

	private revertTaskArray(tasks: Task[]): void {
		if (this.lastModel) this.lastModel = { ...this.lastModel, tasks };
		this.chart.revert(tasks);
	}

	private renderTaskArray(tasks: Task[]): void {
		if (!this.lastModel) return;
		this.lastModel = { ...this.lastModel, tasks };
		this.chart.update(this.lastModel);
	}

	/** Only the primitives that affect the chart's rendered output (spec §2.2). */
	private buildRenderSignatureInput(
		options: GanttOptions,
		visibleProperties: readonly string[],
	): RenderSignatureInput {
		const entries = this.data.groupedData.flatMap(
			(group: { entries: { file: { path: string; stat?: { mtime: number } } }[] }) =>
				group.entries.map((entry) => ({
					path: entry.file.path,
					mtime: entry.file.stat?.mtime ?? 0,
				})),
		);
		const groupedData = this.data.groupedData as { hasKey(): boolean; key?: unknown }[];
		const groupKeys = groupedData.map((group) => (group.hasKey() ? String(group.key) : ""));
		return {
			entries,
			order: visibleProperties,
			groupKeys,
			config: {
				...options,
				tracking: JSON.stringify(options.tracking),
				minute:
					options.tracking.enabled && !options.tracking.cutoff
						? Math.floor(Date.now() / 60000)
						: undefined,
			},
		};
	}

	private mutationProperties(groups: readonly EntrySnapshotGroup[], options: GanttOptions) {
		const entries = groups.flatMap((group) => group.entries);
		const dateType = (property: string | null): GanttPropertyDateType => {
			if (!property) return "date";
			return entries.some((entry) => {
				const value = entry.values.get(property);
				return value?.kind === "date" && value.hasTime;
			})
				? "datetime"
				: "date";
		};
		const entryDateType = (
			entry: EntrySnapshotGroup["entries"][number],
			property: string | null,
		): GanttPropertyDateType => {
			const value = property ? entry.values.get(property) : undefined;
			return value?.kind === "date" && value.hasTime ? "datetime" : "date";
		};
		const dependencyStorage = (property: string | null): "list" | "text" =>
			property && PropertyTypeService.getObsidianPropertyType(property, this.app) === "text"
				? "text"
				: "list";
		const typedLinks: GanttMutationPlanOptions["typedLinks"] = {};
		for (const type of ["SS", "FF", "SF"] as const) {
			const property = relationProperty(options, type);
			if (property)
				typedLinks[type] = {
					id: property,
					storage: dependencyStorage(property),
					current: new Map(
						entries.map((entry) => [entry.path, this.storedProperty(entry, property)]),
					),
				};
		}
		return {
			...(options.start ? { start: { id: options.start, type: dateType(options.start) } } : {}),
			...(options.end ? { end: { id: options.end, type: dateType(options.end) } } : {}),
			progress: options.progress ?? undefined,
			parent: options.parent ?? undefined,
			order: options.order ?? undefined,
			dependsOn: options.dependsOn ?? undefined,
			// A List-type property cannot read several links back from one text value, so lists are the
			// default; only a property Obsidian types as plain text keeps the comma-string shape.
			dependsStorage: dependencyStorage(options.dependsOn),
			typedLinks,
			dateTypes: new Map(
				entries.map((entry) => [
					entry.path,
					{
						start: entryDateType(entry, options.start),
						end: entryDateType(entry, options.end),
					},
				]),
			),
			currentOrder: new Map(
				entries.map((entry) => {
					const value = options.order ? entry.values.get(options.order) : undefined;
					return [entry.path, value?.kind === "number" ? value.value : null] as const;
				}),
			),
			currentDependsOn: new Map(
				entries.map(
					(entry) => [entry.path, this.storedProperty(entry, options.dependsOn)] as const,
				),
			),
			resolveLink: (target: string, sourcePath?: string) =>
				sourcePath
					? (this.app.metadataCache.getFirstLinkpathDest(target, sourcePath)?.path ?? null)
					: null,
			// Write links the way Obsidian would (shortest path, per the vault's link settings), not as
			// full vault paths. Anything but a wikilink falls back to one, since parsing reads wikilinks.
			formatLink: (targetPath: string, sourcePath: string) => {
				const file = this.app.vault.getAbstractFileByPath(targetPath);
				const generated =
					file instanceof TFile ? this.app.fileManager.generateMarkdownLink(file, sourcePath) : "";
				return /^[[[^[]]+]]$/.test(generated) ? generated : toGanttWikiLink(targetPath);
			},
		};
	}

	/** Plan dates and links as written in the notes, in one form for every comparison. */
	private storedPlans(
		entries: readonly EntrySnapshot[],
		options: GanttOptions,
	): Map<string, StoredPlan> {
		const date = (entry: EntrySnapshot, property: string | null, boundary: "start" | "end") => {
			const raw = this.storedProperty(entry, property);
			if (typeof raw !== "string") return undefined;
			const type = /\d[T ]\d/.test(raw) ? "datetime" : "date";
			const chart = readGanttDate(raw, type, boundary);
			return (chart && writeGanttDate(chart, type, boundary)) || undefined;
		};
		return new Map(
			entries.map((entry) => {
				const links = parseGanttDependencies(
					{
						FS: this.storedProperty(entry, options.dependsOn),
						SS: this.storedProperty(entry, options.dependsOnSS),
						FF: this.storedProperty(entry, options.dependsOnFF),
						SF: this.storedProperty(entry, options.dependsOnSF),
					},
					(target) => this.app.metadataCache.getFirstLinkpathDest(target, entry.path)?.path ?? null,
				);
				return [
					entry.path,
					{
						start: date(entry, options.start, "start"),
						end: date(entry, options.end, "end"),
						links: links
							.map((link) => `${link.type}:${link.targetId}`)
							.sort()
							.join("|"),
					},
				];
			}),
		);
	}

	/** Reads what Bases and the notes hold now, which a held refresh has not rendered yet. */
	private readStored(ids: readonly string[]): ReadonlyMap<string, StoredPlan> {
		const options = this.currentOptions;
		if (!options || !this.data?.groupedData) return new Map();
		const wanted = new Set(ids);
		const entries = createEntrySnapshotGroups(
			this.data.groupedData,
			ganttRequestedProperties(options, []),
		)
			.flatMap((group) => group.entries)
			.filter((entry) => wanted.has(entry.path));
		return this.storedPlans(entries, options);
	}

	private async confirmShift(plan: ShiftPlan, noteCount: number): Promise<ShiftChoice> {
		// The writer keeps the unshifted tasks until the choice is made.
		const before = this.writer?.tasks ?? [];
		const { criticalInput } = this.shiftState;
		const changed = [...plan.directIds, ...plan.shifts.map((shift) => shift.id)];
		const impact = criticalInput
			? compareCriticalPath(criticalInput(before), criticalInput(plan.tasks), changed)
			: null;
		const text = scheduleText(this.currentOptions?.tracking.indonesian ?? false);
		const preview = buildShiftPreview(before, plan, noteCount, impact, text);
		this.shiftDialog = openShiftConfirm(this.app, preview, text.shift);
		try {
			return await this.shiftDialog.result;
		} finally {
			this.shiftDialog = null;
		}
	}

	/** The note's own text: Bases reports normalized links without aliases. */
	private storedProperty(entry: EntrySnapshot, property: string | null): unknown {
		if (!property) return undefined;
		const file = this.app.vault.getAbstractFileByPath(entry.path);
		const frontmatter =
			file instanceof TFile ? this.app.metadataCache.getFileCache(file)?.frontmatter : undefined;
		const key = property.slice("note.".length);
		return frontmatter && Object.hasOwn(frontmatter, key)
			? frontmatter[key]
			: storedValue(entry.values.get(property));
	}

	private async createTask(
		draft: GanttTaskDraft,
		options: GanttOptions,
		dateType: GanttPropertyDateType,
	): Promise<void> {
		if (!options.start || options.start.startsWith("formula."))
			throw new Error("Configure a writable Start date property first.");
		if (!this.mutations.fileCreate) throw new Error("File creation capability is unavailable.");
		const fieldName = (property: string) => property.replace(/^note\./, "");
		const propertyDate = (value: string, boundary: "start" | "end") =>
			writeGanttDate(value, dateType, boundary);
		const frontmatter: Record<string, unknown> = {
			[fieldName(options.start)]: propertyDate(draft.startDate, "start"),
		};
		if (options.end && !options.end.startsWith("formula.")) {
			frontmatter[fieldName(options.end)] = propertyDate(draft.endDate, "end");
		}
		const parseUtc = (value: string) =>
			new Date(`${value}${/[zZ]|[+-]\d\d:\d\d$/.test(value) ? "" : "Z"}`);
		const request = await new NoteTemplateService(this.app, {
			templatePath: options.templatePath,
			targetFolder: options.targetFolder,
			titleFormat: options.titleFormat,
		}).prepareNote(
			{
				title: "New note",
				start: parseUtc(draft.startDate),
				end: parseUtc(draft.endDate),
				allDay: dateType === "date",
				frontmatter,
			},
			this.creationFolder,
		);
		const result = await this.mutations.fileCreate.createNote(request);
		if (!result.ok) throw new Error(result.message);
	}

	onunload(): void {
		this.scheduleEditsActive = false;
		this.writer?.dispose();
		this.shiftDialog?.close();
		this.shiftDialog = null;
		this.relations.close();
		this.scheduleSaveQueues.clear();
		if (this.refreshTimer !== undefined) this.runtime.win.clearTimeout(this.refreshTimer);
		this.clearGestures?.();
		this.clearGestures = undefined;
		this.clearTracks?.();
		this.clearHover?.();
		if (this.currentOptions)
			scheduleLegend(this.legend, { ...this.currentOptions.tracking, enabled: false }, () => {});
		this.runtime.dispose();
		this.containerEl.removeClass("unimian-gantt");
		this.containerEl.replaceChildren();
	}
}
