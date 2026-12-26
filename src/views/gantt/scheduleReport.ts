// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Parkis Utama

import { h, render } from "preact";

import {
	analyzeSchedule,
	evaluateSchedule,
	type ScheduleInput,
} from "../../core/gantt/scheduleTracking";

export interface ScheduleSelection {
	input: ScheduleInput;
	comparison: "baseline" | "plan" | "both";
}

export function scheduleReport({ input, comparison }: ScheduleSelection) {
	const report = analyzeSchedule(input);
	const group = (label: string, lines: string[]) =>
		h(
			"div",
			null,
			h("strong", null, label),
			lines.map((line) => h("div", null, line)),
		);
	return h(
		"section",
		{ "aria-label": "Schedule tracking", class: "unimian-schedule-report" },
		group("Schedule tracking", report.details),
		comparison !== "plan" && group("Baseline", report.baseline),
		comparison !== "baseline" && group("Current plan", report.plan),
	);
}

/** The chart has no tooltip renderer. Delegate both lanes to the same per-note report. */
export function mountScheduleHover(
	host: HTMLElement,
	schedules: ReadonlyMap<string, ScheduleInput>,
	comparison: ScheduleSelection["comparison"],
	names: ReadonlyMap<string, string>,
	links: ReadonlyMap<string, string>,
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
			".gantt-task-bar[data-task-id], [data-schedule-id], .unimian-actual-move",
		) as HTMLElement | null;
		if (!el || el === active) return;
		const id =
			el.dataset.taskId ??
			el.dataset.scheduleId ??
			el.closest<HTMLElement>("[data-actual-id]")?.dataset.actualId;
		const input = id ? schedules.get(id) : undefined;
		if (!input || !id) return;
		active = el;
		const { report, performance, observedProgress } = evaluateSchedule(input);
		const local = input.indonesian;
		const range = (start?: string, end?: string) => [start ?? "—", end ?? "—"].join(" – ");
		const lines = [
			names.get(id) ?? id,
			(local ? "Rencana  " : "Plan  ") + range(input.plannedStart, input.plannedEnd),
		];
		if (input.baselineStart !== input.plannedStart || input.baselineEnd !== input.plannedEnd)
			lines.push("Baseline  " + range(input.baselineStart, input.baselineEnd));
		const observed = (value?: string) =>
			value && input.cutoff && value <= input.cutoff ? value : undefined;
		if (!input.milestone)
			lines.push(
				(local ? "Aktual  " : "Actual  ") +
					range(observed(input.actualStart), observed(input.actualEnd)),
			);
		if (!observed(input.actualEnd) && input.forecastEnd)
			lines.push((local ? "Prakiraan  " : "Forecast  ") + input.forecastEnd);
		const summary = [performance, observedProgress !== undefined ? observedProgress + "%" : null]
			.filter(Boolean)
			.join(" · ");
		if (summary) lines.push(summary);
		function delta(label: string, rows: string[]) {
			const finish = rows.find((row) => row.startsWith("Finish variance "));
			if (finish)
				lines.push(
					(local ? "Δ selesai vs " : "Finish Δ vs ") +
						label +
						"  " +
						finish.slice("Finish variance ".length),
				);
			else if (!performance && rows[0]) lines.push(label + " · " + rows[0]);
		}
		if (comparison !== "plan") delta("baseline", report.baseline);
		if (
			comparison !== "baseline" &&
			(comparison === "plan" || input.baselineEnd !== input.plannedEnd)
		)
			delta(local ? "rencana" : "plan", report.plan);
		const relation = links.get(id);
		if (relation) lines.push((local ? "Bergantung pada  " : "Depends on  ") + relation);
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
