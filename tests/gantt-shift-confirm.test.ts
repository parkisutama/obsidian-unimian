// @vitest-environment happy-dom
// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Parkis Utama

import { beforeEach, describe, expect, it } from "vitest";
import {
	openShiftConfirm,
	type ShiftConfirmText,
	type ShiftPreview,
} from "../src/views/gantt/shiftConfirm";
import { App } from "./fixtures/obsidian";

const preview: ShiftPreview = {
	rows: [
		{ name: "Testing", from: "12 Mar", to: "15 Mar", delta: "+3d" },
		{ name: "Final report", from: "13 Mar", to: "16 Mar", delta: "+3d", relation: "FF" },
	],
	directCount: 1,
	noteCount: 3,
	notMoved: [{ name: "Contract end", reason: "Fixed deadline, 1d over" }],
	impact: ["Reserve to deadline: 2d to −1d", "Newly critical: Final report"],
};

const text: ShiftConfirmText = {
	reviewTitle: "Review impact",
	confirmTitle: "Confirm",
	notMoved: "Not moved",
	hiddenNotes: "Hidden notes are not included.",
	cancel: "Cancel",
	moveOnly: (value) =>
		`Move only ${value.directCount === 1 ? "Testing" : `the edited tasks (${value.directCount})`}`,
	next: "Continue",
	back: "Back",
	question: (notes) => `Change planned dates in ${notes} notes?`,
	apply: (notes) => `Shift ${notes} notes`,
};

describe("openShiftConfirm", () => {
	beforeEach(() => {
		document.body.replaceChildren();
	});

	const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]')!;
	const button = (label: string) =>
		[...dialog().querySelectorAll("button")].find((item) => item.textContent === label)!;
	const pressEnter = () => {
		const focused = document.activeElement;
		focused?.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
		if (focused instanceof HTMLButtonElement) focused.click();
	};

	it("returns all only after both steps", async () => {
		const confirmation = openShiftConfirm(new App() as never, preview, text);
		button("Continue").click();
		expect(dialog().textContent).toContain("Change planned dates in 3 notes?");
		expect(dialog().textContent).toContain("Testing, Final report");
		button("Shift 3 notes").click();
		await expect(confirmation.result).resolves.toBe("all");
	});

	it("focuses Cancel, then Back, so repeated Enter cannot approve the shift", async () => {
		const confirmation = openShiftConfirm(new App() as never, preview, text);
		expect(document.activeElement).toBe(button("Cancel"));
		pressEnter();
		await expect(confirmation.result).resolves.toBe("cancel");

		const second = openShiftConfirm(new App() as never, preview, text);
		expect(document.activeElement).toBe(button("Cancel"));
		button("Continue").click();
		expect(document.activeElement).toBe(button("Back"));
		let settled = false;
		void second.result.then(() => {
			settled = true;
		});
		pressEnter();
		expect(dialog().textContent).toContain("Review impact");
		await Promise.resolve();
		expect(settled).toBe(false);
		second.close();
	});

	it("returns to the review with Back", () => {
		const confirmation = openShiftConfirm(new App() as never, preview, text);
		button("Continue").click();
		button("Back").click();
		expect(dialog().textContent).toContain("Testing");
		expect(document.activeElement).toBe(button("Cancel"));
		confirmation.close();
	});

	it("resolves direct from step one", async () => {
		const confirmation = openShiftConfirm(new App() as never, preview, text);
		button("Move only Testing").click();
		await expect(confirmation.result).resolves.toBe("direct");
	});

	it.each(["Cancel", "modal close", "handle.close()"])(
		"resolves cancel once on %s",
		async (how) => {
			const confirmation = openShiftConfirm(new App() as never, preview, text);
			if (how === "Cancel") button("Cancel").click();
			else if (how === "modal close") {
				dialog().querySelector<HTMLElement>(".modal-close-button")!.click();
			} else confirmation.close();
			await expect(confirmation.result).resolves.toBe("cancel");
		},
	);

	it("renders names as text, never HTML", () => {
		const unsafePreview: ShiftPreview = {
			...preview,
			rows: [{ name: "<img src=x>", from: "12 Mar", to: "15 Mar", delta: "+3d" }],
		};
		openShiftConfirm(new App() as never, unsafePreview, text);
		expect(dialog().querySelector("img")).toBeNull();
		expect(dialog().textContent).toContain("<img src=x>");
	});

	it("shows optional not-moved and impact content only when present", () => {
		const first = openShiftConfirm(new App() as never, preview, text);
		expect(dialog().textContent).toContain("Not moved");
		expect(dialog().textContent).toContain("Contract end");
		expect(dialog().textContent).toContain("Reserve to deadline");
		first.close();

		const emptyPreview: ShiftPreview = { ...preview, notMoved: [], impact: [] };
		openShiftConfirm(new App() as never, emptyPreview, text);
		expect(dialog().textContent).not.toContain("Not moved");
		expect(dialog().textContent).not.toContain("Reserve to deadline");
	});
});
