// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Parkis Utama

import { type ScheduleInput, scheduleMinute } from "../../core/gantt/scheduleTracking";
import { scheduleRange } from "./scheduleTracks";

const DAY = 86400000;

function dateText(day: number): string {
	return new Date(day * DAY).toISOString().slice(0, 10);
}

function dayNumber(value?: string): number | undefined {
	const minute = scheduleMinute(value);
	return value?.length === 10 && minute !== undefined ? minute / 1440 : undefined;
}

type Action = "draw" | "move" | "start" | "end";

function adjust(
	action: Action,
	start: number,
	end: number,
	anchor: number,
	day: number,
): [number, number] {
	const delta = day - anchor;
	switch (action) {
		case "draw":
			return [Math.min(anchor, day), Math.max(anchor, day)];
		case "move":
			return [start + delta, end + delta];
		case "start":
			return [Math.min(start + delta, end), end];
		case "end":
			return [start, Math.max(end + delta, start)];
	}
}

export function mountActualGestures(
	container: HTMLElement,
	inputs: ReadonlyMap<string, ScheduleInput>,
	onChange: (id: string, start: string, end: string) => void,
): () => void {
	const win = container.ownerDocument.defaultView;
	if (!win || !inputs.size) return () => {};
	const doc = container.ownerDocument;
	let cancel: (() => void) | undefined;

	function bind(row: HTMLElement, id: string, input: ScheduleInput): void {
		const { actualStart, actualEnd, plannedStart, indonesian } = input;
		const now = new Date();
		const today = Math.floor((now.getTime() - now.getTimezoneOffset() * 60000) / DAY);
		if (input.milestone || (input.cutoff && input.cutoff !== dateText(today))) return;
		const plan = dayNumber(plannedStart);
		if (plan === undefined) return;
		const start = dayNumber(actualStart);
		const end = dayNumber(actualEnd);
		const empty = !actualStart && !actualEnd;
		if (!empty && (start === undefined || end === undefined || start > end || end > today)) return;
		const range = scheduleRange(container);
		const content = row.closest<HTMLElement>(".gantt-content");
		if (!range || !content) return;
		const origin = range.start.valueOf() / DAY;
		const scale = parseFloat(content.style.width) / (range.end.valueOf() / DAY - origin);
		if (!Number.isFinite(scale) || scale <= 0) return;

		const lane = doc.createElement("div");
		lane.className = "unimian-actual-lane";
		lane.dataset.actualId = id;
		row.appendChild(lane);

		function begin(event: PointerEvent, action: Action): void {
			if (event.button !== 0 || cancel) return;
			event.stopPropagation();
			event.preventDefault();
			const dayAt = (x: number) =>
				Math.floor(origin + (x - lane.getBoundingClientRect().left) / scale);
			const anchor = dayAt(event.clientX);
			const preview = doc.createElement("span");
			preview.className = "unimian-actual-preview";
			lane.appendChild(preview);
			function update(pointer: PointerEvent): [number, number] {
				const [first, last] = adjust(
					action,
					start ?? anchor,
					end ?? anchor,
					anchor,
					dayAt(pointer.clientX),
				);
				preview.style.left = (first - origin) * scale + "px";
				preview.style.width = (last + 1 - first) * scale + "px";
				preview.textContent = dateText(first) + " – " + dateText(last);
				preview.classList.toggle("is-invalid", last > today);
				return [first, last];
			}
			function move(pointer: PointerEvent): void {
				if (pointer.pointerId === event.pointerId) update(pointer);
			}
			function finish(pointer: PointerEvent): void {
				if (pointer.pointerId !== event.pointerId) return;
				const [first, last] = update(pointer);
				stop();
				if (!lane.isConnected && container.isConnected) return;
				if (last <= today && (first !== start || last !== end))
					onChange(id, dateText(first), dateText(last));
			}
			function cancelOnEscape(key: KeyboardEvent): void {
				if (key.key === "Escape") stop();
			}
			function stop(): void {
				doc.removeEventListener("pointermove", move);
				doc.removeEventListener("pointerup", finish);
				doc.removeEventListener("pointercancel", stop);
				doc.removeEventListener("keydown", cancelOnEscape);
				win?.removeEventListener("blur", stop);
				preview.remove();
				cancel = undefined;
			}
			cancel = stop;
			doc.addEventListener("pointermove", move);
			doc.addEventListener("pointerup", finish);
			doc.addEventListener("pointercancel", stop);
			doc.addEventListener("keydown", cancelOnEscape);
			win?.addEventListener("blur", stop);
			update(event);
		}

		lane.addEventListener("click", (event) => event.stopPropagation());
		if (empty) {
			lane.classList.add("is-empty");
			lane.addEventListener("pointerdown", (event) => begin(event, "draw"));
			const button = doc.createElement("button");
			button.type = "button";
			button.textContent = "+";
			button.title = indonesian ? "Catat aktual hari ini" : "Record actual work today";
			button.setAttribute("aria-label", button.title);
			button.style.left = (plan - origin) * scale + "px";
			button.addEventListener("pointerdown", (event) => event.stopPropagation());
			button.addEventListener("click", () => onChange(id, dateText(today), dateText(today)));
			lane.appendChild(button);
		} else if (start !== undefined && end !== undefined) {
			const bar = doc.createElement("span");
			bar.className = "unimian-actual-move";
			bar.style.left = (start - origin) * scale + "px";
			bar.style.width = (end + 1 - start) * scale + "px";
			bar.addEventListener("pointerdown", (event) => begin(event, "move"));
			for (const edge of ["start", "end"] as const) {
				const handle = doc.createElement("span");
				handle.className = "unimian-actual-resize " + edge;
				handle.addEventListener("pointerdown", (event) => begin(event, edge));
				bar.appendChild(handle);
			}
			lane.appendChild(bar);
		}
	}

	const observer = new win.MutationObserver(refresh);
	function refresh(): void {
		observer.disconnect();
		const rows = new Map<string, string>();
		container.querySelectorAll<HTMLElement>(".gantt-grid-row[data-row-id]").forEach((grid) => {
			if (grid.dataset.rowId) rows.set(grid.style.transform, grid.dataset.rowId);
		});
		if (!rows.size) {
			container.querySelectorAll<HTMLElement>(".gantt-task-bar[data-task-id]").forEach((bar) => {
				const wrap = bar.closest<HTMLElement>(".gantt-bar-wrap");
				if (wrap && bar.dataset.taskId) rows.set(wrap.style.transform, bar.dataset.taskId);
			});
		}
		container.querySelectorAll<HTMLElement>(".gantt-task-row").forEach((row) => {
			const id = rows.get(row.style.transform);
			const lane = row.querySelector<HTMLElement>(".unimian-actual-lane");
			if (lane && lane.dataset.actualId === id) return;
			lane?.remove();
			const input = id && inputs.get(id);
			if (id && input) bind(row, id, input);
		});
		observer.observe(container, {
			childList: true,
			subtree: true,
			attributes: true,
			attributeFilter: ["data-row-id", "data-task-id", "style"],
		});
	}

	function clear(): void {
		cancel?.();
		container.querySelectorAll(".unimian-actual-lane").forEach((lane) => {
			lane.remove();
		});
	}
	function reset(): void {
		clear();
		refresh();
	}
	container.addEventListener("unimian-range-change", reset);
	refresh();
	return () => {
		observer.disconnect();
		container.removeEventListener("unimian-range-change", reset);
		clear();
	};
}
