// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2027 Parkis Utama

import type * as Leaflet from "leaflet";
import {
	BasesView,
	getIcon,
	ListValue,
	Menu,
	NullValue,
	type QueryController,
	setIcon,
	type Value,
} from "obsidian";
import { type UnitieSnapshot, watchUnitie } from "../../integrations/UnitieAdapter";
import { ViewConfigReader } from "../../platform/bases/ViewConfigReader";
import { ViewRuntime } from "../../platform/dom/ViewRuntime";
import { openPath } from "../../platform/navigation/NavigationService";
import type { UnimianSettings } from "../../types/settings";
import { showOpenFileMenu } from "../../utils/openFile";
import type { ViewDescriptor } from "../../viewRegistry";
import { appearance, type Coordinates, coordinates, groupPoints, markerIcon } from "./model";

const VIEW_ID = "unimian-map";

type ValueStyles = () => UnimianSettings["valueStyles"];

export function createMapDescriptor(valueStyles: ValueStyles): ViewDescriptor {
	return {
		id: VIEW_ID,
		name: "Map",
		icon: "map",
		factory: (controller, container) => new MapView(controller, container, valueStyles),
		options: () => [
			{
				type: "property",
				key: "coordinates",
				displayName: "Coordinates",
				placeholder: "Latitude, longitude",
			},
			{
				type: "group",
				displayName: "Markers",
				items: [
					{
						type: "property",
						key: "colorBy",
						displayName: "Color property",
						placeholder: "Unitie property",
					},
					{
						type: "property",
						key: "iconBy",
						displayName: "Icon property",
						placeholder: "Icon name, for example coffee",
					},
					{
						type: "slider",
						key: "cellSize",
						displayName: "Group markers by cell size (px)",
						min: 0,
						max: 100,
						step: 10,
						default: 40,
					},
				],
			},
			{
				type: "toggle",
				key: "tiles",
				displayName: "Load OpenStreetMap tiles online",
				default: false,
			},
		],
	};
}

interface LocationNote {
	path: string;
	name: string;
	position: Coordinates;
	colorValue: string;
	iconValue: string;
}
/** A missing property arrives as `NullValue`, whose text is "null". */
function strings(value: Value | null): string[] {
	if (!value || value instanceof NullValue) return [];
	if (!(value instanceof ListValue)) return [value.toString()];
	return Array.from({ length: value.length() }, (_, index) => value.get(index)).flatMap((item) =>
		!item || item instanceof NullValue ? [] : [item.toString()],
	);
}

const isKnownIcon = (icon: string) => getIcon(icon) !== null;

