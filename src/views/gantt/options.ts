// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Parkis Utama

import type { DependencyType } from "@jaeungkim/gantt-chart";
import type { BasesAllOptions, BasesPropertyId, BasesViewConfig, TFile } from "obsidian";
import * as obsidian from "obsidian";
import type { ScheduleField } from "../../core/gantt/scheduleEvidence";
import { ViewConfigReader } from "../../platform/bases/ViewConfigReader";

export const GANTT_SCALES = ["day", "week", "month", "quarter", "year"] as const;
export type GanttScale = (typeof GANTT_SCALES)[number];
export const GANTT_DEPENDENCY_SHIFTS = ["none", "overlap", "maintain-gap"] as const;
export type GanttDependencyShift = (typeof GANTT_DEPENDENCY_SHIFTS)[number];

export function readCollapsedIds(value: unknown): string[] {
	if (typeof value !== "string" || value.length === 0) return [];
	try {
		const parsed: unknown = JSON.parse(value);
		return Array.isArray(parsed)
			? [...new Set(parsed.filter((id): id is string => typeof id === "string"))]
			: [];
	} catch {
		return [];
	}
}

function trackingProperties(r: ViewConfigReader) {
	return {
		baselineStart: r.getPropertyId("ganttBaselineStart"),
		baselineEnd: r.getPropertyId("ganttBaselineEnd"),
		actualStart: r.getPropertyId("ganttActualStart"),
		actualEnd: r.getPropertyId("ganttActualEnd"),
		forecastEnd: r.getPropertyId("ganttForecastEnd"),
		milestoneProperty: r.getPropertyId("ganttMilestoneProperty"),
	};
}

function readTracking(r: ViewConfigReader) {
	const fields = trackingProperties(r);
	const enabled = r.getBoolean("ganttTracking", false);
	const protectedIds = Object.values(fields).filter((id) => id !== null);
	const writable = [
		"Start",
		"End",
		"Progress",
		"DependencyFS",
		"DependencySS",
		"DependencyFF",
		"DependencySF",
		"Parent",
		"Order",
	].map((key) => r.getPropertyId("gantt" + key));
	const conflict = enabled && protectedIds.some((id) => writable.includes(id));
	const baseline = fields.baselineStart && fields.baselineEnd;
	const plan = r.getPropertyId("ganttStart") && r.getPropertyId("ganttEnd");
	const fallback = baseline ? (plan ? "both" : "baseline") : "plan";
	const language = r.getEnum("ganttTrackingLanguage", ["auto", "en", "id"] as const, "auto");
	const indonesian =
		language === "id" ||
		(enabled &&
			language === "auto" &&
			"getLanguage" in obsidian &&
			obsidian.getLanguage() === "id");
	return {
		...fields,
		indonesian,
		milestoneValue: r.getOptionalString("ganttMilestoneValue")?.trim() || undefined,
		milestoneEventValue: r.getOptionalString("ganttMilestoneEventValue")?.trim() || undefined,
		enabled,
		conflict,
		comparison: r.getEnum("ganttComparison", ["both", "baseline", "plan"] as const, fallback),
		cutoff: r.getOptionalString("ganttCutoff")?.trim() || undefined,
		showBaseline: r.getBoolean("ganttShowBaseline", true),
		showActual: r.getBoolean("ganttShowActual", true),
		editActual: r.getBoolean("ganttEditActual", false),
		showLegend: r.getBoolean("ganttShowLegend", false),
		showPerformance: r.getBoolean("ganttShowPerformance", true),
		showForecast: r.getBoolean("ganttShowForecast", true),
	};
}

export type GanttTracking = ReturnType<typeof readTracking>;

export interface GanttOptions {
	tracking: GanttTracking;
	start: BasesPropertyId | null;
	end: BasesPropertyId | null;
	label: BasesPropertyId | null;
	parent: BasesPropertyId | null;
	order: BasesPropertyId | null;
	progress: BasesPropertyId | null;
	colorBy: BasesPropertyId | null;
	dependsOn: BasesPropertyId | null;
	dependsOnSS: BasesPropertyId | null;
	dependsOnFF: BasesPropertyId | null;
	dependsOnSF: BasesPropertyId | null;
	/** Mapped relation types, in FS, SS, FF, SF order. */
	linkTypes: readonly DependencyType[];
	/** Mapped to a note property that no other relation type uses. */
	editableLinkTypes: readonly DependencyType[];
	mixedDependencies: boolean;
	scale: GanttScale;
	showNonWorkingDays: boolean;
	workingWeekdays: string;
	holidays: string;
	snapToWorkingDays: boolean;
	firstDayOfWeek: number;
	zoomOnWheel: boolean;
	infiniteScroll: boolean;
	scrollToToday: boolean;
	phases: boolean;
	showTaskList: boolean;
	showRowNumbers: boolean;
	showDetail: boolean;
	showProgress: boolean;
	showTooltip: boolean;
	criticalPath: boolean;
	rowHeight: number;
	readOnly: boolean;
	allowMove: boolean;
	allowResize: boolean;
	allowProgress: boolean;
	allowLinkCreate: boolean;
	allowLinkDelete: boolean;
	allowReorder: boolean;
	allowTaskCreate: boolean;
	dependencyShift: GanttDependencyShift;
	writePhaseDates: boolean;
	templatePath: string;
	targetFolder: string;
	titleFormat: string;
	collapsedIds: string[];
}

