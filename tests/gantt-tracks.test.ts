// @vitest-environment happy-dom
// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Parkis Utama

import { expect, it } from "vitest";
import type { ScheduleInput } from "../src/core/gantt/scheduleTracking";
import { mountScheduleTracks, scheduleRangeHandler } from "../src/views/gantt/scheduleTracks";

const input = {
	baselineStart: "2026-01-01",
	baselineEnd: "2026-01-02",
	actualStart: "2026-01-02",
	actualEnd: "2026-01-09",
	cutoff: "2026-01-04",
	forecastEnd: "2026-01-07",
};

const grid =
	'<div class="gantt-grid-row" data-row-id="A.md" style="transform: translateY(38px)"></div>';

function mount(markup: string, record: ScheduleInput = input, showPerformance = false) {
	const host = document.createElement("div");
	host.innerHTML = `<div class="gantt-content" style="width: 1000px">
		<div class="gantt-task-row" style="transform: translateY(38px)"></div>
		${markup}
	</div>`;
	const update = scheduleRangeHandler(host);
	const dispose = mountScheduleTracks(host, new Map([["A.md", record]]), {
		showActual: true,
		showBaseline: true,
		showForecast: true,
		showPerformance,
	});
	update({ start: new Date("2026-01-01"), end: new Date("2026-01-11") });
	return { host, dispose, update };
}

it("draws a virtualized plan's tracks through the reporting cutoff and handles range changes", () => {
	const { host, dispose, update } = mount(
		'<div class="gantt-grid-row" data-row-id="A.md" style="transform: translateY(38px)"></div>',
	);
	expect(host.querySelector<HTMLElement>(".baseline")?.style.width).toBe("200px");
	expect(host.querySelector<HTMLElement>(".actual.open")?.style.width).toBe("300px");
	expect(host.querySelector<HTMLElement>(".forecast")?.style.left).toBe("400px");
	update({ start: new Date("2026-01-01"), end: new Date("2026-01-21") });
	expect(host.querySelector<HTMLElement>(".forecast")?.style.left).toBe("200px");
	expect(host.querySelectorAll(".unimian-schedule-track")).toHaveLength(3);
	dispose();
	expect(host.querySelector(".unimian-schedule-track")).toBeNull();
});

it("uses mounted bars when the task list is hidden and clears recycled rows", async () => {
	const { host, dispose } = mount(`<div class="gantt-bar-wrap" style="transform: translateY(38px)">
		<div class="gantt-task-bar" data-task-id="A.md"></div>
	</div>`);
	expect(host.querySelector(".actual")).toBeTruthy();
	host.querySelector(".gantt-task-bar")?.setAttribute("data-task-id", "B.md");
	await new Promise((resolve) => setTimeout(resolve, 0));
	expect(host.querySelector(".actual")).toBeNull();
	dispose();
});

it("labels completed work against the baseline and omits a duplicate plan track", () => {
	const { host, dispose } = mount(grid, {
		plannedStart: "2026-11-02",
		plannedEnd: "2026-11-30",
		baselineStart: "2026-11-02",
		baselineEnd: "2026-11-30",
		actualStart: "2026-12-20",
		actualEnd: "2026-12-26",
		cutoff: "2026-12-26",
		indonesian: true,
	});
	expect(host.querySelector(".baseline")).toBeNull();
	expect(host.querySelector(".actual .unimian-track-label")?.textContent).toBe(
		"Selesai 26 Des · +26 hari",
	);
	dispose();
});

it("shows a focusable finish marker without inventing a start", () => {
	const { host, dispose } = mount(grid, {
		...input,
		actualStart: undefined,
		actualEnd: "2026-01-03",
	});
	const marker = host.querySelector<HTMLElement>(".actual.marker.narrow");
	expect(marker?.tabIndex).toBe(0);
	expect(marker?.textContent).toBe("Finished 3 Jan · +1d");
	expect(host.querySelector(".forecast")).toBeNull();
	dispose();
});

it("does not reveal a future finish and marks a stale forecast separately", () => {
	const { host, dispose } = mount(grid, { ...input, forecastEnd: "2026-01-03" });
	expect(host.querySelector(".actual.open")?.textContent).toBe("In progress");
	expect(host.querySelector(".forecast.stale.marker")?.textContent).toBe("Stale forecast");
	dispose();
});

it("flags missing actuals on overdue plans except for milestones", () => {
	const plan = {
		plannedStart: "2026-01-01",
		plannedEnd: "2026-01-02",
		cutoff: input.cutoff,
		indonesian: true,
	};
	const { host, dispose } = mount(grid, plan);
	expect(host.querySelector(".missing.overdue")?.textContent).toBe(
		"Tenggat lewat · aktual belum dikonfirmasi",
	);
	dispose();
	const milestone = mount(grid, { ...plan, milestone: "deadline" as const });
	expect(milestone.host.querySelector(".missing")).toBeNull();
	milestone.dispose();
});

it("moves the caption left near the viewport edge and back after scrolling", () => {
	const { host, dispose } = mount(grid, { ...input, actualEnd: "2026-01-02" });
	const track = host.querySelector<HTMLElement>(".actual")!;
	const caption = track.querySelector<HTMLElement>(".unimian-track-label")!;
	host.getBoundingClientRect = () => new DOMRect(0, 0, 600, 200);
	track.getBoundingClientRect = () => new DOMRect(520, 0, 50, 20);
	Object.defineProperty(caption, "offsetWidth", { value: 160 });
	host.dispatchEvent(new Event("scroll"));
	expect(track.classList.contains("label-before")).toBe(true);
	track.getBoundingClientRect = () => new DOMRect(100, 0, 50, 20);
	host.dispatchEvent(new Event("scroll"));
	expect(track.classList.contains("label-before")).toBe(false);
	dispose();
});

it.each([7, 30, 92, 365])(
	"retains one-day work across a %i-day timeline and recycled rows",
	async (days) => {
		const { host, update, dispose } = mount(grid, { ...input, actualEnd: "2026-01-02" });
		const start = new Date("2026-01-01");
		update({ start, end: new Date(start.getTime() + days * 86400000) });
		const actual = host.querySelector<HTMLElement>(".actual")!;
		expect(Number.parseFloat(actual.style.width)).toBeCloseTo(1000 / days);
		const row = host.querySelector<HTMLElement>(".gantt-task-row")!;
		row.style.transform = "translateY(0px)";
		await new Promise((resolve) => setTimeout(resolve, 0));
		expect(host.querySelector(".actual")).toBeNull();
		row.style.transform = "translateY(38px)";
		await new Promise((resolve) => setTimeout(resolve, 0));
		expect(host.querySelector(".actual")).toBeTruthy();
		dispose();
	},
);

it("adds performance and progress only from observed work", () => {
	const record = { ...input, actualEnd: input.baselineEnd, progress: 100 };
	const done = mount(grid, record, true);
	expect(done.host.querySelector(".actual")?.textContent).toBe(
		"Finished 2 Jan · 0d · Recovered · 100%",
	);
	done.dispose();
	const open = mount(
		grid,
		{ ...record, actualEnd: input.actualEnd, cutoff: input.actualStart },
		true,
	);
	expect(open.host.querySelector(".actual")?.textContent).toBe("At risk");
	open.dispose();
});
