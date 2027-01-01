// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2027 Parkis Utama

import {
	type UnitieSnapshot,
	unitieAppearanceColor,
	unitiePropertyKey,
} from "../../integrations/UnitieAdapter";
import { isSafeColor } from "../../platform/colors/ColorResolver";

export type Coordinates = [number, number];

export function coordinates(input: string | readonly string[]): Coordinates | null {
	const parts = typeof input === "string" ? input.split(",") : input;
	if (parts.length !== 2 || !parts.every((v) => /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(v.trim())))
		return null;
	const lat = Number(parts[0]),
		lng = Number(parts[1]);
	return Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? [lat, lng] : null;
}

export function appearance(
	snapshot: UnitieSnapshot | undefined,
	doc: Document,
	field: string,
	value: string,
) {
	const key = unitiePropertyKey(field);
	const option = key ? snapshot?.getOption(key, value) : undefined;
	return {
		label: option?.label || value,
		description: option?.description || option?.guidance,
		color:
			unitieAppearanceColor(option?.color, doc) ??
			(isSafeColor(value) ? value : "var(--interactive-accent)"),
		icon: option?.icon || "map-pin",
	};
}

export interface ProjectedPoint {
	x: number;
	y: number;
}

/** Keep coincident notes reachable even with proximity grouping disabled. */
export function groupPoints<T>(
	items: readonly T[],
	project: (item: T) => ProjectedPoint,
	radius: number,
): T[][] {
	const cells = new Map<string, T[]>();
	for (const item of items) {
		const { x, y } = project(item);
		const key = radius > 0 ? `${Math.floor(x / radius)},${Math.floor(y / radius)}` : `${x},${y}`;
		const cell = cells.get(key);
		if (cell) cell.push(item);
		else cells.set(key, [item]);
	}
	return [...cells.values()];
}
