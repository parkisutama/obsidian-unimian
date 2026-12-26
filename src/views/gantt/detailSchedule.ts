// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Parkis Utama

import { type ComponentChild, h } from "preact";
import { type ScheduleField, schedulePrompts } from "../../core/gantt/scheduleEvidence";
import { assessScheduleHealth } from "../../core/gantt/scheduleHealth";
import { type ScheduleSelection, scheduleReport } from "./scheduleReport";
import type { ScheduleText } from "./scheduleText";
import { healthShape } from "./scheduleTracks";

export interface ScheduleGridProps {
	schedule?: ScheduleSelection;
	text: ScheduleText;
	milestone: boolean;
	startControl: ComponentChild;
	finishControl: ComponentChild;
	durationControl: ComponentChild;
}

export interface HealthSummaryProps {
	schedule: ScheduleSelection;
	text: ScheduleText;
	statusDate?: string;
	trackingProperties?: Readonly<Partial<Record<ScheduleField, string>>>;
}

function date(value?: string): string {
	return value ?? "—";
}

function row(label: string, start: ComponentChild, finish: ComponentChild): ComponentChild {
	return h(
		"div",
		{ class: "unimian-gantt-detail__schedule-row" },
		h("span", { class: "unimian-gantt-detail__schedule-name" }, label),
		h("span", { class: "unimian-gantt-detail__schedule-start" }, start),
		h("span", { class: "unimian-gantt-detail__schedule-finish" }, finish),
	);
}

export function renderScheduleGrid(props: ScheduleGridProps): ComponentChild {
	const { input } = props.schedule ?? {};
	return h(
		"div",
		{ class: "unimian-gantt-detail__schedule-grid" },
		h(
			"div",
			{ class: "unimian-gantt-detail__schedule-row unimian-gantt-detail__schedule-heading" },
			h("span", { class: "unimian-gantt-detail__schedule-name" }, props.text.labels.schedule),
			h("span", null, props.text.labels.start),
			h("span", null, props.text.labels.finish),
		),
		props.schedule
			? row(
					props.text.labels.baseline,
					props.milestone ? null : date(input?.baselineStart),
					date(input?.baselineEnd) + " · " + props.text.labels.locked,
				)
			: null,
		row(props.text.labels.plan, props.startControl, props.finishControl),
		props.milestone ? null : row(props.text.labels.duration, props.durationControl, null),
		props.schedule
			? row(
					props.text.labels.actual,
					props.milestone ? null : date(input?.actualStart),
					date(input?.actualEnd),
				)
			: null,
		props.schedule ? row(props.text.labels.forecast, null, date(input?.forecastEnd)) : null,
	);
}

export function renderHealthSummary(props: HealthSummaryProps): ComponentChild {
	const { input } = props.schedule;
	const health = assessScheduleHealth(input);
	const { labels } = props.text;
	const [varianceLabel, variance] =
		health.finishVariance !== undefined
			? [labels.finishVariance, health.finishVariance]
			: health.forecastVariance !== undefined
				? [labels.forecastVariance, health.forecastVariance]
				: [labels.startVariance, health.startVariance];
	const mapped = new Set<ScheduleField>(
		(["actualStart", "actualEnd", "forecastEnd"] as const).filter(
			(field) => props.trackingProperties?.[field],
		),
	);
	const prompts = schedulePrompts(input, health, mapped);
	return h(
		"section",
		{ class: "unimian-gantt-detail__summary", "aria-label": props.text.labels.health },
		h(
			"div",
			{ class: "unimian-gantt-detail__health" },
			h(
				"span",
				{ class: "unimian-health-shape", "data-signal": health.signal, "aria-hidden": "true" },
				healthShape(health.signal),
			),
			h("strong", null, props.text.health[health.state]),
			health.state === "no-baseline" ? null : h("span", null, props.text.labels.vsBaseline),
			variance === undefined
				? null
				: h("span", null, `${varianceLabel} ${props.text.variance(variance, health.unit)}`),
		),
		props.statusDate
			? h(
					"div",
					{ class: "unimian-gantt-detail__status-date" },
					`${props.text.labels.statusDate} · ${props.statusDate}`,
				)
			: null,
		prompts.map(({ prompt }) =>
			h(
				"div",
				{ class: "unimian-gantt-detail__prompt", key: prompt },
				`! ${props.text.prompts[prompt]}`,
			),
		),
	);
}

export function renderPerformanceSection(
	schedule: ScheduleSelection,
	text: ScheduleText,
	open: boolean,
	onToggle: (open: boolean) => void,
): ComponentChild {
	return h(
		"details",
		{
			open,
			onToggle: (event: Event) => onToggle((event.currentTarget as HTMLDetailsElement).open),
		},
		h("summary", null, text.labels.performance),
		scheduleReport(schedule),
	);
}
