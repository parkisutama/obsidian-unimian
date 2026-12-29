// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Parkis Utama

import { type ComponentChild, h } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import type { GanttPropertyDateType } from "../../core/gantt/dates";
import { type ScheduleField, schedulePrompts } from "../../core/gantt/scheduleEvidence";
import { assessScheduleHealth, schedulePoint } from "../../core/gantt/scheduleHealth";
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
	path: string;
	fixedStartMilestone?: boolean;
	dependencyShiftActive?: boolean;
	planFinishType?: GanttPropertyDateType;
	canEditPlanFinish?: boolean;
	onPlanFinish?: (value: string | null) => Promise<string | null>;
	scheduleFields?: Readonly<
		Record<ScheduleField, { type: GanttPropertyDateType; editable: boolean; reason?: string }>
	>;
	onScheduleDate?: (field: ScheduleField, value: string | null) => Promise<string | null>;
	onFieldRef?: (field: ScheduleField, element: HTMLInputElement | null) => void;
}

export interface HealthSummaryProps {
	schedule: ScheduleSelection;
	text: ScheduleText;
	statusDate?: string;
	trackingProperties?: Readonly<Partial<Record<ScheduleField, string>>>;
	scheduleFields?: ScheduleGridProps["scheduleFields"];
	onFocusField?: (field: ScheduleField) => void;
}

function date(value?: string): string {
	return value ?? "—";
}

function StoredScheduleField(props: {
	name: string;
	label: string;
	type: GanttPropertyDateType;
	value?: string;
	editable: boolean;
	reason?: string;
	path: string;
	text: ScheduleText;
	onSave?: (value: string | null) => Promise<string | null>;
	clearWritesNothing?: boolean;
	inputRef?: (element: HTMLInputElement | null) => void;
}): ComponentChild {
	const { type, value, editable, reason, text, onSave } = props;
	const stored = useRef(value ?? "");
	const active = useRef(true);
	const [draft, setDraft] = useState(value ?? "");
	const [error, setError] = useState("");
	const [badInput, setBadInput] = useState(false);
	const committing = useRef<string | null>(null);
	useEffect(
		() => () => {
			active.current = false;
		},
		[],
	);
	// The echo of our own save already matches, so it must not wipe an error or newer typing.
	useEffect(() => {
		if (stored.current === (value ?? "")) return;
		stored.current = value ?? "";
		setDraft(stored.current);
		setError("");
	}, [value]);
	const matchingPrecision =
		value === undefined ||
		(type === "date"
			? /^\d{4}-\d{2}-\d{2}$/.test(value)
			: /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value));
	const validStored =
		value === undefined || (matchingPrecision && schedulePoint(value)?.day === (type === "date"));
	const disabled = !editable || !onSave || !validStored;
	const id = `unimian-schedule-${encodeURIComponent(props.path)}-${props.name}`;
	const commit = async (raw: string, invalid: boolean): Promise<void> => {
		if (invalid || raw === stored.current || disabled || !onSave || committing.current === raw) {
			if (invalid) {
				setDraft(stored.current);
				setBadInput(false);
			}
			return;
		}
		if (raw === "" && props.clearWritesNothing) {
			setDraft(stored.current);
			return;
		}
		committing.current = raw;
		setError("");
		try {
			const result = await onSave(raw === "" ? null : raw);
			if (!active.current) return;
			if (result) {
				setDraft((current) => (current === raw ? stored.current : current));
				setError(result);
				return;
			}
			stored.current = raw;
		} finally {
			committing.current = null;
		}
	};
	return h(
		"span",
		{ class: "unimian-gantt-detail__schedule-editor" },
		h("input", {
			id,
			ref: props.inputRef,
			type: validStored ? (type === "date" ? "date" : "datetime-local") : "text",
			value: draft,
			disabled,
			title: validStored ? reason : text.invalidStoredDate,
			"aria-label": props.label,
			"aria-describedby": error ? `${id}-error` : undefined,
			onInput: (event: Event) => {
				const input = event.currentTarget as HTMLInputElement;
				setDraft(input.value);
				setBadInput(input.validity.badInput);
			},
			onBlur: (event: FocusEvent) => {
				const input = event.currentTarget as HTMLInputElement;
				void commit(input.value, badInput || input.validity.badInput);
			},
			onKeyDown: (event: KeyboardEvent) => {
				const input = event.currentTarget as HTMLInputElement;
				if (event.key === "Enter") {
					event.preventDefault();
					void commit(input.value, badInput || input.validity.badInput);
				} else if (event.key === "Escape") {
					event.preventDefault();
					event.stopPropagation();
					const restored = committing.current ?? stored.current;
					input.value = restored;
					setDraft(restored);
					setError("");
					setBadInput(false);
				}
			},
		}),
		validStored
			? null
			: h("span", { class: "unimian-gantt-detail__schedule-reason" }, text.invalidStoredDate),
		error
			? h(
					"span",
					{
						id: `${id}-error`,
						class: "unimian-gantt-detail__schedule-error",
						role: "alert",
					},
					error,
				)
			: null,
	);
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
	const fields = props.schedule ? props.scheduleFields : undefined;
	const fixedStartMilestone =
		Boolean(props.fixedStartMilestone) && Boolean(input?.milestone && input.plannedEnd);
	const evidence = (field: ScheduleField): ComponentChild =>
		fields
			? h(StoredScheduleField, {
					name: field,
					label: props.text.scheduleField(field),
					...fields[field],
					value: input?.[field],
					path: props.path,
					text: props.text,
					onSave: props.onScheduleDate && ((value) => props.onScheduleDate!(field, value)),
					inputRef: (element) => props.onFieldRef?.(field, element),
					key: `${props.path}:${field}`,
				})
			: date(input?.[field]);
	const reasons = new Set(
		(["actualStart", "actualEnd", "forecastEnd"] as const)
			.filter((field) => field !== "actualStart" || !props.milestone)
			.map((field) => fields?.[field].reason)
			.filter((reason) => reason !== undefined),
	);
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
		row(
			props.text.labels.plan,
			props.startControl,
			fixedStartMilestone
				? h(StoredScheduleField, {
						name: "plannedEnd",
						label: props.text.labels.finish,
						type: props.planFinishType ?? "date",
						value: input?.plannedEnd,
						editable: Boolean(props.canEditPlanFinish),
						path: props.path,
						text: props.text,
						onSave: props.onPlanFinish,
						clearWritesNothing: true,
						key: `${props.path}:plannedEnd`,
					})
				: props.finishControl,
		),
		fixedStartMilestone && props.dependencyShiftActive
			? h(
					"div",
					{ class: "unimian-gantt-detail__schedule-reason" },
					props.text.labels.milestoneNoShift,
				)
			: null,
		props.milestone ? null : row(props.text.labels.duration, props.durationControl, null),
		props.schedule
			? row(
					props.text.labels.actual,
					props.milestone ? null : evidence("actualStart"),
					evidence("actualEnd"),
				)
			: null,
		props.schedule ? row(props.text.labels.forecast, null, evidence("forecastEnd")) : null,
		// Usually every field is locked for the same reason, so say it once below the dates.
		[...reasons].map((reason) =>
			h("div", { class: "unimian-gantt-detail__schedule-reason", key: reason }, reason),
		),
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
		prompts.map(({ prompt, field }) =>
			field && props.scheduleFields?.[field].editable && props.onFocusField
				? h(
						"button",
						{
							type: "button",
							class: "unimian-gantt-detail__prompt",
							key: prompt,
							onClick: () => props.onFocusField?.(field),
						},
						`! ${props.text.prompts[prompt]}`,
					)
				: h(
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
