// @vitest-environment happy-dom
// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Parkis Utama

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DragController } from "../src/views/swimlane/dragAndDrop";

const HOLD_MS = 200;
const DRAG_CLASSES = '[class*="--dragging"], [class*="--hold-ready"], [class*="--touch-active"]';
const DROP_CLASSES = '[class*="--dragover"], [class*="--drop-"]';
const CLONES = ".planner-kanban-drag-clone, .planner-kanban-swimlane-drag-clone";

const touch = (type: string, x: number, y: number) => {
	const points = [{ clientX: x, clientY: y }];
	return Object.assign(new Event(type, { bubbles: true, cancelable: true }), {
		touches: points,
		changedTouches: points,
	});
};

/** A mouse drag event; happy-dom has no usable DragEvent. */
const mouse = (type: string) =>
	Object.assign(new Event(type, { bubbles: true, cancelable: true }), {
		clientX: 0,
		clientY: 0,
		dataTransfer: { setData: () => {} },
	});

const count = (selector: string) => document.querySelectorAll(selector).length;

function mountBoard() {
	const containerEl = document.createElement("div");
	const add = (cls: string, attributes: Record<string, string> = {}) => {
		const el = document.createElement("div");
		el.className = cls;
		for (const [name, value] of Object.entries(attributes)) el.setAttribute(name, value);
		containerEl.appendChild(el);
		return el;
	};
	const zone = add("planner-kanban-cards", { "data-group": "Done" });
	const card = add("planner-kanban-card");
	const columnA = add("planner-kanban-column");
	const columnB = add("planner-kanban-column");
	const rowHigh = add("planner-kanban-swimlane-row", { "data-swimlane-row": "High" });
	const rowLow = add("planner-kanban-swimlane-row", { "data-swimlane-row": "Low" });
	rowHigh.getBoundingClientRect = () => new DOMRect(0, 0, 100, 100);
	rowLow.getBoundingClientRect = () => new DOMRect(0, 100, 100, 100);
	document.body.appendChild(containerEl);
	document.elementFromPoint = () => zone;

	const writes = { dropCard: vi.fn(), reorderColumns: vi.fn(), reorderSwimlanes: vi.fn() };
	const drag = new DragController({
		containerEl,
		getDoc: () => document,
		getBoardEl: () => containerEl,
		hasSwimlanes: () => true,
		...writes,
	});
	drag.setupCardDragHandlers(card, { path: "a.md" } as never);
	drag.setupDropHandlers(zone, "Done");
	drag.setupColumnDragHandlers(columnA, columnA, "A");
	drag.setupColumnDragHandlers(columnB, columnB, "B");
	drag.setupSwimlaneDragHandlers(rowHigh, rowHigh, "High");
	drag.setupSwimlaneDragHandlers(rowLow, rowLow, "Low");

	const startTouchDrag = (el: HTMLElement) => {
		el.dispatchEvent(touch("touchstart", 0, 0));
		vi.advanceTimersByTime(HOLD_MS);
		el.dispatchEvent(touch("touchmove", 30, 130));
	};
	const expectNoWrites = () => {
		for (const write of Object.values(writes)) expect(write).not.toHaveBeenCalled();
	};
	return {
		drag,
		zone,
		card,
		columnA,
		columnB,
		rowHigh,
		rowLow,
		writes,
		startTouchDrag,
		expectNoWrites,
	};
}

beforeEach(() => {
	vi.useFakeTimers();
});

afterEach(() => {
	vi.useRealTimers();
	document.body.replaceChildren();
	Reflect.deleteProperty(document, "elementFromPoint");
});

describe("Swimlane drag commits", () => {
	it("drops a card once after a touch drag", () => {
		const b = mountBoard();
		b.startTouchDrag(b.card);
		b.card.dispatchEvent(touch("touchend", 30, 130));
		expect(b.writes.dropCard.mock.calls).toEqual([["a.md", "Done", undefined]]);
		expect(count(CLONES) + count(DRAG_CLASSES) + count(DROP_CLASSES)).toBe(0);
	});

	it("drops a card once after a mouse drag", () => {
		const b = mountBoard();
		b.card.dispatchEvent(mouse("dragstart"));
		b.zone.dispatchEvent(mouse("drop"));
		b.card.dispatchEvent(mouse("dragend"));
		b.zone.dispatchEvent(mouse("drop"));
		expect(b.writes.dropCard.mock.calls).toEqual([["a.md", "Done", undefined]]);
	});

	it("reorders swimlanes after a touch drag", () => {
		const b = mountBoard();
		b.startTouchDrag(b.rowHigh);
		b.rowHigh.dispatchEvent(touch("touchend", 30, 130));
		expect(b.writes.reorderSwimlanes.mock.calls).toEqual([["High", "Low", true]]);
	});

	it("reorders columns after a mouse drag", () => {
		const b = mountBoard();
		b.columnA.dispatchEvent(mouse("dragstart"));
		b.columnB.dispatchEvent(mouse("drop"));
		expect(b.writes.reorderColumns.mock.calls).toEqual([["A", "B", false]]);
	});
});

describe("Swimlane drag cancellation", () => {
	it("does not restart or commit a card drag after cancelAll", () => {
		const b = mountBoard();
		b.startTouchDrag(b.card);
		b.drag.cancelAll();
		expect(count(CLONES) + count(DRAG_CLASSES) + count(DROP_CLASSES)).toBe(0);
		b.card.dispatchEvent(touch("touchmove", 60, 160));
		expect(count(CLONES)).toBe(0);
		b.card.dispatchEvent(touch("touchend", 60, 160));
		b.expectNoWrites();
	});

	it("does not restart or commit a swimlane touch drag after cancelAll", () => {
		const b = mountBoard();
		b.startTouchDrag(b.rowHigh);
		b.drag.cancelAll();
		expect(count(DRAG_CLASSES) + count(DROP_CLASSES)).toBe(0);
		b.rowHigh.dispatchEvent(touch("touchmove", 60, 160));
		b.rowHigh.dispatchEvent(touch("touchend", 60, 160));
		b.expectNoWrites();
	});

	it("forgets mouse drags after cancelAll", () => {
		const b = mountBoard();
		b.card.dispatchEvent(mouse("dragstart"));
		b.columnA.dispatchEvent(mouse("dragstart"));
		b.rowHigh.dispatchEvent(mouse("dragstart"));
		b.drag.cancelAll();
		expect(count(DRAG_CLASSES)).toBe(0);
		b.zone.dispatchEvent(mouse("drop"));
		b.columnB.dispatchEvent(mouse("drop"));
		b.rowLow.dispatchEvent(mouse("drop"));
		b.expectNoWrites();
	});

	it("leaves no trace and writes nothing on touchcancel", () => {
		const b = mountBoard();
		b.startTouchDrag(b.card);
		expect(count(DROP_CLASSES)).toBe(1);
		b.card.dispatchEvent(touch("touchcancel", 30, 130));
		expect(count(CLONES) + count(DRAG_CLASSES) + count(DROP_CLASSES)).toBe(0);
		b.expectNoWrites();
	});

	it("needs a fresh hold after a cancelled drag", () => {
		const b = mountBoard();
		b.startTouchDrag(b.card);
		b.drag.cancelAll();
		b.card.dispatchEvent(touch("touchstart", 0, 0));
		b.card.dispatchEvent(touch("touchmove", 30, 130));
		expect(count(CLONES)).toBe(0);
		b.card.dispatchEvent(touch("touchcancel", 30, 130));
		b.startTouchDrag(b.card);
		expect(count(CLONES)).toBe(1);
	});
});
