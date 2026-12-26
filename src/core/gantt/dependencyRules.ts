// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Parkis Utama

import type { DependencyType, Task } from "@jaeungkim/gantt-chart";

/** Milliseconds in floating UTC; end is exclusive. */
export interface DateSpan {
	start: number;
	end: number;
}

/** Chart dates are floating UTC: unzoned from Bases, with a trailing Z after a library edit. */
function chartInstant(value: string): number {
	if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return Date.parse(`${value}T00:00Z`);
	return Date.parse(/(?:Z|[+-]\d{2}:\d{2})$/i.test(value) ? value : `${value}Z`);
}

/** A task's planned span. A milestone is the instant at its exclusive finish, so start equals end. */
export function dateSpan(task: Pick<Task, "startDate" | "endDate">, milestone = false): DateSpan {
	const end = chartInstant(task.endDate);
	if (milestone) return { start: end, end };
	return { start: chartInstant(task.startDate), end };
}

const GAPS: Record<DependencyType, (predecessor: DateSpan, successor: DateSpan) => number> = {
	FS: (predecessor, successor) => successor.start - predecessor.end,
	SS: (predecessor, successor) => successor.start - predecessor.start,
	FF: (predecessor, successor) => successor.end - predecessor.end,
	SF: (predecessor, successor) => successor.end - predecessor.start,
};

/** Negative when the successor's boundary is before what the link requires. */
export function dependencyGap(
	type: DependencyType,
	predecessor: DateSpan,
	successor: DateSpan,
): number {
	return GAPS[type](predecessor, successor);
}

/** How far the successor must move to satisfy the link. Never negative and never -0. */
export function requiredShift(
	type: DependencyType,
	predecessor: DateSpan,
	successor: DateSpan,
): number {
	const shift = Math.max(0, -dependencyGap(type, predecessor, successor));
	return shift === 0 ? 0 : shift;
}