export function editableScheduleFields(
	options: GanttOptions,
): ReadonlyMap<ScheduleField, BasesPropertyId> {
	const { tracking } = options;
	if (
		options.readOnly ||
		!tracking.enabled ||
		!tracking.editActual ||
		tracking.cutoff ||
		tracking.conflict
	)
		return new Map();
	const fields = new Map<ScheduleField, BasesPropertyId>();
	const candidates: Array<[ScheduleField, BasesPropertyId | null]> = [
		["actualStart", tracking.actualStart],
		["actualEnd", tracking.actualEnd],
		["forecastEnd", tracking.forecastEnd],
	];
	const reserved = new Set(
		[
			options.start,
			options.end,
			options.progress,
			options.label,
			options.colorBy,
			options.dependsOn,
			options.dependsOnSS,
			options.dependsOnFF,
			options.dependsOnSF,
			tracking.baselineStart,
			tracking.baselineEnd,
			tracking.milestoneProperty,
		].filter((id) => id !== null),
	);
	for (const [field, id] of candidates) {
		if (!id || !id.startsWith("note.") || reserved.has(id)) continue;
		if (candidates.some(([other, otherId]) => other !== field && otherId === id)) continue;
		fields.set(field, id);
	}
	return fields;
}

export const DEPENDENCY_TYPES = [
	"FS",
	"SS",
	"FF",
	"SF",
] as const satisfies readonly DependencyType[];

export function relationProperty(
	options: Pick<GanttOptions, "dependsOn" | "dependsOnSS" | "dependsOnFF" | "dependsOnSF">,
	type: DependencyType,
): BasesPropertyId | null {
	return {
		FS: options.dependsOn,
		SS: options.dependsOnSS,
		FF: options.dependsOnFF,
		SF: options.dependsOnSF,
	}[type];
}

