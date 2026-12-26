// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Parkis Utama

import type { Task } from "@jaeungkim/gantt-chart";
import { dateSpan } from "./dependencyRules";
import { schedulePoint } from "./scheduleHealth";
import type { Point, ScheduleInput } from "./scheduleTracking";

const MINUTE = 60_000;
const DAY = 86_400_000;

export type MissingReason = "hidden" | "unscheduled" | "unresolved";

export interface MissingPredecessor {
	target: string;
	reason: MissingReason;
}

export interface LinkCoverage {
	/** Links whose predecessor is outside the chart, by successor. */
	missing: ReadonlyMap<string, readonly MissingPredecessor[]>;
	/** Undated notes linked from a chart task, by predecessor. */
	undatedSuccessors: ReadonlyMap<string, readonly string[]>;
	/** Undated notes under a phase row, by phase row. */
	undatedChildren: ReadonlyMap<string, readonly string[]>;
}

export interface TaskFacts {
	kind: "work" | "deadline" | "event";
	finished: boolean;
	startObserved: boolean;
	/** Observed actual start, ms. */
	start?: number;
	/** Observed actual finish, otherwise current forecast; exclusive ms. */
	finish?: number;
	/** Specification §5.4; always false without a cutoff. */
	outdated: boolean;
	/** Open, with a malformed actual or forecast date. */
	unreadable: boolean;
}

/** Negative when `a` is earlier. Different precisions compare by calendar day. */
function compare(a: Point, b: Point): number {
	if (a.day === b.day) return a.minute - b.minute;
	return Math.floor(a.minute / 1440) - Math.floor(b.minute / 1440);
}

const finishInstant = (point: Point): number => point.minute * MINUTE + (point.day ? DAY : 0);

export function buildTaskFacts(
	tasks: readonly Task[],
	schedules: ReadonlyMap<string, ScheduleInput>,
	progress: ReadonlyMap<string, number>,
	options: { actualStartMapped: boolean },
): Map<string, TaskFacts> {
	return new Map(
		tasks.map((task) => [
			task.id,
			taskFacts(
				task,
				schedules.get(task.id) ?? {},
				progress.get(task.id) ?? 0,
				options.actualStartMapped,
			),
		]),
	);
}

function taskFacts(
	task: Task,
	schedule: ScheduleInput,
	progress: number,
	actualStartMapped: boolean,
): TaskFacts {
	const kind = schedule.milestone ?? "work";
	const cutoff = schedulePoint(schedule.cutoff);
	const observed = (value?: string): Point | undefined => {
		const point = schedulePoint(value);
		return point && cutoff && compare(point, cutoff) <= 0 ? point : undefined;
	};
	const passed = (point: Point) => cutoff !== undefined && compare(point, cutoff) < 0;

	const start = kind === "work" ? observed(schedule.actualStart) : undefined;
	const end = kind === "deadline" ? undefined : observed(schedule.actualEnd);
	const finished = kind !== "deadline" && (progress >= 100 || end !== undefined);
	const startObserved = finished || start !== undefined;
	const forecast = schedulePoint(schedule.forecastEnd);
	const current =
		kind !== "deadline" && !finished && cutoff && forecast && !passed(forecast)
			? forecast
			: undefined;
	const finish = end ?? current;

	const span = dateSpan(task);
	const startDay = task.startDate.length === 10;
	const endDay = task.endDate.length === 10;
	const plannedStart = { minute: span.start / MINUTE, day: startDay };
	const plannedFinish = { minute: (span.end - (endDay ? DAY : 0)) / MINUTE, day: endDay };
	const startPassed =
		kind === "work" && actualStartMapped && !startObserved && passed(plannedStart);

	return {
		kind,
		finished,
		startObserved,
		...(start ? { start: start.minute * MINUTE } : {}),
		...(finish ? { finish: finishInstant(finish) } : {}),
		outdated:
			kind !== "deadline" && !finished && !current && (startPassed || passed(plannedFinish)),
		unreadable:
			!finished &&
			[schedule.actualStart, schedule.actualEnd, schedule.forecastEnd].some(
				(value) => value && !schedulePoint(value),
			),
	};
}