class MapView extends BasesView {
	type = VIEW_ID;
	private readonly runtime: ViewRuntime;
	private readonly canvas: HTMLElement;
	private readonly status: HTMLElement;
	private lib?: typeof Leaflet;
	private map?: Leaflet.Map;
	private markers?: Leaflet.LayerGroup;
	private tiles?: Leaflet.TileLayer;
	private snapshot?: UnitieSnapshot;
	private items: LocationNote[] = [];
	private colorField = "";
	private iconField = "";
	private size = 40;
	private pendingFit = false;
	private previous = "";
	private menu?: Menu;
	constructor(
		controller: QueryController,
		private readonly root: HTMLElement,
		private readonly valueStyles: ValueStyles,
	) {
		super(controller);
		this.runtime = new ViewRuntime(root);
		root.addClass("unimian-map");
		this.canvas = root.createDiv({ cls: "unimian-map-canvas" });
		const bar = root.createDiv({ cls: "unimian-map-bar" });
		this.status = bar.createSpan();
		const fit = bar.createEl("button", { text: "Fit markers" });
		this.runtime.addEventListener(fit, "click", () => this.fit());
	}
	onload() {
		this.runtime.add(
			watchUnitie(this.app, (snapshot) => {
				this.snapshot = snapshot;
				this.draw();
			}),
		);
		void this.mount().catch(() => {
			if (!this.runtime.isDisposed)
				this.status.textContent = "Could not initialize the map. Reopen the view to retry.";
		});
	}
	private async mount() {
		const lib = await import("leaflet");
		if (this.runtime.isDisposed) return;
		this.lib = lib;
		const popout = this.runtime.doc !== globalThis.document;
		const map = lib
			.map(this.canvas, {
				zoomAnimation: false,
				markerZoomAnimation: false,
				fadeAnimation: false,
				trackResize: false,
				dragging: !popout,
				boxZoom: !popout,
				minZoom: 0,
				maxZoom: 19,
			})
			.setView([0, 0], 2);
		this.map = map;
		if (popout) this.bindPopoutPan(map);
		this.markers = lib.layerGroup().addTo(map);
		map.on("zoomend", () => this.draw());
		const observer = new (this.runtime.win as Window & typeof globalThis).ResizeObserver(() => {
			map.invalidateSize({ animate: false });
			if (this.pendingFit) this.fit();
		});
		observer.observe(this.canvas);
		this.runtime.add(() => observer.disconnect());
		this.onDataUpdated();
	}
	// Leaflet binds drag movement to the main document, outside the popout.
	private bindPopoutPan(map: Leaflet.Map) {
		let drag: PointerEvent | undefined;
		this.runtime.addEventListener(this.canvas, "pointerdown", (event) => {
			const pointer = event as PointerEvent;
			if (
				!pointer.isPrimary ||
				pointer.button !== 0 ||
				(pointer.target as Element).closest(".leaflet-control, .leaflet-marker-icon")
			)
				return;
			this.canvas.setPointerCapture(pointer.pointerId);
			drag = pointer;
		});
		this.runtime.addEventListener(this.canvas, "pointermove", (event) => {
			const pointer = event as PointerEvent;
			if (!drag || drag.pointerId !== pointer.pointerId) return;
			map.panBy([drag.clientX - pointer.clientX, drag.clientY - pointer.clientY], {
				animate: false,
			});
			drag = pointer;
		});
		for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) {
			this.runtime.addEventListener(this.canvas, type, (event) => {
				if (drag?.pointerId === (event as PointerEvent).pointerId) drag = undefined;
			});
		}
	}
	onDataUpdated() {
		if (!this.map || !this.lib || !this.data?.groupedData) return;
		const config = new ViewConfigReader(this.config);
		const field = config.getPropertyId("coordinates");
		const colorBy = config.getPropertyId("colorBy");
		const iconBy = config.getPropertyId("iconBy");
		// Bases saved before the two options used one property for both.
		const legacy = colorBy || iconBy ? null : config.getPropertyId("styleBy");
		const colorField = colorBy ?? legacy;
		const iconField = iconBy ?? legacy;
		this.colorField = colorField ?? "";
		this.iconField = iconField ?? "";
		this.size = Math.max(0, Math.min(100, config.getNumber("cellSize", 40)));
		const online = config.getBoolean("tiles", false);
		if (online && !this.tiles) {
			this.tiles = this.lib
				.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
					maxZoom: 19,
					attribution:
						'&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>',
				})
				.addTo(this.map);
		} else if (!online && this.tiles) {
			this.tiles.remove();
			this.tiles = undefined;
		}
		this.items = [];
		let skipped = 0;
		if (field)
			for (const group of this.data.groupedData) {
				for (const entry of group.entries) {
					const raw = entry.getValue(field);
					const position = coordinates(
						raw instanceof ListValue ? strings(raw) : (raw?.toString() ?? ""),
					);
					if (!position) {
						skipped++;
						continue;
					}
					this.items.push({
						path: entry.file.path,
						name: entry.file.basename,
						position,
						colorValue: colorField ? (strings(entry.getValue(colorField))[0] ?? "") : "",
						iconValue: iconField ? (strings(entry.getValue(iconField))[0] ?? "") : "",
					});
				}
			}
		this.status.textContent = field
			? `${this.items.length} mapped · ${skipped} skipped${online ? "" : " · Tiles off"}`
			: "Choose a coordinates property in view settings.";
		const signature = JSON.stringify(this.items.map((item) => item.position));
		if (this.previous !== signature) {
			this.previous = signature;
			this.fit();
		}
		this.draw();
	}
	private fit() {
		this.pendingFit =
			this.items.length > 0 && (!this.canvas.clientWidth || !this.canvas.clientHeight);
		if (this.items.length && !this.pendingFit)
			this.map?.fitBounds(
				this.items.map((item) => item.position),
				{ padding: [32, 32], maxZoom: 15 },
			);
	}
	private colorLook({ colorValue }: LocationNote) {
		return appearance(
			this.snapshot,
			this.runtime.doc,
			this.colorField,
			colorValue,
			this.valueStyles()[this.colorField]?.[colorValue]?.color,
		);
	}
	private look(item: LocationNote) {
		return {
			...this.colorLook(item),
			icon: markerIcon(this.snapshot, this.iconField, item.iconValue, isKnownIcon),
		};
	}
	private showNotes(group: LocationNote[], marker: Leaflet.Marker, choose: (path: string) => void) {
		const rect = marker.getElement()?.getBoundingClientRect();
		if (!rect) return;
		this.menu?.hide();
		const menu = new Menu();
		this.menu = menu;
		for (const item of group) {
			const option = this.look(item);
			menu.addItem((row) =>
				row
					.setTitle([item.path, option.label].filter(Boolean).join(" · "))
					.setIcon(option.icon)
					.onClick(() => choose(item.path)),
			);
		}
		menu.showAtPosition({ x: rect.left, y: rect.bottom }, this.runtime.doc);
	}
	private draw() {
		const { map, lib, markers } = this;
		if (!map || !lib || !markers) return;
		this.menu?.hide();
		markers.clearLayers();
		for (const group of groupPoints(this.items, (item) => map.project(item.position), this.size)) {
			const first = group[0];
			if (!first) continue;
			const visual = this.look(first);
			const cluster = group.length > 1;
			const title = cluster
				? `${group.length} notes`
				: [first.name, visual.label, visual.description].filter(Boolean).join(" · ");
			const content = this.runtime.doc.createElement("span");
			const sharedColor = group.every(
				(item, index) => index === 0 || this.colorLook(item).color === visual.color,
			);
			if (sharedColor) content.style.setProperty("--unimian-marker", visual.color);
			if (cluster) content.textContent = String(group.length);
			else setIcon(content, visual.icon);
			const marker = lib
				.marker(first.position, {
					title,
					icon: lib.divIcon({ className: "unimian-map-pin", html: false, iconSize: [32, 32] }),
				})
				.addTo(markers);
			marker.getElement()?.append(content);
			marker.getElement()?.setAttribute("aria-label", title);
			marker.on("click", () => {
				if (cluster) this.showNotes(group, marker, (path) => openPath(this.app, path));
				else openPath(this.app, first.path);
			});
			marker.on("contextmenu", ({ originalEvent }: Leaflet.LeafletMouseEvent) => {
				const open = (path: string) => showOpenFileMenu(this.app, path, originalEvent);
				if (!cluster) {
					open(first.path);
					return;
				}
				originalEvent.preventDefault();
				this.showNotes(group, marker, open);
			});
		}
	}
	onunload() {
		this.runtime.dispose();
		this.menu?.hide();
		this.map?.remove();
		this.root.replaceChildren();
		this.root.removeClass("unimian-map");
	}
}
