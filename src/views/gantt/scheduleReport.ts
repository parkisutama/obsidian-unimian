// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Parkis Utama

import { h, render } from "preact";

import { assessScheduleHealth } from "../../core/gantt/scheduleHealth";
import {
	analyzeSchedule,
	evaluateSchedule,
	type ReportLine,
	type ScheduleInput,
} from "../../core/gantt/scheduleTracking";
import { scheduleText } from "./scheduleText";

export interface ScheduleSelection {
	input: ScheduleInput;
	comparison: "baseline" | "plan" | "both";
}

export function scheduleReport({ input, comparison }: ScheduleSelection) {
	const report = analyzeSchedule(input);
	const text = scheduleText(Boolean(input.indonesian));
	const group = (label: string, lines: ReportLine[]) =>
		h(
			"div",
			null,
			h("strong", null, label),
			lines.map((line) => h("div", null, text.line(line))),
		);
	return h(
		"section",
		{ "aria-label": text.labels.scheduleTracking, class: "unimian-schedule-report" },
		group(text.labels.scheduleTracking, report.details),
		comparison !== "plan" && group(text.labels.baseline, report.baseline),
		comparison !== "baseline" && group(text.labels.currentPlan, report.plan),
	);
}

/** The chart has no tooltip renderer. Delegate both lanes to the same per-note report. */
export function mountScheduleHover(
	host: HTMLElement,
	schedules: ReadonlyMap<string, ScheduleInput>,
	comparison: ScheduleSelection["comparison"],
	names: ReadonlyMap<string, string>,
	links: ReadonlyMap<string, string>,
	showPerformance = true,
) {
	const doc = host.ownerDocument;
	const tip = doc.createElement("div");
	tip.className = "unimian-schedule-hover";
	tip.setAttribute("role", "tooltip");
	let active: Element | null = null;
	function hide() {
		active = null;
		tip.remove();
	}
	function show(event: Event) {
		const el = (event.target as Element).closest?.(
			".gantt-task-bar[data-task-id], [data-secondary-task-id], [data-schedule-id], .unimian-actual-move",
		) as HTMLElement | null;
		if (!el || el === active) return;
		const id =
			el.dataset.taskId ??
			el.dataset.secondaryTaskId ??
			el.dataset.scheduleId ??
			el.closest<HTMLElement>("[data-actual-id]")?.dataset.actualId;
		const input = id ? schedules.get(id) : undefined;
		if (!input || !id) return;
		active = el;
		const { report, observedProgress } = evaluateSchedule(input);
		const text = scheduleText(Boolean(input.indonesian));
		const health = assessScheduleHealth(input);
		const range = (start?: string, end?: string) => [start ?? "—", end ?? "—"].join(" – ");
		const lines = [
			names.get(id) ?? id,
			text.labels.plan + "  " + range(input.plannedStart, input.plannedEnd),
		];
		if (input.baselineStart !== input.plannedStart || input.baselineEnd !== input.plannedEnd)
			lines.push(text.labels.baseline + "  " + range(input.baselineStart, input.baselineEnd));
		const observed = (value?: string) =>
			value && input.cutoff && value <= input.cutoff ? value : undefined;
		if (!input.milestone)
			lines.push(
				text.labels.actual + "  " + range(observed(input.actualStart), observed(input.actualEnd)),
			);
		if (!observed(input.actualEnd) && input.forecastEnd)
			lines.push(text.labels.forecast + "  " + input.forecastEnd);
		const summary = [
			showPerformance ? text.health(health) : null,
			observedProgress !== undefined ? observedProgress + "%" : null,
		]
			.filter(Boolean)
			.join(" · ");
		if (summary) lines.push(summary);
		function delta(label: string, rows: ReportLine[]) {
			const finish = rows.find((row) => row.code === "finish-variance" && row.value !== undefined);
			if (finish)
				lines.push(
					text.labels.finishDelta +
						" " +
						label +
						"  " +
						text.variance(finish.value!, finish.unit ?? "day"),
				);
			else if (!showPerformance) {
				const first = rows.find((row) => row.code !== "contract-milestone");
				if (first) lines.push(label + " · " + text.line(first));
			}
		}
		if (comparison !== "plan") delta(text.labels.baseline.toLowerCase(), report.baseline);
		if (
			comparison !== "baseline" &&
			(comparison === "plan" || input.baselineEnd !== input.plannedEnd)
		)
			delta(text.labels.plan.toLowerCase(), report.plan);
		const relation = links.get(id);
		if (relation) lines.push(text.labels.dependsOn + "  " + relation);
		tip.textContent = lines.join("\n");
		host.appendChild(tip);
		const bounds = host.getBoundingClientRect();
		const rect = el.getBoundingClientRect();
		const x = event.type === "mouseover" ? (event as MouseEvent).clientX : rect.left;
		tip.style.left =
			Math.max(0, Math.min(x - bounds.left + 14, bounds.width - tip.offsetWidth - 6)) + "px";
		tip.style.top =
			Math.max(0, Math.min(rect.bottom - bounds.top + 6, bounds.height - tip.offsetHeight - 6)) +
			"px";
	}
	function leave(event: Event) {
		if (
			active?.contains(event.target as Node) &&
			!active.contains((event as MouseEvent).relatedTarget as Node | null)
		)
			hide();
	}
	function key(event: KeyboardEvent) {
		if (event.key === "Escape") hide();
	}
	host.addEventListener("mouseover", show);
	host.addEventListener("focusin", show);
	host.addEventListener("mouseout", leave);
	host.addEventListener("focusout", leave);
	host.addEventListener("keydown", key);
	host.addEventListener("pointerdown", hide, true);
	host.addEventListener("scroll", hide, true);
	return () => {
		hide();
		host.removeEventListener("mouseover", show);
		host.removeEventListener("focusin", show);
		host.removeEventListener("mouseout", leave);
		host.removeEventListener("focusout", leave);
		host.removeEventListener("keydown", key);
		host.removeEventListener("pointerdown", hide, true);
		host.removeEventListener("scroll", hide, true);
	};
}

export function scheduleLegend(
	host: HTMLElement,
	tracking: import("./options").GanttTracking,
	toggle: () => void,
) {
	const { enabled, indonesian: id, showActual, showBaseline, showForecast } = tracking;
	const key = (kind: string, text: string) => h("span", { class: kind }, text);
	render(
		enabled && tracking.showLegend
			? h(
					"div",
					{ class: "unimian-schedule-legend" },
					h(
						"button",
						{ type: "button", "aria-pressed": showActual, onClick: toggle },
						id ? "Rencana vs Aktual" : "Plan vs actual",
					),
					key("plan", id ? "Rencana" : "Plan"),
					showActual && key("actual", id ? "Aktual" : "Actual"),
					showBaseline && key("baseline", id ? "Baseline jika berbeda" : "Baseline if different"),
					showActual && showForecast && key("forecast", id ? "Prakiraan" : "Forecast"),
					showActual &&
						h("small", null, id ? "Δ selesai terhadap baseline" : "Finish Δ vs baseline"),
				)
			: null,
		host,
	);
}
