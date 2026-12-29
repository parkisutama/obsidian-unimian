// @vitest-environment happy-dom
// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Parkis Utama

import type { DependencyType } from "@jaeungkim/gantt-chart";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
	type LinkTypeChoice,
	type LinkTypeMenuProps,
	openLinkTypeMenu,
} from "../src/views/gantt/linkTypeMenu";

const choices: LinkTypeChoice[] = [
	{ type: "FS", meaning: "Finish to start", property: "note.depends_on" },
	{ type: "SS", meaning: "Start to start", property: "note.depends_on_ss" },
	{ type: "FF", meaning: "Finish to finish", property: "note.depends_on_ff" },
	{ type: "SF", meaning: "Start to finish", property: "note.depends_on_sf" },
];
const props: LinkTypeMenuProps = {
	title: "Choose relation",
	choices,
	selected: null,
	saveLabel: "Save",
	cancelLabel: "Cancel",
	at: { x: 20, y: 30 },
};

describe("openLinkTypeMenu", () => {
	let host: HTMLElement;

	beforeEach(() => {
		document.body.replaceChildren();
		host = document.createElement("div");
		host.style.width = "400px";
		host.style.height = "300px";
		document.body.append(host);
	});

	const dialog = () => host.querySelector<HTMLElement>('[role="dialog"]')!;
	const save = () => dialog().querySelector<HTMLButtonElement>(".unimian-gantt-link-menu__save")!;
	const radio = (type: DependencyType) =>
		dialog().querySelector<HTMLInputElement>(`input[value="${type}"]`)!;

	it("preselects the implied type and returns the confirmed choice", async () => {
		const menu = openLinkTypeMenu(host, { ...props, selected: "FF" });
		expect(host.querySelector<HTMLInputElement>("input[value=FF]")!.checked).toBe(true);
		host.querySelector<HTMLInputElement>("input[value=SS]")!.click();
		save().click();
		await expect(menu.result).resolves.toBe("SS");
		expect(host.querySelector("[role=dialog]")).toBeNull();
	});

	it("cannot save a disabled or absent selection", () => {
		const menu = openLinkTypeMenu(host, {
			...props,
			selected: "SF",
			choices: choices.map((choice) =>
				choice.type === "SF" ? { ...choice, disabledReason: "Not mapped" } : choice,
			),
		});
		expect(save().disabled).toBe(true);
		expect(host.textContent).toContain("Not mapped");
		const disabled = radio("SF");
		expect(disabled.disabled).toBe(true);
		expect(disabled.getAttribute("aria-describedby")).toBeTruthy();
		const labelId = dialog().querySelector("fieldset")!.getAttribute("aria-labelledby")!;
		expect(document.getElementById(labelId)?.textContent).toBe(props.title);
		menu.close();
	});

	it.each(["Escape", "outside", "close"])("resolves null once on %s", async (how) => {
		const menu = openLinkTypeMenu(host, props);
		if (how === "Escape") {
			dialog().dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
		} else if (how === "outside") {
			document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
		} else menu.close();
		menu.close();
		await expect(menu.result).resolves.toBeNull();
	});

	it("resolves once when Save is followed by close", async () => {
		const menu = openLinkTypeMenu(host, { ...props, selected: "FS" });
		save().click();
		menu.close();
		await expect(menu.result).resolves.toBe("FS");
	});

	it("focuses the checked radio, or Cancel when nothing is checked, then restores focus", () => {
		const previous = document.createElement("button");
		document.body.append(previous);
		previous.focus();
		const menu = openLinkTypeMenu(host, { ...props, selected: "FF" });
		expect(document.activeElement).toBe(radio("FF"));
		menu.close();
		expect(document.activeElement).toBe(previous);

		const empty = openLinkTypeMenu(host, props);
		expect(document.activeElement).toBe(dialog().querySelector(".unimian-gantt-link-menu__cancel"));
		empty.close();
	});

	it("shows title and property containing HTML characters literally", () => {
		openLinkTypeMenu(host, {
			...props,
			title: `Pick <img src=x> & "quoted"`,
			choices: [{ type: "FS", meaning: "Finish", property: `note.<&"field` }],
		});
		expect(dialog().textContent).toContain(`Pick <img src=x> & "quoted"`);
		expect(dialog().textContent).toContain(`note.<&"field`);
		expect(dialog().querySelector("img")).toBeNull();
	});

	it("does not let two menus affect each other's selection", () => {
		const secondHost = document.createElement("div");
		document.body.append(secondHost);
		const first = openLinkTypeMenu(host, props);
		const second = openLinkTypeMenu(secondHost, props);
		radio("FF").click();
		expect(radio("FF").checked).toBe(true);
		expect(secondHost.querySelector<HTMLInputElement>('input[value="FF"]')!.checked).toBe(false);
		first.close();
		second.close();
	});

	it("clamps to the right and bottom edges of the host", () => {
		host.getBoundingClientRect = () =>
			({ left: 100, top: 50, right: 300, bottom: 200, width: 200, height: 150 }) as DOMRect;
		const win = host.ownerDocument.defaultView!;
		const original = win.HTMLElement.prototype.getBoundingClientRect;
		win.HTMLElement.prototype.getBoundingClientRect = function () {
			if (this.classList.contains("unimian-gantt-link-menu")) {
				return { left: 0, top: 0, right: 100, bottom: 80, width: 100, height: 80 } as DOMRect;
			}
			return original.call(this);
		};
		try {
			const menu = openLinkTypeMenu(host, { ...props, at: { x: 290, y: 190 } });
			expect(Number.parseFloat(dialog().style.left)).toBe(100);
			expect(Number.parseFloat(dialog().style.top)).toBe(70);
			menu.close();
		} finally {
			win.HTMLElement.prototype.getBoundingClientRect = original;
		}
	});

	it("fits and scrolls inside a host smaller than the menu", () => {
		Object.defineProperties(host, {
			clientWidth: { value: 40 },
			clientHeight: { value: 30 },
		});
		const win = host.ownerDocument.defaultView!;
		const original = win.HTMLElement.prototype.getBoundingClientRect;
		win.HTMLElement.prototype.getBoundingClientRect = function () {
			if (this.classList.contains("unimian-gantt-link-menu")) {
				return { left: 0, top: 0, right: 100, bottom: 80, width: 100, height: 80 } as DOMRect;
			}
			return original.call(this);
		};
		try {
			const menu = openLinkTypeMenu(host, { ...props, at: { x: 300, y: 250 } });
			expect(dialog().style.maxInlineSize).toBe("40px");
			expect(dialog().style.maxBlockSize).toBe("30px");
			expect(Number.parseFloat(dialog().style.left)).toBe(0);
			expect(Number.parseFloat(dialog().style.top)).toBe(0);
			menu.close();
		} finally {
			win.HTMLElement.prototype.getBoundingClientRect = original;
		}
	});

	it("keeps Tab inside and stops Escape from reaching an ancestor", () => {
		const parent = document.createElement("div");
		const nestedHost = document.createElement("div");
		parent.append(nestedHost);
		document.body.append(parent);
		let escaped = false;
		parent.addEventListener("keydown", () => {
			escaped = true;
		});
		const menu = openLinkTypeMenu(nestedHost, props);
		const root = nestedHost.querySelector<HTMLElement>('[role="dialog"]')!;
		const buttons = root.querySelectorAll("button");
		buttons[1]!.focus();
		root.dispatchEvent(
			new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true }),
		);
		expect(nestedHost.ownerDocument.activeElement).toBe(root.querySelector("input"));
		escaped = false;
		const event = new KeyboardEvent("keydown", {
			key: "Escape",
			bubbles: true,
			cancelable: true,
		});
		root.dispatchEvent(event);
		expect(escaped).toBe(false);
		expect(event.defaultPrevented).toBe(true);
		expect(menu).toBeDefined();
	});

	it("removes listeners and the element after closing", () => {
		const add = vi.spyOn(host.ownerDocument, "addEventListener");
		const remove = vi.spyOn(host.ownerDocument, "removeEventListener");
		const menu = openLinkTypeMenu(host, props);
		const element = dialog();
		menu.close();
		expect(element.isConnected).toBe(false);
		const pointerListener = add.mock.calls.find(([type]) => type === "pointerdown")?.[1];
		expect(pointerListener).toBeDefined();
		expect(remove).toHaveBeenCalledWith("pointerdown", pointerListener, true);
		const event = new KeyboardEvent("keydown", { key: "Escape", bubbles: true });
		document.dispatchEvent(event);
		expect(host.querySelector('[role="dialog"]')).toBeNull();
		add.mockRestore();
		remove.mockRestore();
	});

	it("stays open for the press that opened it and for a press inside", () => {
		let menu: ReturnType<typeof openLinkTypeMenu> | undefined;
		const opener = document.createElement("button");
		host.append(opener);
		opener.addEventListener("pointerdown", () => {
			menu = openLinkTypeMenu(host, props);
		});
		opener.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
		radio("FS").dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
		expect(dialog()).not.toBeNull();
		menu!.close();
	});

	it("treats the radios as one tab stop and keeps keys from the chart", () => {
		const keys = vi.fn();
		host.addEventListener("keydown", keys);
		const menu = openLinkTypeMenu(host, { ...props, selected: "FF" });
		const press = (init: KeyboardEventInit) =>
			document.activeElement!.dispatchEvent(
				new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init }),
			);
		press({ key: "Tab", shiftKey: true });
		expect(document.activeElement).toBe(save());
		press({ key: "Tab" });
		expect(document.activeElement).toBe(radio("FF"));
		press({ key: "Delete" });
		expect(keys).not.toHaveBeenCalled();
		menu.close();
	});

	it("opens in the visible part of a scrolled host", () => {
		Object.defineProperties(host, {
			clientWidth: { value: 400 },
			clientHeight: { value: 300 },
			scrollLeft: { value: 1000 },
			scrollTop: { value: 500 },
		});
		const menu = openLinkTypeMenu(host, props);
		expect([dialog().style.left, dialog().style.top]).toEqual(["1020px", "530px"]);
		menu.close();
	});
});
