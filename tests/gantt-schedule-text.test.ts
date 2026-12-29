// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Parkis Utama

import { expect, it } from "vitest";
import { scheduleText } from "../src/views/gantt/scheduleText";

it.each([false, true])("uses English performance labels with locale flag %s", (indonesian) => {
	const { health } = scheduleText(indonesian);
	const red = { state: "delayed", signal: "red", unit: "day" } as const;
	const amber = { state: "at-risk", signal: "amber", unit: "day" } as const;
	expect(health({ ...red, finishVariance: 2 })).toBe("Late finish");
	expect(health(red)).toBe("Baseline finish passed, finish unconfirmed");
	expect(health({ ...amber, forecastVariance: 2 })).toBe("Forecast finish after baseline");
	expect(health(amber)).toBe("Late start");
});

it("formats date variance in the selected locale", () => {
	expect(scheduleText(false).variance(2, "day")).toBe("+2d");
	expect(scheduleText(true).variance(-2, "day")).toBe("−2 hari");
	expect(scheduleText(false).variance(1, "minute")).toBe("+1 min");
});
