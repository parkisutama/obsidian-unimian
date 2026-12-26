// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Parkis Utama

import type { GanttDateRange } from "@jaeungkim/gantt-chart";
import {
	evaluateSchedule,
	type ScheduleInput,
	scheduleMinute,
	withScheduleCutoff,
} from "../../core/gantt/scheduleTracking";

interface TrackOptions {
	showBaseline: boolean;
	showActual: boolean;
	showForecast: boolean;
	showPerformance?: boolean;
	showProgress?: boolean;
}

const ranges = new WeakMap<HTMLElement, GanttDateRange>();

export function scheduleRange(container: HTMLElement): GanttDateRange | undefined {
	return ranges.get(container);
}

export function scheduleRangeHandler(container: HTMLElement): (range: GanttDateRange) => void {
	return (range) => {
		ranges.set(container, range);
		container.dispatchEvent(new Event("unimian-range-change"));
	};
}

function completionLabel(input: ScheduleInput, finish: number, showPerformance?: boolean): string {
	const date = new Intl.DateTimeFormat(input.indonesian ? "id-ID" : "en-GB", {
		day: "numeric",
		month: "short",
		timeZone: "UTC",
	}).format(finish * 60000);
	const result = evaluateSchedule(input);
	const variance = result.finishVariance;
	const label = (input.indonesian ? "Selesai " : "Finished ") + date;
	if (variance === undefined) return showPerformance ? performanceCaption(result, label) : label;
	const unit = input.actualEnd?.length === 10 ? (input.indonesian ? " hari" : "d") : " min";
	const completion = label + " · " + (variance > 0 ? "+" : "") + variance + unit;
	return showPerformance ? performanceCaption(result, completion) : completion;
}

function performanceCaption(
	result: ReturnType<typeof evaluateSchedule>,
	completion?: string,
): string {
	const parts = [completion, result.performance];
	if (result.observedProgress !== undefined) parts.push(result.observedProgress + "%");
	return parts.filter(Boolean).join(" · ");
}

function drawRow(
	row: HTMLElement,
	input: ScheduleInput,
	options: TrackOptions,
	origin: number,
	scale: number,
): void {
	function add(kind: string, start: number, end: number, label?: string): void {
		const track = row.ownerDocument.createElement("span");
		const width = (end - start) * scale;
		track.className = "unimian-schedule-track " + kind;
		track.style.left = (start - origin) * scale + "px";
		track.style.width = width + "px";
		if (label) {
			const caption = row.ownerDocument.createElement("span");
			caption.className = "unimian-track-label";
			caption.textContent = label;
			track.appendChild(caption);
			track.tabIndex = 0;
			track.dataset.scheduleId = row.dataset.scheduleKey;
			if (width < label.length * 7 + 16) track.classList.add("narrow");
		} else {
			track.setAttribute("aria-hidden", "true");
		}
		row.appendChild(track);
	}

	const {
		baselineStart,
		baselineEnd,
		plannedStart,
		plannedEnd,
		actualStart,
		actualEnd,
		forecastEnd,
		cutoff,
		indonesian,
	} = input;
	const baseline = scheduleMinute(baselineStart);
	const commitment = scheduleMinute(baselineEnd);
	if (
		options.showBaseline &&
		(baselineStart !== plannedStart || baselineEnd !== plannedEnd) &&
		baseline !== undefined &&
		commitment !== undefined &&
		baselineStart?.length === baselineEnd?.length &&
		commitment >= baseline
	) {
		add("baseline", baseline, commitment + (baselineEnd?.length === 10 ? 1440 : 0));
	}

	const asOf = scheduleMinute(cutoff);
	if (asOf === undefined) return;
	const start = scheduleMinute(actualStart);
	const finish = scheduleMinute(actualEnd);
	const forecast = scheduleMinute(forecastEnd);
	const day = cutoff?.length === 10 ? 1440 : 0;
	const boundary = asOf + day;
	if (actualEnd && (finish === undefined || actualEnd.length !== cutoff?.length)) return;
	if (finish !== undefined && finish <= asOf) {
		if (!options.showActual) return;
		const label = completionLabel(input, finish, options.showPerformance);
		if (!actualStart) add("actual marker", finish + day, finish + day, label);
		else if (start !== undefined && start <= finish && actualStart.length === actualEnd?.length) {
			add("actual", start, finish + day, label);
		}
		return;
	}
	if (actualStart && (start === undefined || actualStart.length !== cutoff?.length)) return;
	const started = start !== undefined && start <= asOf;
	if (started && options.showActual) {
		const state = indonesian ? "Berjalan" : "In progress";
		const result = options.showPerformance ? evaluateSchedule(input) : undefined;
		const caption = result
			? performanceCaption(result, result.performance ? undefined : state)
			: state;
		add("actual open", start, boundary, caption);
	} else if (!started && options.showActual && !input.milestone) {
		const plan = scheduleMinute(plannedStart);
		const due = scheduleMinute(plannedEnd);
		const overdue = due !== undefined && plannedEnd?.length === cutoff?.length && due < asOf;
		const missing = indonesian ? "Aktual belum diisi" : "No actual dates";
		const late = indonesian
			? "Tenggat lewat · aktual belum dikonfirmasi"
			: "Overdue · actual dates unconfirmed";
		if (plan !== undefined)
			add(overdue ? "missing overdue" : "missing", plan, plan, overdue ? late : missing);
	}
	if (options.showForecast && forecast !== undefined && forecastEnd?.length === cutoff?.length) {
		const end = forecast + day;
		if (forecast < asOf)
			add(
				"forecast stale marker",
				end,
				end,
				indonesian ? "Prakiraan kedaluwarsa" : "Stale forecast",
			);
		else if (!started || end === boundary) add("forecast marker", end, end);
		else add("forecast", boundary, end);
	}
}

