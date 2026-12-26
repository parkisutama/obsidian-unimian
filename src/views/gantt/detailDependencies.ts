// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Parkis Utama

import type { Task, TaskDependency } from "@jaeungkim/gantt-chart";
import { type ComponentChild, h } from "preact";
import type { ScheduleText } from "./scheduleText";

export interface GanttLinkedTask {
	id: string;
	name: string;
}

/** Derived from Depends on (see core/gantt/dependencyStatus); nothing here is stored. */
export interface GanttDependencyInfo {
	/** Tasks that depend on this one. */
	blocks: GanttLinkedTask[];
	/** Predecessors that are not finished. */
	incomplete: number;
	/** Predecessors that finish after this task starts. */
	conflicts: number;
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
	const dependencies = task.dependencies ?? [];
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
		dependencies.length > 0
			? h(
					"section",
					{ class: "unimian-gantt-detail__dependencies" },
					h("div", { class: "unimian-gantt-detail__section-title" }, props.text.labels.dependsOn),
					info && info.conflicts > 0
						? h(
								"div",
								{ class: "unimian-gantt-detail__warning unimian-gantt-detail__warning--conflict" },
								props.text.dependencyConflict(info.conflicts),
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
							noteLink(
								dependency.targetId,
								props.taskName?.(dependency.targetId) ?? basename(dependency.targetId),
							),
							h(
								"button",
								{
									type: "button",
									"aria-label": `${props.text.labels.removeDependency} ${dependency.targetId}`,
									disabled: !props.editable || task.readOnly || task.allowLinkDelete === false,
									onClick: () => {
										props.onRemove(dependency);
									},
								},
								"×",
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
							noteLink(blocked.id, blocked.name),
						),
					),
				)
			: null,
	);
}
