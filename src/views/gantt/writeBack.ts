// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Parkis Utama

import type {
	GanttDependencyChange,
	GanttTaskDraft,
	GanttTaskMoveChange,
	Task,
} from "@jaeungkim/gantt-chart";
import { readGanttDate, writeGanttDate } from "../../core/gantt/dates";
import { type DependencyStorage, toGanttWikiLink } from "../../core/gantt/dependencies";
import { diffGanttTasks } from "../../core/gantt/diff";
import {
	createsDependencyCycle,
	editStoredLink,
	type TypedLink,
	withLink,
} from "../../core/gantt/linkEdit";
import {
	buildGanttMutationPlan,
	type GanttMutationPlanOptions,
} from "../../core/gantt/mutationPlan";
import { SYNTHETIC_PHASE_PREFIX } from "../../core/gantt/phases";
import {
	type GanttDependencyPolicy,
	planDependencyShift,
	type ShiftPlan,
	type ViewShiftBlock,
} from "../../core/gantt/shiftPlan";
import type { TaskFacts } from "../../core/gantt/taskFacts";
import type { GrantedMutations } from "../../platform/mutations/grants";
import type { MutationResult } from "../../platform/mutations/types";
import type { GanttScale } from "./options";
import { rollUpPhaseDates } from "./phaseRollup";

export interface StoredPlan {
	start?: string;
	end?: string;
	links: string;
}

interface BaselineValues {
	currentOrder?: ReadonlyMap<string, number | null | undefined>;
	currentDependsOn?: ReadonlyMap<string, unknown>;
	typedLinks?: GanttMutationPlanOptions["typedLinks"];
	stored?: ReadonlyMap<string, StoredPlan>;
}

export interface GanttScheduleGuards {
	/** Actual and forecast property ids this view may write. */
	writable: ReadonlySet<string>;
	/** Milestones whose chart start is temporary (mapping result `fixedStart`). */
	fixedStart: ReadonlySet<string>;
}

export interface GanttWriteBackOptions {
	mutations: GrantedMutations;
	properties: GanttMutationPlanOptions;
	/**
	 * Restores the chart to `tasks` after a failed write. The library ignores a `tasks` prop whose
	 * contents equal the last one it was given, so the host must remount rather than re-pass.
	 */
	revertTasks(tasks: Task[]): void;
	notice(message: string): void;
	createTask?(draft: GanttTaskDraft): Promise<void>;
	dependencyPolicy?: GanttDependencyPolicy;
	writePhaseDates?: boolean;
	scale?: GanttScale;
	/** Applies cascade results without remounting the chart. */
	renderTasks?(tasks: Task[]): void;
	/** Holds Bases re-renders while writes are in flight (see EchoGate). */
	gate?: { begin(): void; end(): void };
	confirmShift?(plan: ShiftPlan, noteCount: number): Promise<"all" | "direct" | "cancel">;
	readStored?(ids: readonly string[]): ReadonlyMap<string, StoredPlan>;
	shiftContext?(): {
		facts: ReadonlyMap<string, TaskFacts>;
		blocked: ReadonlyMap<string, ViewShiftBlock>;
	};
}

function failed(message: string): MutationResult {
	return { ok: false, reason: "error", message };
}

function canonicalDate(
	value: string,
	type: "date" | "datetime",
	boundary: "start" | "end",
): string {
	if (type === "datetime") return writeGanttDate(value, type, boundary) ?? value;
	const stored = writeGanttDate(value, type, boundary);
	return stored ? (readGanttDate(stored, type, boundary) ?? value) : value;
}

function chartTime(value: string): number {
	return Date.parse(
		`${value}${value.includes("T") && !/[zZ]|[+-]\d\d:\d\d$/.test(value) ? "Z" : ""}`,
	);
}

function hasReversedRange(task: Task, endType: "date" | "datetime"): boolean {
	// Date tasks use an exclusive chart end, so equality would persist as an inclusive end one day
	// before the start. Date & time tasks may intentionally be zero-duration milestones.
	const start = chartTime(task.startDate);
	const end = chartTime(task.endDate);
	return (
		Number.isFinite(start) &&
		Number.isFinite(end) &&
		(endType === "date" ? end <= start : end < start)
	);
}

const DAY_MS = 86_400_000;
const FIXED_SNAP_MS: Record<"day" | "week", number> = { day: DAY_MS, week: 7 * DAY_MS };

function isoAt(milliseconds: number): string {
	return new Date(milliseconds).toISOString();
}

function addUtcMonths(milliseconds: number, months: number): number {
	const date = new Date(milliseconds);
	const day = date.getUTCDate();
	date.setUTCDate(1);
	date.setUTCMonth(date.getUTCMonth() + months);
	const lastDay = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
	date.setUTCDate(Math.min(day, lastDay));
	return date.getTime();
}

