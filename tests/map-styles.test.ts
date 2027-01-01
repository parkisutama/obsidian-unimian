// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2027 Parkis Utama
// @vitest-environment happy-dom

import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";

// Obsidian's own image rules: they collapsed tiles to zero width and rounded their corners.
const OBSIDIAN_RULES =
	".workspace-leaf-content img:not([width]) { max-width: 100%; } img:not(.link-favicon) { border-radius: 8px; }";

describe("map styles", () => {
	afterEach(() => {
		document.head.innerHTML = "";
		document.body.innerHTML = "";
	});

	it("keeps tiles full width and square against Obsidian's image rules", () => {
		// Obsidian's rules come last, so only higher specificity can pass.
		for (const css of [readFileSync("src/styles/views/map.css", "utf8"), OBSIDIAN_RULES]) {
			const style = document.head.appendChild(document.createElement("style"));
			style.textContent = css;
		}
		document.body.innerHTML =
			'<div class="workspace-leaf-content"><div class="unimian-map"><div class="unimian-map-canvas"><img class="leaflet-tile"></div></div></div>';
		const tile = document.querySelector("img") as HTMLImageElement;

		expect(getComputedStyle(tile).maxWidth).toBe("none");
		expect(getComputedStyle(tile).borderRadius).toBe("0px");
	});
});
