// @vitest-environment happy-dom
// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Parkis Utama

import { expect, it, vi } from "vitest";
import type { ScheduleInput } from "../src/core/gantt/scheduleTracking";
import { mountActualGestures } from "../src/views/gantt/actualGestures";
import { scheduleRangeHandler } from "../src/views/gantt/scheduleTracks";

function mount(input: ScheduleInput = {}) {
	const host = document.createElement("div");
	host.innerHTML = `<div class="gantt-grid-row" data-row-id="A.md" style="transform:translateY(80px)"></div>
		<div class="gantt-content" style="width:1000px">
			<div class="gantt-task-row" style="transform:translateY(80px)"></div>
		</div>`;
	scheduleRangeHandler(host)({ start: new Date("2020-01-01"), end: new Date("2020-01-11") });
	const change = vi.fn();
	const dispose = mountActualGestures(
		host,
		new Map([["A.md", { plannedStart: "2020-01-02", ...input }]]),
		change,
	);
	function drag(selector: string, from: number, to: number) {
		host
			.querySelector(selector)
			?.dispatchEvent(new PointerEvent("pointerdown", { clientX: from, bubbles: true }));
		document.dispatchEvent(new PointerEvent("pointerup", { clientX: to }));
	}
	return { host, change, dispose, drag };
}

it("draws an inclusive range backwards and offers one-day capture", () => {
	const { host, change, dispose, drag } = mount();
	drag(".unimian-actual-lane", 450, 150);
	expect(change).toHaveBeenCalledWith("A.md", "2020-01-02", "2020-01-05");
	host.querySelector("button")?.click();
	expect(change.mock.calls[1]?.[1]).toBe(change.mock.calls[1]?.[2]);
	expect(change).toHaveBeenCalledTimes(2);
	dispose();
	expect(host.querySelector(".unimian-actual-lane")).toBeNull();
});

it("moves or resizes a completed span and cancels an active drag on disposal", () => {
	const { host, change, dispose, drag } = mount({
		actualStart: "2020-01-02",
		actualEnd: "2020-01-04",
	});
	drag(".unimian-actual-move", 250, 450);
	expect(change).toHaveBeenLastCalledWith("A.md", "2020-01-04", "2020-01-06");
	drag(".unimian-actual-resize.start", 100, 200);
	expect(change).toHaveBeenLastCalledWith("A.md", "2020-01-03", "2020-01-04");
	drag(".unimian-actual-resize.end", 400, 600);
	expect(change).toHaveBeenLastCalledWith("A.md", "2020-01-02", "2020-01-06");
	host.querySelector(".unimian-actual-move")?.dispatchEvent(new PointerEvent("pointerdown"));
	dispose();
	document.dispatchEvent(new PointerEvent("pointerup", { clientX: 500 }));
	expect(change).toHaveBeenCalledTimes(3);
});

it.each([
	{ milestone: "deadline" as const },
	{ milestone: "event" as const },
	{ cutoff: "2020-01-10" },
	{ actualStart: "2020-01-01" },
	{ plannedStart: "2020-01-01T12:00" },
])("excludes unsupported rows %o", (input) => {
	const { host, dispose } = mount(input);
	expect(host.querySelector(".unimian-actual-lane")).toBeNull();
	dispose();
});
