// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Parkis Utama

/**
 * Popout-safe window/document helpers (T008, spec §7.4).
 *
 * A view mounted in an Obsidian popout window lives in a different `Document`/`Window` than
 * the main app. Observer and animation-frame constructors must come from the element's own
 * `ownerDocument`/`defaultView`, not the bare global `document`/`window`, or they silently
 * attach to the wrong window.
 */

/** The `Document` that owns `node`. Only a document has no owner, and then it is the answer itself. */
export function ownerDocument(node: Node): Document {
	return node.ownerDocument ?? (node as Document);
}

/** The `Window` that owns `node`'s document, falling back to the global window. */
export function ownerWindow(node: Node): Window {
	return ownerDocument(node).defaultView ?? window;
}

/** The element an event started on, or `null` when it started on something else, such as a window. */
export function eventElement(event: Event): HTMLElement | null {
	const target = event.target as Partial<HTMLElement> | null;
	return target?.instanceOf?.(Element) ? (target as HTMLElement) : null;
}
