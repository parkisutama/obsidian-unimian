// @vitest-environment happy-dom
// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Parkis Utama

import { expect, it } from "vitest";
import type { ScheduleInput } from "../src/core/gantt/scheduleTracking";
import {
	healthShape,
	mountScheduleTracks,
	scheduleRangeHandler,
} from "../src/views/gantt/scheduleTracks";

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
	expect(host.querySelector(".actual.open")?.textContent).toBe("");
	expect(host.querySelector(".actual.open")?.getAttribute("aria-label")).toBeTruthy();
	expect(host.querySelector(".forecast.stale.marker")?.textContent).toBe("Forecast is stale");
	dispose();
});

it("flags missing actuals on overdue plans except for milestones", () => {
	const plan = {
		plannedStart: "2026-01-01",
		plannedEnd: "2026-01-02",
		cutoff: input.cutoff,
		indonesian: true,
	};
	const { host, dispose } = mount(grid, plan, true);
	expect(host.querySelector(".missing.overdue")?.textContent).toBe("○Menunggu konfirmasi");
	dispose();
	const hidden = mount(grid, plan, false);
	expect(hidden.host.querySelector(".missing.overdue")?.textContent).toBe("");
	const lane = hidden.host.querySelector<HTMLElement>(".missing.overdue");
	expect(lane?.tabIndex).toBe(0);
	expect(lane?.getAttribute("aria-label")).toBeTruthy();
	hidden.dispose();
	const milestone = mount(grid, { ...plan, milestone: "deadline" as const }, true);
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
		"●Recovered · Finished 2 Jan · 0d · 100%",
	);
	expect(done.host.querySelector(".unimian-health-shape")?.getAttribute("aria-hidden")).toBe(
		"true",
	);
	expect(done.host.querySelector<HTMLElement>(".unimian-health-shape")?.dataset.signal).toBe(
		"green",
	);
	done.dispose();
	const open = mount(
		grid,
		{ ...record, actualEnd: input.actualEnd, cutoff: input.actualStart },
		true,
	);
	expect(open.host.querySelector(".actual")?.textContent).toBe("▲At risk");
	open.dispose();
	const observedOpen = mount(
		grid,
		{ ...record, actualEnd: undefined, cutoff: input.actualStart },
		true,
	);
	expect(observedOpen.host.querySelector(".actual")?.textContent).toBe("▲At risk · 100%");
	observedOpen.dispose();
	const hidden = mount(grid, record, false);
	expect(hidden.host.querySelector(".actual")?.textContent).toBe("Finished 2 Jan · 0d · 100%");
	expect(hidden.host.querySelector(".unimian-health-shape")).toBeNull();
	hidden.dispose();
	const hiddenOpen = mount(
		grid,
		{ ...record, actualEnd: undefined, cutoff: input.actualStart },
		false,
	);
	expect(hiddenOpen.host.querySelector(".actual")?.textContent).toBe("100%");
	expect(hiddenOpen.host.querySelector(".unimian-health-shape")).toBeNull();
	hiddenOpen.dispose();
});

it("captions late starts with risk or neutral recovery", () => {
	const late = mount(
		grid,
		{
			baselineStart: "2026-01-01",
			baselineEnd: "2026-01-10",
			plannedStart: "2026-01-01",
			plannedEnd: "2026-01-10",
			actualStart: "2026-01-03",
			cutoff: "2026-01-03",
			progress: 60,
		},
		true,
	);
	expect(late.host.querySelector(".actual.open")?.textContent).toBe("▲At risk · 60%");
	late.dispose();
	const recovered = mount(
		grid,
		{
			baselineStart: "2026-01-01",
			baselineEnd: "2026-01-10",
			plannedStart: "2026-01-01",
			plannedEnd: "2026-01-10",
			actualStart: "2026-01-03",
			cutoff: "2026-01-04",
			forecastEnd: "2026-01-10",
		},
		true,
	);
	expect(recovered.host.querySelector(".actual.open")?.textContent).toBe(
		"○In progress · start +2d",
	);
	recovered.dispose();
});

