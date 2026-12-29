// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Parkis Utama

import {
	currentForecast,
	observedFinish,
	type ScheduleHealth,
	schedulePoint,
} from "./scheduleHealth";
import { difference, type ScheduleInput } from "./scheduleTracking";

export type ScheduleField = "actualStart" | "actualEnd" | "forecastEnd";
export type ScheduleEditError = "invalid" | "future" | "reversed";
export type SchedulePrompt =
	| "no-actual-start"
	| "no-actual-finish"
	| "progress-below-100"
	| "confirm-finish"
	| "no-forecast"
	| "stale-forecast";

/** `now` is local today or the local minute, at the value's own precision. */
export function validateScheduleEdit(
	input: ScheduleInput,
	field: ScheduleField,
	value: string | null,
	now: string,
): ScheduleEditError | null {
	if (value === null) return null;
	const next = schedulePoint(value);
	const current = schedulePoint(now);
	if (!next || !current) return "invalid";
	if (field === "forecastEnd") return null;
	if (next.minute > current.minute) return "future";
	const edited = { ...input, [field]: value };
	const span = difference(schedulePoint(edited.actualEnd), schedulePoint(edited.actualStart));
	return span !== undefined && span < 0 ? "reversed" : null;
}

export function schedulePrompts(
	input: ScheduleInput,
	health: ScheduleHealth,
	mapped: ReadonlySet<ScheduleField>,
): Array<{ prompt: SchedulePrompt; field?: ScheduleField }> {
	if (input.milestone === "deadline") return [];
	const prompts: Array<{ prompt: SchedulePrompt; field?: ScheduleField }> = [];
	const add = (prompt: SchedulePrompt, field: ScheduleField) => {
		if (mapped.has(field)) prompts.push({ prompt, field });
	};
	const finish = observedFinish(input);
	const forecast = currentForecast(input);
	if (!input.milestone && input.progress !== undefined && input.progress > 0 && !input.actualStart)
		add("no-actual-start", "actualStart");
	if (input.milestone === "event" && health.state === "awaiting")
		add("confirm-finish", "actualEnd");
	else if (input.progress === 100 && !finish) add("no-actual-finish", "actualEnd");
	if (finish && input.progress !== undefined && input.progress < 100)
		prompts.push({ prompt: "progress-below-100" });
	if (!finish && !forecast && (health.state === "at-risk" || health.state === "delayed"))
		add(input.forecastEnd ? "stale-forecast" : "no-forecast", "forecastEnd");
	return prompts;
}