function snappedBoundary(
	baseline: string,
	proposed: string,
	type: "date" | "datetime",
	scale: GanttScale,
): string {
	const from = chartTime(baseline);
	const to = chartTime(proposed);
	if (!Number.isFinite(from) || !Number.isFinite(to)) return proposed;
	const delta = to - from;
	if (delta === 0) return baseline;
	if (type === "date") return isoAt(from + Math.round(delta / DAY_MS) * DAY_MS);
	if (scale === "day") return proposed;
	if (scale === "week" || scale === "month") {
		const unit = scale === "week" ? FIXED_SNAP_MS.day : FIXED_SNAP_MS.week;
		return isoAt(from + Math.round(delta / unit) * unit);
	}
	const monthsPerStep = scale === "quarter" ? 1 : 3;
	const approximateStep = monthsPerStep * 30.4375 * DAY_MS;
	return isoAt(addUtcMonths(from, Math.round(delta / approximateStep) * monthsPerStep));
}

function snapTask(
	task: Task,
	baseline: Task | undefined,
	types: { start: "date" | "datetime"; end: "date" | "datetime" },
	scale: GanttScale,
): Task {
	if (!baseline) return task;
	const startChanged = task.startDate !== baseline.startDate;
	const endChanged = task.endDate !== baseline.endDate;
	if (!startChanged && !endChanged) return task;
	const startDelta = chartTime(task.startDate) - chartTime(baseline.startDate);
	const endDelta = chartTime(task.endDate) - chartTime(baseline.endDate);
	if (startChanged && endChanged && startDelta === endDelta) {
		const snappedStart = snappedBoundary(baseline.startDate, task.startDate, types.start, scale);
		const snappedDelta = chartTime(snappedStart) - chartTime(baseline.startDate);
		return {
			...task,
			startDate: snappedStart,
			endDate: isoAt(chartTime(baseline.endDate) + snappedDelta),
		};
	}
	return {
		...task,
		startDate: startChanged
			? snappedBoundary(baseline.startDate, task.startDate, types.start, scale)
			: task.startDate,
		endDate: endChanged
			? snappedBoundary(baseline.endDate, task.endDate, types.end, scale)
			: task.endDate,
	};
}

/**
 * Converts controlled chart gestures into the smallest scoped mutation calls. It owns only an
 * immutable task baseline and plain frontmatter values; no live Bases object crosses an update.
 */
export class GanttWriteBack {
	private baseline: Task[];
	private indexed: { source: Task[]; byId: Map<string, Task> } | null = null;
	private properties: GanttMutationPlanOptions;
	private queue: Promise<void> = Promise.resolve();
	private epoch = 0;
	private dependencyPolicy: GanttDependencyPolicy;
	private writePhaseDates: boolean;
	private scale: GanttScale;
	private scheduleGuards: GanttScheduleGuards = {
		writable: new Set<string>(),
		fixedStart: new Set<string>(),
	};
	private pendingDependencyChange = false;
	private readonly pendingExactDateTypes = new Map<
		string,
		Partial<Record<"start" | "end", "date" | "datetime">>
	>();
	private acceptedStored = new Map<string, StoredPlan[]>();
	private disposed = false;
	private openConfirmationCancel: (() => void) | null = null;
	private readonly pendingGestures = new Map<number, number>();

	constructor(
		tasks: Task[],
		private readonly options: GanttWriteBackOptions,
	) {
		this.baseline = tasks;
		this.properties = options.properties;
		this.dependencyPolicy = options.dependencyPolicy ?? "none";
		this.writePhaseDates = options.writePhaseDates ?? false;
		this.scale = options.scale ?? "day";
	}

	get tasks(): Task[] {
		return this.baseline;
	}

	private notify(message: string): void {
		if (!this.disposed) this.options.notice(message);
	}

	/** Id lookup for the current baseline, rebuilt only when the baseline is replaced. */
	private baselineById(): ReadonlyMap<string, Task> {
		if (this.indexed?.source !== this.baseline) {
			this.indexed = {
				source: this.baseline,
				byId: new Map(this.baseline.map((task) => [task.id, task])),
			};
		}
		return this.indexed.byId;
	}

	replaceProperties(properties: GanttMutationPlanOptions): void {
		this.properties = properties;
	}

	replaceScheduleOptions(
		dependencyPolicy: GanttDependencyPolicy,
		writePhaseDates: boolean,
		scale: GanttScale = this.scale,
	): void {
		this.dependencyPolicy = dependencyPolicy;
		this.writePhaseDates = writePhaseDates;
		this.scale = scale;
	}

	replaceScheduleGuards(guards: GanttScheduleGuards): void {
		this.scheduleGuards = {
			writable: new Set(
				[...guards.writable].filter((propertyId) => propertyId.startsWith("note.")),
			),
			fixedStart: new Set(guards.fixedStart),
		};
	}

