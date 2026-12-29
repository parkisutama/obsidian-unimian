// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Parkis Utama

import { type App, Modal } from "obsidian";

export type ShiftChoice = "all" | "direct" | "cancel";
export interface ShiftPreviewRow {
	name: string;
	from: string;
	to: string;
	delta: string;
	relation?: string;
}
export interface ShiftPreview {
	rows: ShiftPreviewRow[];
	directCount: number;
	noteCount: number;
	notMoved: { name: string; reason: string }[];
	impact: string[];
}
export interface ShiftConfirmText {
	reviewTitle: string;
	confirmTitle: string;
	notMoved: string;
	hiddenNotes: string;
	cancel: string;
	moveOnly(preview: ShiftPreview): string;
	next: string;
	back: string;
	question(notes: number): string;
	apply(notes: number): string;
}
export interface ShiftConfirmHandle {
	result: Promise<ShiftChoice>;
	close(): void;
}

class ShiftConfirmModal extends Modal {
	private resolveResult!: (choice: ShiftChoice) => void;
	private settled = false;
	readonly result: Promise<ShiftChoice>;

	constructor(
		app: App,
		private readonly preview: ShiftPreview,
		private readonly text: ShiftConfirmText,
	) {
		super(app);
		this.result = new Promise((resolve) => {
			this.resolveResult = resolve;
		});
	}

	onOpen(): void {
		this.modalEl.addClass("unimian-shift-confirm");
		this.modalEl.setAttribute("role", "dialog");
		this.modalEl.setAttribute("aria-modal", "true");
		this.renderReview();
	}

	onClose(): void {
		this.resolveOnce("cancel");
	}

	private resolveOnce(choice: ShiftChoice): void {
		if (this.settled) return;
		this.settled = true;
		this.resolveResult(choice);
	}

	private prepare(title: string): HTMLElement {
		this.contentEl.empty();
		const heading = this.contentEl.createEl("h2", { text: title });
		heading.id = "unimian-shift-confirm-title";
		this.modalEl.setAttribute("aria-labelledby", heading.id);
		return this.contentEl;
	}

	private addButton(parent: HTMLElement, label: string, action: () => void): HTMLButtonElement {
		const button = parent.createEl("button", { text: label });
		button.type = "button";
		button.addEventListener("click", action);
		return button;
	}

	/** Scrolls on its own, so the buttons stay visible however many notes are listed. */
	private addDetails(parent: HTMLElement): HTMLElement {
		const details = parent.createDiv({ cls: "unimian-shift-confirm__details" });
		details.tabIndex = 0;
		return details;
	}

	private renderReview(): void {
		const root = this.prepare(this.text.reviewTitle);
		const details = this.addDetails(root);
		const table = details.createEl("table", { cls: "unimian-shift-confirm__table" });
		table.setAttribute("aria-label", this.text.reviewTitle);
		const body = table.createEl("tbody");
		for (const row of this.preview.rows) {
			const tr = body.createEl("tr");
			tr.createEl("th", { text: row.name }).scope = "row";
			tr.createEl("td", { text: `${row.from} → ${row.to}` });
			tr.createEl("td", { text: row.delta });
			tr.createEl("td", { text: row.relation ?? "" });
		}

		if (this.preview.notMoved.length > 0) {
			const section = details.createDiv({ cls: "unimian-shift-confirm__section" });
			section.createEl("h3", { text: this.text.notMoved });
			const list = section.createEl("ul");
			for (const item of this.preview.notMoved) {
				list.createEl("li", { text: `${item.name}: ${item.reason}` });
			}
		}
		for (const line of this.preview.impact) {
			details.createEl("p", { text: line, cls: "unimian-shift-confirm__impact" });
		}
		root.createEl("p", { text: this.text.hiddenNotes, cls: "unimian-shift-confirm__hint" });

		const actions = root.createDiv({ cls: "unimian-shift-confirm__actions" });
		const cancel = this.addButton(actions, this.text.cancel, () => this.close());
		this.addButton(actions, this.text.moveOnly(this.preview), () => this.resolveAndClose("direct"));
		this.addButton(actions, this.text.next, () => this.renderConfirm());
		cancel.focus();
	}

	private renderConfirm(): void {
		const root = this.prepare(this.text.confirmTitle);
		root.createEl("p", { text: this.text.question(this.preview.noteCount) });
		const names = this.preview.rows.map((row) => row.name).join(", ");
		this.addDetails(root).createEl("p", { text: names });
		const actions = root.createDiv({ cls: "unimian-shift-confirm__actions" });
		const back = this.addButton(actions, this.text.back, () => this.renderReview());
		this.addButton(actions, this.text.apply(this.preview.noteCount), () =>
			this.resolveAndClose("all"),
		);
		back.focus();
	}

	private resolveAndClose(choice: ShiftChoice): void {
		this.resolveOnce(choice);
		this.close();
	}
}

export function openShiftConfirm(
	app: App,
	preview: ShiftPreview,
	text: ShiftConfirmText,
): ShiftConfirmHandle {
	const modal = new ShiftConfirmModal(app, preview, text);
	modal.open();
	return { result: modal.result, close: () => modal.close() };
}
