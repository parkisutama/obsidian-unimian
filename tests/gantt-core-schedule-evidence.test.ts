// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Parkis Utama

import { expect, it } from "vitest";
import {
	type ScheduleField,
	schedulePrompts,
	validateScheduleEdit,
} from "../src/core/gantt/scheduleEvidence";
import { assessScheduleHealth } from "../src/core/gantt/scheduleHealth";
import type { ScheduleInput } from "../src/core/gantt/scheduleTracking";

const input: ScheduleInput = {
	baselineStart: "2026-03-02",
	baselineEnd: "2026-03-10",
	plannedStart: "2026-03-02",
	plannedEnd: "2026-03-10",
	actualStart: "2026-03-04",
};
const now = "2026-03-06";

it("validates schedule date edits", () => {
	expect(validateScheduleEdit(input, "actualEnd", "2026-03-06", now)).toBeNull();
	expect(validateScheduleEdit(input, "actualEnd", "2026-03-07", now)).toBe("future");
	expect(validateScheduleEdit(input, "actualEnd", "2026-03-03", now)).toBe("reversed");
	expect(
		validateScheduleEdit({ ...input, actualEnd: "2026-03-05" }, "actualStart", "2026-03-06", now),
	).toBe("reversed");
	expect(
		validateScheduleEdit({ ...input, actualStart: undefined }, "actualEnd", "2026-03-05", now),
	).toBeNull();
	expect(validateScheduleEdit(input, "forecastEnd", "2026-03-01", now)).toBeNull();
	expect(validateScheduleEdit(input, "forecastEnd", "2026-02-30", now)).toBe("invalid");
	expect(validateScheduleEdit(input, "actualEnd", null, now)).toBeNull();
});

it("reports missing schedule evidence prompts", () => {
	const all = new Set<ScheduleField>(["actualStart", "actualEnd", "forecastEnd"]);
	const prompts = (change: Partial<ScheduleInput>, mapped = all) => {
		const next = { ...input, cutoff: now, ...change };
		return schedulePrompts(next, assessScheduleHealth(next), mapped).map((item) => item.prompt);
	};
	expect(prompts({})).toEqual(["no-forecast"]);
	expect(prompts({ forecastEnd: "2026-03-05" })).toEqual(["stale-forecast"]);
	expect(prompts({ forecastEnd: "2026-03-10" })).toEqual([]);
	expect(prompts({ actualStart: undefined, progress: 10 })).toContain("no-actual-start");
	expect(prompts({ progress: 100, forecastEnd: "2026-03-10" })).toEqual(["no-actual-finish"]);
	expect(prompts({ actualEnd: "2026-03-06", progress: 90 })).toEqual(["progress-below-100"]);
	const event = { actualStart: undefined, milestone: "event" as const };
	expect(prompts({ ...event, cutoff: "2026-03-11" })).toEqual(["confirm-finish"]);
	expect(prompts({ ...event, cutoff: "2026-03-11", progress: 100 })).toEqual(["confirm-finish"]);
	expect(prompts({ ...event, progress: 100 })).toEqual(["no-actual-finish"]);
	expect(prompts({ ...event, progress: 50 })).toEqual([]);
	expect(prompts({ ...event, actualEnd: "2026-03-06", progress: 90 })).toEqual([
		"progress-below-100",
	]);
	expect(
		prompts({ actualStart: undefined, milestone: "deadline", cutoff: "2026-03-11", progress: 100 }),
	).toEqual([]);
	expect(prompts({}, new Set())).toEqual([]);
});

it("compares timed edits by the minute and ignores mixed precision", () => {
	const timed = { ...input, actualStart: "2026-03-06T09:00" };
	const at = "2026-03-06T10:00";
	expect(validateScheduleEdit(timed, "actualEnd", "2026-03-06T10:00", at)).toBeNull();
	expect(validateScheduleEdit(timed, "actualEnd", "2026-03-06T10:01", at)).toBe("future");
	expect(validateScheduleEdit(timed, "actualEnd", "2026-03-06T08:59", at)).toBe("reversed");
	expect(validateScheduleEdit(timed, "actualEnd", "2026-03-05", now)).toBeNull();
	expect(validateScheduleEdit(timed, "actualEnd", "", now)).toBe("invalid");
});
