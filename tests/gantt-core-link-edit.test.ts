// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Parkis Utama

import type { DependencyType, Task } from "@jaeungkim/gantt-chart";
import { describe, expect, it } from "vitest";
import {
	createsDependencyCycle,
	editStoredLink,
	type LinkEditOptions,
	relationsBetween,
	withLink,
} from "../src/core/gantt/linkEdit";

const targets = new Map([
	["A", "A.md"],
	["A.md", "A.md"],
	["B", "B.md"],
	["B.md", "B.md"],
	["C", "C.md"],
	["C.md", "C.md"],
]);
const resolve = (target: string) => targets.get(target) ?? null;

const options: LinkEditOptions = {
	storage: "list",
	resolve,
	formatLink: (targetPath) => `[[${targetPath.replace(/\.md$/, "")}]]`,
};
const textOptions: LinkEditOptions = { ...options, storage: "text" };

const dependency = (targetId: string, type: DependencyType) => ({ targetId, type });

const task = (id: string, dependencies?: Task["dependencies"]): Task => ({
	id,
	name: id,
	startDate: "2026-01-01",
	endDate: "2026-01-02",
	parentId: null,
	sequence: "1",
	...(dependencies ? { dependencies } : {}),
});

const tasks: Task[] = [
	task("A.md"),
	task("B.md", [dependency("A.md", "FS"), dependency("A.md", "FF")]),
];

describe("Gantt typed link rules", () => {
	it("adds once and reports an existing link as no change", () => {
		expect(editStoredLink(["[[B]]"], "A.md", "add", options)).toEqual({
			value: ["[[B]]", "[[A]]"],
		});
		expect(editStoredLink(["[[A|Alias]]"], "A.md", "add", options)).toBeNull();
	});

	it("removes only the resolved target and reports a missing link", () => {
		expect(editStoredLink(["[[A]]", "[[Missing]]"], "A.md", "remove", options)).toEqual({
			value: ["[[Missing]]"],
		});
		expect(editStoredLink(["[[Missing]]"], "A.md", "remove", options)).toBeNull();
	});

	it("keeps sibling aliases and refuses entries it cannot read", () => {
		expect(editStoredLink(["[[A]]", "[[B|Beta]]"], "A.md", "remove", options)).toEqual({
			value: ["[[B|Beta]]"],
		});
		// Unquoted YAML links parse as nested lists. Rewriting would drop them.
		expect(() => editStoredLink([["A"], "[[B]]"], "B.md", "remove", options)).toThrow("unreadable");
	});

	it("refuses non-text stored entries for both add and remove", () => {
		for (const action of ["add", "remove"] as const) {
			expect(() => editStoredLink([["A"], "[[B]]"], "B.md", action, options)).toThrow("unreadable");
			expect(() => editStoredLink([42, "[[A]]"], "A.md", action, options)).toThrow("unreadable");
		}
	});

	it("edits a stored single text value without turning it into a list", () => {
		expect(editStoredLink("[[B]]", "A.md", "add", textOptions)).toEqual({
			value: "[[B]], [[A]]",
		});
		expect(editStoredLink("[[A]], [[Missing]]", "A.md", "remove", textOptions)).toEqual({
			value: "[[Missing]]",
		});
		expect(editStoredLink("[[A]]\n[[Missing]]", "A.md", "remove", textOptions)).toEqual({
			value: "[[Missing]]",
		});
		expect(editStoredLink("[[A|Alias]]", "A.md", "add", textOptions)).toBeNull();
	});

	it("handles empty and missing stored values", () => {
		expect(editStoredLink(undefined, "A.md", "add", options)).toEqual({ value: ["[[A]]"] });
		expect(editStoredLink("", "A.md", "add", options)).toEqual({ value: ["[[A]]"] });
		expect(editStoredLink(null, "A.md", "add", options)).toEqual({ value: ["[[A]]"] });
		expect(editStoredLink(undefined, "A.md", "remove", options)).toBeNull();
		expect(editStoredLink("", "A.md", "remove", options)).toBeNull();
		expect(editStoredLink(null, "A.md", "remove", options)).toBeNull();
	});

	it("keeps sibling types on the same pair", () => {
		expect(relationsBetween(tasks, "A.md", "B.md")).toEqual(["FS", "FF"]);
		const next = withLink(
			tasks,
			{ predecessorId: "A.md", successorId: "B.md", type: "FF" },
			"remove",
		);
		expect(relationsBetween(next, "A.md", "B.md")).toEqual(["FS"]);
	});

	it("detects self-links and cycles across mixed types", () => {
		// B depends on A by FF. Adding A depends on B by SS closes the loop.
		expect(
			createsDependencyCycle(tasks, { predecessorId: "B.md", successorId: "A.md", type: "SS" }),
		).toBe(true);
		expect(
			createsDependencyCycle(tasks, { predecessorId: "A.md", successorId: "A.md", type: "FS" }),
		).toBe(true);
	});

	it("detects a longer cycle across three tasks with mixed types", () => {
		const chain = [
			task("A.md"),
			task("B.md", [dependency("A.md", "FS")]),
			task("C.md", [dependency("B.md", "FF")]),
		];
		expect(
			createsDependencyCycle(chain, { predecessorId: "C.md", successorId: "A.md", type: "SF" }),
		).toBe(true);
		expect(
			createsDependencyCycle(chain, { predecessorId: "A.md", successorId: "C.md", type: "SS" }),
		).toBe(false);
	});

	it("ignores an unrelated existing cycle without looping", () => {
		const cyclic = [
			task("A.md"),
			task("B.md"),
			task("X.md", [dependency("B.md", "FF"), dependency("Y.md", "FS")]),
			task("Y.md", [dependency("X.md", "SS")]),
		];
		expect(
			createsDependencyCycle(cyclic, { predecessorId: "A.md", successorId: "B.md", type: "FS" }),
		).toBe(false);
	});

	it("keeps unchanged task objects when adding or removing links", () => {
		const beforeA = tasks[0]!;
		const beforeB = tasks[1]!;
		expect(withLink(tasks, { predecessorId: "A.md", successorId: "B.md", type: "FF" }, "add")).toBe(
			tasks,
		);
		expect(
			withLink(tasks, { predecessorId: "A.md", successorId: "B.md", type: "SF" }, "remove"),
		).toBe(tasks);
		expect(
			withLink(tasks, { predecessorId: "A.md", successorId: "Missing.md", type: "FS" }, "add"),
		).toBe(tasks);

		const added = withLink(
			tasks,
			{ predecessorId: "C.md", successorId: "B.md", type: "SS" },
			"add",
		);
		expect(added[0]).toBe(beforeA);
		expect(added[1]).not.toBe(beforeB);
		expect(added[1]!.dependencies).toEqual([
			dependency("A.md", "FS"),
			dependency("A.md", "FF"),
			dependency("C.md", "SS"),
		]);
		expect(beforeB.dependencies).toHaveLength(2);

		const removed = withLink(
			tasks,
			{ predecessorId: "A.md", successorId: "B.md", type: "FF" },
			"remove",
		);
		expect(removed[0]).toBe(beforeA);
		expect(removed[1]).not.toBe(beforeB);
		expect(removed[1]!.dependencies).toEqual([dependency("A.md", "FS")]);
		expect(beforeB.dependencies).toHaveLength(2);
	});
});