	replaceBaseline(tasks: Task[], values: BaselineValues = {}): void {
		this.baseline = tasks;
		this.properties = { ...this.properties, ...values };
		this.acceptedStored = values.stored
			? new Map([...values.stored].map(([id, plan]) => [id, [plan]]))
			: new Map(
					[...this.storedFromTasks(tasks, this.properties)].map(([id, plan]) => [id, [plan]]),
				);
	}

	dispose(): void {
		this.disposed = true;
		this.openConfirmationCancel?.();
		this.openConfirmationCancel = null;
	}

	onDependencyCreate(change: GanttDependencyChange): boolean {
		if (change.type === "FS" && this.properties.dependsOn && this.options.mutations.dependency) {
			this.pendingDependencyChange = true;
			return true;
		}
		this.notify("Gantt currently supports finish-to-start dependencies only.");
		return false;
	}

	onDependencyDelete(change: GanttDependencyChange): boolean {
		return this.onDependencyCreate(change);
	}

	/** Writes one typed relation in the same order as chart gestures and other note writes. */
	changeLink(link: TypedLink, action: "add" | "remove"): Promise<boolean> {
		this.options.gate?.begin();
		const job = this.queue.then(async () => {
			try {
				const mapped =
					link.type === "FS"
						? this.properties.dependsOn
							? {
									id: this.properties.dependsOn,
									storage: this.properties.dependsStorage ?? "list",
									current: this.properties.currentDependsOn ?? new Map(),
								}
							: undefined
						: this.properties.typedLinks?.[link.type];
				const reason = this.validateLink(link, action, mapped);
				if (reason) {
					this.notify(reason);
					return false;
				}
				if (!mapped) return false;
				const resolve = this.properties.resolveLink ?? ((target: string) => target);
				const stored = mapped.current.get(link.successorId);
				const edited = editStoredLink(stored, link.predecessorId, action, {
					storage: mapped.storage,
					resolve: (target) => resolve(target, link.successorId),
					formatLink: (targetPath) =>
						(this.properties.formatLink ?? toGanttWikiLink)(targetPath, link.successorId),
				});
				if (!edited) {
					this.notify(
						action === "add"
							? "Could not add relation: the note already has this link."
							: "Could not remove relation: the note no longer has this link.",
					);
					return false;
				}
				const capability = this.options.mutations.dependency;
				if (!capability) {
					this.notify("Could not change relation: dependency mutation capability is unavailable.");
					return false;
				}
				const result = await capability.setDependencies(link.successorId, mapped.id, edited.value);
				if (!result.ok) {
					this.notify(`Could not change relation: ${result.message}`);
					return false;
				}
				const current = new Map(mapped.current).set(link.successorId, edited.value);
				if (link.type === "FS") this.properties = { ...this.properties, currentDependsOn: current };
				else {
					const typedLinks = { ...this.properties.typedLinks, [link.type]: { ...mapped, current } };
					this.properties = { ...this.properties, typedLinks };
				}
				this.baseline = withLink(this.baseline, link, action);
				const accepted = this.acceptedStored.get(link.successorId);
				const linkedTask = this.baselineById().get(link.successorId);
				if (accepted && linkedTask)
					this.rememberAccepted(link.successorId, {
						...accepted[accepted.length - 1]!,
						links: this.linksFor(linkedTask),
					});
				if (!this.disposed) this.options.renderTasks?.(this.baseline);
				return true;
			} catch (error) {
				this.notify(
					`Could not change relation: ${error instanceof Error ? error.message : String(error)}`,
				);
				return false;
			} finally {
				this.options.gate?.end();
			}
		});
		this.queue = job.then(
			() => undefined,
			() => undefined,
		);
		return job;
	}

	private validateLink(
		link: TypedLink,
		action: "add" | "remove",
		mapped:
			| { id: string; storage: DependencyStorage; current: ReadonlyMap<string, unknown> }
			| undefined,
	): string | null {
		if (
			link.successorId.startsWith(SYNTHETIC_PHASE_PREFIX) ||
			link.predecessorId.startsWith(SYNTHETIC_PHASE_PREFIX)
		)
			return "Cannot change a relation for a synthetic phase.";
		if (!mapped || !mapped.id.startsWith("note."))
			return "Cannot change relation: the selected type is not mapped to a note property.";
		if (!this.baselineById().has(link.successorId))
			return "Cannot change relation: the successor is no longer in the view.";
		if (action === "add") {
			if (!this.baselineById().has(link.predecessorId))
				return "Cannot add relation: both notes must be in the view.";
			if (createsDependencyCycle(this.baseline, link))
				return "Cannot add relation: it would create a dependency cycle.";
		}
		return null;
	}

	onExactDateUpdate(taskId: string, boundary: "start" | "end", type: "date" | "datetime"): void {
		this.pendingExactDateTypes.set(taskId, {
			...this.pendingExactDateTypes.get(taskId),
			[boundary]: type,
		});
	}

