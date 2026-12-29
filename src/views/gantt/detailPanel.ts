// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Parkis Utama

import type { GanttDetailRenderProps, Task, TaskDependency } from "@jaeungkim/gantt-chart";
import { type ComponentChild, h } from "preact";
import type { NormalizedValue } from "../../core/entries/NormalizedValue";
import { type GanttPropertyDateType, readGanttDate, writeGanttDate } from "../../core/gantt/dates";
import type { ScheduleField } from "../../core/gantt/scheduleEvidence";
import {
	type GanttDependencyInfo,
	type GanttLinkedTask,
	renderDependencySection,
} from "./detailDependencies";
import {
	renderHealthSummary,
	renderPerformanceSection,
	renderScheduleGrid,
} from "./detailSchedule";
import type { ScheduleSelection } from "./scheduleReport";
import { scheduleText } from "./scheduleText";

export type { GanttDependencyInfo, GanttLinkedTask } from "./detailDependencies";

const ZONED_DATE = /(?:Z|[+-]\d{2}:\d{2})$/i;
const DURATION = /^\s*(\d+(?:\.\d+)?)\s*([mhd])\s*$/i;

export interface GanttDetailEntry {
	dateProperties: { start: string | null; end: string | null };
	dateTypes: { start: GanttPropertyDateType; end: GanttPropertyDateType };
	propertyNames: ReadonlyMap<string, string>;
	values: ReadonlyMap<string, NormalizedValue>;
	visibleProperties: readonly string[];
}

export interface GanttDetailPanelOptions {
	schedule?: ScheduleSelection;
	scheduleFields?: Readonly<
		Record<ScheduleField, { type: GanttPropertyDateType; editable: boolean; reason?: string }>
	>;
	/** Resolves to a translated error, or null when saved. */
	onScheduleDate?: (field: ScheduleField, value: string | null) => Promise<string | null>;
	onPlanFinish?: (taskId: string, value: string | null) => Promise<string | null>;
	fixedStartMilestone?: boolean;
	dependencyShiftActive?: boolean;
	openSections: Set<"performance" | "dependencies" | "properties">;
	trackingProperties?: Readonly<
		Partial<Record<"baselineStart" | "baselineEnd" | ScheduleField | "milestone", string>>
	>;
	/** Only a date fixed by the view. */
	statusDate?: string;
	dependencyInfo?: (taskId: string) => GanttDependencyInfo;
	taskName?: (taskId: string) => string | null;
	canEditEnd: boolean;
	canEditDependencies: boolean;
	canEditProgress: boolean;
	canEditStart: boolean;
	dependsOnProperty: string | null;
	/** Every mapped relation property; the dependency section already shows their links. */
	dependencyProperties?: readonly (string | null)[];
	entry: GanttDetailEntry | null;
	localTimeZone: string;
	/** `event` carries the modifier keys, so Ctrl/Cmd, Alt and Shift pick the destination pane. */
	onOpenNote: (path: string, event?: MouseEvent) => void;
	onExactDateUpdate: (
		taskId: string,
		boundary: "start" | "end",
		type: GanttPropertyDateType,
	) => void;
	onRemoveDependency: (taskId: string, dependency: TaskDependency) => boolean;
	progressProperty: string | null;
}

function inputDate(value: string, type: GanttPropertyDateType, boundary: "start" | "end"): string {
	return writeGanttDate(value, type, boundary) ?? "";
}

function chartDate(
	value: string,
	type: GanttPropertyDateType,
	boundary: "start" | "end",
): string | null {
	return readGanttDate(value, type, boundary);
}

/**
 * Chart dates are floating UTC: plain after a Bases echo (`2026-10-02`, `2026-10-02T09:00`), but
 * ISO with a trailing Z straight after an edit. Appending another Z to the latter is NaN, which
 * blanked the Duration field and made typing a duration a silent no-op.
 */
function chartMilliseconds(value: string): number {
	return Date.parse(ZONED_DATE.test(value) ? value : `${value}Z`);
}

function durationMilliseconds(start: string, end: string): number {
	return chartMilliseconds(end) - chartMilliseconds(start);
}

function durationLabel(start: string, end: string): string {
	const milliseconds = durationMilliseconds(start, end);
	if (!Number.isFinite(milliseconds)) return "";
	if (milliseconds % 86_400_000 === 0) return `${milliseconds / 86_400_000}d`;
	if (milliseconds % 3_600_000 === 0) return `${milliseconds / 3_600_000}h`;
	return `${Math.round(milliseconds / 60_000)}m`;
}

