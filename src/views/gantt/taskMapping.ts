// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Parkis Utama

import type { Task, TaskDependency } from "@jaeungkim/gantt-chart";
import type { EntrySnapshot } from "../../core/entries/EntrySnapshot";
import type { NormalizedValue } from "../../core/entries/NormalizedValue";
import { readGanttDate } from "../../core/gantt/dates";
import { parseGanttDependencies, wikiLinkText } from "../../core/gantt/dependencies";
import type { UndatedNote } from "../../core/gantt/linkCoverage";
import { buildPhaseTree, type PhaseGroup, type PhaseInput } from "../../core/gantt/phases";
import { parseGanttProgress } from "../../core/gantt/progress";
import type { MilestoneKind, ScheduleInput } from "../../core/gantt/scheduleTracking";
import { compareSequence } from "../../core/gantt/sequence";
import type { EntrySnapshotGroup } from "../../platform/bases/entrySnapshotAdapter";
import type { GanttOptions, GanttScale } from "./options";

export const MILESTONE_CLASS = "unimian-gantt-milestone";

export interface GanttMappingServices {
	resolveLink(target: string, sourcePath: string): { path: string; name: string } | null;
	resolveColor(entry: EntrySnapshot, category: string | null): string | null;
}
export interface GanttUnresolvedLink {
	path: string;
	target: string;
}
export interface GanttMappingResult {
	schedules: Map<string, ScheduleInput>;
	tasks: Task[];
	unscheduled: EntrySnapshot[];
	fixedStart: ReadonlySet<string>;
	cycles: string[];
	/** Links stored on undated phase notes, keyed by their drawn phase row. */
	phaseDependencies: ReadonlyMap<string, readonly TaskDependency[]>;
	/** Undated notes without a chart row. */
	undated: ReadonlyMap<string, UndatedNote>;
	/** Depends on links that name no note in the vault (links to notes filtered out of the Base are not listed). */
	unresolved: GanttUnresolvedLink[];
}

function text(value: NormalizedValue | undefined): string | null {
	if (!value || value.kind === "missing") return null;
	if (value.kind === "text" || value.kind === "date") return value.value;
	if (value.kind === "number" || value.kind === "boolean") return String(value.value);
	if (value.kind === "link") return value.target;
	if (value.kind === "file") return value.path;
	return null;
}

function rawDependency(value: NormalizedValue | undefined): unknown {
	if (!value || value.kind === "missing") return undefined;
	if (value.kind === "list")
		return value.items
			.map((item) => (item.kind === "link" ? wikiLinkText(item.target) : text(item)))
			.filter(Boolean);
	if (value.kind === "link") return wikiLinkText(value.target);
	return text(value);
}

function groupLabel(value: NormalizedValue): string {
	return text(value) ?? "No value";
}

function addScaleStep(value: string, scale: GanttScale): string {
	const date = new Date(`${value}:00Z`);
	if (scale === "year") date.setUTCFullYear(date.getUTCFullYear() + 1);
	else if (scale === "quarter") date.setUTCMonth(date.getUTCMonth() + 3);
	else if (scale === "month") date.setUTCMonth(date.getUTCMonth() + 1);
	else date.setUTCDate(date.getUTCDate() + (scale === "week" ? 7 : 1));
	return date.toISOString().slice(0, 16);
}

function spanForChildren(
	id: string,
	tasks: ReadonlyMap<string, Task>,
	children: ReadonlyMap<string, string[]>,
): { start: string; end: string } | null {
	const spans: Array<{ start: string; end: string }> = [];
	for (const child of children.get(id) ?? []) {
		const task = tasks.get(child);
		if (task) spans.push({ start: task.startDate, end: task.endDate });
		else {
			const span = spanForChildren(child, tasks, children);
			if (span) spans.push(span);
		}
	}
	if (spans.length === 0) return null;
	const starts = spans.map((span) => span.start);
	const ends = spans.map((span) => span.end);
	return { start: starts.sort()[0]!, end: ends.sort().at(-1)! };
}

