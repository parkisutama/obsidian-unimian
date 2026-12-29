// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Parkis Utama

import type { GanttDateRange, GanttSecondaryBar } from "@jaeungkim/gantt-chart";
import { assessScheduleHealth, type HealthSignal } from "../../core/gantt/scheduleHealth";
import {
	evaluateSchedule,
	type ScheduleInput,
	scheduleMinute,
	withScheduleCutoff,
} from "../../core/gantt/scheduleTracking";
import { scheduleText } from "./scheduleText";
import { MILESTONE_CLASS } from "./taskMapping";

interface TrackOptions {
	showBaseline: boolean;
	showActual: boolean;
	showForecast: boolean;
	showPerformance?: boolean;
	showProgress?: boolean;
	nativeActualIds?: ReadonlySet<string>;
	taskNames?: ReadonlyMap<string, string>;
}

interface TrackLabel {
	text: string;
	signal?: HealthSignal;
	/** Read out when nothing is shown beside the lane. */
	fallback?: string;
}

const SHAPES: Readonly<Record<HealthSignal, "●" | "▲" | "■" | "○">> = {
	green: "●",
	amber: "▲",
	red: "■",
	neutral: "○",
};

export function healthShape(signal: HealthSignal): "●" | "▲" | "■" | "○" {
	return SHAPES[signal];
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

/** Unstarted work is captioned only when it needs attention, and never with its progress. */
function scheduleTrackLabel(
	input: ScheduleInput,
	options: Pick<TrackOptions, "showPerformance">,
	health: ReturnType<typeof assessScheduleHealth>,
	started: boolean,
	finish?: number,
): TrackLabel {
	const text = scheduleText(Boolean(input.indonesian));
	const { observedProgress } = evaluateSchedule(input);
	const parts: string[] = [];
	const captioned = started
		? health.state !== "no-baseline"
		: health.state === "awaiting" || health.state === "at-risk";
	const signal = options.showPerformance && captioned ? health.signal : undefined;
	if (signal) parts.push(text.health(health));
	if (finish !== undefined) {
		const date = new Intl.DateTimeFormat(text.locale, {
			day: "numeric",
			month: "short",
			timeZone: "UTC",
		}).format(finish * 60000);
		parts.push((input.indonesian ? "Selesai " : "Finished ") + date);
		if (health.finishVariance !== undefined)
			parts.push(text.variance(health.finishVariance, health.unit));
	}
	if (health.state === "in-progress" && health.startVariance && health.startVariance > 0)
		parts.push(
			(input.indonesian ? "mulai " : "start ") + text.variance(health.startVariance, health.unit),
		);
	if (started && observedProgress !== undefined) parts.push(observedProgress + "%");
	return { text: parts.join(" · "), signal, fallback: text.health(health) };
}

const MINUTE_MS = 60_000;
const DAY_MS = 86_400_000;
const actualLaneClass = "unimian-native-actual";

export function nativeActualBars(
	inputs: ReadonlyMap<string, ScheduleInput>,
	showPerformance: boolean,
	today: string,
	canEdit: (id: string) => boolean,
): Record<string, GanttSecondaryBar> {
	const bars: Record<string, GanttSecondaryBar> = Object.create(null);
	for (const [id, input] of inputs) {
		const { actualStart, actualEnd, cutoff, milestone } = input;
		if (
			milestone ||
			!actualStart ||
			actualStart.length !== cutoff?.length ||
			(actualEnd && actualEnd.length !== cutoff.length)
		)
			continue;
		const asOf = scheduleMinute(cutoff);
		const start = scheduleMinute(actualStart);
		const finish = scheduleMinute(actualEnd);
		if (
			asOf === undefined ||
			start === undefined ||
			start > asOf ||
			(actualEnd && (finish === undefined || finish < start))
		)
			continue;
		const observedFinish = finish !== undefined && finish <= asOf ? finish : undefined;
		const end = (observedFinish ?? asOf) * MINUTE_MS + (cutoff.length === 10 ? DAY_MS : 0);
		const health = assessScheduleHealth(input);
		const { text, signal } = scheduleTrackLabel(
			{ ...input, progress: undefined },
			{ showPerformance },
			health,
			true,
			observedFinish,
		);
		const editable =
			canEdit(id) &&
			cutoff === today &&
			observedFinish !== undefined &&
			actualStart.length === 10 &&
			input.plannedStart?.length === 10;
		bars[id] = {
			startDate: new Date(start * MINUTE_MS).toISOString(),
			endDate: new Date(end).toISOString(),
			label: text,
			className: [
				actualLaneClass,
				observedFinish === undefined && "open",
				signal && "health-" + signal,
			]
				.filter(Boolean)
				.join(" "),
			...(editable
				? {
						editable,
						stepMs: DAY_MS,
						minimumDurationMs: DAY_MS,
						maxEndDate: new Date(Date.parse(today) + DAY_MS).toISOString(),
					}
				: {}),
		};
	}
	return bars;
}

function drawRow(
	row: HTMLElement,
	input: ScheduleInput,
	options: TrackOptions,
	origin: number,
	scale: number,
): void {
	const doc = row.ownerDocument;
	const text = scheduleText(Boolean(input.indonesian));
	const health = assessScheduleHealth(input);
	function label(started: boolean, finish?: number): TrackLabel {
		return scheduleTrackLabel(input, options, health, started, finish);
	}

	function add(
		kind: string,
		start: number,
		end: number,
		caption?: TrackLabel,
		markerText?: string,
	): void {
		const track = doc.createElement("span");
		const width = (end - start) * scale;
		track.className = "unimian-schedule-track " + kind;
		track.style.left = (start - origin) * scale + "px";
		track.style.width = width + "px";
		if (markerText) track.appendChild(doc.createTextNode(markerText));
		if (caption?.text) {
			const labelElement = doc.createElement("span");
			labelElement.className = "unimian-track-label";
			if (caption.signal) {
				const shape = doc.createElement("span");
				shape.className = "unimian-health-shape";
				shape.dataset.signal = caption.signal;
				shape.setAttribute("aria-hidden", "true");
				shape.textContent = healthShape(caption.signal);
				labelElement.appendChild(shape);
			}
			labelElement.appendChild(doc.createTextNode(caption.text));
			track.appendChild(labelElement);
			track.classList.add("narrow");
		}
		if (caption && !input.milestone) {
			track.tabIndex = 0;
			track.dataset.scheduleId = row.dataset.scheduleKey ?? "";
			track.setAttribute("aria-label", caption.text || caption.fallback || "");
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
	} = input;
	const baseline = scheduleMinute(baselineStart);
	const commitment = scheduleMinute(baselineEnd);
	if (
		!input.milestone &&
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
	if (input.milestone) {
		const center = (value?: string): number | undefined => {
			const minute = scheduleMinute(value);
			return minute === undefined ? undefined : minute + (value?.length === 10 ? 720 : 0);
		};
		const planned = center(plannedEnd);
		const baselineFinish = center(baselineEnd);
		if (
			options.showBaseline &&
			planned !== undefined &&
			baselineFinish !== undefined &&
			plannedEnd !== baselineEnd
		) {
			add("milestone-link", Math.min(baselineFinish, planned), Math.max(baselineFinish, planned));
			add("milestone-baseline marker", baselineFinish, baselineFinish);
		}
		const needsAttention = health.state === "awaiting" || health.state === "at-risk";
		const observed = finish !== undefined && actualEnd?.length === cutoff?.length && finish <= asOf;
		if (observed && options.showActual) {
			const parts: string[] = [];
			const captioned = options.showPerformance && health.state !== "no-baseline";
			if (captioned) parts.push(text.health(health));
			parts.push(
				new Intl.DateTimeFormat(text.locale, {
					day: "numeric",
					month: "short",
					timeZone: "UTC",
				}).format(finish * 60000),
			);
			if (health.finishVariance !== undefined)
				parts.push(text.variance(health.finishVariance, health.unit));
			add(
				"milestone-actual marker",
				center(actualEnd)!,
				center(actualEnd)!,
				{
					text: parts.join(" · "),
					signal: captioned ? health.signal : undefined,
				},
				"✓",
			);
		} else if (
			!observed &&
			options.showForecast &&
			forecast !== undefined &&
			forecastEnd?.length === cutoff?.length &&
			forecast >= asOf
		) {
			const parts: string[] = [];
			if (needsAttention) {
				if (options.showPerformance) parts.push(text.health(health));
				parts.push(
					new Intl.DateTimeFormat(text.locale, {
						day: "numeric",
						month: "short",
						timeZone: "UTC",
					}).format(forecast * 60000),
				);
				if (health.forecastVariance !== undefined)
					parts.push(text.variance(health.forecastVariance, health.unit));
			}
			add(
				"milestone-forecast marker",
				center(forecastEnd)!,
				center(forecastEnd)!,
				parts.length
					? {
							text: parts.join(" · "),
							signal: options.showPerformance ? health.signal : undefined,
						}
					: undefined,
			);
		}
		// The forecast caption already says it; otherwise anchor it after the planned finish.
		if (!observed && !row.querySelector(".milestone-forecast")) {
			const due = scheduleMinute(plannedEnd);
			if (needsAttention && due !== undefined && options.showActual) {
				const after = due + (plannedEnd?.length === 10 ? 1440 : 0);
				add("missing marker", after, after, label(false));
			}
		}
		return;
	}
	if (actualEnd && (finish === undefined || actualEnd.length !== cutoff?.length)) return;
	if (finish !== undefined && finish <= asOf) {
		if (!options.showActual) return;
		const completion = label(true, finish);
		if (!actualStart) {
			const end = finish + day;
			add("actual marker", end, end, completion);
		} else if (
			!options.nativeActualIds?.has(row.dataset.scheduleKey ?? "") &&
			start !== undefined &&
			start <= finish &&
			actualStart.length === actualEnd?.length
		) {
			add("actual", start, finish + day, completion);
		}
		return;
	}
	if (actualStart && (start === undefined || actualStart.length !== cutoff?.length)) return;
	const started = start !== undefined && start <= asOf;
	if (started && options.showActual) {
		if (!options.nativeActualIds?.has(row.dataset.scheduleKey ?? ""))
			add("actual open", start, boundary, label(true));
	} else if (!started && options.showActual) {
		const anchor = scheduleMinute(plannedStart);
		const due = scheduleMinute(plannedEnd);
		const overdue = due !== undefined && plannedEnd?.length === cutoff?.length && due < asOf;
		if (anchor !== undefined)
			add(overdue ? "missing overdue" : "missing", anchor, anchor, label(false));
	}
	if (options.showForecast && forecast !== undefined && forecastEnd?.length === cutoff?.length) {
		const end = forecast + day;
		if (forecast < asOf)
			add("forecast stale marker", end, end, {
				text: text.line({ code: "forecast-stale" }),
			});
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
			container.querySelectorAll<HTMLElement>(
				`.unimian-schedule-track.narrow, .gantt-secondary-bar.${actualLaneClass}`,
			),
		)) {
			const rect = track.getBoundingClientRect();
			if (rect.right < left || rect.left > bounds.right) continue;
			const width =
				track.querySelector<HTMLElement>(".unimian-track-label, .gantt-secondary-caption")
					?.offsetWidth ?? 0;
			// An attribute, because the chart rewrites the class of its own bars.
			track.toggleAttribute(
				"data-label-before",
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
			content
				.querySelectorAll<HTMLElement>(`.gantt-task-bar.${MILESTONE_CLASS}[data-task-id]`)
				.forEach((bar) => {
					const id = bar.dataset.taskId ?? "";
					const input = inputs.get(id);
					const wrap = bar.closest<HTMLElement>(".gantt-bar-wrap");
					if (!input?.milestone || !wrap) return;
					const { plannedStart, plannedEnd } = input;
					const end = scheduleMinute(plannedEnd);
					const start = scheduleMinute(plannedStart ?? plannedEnd);
					const finish = scheduleText(Boolean(input.indonesian)).labels.finish;
					const name = options.taskNames?.get(id) ?? id;
					bar.setAttribute("role", "group");
					bar.setAttribute("aria-label", plannedEnd ? `${name}, ${finish} ${plannedEnd}` : name);
					bar.tabIndex = 0;
					// Kept on the wrap: the chart rewrites the bar's class on hover, drag and selection.
					wrap.toggleAttribute(
						"data-milestone-lead",
						Boolean(plannedStart && plannedEnd && plannedStart !== plannedEnd),
					);
					if (start === undefined || end === undefined) return;
					const center = end + (plannedEnd?.length === 10 ? 720 : 0);
					wrap.style.setProperty("--unimian-milestone-x", `${(center - start) * scale}px`);
				});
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
