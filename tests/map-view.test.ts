// @vitest-environment happy-dom
// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2027 Parkis Utama

import { expect, it, vi } from "vitest";
import { mapDescriptor } from "../src/views/map";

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
	const view = mapDescriptor.factory(controller as never, root);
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
	const view = mapDescriptor.factory(controller as never, root);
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
	const view = mapDescriptor.factory(controller as never, root);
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