	onTaskMove(change: GanttTaskMoveChange): boolean {
		if (change.toParentId?.startsWith(SYNTHETIC_PHASE_PREFIX)) {
			this.notify("Tasks cannot be moved into a synthetic Base group.");
			return false;
		}
		if (change.fromParentId === change.toParentId && !this.properties.order) {
			this.notify("Configure an Order property before reordering rows.");
			return false;
		}
		if (change.fromParentId !== change.toParentId && !this.properties.parent) {
			this.notify("Configure a Parent property before moving tasks between phases.");
			return false;
		}
		return true;
	}

	async onTaskCreate(draft: GanttTaskDraft): Promise<void> {
		if (!this.options.createTask) {
			this.notify("Task creation is not available.");
			return;
		}
		const type = this.properties.end?.type ?? null;
		if (
			type &&
			hasReversedRange({ ...draft, id: "", name: "", parentId: null, sequence: "" }, type)
		) {
			this.notify("End must not be earlier than start.");
			return;
		}
		try {
			await this.options.createTask(draft);
		} catch (error) {
			this.notify(
				`Could not create Gantt note: ${error instanceof Error ? error.message : String(error)}`,
			);
		}
	}

	/** Actual dates use the same ordered queue but never enter plan diffing or cascade. */
	onActualRange(
		path: string,
		startKey: string,
		start: string,
		endKey: string,
		end: string,
	): Promise<void> {
		const dates = this.options.mutations.date;
		const protectedIds = [
			this.properties.start?.id,
			this.properties.end?.id,
			this.properties.progress,
			this.properties.dependsOn,
		];
		if (
			!dates ||
			!this.baselineById().has(path) ||
			path.startsWith(SYNTHETIC_PHASE_PREFIX) ||
			startKey === endKey ||
			[startKey, endKey].some((key) => !key.startsWith("note.") || protectedIds.includes(key)) ||
			start > end ||
			[start, end].some(
				(value) => value.length !== 10 || readGanttDate(value, "date", "start") !== value,
			)
		) {
			this.notify("Cannot write this actual date range.");
			return Promise.resolve();
		}
		this.options.gate?.begin();
		const job = this.queue
			.then(async () => {
				const result = await dates.updateRange(path, startKey, start, endKey, end);
				if (!result.ok) this.notify(result.message);
			})
			.catch(() => this.notify("Could not save actual dates."))
			.finally(() => this.options.gate?.end());
		this.queue = job;
		return job;
	}

	/** Writes one stored schedule property outside plan diffing, cascade, or chart rendering. */
	writeScheduleDate(
		path: string,
		propertyId: string,
		value: string | null,
	): Promise<MutationResult> {
		const fixedStart = this.scheduleGuards.fixedStart;
		const isPlanEnd =
			value !== null && propertyId === this.properties.end?.id && fixedStart.has(path);
		const planDates = [this.properties.start?.id, this.properties.end?.id];
		const writable =
			propertyId.startsWith("note.") &&
			this.baselineById().has(path) &&
			!path.startsWith(SYNTHETIC_PHASE_PREFIX) &&
			(isPlanEnd ||
				(!planDates.includes(propertyId) && this.scheduleGuards.writable.has(propertyId)));
		const validValue =
			value === null ||
			(typeof value === "string" &&
				(writeGanttDate(value, "date", "start") !== null ||
					writeGanttDate(value, "datetime", "start") !== null));
		if (!writable || !validValue) {
			return Promise.resolve(failed("Cannot write this schedule date."));
		}
		this.options.gate?.begin();
		const job = this.queue
			.then(async (): Promise<MutationResult> => {
				try {
					if (value === null) {
						const properties = this.options.mutations.property;
						if (!properties) return failed("Property mutation capability is unavailable.");
						return await properties.setProperty(path, propertyId, null);
					}
					const dates = this.options.mutations.date;
					if (!dates) return failed("Date mutation capability is unavailable.");
					return await dates.updateRange(path, propertyId, value);
				} catch (error) {
					return failed(error instanceof Error ? error.message : String(error));
				}
			})
			.finally(() => this.options.gate?.end());
		this.queue = job.then(
			() => undefined,
			() => undefined,
		);
		return job;
	}

