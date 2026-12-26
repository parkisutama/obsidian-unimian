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

export type ReportCode =
	| "baseline-start"
	| "baseline-start-malformed"
	| "baseline-end"
	| "baseline-end-malformed"
	| "planned-start"
	| "planned-start-malformed"
	| "planned-end"
	| "planned-end-malformed"
	| "status-date"
	| "status-date-malformed"
	| "actual-start"
	| "actual-start-malformed"
	| "actual-end"
	| "actual-end-malformed"
	| "forecast-end"
	| "forecast-end-malformed"
	| "baseline-duration-mixed"
	| "plan-duration-mixed"
	| "actual-duration-mixed"
	| "baseline-range-reversed"
	| "plan-range-reversed"
	| "actual-range-reversed"
	| "start-variance"
	| "start-variance-missing-reference"
	| "start-variance-unavailable-endpoint"
	| "start-variance-mixed-precision"
	| "finish-variance"
	| "finish-variance-missing-reference"
	| "finish-variance-unavailable-endpoint"
	| "finish-variance-mixed-precision"
	| "forecast-variance"
	| "forecast-variance-missing-reference"
	| "forecast-variance-unavailable-endpoint"
	| "forecast-variance-mixed-precision"
	| "plan-drift-start"
	| "plan-drift-start-missing-reference"
	| "plan-drift-start-unavailable-endpoint"
	| "plan-drift-start-mixed-precision"
	| "plan-drift-finish"
	| "plan-drift-finish-missing-reference"
	| "plan-drift-finish-unavailable-endpoint"
	| "plan-drift-finish-mixed-precision"
	| "duration"
	| "actual-duration"
	| "elapsed-duration"
	| "duration-variance"
	| "completion"
	| "finish-early"
	| "finish-on-time"
	| "finish-late"
	| "contract-milestone"
	| "start-unknown"
	| "finish-state-mixed-precision"
	| "start-state-mixed-precision"
	| "overdue"
	| "deadline-passed"
	| "due-today"
	| "due-now"
	| "in-progress"
	| "upcoming"
	| "actuals-missing"
	| "due-to-start"
	| "start-missing-reference"
	| "finish-missing-reference"
	| "schedule-unavailable"
	| "missing-status-date"
	| "forecast-stale"
	| "progress"
	| "progress-100-without-finish"
	| "progress-below-100-with-finish"
	| "plan-equals-baseline";

export interface ReportLine {
	code: ReportCode;
	value?: number;
	unit?: "day" | "minute";
	raw?: string;
	start?: "early" | "on-time" | "late";
	finish?: "early" | "on-time" | "late";
	recovered?: boolean;
}

