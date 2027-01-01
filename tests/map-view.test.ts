// @vitest-environment happy-dom
// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2027 Parkis Utama

import { expect, it, vi } from "vitest";
import { createMapDescriptor } from "../src/views/map";
import { NullValue } from "./fixtures/obsidian";

it("mounts Leaflet offline, updates the marker on Unitie changes and releases the view", async () => {
	const root = document.body.appendChild(document.createElement("div"));
	const release = vi.fn();
	let notify = () => {};
	let label = "Park";
	const api = {
		version: 1,
		subscribe: (fn: () => void) => {
			notify = fn;
			return release;
		},
		getSnapshot: async () => ({ getOption: () => ({ label, color: "#123456", icon: "trees" }) }),
	};
	const entry = {
		file: { path: "A.md", basename: "A" },
		getValue: (key: string) => (key === "note.coordinates" ? "0,0" : "park"),
	};
	const controller = {
		app: { plugins: { getPlugin: () => ({ api }) }, workspace: {} },
		config: { getAsPropertyId: (key: string) => "note." + key, get: () => undefined },
		data: { groupedData: [{ entries: [entry] }] },
	};
	const view = createMapDescriptor(() => ({})).factory(controller as never, root);
	view.onload();
	try {
		const marker = () => root.querySelector(".unimian-map-pin");
		await vi.waitFor(() => expect(marker()?.getAttribute("aria-label")).toContain("Park"));
		expect(root.querySelector(".leaflet-tile")).toBeNull();
		label = "Garden";
		notify();
		await vi.waitFor(() => expect(marker()?.getAttribute("aria-label")).toContain("Garden"));
		controller.data.groupedData = [];
		view.onDataUpdated();
		expect(marker()).toBeNull();
	} finally {
		view.onunload();
		root.remove();
	}
	expect(release).toHaveBeenCalledOnce();
	expect(root.childElementCount).toBe(0);
});

it("colors coincident notes only while their resolved Unitie colors agree", async () => {
	const root = document.body.appendChild(document.createElement("div"));
	let notify = () => {};
	let lakeColor = "#123456";
	const api = {
		version: 1,
		subscribe: (fn: () => void) => {
			notify = fn;
			return () => {};
		},
		getSnapshot: async () => ({
			getOption: (_key: string, value: string) => ({
				color: value === "lake" ? lakeColor : "#123456",
			}),
		}),
	};
	const entries = ["park", "lake"].map((name) => ({
		file: { path: `${name}.md`, basename: name },
		getValue: (key: string) => (key === "note.coordinates" ? "0,0" : name),
	}));
	const controller = {
		app: { plugins: { getPlugin: () => ({ api }) }, workspace: {} },
		config: { getAsPropertyId: (key: string) => `note.${key}`, get: () => undefined },
		data: { groupedData: [{ entries }] },
	};
	const view = createMapDescriptor(() => ({})).factory(controller as never, root);
	view.onload();
	try {
		const cluster = () => root.querySelector<HTMLElement>(".unimian-map-pin > span");
		const color = () => cluster()?.style.getPropertyValue("--unimian-marker");
		await vi.waitFor(() => expect(color()).toBe("#123456"));
		expect(cluster()?.textContent).toBe("2");
		lakeColor = "#654321";
		notify();
		await vi.waitFor(() => expect(color()).toBe(""));
		expect(cluster()?.textContent).toBe("2");
	} finally {
		view.onunload();
		root.remove();
	}
});

function viewportFixture() {
	const root = document.body.appendChild(document.createElement("div"));
	const entries = [-170, 170].map((lng) => ({
		file: { path: `${lng}.md`, basename: String(lng) },
		getValue: () => `0,${lng}`,
	}));
	const controller = {
		app: { plugins: {}, workspace: {} },
		config: { getAsPropertyId: () => "note.coordinates", get: () => undefined },
		data: { groupedData: [{ entries }] },
	};
	const view = createMapDescriptor(() => ({})).factory(controller as never, root);
	const canvas = root.querySelector<HTMLElement>(".unimian-map-canvas");
	if (!canvas) throw new Error("Map canvas missing");
	const map = () => (view as unknown as { map: import("leaflet").Map }).map;
	return { root, view, canvas, map };
}

it("fits wide bounds once when a hidden pane opens and preserves subsequent navigation", async () => {
	const { root, view, canvas, map } = viewportFixture();
	let resize = () => {};
	vi.stubGlobal(
		"ResizeObserver",
		class {
			constructor(callback: () => void) {
				resize = callback;
			}
			observe() {}
			disconnect() {}
		},
	);
	let width = 0;
	Object.defineProperties(canvas, {
		clientWidth: { get: () => width },
		clientHeight: { value: 300 },
	});
	try {
		view.onload();
		await vi.waitFor(() => expect(map()).toBeDefined());
		expect(map().getZoom()).toBe(2);
		width = 375;
		resize();
		expect(map().getZoom()).toBe(0);
		expect(
			map()
				.getBounds()
				.contains([
					[0, -170],
					[0, 170],
				]),
		).toBe(true);
		map().setView([10, 30], 5, { animate: false });
		width = 600;
		resize();
		expect(map().getZoom()).toBe(5);
		expect(map().getCenter().lng).toBeCloseTo(30, 1);
	} finally {
		view.onunload();
		root.remove();
		vi.unstubAllGlobals();
	}
});