	/**
	 * Gestures are applied strictly in order, each diffed against the state the previous one left
	 * behind. A failed gesture voids every gesture queued before its revert, because the chart is
	 * remounted from the pre-failure baseline and those later arrays still contain the failed edit.
	 */
	onTasksChange(nextTasks: Task[]): Promise<void> {
		const epoch = this.epoch;
		this.pendingGestures.set(epoch, (this.pendingGestures.get(epoch) ?? 0) + 1);
		const allowDependencyChange = this.pendingDependencyChange;
		this.pendingDependencyChange = false;
		const exactDateTypes = new Map(this.pendingExactDateTypes);
		this.pendingExactDateTypes.clear();
		const baselineById = this.baselineById();
		const fixedStart = this.scheduleGuards.fixedStart;
		const dateNormalizedTasks = nextTasks.map((task) => {
			const baseline = baselineById.get(task.id);
			if (fixedStart.has(task.id)) {
				if (!baseline) return task;
				return task.startDate === baseline.startDate && task.endDate === baseline.endDate
					? task
					: { ...task, startDate: baseline.startDate, endDate: baseline.endDate };
			}
			const types = this.properties.dateTypes?.get(task.id);
			const exactTypes = exactDateTypes.get(task.id);
			const startType = exactTypes?.start ?? types?.start ?? this.properties.start?.type;
			const endType = exactTypes?.end ?? types?.end ?? this.properties.end?.type;
			const snapped =
				startType && !exactDateTypes.has(task.id)
					? snapTask(task, baseline, { start: startType, end: endType ?? startType }, this.scale)
					: task;
			const startDate = startType
				? canonicalDate(snapped.startDate, startType, "start")
				: snapped.startDate;
			const endDate = endType ? canonicalDate(snapped.endDate, endType, "end") : snapped.endDate;
			return startDate === task.startDate && endDate === task.endDate
				? task
				: { ...task, startDate, endDate };
		});
		const ids = new Set(dateNormalizedTasks.map((task) => task.id));
		const phaseIds = new Set(
			dateNormalizedTasks
				.map((task) => task.parentId)
				.filter((id): id is string => id !== null && ids.has(id)),
		);
		const rolledUpTasks = rollUpPhaseDates(dateNormalizedTasks, phaseIds, fixedStart);
		const normalizedTasks = rolledUpTasks.every((task, index) => task === nextTasks[index])
			? nextTasks
			: rolledUpTasks;
		this.options.gate?.begin();
		const job = this.queue
			.then(() =>
				epoch === this.epoch
					? this.apply(normalizedTasks, nextTasks, exactDateTypes, allowDependencyChange)
					: undefined,
			)
			.finally(() => this.options.gate?.end());
		const tracked = job.finally(() => {
			const pending = (this.pendingGestures.get(epoch) ?? 1) - 1;
			if (pending <= 0) {
				this.pendingGestures.delete(epoch);
			} else this.pendingGestures.set(epoch, pending);
		});
		this.queue = tracked.catch(() => undefined);
		return tracked;
	}

