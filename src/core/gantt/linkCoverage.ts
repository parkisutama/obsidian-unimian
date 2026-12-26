// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Parkis Utama

import type { Task, TaskDependency } from "@jaeungkim/gantt-chart";
import type { LinkCoverage, MissingPredecessor, MissingReason } from "./taskFacts";

export interface UndatedNote {
	dependencies: readonly TaskDependency[];
	parentId: string | null;
}

function appendUnique<K, V>(map: Map<K, V[]>, key: K, value: V): void {
	const list = map.get(key);
	if (!list) map.set(key, [value]);
	else if (!list.includes(value)) list.push(value);
}

/** Predecessors of chart tasks that are not chart tasks themselves, in stored link order. */
export function findMissingPredecessors(
	tasks: readonly Task[],
	unscheduledIds: ReadonlySet<string>,
	unresolved: readonly { path: string; target: string }[],
): Map<string, MissingPredecessor[]> {
	const chartIds = new Set(tasks.map((task) => task.id));
	const missing = new Map<string, MissingPredecessor[]>();
	const add = (id: string, target: string, reason: MissingReason) => {
		const entries = missing.get(id) ?? [];
		if (!entries.some((entry) => entry.target === target)) entries.push({ target, reason });
		missing.set(id, entries);
	};
	for (const task of tasks)
		for (const { targetId } of task.dependencies ?? [])
			if (!chartIds.has(targetId))
				add(task.id, targetId, unscheduledIds.has(targetId) ? "unscheduled" : "hidden");
	for (const { path, target } of unresolved)
		if (chartIds.has(path)) add(path, target, "unresolved");
	return missing;
}

export function buildLinkCoverage(input: {
	tasks: readonly Task[];
	unscheduledIds: ReadonlySet<string>;
	unresolved: readonly { path: string; target: string }[];
	undated: ReadonlyMap<string, UndatedNote>;
	finishedIds: ReadonlySet<string>;
}): LinkCoverage {
	const chartIds = new Set(input.tasks.map((task) => task.id));
	const missing = findMissingPredecessors(input.tasks, input.unscheduledIds, input.unresolved);
	for (const id of input.finishedIds) missing.delete(id);
	const undatedSuccessors = new Map<string, string[]>();
	const undatedChildren = new Map<string, string[]>();
	for (const [id, note] of input.undated) {
		if (input.finishedIds.has(id)) continue;
		for (const dependency of note.dependencies)
			if (chartIds.has(dependency.targetId))
				appendUnique(undatedSuccessors, dependency.targetId, id);
		if (note.parentId !== null && chartIds.has(note.parentId))
			appendUnique(undatedChildren, note.parentId, id);
	}
	return { missing, undatedSuccessors, undatedChildren };
}
