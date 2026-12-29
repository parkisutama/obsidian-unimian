// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Parkis Utama

import { expect, it } from "vitest";
import {
	assessScheduleHealth,
	currentForecast,
	observedFinish,
} from "../src/core/gantt/scheduleHealth";
import type { ScheduleInput } from "../src/core/gantt/scheduleTracking";

const day = (value?: number) =>
	value === undefined ? undefined : `2026-03-${String(value).padStart(2, "0")}`;
const work = (
	actualStart?: number,
	actualEnd?: number,
	forecastEnd?: number,
	cutoff = 6,
): ScheduleInput => ({
	baselineStart: day(2),
	baselineEnd: day(10),
	plannedStart: day(2),
	plannedEnd: day(10),
	actualStart: day(actualStart),
	actualEnd: day(actualEnd),
	forecastEnd: day(forecastEnd),
	cutoff: day(cutoff),
});

it.each([
	[4, undefined, undefined, 6, "at-risk", "amber"],
	[4, undefined, 10, 6, "in-progress", "neutral"],
	[4, undefined, 12, 6, "at-risk", "amber"],
	[4, undefined, 5, 6, "at-risk", "amber"],
	[2, undefined, undefined, 6, "in-progress", "neutral"],
	[2, undefined, undefined, 10, "in-progress", "neutral"],
	[2, undefined, 13, 11, "delayed", "red"],
	[undefined, undefined, undefined, 11, "awaiting", "neutral"],
	[undefined, undefined, 13, 11, "at-risk", "amber"],
	[4, 10, undefined, 11, "recovered", "green"],
	[4, 11, undefined, 11, "delayed", "red"],
	[2, 9, undefined, 11, "ahead", "green"],
	[2, 10, undefined, 11, "on-schedule", "green"],
	[undefined, undefined, undefined, 2, "upcoming", "neutral"],
	[undefined, undefined, undefined, 3, "awaiting", "neutral"],
	[2, 9, undefined, 6, "in-progress", "neutral"],
] as const)(
	"start %s, finish %s, forecast %s, cutoff %s is %s",
	(start, finish, forecast, cutoff, state, signal) => {
		expect(assessScheduleHealth(work(start, finish, forecast, cutoff))).toMatchObject({
			state,
			signal,
		});
	},
);

