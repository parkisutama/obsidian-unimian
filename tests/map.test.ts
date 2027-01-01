// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2027 Parkis Utama

import { describe, expect, it } from "vitest";
import { stringToColor } from "../src/utils/colorUtils";
import { appearance, coordinates, groupPoints, markerIcon } from "../src/views/map/model";

describe("Map", () => {
	it("preserves equator, prime meridian and origin (obsidian-maps #65)", () => {
		expect(coordinates("0, 104")).toEqual([0, 104]);
		expect(coordinates(["-5.25", "0"])).toEqual([-5.25, 0]);
		expect(coordinates("0,0")).toEqual([0, 0]);
	});
	it("rejects incomplete and out-of-range locations", () => {
		for (const raw of ["", ",0", "1,", "91,0", "0,-181", "3,4,5", "1x,2", "NaN,0"])
			expect(coordinates(raw)).toBeNull();
	});
	it("uses dictionary labels and colors without treating formulas as note properties", () => {
		const option = {
			id: "1",
			value: "park",
			label: "Park",
			icon: "trees",
			color: "#abcdef",
			archived: true,
		};
		const api = {
			getOptions: () => [option],
			getOption: (key: string, value: string) =>
				key === "place.kind" && value === "park" ? option : undefined,
		};
		const doc = {} as Document;
		expect(appearance(api, doc, "note.place.kind", "park")).toMatchObject({
			label: "Park",
			color: "#abcdef",
		});
		expect(appearance(api, doc, "formula.place.kind", "park").label).toBe("park");
		expect(appearance(undefined, doc, "note.kind", "url(x)").color).toBe(stringToColor("url(x)"));
	});
	it("resolves color from Unitie, a literal, value styles, then the automatic color", () => {
		const doc = {} as Document;
		const api = {
			getOptions: () => [],
			getOption: () => ({ id: "1", value: "a", color: "#abcdef" }),
		};
		expect(appearance(api, doc, "note.kind", "a", "#111111").color).toBe("#abcdef");
		expect(appearance(undefined, doc, "note.kind", "#222222", "#111111").color).toBe("#222222");
		expect(appearance(undefined, doc, "note.kind", "a", "#111111").color).toBe("#111111");
		expect(appearance(undefined, doc, "note.kind", "a", "url(x)").color).toBe(stringToColor("a"));
		expect(appearance(undefined, doc, "note.kind", "").color).toBe("var(--interactive-accent)");
		expect(appearance(undefined, doc, "", "a").color).toBe("var(--interactive-accent)");
	});
	it("resolves icons from Unitie, then the value, then a pin", () => {
		const known = (icon: string) => ["trees", "coffee"].includes(icon);
		const option = (icon?: string) => ({
			getOptions: () => [],
			getOption: () => ({ id: "1", value: "coffee", icon }),
		});
		expect(markerIcon(option("trees"), "note.icon", "coffee", known)).toBe("trees");
		expect(markerIcon(option("missing"), "note.icon", "coffee", known)).toBe("coffee");
		expect(markerIcon(option(), "note.icon", "coffee", known)).toBe("coffee");
		expect(markerIcon(undefined, "note.icon", " coffee ", known)).toBe("coffee");
		expect(markerIcon(undefined, "formula.icon", "coffee", known)).toBe("coffee");
		expect(markerIcon(undefined, "note.icon", "missing", known)).toBe("map-pin");
		expect(markerIcon(undefined, "note.icon", "", known)).toBe("map-pin");
	});
});

it("groups nearby notes by screen cell and keeps coincident notes reachable", () => {
	const points = [
		{ x: 0, y: 0 },
		{ x: 0, y: 0 },
		{ x: 5, y: 3 },
		{ x: 100, y: 0 },
	];
	expect(groupPoints(points, (p) => p, 32).map((group) => group.length)).toEqual([3, 1]);
	expect(groupPoints(points, (p) => p, 0).map((group) => group.length)).toEqual([2, 1, 1]);
});
