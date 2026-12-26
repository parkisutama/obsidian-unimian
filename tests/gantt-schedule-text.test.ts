// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Parkis Utama

import { expect, it } from "vitest";
import { scheduleText } from "../src/views/gantt/scheduleText";

it("covers every health label in both languages", () => {
	expect(scheduleText(false).health).toEqual({
		unknown: "Cannot assess",
		deadline: "Deadline",
		"no-baseline": "No baseline",
		delayed: "Delayed",
		recovered: "Recovered",
		ahead: "Ahead",
		"on-schedule": "On schedule",
		"at-risk": "At risk",
		"in-progress": "In progress",
		awaiting: "Awaiting confirmation",
		upcoming: "Upcoming",
	});
	expect(scheduleText(true).health).toEqual({
		unknown: "Tidak dapat dinilai",
		deadline: "Tenggat",
		"no-baseline": "Tanpa baseline",
		delayed: "Terlambat",
		recovered: "Terkejar",
		ahead: "Lebih cepat",
		"on-schedule": "Tepat waktu",
		"at-risk": "Berisiko",
		"in-progress": "Berjalan",
		awaiting: "Menunggu konfirmasi",
		upcoming: "Akan datang",
	});
	expect(scheduleText(false).variance(2, "day")).toBe("+2d");
	expect(scheduleText(true).variance(-2, "day")).toBe("−2 hari");
	expect(scheduleText(false).variance(1, "minute")).toBe("+1 min");
});
