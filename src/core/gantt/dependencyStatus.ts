// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Parkis Utama

import type { DependencyType, Task } from "@jaeungkim/gantt-chart";
import { dateSpan, requiredShift } from "./dependencyRules";
import type { TaskFacts } from "./taskFacts";

export interface DependencyViolation {
	type: DependencyType;
	predecessorId: string;
	shortfall: number;
}

/**
 * What the dependency graph says about one task. Everything here is derived from Depends on, so
 * "blocks" is never stored: it is the same relation read from the other side.
 */
export interface DependencyStatus {
	/** Tasks that depend on this one, by any link type (this task blocks them). */
	blocks: string[];
	/** Tasks this one depends on, by any link type that exists in the chart. */
	dependsOn: string[];
	/** Unfinished finish-to-start predecessors. Empty when completion is not tracked. */
	incomplete: string[];
	/** Unique predecessors named in a violation. */
	conflicts: string[];
	violations: DependencyViolation[];
}

export interface DependencyStatusOptions {
	/** Only meaningful with a Progress property: without one, "complete" cannot be known. */
	trackCompletion: boolean;
	facts?: ReadonlyMap<string, TaskFacts>;
}

export const BLOCKED_CLASS = "unimian-gantt-blocked";
export const CONFLICT_CLASS = "unimian-gantt-conflict";

const EMPTY: DependencyStatus = {
	blocks: [],
	dependsOn: [],
	incomplete: [],
	conflicts: [],
	violations: [],
};

const isMilestone = (fact: TaskFacts | undefined): boolean =>
	fact !== undefined && fact.kind !== "work";

const isFinished = (task: Task, fact: TaskFacts | undefined): boolean =>
	fact ? fact.finished : (task.progress ?? 0) >= 100;

/** Checks every link type. Unknown or self predecessors are ignored. */
export function computeDependencyStatus(
	tasks: readonly Task[],
	options: DependencyStatusOptions,
): Map<string, DependencyStatus> {
	const byId = new Map(tasks.map((task) => [task.id, task]));
	const status = new Map<string, DependencyStatus>();
	const of = (id: string): DependencyStatus => {
		let entry = status.get(id);
		if (!entry) {
			entry = { blocks: [], dependsOn: [], incomplete: [], conflicts: [], violations: [] };
			status.set(id, entry);
		}
		return entry;
	};

	for (const task of tasks) {
		const successorFact = options.facts?.get(task.id);
		const successorSpan = dateSpan(task, isMilestone(successorFact));
		for (const dependency of task.dependencies ?? []) {
			if (dependency.targetId === task.id) continue;
			const predecessor = byId.get(dependency.targetId);
			if (!predecessor) continue;
			const predecessorFact = options.facts?.get(predecessor.id);
			const predecessorSpan = dateSpan(predecessor, isMilestone(predecessorFact));
			const shortfall = requiredShift(dependency.type, predecessorSpan, successorSpan);
			const mine = of(task.id);
			if (!mine.dependsOn.includes(predecessor.id)) {
				mine.dependsOn.push(predecessor.id);
				of(predecessor.id).blocks.push(task.id);
			}
			if (shortfall > 0) {
				mine.violations.push({
					type: dependency.type,
					predecessorId: predecessor.id,
					shortfall,
				});
				if (!mine.conflicts.includes(predecessor.id)) mine.conflicts.push(predecessor.id);
			}
			if (
				options.trackCompletion &&
				dependency.type === "FS" &&
				predecessorFact?.kind !== "deadline" &&
				!isFinished(predecessor, predecessorFact) &&
				!mine.incomplete.includes(predecessor.id)
			)
				mine.incomplete.push(predecessor.id);
		}
	}
	return status;
}

export function dependencyStatusOf(
	status: ReadonlyMap<string, DependencyStatus>,
	id: string,
): DependencyStatus {
	return status.get(id) ?? EMPTY;
}

/**
 * Tags tasks so the chart can style the bar and its list row. Untouched tasks keep their identity,
 * so a status that did not change does not look like a data change to the chart.
 */
export function annotateDependencyStatus(
	tasks: Task[],
	status: ReadonlyMap<string, DependencyStatus>,
): Task[] {
	return tasks.map((task) => {
		const entry = status.get(task.id);
		const tokens = (task.className ?? "")
			.split(/\s+/)
			.filter((token) => token && token !== BLOCKED_CLASS && token !== CONFLICT_CLASS);
		if (entry && entry.incomplete.length > 0) tokens.push(BLOCKED_CLASS);
		if (entry && entry.conflicts.length > 0) tokens.push(CONFLICT_CLASS);
		const className = tokens.join(" ");
		if ((task.className ?? "") === className) return task;
		const { className: _previous, ...rest } = task;
		return className ? { ...rest, className } : rest;
	});
}
