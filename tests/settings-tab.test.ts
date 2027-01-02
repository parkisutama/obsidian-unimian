// @vitest-environment happy-dom
// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Parkis Utama

import type { App, SettingDefinitionPage } from "obsidian";
import { describe, expect, it, vi } from "vitest";
import type UnimianPlugin from "../src/main";
import { UnimianSettingTab } from "../src/settings/SettingsTab";
import { DEFAULT_SETTINGS } from "../src/types/settings";

function createTab() {
	const settings = structuredClone(DEFAULT_SETTINGS);
	const plugin = {
		settings,
		saveSettings: vi.fn(async () => {}),
	} as unknown as UnimianPlugin;
	const tab = new UnimianSettingTab({} as App, plugin);
	return { tab, plugin, settings };
}

function controlKeys(page: SettingDefinitionPage): string[] {
	return (page.items ?? [])
		.map((item) => ("control" in item && item.control ? item.control.key : null))
		.filter((key): key is string => key !== null);
}

describe("UnimianSettingTab.getSettingDefinitions", () => {
	it("declares the General and Gantt pages with the expected controls", () => {
		const { tab } = createTab();
		const [general, gantt] = tab.getSettingDefinitions() as [
			SettingDefinitionPage,
			SettingDefinitionPage,
		];

		expect(general.type).toBe("page");
		expect(general.name).toBe("General");
		expect(controlKeys(general)).toEqual([
			"openNotesInPreview",
			"calendarDefaults.weekStartsOn",
			"calendarDefaults.fontSize",
		]);

		expect(gantt.type).toBe("page");
		expect(gantt.name).toBe("Gantt");
	});

	it("reads a value through a dotted key", () => {
		const { tab } = createTab();
		expect(tab.getControlValue("openNotesInPreview")).toBe(DEFAULT_SETTINGS.openNotesInPreview);
		expect(tab.getControlValue("calendarDefaults.weekStartsOn")).toBe(
			DEFAULT_SETTINGS.calendarDefaults.weekStartsOn,
		);
	});

	it("writes a nested value and persists the settings", async () => {
		const { tab, plugin, settings } = createTab();
		await tab.setControlValue("calendarDefaults.fontSize", 16);
		expect(settings.calendarDefaults.fontSize).toBe(16);
		expect(plugin.saveSettings).toHaveBeenCalledTimes(1);
	});

	it("leaves sibling keys intact when writing a nested value", async () => {
		const { tab, settings } = createTab();
		const originalFontSize = settings.calendarDefaults.fontSize;
		await tab.setControlValue("calendarDefaults.weekStartsOn", "sunday");
		expect(settings.calendarDefaults.weekStartsOn).toBe("sunday");
		expect(settings.calendarDefaults.fontSize).toBe(originalFontSize);
	});
});
