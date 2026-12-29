// @vitest-environment happy-dom
// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Parkis Utama

import { afterEach, describe, expect, it, vi } from "vitest";
import { ViewRuntime } from "../src/platform/dom/ViewRuntime";
import { GanttChartHost } from "../src/views/gantt/chartHost";

const settle = () => new Promise((resolve) => setTimeout(resolve, 50));

afterEach(() => document.body.replaceChildren());

// The other Gantt suites replace the renderer. This one mounts the real library on the real
// Preact, so an upgrade that breaks refs, repainting or unmounting fails here.
describe("Gantt chart host with the real chart", () => {
	it("mounts, drives the chart through its ref, repaints and unmounts", async () => {
		const container = document.createElement("div");
		document.body.appendChild(container);
		const runtime = new ViewRuntime(container);
		const host = new GanttChartHost(container, runtime);
		const onScaleChange = vi.fn();
		const props = { defaultScale: "month" as const, onScaleChange };
		const task = {
			id: "a",
			name: "Survey",
			startDate: "2026-03-02",
			endDate: "2026-03-05",
			parentId: null,
			sequence: "1",
		};
		const model = { unscheduledCount: 0, rowHeight: 36, props };

		host.update({ ...model, tasks: [task] });
		await settle();
		expect(container.textContent).toContain("Survey");

		host.setScale("week");
		await settle();
		expect(onScaleChange).toHaveBeenCalledWith("week");

		host.update({ ...model, tasks: [{ ...task, name: "Design" }] });
		await settle();
		expect(container.textContent).toContain("Design");
		expect(container.textContent).not.toContain("Survey");

		host.revert([task]);
		await settle();
		expect(container.textContent).toContain("Survey");
		host.setScale("day");
		await settle();
		expect(onScaleChange).toHaveBeenLastCalledWith("day");

		host.dispose();
		await settle();
		expect(container.childElementCount).toBe(0);
		runtime.scope.dispose();
	});
});
