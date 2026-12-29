// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Parkis Utama

import type { DependencyType } from "@jaeungkim/gantt-chart";
import { Notice } from "obsidian";
import { relationsBetween, type TypedLink } from "../../core/gantt/linkEdit";
import { type LinkTypeMenuHandle, openLinkTypeMenu } from "./linkTypeMenu";
import { DEPENDENCY_TYPES, type GanttOptions, relationProperty } from "./options";
import { scheduleText } from "./scheduleText";
import type { GanttWriteBack } from "./writeBack";

type LinkAction = "add" | "remove";

export interface RelationEditorHost {
	container: HTMLElement;
	chart: HTMLElement;
	/** Options as configured now, or null while the writer still uses another property mapping. */
	options(): GanttOptions | null;
	writer(): GanttWriteBack | null;
	canWrite(): boolean;
	taskName(id: string): string;
	indonesian(): boolean;
}

/** Turns chart and inspector link gestures into one typed relation write each. */
export class RelationEditor {
	private menu: LinkTypeMenuHandle | null = null;
	private pointer: { x: number; y: number } | null = null;

	constructor(private readonly host: RelationEditorHost) {}

	trackPointer(event: PointerEvent): void {
		this.pointer = { x: event.clientX, y: event.clientY };
	}

	/** Always vetoes the chart's own edit: the line changes only after the note was written. */
	fromChart(link: TypedLink, action: LinkAction): false {
		if (action === "add") this.add(link);
		else this.removeArrow(link);
		return false;
	}

	/** Permissions and mapping are read again here, because they may have changed behind a menu. */
	save(link: TypedLink, action: LinkAction): void {
		const text = this.text();
		const options = this.host.options();
		const writer = this.host.writer();
		if (!options || !writer) {
			new Notice(text.linkError("view-stale"));
			return;
		}
		const allowed = action === "add" ? options.allowLinkCreate : options.allowLinkDelete;
		const refusal =
			allowed && this.host.canWrite()
				? this.disabledReason(link.type, options)
				: text.linkError(action === "add" ? "create-disabled" : "delete-disabled");
		if (refusal) {
			new Notice(refusal);
			return;
		}
		void writer.changeLink(link, action);
	}

	close(): void {
		this.menu?.close();
		this.menu = null;
	}

	private text() {
		return scheduleText(this.host.indonesian());
	}

	private add(link: TypedLink): void {
		const linkTypes = this.host.options()?.linkTypes ?? [];
		const [only] = linkTypes;
		if (linkTypes.length > 1) this.choose(link, "add", link.type);
		else if (only && only !== link.type) new Notice(this.text().linkOnlyMapped(only));
		else this.save(link, "add");
	}

	/** The chart reports one type per pair, so the stored relations decide what is removed. */
	private removeArrow(link: TypedLink): void {
		const existing = relationsBetween(
			this.host.writer()?.tasks ?? [],
			link.predecessorId,
			link.successorId,
		);
		const [only] = existing;
		if (!only) new Notice(this.text().linkError("no-existing"));
		else if (existing.length === 1) this.save({ ...link, type: only }, "remove");
		else this.choose(link, "remove", null, existing);
	}

	private choose(
		link: TypedLink,
		action: LinkAction,
		selected: DependencyType | null,
		existing: readonly DependencyType[] = DEPENDENCY_TYPES,
	): void {
		const options = this.host.options();
		const text = this.text();
		if (!options) {
			new Notice(text.linkError("view-stale"));
			return;
		}
		this.close();
		const menu = openLinkTypeMenu(this.host.container, {
			title: `${this.host.taskName(link.predecessorId)} → ${this.host.taskName(link.successorId)}`,
			choices: DEPENDENCY_TYPES.map((type) => ({
				type,
				meaning: text.linkMeaning(type),
				property: relationProperty(options, type),
				disabledReason: existing.includes(type)
					? this.disabledReason(type, options)
					: text.linkDisabledReason("not-present"),
			})),
			selected,
			saveLabel: text.labels[action === "add" ? "linkAdd" : "linkRemove"],
			cancelLabel: text.labels.linkCancel,
			at: this.anchor(link.successorId),
		});
		this.menu = menu;
		void menu.result.then((type) => {
			if (this.menu === menu) this.menu = null;
			if (type) this.save({ ...link, type }, action);
		});
	}

	private disabledReason(type: DependencyType, options: GanttOptions): string | undefined {
		if (options.editableLinkTypes.includes(type)) return undefined;
		const property = relationProperty(options, type);
		if (!property) return this.text().linkDisabledReason("unmapped");
		return this.text().linkDisabledReason(property.startsWith("note.") ? "shared" : "calculated");
	}

	private anchor(successorId: string): { x: number; y: number } {
		if (this.pointer) return this.pointer;
		const bar = [
			...this.host.chart.querySelectorAll<HTMLElement>(".gantt-task-bar[data-task-id]"),
		].find((element) => element.dataset.taskId === successorId);
		const bounds = (bar ?? this.host.chart).getBoundingClientRect();
		return { x: bounds.left + bounds.width / 2, y: bounds.top + bounds.height / 2 };
	}
}
