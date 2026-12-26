// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Parkis Utama

import { readGanttDate } from "./dates";

export type MilestoneKind = "deadline" | "event";

export interface ScheduleInput {
	baselineStart?: string;
	baselineEnd?: string;
	plannedStart?: string;
	plannedEnd?: string;
	actualStart?: string;
	actualEnd?: string;
	forecastEnd?: string;
	cutoff?: string;
	progress?: number;
	milestone?: MilestoneKind;
	indonesian?: boolean;
}

export interface ScheduleReport {
	baseline: string[];
	plan: string[];
	details: string[];
}

export function withScheduleCutoff(input: ScheduleInput, now: Date): ScheduleInput {
	if (input.cutoff) return input;
	const timed = [
		input.actualStart,
		input.actualEnd,
		input.plannedStart,
		input.plannedEnd,
		input.baselineStart,
		input.baselineEnd,
		input.forecastEnd,
	].find((value) => scheduleMinute(value) !== undefined);
	const local = new Date(now.getTime() - now.getTimezoneOffset() * 60000);
	return { ...input, cutoff: local.toISOString().slice(0, timed?.length === 16 ? 16 : 10) };
}

export function scheduleMinute(value?: string): number | undefined {
	if (!value || !/^\d{4}-\d\d-\d\d(?:T\d\d:\d\d)?$/.test(value)) return;
	const normalized = readGanttDate(value, value.length === 10 ? "date" : "datetime", "start");
	if (normalized !== value) return;
	return Date.parse(value + (value.length === 10 ? "T00:00Z" : "Z")) / 60000;
}

export interface Point {
	minute: number;
	day: boolean;
}

interface Period {
	start?: Point;
	end?: Point;
}

export function difference(a?: Point, b?: Point): number | undefined {
	if (!a || !b || a.day !== b.day) return;
	return (a.minute - b.minute) / (a.day ? 1440 : 1);
}

function duration({ start, end }: Period): number | undefined {
	const delta = difference(end, start);
	return delta === undefined ? undefined : delta + (start?.day ? 1 : 0);
}

function amount(value: number, point: Point, signed = true): string {
	const sign = value < 0 ? "−" : value > 0 && signed ? "+" : "";
	return sign + Math.abs(value) + (point.day ? "d" : " min");
}

function variance(label: string, value?: Point, reference?: Point): string {
	const delta = difference(value, reference);
	if (!reference) return label + " — missing or invalid reference";
	if (!value) return label + " — unavailable endpoint";
	if (delta === undefined) return label + " — mixed precision";
	return label + " " + amount(delta, reference);
}

function timing(delta: number): string {
	if (delta === 0) return "on-time";
	return delta > 0 ? "late" : "early";
}

function compare(
	reference: Period,
	actual: Period,
	input: ScheduleInput,
	cutoff: Point,
	forecast?: Point,
): string[] {
	const lines: string[] = [];
	const start = difference(actual.start, reference.start);
	const finish = difference(actual.end, reference.end);
	if (input.milestone && !actual.end)
		return [input.indonesian ? "Batas kontrak" : "Contract milestone"];
	if (input.milestone && actual.end) {
		lines.push(variance("Finish variance", actual.end, reference.end));
		if (finish !== undefined)
			lines.push(finish === 0 ? "On-time finish" : finish > 0 ? "Late finish" : "Early finish");
		return lines;
	}
	const length = input.milestone ? undefined : duration(reference);
	if (length !== undefined && reference.start)
		lines.push("Duration " + amount(length, reference.start, false));
	if (actual.start) lines.push(variance("Start variance", actual.start, reference.start));
	else if (actual.end) lines.push("Start unknown");
	if (actual.end) {
		lines.push(variance("Finish variance", actual.end, reference.end));
		if (start !== undefined && finish !== undefined && actual.start && length !== undefined) {
			const elapsed = duration(actual);
			if (elapsed !== undefined)
				lines.push("Duration variance " + amount(elapsed - length, actual.start));
			const recovery = start > 0 && finish <= 0 ? " (recovered)" : "";
			lines.unshift(
				start === 0 && finish === 0
					? "On schedule"
					: (start < 0 ? "Early" : start === 0 ? "On-time" : "Late") +
							" start, " +
							timing(finish) +
							" finish" +
							recovery,
			);
		} else if (finish !== undefined) lines.push(timing(finish) + " finish");
		return lines;
	}

	if (cutoff && reference.end && cutoff.day !== reference.end.day)
		lines.push("Finish state — mixed precision with status date");
	if (!actual.start && cutoff && reference.start && cutoff.day !== reference.start.day)
		lines.push("Start state — mixed precision with status date");
	const delay = difference(cutoff, reference.end);
	const wait = difference(cutoff, reference.start);
	if (delay !== undefined && delay > 0) {
		if (actual.start) lines.unshift("Overdue by " + amount(delay, cutoff, false));
		else
			lines.unshift(
				input.indonesian
					? "Tenggat lewat · aktual belum dikonfirmasi"
					: "Deadline passed · actuals unconfirmed",
			);
	} else if (delay === 0) lines.unshift(cutoff?.day ? "Due today" : "Due now");
	else if (actual.start) lines.unshift("In progress");
	else if (input.milestone && delay !== undefined) lines.unshift("Upcoming");
	else if (wait !== undefined) {
		if (wait > 0) lines.unshift(input.indonesian ? "Aktual belum diisi" : "Actuals missing");
		else lines.unshift(wait === 0 ? "Due to start" : "Upcoming");
	}
	if (!input.milestone && !reference.start) lines.push("Start — missing or invalid reference");
	if (!reference.end) lines.push("Finish — missing or invalid reference");
	if (forecast) lines.push(variance("Forecast variance", forecast, reference.end));
	return lines;
}

