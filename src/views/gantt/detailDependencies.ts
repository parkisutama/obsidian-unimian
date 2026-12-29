// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Parkis Utama

import type { DependencyType, Task, TaskDependency } from "@jaeungkim/gantt-chart";
import { type ComponentChild, h } from "preact";
import type { CriticalNetwork, CriticalTask } from "../../core/gantt/criticalPath";
import type { DependencyViolation } from "../../core/gantt/dependencyStatus";
import type { MissingPredecessor } from "../../core/gantt/taskFacts";
import { formatShift, type ScheduleText } from "./scheduleText";

export interface GanttLinkedTask {
	id: string;
	name: string;
	types?: readonly DependencyType[];
}

/** Derived from Depends on (see core/gantt/dependencyStatus); nothing here is stored. */
export interface GanttDependencyInfo {
	/** Tasks that depend on this one. */
	blocks: GanttLinkedTask[];
	/** Predecessors that are not finished. */
	incomplete: number;
	/** Number of violated dependency rows. */
	conflicts: number;
	/** Every checked link, including those of an undated phase note, which the chart task lacks. */
	dependencies: readonly TaskDependency[];
	violations: readonly DependencyViolation[];
	missing: readonly MissingPredecessor[];
	critical?: { task: CriticalTask; network: CriticalNetwork; name: (id: string) => string };
}

export interface DependencySectionProps {
	task: Task;
	info?: GanttDependencyInfo;
	removableTypes: readonly DependencyType[];
	open: boolean;
	onToggle(open: boolean): void;
	text: ScheduleText;
	taskName?(id: string): string | null;
	onOpenNote(path: string, event?: MouseEvent): void;
	onRemove(dependency: TaskDependency): void;
}

function basename(path: string): string {
	const name = path.split("/").at(-1) ?? path;
	return name.toLowerCase().endsWith(".md") ? name.slice(0, -3) : name;
}

const DAY_MS = 86_400_000;

/** Network finishes are exclusive, so midnight belongs to the day before. */
function finishDate(finish: number, locale: string): string {
	const wholeDay = finish % DAY_MS === 0;
	return new Intl.DateTimeFormat(locale, {
		day: "numeric",
		month: "short",
		...(wholeDay ? {} : { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }),
		timeZone: "UTC",
	}).format(wholeDay ? finish - DAY_MS : finish);
}

function renderCritical(
	taskId: string,
	{ task, network, name }: NonNullable<GanttDependencyInfo["critical"]>,
	text: ScheduleText,
): ComponentChild {
	const label = (id: string): string => {
		const known = name(id);
		return known === id ? basename(id) : known;
	};
	const row = (title: string, milliseconds: number) =>
		h(
			"div",
			{ class: "unimian-gantt-detail__critical-row" },
			h("span", null, title),
			h("span", null, formatShift(milliseconds, text.locale === "id-ID")),
		);
	const notes = network.incomplete.map((reason) => text.criticalReason(reason, label));
	const outOfSequence = task.state === "out-of-sequence";
	if (!notes.length && outOfSequence) {
		// Work that only leads into the broken link has none of its own, so name the network's.
		const own = network.outOfSequence.filter((link) => link.predecessorId === taskId);
		for (const link of own.length ? own : network.outOfSequence)
			notes.push(
				text.criticalOutOfSequence(link.type, label(link.predecessorId), label(link.successorId)),
			);
	}
	const measured = !network.incomplete.length && !outOfSequence;
	if (measured && task.push) notes.push(text.criticalPushed(task.push));
	if (network.outdated.length) notes.push(text.criticalOutdated(network.outdated.map(label)));
	return h(
		"div",
		{ class: "unimian-gantt-detail__critical" },
		h("div", { class: "unimian-gantt-detail__section-title" }, text.labels.criticalPath),
		measured && task.float !== undefined && network.finish !== undefined
			? row(text.criticalFloat(finishDate(network.finish, text.locale)), task.float)
			: null,
		measured && task.reserve
			? row(text.criticalReserve(label(task.reserve.deadlineId)), task.reserve.value)
			: null,
		...notes.map((note) => h("div", { class: "unimian-gantt-detail__warning", key: note }, note)),
	);
}