it("captions unstarted work and hides upcoming and deadline captions", () => {
	const awaiting = mount(
		grid,
		{
			baselineStart: "2026-01-01",
			baselineEnd: "2026-01-02",
			plannedStart: "2026-01-01",
			plannedEnd: "2026-01-02",
			cutoff: "2026-01-04",
		},
		true,
	);
	expect(awaiting.host.querySelector(".missing")?.textContent).toBe("○Awaiting confirmation");
	awaiting.dispose();
	const atRisk = mount(
		grid,
		{
			baselineStart: "2026-01-01",
			baselineEnd: "2026-01-02",
			plannedStart: "2026-01-01",
			plannedEnd: "2026-01-02",
			cutoff: "2026-01-02",
			forecastEnd: "2026-01-05",
		},
		true,
	);
	expect(atRisk.host.querySelector(".missing")?.textContent).toBe("▲At risk");
	atRisk.dispose();
	const upcoming = mount(
		grid,
		{
			baselineStart: "2026-01-01",
			baselineEnd: "2026-01-10",
			plannedStart: "2026-01-05",
			plannedEnd: "2026-01-10",
			cutoff: "2026-01-02",
		},
		true,
	);
	expect(upcoming.host.querySelector(".missing")?.textContent).toBe("");
	expect(upcoming.host.querySelector(".unimian-track-label")).toBeNull();
	const lane = upcoming.host.querySelector<HTMLElement>(".missing");
	expect(lane?.tabIndex).toBe(0);
	expect(lane?.getAttribute("aria-label")).toBeTruthy();
	upcoming.dispose();
	const deadline = mount(
		grid,
		{
			milestone: "deadline",
			baselineEnd: "2026-01-05",
			plannedEnd: "2026-01-05",
			cutoff: "2026-01-04",
		},
		true,
	);
	expect(deadline.host.querySelector(".unimian-track-label")).toBeNull();
	deadline.dispose();
});

it("captions a finish without a baseline without a health shape", () => {
	const { host, dispose } = mount(
		grid,
		{
			plannedStart: "2026-01-02",
			plannedEnd: "2026-01-03",
			actualStart: "2026-01-02",
			actualEnd: "2026-01-03",
			cutoff: "2026-01-04",
		},
		true,
	);
	expect(host.querySelector(".actual")?.textContent).toBe("Finished 3 Jan");
	expect(host.querySelector(".unimian-health-shape")).toBeNull();
	dispose();
});

it("anchors unstarted milestone captions at the end of the planned finish day", () => {
	const awaiting = mount(
		grid,
		{
			milestone: "event",
			plannedEnd: "2026-01-05",
			cutoff: "2026-01-06",
		},
		true,
	);
	expect(awaiting.host.querySelector(".missing")?.textContent).toBe("○Awaiting confirmation");
	expect(awaiting.host.querySelector<HTMLElement>(".missing")?.style.left).toBe("500px");
	awaiting.dispose();
	const atRisk = mount(
		grid,
		{
			milestone: "event",
			baselineEnd: "2026-01-05",
			plannedEnd: "2026-01-05",
			forecastEnd: "2026-01-06",
			cutoff: "2026-01-04",
		},
		true,
	);
	expect(atRisk.host.querySelector(".missing")?.textContent).toBe("▲At risk");
	expect(atRisk.host.querySelector<HTMLElement>(".missing")?.style.left).toBe("500px");
	atRisk.dispose();
});

it("places every caption beside a wide lane with narrow placement", () => {
	const { host, dispose } = mount(
		grid,
		{
			baselineStart: "2026-01-01",
			baselineEnd: "2026-01-02",
			plannedStart: "2026-01-01",
			plannedEnd: "2026-01-02",
			actualStart: "2026-01-01",
			actualEnd: "2026-01-06",
			cutoff: "2026-01-07",
		},
		true,
	);
	const track = host.querySelector<HTMLElement>(".actual");
	expect(track?.style.width).toBe("600px");
	expect(track?.classList.contains("narrow")).toBe(true);
	expect(track?.querySelector(".unimian-track-label")?.textContent).toContain("Finished 6 Jan");
	dispose();
});

it("maps every health signal to its shape", () => {
	expect([
		healthShape("green"),
		healthShape("amber"),
		healthShape("red"),
		healthShape("neutral"),
	]).toEqual(["●", "▲", "■", "○"]);
});

it("captions unstarted work only when it needs attention, without its progress", () => {
	const plan = {
		baselineStart: "2026-01-03",
		baselineEnd: "2026-01-05",
		plannedStart: "2026-01-03",
		plannedEnd: "2026-01-05",
	};
	const caption = (change: Partial<ScheduleInput>, performance = true) => {
		const { host, dispose } = mount(grid, { ...plan, progress: 0, ...change }, performance);
		const lane = host.querySelector<HTMLElement>(".missing");
		const result = [lane?.textContent, lane?.getAttribute("aria-label")];
		dispose();
		return result;
	};
	expect(caption({ cutoff: "2026-01-02" })).toEqual(["", "Upcoming"]);
	expect(caption({ cutoff: "2026-01-02" }, false)).toEqual(["", "Upcoming"]);
	expect(caption({ cutoff: "2026-01-02", forecastEnd: "bad" })).toEqual(["", "Cannot assess"]);
	expect(caption({ cutoff: "2026-01-06" })).toEqual([
		"○Awaiting confirmation",
		"Awaiting confirmation",
	]);
	expect(caption({ cutoff: "2026-01-06" }, false)).toEqual(["", "Awaiting confirmation"]);
});