export interface ScheduleReport {
	baseline: ReportLine[];
	plan: ReportLine[];
	details: ReportLine[];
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

function unit(point: Point): "day" | "minute" {
	return point.day ? "day" : "minute";
}

function duration({ start, end }: Period): number | undefined {
	const delta = difference(end, start);
	return delta === undefined ? undefined : delta + (start?.day ? 1 : 0);
}

type VarianceKind =
	| "start-variance"
	| "finish-variance"
	| "forecast-variance"
	| "plan-drift-start"
	| "plan-drift-finish";

function variance(kind: VarianceKind, value?: Point, reference?: Point): ReportLine {
	if (!reference) return { code: `${kind}-missing-reference` };
	if (!value) return { code: `${kind}-unavailable-endpoint` };
	const delta = difference(value, reference);
	if (delta === undefined) return { code: `${kind}-mixed-precision` };
	return { code: kind, value: delta, unit: unit(reference) };
}

function timing(delta: number): "early" | "on-time" | "late" {
	if (delta === 0) return "on-time";
	return delta > 0 ? "late" : "early";
}

function finishLine(finish: number): ReportLine {
	const value = timing(finish);
	return {
		code: value === "early" ? "finish-early" : value === "late" ? "finish-late" : "finish-on-time",
	};
}

function compare(
	reference: Period,
	actual: Period,
	input: ScheduleInput,
	cutoff: Point,
	forecast?: Point,
): ReportLine[] {
	const lines: ReportLine[] = [];
	const start = difference(actual.start, reference.start);
	const finish = difference(actual.end, reference.end);
	if (input.milestone === "deadline" && !actual.end) return [{ code: "contract-milestone" }];
	if (input.milestone && actual.end) {
		lines.push(variance("finish-variance", actual.end, reference.end));
		if (finish !== undefined) lines.push(finishLine(finish));
		return lines;
	}
	const length = input.milestone ? undefined : duration(reference);
	if (length !== undefined && reference.start)
		lines.push({ code: "duration", value: length, unit: unit(reference.start) });
	if (actual.start) lines.push(variance("start-variance", actual.start, reference.start));
	else if (actual.end) lines.push({ code: "start-unknown" });
	if (actual.end) {
		lines.push(variance("finish-variance", actual.end, reference.end));
		if (start !== undefined && finish !== undefined && actual.start && length !== undefined) {
			const elapsed = duration(actual);
			if (elapsed !== undefined)
				lines.push({
					code: "duration-variance",
					value: elapsed - length,
					unit: unit(actual.start),
				});
			const recovered = start > 0 && finish <= 0;
			lines.unshift({
				code: "completion",
				start: timing(start),
				finish: timing(finish),
				...(recovered ? { recovered: true } : {}),
			});
		} else if (finish !== undefined) lines.push(finishLine(finish));
		return lines;
	}

	if (cutoff && reference.end && cutoff.day !== reference.end.day)
		lines.push({ code: "finish-state-mixed-precision" });
	if (!actual.start && cutoff && reference.start && cutoff.day !== reference.start.day)
		lines.push({ code: "start-state-mixed-precision" });
	const delay = difference(cutoff, reference.end);
	const wait = difference(cutoff, reference.start);
	if (delay !== undefined && delay > 0) {
		if (actual.start) lines.unshift({ code: "overdue", value: delay, unit: unit(cutoff) });
		else lines.unshift({ code: "deadline-passed" });
	} else if (delay === 0) lines.unshift({ code: cutoff.day ? "due-today" : "due-now" });
	else if (actual.start) lines.unshift({ code: "in-progress" });
	else if (input.milestone && delay !== undefined) lines.unshift({ code: "upcoming" });
	else if (wait !== undefined) {
		if (wait > 0) lines.unshift({ code: "actuals-missing" });
		else lines.unshift({ code: wait === 0 ? "due-to-start" : "upcoming" });
	}
	if (!input.milestone && !reference.start) lines.push({ code: "start-missing-reference" });
	if (!reference.end) lines.push({ code: "finish-missing-reference" });
	if (forecast) lines.push(variance("forecast-variance", forecast, reference.end));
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

type DateLabel =
	| "Baseline start"
	| "Baseline end"
	| "Planned start"
	| "Planned end"
	| "Status date"
	| "Actual start"
	| "Actual end"
	| "Forecast end";

const DATE_CODES: Readonly<Record<DateLabel, readonly [ReportCode, ReportCode]>> = {
	"Baseline start": ["baseline-start", "baseline-start-malformed"],
	"Baseline end": ["baseline-end", "baseline-end-malformed"],
	"Planned start": ["planned-start", "planned-start-malformed"],
	"Planned end": ["planned-end", "planned-end-malformed"],
	"Status date": ["status-date", "status-date-malformed"],
	"Actual start": ["actual-start", "actual-start-malformed"],
	"Actual end": ["actual-end", "actual-end-malformed"],
	"Forecast end": ["forecast-end", "forecast-end-malformed"],
};

type PeriodLabel = "Baseline" | "Current plan" | "Actual";

const PERIOD_CODES: Readonly<Record<PeriodLabel, readonly [ReportCode, ReportCode]>> = {
	Baseline: ["baseline-duration-mixed", "baseline-range-reversed"],
	"Current plan": ["plan-duration-mixed", "plan-range-reversed"],
	Actual: ["actual-duration-mixed", "actual-range-reversed"],
};

export function evaluateSchedule(input: ScheduleInput): {
	report: ScheduleReport;
	finishVariance?: number;
	performance?: string;
	observedProgress?: number;
} {
	const details: ReportLine[] = [];
	function point(label: DateLabel, value?: string): Point | undefined {
		if (!value) return;
		const minute = scheduleMinute(value);
		const [valid, malformed] = DATE_CODES[label];
		details.push({ code: minute === undefined ? malformed : valid, raw: value });
		if (minute === undefined) return;
		return { minute, day: value.length === 10 };
	}

	function period(label: PeriodLabel, start?: Point, end?: Point): Period {
		if (start && end) {
			const [mixed, reversed] = PERIOD_CODES[label];
			if (start.day !== end.day) details.push({ code: mixed });
			else if (start.minute > end.minute) {
				details.push({ code: reversed });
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
		if (!input.cutoff) details.push({ code: "missing-status-date" });
		return {
			report: {
				details,
				baseline: [{ code: "schedule-unavailable" }],
				plan: [{ code: "schedule-unavailable" }],
			},
		};
	}
	const forecast = actual.end ? undefined : point("Forecast end", input.forecastEnd);
	const remaining = difference(forecast, cutoff);
	if (remaining !== undefined && remaining < 0) details.push({ code: "forecast-stale" });
	if (!input.milestone && !actual.start && !actual.end) details.push({ code: "actuals-missing" });
	if (actual.start) {
		const elapsed = duration({ start: actual.start, end: actual.end ?? cutoff });
		if (elapsed !== undefined)
			details.push({
				code: actual.end ? "actual-duration" : "elapsed-duration",
				value: elapsed,
				unit: unit(actual.start),
			});
	}
	const observedProgress =
		end === input.actualEnd && start === input.actualStart ? input.progress : undefined;
	if (observedProgress !== undefined) {
		details.push({ code: "progress", value: observedProgress });
		if (observedProgress === 100 && !actual.end)
			details.push({ code: "progress-100-without-finish" });
		if (observedProgress < 100 && actual.end)
			details.push({ code: "progress-below-100-with-finish" });
	}
	if (
		difference(plan.end, baseline.end) === 0 &&
		(input.milestone || difference(plan.start, baseline.start) === 0)
	)
		details.push({ code: "plan-equals-baseline" });
	if (!input.milestone) details.push(variance("plan-drift-start", plan.start, baseline.start));
	details.push(variance("plan-drift-finish", plan.end, baseline.end));
	const performance = performanceLabel(baseline, actual, cutoff, forecast, input.indonesian);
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
