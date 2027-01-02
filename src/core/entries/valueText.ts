// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Parkis Utama

import type { NormalizedValue } from "./NormalizedValue";

/**
 * Renders any `NormalizedValue` as a single display string, or `null` for a missing/empty
 * result. Shared by any consumer that needs a plain-text rendering of a normalized value
 * (Timeline's title/group/color mapping, Card Core's title/subtitle/tag/property mapping) so
 * the same value always displays the same way everywhere.
 */
export function valueText(value: NormalizedValue | undefined): string | null {
	if (!value || value.kind === "missing") return null;
	switch (value.kind) {
		case "text":
		case "date":
			return value.value;
		case "number":
		case "boolean":
			return String(value.value);
		case "link":
			return value.display || value.target;
		case "file":
			return value.path;
		case "list": {
			const text = value.items
				.map(valueText)
				.filter((item): item is string => item != null)
				.join(", ");
			return text || null;
		}
		case "unsupported":
			return unsupportedText(value.raw);
	}
}

/**
 * Text of a raw value no normalized kind covers, such as a Bases duration. `null` when it cannot
 * describe itself: one unreadable property must not stop a view from rendering.
 */
export function unsupportedText(raw: unknown): string | null {
	if (raw == null) return null;
	try {
		const text = String(raw);
		return text.startsWith("[object ") ? null : text;
	} catch {
		return null;
	}
}