export function readGanttOptions(config: BasesViewConfig): GanttOptions {
	const r = new ViewConfigReader(config);
	const tracking = readTracking(r);
	const dependsOnSS = r.getPropertyId("ganttDependencySS");
	const dependsOnFF = r.getPropertyId("ganttDependencyFF");
	const dependsOnSF = r.getPropertyId("ganttDependencySF");
	const links = {
		dependsOn: r.getPropertyId("ganttDependencyFS"),
		dependsOnSS,
		dependsOnFF,
		dependsOnSF,
	};
	const linkTypes = DEPENDENCY_TYPES.filter((type) => relationProperty(links, type));
	// A property shared by two types cannot tell which relation a stored link means.
	const editableLinkTypes = linkTypes.filter((type) => {
		const id = relationProperty(links, type);
		return (
			id?.startsWith("note.") &&
			linkTypes.every((other) => other === type || relationProperty(links, other) !== id)
		);
	});
	const mixedDependencies = Boolean(dependsOnSS || dependsOnFF || dependsOnSF);
	const readOnly = tracking.conflict || r.getBoolean("ganttReadOnly", true);
	return {
		tracking,
		start: r.getPropertyId("ganttStart"),
		end: r.getPropertyId("ganttEnd"),
		label: r.getPropertyId("ganttLabel"),
		parent: r.getPropertyId("ganttParent"),
		order: r.getPropertyId("ganttOrder"),
		progress: r.getPropertyId("ganttProgress"),
		colorBy: r.getPropertyId("ganttColorBy"),
		...links,
		linkTypes,
		editableLinkTypes,
		mixedDependencies,
		scale: r.getEnum("ganttScale", GANTT_SCALES, "month"),
		showNonWorkingDays: r.getBoolean("ganttShowNonWorkingDays", true),
		workingWeekdays: r.getString("ganttWorkingWeekdays", "1,2,3,4,5"),
		holidays: r.getOptionalString("ganttHolidays") ?? "",
		snapToWorkingDays: r.getBoolean("ganttSnapToWorkingDays", false),
		firstDayOfWeek: r.getNumber("ganttFirstDayOfWeek", 1),
		zoomOnWheel: r.getBoolean("ganttZoomOnWheel", false),
		infiniteScroll: r.getBoolean("ganttInfiniteScroll", false),
		scrollToToday: r.getBoolean("ganttScrollToToday", true),
		phases: r.getBoolean("ganttPhases", true),
		showTaskList: r.getBoolean("ganttShowTaskList", true),
		showRowNumbers: r.getBoolean("ganttShowRowNumbers", true),
		showDetail: r.getBoolean("ganttShowDetail", true),
		showProgress: r.getBoolean("ganttShowProgress", true),
		showTooltip: r.getBoolean("ganttShowTooltip", true),
		criticalPath: r.getBoolean("ganttCriticalPath", false),
		rowHeight: Math.max(28, Math.min(80, r.getNumber("ganttRowHeight", 40))),
		readOnly,
		allowMove: r.getBoolean("ganttAllowMove", true),
		allowResize: r.getBoolean("ganttAllowResize", true),
		allowProgress: r.getBoolean("ganttAllowProgress", !tracking.enabled),
		allowLinkCreate:
			!readOnly && editableLinkTypes.length > 0 && r.getBoolean("ganttAllowLinkCreate", true),
		allowLinkDelete:
			!readOnly && editableLinkTypes.length > 0 && r.getBoolean("ganttAllowLinkDelete", true),
		allowReorder: r.getBoolean("ganttAllowReorder", true),
		allowTaskCreate: r.getBoolean("ganttAllowTaskCreate", true),
		dependencyShift: mixedDependencies
			? "none"
			: r.getEnum("ganttDependencyShift", GANTT_DEPENDENCY_SHIFTS, "none"),
		writePhaseDates: r.getBoolean("ganttWritePhaseDates", false),
		templatePath: r.getOptionalString("ganttTemplatePath") ?? "",
		targetFolder: r.getOptionalString("ganttTargetFolder") ?? "",
		titleFormat: r.getString("ganttTitleFormat", "New note {{date}}"),
		collapsedIds: readCollapsedIds(r.getOptionalString("ganttCollapsedIds")),
	};
}

const property = (key: string, displayName: string) => ({
	type: "property" as const,
	key,
	displayName,
	placeholder: "Select property...",
});
const toggle = (key: string, displayName: string, value: boolean) => ({
	type: "toggle" as const,
	key,
	displayName,
	default: value,
});

