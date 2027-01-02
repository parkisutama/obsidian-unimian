// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Parkis Utama

import { describe, expect, it } from "vitest";
import { valueText } from "../src/core/entries/valueText";
import { normalizedValueToPlain } from "../src/views/swimlane/values";

const broken = {
	toString() {
		throw new Error("boom");
	},
};
const unsupported = (raw: unknown) => ({ kind: "unsupported", raw }) as const;

describe("unsupported values", () => {
	it.each([
		["a throwing toString", broken],
		["a plain object", { a: 1 }],
		["an object without a prototype", Object.create(null)],
		["null", null],
	])("have no text for %s", (_case, raw) => {
		expect(valueText(unsupported(raw))).toBeNull();
		expect(normalizedValueToPlain(unsupported(raw))).toBeUndefined();
	});

	it("keep text from a value that can describe itself", () => {
		const duration = unsupported({ toString: () => "3 days" });
		expect(valueText(duration)).toBe("3 days");
		expect(normalizedValueToPlain(duration)).toBe("3 days");
	});

	it("leave the rest of a list readable", () => {
		const list = {
			kind: "list" as const,
			items: [unsupported(broken), { kind: "text" as const, value: "ok" }],
		};
		expect(valueText(list)).toBe("ok");
		expect(normalizedValueToPlain(list)).toEqual(["ok"]);
	});
});
