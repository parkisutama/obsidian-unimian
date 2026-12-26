// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Parkis Utama

import { describe, expect, it } from "vitest";
import { dateSpan, dependencyGap, requiredShift } from "../src/core/gantt/dependencyRules";

const DAY = 86_400_000;
const span = (startDate: string, endDate: string, milestone = false) =>
	dateSpan({ startDate, endDate }, milestone);
const A = span("2026-01-05", "2026-01-10"); // January 5–9

describe("Gantt dependency rules", () => {
	it.each([
		["FS", span("2026-01-10", "2026-01-13"), span("2026-01-09", "2026-01-12")],
		["SS", span("2026-01-05", "2026-01-08"), span("2026-01-04", "2026-01-07")],
		["FF", span("2026-01-07", "2026-01-10"), span("2026-01-06", "2026-01-09")],
		["SF", span("2026-01-02", "2026-01-05"), span("2026-01-01", "2026-01-04")],
	] as const)("%s accepts equality and reports a one-day shortfall", (type, equal, early) => {
		expect(requiredShift(type, A, equal)).toBe(0);
		expect(dependencyGap(type, A, early)).toBe(-DAY);
		expect(requiredShift(type, A, early)).toBe(DAY);
	});

	it("compares mixed precision and ignores the library's trailing Z", () => {
		const timed = span("2026-01-05T09:00", "2026-01-10T17:00");
		expect(
			requiredShift("FS", timed, span("2026-01-10T17:00:00.000Z", "2026-01-11T00:00:00.000Z")),
		).toBe(0);
		expect(requiredShift("FS", timed, span("2026-01-10", "2026-01-11"))).toBe(17 * 3_600_000);
	});

	it("treats a milestone as the end of its finish day", () => {
		const milestone = span("2026-01-09", "2026-01-10", true);
		expect(milestone.start).toBe(milestone.end);
		expect(requiredShift("FS", A, milestone)).toBe(0);
		expect(requiredShift("FS", milestone, span("2026-01-09", "2026-01-11"))).toBe(DAY);
	});

	it("counts a daylight-saving day as one calendar day", () => {
		expect(
			requiredShift("FS", span("2026-03-28", "2026-03-30"), span("2026-03-29", "2026-03-31")),
		).toBe(DAY);
	});
});
