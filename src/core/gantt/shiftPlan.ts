// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Parkis Utama

import type { DependencyType, Task } from "@jaeungkim/gantt-chart";
import type { GanttDependencyPolicy } from "./cascade";
import { dateSpan, requiredShift } from "./dependencyRules";
import { rollUpPhaseDates } from "./phaseRollup";
import type { TaskFacts } from "./taskFacts";

/** Boundaries only the view knows. */
export type ViewShiftBlock = "no-start" | "no-finish" | "calculated";
export type ShiftBlock = ViewShiftBlock | "phase" | "deadline" | "finished" | "cycle";
export interface ShiftPlanInput {
	before: readonly Task[];
	after: Task[];
	policy: GanttDependencyPolicy;
	facts: ReadonlyMap<string, TaskFacts>;
	phaseIds: ReadonlySet<string>;
	blocked: ReadonlyMap<string, ViewShiftBlock>;
	wholeDay(id: string): boolean;
}
export interface PlannedShift {
	id: string;
	delta: number;
	controlledBy: { predecessorId: string; type: DependencyType };
}
export interface BlockedShift {
	id: string;
	reason: ShiftBlock;
	/** How far the task now breaks a link from moved work. 0 when it only stays behind. */
	shortfall: number;
}
const DAY = 86_400_000;

export interface ShiftPlan {
	tasks: Task[];
	directIds: string[];
	shifts: PlannedShift[];
	blocked: BlockedShift[];
}

function withCurrentParents(before: readonly Task[], after: readonly Task[]): Task[] {
	const parents = new Map(after.map((task) => [task.id, task.parentId]));
	return before.map((task) => {
		const parentId = parents.get(task.id);
		return parentId === undefined || parentId === task.parentId ? task : { ...task, parentId };
	});
}

function compareIds(left: string, right: string): number {
	return left < right ? -1 : left > right ? 1 : 0;
}

/** Compares instants: a chart edit may rewrite an unchanged date in another form. */
function datesMoved(previous: Task | undefined, current: Task): boolean {
	if (!previous) return false;
	const from = dateSpan(previous);
	const to = dateSpan(current);
	return from.start !== to.start || from.end !== to.end;
}

function taskSpan(task: Task, facts: ReadonlyMap<string, TaskFacts>) {
	const kind = facts.get(task.id)?.kind;
	return dateSpan(task, kind !== undefined && kind !== "work");
}

function successorsById(
	tasks: readonly Task[],
	knownIds: ReadonlySet<string>,
): Map<string, string[]> {
	const successors = new Map<string, Set<string>>();
	for (const task of tasks)
		for (const dependency of task.dependencies ?? []) {
			if (!knownIds.has(dependency.targetId)) continue;
			const targets = successors.get(dependency.targetId) ?? new Set<string>();
			targets.add(task.id);
			successors.set(dependency.targetId, targets);
		}
	return new Map([...successors].map(([id, targets]) => [id, [...targets].sort(compareIds)]));
}

function reachableFrom(
	seeds: ReadonlySet<string>,
	successors: ReadonlyMap<string, readonly string[]>,
): Set<string> {
	const reachable = new Set(seeds);
	const queue = [...seeds].sort(compareIds);
	for (let index = 0; index < queue.length; index += 1)
		for (const id of successors.get(queue[index]!) ?? [])
			if (!reachable.has(id)) {
				reachable.add(id);
				queue.push(id);
			}
	return reachable;
}

function cycleMembers(
	ids: ReadonlySet<string>,
	successors: ReadonlyMap<string, readonly string[]>,
): Set<string> {
	const reverse = new Map<string, string[]>();
	for (const id of ids) reverse.set(id, []);
	for (const [id, targets] of successors)
		for (const target of targets) reverse.get(target)?.push(id);
	for (const sources of reverse.values()) sources.sort(compareIds);

	const visited = new Set<string>();
	const finished: string[] = [];
	for (const root of [...ids].sort(compareIds)) {
		if (visited.has(root)) continue;
		visited.add(root);
		const stack: { id: string; next: number }[] = [{ id: root, next: 0 }];
		while (stack.length > 0) {
			const frame = stack[stack.length - 1]!;
			const next = successors.get(frame.id) ?? [];
			if (frame.next < next.length) {
				const child = next[frame.next++]!;
				if (ids.has(child) && !visited.has(child)) {
					visited.add(child);
					stack.push({ id: child, next: 0 });
				}
			} else {
				finished.push(frame.id);
				stack.pop();
			}
		}
	}

	const assigned = new Set<string>();
	const cycles = new Set<string>();
	for (let index = finished.length - 1; index >= 0; index -= 1) {
		const root = finished[index]!;
		if (assigned.has(root)) continue;
		const component: string[] = [];
		const stack = [root];
		assigned.add(root);
		while (stack.length > 0) {
			const id = stack.pop()!;
			component.push(id);
			for (const predecessor of reverse.get(id) ?? [])
				if (!assigned.has(predecessor)) {
					assigned.add(predecessor);
					stack.push(predecessor);
				}
		}
		if (component.length > 1 || successors.get(root)?.includes(root))
			for (const id of component) cycles.add(id);
	}
	return cycles;
}