	private async apply(
		nextTasks: Task[],
		sourceTasks: Task[] = nextTasks,
		dateTypeOverrides: ReadonlyMap<
			string,
			Partial<Record<"start" | "end", "date" | "datetime">>
		> = new Map(),
		allowDependencyChange = false,
	): Promise<void> {
		const previous = this.baseline;
		const previousById = this.baselineById();
		// Compared when the job runs, so a drag queued behind a link change keeps that change.
		if (
			!allowDependencyChange &&
			nextTasks.some((task) => {
				const baseline = previousById.get(task.id);
				return baseline !== undefined && task.dependencies !== baseline.dependencies;
			})
		) {
			nextTasks = nextTasks.map((task) => {
				const baseline = previousById.get(task.id);
				return baseline && task.dependencies !== baseline.dependencies
					? { ...task, dependencies: baseline.dependencies }
					: task;
			});
		}
		const fixedStart = this.scheduleGuards.fixedStart;
		const fixedGestureChanged = sourceTasks.some((task) => {
			if (!fixedStart.has(task.id)) return false;
			const baseline = previousById.get(task.id);
			return (
				baseline !== undefined &&
				(task.startDate !== baseline.startDate || task.endDate !== baseline.endDate)
			);
		});
		const dateTypes = new Map(this.properties.dateTypes);
		for (const [id, override] of dateTypeOverrides) {
			const current = dateTypes.get(id);
			if (current)
				dateTypes.set(id, {
					start: override.start ?? current.start,
					end: override.end ?? current.end,
				});
		}
		const effectiveProperties = { ...this.properties, dateTypes };
		const ids = new Set(nextTasks.map((task) => task.id));
		const phaseIds = new Set(
			nextTasks
				.map((task) => task.parentId)
				.filter((id): id is string => id !== null && ids.has(id)),
		);
		const reversed = nextTasks.find((task) => {
			if (task.id.startsWith(SYNTHETIC_PHASE_PREFIX)) return false;
			if (!this.writePhaseDates && phaseIds.has(task.id)) return false;
			if (!this.properties.end) return false;
			const baselineTask = previousById.get(task.id);
			if (
				baselineTask &&
				baselineTask.startDate === task.startDate &&
				baselineTask.endDate === task.endDate
			)
				return false;
			const type = effectiveProperties.dateTypes.get(task.id)?.end ?? this.properties.end.type;
			return type ? hasReversedRange(task, type) : false;
		});
		if (reversed) {
			this.epoch += 1;
			if (!this.disposed) this.options.revertTasks(previous);
			this.notify(`Could not save ${reversed.name}: end must not be earlier than start.`);
			return;
		}
		const shiftContext = this.options.shiftContext?.();
		const blocked = new Map(shiftContext?.blocked ?? []);
		for (const id of fixedStart) if (!blocked.has(id)) blocked.set(id, "no-start");
		const plan = planDependencyShift({
			before: previous,
			after: nextTasks,
			policy: this.dependencyPolicy,
			facts: shiftContext?.facts ?? new Map(),
			phaseIds,
			blocked,
			wholeDay: (id) => {
				const types = effectiveProperties.dateTypes?.get(id);
				return (types?.start ?? effectiveProperties.start?.type) === "date";
			},
		});
		if (plan.shifts.length > 0 && this.options.confirmShift) {
			await this.applyConfirmedShift(
				previous,
				nextTasks,
				plan,
				effectiveProperties,
				phaseIds,
				sourceTasks,
			);
			return;
		}
		const scheduledTasks = nextTasks;
		const directPlan = this.mutationPlan(previous, scheduledTasks, effectiveProperties, phaseIds);
		if (directPlan.length === 0) {
			if (fixedGestureChanged) {
				this.epoch += 1;
				if (!this.disposed) this.options.revertTasks(previous);
				return;
			}
			this.baseline = scheduledTasks;
			if (!this.disposed && scheduledTasks.some((task, index) => task !== sourceTasks[index]))
				this.options.renderTasks?.(scheduledTasks);
			return;
		}

		let failureMessage: string | null = null;
		try {
			const results = await Promise.all(
				directPlan
					.flatMap((item) => this.writeItem(item.path, item.values, effectiveProperties))
					.map((write) => write()),
			);
			const failure = results.find((result) => !result.ok);
			if (failure && !failure.ok) failureMessage = failure.message;
		} catch (error) {
			failureMessage = error instanceof Error ? error.message : String(error);
		}

		if (failureMessage !== null) {
			this.epoch += 1;
			if (!this.disposed) {
				this.options.revertTasks(previous);
				this.notify(`Could not save Gantt change: ${failureMessage}`);
			}
			return;
		}
		this.baseline = scheduledTasks;
		this.rememberWrites(directPlan);
		for (const item of directPlan)
			this.rememberStoredWrite(item.path, item.values, effectiveProperties, scheduledTasks);
		if (!this.disposed && scheduledTasks.some((task, index) => task !== sourceTasks[index]))
			this.options.renderTasks?.(scheduledTasks);
	}

	private mutationPlan(
		before: Task[],
		after: Task[],
		properties: GanttMutationPlanOptions,
		phaseIds: ReadonlySet<string>,
	): ReturnType<typeof buildGanttMutationPlan> {
		return buildGanttMutationPlan(diffGanttTasks(before, after), {
			...properties,
			phaseIds,
			writePhaseDates: this.writePhaseDates,
			fixedStart: this.scheduleGuards.fixedStart,
		});
	}

	private async applyConfirmedShift(
		previous: Task[],
		directTasks: Task[],
		shift: ShiftPlan,
		properties: GanttMutationPlanOptions,
		phaseIds: ReadonlySet<string>,
		sourceTasks: Task[],
	): Promise<void> {
		const allEntries = this.shiftWritePlan(previous, shift.tasks, shift, properties, phaseIds);
		if (!this.storedValuesMatch(allEntries.map((item) => item.path))) {
			this.finishControlled(
				previous,
				previous,
				"Gantt shift cancelled because a note changed outside the chart.",
			);
			return;
		}
		let choice: "all" | "direct" | "cancel";
		try {
			choice = await this.confirmShift(shift, allEntries.length);
		} catch {
			choice = "cancel";
			this.notify("Gantt shift confirmation failed; no changes were written.");
		}
		if (this.disposed || choice === "cancel") {
			this.finishControlled(previous, previous);
			return;
		}
		const finalTasks = choice === "all" ? shift.tasks : directTasks;
		const selected =
			choice === "all"
				? allEntries
				: this.shiftWritePlan(previous, directTasks, shift, properties, phaseIds);
		if (!this.storedValuesMatch(selected.map((item) => item.path))) {
			this.finishControlled(
				previous,
				previous,
				"Gantt shift cancelled because a note changed outside the chart.",
			);
			return;
		}
		const written: string[] = [];
		let failureMessage: string | null = null;
		for (const item of selected) {
			let noteWritten = false;
			try {
				for (const write of this.writeItem(item.path, item.values, properties)) {
					const result = await write();
					if (!result.ok) {
						failureMessage = result.message;
						break;
					}
					noteWritten = true;
				}
				if (noteWritten) {
					written.push(item.path);
					this.rememberWrites([item]);
					this.rememberStoredWrite(item.path, item.values, properties, finalTasks);
				}
			} catch (error) {
				failureMessage = error instanceof Error ? error.message : String(error);
			}
			if (failureMessage !== null) break;
		}
		if (failureMessage !== null) {
			const changed = selected.filter((item) => written.includes(item.path));
			const untouched = selected.filter((item) => !written.includes(item.path));
			const partial = this.partialTasks(previous, finalTasks, written);
			const changedNames = changed.map((item) => this.taskName(shift.tasks, item.path));
			const untouchedNames = untouched.map((item) => this.taskName(shift.tasks, item.path));
			this.finishControlled(
				previous,
				partial,
				`Could not complete Gantt shift: ${failureMessage}. Changed: ${changedNames.join(", ") || "none"}. Not changed: ${untouchedNames.join(", ") || "none"}.`,
			);
			return;
		}
		this.finishControlled(previous, finalTasks, undefined, sourceTasks);
	}

