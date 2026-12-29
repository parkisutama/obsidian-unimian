// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Parkis Utama

import type { Task } from "@jaeungkim/gantt-chart";
import {
	analyzeCriticalPath,
	type CriticalPathInput,
	type CriticalPathResult,
} from "../../core/gantt/criticalPath";
import { dateSpan } from "../../core/gantt/dependencyRules";
import type { ShiftPlan, ViewShiftBlock } from "../../core/gantt/shiftPlan";
import { formatBoundary, formatShift, type ScheduleText } from "./scheduleText";
import type { ShiftPreview, ShiftPreviewRow } from "./shiftConfirm";

/** Finished, deadline, phase and cycle blocks come from the planner. */
export function viewShiftBlocks(input: {
	taskIds: readonly string[];
	calculatedDates: boolean;
	fixedStart: ReadonlySet<string>;
	missingFinish: ReadonlySet<string>;
}): ReadonlyMap<string, ViewShiftBlock> {
	const blocks = new Map<string, ViewShiftBlock>();
	for (const id of input.taskIds) {
		if (input.calculatedDates) blocks.set(id, "calculated");
		else if (input.fixedStart.has(id)) blocks.set(id, "no-start");
		else if (input.missingFinish.has(id)) blocks.set(id, "no-finish");
	}
	return blocks;
}

export interface CriticalImpact {
	/** Smallest reserve per deadline among the changed tasks. */
	reserves: { deadlineId: string; before?: number; after?: number }[];
	newlyCritical: string[];
	incomplete: boolean;
}

function smallestReserves(
	result: CriticalPathResult,
	ids: readonly string[],
): ReadonlyMap<string, number> {
	const values = new Map<string, number>();
	for (const id of ids) {
		const reserve = result.tasks.get(id)?.reserve;
		if (reserve)
			values.set(
				reserve.deadlineId,
				Math.min(values.get(reserve.deadlineId) ?? reserve.value, reserve.value),
			);
	}
	return values;
}

/** Only the networks of the changed tasks count; another project's gaps say nothing about them. */
function isIncomplete(result: CriticalPathResult, ids: readonly string[]): boolean {
	return ids.some((id) => {
		const task = result.tasks.get(id);
		return Boolean(task && result.networks[task.network]?.incomplete.length);
	});
}

/** Each side needs its own facts, because outdated depends on the planned finish. */
export function compareCriticalPath(
	before: CriticalPathInput,
	after: CriticalPathInput,
	changedIds: readonly string[],
): CriticalImpact {
	const old = analyzeCriticalPath(before);
	const next = analyzeCriticalPath(after);
	if (isIncomplete(old, changedIds) || isIncomplete(next, changedIds))
		return { reserves: [], newlyCritical: [], incomplete: true };
	const oldReserves = smallestReserves(old, changedIds);
	const newReserves = smallestReserves(next, changedIds);
	const deadlineIds = [...new Set([...oldReserves.keys(), ...newReserves.keys()])].sort();
	return {
		reserves: deadlineIds
			.map((deadlineId) => ({
				deadlineId,
				before: oldReserves.get(deadlineId),
				after: newReserves.get(deadlineId),
			}))
			.filter((reserve) => reserve.before !== reserve.after),
		newlyCritical: changedIds.filter(
			(id) => old.tasks.get(id)?.state !== "critical" && next.tasks.get(id)?.state === "critical",
		),
		incomplete: false,
	};
}

/** Shows the finish, or the start when an edit moved only that. */
function previewRow(before: Task, after: Task, text: ScheduleText): ShiftPreviewRow {
	const from = dateSpan(before);
	const to = dateSpan(after);
	const boundary = from.end === to.end ? "start" : "end";
	const delta = to[boundary] - from[boundary];
	return {
		name: after.name,
		from: formatBoundary(from[boundary], boundary, text.locale),
		to: formatBoundary(to[boundary], boundary, text.locale),
		delta: `${delta > 0 ? "+" : ""}${formatShift(delta, text.locale === "id-ID")}`,
	};
}

function impactLines(
	impact: CriticalImpact,
	name: (id: string) => string,
	text: ScheduleText,
): string[] {
	if (impact.incomplete) return [text.shift.incomplete];
	return [
		...impact.reserves.map((reserve) =>
			text.shift.reserve(name(reserve.deadlineId), reserve.before, reserve.after),
		),
		...(impact.newlyCritical.length
			? [text.shift.newlyCritical(impact.newlyCritical.map(name))]
			: []),
	];
}

export function buildShiftPreview(
	before: readonly Task[],
	plan: ShiftPlan,
	noteCount: number,
	impact: CriticalImpact | null,
	text: ScheduleText,
): ShiftPreview {
	const oldById = new Map(before.map((task) => [task.id, task]));
	const newById = new Map(plan.tasks.map((task) => [task.id, task]));
	const name = (id: string) => oldById.get(id)?.name ?? id;
	const row = (id: string): ShiftPreviewRow[] => {
		const from = oldById.get(id);
		const to = newById.get(id);
		return from && to ? [previewRow(from, to, text)] : [];
	};
	return {
		rows: [
			...plan.directIds.flatMap(row),
			...plan.shifts.flatMap(({ id, controlledBy }) =>
				row(id).map((shifted) => ({
					...shifted,
					relation: `${controlledBy.type} · ${name(controlledBy.predecessorId)}`,
				})),
			),
		],
		directCount: plan.directIds.length,
		noteCount,
		notMoved: plan.blocked.map(({ id, reason, shortfall }) => ({
			name: name(id),
			reason: text.shift.blocked(reason, shortfall),
		})),
		impact: impact ? impactLines(impact, name, text) : [],
	};
}
