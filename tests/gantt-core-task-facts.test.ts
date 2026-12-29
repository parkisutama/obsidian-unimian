// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Parkis Utama

import type { Task } from "@jaeungkim/gantt-chart";
import { describe, expect, it } from "vitest";
import { currentForecast, observedFinish } from "../src/core/gantt/scheduleHealth";
import { type ScheduleInput, scheduleMinute } from "../src/core/gantt/scheduleTracking";
import { buildTaskFacts, type TaskFacts } from "../src/core/gantt/taskFacts";

const DAY = 86_400_000;

const task = (overrides: Partial<Task> = {}): Task => ({
	id: "T",
	name: "T",
	startDate: "2026-03-02",
	endDate: "2026-03-11",
	parentId: null,
	sequence: "T",
	...overrides,
});

const facts = (
	change: Partial<ScheduleInput> | null = {},
	progress?: number,
	actualStartMapped = true,
): TaskFacts => {
	const tasks = [task()];
	const schedules =
		change === null
			? new Map<string, ScheduleInput>()
			: new Map<string, ScheduleInput>([["T", { cutoff: "2026-03-06", ...change }]]);
	const progressMap =
		progress === undefined ? new Map<string, number>() : new Map<string, number>([["T", progress]]);
	return buildTaskFacts(tasks, schedules, progressMap, { actualStartMapped }).get("T")!;
};

describe("Gantt task facts", () => {
	it("finished by evidence", () => {
		const fact = facts({ actualEnd: "2026-03-05" });
		expect(fact.finished).toBe(true);
		expect(fact.finish).toBe(Date.UTC(2026, 2, 6));
		expect(fact.startObserved).toBe(true);
	});

	it("finished by progress", () => {
		const fact = facts(null, 100);
		expect(fact.finished).toBe(true);
		expect(fact.kind).toBe("work");
		expect(fact.outdated).toBe(false);
	});

	it("tracking off, open", () => {
		const fact = facts(null);
		expect(fact.kind).toBe("work");
		expect(fact.finished).toBe(false);
		expect(fact.outdated).toBe(false);
		expect(fact.unreadable).toBe(false);
	});

	it("ignores future evidence", () => {
		const fact = facts({ actualStart: "2026-03-07", actualEnd: "2026-03-07" });
		expect(fact.finished).toBe(false);
		expect(fact.startObserved).toBe(false);
		expect(fact.finish).toBeUndefined();
	});

	it("current forecast", () => {
		const fact = facts({ actualStart: "2026-03-04", forecastEnd: "2026-03-12" });
		expect(fact.finish).toBe(Date.UTC(2026, 2, 13));
		expect(fact.start).toBe(Date.UTC(2026, 2, 4));
	});

	it("stale forecast", () => {
		const fact = facts({ forecastEnd: "2026-03-05" });
		expect(fact.finish).toBeUndefined();
	});

	it("passed finish", () => {
		const fact = facts({ actualStart: "2026-03-02", cutoff: "2026-03-11" });
		expect(fact.outdated).toBe(true);
	});

	it("due date", () => {
		const fact = facts({ actualStart: "2026-03-02", cutoff: "2026-03-10" });
		expect(fact.outdated).toBe(false);
	});

	it("forecast clears passed date", () => {
		const fact = facts({ cutoff: "2026-03-11", forecastEnd: "2026-03-13" });
		expect(fact.outdated).toBe(false);
	});

	it("passed start", () => {
		const fact = facts({ cutoff: "2026-03-03" });
		expect(fact.outdated).toBe(true);
	});

	it("start due today", () => {
		const fact = facts({ cutoff: "2026-03-02" });
		expect(fact.outdated).toBe(false);
	});

	it("start not mapped", () => {
		const fact = facts({}, undefined, false);
		expect(fact.outdated).toBe(false);
	});

	it("passed start with forecast", () => {
		const fact = facts({ forecastEnd: "2026-03-12" });
		expect(fact.outdated).toBe(false);
	});

	it("timed forecast", () => {
		const fact = facts({
			forecastEnd: "2026-03-12T15:00",
			cutoff: "2026-03-06T12:00",
		});
		expect(fact.finish).toBe(Date.UTC(2026, 2, 12, 15, 0));
	});

	it("Date forecast, timed work", () => {
		const fact = facts({
			actualStart: "2026-03-04T09:00",
			forecastEnd: "2026-03-12",
			cutoff: "2026-03-06T12:00",
		});
		expect(fact.finish).toBe(Date.UTC(2026, 2, 13));
		expect(fact.startObserved).toBe(true);
	});

	it("timed forecast, Date cutoff", () => {
		const fact = facts({ forecastEnd: "2026-03-06T08:00", cutoff: "2026-03-06" });
		expect(fact.finish).toBe(Date.UTC(2026, 2, 6, 8, 0));
	});

	it("timed finish, Date cutoff", () => {
		const fact = facts({ actualEnd: "2026-03-06T17:00", cutoff: "2026-03-06" });
		expect(fact.finished).toBe(true);
	});

	it("malformed forecast", () => {
		const fact = facts({ actualStart: "2026-03-02", forecastEnd: "Invalid date" });
		expect(fact.unreadable).toBe(true);
		expect(fact.finish).toBeUndefined();
	});

	it("finished ignores malformed forecast", () => {
		const fact = facts({ forecastEnd: "Invalid date" }, 100);
		expect(fact.unreadable).toBe(false);
	});

	it("milestone kinds", () => {
		const deadline = facts(
			{ milestone: "deadline", actualEnd: "2026-03-05", cutoff: "2026-03-11" },
			100,
		);
		expect(deadline.kind).toBe("deadline");
		expect(deadline.finished).toBe(false);
		expect(deadline.outdated).toBe(false);
		const event = facts({ milestone: "event" });
		expect(event.kind).toBe("event");
	});

	it("malformed actual start", () => {
		const fact = facts({ actualStart: "bad" });
		expect(fact.startObserved).toBe(false);
		expect(fact.unreadable).toBe(true);
	});
});

describe("Gantt task facts agreement", () => {
	it("agrees with observed finish and current forecast when precisions match", () => {
		const finishOf = (value: string) =>
			scheduleMinute(value)! * 60_000 + (value.length === 10 ? DAY : 0);
		const cases: Array<{ cutoff: string; input: Partial<ScheduleInput> }> = [
			{ cutoff: "2026-03-06", input: { actualStart: "2026-03-02", actualEnd: "2026-03-05" } },
			{
				cutoff: "2026-03-06T18:00",
				input: { actualStart: "2026-03-04T09:00", actualEnd: "2026-03-06T17:00" },
			},
			{ cutoff: "2026-03-06", input: { actualStart: "2026-03-02", forecastEnd: "2026-03-12" } },
			{
				cutoff: "2026-03-06T12:00",
				input: { actualStart: "2026-03-04T09:00", forecastEnd: "2026-03-12T15:00" },
			},
			{ cutoff: "2026-03-06", input: { actualStart: "2026-03-02", forecastEnd: "2026-03-05" } },
		];
		for (const { cutoff, input } of cases) {
			const schedule: ScheduleInput = { cutoff, ...input };
			const fact = facts(schedule);
			const observed = observedFinish(schedule);
			const forecast = currentForecast(schedule);
			expect(fact.finish).toBe(
				observed !== undefined
					? finishOf(observed)
					: forecast !== undefined
						? finishOf(forecast)
						: undefined,
			);
		}
	});
});