export function scheduleFinishVariance(input: ScheduleInput): number | undefined {
	return evaluateSchedule(input).finishVariance;
}

export function analyzeSchedule(input: ScheduleInput): ScheduleReport {
	return evaluateSchedule(input).report;
}

function performanceLabel(
	baseline: Period,
	actual: Period,
	cutoff: Point,
	forecast: Point | undefined,
	indonesian = false,
): string | undefined {
	const start = difference(actual.start, baseline.start);
	if (actual.end) {
		const finish = difference(actual.end, baseline.end);
		if (finish === undefined) return;
		if (finish > 0) return indonesian ? "Terlambat" : "Delayed";
		if (start !== undefined && start > 0) return indonesian ? "Terkejar" : "Recovered";
		if (finish < 0) return indonesian ? "Lebih cepat" : "Ahead";
		return indonesian ? "Tepat waktu" : "On schedule";
	}
	if (!actual.start) return;
	const delay = difference(cutoff, baseline.end);
	if (delay === undefined) return;
	if (delay > 0) return indonesian ? "Terlambat" : "Delayed";
	const forecastDelay = difference(forecast, baseline.end);
	if ((forecastDelay !== undefined && forecastDelay > 0) || (start !== undefined && start > 0))
		return indonesian ? "Berisiko" : "At risk";
	return undefined;
}

export function evaluateSchedule(input: ScheduleInput): {
	report: ScheduleReport;
	finishVariance?: number;
	performance?: string;
	observedProgress?: number;
} {
	const details: string[] = [];
	function point(label: string, value?: string): Point | undefined {
		if (!value) return;
		const minute = scheduleMinute(value);
		details.push(label + " " + value + (minute === undefined ? " — malformed date" : ""));
		if (minute === undefined) return;
		return { minute, day: value.length === 10 };
	}

	function period(label: string, start?: Point, end?: Point): Period {
		if (start && end) {
			if (start.day !== end.day) details.push(label + " duration — mixed precision");
			else if (start.minute > end.minute) {
				details.push(label + " — reversed range");
				return {};
			}
		}
		return { start, end };
	}

	const baseline = period(
		"Baseline",
		input.milestone ? undefined : point("Baseline start", input.baselineStart),
		point("Baseline end", input.baselineEnd),
	);
	const plan = period(
		"Current plan",
		input.milestone ? undefined : point("Planned start", input.plannedStart),
		point("Planned end", input.plannedEnd),
	);
	const cutoff = point("Status date", input.cutoff);
	function observed(value?: string): string | undefined {
		const minute = scheduleMinute(value);
		if (minute !== undefined && cutoff && minute > cutoff.minute) return;
		return value;
	}

	const start = input.milestone ? undefined : observed(input.actualStart);
	const end = observed(input.actualEnd);
	const actual = period("Actual", point("Actual start", start), point("Actual end", end));
	const invalidRange = (start && !actual.start) || (end && !actual.end);
	if (
		!cutoff ||
		(!actual.end && (invalidRange || (actual.start && actual.start.day !== cutoff.day))) ||
		(actual.end && actual.end.day !== cutoff.day)
	) {
		if (!input.cutoff) details.push("Missing status date");
		return {
			report: {
				details,
				baseline: ["Schedule state unavailable"],
				plan: ["Schedule state unavailable"],
			},
		};
	}
	const forecast = actual.end ? undefined : point("Forecast end", input.forecastEnd);
	const remaining = difference(forecast, cutoff);
	if (remaining !== undefined && remaining < 0)
		details.push(input.indonesian ? "Prakiraan kedaluwarsa" : "Forecast is stale");
	if (!input.milestone && !actual.start && !actual.end)
		details.push(input.indonesian ? "Aktual belum diisi" : "Actuals missing");
	if (actual.start) {
		const elapsed = duration({ start: actual.start, end: actual.end ?? cutoff });
		if (elapsed !== undefined)
			details.push(
				(actual.end ? "Actual duration " : "Elapsed duration ") +
					amount(elapsed, actual.start, false),
			);
	}
	const observedProgress =
		end === input.actualEnd && start === input.actualStart ? input.progress : undefined;
	if (observedProgress !== undefined) {
		details.push("Progress " + observedProgress + "%");
		if (observedProgress === 100 && !actual.end)
			details.push("Progress is 100% without a recorded finish");
		if (observedProgress < 100 && actual.end)
			details.push("Progress is below 100% with a recorded finish");
	}
	if (
		difference(plan.end, baseline.end) === 0 &&
		(input.milestone || difference(plan.start, baseline.start) === 0)
	)
		details.push(input.indonesian ? "Rencana = baseline" : "Plan = baseline");
	if (!input.milestone)
		details.push(variance("Plan drift from baseline start", plan.start, baseline.start));
	details.push(variance("Plan drift from baseline finish", plan.end, baseline.end));
	const performance = performanceLabel(baseline, actual, cutoff, forecast, input.indonesian);
	if (performance) details.push(performance);
	return {
		performance,
		observedProgress,
		finishVariance: difference(actual.end, baseline.end),
		report: {
			baseline: compare(baseline, actual, input, cutoff, forecast),
			plan: compare(plan, actual, input, cutoff, forecast),
			details,
		},
	};
}