export function mapSnapshotsToGanttTasks(
	groups: readonly EntrySnapshotGroup[],
	options: GanttOptions,
	services: GanttMappingServices,
	grouped = false,
): GanttMappingResult {
	const schedules = new Map<string, ScheduleInput>();
	const entries = groups.flatMap((group) => group.entries);
	const groupByPath = new Map<string, PhaseGroup | null>();
	for (const [index, group] of groups.entries())
		for (const entry of group.entries) {
			groupByPath.set(
				entry.path,
				grouped ? { key: `${index}:${groupLabel(group.key)}`, label: groupLabel(group.key) } : null,
			);
		}
	const phaseInputs: PhaseInput[] = entries.map((entry) => {
		const parentTarget = options.parent ? text(entry.values.get(options.parent)) : null;
		const resolved = parentTarget ? services.resolveLink(parentTarget, entry.path) : null;
		const orderValue = options.order ? entry.values.get(options.order) : undefined;
		return {
			id: entry.path,
			name: options.label
				? (text(entry.values.get(options.label)) ?? entry.basename)
				: entry.basename,
			group: options.phases ? groupByPath.get(entry.path) : null,
			parent:
				options.phases && parentTarget
					? {
							id: resolved?.path ?? parentTarget,
							name: resolved?.name ?? parentTarget,
							resolved: resolved !== null,
						}
					: null,
			order: orderValue?.kind === "number" ? orderValue.value : null,
		};
	});
	const phaseTree = buildPhaseTree(phaseInputs, options.order !== null);
	const phaseById = new Map(phaseTree.nodes.map((node) => [node.id, node]));
	const tasks = new Map<string, Task>();
	const unscheduled: EntrySnapshot[] = [];
	const fixedStart = new Set<string>();
	// A note with child tasks is drawn as a phase, whatever its category.
	const phaseIds = new Set(phaseTree.nodes.map((node) => node.parentId));
	const unresolved: GanttUnresolvedLink[] = [];
	const phaseDependencies = new Map<string, readonly TaskDependency[]>();
	const undated = new Map<string, UndatedNote>();

	const dependenciesFor = (entry: EntrySnapshot, reportUnresolved: boolean) => {
		const dependency = (id: string | null) => rawDependency(id ? entry.values.get(id) : undefined);
		return parseGanttDependencies(
			{
				FS: dependency(options.dependsOn),
				SS: dependency(options.dependsOnSS),
				FF: dependency(options.dependsOnFF),
				SF: dependency(options.dependsOnSF),
			},
			(target) => services.resolveLink(target, entry.path)?.path ?? null,
			reportUnresolved ? (target) => unresolved.push({ path: entry.path, target }) : undefined,
		);
	};

	for (const entry of entries) {
		const tracking = options.tracking;
		if (tracking.enabled) {
			const raw = (id: string | null) => {
				const value = id ? entry.values.get(id) : undefined;
				if (!value || value.kind === "missing") return undefined;
				// Obsidian may add ":00" seconds; tracking works in minutes, so nothing is lost.
				return (text(value) ?? "Invalid date").replace(/(T\d\d:\d\d):00(?:\.0+)?$/, "$1");
			};
			const progress = options.progress ? entry.values.get(options.progress) : undefined;
			const category = tracking.milestoneProperty
				? text(entry.values.get(tracking.milestoneProperty))
				: null;
			let milestone: MilestoneKind | undefined;
			if (category !== null) {
				if (tracking.milestoneValue !== undefined && category === tracking.milestoneValue)
					milestone = "deadline";
				else if (
					tracking.milestoneEventValue !== undefined &&
					category === tracking.milestoneEventValue
				)
					milestone = "event";
			}
			schedules.set(entry.path, {
				milestone,
				indonesian: tracking.indonesian || undefined,
				plannedStart: raw(options.start),
				plannedEnd: raw(options.end),
				baselineStart: raw(tracking.baselineStart),
				baselineEnd: raw(tracking.baselineEnd),
				actualStart: raw(tracking.actualStart),
				actualEnd: raw(tracking.actualEnd),
				forecastEnd: raw(tracking.forecastEnd),
				cutoff: tracking.cutoff,
				progress: parseGanttProgress(text(progress)),
			});
		}
		const startValue = options.start ? entry.values.get(options.start) : undefined;
		const endValue = options.end ? entry.values.get(options.end) : undefined;
		const drawnMilestone =
			schedules.get(entry.path)?.milestone !== undefined && !phaseIds.has(entry.path);
		// Without a stored start the finish stands in for it. The stand-in is never written.
		const fixedMilestone =
			drawnMilestone && (!startValue || startValue.kind === "missing") && endValue?.kind === "date";
		const startDate = fixedMilestone ? endValue : startValue;
		const dateType = startDate?.kind === "date" && startDate.hasTime ? "datetime" : "date";
		const startSource = startDate?.kind === "date" ? startDate.value : null;
		const start = startSource === null ? null : readGanttDate(startSource, dateType, "start");
		if (startSource === null || !start) {
			unscheduled.push(entry);
			undated.set(entry.path, {
				dependencies: dependenciesFor(entry, phaseIds.has(entry.path)),
				parentId: phaseById.get(entry.path)?.parentId ?? null,
			});
			continue;
		}
		let end =
			endValue?.kind === "date"
				? readGanttDate(endValue.value, endValue.hasTime ? "datetime" : "date", "end")
				: null;
		if (fixedMilestone) fixedStart.add(entry.path);
		if (!end)
			end =
				dateType === "date"
					? readGanttDate(startSource, "date", "end")!
					: addScaleStep(start, options.scale);
		const dependencies = dependenciesFor(entry, true);
		const formulaDates = Boolean(
			options.start?.startsWith("formula.") || options.end?.startsWith("formula."),
		);
		const category = options.colorBy ? text(entry.values.get(options.colorBy)) : null;
		const phase = phaseById.get(entry.path)!;
		const progress = parseGanttProgress(
			options.progress ? text(entry.values.get(options.progress)) : undefined,
			options.showProgress,
		);
		const color = services.resolveColor(entry, category);
		tasks.set(entry.path, {
			id: entry.path,
			name: phase.name,
			startDate: start,
			endDate: end,
			parentId: options.phases ? phase.parentId : null,
			sequence: phase.sequence,
			...(progress === undefined ? {} : { progress }),
			...(color ? { color } : {}),
			...(drawnMilestone ? { className: MILESTONE_CLASS } : {}),
			...(dependencies.length ? { dependencies } : {}),
			allowMove: formulaDates || fixedMilestone ? false : undefined,
			allowResize: formulaDates || fixedMilestone ? false : undefined,
		});
	}

	const children = new Map<string, string[]>();
	for (const node of phaseTree.nodes)
		if (node.parentId) {
			const list = children.get(node.parentId);
			if (list) list.push(node.id);
			else children.set(node.parentId, [node.id]);
		}
	for (const node of [...phaseTree.nodes].reverse()) {
		if (tasks.has(node.id)) continue;
		const span = spanForChildren(node.id, tasks, children);
		if (!span) continue;
		tasks.set(node.id, {
			id: node.id,
			name: node.name,
			startDate: span.start,
			endDate: span.end,
			parentId: node.parentId,
			sequence: node.sequence,
			readOnly: node.synthetic,
			allowMove: false,
			allowResize: false,
			allowProgressChange: false,
			allowLinkCreate: false,
			allowLinkDelete: false,
			allowReorder: false,
		});
	}
	for (const [id, note] of undated) {
		// An undated phase gets its row from its children. Its links stay off the chart task, because a
		// shift would otherwise treat the row as a dated note.
		if (tasks.has(id)) {
			if (note.dependencies.length) phaseDependencies.set(id, note.dependencies);
			undated.delete(id);
			continue;
		}
		let parentId = note.parentId;
		while (parentId && !tasks.has(parentId)) parentId = phaseById.get(parentId)?.parentId ?? null;
		undated.set(id, { ...note, parentId });
	}
	return {
		schedules,
		tasks: [...tasks.values()].sort((a, b) => compareSequence(a.sequence, b.sequence)),
		unscheduled,
		fixedStart,
		cycles: phaseTree.cycles,
		unresolved,
		phaseDependencies,
		undated,
	};
}
