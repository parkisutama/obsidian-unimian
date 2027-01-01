// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2027 Parkis Utama

import { describe, expect, it } from "vitest";
import { appearance, coordinates, groupPoints } from "../src/views/map/model";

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
	it("uses dictionary labels, icons and colors without treating formulas as note properties", () => {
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
			icon: "trees",
			color: "#abcdef",
		});
		expect(appearance(api, doc, "formula.place.kind", "park").label).toBe("park");
		expect(appearance(undefined, doc, "note.kind", "url(x)").color).toBe(
			"var(--interactive-accent)",
		);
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
