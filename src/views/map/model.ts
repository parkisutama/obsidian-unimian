// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2027 Parkis Utama

import {
	type UnitieSnapshot,
	unitieAppearanceColor,
	unitiePropertyKey,
} from "../../integrations/UnitieAdapter";
import { isSafeColor } from "../../platform/colors/ColorResolver";
import { stringToColor } from "../../utils/colorUtils";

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
	valueStyleColor?: string | null,
) {
	const option = unitieOption(snapshot, field, value);
	let color = "var(--interactive-accent)";
	if (field && value)
		color =
			unitieAppearanceColor(option?.color, doc) ??
			[value, valueStyleColor ?? ""].find(isSafeColor) ??
			stringToColor(value);
	return {
		label: option?.label || value,
		description: option?.description || option?.guidance,
		color,
	};
}

export function markerIcon(
	snapshot: UnitieSnapshot | undefined,
	field: string,
	value: string,
	isKnown: (icon: string) => boolean,
): string {
	const candidates = [unitieOption(snapshot, field, value)?.icon, value.trim()];
	return candidates.find((icon) => icon && isKnown(icon)) ?? "map-pin";
}

function unitieOption(snapshot: UnitieSnapshot | undefined, field: string, value: string) {
	const key = unitiePropertyKey(field);
	return key && value ? snapshot?.getOption(key, value) : undefined;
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