it("reports numeric variances without letting plan drift change health", () => {
	expect(assessScheduleHealth(work(4, undefined, 10))).toMatchObject({
		startVariance: 2,
		forecastVariance: 0,
		unit: "day",
	});
	expect(assessScheduleHealth({ ...work(2), plannedEnd: day(15) })).toMatchObject({
		state: "in-progress",
		planDrift: 5,
	});
	expect(assessScheduleHealth({ ...work(4), progress: 100 }).state).toBe("at-risk");
});
it("handles milestones without start evidence", () => {
	const event = { ...work(4), milestone: "event" as const };
	expect(assessScheduleHealth(event)).toMatchObject({ state: "upcoming" });
	expect(assessScheduleHealth(event).startVariance).toBeUndefined();
	expect(assessScheduleHealth({ ...event, cutoff: day(11) }).state).toBe("awaiting");
	expect(assessScheduleHealth({ ...event, forecastEnd: day(12) }).state).toBe("at-risk");
	expect(
		assessScheduleHealth({ ...event, milestone: "deadline", cutoff: day(11), forecastEnd: day(12) })
			.state,
	).toBe("deadline");
	expect(
		assessScheduleHealth({ ...event, milestone: "deadline", actualEnd: day(12), cutoff: day(12) })
			.state,
	).toBe("delayed");
	expect(assessScheduleHealth({ ...event, actualEnd: day(10), cutoff: day(12) }).state).toBe(
		"on-schedule",
	);
});
it("stays neutral when evidence cannot be compared", () => {
	expect(assessScheduleHealth({ ...work(4), baselineEnd: undefined })).toMatchObject({
		state: "no-baseline",
		signal: "neutral",
	});
	expect(assessScheduleHealth({ ...work(4), baselineStart: undefined }).state).toBe("in-progress");
	for (const [cutoff, state] of [
		[2, "no-baseline"],
		[3, "awaiting"],
		[11, "awaiting"],
	] as const)
		expect(
			assessScheduleHealth({
				...work(undefined, undefined, undefined, cutoff),
				baselineEnd: undefined,
			}),
		).toMatchObject({ state, signal: "neutral" });
	const event = {
		...work(undefined, undefined, undefined, 10),
		milestone: "event" as const,
		baselineEnd: undefined,
	};
	expect(assessScheduleHealth(event).state).toBe("no-baseline");
	expect(assessScheduleHealth({ ...event, cutoff: day(11) }).state).toBe("awaiting");
	expect(assessScheduleHealth({ ...event, cutoff: day(11), actualEnd: day(11) }).state).toBe(
		"no-baseline",
	);
	for (const change of [
		{ baselineEnd: "2026-02-30" },
		{ baselineEnd: "2026-03-10T17:00" },
		{ cutoff: "invalid" },
		{ actualStart: day(6), actualEnd: day(5) },
		{ baselineStart: day(11) },
	])
		expect(assessScheduleHealth({ ...work(4), ...change }).state).toBe("unknown");
});
it("needs a valid forecast only when the forecast decides the state", () => {
	const broken = { forecastEnd: "2026-02-30" };
	expect(assessScheduleHealth({ ...work(2, 10, undefined, 11), ...broken }).state).toBe(
		"on-schedule",
	);
	expect(assessScheduleHealth({ ...work(2, undefined, undefined, 11), ...broken }).state).toBe(
		"delayed",
	);
	expect(assessScheduleHealth({ ...work(2), ...broken }).state).toBe("unknown");
	expect(
		assessScheduleHealth({ ...work(undefined, undefined, undefined, 11), ...broken }).state,
	).toBe("unknown");
});
it("compares Date & time at minute precision", () => {
	const timed = {
		baselineStart: "2026-03-10T09:00",
		baselineEnd: "2026-03-10T17:00",
		actualStart: "2026-03-10T09:00",
		cutoff: "2026-03-10T17:00",
	};
	expect(assessScheduleHealth(timed).state).toBe("in-progress");
	expect(assessScheduleHealth({ ...timed, cutoff: "2026-03-10T17:01" }).state).toBe("delayed");
	expect(
		assessScheduleHealth({
			...timed,
			actualEnd: "2026-03-10T17:01",
			cutoff: "2026-03-10T18:00",
		}),
	).toMatchObject({ state: "delayed", finishVariance: 1, unit: "minute" });
});
it("exposes only observed finishes and current forecasts", () => {
	expect(observedFinish(work(2, 9, undefined, 8))).toBeUndefined();
	expect(observedFinish(work(2, 9, undefined, 9))).toBe(day(9));
	expect(currentForecast(work(2, undefined, 6))).toBe(day(6));
	expect(currentForecast(work(2, undefined, 5))).toBeUndefined();
	expect(currentForecast(work(2, 5, 12))).toBeUndefined();
});
it("ignores a broken start when the finish alone decides", () => {
	for (const broken of [{ actualStart: "2026-02-30" }, { baselineStart: "2026-02-30" }]) {
		expect(assessScheduleHealth({ ...work(4, 11, undefined, 11), ...broken })).toMatchObject({
			state: "delayed",
			finishVariance: 1,
		});
		expect(assessScheduleHealth({ ...work(4, 10, undefined, 11), ...broken }).state).toBe(
			"unknown",
		);
		expect(assessScheduleHealth({ ...work(4), ...broken }).state).toBe("unknown");
	}
	const { baselineStart: _start, ...noStart } = work(4, undefined, undefined, 11);
	expect(assessScheduleHealth({ ...noStart, baselineStart: "2026-02-30" }).state).toBe("delayed");
	expect(assessScheduleHealth({ ...work(undefined, 10, undefined, 11) }).state).toBe("on-schedule");
});
