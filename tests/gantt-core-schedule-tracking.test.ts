// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Parkis Utama

import { expect, it } from "vitest";
import {
	analyzeSchedule,
	scheduleFinishVariance,
	withScheduleCutoff,
} from "../src/core/gantt/scheduleTracking";

const sample = {
	baselineStart: "2026-01-05",
	baselineEnd: "2026-01-14",
	plannedStart: "2026-01-07",
	plannedEnd: "2026-01-16",
	actualStart: "2026-01-08",
	actualEnd: "2026-01-15",
	cutoff: "2026-01-16",
};

for (const [day, start] of [
	["03", "Early"],
	["05", "On-time"],
	["08", "Late"],
] as const) {
	for (const [endDay, finish] of [
		["12", "early"],
		["14", "on-time"],
		["16", "late"],
	] as const) {
		it(`compares ${start} start and ${finish} finish`, () => {
			const { baseline } = analyzeSchedule({
				...sample,
				actualStart: "2026-01-" + day,
				actualEnd: "2026-01-" + endDay,
			});
			expect(baseline).toContain(
				start === "On-time" && finish === "on-time"
					? "On schedule"
					: `${start} start, ${finish} finish${start === "Late" && finish !== "late" ? " (recovered)" : ""}`,
			);
		});
	}
}

it("keeps plan drift, duration and each reference independent", () => {
	const { baseline, plan, details } = analyzeSchedule(sample);
	expect(baseline).toContain("Start variance +3d");
	expect(baseline).toContain("Finish variance +1d");
	expect(plan).toContain("Finish variance −1d");
	expect(plan).toContain("Duration variance −2d");
	expect(details).toContain("Actual duration 8d");
	expect(details).toContain("Plan drift from baseline start +2d");
});

it("counts only observed work and compares forecasts separately", () => {
	const input = { ...sample, forecastEnd: "2026-01-17", actualEnd: "2026-01-16" };
	expect(analyzeSchedule({ ...input, cutoff: "2026-01-14" }).baseline).toContain("Due today");
	const report = analyzeSchedule({ ...input, cutoff: "2026-01-15" });
	expect(report.baseline).toContain("Overdue by 1d");
	expect(report.plan).toContain("In progress");
	expect(report.plan).toContain("Forecast variance +1d");
	expect(report.details).toContain("Elapsed duration 8d");
	expect(report.details.join()).not.toContain("Actual end 2026-01-16");
	expect(analyzeSchedule(input).plan.join()).not.toContain("Forecast");
});

it("preserves independent finish evidence and rejects invalid ranges", () => {
	const report = analyzeSchedule({ ...sample, actualStart: undefined, progress: 60 });
	expect(report.plan).toContain("Finish variance −1d");
	expect(report.plan).toContain("Start unknown");
	expect(report.details.join()).toContain("below 100");
	expect(analyzeSchedule({ ...sample, actualStart: "2026-01-16" }).details.join()).toContain(
		"reversed",
	);
	expect(analyzeSchedule({ ...sample, baselineEnd: "2026-02-30" }).plan).toEqual(
		analyzeSchedule(sample).plan,
	);
});

it("uses wall-clock minutes and suppresses mixed comparisons", () => {
	const report = analyzeSchedule({
		...sample,
		plannedEnd: "2026-01-15T17:00",
		actualEnd: "2026-01-15T17:01",
		actualStart: undefined,
		cutoff: "2026-01-15T17:01",
	});
	expect(report.plan).toContain("Finish variance +1 min");
	expect(report.baseline.join()).toContain("mixed precision");
});

it("defaults to the local reporting minute for timed work", () => {
	expect(
		withScheduleCutoff({ actualStart: "2026-01-08T12:00" }, new Date(2026, 0, 8, 14, 5)).cutoff,
	).toBe("2026-01-08T14:05");
});

it("does not classify reversed actual dates or malformed cutoffs as late work", () => {
	for (const input of [
		{ ...sample, actualStart: "2026-01-16" },
		{ ...sample, cutoff: "invalid" },
	]) {
		expect(analyzeSchedule(input).baseline).toEqual(["Schedule state unavailable"]);
	}
});

it("measures milestone finish against the approved date only after observation", () => {
	const input = {
		milestone: "deadline" as const,
		baselineEnd: "2026-11-30",
		actualEnd: "2026-12-26",
		cutoff: "2026-12-26",
	};
	expect(scheduleFinishVariance(input)).toBe(26);
	expect(analyzeSchedule(input).baseline).toEqual(["Finish variance +26d", "Late finish"]);
	const historical = { ...input, cutoff: "2026-12-25" };
	expect(scheduleFinishVariance(historical)).toBeUndefined();
	expect(analyzeSchedule(historical)).toEqual(
		analyzeSchedule({ ...historical, actualEnd: undefined }),
	);
});

it("distinguishes missing confirmation from a known late start and flags stale forecasts", () => {
	const input = {
		...sample,
		actualStart: undefined,
		actualEnd: undefined,
		plannedStart: sample.baselineStart,
		plannedEnd: sample.baselineEnd,
		forecastEnd: "2026-01-15",
		indonesian: true,
	};
	const report = analyzeSchedule(input);
	expect(report.details).toContain("Rencana = baseline");
	expect(report.details).toContain("Aktual belum diisi");
	expect(report.details.join()).toContain("kedaluwarsa");
	expect(report.baseline).toContain("Tenggat lewat · aktual belum dikonfirmasi");
	expect(analyzeSchedule({ ...input, actualStart: sample.actualStart }).baseline).toContain(
		"Overdue by 2d",
	);
});

it("reports recovery against only the reference whose finish was met", () => {
	expect(scheduleFinishVariance(sample)).toBe(1);
	expect(analyzeSchedule(sample).plan).toContain("Late start, early finish (recovered)");
});

it("assesses performance against baseline only from evidence at the cutoff", () => {
	expect(analyzeSchedule(sample).details).toContain("Delayed");
	const recovered = { ...sample, actualEnd: sample.baselineEnd };
	expect(analyzeSchedule(recovered).details).toContain("Recovered");
	expect(analyzeSchedule({ ...recovered, indonesian: true }).details).toContain("Terkejar");
	expect(analyzeSchedule({ ...recovered, actualStart: sample.baselineStart }).details).toContain(
		"On schedule",
	);
	expect(
		analyzeSchedule({ ...sample, actualStart: sample.baselineStart, actualEnd: "2026-01-13" })
			.details,
	).toContain("Ahead");
	const open = { ...sample, cutoff: "2026-01-10", forecastEnd: "2026-01-16" };
	expect(analyzeSchedule(open).details).toContain("At risk");
	expect(analyzeSchedule({ ...open, baselineEnd: undefined }).details).not.toContain("At risk");
});
