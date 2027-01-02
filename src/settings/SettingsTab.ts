// SPDX-License-Identifier: GPL-3.0-only
// Portions adapted from Planner (https://github.com/SawyerRensel/Planner): src/settings/SettingsTab.ts
// Copyright (C) 2025 Sawyer Rensel
// Modifications Copyright (C) 2026 Parkis Utama

import { type App, PluginSettingTab, type SettingDefinitionItem } from "obsidian";
import type UnimianPlugin from "../main";

/** Reads the value at a dotted key path (e.g. `calendarDefaults.weekStartsOn`). */
function getAtPath(root: unknown, path: string): unknown {
	let cursor: unknown = root;
	for (const segment of path.split(".")) {
		if (cursor == null || typeof cursor !== "object") return undefined;
		cursor = (cursor as Record<string, unknown>)[segment];
	}
	return cursor;
}

/** Writes a value at a dotted key path, creating intermediate objects as needed. */
function setAtPath(root: Record<string, unknown>, path: string, value: unknown): void {
	const segments = path.split(".");
	let cursor = root;
	for (let i = 0; i < segments.length; i++) {
		const segment = segments[i];
		if (segment === undefined) continue;
		if (i === segments.length - 1) {
			cursor[segment] = value;
			return;
		}
		const next = cursor[segment];
		if (next != null && typeof next === "object") {
			cursor = next as Record<string, unknown>;
		} else {
			cursor[segment] = {};
			cursor = cursor[segment] as Record<string, unknown>;
		}
	}
}

/**
 * Obsidian settings tab. Rendered declaratively through `getSettingDefinitions()`
 * (Obsidian 1.13+) so every setting is searchable and grouped into "General" and
 * "Gantt" pages.
 */
export class UnimianSettingTab extends PluginSettingTab {
	plugin: UnimianPlugin;

	constructor(app: App, plugin: UnimianPlugin) {
		super(app, plugin);
		this.plugin = plugin;
	}

	getSettingDefinitions(): SettingDefinitionItem[] {
		return [
			{
				type: "page",
				name: "General",
				items: [
					{ name: "Clicking a card" },
					{
						name: "Open notes in a quick preview",
						desc:
							"Clicking a card or item opens the note for editing in a popup (with a read-only " +
							"preview as a fallback), plus its backlinks, instead of a workspace pane. Ctrl/Cmd-click " +
							"(or any other pane-opening modifier) always opens the file directly, popup or not.",
						control: { type: "toggle", key: "openNotesInPreview" },
					},
					{ name: "Calendar view defaults" },
					{
						name: "Week starts on",
						desc: "First day of the week in the calendar",
						control: {
							type: "dropdown",
							key: "calendarDefaults.weekStartsOn",
							options: {
								monday: "Monday",
								tuesday: "Tuesday",
								wednesday: "Wednesday",
								thursday: "Thursday",
								friday: "Friday",
								saturday: "Saturday",
								sunday: "Sunday",
							},
						},
					},
					{
						name: "Font size",
						desc: "Font size for calendar events",
						control: {
							type: "slider",
							key: "calendarDefaults.fontSize",
							min: 6,
							max: 18,
							step: 1,
							displayFormat: (value) => `${value}px`,
						},
					},
				],
			},
			{
				type: "page",
				name: "Gantt",
				items: [
					{
						name: "Color configuration",
						desc:
							"Bar colors for the Gantt view follow the same value styles as other views. " +
							'Configure per-value colors in your data.json under "valueStyles", or install ' +
							"Unitie to configure property colors in your dictionary.",
					},
				],
			},
		];
	}

	getControlValue(key: string): unknown {
		return getAtPath(this.plugin.settings, key);
	}

	async setControlValue(key: string, value: unknown): Promise<void> {
		setAtPath(this.plugin.settings as unknown as Record<string, unknown>, key, value);
		await this.plugin.saveSettings();
	}
}