/** Moved tasks and cycle members never shift here, so links out of them do not affect the order. */
function topologicalOrder(
	reachable: ReadonlySet<string>,
	moved: ReadonlySet<string>,
	cycles: ReadonlySet<string>,
	successors: ReadonlyMap<string, readonly string[]>,
): string[] {
	const indegree = new Map<string, number>();
	for (const id of reachable) if (!moved.has(id)) indegree.set(id, 0);
	for (const [predecessor, targets] of successors) {
		if (!indegree.has(predecessor) || cycles.has(predecessor)) continue;
		for (const target of targets)
			if (indegree.has(target)) indegree.set(target, indegree.get(target)! + 1);
	}
	const ready = [...indegree]
		.filter(([, count]) => count === 0)
		.map(([id]) => id)
		.sort(compareIds);
	const order: string[] = [];
	while (ready.length > 0) {
		const id = ready.shift()!;
		order.push(id);
		if (cycles.has(id)) continue;
		for (const target of successors.get(id) ?? []) {
			if (!indegree.has(target)) continue;
			const count = indegree.get(target)! - 1;
			indegree.set(target, count);
			if (count === 0) {
				let low = 0;
				let high = ready.length;
				while (low < high) {
					const middle = (low + high) >>> 1;
					if (compareIds(ready[middle]!, target) < 0) low = middle + 1;
					else high = middle;
				}
				ready.splice(low, 0, target);
			}
		}
	}
	return order;
}

function endpoint(type: DependencyType, span: ReturnType<typeof dateSpan>): number {
	return type === "FS" || type === "FF" ? span.end : span.start;
}

function ceilDay(value: number): number {
	return Math.ceil(value / DAY) * DAY;
}

function shiftTask(task: Task, delta: number): Task {
	return {
		...task,
		startDate: shiftDate(task.startDate, delta),
		endDate: shiftDate(task.endDate, delta),
	};
}

function blockReason(
	id: string,
	phaseIds: ReadonlySet<string>,
	blocked: ReadonlyMap<string, ViewShiftBlock>,
	facts: ReadonlyMap<string, TaskFacts>,
	cycles: ReadonlySet<string>,
): ShiftBlock | undefined {
	if (phaseIds.has(id)) return "phase";
	const boundary = blocked.get(id);
	if (boundary) return boundary;
	const taskFacts = facts.get(id);
	if (taskFacts?.kind === "deadline") return "deadline";
	if (taskFacts?.finished) return "finished";
	if (cycles.has(id)) return "cycle";
	return undefined;
}

type Dependency = NonNullable<Task["dependencies"]>[number];
interface Movement {
	delta: number;
	controlledBy: Dependency;
}

function overlapMovement(
	task: Task,
	incoming: readonly Dependency[],
	live: readonly Dependency[],
	shiftedTasks: ReadonlyMap<string, Task>,
	facts: ReadonlyMap<string, TaskFacts>,
	wholeDay: boolean,
): Movement | undefined {
	const liveViolated = live.some(
		(dependency) =>
			requiredShift(
				dependency.type,
				taskSpan(shiftedTasks.get(dependency.targetId)!, facts),
				taskSpan(task, facts),
			) > 0,
	);
	if (!liveViolated) return undefined;
	const gaps = incoming.map((dependency) => ({
		dependency,
		shortfall: requiredShift(
			dependency.type,
			taskSpan(shiftedTasks.get(dependency.targetId)!, facts),
			taskSpan(task, facts),
		),
	}));
	const largest = gaps.reduce((current, item) =>
		item.shortfall > current.shortfall ? item : current,
	);
	return {
		delta: wholeDay ? ceilDay(largest.shortfall) : largest.shortfall,
		controlledBy: largest.dependency,
	};
}

function maintainGapMovement(
	id: string,
	task: Task,
	incoming: readonly Dependency[],
	live: readonly Dependency[],
	shiftedTasks: ReadonlyMap<string, Task>,
	oldById: ReadonlyMap<string, Task>,
	moved: ReadonlySet<string>,
	facts: ReadonlyMap<string, TaskFacts>,
	wholeDay: boolean,
): Movement {
	const endpointMoves = live.map((dependency) => {
		const previous = oldById.get(dependency.targetId);
		const current = shiftedTasks.get(dependency.targetId);
		if (!previous || !current) return { dependency, delta: 0 };
		const oldEndpoint = endpoint(dependency.type, taskSpan(previous, facts));
		const newEndpoint = endpoint(dependency.type, taskSpan(current, facts));
		return {
			dependency,
			delta: wholeDay ? ceilDay(newEndpoint) - ceilDay(oldEndpoint) : newEndpoint - oldEndpoint,
		};
	});
	const largest = endpointMoves.reduce((current, item) =>
		item.delta > current.delta ? item : current,
	);
	let { delta, dependency: controlledBy } = largest;
	const priorTask = oldById.get(id) ?? task;
	const used = new Set<string>();
	let growing = true;
	while (growing) {
		growing = false;
		for (const dependency of incoming) {
			if (moved.has(dependency.targetId)) continue;
			const previousPredecessor = oldById.get(dependency.targetId);
			if (!previousPredecessor) continue;
			const priorShortfall = requiredShift(
				dependency.type,
				taskSpan(previousPredecessor, facts),
				taskSpan(priorTask, facts),
			);
			if (priorShortfall > 0) {
				if (delta < 0) delta = 0;
				continue;
			}
			const key = `${dependency.targetId}\u0000${dependency.type}`;
			if (used.has(key)) continue;
			used.add(key);
			const shortfall = requiredShift(
				dependency.type,
				taskSpan(previousPredecessor, facts),
				taskSpan(shiftTask(task, delta), facts),
			);
			if (shortfall > 0) {
				delta += shortfall;
				controlledBy = dependency;
				growing = true;
			}
		}
	}
	if (wholeDay && delta % DAY !== 0) delta = ceilDay(delta);
	return { delta, controlledBy };
}

