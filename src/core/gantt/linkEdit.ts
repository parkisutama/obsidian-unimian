// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Parkis Utama

import type { DependencyType, Task } from "@jaeungkim/gantt-chart";
import {
	appendGanttDependency,
	type DependencyStorage,
	type LinkResolver,
	parseGanttDependencies,
	removeGanttDependency,
} from "./dependencies";

const TYPES: readonly DependencyType[] = ["FS", "SS", "FF", "SF"];

export interface TypedLink {
	predecessorId: string;
	successorId: string;
	type: DependencyType;
}

export interface LinkEditOptions {
	storage: DependencyStorage;
	/** Must resolve relative to the successor note. */
	resolve: LinkResolver;
	formatLink: (targetPath: string) => string;
}

function assertReadable(stored: unknown): void {
	if (stored === undefined || stored === null || typeof stored === "string") return;
	if (Array.isArray(stored) && stored.every((entry) => typeof entry === "string")) return;
	throw new Error("Stored dependency entry is unreadable");
}

/** null means the stored value already has, or lacks, the link. Throws when an entry is not text. */
export function editStoredLink(
	stored: unknown,
	predecessorId: string,
	action: "add" | "remove",
	options: LinkEditOptions,
): { value: unknown } | null {
	assertReadable(stored);
	const hasLink = parseGanttDependencies({ FS: stored }, options.resolve).some(
		(dependency) => dependency.targetId === predecessorId,
	);
	if (action === "add") {
		if (hasLink) return null;
		return {
			value: appendGanttDependency(
				stored,
				predecessorId,
				options.resolve,
				options.storage,
				options.formatLink,
			),
		};
	}
	if (!hasLink) return null;
	return { value: removeGanttDependency(stored, predecessorId, options.resolve) };
}

/** Considers all four types. A self-link counts as a cycle. */
export function createsDependencyCycle(tasks: readonly Task[], link: TypedLink): boolean {
	if (link.predecessorId === link.successorId) return true;
	const successors = new Map<string, string[]>();
	for (const task of tasks)
		for (const dependency of task.dependencies ?? []) {
			const next = successors.get(dependency.targetId);
			if (next) next.push(task.id);
			else successors.set(dependency.targetId, [task.id]);
		}
	const seen = new Set<string>([link.successorId]);
	const stack = [link.successorId];
	while (stack.length) {
		const id = stack.pop()!;
		if (id === link.predecessorId) return true;
		for (const next of successors.get(id) ?? []) {
			if (seen.has(next)) continue;
			seen.add(next);
			stack.push(next);
		}
	}
	return false;
}

export function relationsBetween(
	tasks: readonly Task[],
	predecessorId: string,
	successorId: string,
): DependencyType[] {
	const successor = tasks.find((task) => task.id === successorId);
	if (!successor) return [];
	const present = new Set(
		(successor.dependencies ?? [])
			.filter((dependency) => dependency.targetId === predecessorId)
			.map((dependency) => dependency.type),
	);
	return TYPES.filter((type) => present.has(type));
}

export function withLink(tasks: Task[], link: TypedLink, action: "add" | "remove"): Task[] {
	let changed = false;
	const next = tasks.map((task) => {
		if (task.id !== link.successorId) return task;
		const dependencies = task.dependencies ?? [];
		if (action === "add") {
			if (
				dependencies.some(
					(dependency) =>
						dependency.targetId === link.predecessorId && dependency.type === link.type,
				)
			)
				return task;
			changed = true;
			return {
				...task,
				dependencies: [...dependencies, { targetId: link.predecessorId, type: link.type }],
			};
		}
		const kept = dependencies.filter(
			(dependency) =>
				!(dependency.targetId === link.predecessorId && dependency.type === link.type),
		);
		if (kept.length === dependencies.length) return task;
		changed = true;
		return { ...task, dependencies: kept };
	});
	return changed ? next : tasks;
}