export function renderDependencySection(props: DependencySectionProps): ComponentChild {
	const { task, info } = props;
	const dependencies = info?.dependencies ?? task.dependencies ?? [];
	const missing = info?.missing ?? [];
	// Finished work has no float left to report.
	const critical = info?.critical?.task.state === "finished" ? undefined : info?.critical;
	const violations = info?.violations ?? [];
	const missingByTarget = new Map(missing.map((entry) => [entry.target, entry.reason]));
	const violationByLink = new Map(
		violations.map((entry) => [`${entry.type}:${entry.predecessorId}`, entry.shortfall]),
	);
	const fsConflicts = violations.filter((violation) => violation.type === "FS").length;
	const isChartLink = (link: TaskDependency): boolean =>
		(task.dependencies ?? []).some(
			(stored) => stored.type === link.type && stored.targetId === link.targetId,
		);
	const dependencyResult = (dependency: TaskDependency): string => {
		const missingReason = missingByTarget.get(dependency.targetId);
		if (missingReason) return props.text.dependencyMissing(missingReason);
		const shortfall = violationByLink.get(`${dependency.type}:${dependency.targetId}`);
		if (shortfall !== undefined) return props.text.dependencyViolation(dependency.type, shortfall);
		return props.text.dependencySatisfied;
	};
	const noteLink = (id: string, label: string) =>
		h(
			"button",
			{
				class: "unimian-gantt-detail__link",
				type: "button",
				"data-note-path": id,
				onClick: (event: MouseEvent) => props.onOpenNote(id, event),
			},
			label,
		);
	return h(
		"details",
		{
			open: props.open,
			onToggle: (event: Event) => props.onToggle((event.currentTarget as HTMLDetailsElement).open),
		},
		h(
			"summary",
			null,
			props.text.labels.dependencies,
			info && info.conflicts > 0 ? ` · ${props.text.conflicts(info.conflicts)}` : null,
			info && info.incomplete > 0 ? ` · ${info.incomplete} ${props.text.labels.waiting}` : null,
			critical?.task.state === "critical" ? ` · ${props.text.labels.criticalHeading}` : null,
		),
		critical || dependencies.length + missing.length > 0
			? h(
					"section",
					{ class: "unimian-gantt-detail__dependencies" },
					critical ? renderCritical(task.id, critical, props.text) : null,
					dependencies.length + missing.length > 0
						? h(
								"div",
								{ class: "unimian-gantt-detail__section-title" },
								props.text.labels.dependsOn,
							)
						: null,
					fsConflicts > 0
						? h(
								"div",
								{ class: "unimian-gantt-detail__warning unimian-gantt-detail__warning--conflict" },
								props.text.dependencyConflict(fsConflicts),
							)
						: null,
					info && info.incomplete > 0
						? h(
								"div",
								{ class: "unimian-gantt-detail__warning" },
								props.text.dependencyWaiting(info.incomplete),
							)
						: null,
					...dependencies.map((dependency) =>
						h(
							"div",
							{
								class: "unimian-gantt-detail__dependency",
								key: `${dependency.type}:${dependency.targetId}`,
							},
							h("span", { class: "unimian-dependency-type" }, dependency.type),
							" ",
							noteLink(
								dependency.targetId,
								props.taskName?.(dependency.targetId) ?? basename(dependency.targetId),
							),
							h(
								"span",
								{ class: "unimian-gantt-detail__dependency-result" },
								dependencyResult(dependency),
							),
							h(
								"button",
								{
									type: "button",
									"aria-label": `${props.text.labels.removeDependency} ${dependency.targetId}`,
									disabled:
										!props.removableTypes.includes(dependency.type) ||
										task.readOnly ||
										task.allowLinkDelete === false ||
										!isChartLink(dependency),
									onClick: () => {
										props.onRemove(dependency);
									},
								},
								"×",
							),
						),
					),
					...missing
						.filter(
							(entry) => !dependencies.some((dependency) => dependency.targetId === entry.target),
						)
						.map((entry) =>
							h(
								"div",
								{
									class: "unimian-gantt-detail__dependency",
									key: `missing:${entry.target}`,
								},
								h("span", null, basename(entry.target)),
								h(
									"span",
									{ class: "unimian-gantt-detail__dependency-result" },
									props.text.dependencyMissing(entry.reason),
								),
							),
						),
				)
			: null,
		info && info.blocks.length > 0
			? h(
					"section",
					{ class: "unimian-gantt-detail__blocks" },
					h("div", { class: "unimian-gantt-detail__section-title" }, props.text.labels.blocks),
					...info.blocks.map((blocked) =>
						h(
							"div",
							{ class: "unimian-gantt-detail__dependency", key: blocked.id },
							...(blocked.types ?? []).map((type) =>
								h("span", { class: "unimian-dependency-type", key: type }, type),
							),
							noteLink(blocked.id, blocked.name),
						),
					),
				)
			: null,
	);
}