function durationEnd(start: string, value: string, dateType: GanttPropertyDateType): string | null {
	const match = DURATION.exec(value);
	if (!match) return null;
	const amount = Number(match[1]);
	const unit = match[2]!.toLowerCase();
	if (
		!Number.isFinite(amount) ||
		amount < 0 ||
		(dateType === "date" && (unit !== "d" || !Number.isInteger(amount) || amount < 1))
	)
		return null;
	const multiplier = unit === "d" ? 86_400_000 : unit === "h" ? 3_600_000 : 60_000;
	const startTime = chartMilliseconds(start);
	return Number.isFinite(startTime)
		? new Date(startTime + amount * multiplier).toISOString()
		: null;
}

function valueText(value: NormalizedValue | undefined): string {
	if (!value || value.kind === "missing") return "—";
	if (value.kind === "text" || value.kind === "date") return value.value;
	if (value.kind === "number" || value.kind === "boolean") return String(value.value);
	if (value.kind === "link") return value.display ?? value.target;
	if (value.kind === "file") return value.path;
	if (value.kind === "list") return value.items.map(valueText).join(", ");
	return "Unsupported value";
}

function hasZonedDate(entry: GanttDetailEntry | null): boolean {
	if (!entry) return false;
	return [entry.dateProperties.start, entry.dateProperties.end].some((property) => {
		const value = property ? entry.values.get(property) : undefined;
		return value?.kind === "date" && value.hasTime && ZONED_DATE.test(value.value);
	});
}

function field(label: string, control: ComponentChild): ComponentChild {
	return h(
		"label",
		{ class: "unimian-gantt-detail__field" },
		h("span", { class: "unimian-gantt-detail__label" }, label),
		control,
	);
}