export function getGanttViewOptions(config: BasesViewConfig): BasesAllOptions[] {
	return [
		{
			type: "group",
			displayName: "Properties",
			items: [
				property("ganttStart", "Start date"),
				property("ganttEnd", "End date"),
				property("ganttLabel", "Label"),
				property("ganttParent", "Parent (phase)"),
				property("ganttOrder", "Order"),
				property("ganttProgress", "Progress"),
				property("ganttColorBy", "Color by"),
				property("ganttDependencyFS", "Depends on"),
				property("ganttDependencySS", "Start to start"),
				property("ganttDependencyFF", "Finish to finish"),
				property("ganttDependencySF", "Start to finish"),
			],
		},
		{
			type: "group",
			displayName: "Schedule tracking",
			items: [
				toggle("ganttTracking", "Enable schedule tracking", false),
				property("ganttBaselineStart", "Baseline start"),
				property("ganttBaselineEnd", "Baseline end"),
				property("ganttActualStart", "Actual start"),
				property("ganttActualEnd", "Actual end"),
				property("ganttForecastEnd", "Forecast end"),
				property("ganttMilestoneProperty", "Milestone property"),
				{
					type: "text",
					key: "ganttMilestoneValue",
					displayName: "Milestone deadline value",
					default: "",
					placeholder: "Exact value",
				},
				{
					type: "text",
					key: "ganttMilestoneEventValue",
					displayName: "Milestone event value",
					default: "",
					placeholder: "Exact value",
				},
				{
					type: "dropdown",
					key: "ganttTrackingLanguage",
					displayName: "Tracking language",
					default: "auto",
					options: { auto: "Automatic", en: "English", id: "Bahasa Indonesia" },
				},
				{
					type: "dropdown",
					key: "ganttComparison",
					displayName: "Compare against",
					default: "auto",
					options: { auto: "Automatic", both: "Both", baseline: "Baseline", plan: "Current plan" },
				},
				{
					type: "text",
					key: "ganttCutoff",
					displayName: "Status date",
					default: "",
					placeholder: "YYYY-MM-DD or YYYY-MM-DDTHH:mm",
				},
				toggle("ganttShowBaseline", "Show baseline", true),
				toggle("ganttShowActual", "Show actual work", true),
				toggle("ganttShowForecast", "Show forecast", true),
				toggle("ganttEditActual", "Edit actual and forecast dates", false),
				toggle("ganttShowLegend", "Show legend", false),
				toggle("ganttShowPerformance", "Show performance", true),
			],
		},
		{
			type: "group",
			displayName: "Timeline",
			items: [
				{
					type: "dropdown",
					key: "ganttScale",
					displayName: "Scale",
					default: "month",
					options: { day: "Day", week: "Week", month: "Month", quarter: "Quarter", year: "Year" },
				},
				toggle("ganttShowNonWorkingDays", "Show non-working days", true),
				{
					type: "text",
					key: "ganttWorkingWeekdays",
					displayName: "Working weekdays",
					default: "1,2,3,4,5",
					placeholder: "1,2,3,4,5",
				},
				{
					type: "text",
					key: "ganttHolidays",
					displayName: "Holidays",
					default: "",
					placeholder: "2026-01-01, 2026-12-25",
				},
				toggle("ganttSnapToWorkingDays", "Snap to working days", false),
				{
					type: "slider",
					key: "ganttFirstDayOfWeek",
					displayName: "First day of week",
					default: 1,
					min: 0,
					max: 6,
					step: 1,
				},
				toggle("ganttZoomOnWheel", "Zoom with Ctrl/Cmd + wheel", false),
				toggle("ganttInfiniteScroll", "Infinite scroll", false),
				toggle("ganttScrollToToday", "Scroll to today on open", true),
			],
		},
		{
			type: "group",
			displayName: "Layout",
			items: [
				toggle("ganttPhases", "Phases", true),
				toggle("ganttShowTaskList", "Task list", true),
				toggle("ganttShowRowNumbers", "Row numbers", true),
				toggle("ganttShowDetail", "Detail panel", true),
				toggle("ganttShowProgress", "Show progress", true),
				toggle("ganttShowTooltip", "Tooltip", true),
				toggle("ganttCriticalPath", "Show critical path", false),
				{
					type: "slider",
					key: "ganttRowHeight",
					displayName: "Row height",
					default: 40,
					min: 28,
					max: 80,
					step: 2,
				},
			],
		},
		{
			type: "group",
			displayName: "Editing",
			items: [
				toggle("ganttReadOnly", "Read only", true),
				toggle("ganttAllowMove", "Move bars", true),
				toggle("ganttAllowResize", "Resize bars", true),
				toggle("ganttAllowProgress", "Edit progress", config.get?.("ganttTracking") !== true),
				toggle("ganttAllowLinkCreate", "Draw dependencies", true),
				toggle("ganttAllowLinkDelete", "Delete dependencies", true),
				toggle("ganttAllowReorder", "Reorder rows", true),
				toggle("ganttAllowTaskCreate", "Create by drawing", true),
				{
					type: "dropdown",
					key: "ganttDependencyShift",
					displayName: "When predecessor moves",
					default: "none",
					options: {
						none: "Do not shift automatically",
						overlap: "Shift only when dates overlap",
						"maintain-gap": "Shift and maintain time between tasks",
					},
				},
				toggle("ganttWritePhaseDates", "Write phase dates", false),
			],
		},
		{
			type: "group",
			displayName: "Note template",
			items: [
				{
					type: "file",
					key: "ganttTemplatePath",
					displayName: "Template note",
					default: "",
					placeholder: "Templates/Note.md",
					filter: (file: TFile) => file.extension === "md",
				},
				{
					type: "folder",
					key: "ganttTargetFolder",
					displayName: "Target folder",
					default: "",
					placeholder: "Leave blank to follow Base",
				},
				{
					type: "text",
					key: "ganttTitleFormat",
					displayName: "Title format",
					default: "New note {{date}}",
					placeholder: "New note {{date}}",
				},
			],
		},
	];
}

export function ganttRequestedProperties(
	options: GanttOptions,
	visibleProperties: readonly BasesPropertyId[] = [],
): BasesPropertyId[] {
	return [
		...new Set(
			[
				options.start,
				options.end,
				options.label,
				options.parent,
				options.order,
				options.progress,
				options.colorBy,
				options.dependsOn,
				options.dependsOnSS,
				options.dependsOnFF,
				options.dependsOnSF,
				...(options.tracking.enabled
					? [
							options.tracking.baselineStart,
							options.tracking.baselineEnd,
							options.tracking.actualStart,
							options.tracking.actualEnd,
							options.tracking.forecastEnd,
							options.tracking.milestoneProperty,
						]
					: []),
				...visibleProperties,
			].filter((id): id is BasesPropertyId => id !== null),
		),
	];
}
