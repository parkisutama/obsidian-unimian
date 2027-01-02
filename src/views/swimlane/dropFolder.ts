// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Parkis Utama

/** Where a card dropped on a folder group belongs. `move` carries the vault path, "" for the root. */
export type DropFolder =
	| { kind: "stay" }
	| { kind: "move"; path: string }
	| { kind: "missing" }
	| { kind: "ambiguous" };

const folderLabel = (path: string): string => path.split("/").pop() || "Root";

/**
 * Columns and swimlanes show only a folder's name, so several folders can share one label. A note
 * already in one of them stays there; otherwise the target must be the only folder with that name.
 */
export function resolveDropFolder(
	folderPaths: readonly string[],
	currentFolder: string,
	name: string,
): DropFolder {
	if (folderLabel(currentFolder) === name) return { kind: "stay" };
	const paths = new Set(["", ...folderPaths.map((path) => (path === "/" ? "" : path))]);
	const matches = [...paths].filter((path) => folderLabel(path) === name);
	const [path] = matches;
	if (path === undefined) return { kind: "missing" };
	return matches.length > 1 ? { kind: "ambiguous" } : { kind: "move", path };
}