export function planDependencyShift(input: ShiftPlanInput): ShiftPlan {
	const fixed = new Set(
		[...input.blocked].filter(([, reason]) => reason === "no-start").map(([id]) => id),
	);
	const oldTasks = rollUpPhaseDates(
		withCurrentParents(input.before, input.after),
		input.phaseIds,
		fixed,
	);
	const newTasks = rollUpPhaseDates(input.after, input.phaseIds, fixed);
	const oldById = new Map(oldTasks.map((task) => [task.id, task]));
	const newById = new Map(newTasks.map((task) => [task.id, task]));
	const directIds = input.after
		.filter((task) => !input.phaseIds.has(task.id) && datesMoved(oldById.get(task.id), task))
		.map((task) => task.id);
	const moved = new Set(directIds);
	for (const id of input.phaseIds) {
		const phase = newById.get(id);
		if (phase && datesMoved(oldById.get(id), phase)) moved.add(id);
	}

	if (directIds.length === 0 || input.policy === "none")
		return { tasks: input.after, directIds, shifts: [], blocked: [] };

	const shiftedTasks = new Map(newTasks.map((task) => [task.id, task]));
	const shifts: PlannedShift[] = [];
	const blocked: BlockedShift[] = [];
	const knownIds = new Set(newById.keys());
	const successors = successorsById(newTasks, knownIds);
	const reachable = reachableFrom(moved, successors);
	const cycles = cycleMembers(knownIds, successors);
	const ordered = topologicalOrder(reachable, moved, cycles, successors);
	for (const id of ordered) {
		const task = shiftedTasks.get(id);
		if (!task) continue;
		const incoming = (task.dependencies ?? [])
			.filter((dependency) => shiftedTasks.has(dependency.targetId))
			.sort(
				(left, right) =>
					compareIds(left.targetId, right.targetId) || compareIds(left.type, right.type),
			);
		const live = incoming.filter((dependency) => moved.has(dependency.targetId));
		if (live.length === 0) continue;
		const movement =
			input.policy === "overlap"
				? overlapMovement(task, incoming, live, shiftedTasks, input.facts, input.wholeDay(id))
				: maintainGapMovement(
						id,
						task,
						incoming,
						live,
						shiftedTasks,
						oldById,
						moved,
						input.facts,
						input.wholeDay(id),
					);
		if (!movement) continue;
		const { delta, controlledBy } = movement;
		if (delta === 0) continue;
		const reason = blockReason(id, input.phaseIds, input.blocked, input.facts, cycles);
		if (reason) {
			const shortfall = Math.max(
				...live.map((dependency) =>
					requiredShift(
						dependency.type,
						taskSpan(shiftedTasks.get(dependency.targetId)!, input.facts),
						taskSpan(task, input.facts),
					),
				),
			);
			blocked.push({ id, reason, shortfall: input.wholeDay(id) ? ceilDay(shortfall) : shortfall });
			continue;
		}
		const movedTask = shiftTask(task, delta);
		shiftedTasks.set(id, movedTask);
		moved.add(id);
		shifts.push({
			id,
			delta,
			controlledBy: {
				predecessorId: controlledBy.targetId,
				type: controlledBy.type,
			},
		});
	}
	const tasks = rollUpPhaseDates(
		newTasks.map((task) => shiftedTasks.get(task.id)!),
		input.phaseIds,
		fixed,
	);
	const unchanged = tasks.every((task, index) => task === input.after[index]);
	return { tasks: unchanged ? input.after : tasks, directIds, shifts, blocked };
}

function shiftDate(value: string, delta: number): string {
	const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(value);
	const source = dateOnly
		? `${value}T00:00:00Z`
		: /(?:Z|[+-]\d{2}:\d{2})$/i.test(value)
			? value
			: `${value}Z`;
	const shifted = new Date(Date.parse(source) + delta).toISOString();
	return dateOnly ? shifted.slice(0, 10) : shifted.slice(0, 16);
}
