// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Parkis Utama

import { expect, it } from "vitest";
import {
	analyzeSchedule,
	scheduleFinishVariance,
	withScheduleCutoff,
} from "../src/core/gantt/scheduleTracking";
import { scheduleText } from "../src/views/gantt/scheduleText";

const en = scheduleText(false);
const id = scheduleText(true);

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
			expect(baseline.map(en.line)).toContain(
				start === "On-time" && finish === "on-time"
					? "On schedule"
					: `${start} start, ${finish} finish${start === "Late" && finish !== "late" ? " (recovered)" : ""}`,
			);
		});
	}
}

it("keeps plan drift, duration and each reference independent", () => {
	const { baseline, plan, details } = analyzeSchedule(sample);
	expect(baseline.map(en.line)).toContain("Start variance +3d");
	expect(baseline.map(en.line)).toContain("Finish variance +1d");
	expect(plan.map(en.line)).toContain("Finish variance −1d");
	expect(plan.map(en.line)).toContain("Duration variance −2d");
	expect(details.map(en.line)).toContain("Actual duration 8d");
	expect(details.map(en.line)).toContain("Plan drift from baseline start +2d");
});

it("counts only observed work and compares forecasts separately", () => {
	const input = { ...sample, forecastEnd: "2026-01-17", actualEnd: "2026-01-16" };
	expect(analyzeSchedule({ ...input, cutoff: "2026-01-14" }).baseline.map(en.line)).toContain(
		"Due today",
	);
	const report = analyzeSchedule({ ...input, cutoff: "2026-01-15" });
	expect(report.baseline.map(en.line)).toContain("Overdue by 1d");
	expect(report.plan.map(en.line)).toContain("In progress");
	expect(report.plan.map(en.line)).toContain("Forecast variance +1d");
	expect(report.details.map(en.line)).toContain("Elapsed duration 8d");
	expect(report.details.map(en.line).join()).not.toContain("Actual end 2026-01-16");
	expect(analyzeSchedule(input).plan.map(en.line).join()).not.toContain("Forecast");
});

it("preserves independent finish evidence and rejects invalid ranges", () => {
	const report = analyzeSchedule({ ...sample, actualStart: undefined, progress: 60 });
	expect(report.plan.map(en.line)).toContain("Finish variance −1d");
	expect(report.plan.map(en.line)).toContain("Start unknown");
	expect(report.details.map(en.line).join()).toContain("below 100");
	expect(
		analyzeSchedule({ ...sample, actualStart: "2026-01-16" })
			.details.map(en.line)
			.join(),
	).toContain("reversed");
	expect(analyzeSchedule({ ...sample, baselineEnd: "2026-02-30" }).plan.map(en.line)).toEqual(
		analyzeSchedule(sample).plan.map(en.line),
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
	expect(report.plan.map(en.line)).toContain("Finish variance +1 min");
	expect(report.baseline.map(en.line).join()).toContain("mixed precision");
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
		expect(analyzeSchedule(input).baseline.map(en.line)).toEqual(["Schedule state unavailable"]);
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
	expect(analyzeSchedule(input).baseline.map(en.line)).toEqual([
		"Finish variance +26d",
		"Late finish",
	]);
	const historical = { ...input, cutoff: "2026-12-25" };
	expect(scheduleFinishVariance(historical)).toBeUndefined();
	const historicalReport = analyzeSchedule(historical);
	const unconfirmed = analyzeSchedule({ ...historical, actualEnd: undefined });
	expect({
		baseline: historicalReport.baseline.map(en.line),
		plan: historicalReport.plan.map(en.line),
		details: historicalReport.details.map(en.line),
	}).toEqual({
		baseline: unconfirmed.baseline.map(en.line),
		plan: unconfirmed.plan.map(en.line),
		details: unconfirmed.details.map(en.line),
	});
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
	expect(report.details.map(id.line)).toContain("Rencana = baseline");
	expect(report.details.map(id.line)).toContain("Aktual belum diisi");
	expect(report.details.map(id.line).join()).toContain("kedaluwarsa");
	expect(report.baseline.map(id.line)).toContain("Tenggat lewat · aktual belum dikonfirmasi");
	expect(
		analyzeSchedule({ ...input, actualStart: sample.actualStart }).baseline.map(en.line),
	).toContain("Overdue by 2d");
});

it("reports recovery against only the reference whose finish was met", () => {
	expect(scheduleFinishVariance(sample)).toBe(1);
	expect(analyzeSchedule(sample).plan.map(en.line)).toContain(
		"Late start, early finish (recovered)",
	);
});

it("reports an open event by its date and a deadline as a contract date", () => {
	const event = {
		baselineEnd: "2026-03-10",
		plannedEnd: "2026-03-10",
		milestone: "event" as const,
	};
	const first = (cutoff: string, milestone: "event" | "deadline" = "event") =>
		analyzeSchedule({ ...event, milestone, cutoff }).baseline.map(en.line);
	expect(first("2026-03-06")).toEqual(["Upcoming"]);
	expect(first("2026-03-10")).toEqual(["Due today"]);
	expect(first("2026-03-11")).toEqual(["Deadline passed · actuals unconfirmed"]);
	expect(first("2026-03-11", "deadline")).toEqual(["Contract milestone"]);
});
