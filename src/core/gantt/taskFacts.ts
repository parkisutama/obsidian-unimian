// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Parkis Utama

export type MissingReason = "hidden" | "unscheduled" | "unresolved";

export interface MissingPredecessor {
	target: string;
	reason: MissingReason;
}

export interface LinkCoverage {
	/** Links whose predecessor is outside the chart, by successor. */
	missing: ReadonlyMap<string, readonly MissingPredecessor[]>;
	/** Undated notes linked from a chart task, by predecessor. */
	undatedSuccessors: ReadonlyMap<string, readonly string[]>;
	/** Undated notes under a phase row, by phase row. */
	undatedChildren: ReadonlyMap<string, readonly string[]>;
}

export interface TaskFacts {
	kind: "work" | "deadline" | "event";
	finished: boolean;
	startObserved: boolean;
	/** Observed actual start, ms. */
	start?: number;
	/** Observed actual finish, otherwise current forecast; exclusive ms. */
	finish?: number;
	/** Specification §5.4; always false without a cutoff. */
	outdated: boolean;
	/** Open, with a malformed actual or forecast date. */
	unreadable: boolean;
}