it("pans with captured pointer events in a foreign document", async () => {
	const { root, view, canvas, map } = viewportFixture();
	document.implementation.createHTMLDocument().body.appendChild(root);
	canvas.setPointerCapture = vi.fn();
	const pointer = (type: string, clientX: number) =>
		canvas.dispatchEvent(new PointerEvent(type, { pointerId: 1, clientX, isPrimary: true }));
	try {
		view.onload();
		await vi.waitFor(() => expect(map()).toBeDefined());
		expect(map().dragging.enabled()).toBe(false);
		const pan = vi.spyOn(map(), "panBy");
		pointer("pointerdown", 30);
		expect(canvas.setPointerCapture).toHaveBeenCalledWith(1);
		pointer("pointermove", 10);
		expect(pan).toHaveBeenCalledWith([20, 0], { animate: false });
		pointer("pointercancel", 10);
		pointer("pointermove", 5);
		expect(pan).toHaveBeenCalledTimes(1);
	} finally {
		view.onunload();
		root.remove();
	}
});

type Option = { color?: string; icon?: string };

async function expectMarker(
	keys: Record<string, string>,
	note: Record<string, unknown>,
	expected: { color: string; icon: string; title?: string },
	{
		option,
		valueStyles = {},
	}: {
		option?: (value: string) => Option | undefined;
		valueStyles?: Record<string, Record<string, { color: string }>>;
	} = {},
) {
	const root = document.body.appendChild(document.createElement("div"));
	const api = {
		version: 1,
		subscribe: () => () => {},
		getSnapshot: async () => ({ getOption: (_key: string, value: string) => option?.(value) }),
	};
	const entry = {
		file: { path: "Cafe.md", basename: "Cafe" },
		getValue: (key: string) =>
			key === "note.coordinates" ? "0,0" : (note[key.slice("note.".length)] ?? null),
	};
	const configured: Record<string, string> = { coordinates: "coordinates", ...keys };
	const controller = {
		app: { plugins: option ? { getPlugin: () => ({ api }) } : {}, workspace: {} },
		config: {
			getAsPropertyId: (key: string) => (configured[key] ? `note.${configured[key]}` : null),
			get: () => undefined,
		},
		data: { groupedData: [{ entries: [entry] }] },
	};
	const view = createMapDescriptor(() => valueStyles).factory(controller as never, root);
	view.onload();
	try {
		await vi.waitFor(() => {
			const marker = root.querySelector(".unimian-map-pin");
			const content = marker?.querySelector<HTMLElement>(":scope > span");
			expect(content?.style.getPropertyValue("--unimian-marker")).toBe(expected.color);
			expect(content?.querySelector("svg")?.getAttribute("data-icon")).toBe(expected.icon);
			if (expected.title) expect(marker?.getAttribute("aria-label")).toBe(expected.title);
		});
	} finally {
		view.onunload();
		root.remove();
	}
}

it("takes color and icon from separate properties", async () => {
	await expectMarker(
		{ colorBy: "status", iconBy: "icon" },
		{ status: "todo", icon: "coffee" },
		{ color: "#123456", icon: "coffee" },
		{ option: (value) => (value === "todo" ? { color: "#123456" } : undefined) },
	);
});

it("keeps a saved style property working for color and icon", async () => {
	await expectMarker(
		{ styleBy: "kind" },
		{ kind: "park" },
		{ color: "#123456", icon: "trees" },
		{ option: () => ({ color: "#123456", icon: "trees" }) },
	);
});

it("ignores the saved style property once a new option is set", async () => {
	await expectMarker(
		{ styleBy: "kind", iconBy: "icon" },
		{ kind: "park", icon: "coffee" },
		{ color: "var(--interactive-accent)", icon: "coffee" },
	);
});

it("treats a missing property as no value", async () => {
	await expectMarker(
		{ colorBy: "status", iconBy: "icon" },
		{ status: new NullValue(), icon: new NullValue() },
		{ color: "var(--interactive-accent)", icon: "map-pin", title: "Cafe" },
	);
});

it("shows a pin for an icon Obsidian does not know", async () => {
	await expectMarker(
		{ iconBy: "icon" },
		{ icon: "unknown-thing" },
		{ color: "var(--interactive-accent)", icon: "map-pin" },
	);
});

it("colors from value styles keyed by the full property id", async () => {
	await expectMarker(
		{ colorBy: "status" },
		{ status: "todo" },
		{ color: "#111111", icon: "map-pin" },
		{ valueStyles: { "note.status": { todo: { color: "#111111" } } } },
	);
});
