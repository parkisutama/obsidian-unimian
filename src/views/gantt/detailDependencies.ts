// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Parkis Utama

import type { DependencyType, Task, TaskDependency } from "@jaeungkim/gantt-chart";
import { type ComponentChild, h } from "preact";
import type { DependencyViolation } from "../../core/gantt/dependencyStatus";
import type { MissingPredecessor } from "../../core/gantt/taskFacts";
import type { ScheduleText } from "./scheduleText";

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
}

export interface DependencySectionProps {
	task: Task;
	info?: GanttDependencyInfo;
	editable: boolean;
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

export function renderDependencySection(props: DependencySectionProps): ComponentChild {
	const { task, info } = props;
	const dependencies = info?.dependencies ?? task.dependencies ?? [];
	const missing = info?.missing ?? [];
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
		),
		dependencies.length + missing.length > 0
			? h(
					"section",
					{ class: "unimian-gantt-detail__dependencies" },
					h("div", { class: "unimian-gantt-detail__section-title" }, props.text.labels.dependsOn),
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
										!props.editable ||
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