export function mountScheduleTracks(
	container: HTMLElement,
	inputs: ReadonlyMap<string, ScheduleInput>,
	options: TrackOptions,
): () => void {
	const win = container.ownerDocument.defaultView;
	if (!win || !inputs.size) return () => {};
	const clear = (): void => {
		container.querySelectorAll(".unimian-schedule-track").forEach((track) => {
			track.remove();
		});
	};
	function placeLabels() {
		const bounds = container.getBoundingClientRect();
		const left =
			container.querySelector(".gantt-scroll-container")?.getBoundingClientRect().left ??
			bounds.left;
		for (const track of Array.from(
			container.querySelectorAll<HTMLElement>(".unimian-schedule-track.narrow"),
		)) {
			const rect = track.getBoundingClientRect();
			if (rect.right < left || rect.left > bounds.right) continue;
			const width = track.querySelector<HTMLElement>(".unimian-track-label")?.offsetWidth ?? 0;
			track.classList.toggle(
				"label-before",
				(track.classList.contains("open") && rect.left - left >= width) ||
					(rect.right + width > bounds.right && rect.left - left > bounds.right - rect.right),
			);
		}
	}
	const resize = win.ResizeObserver ? new win.ResizeObserver(placeLabels) : undefined;
	resize?.observe(container);
	container.addEventListener("scroll", placeLabels, true);
	const observer = new win.MutationObserver(draw);
	// Preserve keyboard focus during unrelated tooltip, drag and scroll mutations.
	const rendered = new WeakMap<HTMLElement, string>();
	function draw(): void {
		observer.disconnect();
		const range = ranges.get(container);
		const content = container.querySelector<HTMLElement>(".gantt-content");
		if (range && content) {
			const origin = range.start.valueOf() / 60000;
			// Gantt sizes every cell by elapsed UTC hours or days, including variable-length quarters.
			const scale = parseFloat(content.style.width) / (range.end.valueOf() / 60000 - origin);
			const now = new Date();
			// Grid rows survive horizontal virtualization even when the planned bar is offscreen.
			const rows = new Map<string, string>();
			container.querySelectorAll<HTMLElement>(".gantt-grid-row[data-row-id]").forEach((grid) => {
				if (grid.dataset.rowId) rows.set(grid.style.transform, grid.dataset.rowId);
			});
			// With the task list hidden, only mounted plan bars expose task IDs.
			if (!rows.size) {
				content.querySelectorAll<HTMLElement>(".gantt-task-bar[data-task-id]").forEach((bar) => {
					const wrap = bar.closest<HTMLElement>(".gantt-bar-wrap");
					if (wrap && bar.dataset.taskId) rows.set(wrap.style.transform, bar.dataset.taskId);
				});
			}
			content.querySelectorAll<HTMLElement>(".gantt-task-row").forEach((row) => {
				const id = rows.get(row.style.transform);
				const input = id ? inputs.get(id) : undefined;
				const current =
					input &&
					withScheduleCutoff(
						options.showProgress === false ? { ...input, progress: undefined } : input,
						now,
					);
				const key = JSON.stringify([id, origin, scale, current?.cutoff]);
				if (rendered.get(row) === key) return;
				row.querySelectorAll(".unimian-schedule-track").forEach((track) => {
					track.remove();
				});
				rendered.set(row, key);
				if (id && current) {
					row.dataset.scheduleKey = id;
					drawRow(row, current, options, origin, scale);
				}
			});
		}
		placeLabels();
		observer.observe(container, {
			childList: true,
			subtree: true,
			attributes: true,
			attributeFilter: ["style", "data-row-id", "data-task-id"],
		});
	}
	container.addEventListener("unimian-range-change", draw);
	draw();
	return () => {
		observer.disconnect();
		container.removeEventListener("unimian-range-change", draw);
		container.removeEventListener("scroll", placeLabels, true);
		resize?.disconnect();
		clear();
	};
}