export function renderGanttDetail(
	props: GanttDetailRenderProps,
	options: GanttDetailPanelOptions,
): ComponentChild {
	const task = props.task as Task;
	const entry = options.entry;
	const startType = entry?.dateTypes.start ?? "date";
	const endType = entry?.dateTypes.end ?? startType;
	const editableEndType: GanttPropertyDateType = startType === "datetime" ? "datetime" : endType;
	const editableStart = options.canEditStart && !task.readOnly && task.allowMove !== false;
	const editableEnd = options.canEditEnd && !task.readOnly && task.allowResize !== false;
	const fixedStartMilestone = Boolean(options.fixedStartMilestone);
	const planFinishType: GanttPropertyDateType = options.schedule?.input.plannedEnd?.includes("T")
		? "datetime"
		: endType;
	const canEditPlanFinish =
		fixedStartMilestone &&
		options.canEditEnd &&
		!task.readOnly &&
		Boolean(entry?.dateProperties.end?.startsWith("note."));
	const text = scheduleText(Boolean(options.schedule?.input.indonesian));
	const scheduleInputs = new Map<ScheduleField, HTMLInputElement>();
	const updateDate = (boundary: "start" | "end", value: string) => {
		const type = boundary === "start" ? startType : editableEndType;
		const next = chartDate(value, type, boundary);
		if (next) {
			options.onExactDateUpdate(task.id, boundary, type);
			props.update(boundary === "start" ? { startDate: next } : { endDate: next });
		}
	};
	const info = options.dependencyInfo?.(task.id);
	const duration = durationLabel(task.startDate, task.endDate);
	const milestone = Boolean(options.schedule?.input.milestone);
	const startControl = h("input", {
		type: startType === "date" ? "date" : "datetime-local",
		value: inputDate(task.startDate, startType, "start"),
		disabled: !editableStart,
		"aria-label": text.labels.start,
		onChange: (event: Event) =>
			updateDate("start", (event.currentTarget as HTMLInputElement).value),
	});
	const finishControl = h("input", {
		type: editableEndType === "date" ? "date" : "datetime-local",
		value: inputDate(task.endDate, editableEndType, "end"),
		disabled: !editableEnd,
		"aria-label": text.labels.finish,
		onChange: (event: Event) => updateDate("end", (event.currentTarget as HTMLInputElement).value),
	});
	const durationControl = h("input", {
		type: "text",
		value: duration,
		disabled: !editableEnd,
		"aria-label": text.labels.duration,
		onChange: (event: Event) => {
			const input = event.currentTarget as HTMLInputElement;
			const endDate = durationEnd(task.startDate, input.value, editableEndType);
			input.setCustomValidity(
				endDate ? "" : text.durationHelp(startType === "date" && endType === "date"),
			);
			if (endDate) {
				options.onExactDateUpdate(task.id, "end", editableEndType);
				props.update({ endDate });
			}
		},
	});
	const shownAbove = new Set([
		entry?.dateProperties.start,
		entry?.dateProperties.end,
		options.progressProperty,
		options.dependsOnProperty,
		...(options.dependencyProperties ?? []),
		...Object.values(options.trackingProperties ?? {}),
	]);
	const visibleProperties = entry?.visibleProperties.filter(
		(property) => !shownAbove.has(property),
	);
	const toggleSection =
		(section: "performance" | "dependencies" | "properties") => (open: boolean) => {
			if (open) options.openSections.add(section);
			else options.openSections.delete(section);
		};
	return h(
		"div",
		{ class: "unimian-gantt-detail" },
		h(
			"div",
			{ class: "unimian-gantt-detail__header" },
			h(
				"button",
				{
					class: "unimian-gantt-detail__title",
					type: "button",
					"data-note-path": task.id,
					onClick: (event: MouseEvent) => options.onOpenNote(task.id, event),
				},
				task.name,
			),
			h(
				"button",
				{
					class: "clickable-icon unimian-gantt-detail__open",
					type: "button",
					"aria-label": text.labels.openNote,
					"data-note-path": task.id,
					onClick: (event: MouseEvent) => options.onOpenNote(task.id, event),
				},
				"↗",
			),
			h(
				"button",
				{
					class: "clickable-icon unimian-gantt-detail__close",
					type: "button",
					"aria-label": text.labels.close,
					title: text.labels.close,
					onClick: props.close,
				},
				"×",
			),
		),
		options.schedule
			? renderHealthSummary({
					schedule: options.schedule,
					text,
					statusDate: options.statusDate,
					trackingProperties: options.trackingProperties,
					scheduleFields: options.scheduleFields,
					onFocusField: (field) => scheduleInputs.get(field)?.focus(),
				})
			: null,
		h(
			"div",
			{ class: "unimian-gantt-detail__fields" },
			options.progressProperty
				? field(
						text.labels.progress,
						h("input", {
							type: "number",
							min: 0,
							max: 100,
							step: 1,
							value: task.progress ?? "",
							disabled:
								!options.canEditProgress || task.readOnly || task.allowProgressChange === false,
							onChange: (event: Event) => {
								const { value } = event.currentTarget as HTMLInputElement;
								if (value === "") return;
								props.update({ progress: Math.max(0, Math.min(100, Math.round(Number(value)))) });
							},
						}),
					)
				: null,
			hasZonedDate(entry)
				? h(
						"div",
						{ class: "unimian-gantt-detail__timezone" },
						`${text.labels.localTime} · ${options.localTimeZone}`,
					)
				: null,
		),
		renderScheduleGrid({
			schedule: options.schedule,
			text,
			milestone,
			path: task.id,
			fixedStartMilestone,
			dependencyShiftActive: options.dependencyShiftActive,
			planFinishType,
			canEditPlanFinish,
			onPlanFinish: (value) => options.onPlanFinish?.(task.id, value) ?? Promise.resolve(null),
			scheduleFields: options.scheduleFields,
			onScheduleDate: options.onScheduleDate,
			onFieldRef: (field, input) => {
				if (input) scheduleInputs.set(field, input);
				else scheduleInputs.delete(field);
			},
			startControl:
				options.schedule && milestone && !options.schedule.input.plannedStart ? null : startControl,
			finishControl,
			durationControl,
		}),
		h(
			"div",
			{ class: "unimian-gantt-detail__lower" },
			options.schedule
				? renderPerformanceSection(
						options.schedule,
						text,
						options.openSections.has("performance"),
						toggleSection("performance"),
					)
				: null,
			options.dependsOnProperty || info
				? renderDependencySection({
						task: options.dependsOnProperty ? task : { ...task, dependencies: [] },
						info,
						editable: options.canEditDependencies,
						open: options.openSections.has("dependencies"),
						onToggle: toggleSection("dependencies"),
						text,
						taskName: options.taskName,
						onOpenNote: options.onOpenNote,
						onRemove: (dependency) => {
							if (options.onRemoveDependency(task.id, dependency))
								props.update({
									dependencies: (task.dependencies ?? []).filter((item) => item !== dependency),
								});
						},
					})
				: null,
			h(
				"details",
				{
					open: options.openSections.has("properties"),
					onToggle: (event: Event) =>
						toggleSection("properties")((event.currentTarget as HTMLDetailsElement).open),
					class: "unimian-gantt-detail__properties",
				},
				h("summary", null, text.labels.otherProperties),
				...(visibleProperties ?? []).map((property) =>
					h(
						"div",
						{ class: "unimian-gantt-detail__property", key: property },
						h(
							"span",
							{ class: "unimian-gantt-detail__property-name" },
							entry?.propertyNames.get(property) ?? property,
						),
						h(
							"span",
							{ class: "unimian-gantt-detail__property-value" },
							valueText(entry?.values.get(property)),
						),
					),
				),
			),
		),
	);
}