	private confirmShift(plan: ShiftPlan, noteCount: number): Promise<"all" | "direct" | "cancel"> {
		const confirmation = this.options.confirmShift;
		if (!confirmation || this.disposed) return Promise.resolve("cancel");
		return new Promise((resolve, reject) => {
			let settled = false;
			const clear = () => {
				if (this.openConfirmationCancel === cancel) this.openConfirmationCancel = null;
			};
			const finish = (choice: "all" | "direct" | "cancel") => {
				if (settled) return;
				settled = true;
				clear();
				resolve(choice);
			};
			const cancel = () => finish("cancel");
			this.openConfirmationCancel = cancel;
			Promise.resolve()
				.then(() => confirmation(plan, noteCount))
				.then(finish, (error: unknown) => {
					if (settled) return;
					settled = true;
					clear();
					reject(error);
				});
		});
	}

	/** One entry per note, in write order: direct edits, successors in dependency order, phases. */
	private shiftWritePlan(
		previous: Task[],
		next: Task[],
		shift: ShiftPlan,
		properties: GanttMutationPlanOptions,
		phaseIds: ReadonlySet<string>,
	): ReturnType<typeof buildGanttMutationPlan> {
		const shiftOrder = new Map(shift.shifts.map(({ id }, index) => [id, index + 1]));
		const rank = (path: string): number =>
			phaseIds.has(path) ? shift.shifts.length + 1 : (shiftOrder.get(path) ?? 0);
		return this.mutationPlan(previous, next, properties, phaseIds).sort(
			(left, right) => rank(left.path) - rank(right.path),
		);
	}

	private storedValuesMatch(ids: readonly string[]): boolean {
		if (!this.options.readStored) return true;
		try {
			const actual = this.options.readStored(ids);
			return ids.every((id) => {
				const expected = this.acceptedStored.get(id);
				const current = actual.get(id);
				return (
					expected !== undefined &&
					current !== undefined &&
					expected.some((accepted) => this.equalStored(accepted, current))
				);
			});
		} catch {
			return false;
		}
	}

	private equalStored(left: StoredPlan, right: StoredPlan): boolean {
		return left.start === right.start && left.end === right.end && left.links === right.links;
	}

	private storedFromTasks(
		tasks: readonly Task[],
		properties: GanttMutationPlanOptions,
	): Map<string, StoredPlan> {
		return new Map(
			tasks.map((task) => [
				task.id,
				{
					...(properties.start
						? {
								start:
									writeGanttDate(
										task.startDate,
										properties.dateTypes?.get(task.id)?.start ?? properties.start.type,
										"start",
									) ?? undefined,
							}
						: {}),
					...(properties.end
						? {
								end:
									writeGanttDate(
										task.endDate,
										properties.dateTypes?.get(task.id)?.end ?? properties.end.type,
										"end",
									) ?? undefined,
							}
						: {}),
					links: this.linksFor(task),
				},
			]),
		);
	}

	private linksFor(task: Task): string {
		return (task.dependencies ?? [])
			.map((link) => `${link.type}:${link.targetId}`)
			.sort()
			.join("|");
	}

	private rememberStoredWrite(
		path: string,
		values: Record<string, unknown>,
		properties: GanttMutationPlanOptions,
		tasks: readonly Task[],
	): void {
		const previous = this.acceptedStored.get(path)?.at(-1);
		if (!previous) return;
		const start =
			properties.start && Object.hasOwn(values, properties.start.id)
				? String(values[properties.start.id])
				: previous.start;
		const end =
			properties.end && Object.hasOwn(values, properties.end.id)
				? String(values[properties.end.id])
				: previous.end;
		const task =
			properties.dependsOn && Object.hasOwn(values, properties.dependsOn)
				? tasks.find((candidate) => candidate.id === path)
				: undefined;
		this.rememberAccepted(path, {
			start,
			end,
			links: task ? this.linksFor(task) : previous.links,
		});
	}

