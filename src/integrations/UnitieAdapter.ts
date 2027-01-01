// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2027 Parkis Utama

import type { App } from "obsidian";
import { isSafeColor } from "../platform/colors/ColorResolver";

interface UnitieOption {
	readonly id: string;
	readonly value: string;
	readonly label?: string;
	readonly color?: string;
	readonly icon?: string;
	readonly description?: string;
	readonly guidance?: string;
	readonly archived?: boolean;
}

export interface UnitieSnapshot {
	getOptions(key: string): readonly UnitieOption[];
	getOption(key: string, value: string): UnitieOption | undefined;
}

interface UnitieApi {
	readonly version: 1;
	getSnapshot(): Promise<UnitieSnapshot | undefined>;
	subscribe(listener: () => void): () => void;
}

const LIFECYCLE_EVENT = "unitie:metadata-api-changed";

function resolveApi(app: App): UnitieApi | undefined {
	const registry = (
		app as App & { plugins?: { getPlugin?(id: string): { api?: Partial<UnitieApi> } } }
	).plugins;
	const api = registry?.getPlugin?.("unitie")?.api;
	return api?.version === 1 &&
		typeof api.getSnapshot === "function" &&
		typeof api.subscribe === "function"
		? (api as UnitieApi)
		: undefined;
}

/** Observes the optional plugin and keeps only the latest read for this view. */
export function watchUnitie(
	app: App,
	publish: (snapshot: UnitieSnapshot | undefined) => void,
): () => void {
	let api: UnitieApi | undefined;
	let unsubscribe: (() => void) | undefined;
	let revision = 0;
	let stopped = false;

	async function refresh(): Promise<void> {
		const request = ++revision;
		let next: UnitieSnapshot | undefined;
		try {
			next = await api?.getSnapshot();
		} catch {
			next = undefined;
		}
		if (stopped || request !== revision) return;
		publish(next);
	}

	function connect(): void {
		const next = resolveApi(app);
		if (api === next) return;
		unsubscribe?.();
		api = next;
		unsubscribe = api?.subscribe(() => void refresh());
		void refresh();
	}

	// Obsidian's typed Workspace events omit custom plugin events.
	const workspace = app.workspace as unknown as {
		on?(name: string, listener: () => void): ReturnType<App["workspace"]["on"]>;
		offref?: App["workspace"]["offref"];
	};
	const lifecycle = workspace?.on?.(LIFECYCLE_EVENT, connect);
	connect();

	return () => {
		stopped = true;
		if (lifecycle) workspace.offref?.(lifecycle);
		unsubscribe?.();
	};
}

export function unitiePropertyKey(field: string): string | undefined {
	if (field.startsWith("file.") || field.startsWith("formula.")) return undefined;
	return field.replace(/^note\./, "") || undefined;
}

export function unitieColumnOrder(
	snapshot: UnitieSnapshot | undefined,
	field: string,
	actual: Iterable<string>,
	showEmpty: boolean,
): string[] {
	const keys = [...actual];
	const property = unitiePropertyKey(field);
	if (!snapshot || !property) return keys.sort();

	const matching = new Map<string, string[]>();
	for (const value of keys.sort()) {
		const option = snapshot.getOption(property, value);
		if (!option) continue;
		const matches = matching.get(option.id) ?? [];
		matches.push(value);
		matching.set(option.id, matches);
	}

	const ordered = new Set<string>();
	for (const option of snapshot.getOptions(property)) {
		for (const key of matching.get(option.id) ?? []) ordered.add(key);
		if (showEmpty && !option.archived && !matching.has(option.id)) ordered.add(option.value);
	}
	for (const key of keys) ordered.add(key);
	return [...ordered];
}

export function unitieAppearanceColor(color: string | undefined, doc: Document): string | null {
	if (!color) return null;
	if (isSafeColor(color)) return color.trim();
	if (color === "accent") return "var(--interactive-accent)";
	if (/^(red|orange|yellow|green|cyan|blue|purple|pink)$/.test(color)) {
		const variable = `--color-${color}`;
		const resolved = doc.defaultView?.getComputedStyle(doc.body).getPropertyValue(variable).trim();
		return resolved ? `var(${variable})` : null;
	}
	return null;
}

export function resolveUnitieColor(
	snapshot: UnitieSnapshot | undefined,
	doc: Document,
	field: string,
	value: string,
	alpha = 1,
): string | null {
	const key = unitiePropertyKey(field);
	const color = key ? snapshot?.getOption(key, value)?.color : undefined;
	const token = unitieAppearanceColor(color, doc);
	if (!token) return null;
	const concrete = token.startsWith("var(")
		? doc.defaultView?.getComputedStyle(doc.body).getPropertyValue(token.slice(4, -1)).trim()
		: token;
	if (!concrete || !isSafeColor(concrete)) return null;
	if (alpha === 1) return concrete;
	const hex = concrete.startsWith("#") ? concrete.slice(1) : "";
	if (hex) {
		const full = hex.length === 3 ? Array.from(hex, (c) => c + c).join("") : hex;
		return `rgba(${[0, 2, 4].map((i) => Number.parseInt(full.slice(i, i + 2), 16)).join(", ")}, ${alpha})`;
	}
	return concrete.replace(/^(rgb|hsl)\(([^)]+)\)$/, `$1a($2, ${alpha})`);
}
