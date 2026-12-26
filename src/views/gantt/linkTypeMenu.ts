// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Parkis Utama

import type { DependencyType } from "@jaeungkim/gantt-chart";

export interface LinkTypeChoice {
	type: DependencyType;
	meaning: string;
	property: string | null;
	/** Explanation when the type cannot be chosen. */
	disabledReason?: string;
}
export interface LinkTypeMenuProps {
	title: string;
	choices: readonly LinkTypeChoice[];
	selected: DependencyType | null;
	saveLabel: string;
	cancelLabel: string;
	at: { x: number; y: number };
}
export interface LinkTypeMenuHandle {
	result: Promise<DependencyType | null>;
	close(): void;
}

let nextMenuId = 0;

export function openLinkTypeMenu(host: HTMLElement, props: LinkTypeMenuProps): LinkTypeMenuHandle {
	const doc = host.ownerDocument;
	const win = doc.defaultView;
	if (!win) throw new Error("The menu host must belong to a window");
	const id = `unimian-gantt-link-menu-${++nextMenuId}`;
	const previousFocus = doc.activeElement;
	const menu = doc.createElement("section");
	menu.className = "unimian-gantt-link-menu";
	menu.setAttribute("role", "dialog");
	// A click on an empty part keeps focus here, so Escape still works.
	menu.tabIndex = -1;
	menu.setAttribute("aria-labelledby", `${id}-title`);

	let resolveResult!: (type: DependencyType | null) => void;
	let settled = false;
	const result = new Promise<DependencyType | null>((resolve) => {
		resolveResult = resolve;
	});

	const heading = doc.createElement("h2");
	heading.id = `${id}-title`;
	heading.textContent = props.title;
	menu.append(heading);

	const group = doc.createElement("fieldset");
	group.className = "unimian-gantt-link-menu__choices";
	group.setAttribute("aria-labelledby", heading.id);

	const radios: HTMLInputElement[] = [];
	for (const choice of props.choices) {
		const label = doc.createElement("label");
		label.className = "unimian-gantt-link-menu__choice";
		const input = doc.createElement("input");
		input.type = "radio";
		input.name = id;
		input.value = choice.type;
		input.disabled = choice.disabledReason !== undefined;
		input.checked = props.selected === choice.type && !input.disabled;
		const description = doc.createElement("span");
		description.className = "unimian-gantt-link-menu__description";
		description.textContent = `${choice.type} — ${choice.meaning}`;
		label.append(input, description);
		if (choice.disabledReason !== undefined) {
			const reason = doc.createElement("span");
			reason.id = `${id}-${choice.type}-reason`;
			reason.className = "unimian-gantt-link-menu__reason";
			reason.textContent = choice.disabledReason;
			input.setAttribute("aria-describedby", reason.id);
			label.append(reason);
		}
		if (choice.property !== null) {
			const property = doc.createElement("span");
			property.className = "unimian-gantt-link-menu__property";
			property.textContent = choice.property;
			label.append(property);
		}
		radios.push(input);
		group.append(label);
	}
	menu.append(group);

	const actions = doc.createElement("div");
	actions.className = "unimian-gantt-link-menu__actions";
	const cancel = doc.createElement("button");
	cancel.type = "button";
	cancel.className = "unimian-gantt-link-menu__cancel";
	cancel.textContent = props.cancelLabel;
	const save = doc.createElement("button");
	save.type = "button";
	save.className = "unimian-gantt-link-menu__save";
	save.textContent = props.saveLabel;
	actions.append(cancel, save);
	menu.append(actions);

	const updateSave = () => {
		const selected = radios.find((radio) => radio.checked);
		save.disabled = !selected || selected.disabled;
	};
	const finish = (value: DependencyType | null) => {
		if (settled) return;
		settled = true;
		doc.removeEventListener("pointerdown", onPointerDown, true);
		menu.removeEventListener("keydown", onKeyDown);
		for (const radio of radios) radio.removeEventListener("change", updateSave);
		cancel.removeEventListener("click", close);
		save.removeEventListener("click", onSave);
		menu.remove();
		if (previousFocus instanceof win.HTMLElement && previousFocus.isConnected) {
			previousFocus.focus();
		}
		resolveResult(value);
	};
	const close = () => finish(null);
	const onSave = () => {
		const selected = radios.find((radio) => radio.checked && !radio.disabled);
		if (selected) finish(selected.value as DependencyType);
	};
	const onPointerDown = (event: PointerEvent) => {
		if (!(event.target instanceof win.Node) || !menu.contains(event.target)) close();
	};
	const onKeyDown = (event: KeyboardEvent) => {
		// Arrow keys and Delete must not reach the chart behind the menu.
		event.stopPropagation();
		if (event.key === "Escape") {
			event.preventDefault();
			close();
			return;
		}
		if (event.key !== "Tab") return;
		// A radio group is a single tab stop, whichever radio has focus.
		const active = doc.activeElement;
		const onRadio = radios.some((radio) => radio === active);
		const radio = radios.find((item) => item.checked) ?? radios.find((item) => !item.disabled);
		const first = radio ?? cancel;
		const last = save.disabled ? cancel : save;
		if (event.shiftKey && (onRadio || active === first || active === menu)) {
			event.preventDefault();
			last.focus();
		} else if (!event.shiftKey && active === last) {
			event.preventDefault();
			first.focus();
		}
	};
	for (const radio of radios) radio.addEventListener("change", updateSave);
	cancel.addEventListener("click", close);
	save.addEventListener("click", onSave);
	menu.addEventListener("keydown", onKeyDown);
	doc.addEventListener("pointerdown", onPointerDown, true);

	const hostBounds = host.getBoundingClientRect();
	const hostWidth = host.clientWidth || hostBounds.width;
	const hostHeight = host.clientHeight || hostBounds.height;
	menu.style.maxInlineSize = `${hostWidth}px`;
	menu.style.maxBlockSize = `${hostHeight}px`;
	host.append(menu);
	const menuBounds = menu.getBoundingClientRect();
	const place = (point: number, scroll: number, hostSize: number, menuSize: number) =>
		`${scroll + Math.max(0, Math.min(point, hostSize - menuSize))}px`;
	menu.style.left = place(
		props.at.x - hostBounds.left - host.clientLeft,
		host.scrollLeft,
		hostWidth,
		menuBounds.width,
	);
	menu.style.top = place(
		props.at.y - hostBounds.top - host.clientTop,
		host.scrollTop,
		hostHeight,
		menuBounds.height,
	);
	updateSave();

	const selected = radios.find((radio) => radio.checked);
	(selected ?? cancel).focus();
	return { result, close };
}