	private rememberAccepted(path: string, plan: StoredPlan): void {
		const accepted = this.acceptedStored.get(path) ?? [];
		if (!accepted.some((current) => this.equalStored(current, plan)))
			this.acceptedStored.set(path, [...accepted, plan]);
	}

	private partialTasks(previous: Task[], desired: Task[], written: readonly string[]): Task[] {
		const writtenIds = new Set(written);
		const target = new Map(desired.map((task) => [task.id, task]));
		return previous.map((task) => (writtenIds.has(task.id) ? (target.get(task.id) ?? task) : task));
	}

	private taskName(tasks: readonly Task[], id: string): string {
		return tasks.find((task) => task.id === id)?.name ?? id;
	}

	/** Ends a shift in one synchronous block, voiding every gesture queued up to now. */
	private finishControlled(
		previous: Task[],
		finalTasks: Task[],
		notice?: string,
		sourceTasks?: Task[],
	): void {
		// The running gesture counts as one.
		const staleGestureQueued = (this.pendingGestures.get(this.epoch) ?? 0) > 1;
		this.baseline = finalTasks;
		this.epoch += 1;
		if (this.disposed) return;
		// A queued gesture already shows on the chart, so only a revert removes it.
		if (finalTasks === previous || notice || staleGestureQueued)
			this.options.revertTasks(finalTasks);
		else if (sourceTasks && finalTasks.some((task, index) => task !== sourceTasks[index]))
			this.options.renderTasks?.(finalTasks);
		if (notice) this.notify(notice);
		else if (staleGestureQueued) this.notify("A chart edit made during the shift was discarded.");
	}

	/**
	 * Bases echoes a write only after the metadata cache catches up. A second gesture on the same note
	 * inside that window must build on what was just written, not on the stale echo, or it would
	 * overwrite the first (a second dependency replacing the first).
	 */
	private rememberWrites(plan: readonly { path: string; values: Record<string, unknown> }[]): void {
		const { dependsOn, order } = this.properties;
		let currentDependsOn = this.properties.currentDependsOn;
		let currentOrder = this.properties.currentOrder;
		for (const item of plan) {
			if (dependsOn && Object.hasOwn(item.values, dependsOn)) {
				currentDependsOn = new Map(currentDependsOn).set(item.path, item.values[dependsOn]);
			}
			if (order && Object.hasOwn(item.values, order)) {
				const value = item.values[order];
				currentOrder = new Map(currentOrder).set(
					item.path,
					typeof value === "number" ? value : null,
				);
			}
		}
		this.properties = { ...this.properties, currentDependsOn, currentOrder };
	}

	private writeItem(
		path: string,
		values: Record<string, unknown>,
		properties: GanttMutationPlanOptions = this.properties,
	): Array<() => Promise<MutationResult>> {
		const remaining = { ...values };
		const calls: Array<() => Promise<MutationResult>> = [];
		const start = properties.start;
		const end = properties.end;

		if (start && Object.hasOwn(remaining, start.id)) {
			const startValue = remaining[start.id];
			const endValue = end && Object.hasOwn(remaining, end.id) ? remaining[end.id] : undefined;
			delete remaining[start.id];
			if (end) delete remaining[end.id];
			calls.push(
				() =>
					this.options.mutations.date?.updateRange(
						path,
						start.id,
						String(startValue),
						end?.id,
						endValue == null ? null : String(endValue),
					) ?? Promise.resolve(failed("Date mutation capability is unavailable.")),
			);
		} else if (end && Object.hasOwn(remaining, end.id)) {
			const endValue = remaining[end.id];
			delete remaining[end.id];
			const current = this.baselineById().get(path);
			const startType = properties.dateTypes?.get(path)?.start ?? start?.type;
			const currentStart =
				current && startType ? writeGanttDate(current.startDate, startType, "start") : null;
			calls.push(() =>
				currentStart && start
					? (this.options.mutations.date?.updateRange(
							path,
							start.id,
							currentStart,
							end.id,
							endValue == null ? null : String(endValue),
						) ?? Promise.resolve(failed("Date mutation capability is unavailable.")))
					: Promise.resolve(failed("The task start date is unavailable.")),
			);
		}

		const dependency = properties.dependsOn;
		if (dependency && Object.hasOwn(remaining, dependency)) {
			const value = remaining[dependency];
			delete remaining[dependency];
			calls.push(
				() =>
					this.options.mutations.dependency?.setDependencies(path, dependency, value) ??
					Promise.resolve(failed("Dependency mutation capability is unavailable.")),
			);
		}

		if (Object.keys(remaining).length > 0) {
			calls.push(
				() =>
					this.options.mutations.property?.setProperties(path, remaining) ??
					Promise.resolve(failed("Property mutation capability is unavailable.")),
			);
		}
		return calls;
	}
}
