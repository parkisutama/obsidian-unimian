// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Parkis Utama

import { difference, type Point, type ScheduleInput, scheduleMinute } from "./scheduleTracking";

export type HealthSignal = "green" | "amber" | "red" | "neutral";
export type HealthState =
	| "unknown"
	| "deadline"
	| "no-baseline"
	| "delayed"
	| "recovered"
	| "ahead"
	| "on-schedule"
	| "at-risk"
	| "in-progress"
	| "awaiting"
	| "upcoming";

export interface ScheduleHealth {
	state: HealthState;
	signal: HealthSignal;
	startVariance?: number;
	finishVariance?: number;
	forecastVariance?: number;
	planDrift?: number;
	unit: "day" | "minute";
}

const SIGNAL: Readonly<Record<HealthState, HealthSignal>> = {
	unknown: "neutral",
	deadline: "neutral",
	"no-baseline": "neutral",
	delayed: "red",
	recovered: "green",
	ahead: "green",
	"on-schedule": "green",
	"at-risk": "amber",
	"in-progress": "neutral",
	awaiting: "neutral",
	upcoming: "neutral",
};

/** Undefined when absent, null when malformed or stored with another precision than the cutoff. */
type Evidence = Point | null | undefined;

export function schedulePoint(value?: string): Point | undefined {
	const minute = scheduleMinute(value);
	return minute === undefined ? undefined : { minute, day: value?.length === 10 };
}

function read(value: string | undefined, cutoff: Point): Evidence {
	if (!value) return undefined;
	const point = schedulePoint(value);
	return point?.day === cutoff.day ? point : null;
}

function observed(value: string | undefined, cutoff: Point): Evidence {
	const point = read(value, cutoff);
	return point && point.minute > cutoff.minute ? undefined : point;
}

const after = (a: Point, b: Point): boolean => a.minute > b.minute;

export function observedFinish(input: ScheduleInput): string | undefined {
	const cutoff = schedulePoint(input.cutoff);
	return cutoff && observed(input.actualEnd, cutoff) ? input.actualEnd : undefined;
}

export function currentForecast(input: ScheduleInput): string | undefined {
	const cutoff = schedulePoint(input.cutoff);
	const forecast = cutoff && read(input.forecastEnd, cutoff);
	if (!cutoff || !forecast || after(cutoff, forecast) || observedFinish(input)) return;
	return input.forecastEnd;
}

/** Whether the cutoff passed any of the planned dates. Null when only unusable dates are left. */
function pastPlan(cutoff: Point, ...values: (string | undefined)[]): boolean | null {
	const dates = values.map((value) => read(value, cutoff));
	if (dates.some((date) => date && after(cutoff, date))) return true;
	return dates.includes(null) ? null : false;
}

/** Specification §4.2, in table order. A broken date only matters to the rows that need it. */
function healthState(input: ScheduleInput): HealthState {
	const cutoff = schedulePoint(input.cutoff);
	if (!cutoff) return "unknown";
	const work = !input.milestone;
	const start = work ? observed(input.actualStart, cutoff) : undefined;
	const end = observed(input.actualEnd, cutoff);
	if (end === null || (start && end && after(start, end))) return "unknown";
	if (input.milestone === "deadline" && !end) return "deadline";

	const plannedStart = work ? input.plannedStart : undefined;
	const finish = read(input.baselineEnd, cutoff);
	if (finish === null || (start === null && !end)) return "unknown";
	if (!finish) {
		const due = !start && !end && pastPlan(cutoff, plannedStart, input.plannedEnd);
		if (due === null) return "unknown";
		return due ? "awaiting" : "no-baseline";
	}

	const baselineStart = work ? read(input.baselineStart, cutoff) : undefined;
	if (baselineStart && after(baselineStart, finish)) return "unknown";
	const late = Boolean(start && baselineStart && after(start, baselineStart));
	if (end) {
		if (after(end, finish)) return "delayed";
		if (start === null || (start && baselineStart === null)) return "unknown";
		if (late) return "recovered";
		return after(finish, end) ? "ahead" : "on-schedule";
	}
	if (start && after(cutoff, finish)) return "delayed";

	const forecast = read(input.forecastEnd, cutoff);
	if (forecast === null) return "unknown";
	const current = forecast && !after(cutoff, forecast);
	if (current && after(forecast, finish)) return "at-risk";
	if (start) {
		if (!current && baselineStart === null) return "unknown";
		return late && !current ? "at-risk" : "in-progress";
	}
	if (after(cutoff, finish)) return "awaiting";
	const due = pastPlan(cutoff, plannedStart);
	if (due === null) return "unknown";
	return due ? "awaiting" : "upcoming";
}

export function assessScheduleHealth(input: ScheduleInput): ScheduleHealth {
	const state = healthState(input);
	const cutoff = schedulePoint(input.cutoff);
	const finish = schedulePoint(input.baselineEnd);
	const health: ScheduleHealth = {
		state,
		signal: SIGNAL[state],
		unit: (finish ?? cutoff)?.day === false ? "minute" : "day",
	};
	if (state === "unknown" || !cutoff) return health;
	const variances = {
		startVariance: input.milestone
			? undefined
			: difference(
					observed(input.actualStart, cutoff) ?? undefined,
					schedulePoint(input.baselineStart),
				),
		finishVariance: difference(schedulePoint(observedFinish(input)), finish),
		forecastVariance: difference(schedulePoint(currentForecast(input)), finish),
		planDrift: difference(schedulePoint(input.plannedEnd), finish),
	};
	for (const [key, value] of Object.entries(variances))
		if (value !== undefined) health[key as keyof typeof variances] = value;
	return health;
}
