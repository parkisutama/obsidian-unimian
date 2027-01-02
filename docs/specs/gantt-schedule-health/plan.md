# Gantt Schedule Health Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Show one evidence-based health signal per task, let users correct schedule evidence in the inspector, and draw deadlines and events as milestones.

**Architecture:** A pure function in `src/core/gantt/` returns health codes and numeric variances. Captions, hover and inspector translate that same result through one text table. Actual and forecast edits use the existing ordered write queue but bypass plan diffing and cascade. Milestones keep the library's native bar as the hit and drag target, with the diamond drawn over it.

**Tech Stack:** TypeScript strict, Preact, `@jaeungkim/gantt-chart` 1.7.0, Obsidian Bases API, Vitest with happy-dom.

**Spec:** [Gantt schedule health](../gantt-schedule-health.md). Shared exports: [roadmap](../../../tasks/gantt/packages/roadmap.md).

## Global Constraints

- Start from the committed P0 baseline. The current Gantt work is uncommitted, so line numbers are not stable.
- `src/core/gantt/` never imports `obsidian`. `src/views/gantt/` writes only through `GrantedMutations`.
- Dates are floating: `YYYY-MM-DD` with an inclusive finish, or `YYYY-MM-DDTHH:mm`. Convert chart dates through `src/core/gantt/dates.ts`.
- Health compares against baseline only, applies no tolerance and never reads progress.
- Baseline is never editable. Nothing derived is stored. Opening a view writes nothing.
- Use theme variables only: `--text-success`, `--text-warning`, `--text-error`, `--text-muted`. No HEX or RGB values.
- UI copy uses sentence case. Tracking text exists in English and Indonesian.
- With tracking disabled, chart behavior stays unchanged.
- Run every test, build and lint command inside the strict sandbox described in `docs/handoff/current.md`. Below, `vitest <files>` means `node scripts/run-vitest.mjs --configLoader runner --maxWorkers=4 <files>` in that sandbox.
- Every task ends with the **task checks** in the same sandbox: `tsc --noEmit`, `biome check --diagnostic-level=error` and `eslint src manifest.json LICENSE`, plus its focused tests. All must exit 0.
- Commit steps apply once the maintainer has authorized commits on the feature branch. Stage only the files listed by the task.

## Review Focus

1. A phase drag moves every descendant, even one with `allowMove: false`. A milestone without a start must keep its dates and gain no start property, on this and every unrelated gesture. (T5)
2. Two quick inspector edits land before Bases echoes the first. The second must validate against the value just saved. (T8)
3. Typing a year in a date input passes through values such as `0002-03-12`. Nothing may be written until the user commits the field. (T8)
4. A stored actual date with a zone or malformed text must stay visible and read-only instead of being converted. (T8)
5. Dragging a milestone must move the diamond with the pointer, not leave it behind until the write lands. (T9)

## Task order

| Task | Depends on | Parallel with |
| --- | --- | --- |
| T1 Milestone kinds and options | P0 | T5 |
| T2 Health rules | T1 | T5 |
| T3 Structured report, text table and hover | T2 | T4, T5 |
| T4 Edit validation and prompts | T2 | T3, T5, T6 |
| T5 Guarded schedule writes | P0 | T1, T2, T3, T4, T6 |
| T6 Captions and neutral lane | T3 | T4, T5 |
| T7 Inspector layout | T4, T6 | T5 |
| T8 Actual and forecast editing | T5, T7 | none |
| T9 Milestone drawing | T8 | none |
| T10 Documentation and integration | T9 | none |

---

### P1-T1: Milestone kinds and options

**Depends on:** P0. **Parallel with:** T5.

**Files:**

- Modify: `src/core/gantt/scheduleTracking.ts`, `src/views/gantt/options.ts`, `src/views/gantt/legacyOptions.ts`, `src/views/gantt/taskMapping.ts`
- Test: `tests/gantt-mapping.test.ts`, `tests/gantt-core-schedule-tracking.test.ts`, `tests/gantt-tracks.test.ts`, `tests/gantt-actual-gestures.test.ts`

**Interfaces:**

- Produces: `type MilestoneKind = "deadline" | "event"`; `ScheduleInput.milestone?: MilestoneKind`; `GanttTracking.milestoneEventValue: string | undefined`; option key `ganttMilestoneEventValue`.

- [ ] **Step 1: Write failing mapping tests.** Replace the `milestone: true` expectation in "matches the configured milestone value…" and add the event case.

```ts
it("separates deadlines from events and lets the deadline win a tie", () => {
	const kinds = (values: Record<string, unknown>) => {
		const result = mapSnapshotsToGanttTasks(
			[group(["Kontrak", "Persetujuan", "Lain"].map((kind) => snapshot(`${kind}.md`, { "note.jenis": text(kind) })))],
			options({ ganttTracking: true, ganttMilestoneProperty: "note.jenis", ...values }),
			services,
		);
		return ["Kontrak", "Persetujuan", "Lain"].map((kind) => result.schedules.get(`${kind}.md`)?.milestone);
	};
	expect(kinds({ ganttMilestoneValue: "Kontrak", ganttMilestoneEventValue: "Persetujuan" })).toEqual(["deadline", "event", undefined]);
	expect(kinds({ ganttMilestoneValue: "Kontrak", ganttMilestoneEventValue: "Kontrak" })).toEqual(["deadline", undefined, undefined]);
	expect(kinds({ ganttMilestoneValue: "Kontrak" })).toEqual(["deadline", undefined, undefined]);
	expect(kinds({})).toEqual([undefined, undefined, undefined]);
});
```

- [ ] **Step 2: Run** `vitest tests/gantt-mapping.test.ts tests/gantt-legacy-options.test.ts`. Expected: the new test fails.
- [ ] **Step 3: Implement.** Change the type. Classify in `mapSnapshotsToGanttTasks` by exact value, deadline first. Never match an unset option. Read the new value like `ganttMilestoneValue` (trimmed, blank is unset). Add the key after `ganttMilestoneValue` in `GANTT_OPTION_KEYS` and as a text option labeled `Milestone event value`. Relabel `ganttMilestoneValue` to `Milestone deadline value`. No change is needed in `GANTT_OPTION_SCHEMA`: tracking is part of the render signature.
- [ ] **Step 4: Update the other consumers.** Existing truthiness checks in `scheduleTracking.ts`, `scheduleTracks.ts`, `scheduleReport.ts`, `actualGestures.ts` and `BasesGanttView.ts` still apply to both kinds. Change the three remaining test fixtures from `milestone: true` to `milestone: "deadline"`. Use `"deadline" as const` or annotate the object as `ScheduleInput`, because an unannotated constant widens to `string`. Expect `"deadline"` in the mapping test, and run the actual-gesture exclusion for `"event"` too.
- [ ] **Step 5: Run** `vitest tests/gantt-mapping.test.ts tests/gantt-legacy-options.test.ts tests/gantt-core-schedule-tracking.test.ts tests/gantt-tracks.test.ts tests/gantt-actual-gestures.test.ts` and the task checks. Expected: pass.
- [ ] **Step 6: Commit** `feat(gantt): distinguish deadline and event milestones`.

### P1-T2: Health rules

**Depends on:** T1. **Parallel with:** T5.

**Files:**

- Create: `src/core/gantt/scheduleHealth.ts`, `tests/gantt-core-schedule-health.test.ts`
- Modify: `src/core/gantt/scheduleTracking.ts` (export the existing precision-aware point parser and difference helper only)

**Interfaces:**

- Consumes: `ScheduleInput`, `MilestoneKind`.
- Produces:

```ts
export type HealthSignal = "green" | "amber" | "red" | "neutral";
export type HealthState =
	| "unknown" | "deadline" | "no-baseline" | "delayed" | "recovered" | "ahead"
	| "on-schedule" | "at-risk" | "in-progress" | "awaiting" | "upcoming";
export interface ScheduleHealth {
	state: HealthState;
	signal: HealthSignal;
	startVariance?: number;
	finishVariance?: number;
	forecastVariance?: number;
	planDrift?: number;
	unit: "day" | "minute";
}
export function assessScheduleHealth(input: ScheduleInput): ScheduleHealth;
export function observedFinish(input: ScheduleInput): string | undefined;
export function currentForecast(input: ScheduleInput): string | undefined;
```

Variances are value minus baseline in `unit`. `planDrift` is planned finish minus baseline finish. Omit a variance that cannot be calculated. `unit` follows the baseline finish, or the cutoff without one. `observedFinish` and `currentForecast` return the original string and require a valid cutoff of matching precision.

- [ ] **Step 1: Write the failing table test.** Days are March 2026. Baseline is 2–10 and plan equals baseline.

```ts
const day = (value?: number) => (value === undefined ? undefined : `2026-03-${String(value).padStart(2, "0")}`);
const work = (actualStart?: number, actualEnd?: number, forecastEnd?: number, cutoff = 6): ScheduleInput => ({
	baselineStart: day(2), baselineEnd: day(10), plannedStart: day(2), plannedEnd: day(10),
	actualStart: day(actualStart), actualEnd: day(actualEnd), forecastEnd: day(forecastEnd), cutoff: day(cutoff),
});

it.each([
	[4, undefined, undefined, 6, "at-risk", "amber"],
	[4, undefined, 10, 6, "in-progress", "neutral"],
	[4, undefined, 12, 6, "at-risk", "amber"],
	[4, undefined, 5, 6, "at-risk", "amber"],
	[2, undefined, undefined, 6, "in-progress", "neutral"],
	[2, undefined, undefined, 10, "in-progress", "neutral"],
	[2, undefined, 13, 11, "delayed", "red"],
	[undefined, undefined, undefined, 11, "awaiting", "neutral"],
	[undefined, undefined, 13, 11, "at-risk", "amber"],
	[4, 10, undefined, 11, "recovered", "green"],
	[4, 11, undefined, 11, "delayed", "red"],
	[2, 9, undefined, 11, "ahead", "green"],
	[2, 10, undefined, 11, "on-schedule", "green"],
	[undefined, undefined, undefined, 2, "upcoming", "neutral"],
	[undefined, undefined, undefined, 3, "awaiting", "neutral"],
	[2, 9, undefined, 6, "in-progress", "neutral"],
] as const)("start %s, finish %s, forecast %s, cutoff %s is %s", (start, finish, forecast, cutoff, state, signal) => {
	expect(assessScheduleHealth(work(start, finish, forecast, cutoff))).toMatchObject({ state, signal });
});
```

- [ ] **Step 2: Add the boundary tests.**

```ts
it("reports numeric variances without letting plan drift change health", () => {
	expect(assessScheduleHealth(work(4, undefined, 10))).toMatchObject({ startVariance: 2, forecastVariance: 0, unit: "day" });
	expect(assessScheduleHealth({ ...work(2), plannedEnd: day(15) })).toMatchObject({ state: "in-progress", planDrift: 5 });
	expect(assessScheduleHealth({ ...work(4), progress: 100 }).state).toBe("at-risk");
});
it("handles milestones without start evidence", () => {
	const event = { ...work(4), milestone: "event" as const };
	expect(assessScheduleHealth(event)).toMatchObject({ state: "upcoming" });
	expect(assessScheduleHealth(event).startVariance).toBeUndefined();
	expect(assessScheduleHealth({ ...event, cutoff: day(11) }).state).toBe("awaiting");
	expect(assessScheduleHealth({ ...event, forecastEnd: day(12) }).state).toBe("at-risk");
	expect(assessScheduleHealth({ ...event, milestone: "deadline", cutoff: day(11), forecastEnd: day(12) }).state).toBe("deadline");
	expect(assessScheduleHealth({ ...event, milestone: "deadline", actualEnd: day(12), cutoff: day(12) }).state).toBe("delayed");
	expect(assessScheduleHealth({ ...event, actualEnd: day(10), cutoff: day(12) }).state).toBe("on-schedule");
});
it("stays neutral when evidence cannot be compared", () => {
	expect(assessScheduleHealth({ ...work(4), baselineEnd: undefined })).toMatchObject({ state: "no-baseline", signal: "neutral" });
	expect(assessScheduleHealth({ ...work(4), baselineStart: undefined }).state).toBe("in-progress");
	for (const [cutoff, state] of [[2, "no-baseline"], [3, "awaiting"], [11, "awaiting"]] as const)
		expect(assessScheduleHealth({ ...work(undefined, undefined, undefined, cutoff), baselineEnd: undefined })).toMatchObject({ state, signal: "neutral" });
	const event = { ...work(undefined, undefined, undefined, 10), milestone: "event" as const, baselineEnd: undefined };
	expect(assessScheduleHealth(event).state).toBe("no-baseline");
	expect(assessScheduleHealth({ ...event, cutoff: day(11) }).state).toBe("awaiting");
	expect(assessScheduleHealth({ ...event, cutoff: day(11), actualEnd: day(11) }).state).toBe("no-baseline");
	for (const change of [
		{ baselineEnd: "2026-02-30" }, { baselineEnd: "2026-03-10T17:00" }, { cutoff: "invalid" },
		{ actualStart: day(6), actualEnd: day(5) }, { baselineStart: day(11) },
	]) expect(assessScheduleHealth({ ...work(4), ...change }).state).toBe("unknown");
});
it("needs a valid forecast only when the forecast decides the state", () => {
	const broken = { forecastEnd: "2026-02-30" };
	expect(assessScheduleHealth({ ...work(2, 10, undefined, 11), ...broken }).state).toBe("on-schedule");
	expect(assessScheduleHealth({ ...work(2, undefined, undefined, 11), ...broken }).state).toBe("delayed");
	expect(assessScheduleHealth({ ...work(2), ...broken }).state).toBe("unknown");
	expect(assessScheduleHealth({ ...work(undefined, undefined, undefined, 11), ...broken }).state).toBe("unknown");
});
it("compares Date & time at minute precision", () => {
	const timed = { baselineStart: "2026-03-10T09:00", baselineEnd: "2026-03-10T17:00", actualStart: "2026-03-10T09:00", cutoff: "2026-03-10T17:00" };
	expect(assessScheduleHealth(timed).state).toBe("in-progress");
	expect(assessScheduleHealth({ ...timed, cutoff: "2026-03-10T17:01" }).state).toBe("delayed");
	expect(assessScheduleHealth({ ...timed, actualEnd: "2026-03-10T17:01", cutoff: "2026-03-10T18:00" })).toMatchObject({ state: "delayed", finishVariance: 1, unit: "minute" });
});
it("exposes only observed finishes and current forecasts", () => {
	expect(observedFinish(work(2, 9, undefined, 8))).toBeUndefined();
	expect(observedFinish(work(2, 9, undefined, 9))).toBe(day(9));
	expect(currentForecast(work(2, undefined, 6))).toBe(day(6));
	expect(currentForecast(work(2, undefined, 5))).toBeUndefined();
	expect(currentForecast(work(2, 5, 12))).toBeUndefined();
});
```

- [ ] **Step 3: Run** `vitest tests/gantt-core-schedule-health.test.ts`. Expected: fail because the module is missing.
- [ ] **Step 4: Implement** the ordered table in specification §4.2. Row 1 covers only dates the matching comparison needs. A missing baseline finish leads to row 2a or 3, and a malformed one is `unknown`. Rows 4–8 never read the forecast, so ignore an unusable one there. Otherwise it is `unknown`, including for unstarted work past its deadline, because row 9 would need it. Planned dates matter only for unstarted work in rows 2a and 12.
- [ ] **Step 5: Run** the same command and the task checks. Expected: pass.
- [ ] **Step 6: Commit** `feat(gantt): add baseline health rules`.

### P1-T3: Structured report, text table and hover

**Depends on:** T2. **Parallel with:** T4, T5.

**Files:**

- Create: `src/views/gantt/scheduleText.ts`
- Modify: `src/core/gantt/scheduleTracking.ts`, `src/views/gantt/scheduleReport.ts`, `src/views/gantt/BasesGanttView.ts` (hover argument only)
- Test: `tests/gantt-core-schedule-tracking.test.ts`, `tests/gantt-view.test.ts`; create `tests/gantt-schedule-text.test.ts`

**Interfaces:**

- Consumes: `assessScheduleHealth`, `HealthState`.
- Produces:

```ts
// scheduleTracking.ts: analyzeSchedule keeps its three arrays, now with ReportLine instead of string.
export interface ReportLine {
	code: ReportCode; // string-literal union, one member per existing sentence
	value?: number; // variance or duration
	unit?: "day" | "minute";
	raw?: string; // source date shown verbatim
	start?: "early" | "on-time" | "late"; // completed matrix only
	finish?: "early" | "on-time" | "late";
	recovered?: boolean;
}
// scheduleText.ts
export interface ScheduleText {
	locale: "en-GB" | "id-ID";
	health: Readonly<Record<HealthState, string>>;
	labels: Readonly<Record<ScheduleLabel, string>>; // ScheduleLabel: string-literal union, extended by later tasks
	line(line: ReportLine): string;
	variance(value: number, unit: "day" | "minute", signed?: boolean): string;
}
export function scheduleText(indonesian: boolean): ScheduleText;
```

- [ ] **Step 1: Convert the core tests.** Keep every asserted English sentence from finished work, precision and forecast cases. Compare them through `report.baseline.map(scheduleText(false).line)` and the same for `plan` and `details`. Move health-label assertions ("Delayed", "Recovered", "At risk") to T2's coverage and delete them here.
- [ ] **Step 2: Write failing text tests.**

```ts
it("covers every health label in both languages", () => {
	expect(scheduleText(false).health).toEqual({
		unknown: "Cannot assess", deadline: "Deadline", "no-baseline": "No baseline", delayed: "Delayed",
		recovered: "Recovered", ahead: "Ahead", "on-schedule": "On schedule", "at-risk": "At risk",
		"in-progress": "In progress", awaiting: "Awaiting confirmation", upcoming: "Upcoming",
	});
	expect(scheduleText(true).health).toEqual({
		unknown: "Tidak dapat dinilai", deadline: "Tenggat", "no-baseline": "Tanpa baseline", delayed: "Terlambat",
		recovered: "Terkejar", ahead: "Lebih cepat", "on-schedule": "Tepat waktu", "at-risk": "Berisiko",
		"in-progress": "Berjalan", awaiting: "Menunggu konfirmasi", upcoming: "Akan datang",
	});
	expect(scheduleText(false).variance(2, "day")).toBe("+2d");
	expect(scheduleText(true).variance(-2, "day")).toBe("−2 hari");
	expect(scheduleText(false).variance(1, "minute")).toBe("+1 min");
});
```

In `gantt-view.test.ts`, extend the hover test: the tooltip contains `Delayed` and `+26d`. Remounted with `ganttTrackingLanguage: "id"`, it contains `Terlambat` and `+26 hari`. Without a baseline property it contains `No baseline`. With `ganttShowPerformance: false` it contains `+26d` but no health label.

- [ ] **Step 3: Run** `vitest tests/gantt-schedule-text.test.ts tests/gantt-core-schedule-tracking.test.ts tests/gantt-view.test.ts`. Expected: fail.
- [ ] **Step 4: Implement.** Move all sentences and Indonesian variants from the core module into `scheduleText`. Replace the hover's text-prefix parsing with `ReportLine.code`. Hover shows the health label for every state, using `assessScheduleHealth`, unless **Show performance** is off. Pass that flag to `mountScheduleHover`. A deadline without a finish reports `deadline`; an event uses `awaiting` or `upcoming` instead of the contract text. Leave `evaluateSchedule().performance` in place for T6.
- [ ] **Step 5: Run** the same command and the task checks. Expected: pass.
- [ ] **Step 6: Commit** `refactor(gantt): separate schedule results from their wording`.

### P1-T4: Edit validation and prompts

**Depends on:** T2. **Parallel with:** T3, T5, T6.

**Files:** Create `src/core/gantt/scheduleEvidence.ts`, `tests/gantt-core-schedule-evidence.test.ts`.

**Interfaces:**

- Consumes: `ScheduleInput`, `ScheduleHealth`, `observedFinish`, `currentForecast`.
- Produces:

```ts
export type ScheduleField = "actualStart" | "actualEnd" | "forecastEnd";
export type ScheduleEditError = "invalid" | "future" | "reversed";
export type SchedulePrompt =
	| "no-actual-start" | "no-actual-finish" | "progress-below-100"
	| "confirm-finish" | "no-forecast" | "stale-forecast";
/** `now` is local today or the local minute, at the value's own precision. */
export function validateScheduleEdit(input: ScheduleInput, field: ScheduleField, value: string | null, now: string): ScheduleEditError | null;
export function schedulePrompts(input: ScheduleInput, health: ScheduleHealth, mapped: ReadonlySet<ScheduleField>): Array<{ prompt: SchedulePrompt; field?: ScheduleField }>;
```

- [ ] **Step 1: Write failing tests** with an `input` of actual start `2026-03-04`, baseline and plan March 2–10, and `now` `2026-03-06`.

```ts
expect(validateScheduleEdit(input, "actualEnd", "2026-03-06", now)).toBeNull();
expect(validateScheduleEdit(input, "actualEnd", "2026-03-07", now)).toBe("future");
expect(validateScheduleEdit(input, "actualEnd", "2026-03-03", now)).toBe("reversed");
expect(validateScheduleEdit({ ...input, actualEnd: "2026-03-05" }, "actualStart", "2026-03-06", now)).toBe("reversed");
expect(validateScheduleEdit({ ...input, actualStart: undefined }, "actualEnd", "2026-03-05", now)).toBeNull();
expect(validateScheduleEdit(input, "forecastEnd", "2026-03-01", now)).toBeNull();
expect(validateScheduleEdit(input, "forecastEnd", "2026-02-30", now)).toBe("invalid");
expect(validateScheduleEdit(input, "actualEnd", null, now)).toBeNull();

const all = new Set<ScheduleField>(["actualStart", "actualEnd", "forecastEnd"]);
const prompts = (change: Partial<ScheduleInput>, mapped = all) => {
	const next = { ...input, cutoff: now, ...change };
	return schedulePrompts(next, assessScheduleHealth(next), mapped).map((item) => item.prompt);
};
expect(prompts({})).toEqual(["no-forecast"]);
expect(prompts({ forecastEnd: "2026-03-05" })).toEqual(["stale-forecast"]);
expect(prompts({ forecastEnd: "2026-03-10" })).toEqual([]);
expect(prompts({ actualStart: undefined, progress: 10 })).toContain("no-actual-start");
expect(prompts({ progress: 100, forecastEnd: "2026-03-10" })).toEqual(["no-actual-finish"]);
expect(prompts({ actualEnd: "2026-03-06", progress: 90 })).toEqual(["progress-below-100"]);
const event = { actualStart: undefined, milestone: "event" as const };
expect(prompts({ ...event, cutoff: "2026-03-11" })).toEqual(["confirm-finish"]);
expect(prompts({ ...event, cutoff: "2026-03-11", progress: 100 })).toEqual(["confirm-finish"]);
expect(prompts({ ...event, progress: 100 })).toEqual(["no-actual-finish"]);
expect(prompts({ ...event, progress: 50 })).toEqual([]);
expect(prompts({ ...event, actualEnd: "2026-03-06", progress: 90 })).toEqual(["progress-below-100"]);
expect(prompts({ actualStart: undefined, milestone: "deadline", cutoff: "2026-03-11", progress: 100 })).toEqual([]);
expect(prompts({}, new Set())).toEqual([]);
```

- [ ] **Step 2: Run** `vitest tests/gantt-core-schedule-evidence.test.ts`. Expected: fail because the module is missing.
- [ ] **Step 3: Implement.** Mixed precision between the two actual dates is not a reversed range. The health state reports it. An event emits `confirm-finish` while `awaiting`, which replaces `no-actual-finish`. It also uses the two progress-and-finish prompts, but never the start or forecast prompts. "Overdue open work" requires an observed start.
- [ ] **Step 4: Run** the same command and the task checks. Expected: pass.
- [ ] **Step 5: Commit** `feat(gantt): validate schedule evidence edits`.

### P1-T5: Guarded schedule writes

**Depends on:** P0. **Parallel with:** T1, T2, T3, T4, T6.

**Files:**

- Modify: `src/views/gantt/writeBack.ts`, `src/views/gantt/phaseRollup.ts`, `src/core/gantt/cascade.ts`, `src/core/gantt/mutationPlan.ts`
- Test: `tests/gantt-writeback.test.ts`, `tests/gantt-core-cascade.test.ts`, `tests/gantt-core-diff.test.ts`

**Interfaces:**

- Produces:

```ts
// writeBack.ts
export interface GanttScheduleGuards {
	/** Actual and forecast property ids this view may write. */
	writable: ReadonlySet<string>;
	/** Milestones whose chart start is temporary (mapping result `fixedStart`). */
	fixedStart: ReadonlySet<string>;
}
GanttWriteBack.replaceScheduleGuards(guards: GanttScheduleGuards): void; // default: both empty
GanttWriteBack.writeScheduleDate(path: string, propertyId: string, value: string | null): Promise<MutationResult>;
// cascade.ts: optional fourth parameter, default empty
export function applyGanttDependencyPolicy(beforeTasks: readonly Task[], afterTasks: Task[], policy: GanttDependencyPolicy, fixed?: ReadonlySet<string>): Task[];
// phaseRollup.ts: a fixed phase keeps its own dates but still counts as a child
export function rollUpPhaseDates(tasks: Task[], phaseIds: ReadonlySet<string>, fixed?: ReadonlySet<string>): Task[];
// mutationPlan.ts: last guard, emits neither planned start nor planned end for these ids
GanttMutationPlanOptions.fixedStart?: ReadonlySet<string>;
```

- [ ] **Step 1: Write failing write tests** using the existing `harness`.

```ts
it("writes one schedule property and clears it without touching the plan", async () => {
	const h = harness();
	h.writer.replaceScheduleGuards({ writable: new Set(["note.actual_end"]), fixedStart: new Set() });
	expect(await h.writer.writeScheduleDate("Tasks/A.md", "note.actual_end", "2026-10-02")).toEqual({ ok: true });
	expect(h.date.updateRange.mock.calls).toEqual([["Tasks/A.md", "note.actual_end", "2026-10-02"]]);
	await h.writer.writeScheduleDate("Tasks/A.md", "note.actual_end", null);
	expect(h.property.setProperty.mock.calls).toEqual([["Tasks/A.md", "note.actual_end", null]]);
	expect(h.gate.begin).toHaveBeenCalledTimes(2);
	expect(h.gate.end).toHaveBeenCalledTimes(2);
	expect(h.renderTasks).not.toHaveBeenCalled();
});
it.each([
	["Tasks/A.md", "note.end", "2026-10-02"],
	["Tasks/A.md", "note.baseline_end", "2026-10-02"],
	["Tasks/A.md", "formula.actual", "2026-10-02"],
	["Tasks/A.md", "file.mtime", "2026-10-02"],
	["Missing.md", "note.actual_end", "2026-10-02"],
	["Tasks/A.md", "note.actual_end", "2026-02-30"],
])("refuses %s %s %s", async (path, property, value) => {
	const h = harness();
	h.writer.replaceScheduleGuards({ writable: new Set(["note.actual_end", "formula.actual", "file.mtime"]), fixedStart: new Set() });
	expect((await h.writer.writeScheduleDate(path, property, value)).ok).toBe(false);
	expect(h.date.updateRange).not.toHaveBeenCalled();
});
it("allows a plan finish only for a milestone without a start, and never clears it", async () => {
	const h = harness();
	h.writer.replaceScheduleGuards({ writable: new Set(), fixedStart: new Set(["Tasks/A.md"]) });
	expect((await h.writer.writeScheduleDate("Tasks/A.md", "note.end", "2026-10-09")).ok).toBe(true);
	expect(h.date.updateRange.mock.calls).toEqual([["Tasks/A.md", "note.end", "2026-10-09"]]);
	expect((await h.writer.writeScheduleDate("Tasks/A.md", "note.end", null)).ok).toBe(false);
});
```

Repeat the plan-finish case with `end.id` set to `file.mtime` and expect a refusal. Also assert that a rejected or thrown capability returns `{ ok: false }` with its message, sends no notice, and lets a later queued write run.

- [ ] **Step 2: Write the failing no-start tests.** Use `it.each(["none", "overlap", "maintain-gap"])` with B fixed, A its FS predecessor and `dependencyPolicy` set to the policy.

```ts
await h.writer.onTasksChange([{ ...a, startDate: "2026-10-04", endDate: "2026-10-06" }, b]);
expect(h.date.updateRange.mock.calls.every(([path]) => path === "Tasks/A.md")).toBe(true);

// The library moves every descendant in a phase drag, whatever the child's allowMove says.
await h.writer.onTasksChange([a, { ...b, startDate: "2026-10-05", endDate: "2026-10-07", progress: 40 }]);
expect(h.date.updateRange).not.toHaveBeenCalledWith("Tasks/B.md", expect.anything(), expect.anything(), expect.anything(), expect.anything());
expect(h.property.setProperties).toHaveBeenCalledWith("Tasks/B.md", { "note.progress": 40 });
```

Run the second gesture on a fresh harness. Add a gesture that changes only B's dates and assert no write and `revertTasks` called with the baseline, because the chart ignores an identical `tasks` prop. In the cascade test, assert that a fixed task keeps its dates under both shifting policies and passes no movement to its own successor.

- [ ] **Step 3: Write the failing canonicalization, roll-up and guard tests.**

```ts
it("writes no dates for a timed milestone without a start on an unrelated edit", async () => {
	const h = harness();
	const [a, b] = [h.before[0]!, { ...h.before[1]!, startDate: "2026-10-02T09:00", endDate: "2026-10-02T09:00" }];
	h.writer.replaceBaseline([a, b]);
	h.writer.replaceProperties({
		start: { id: "note.start", type: "date" }, end: { id: "note.end", type: "datetime" }, progress: "note.progress",
		dateTypes: new Map([[a.id, { start: "date", end: "date" }], [b.id, { start: "date", end: "datetime" }]]),
	});
	h.writer.replaceScheduleGuards({ writable: new Set(), fixedStart: new Set([b.id]) });
	await h.writer.onTasksChange([{ ...a, progress: 40 }, b]);
	expect(h.date.updateRange).not.toHaveBeenCalled();
	expect(h.property.setProperties).toHaveBeenCalledExactlyOnceWith(a.id, { "note.progress": 40 });
});
```

Add these cases:

| Case | Assertion |
| --- | --- |
| Fixed milestone B is the parent of a moved child, `writePhaseDates: true` | One date write, for the child. B keeps its dates. |
| Same B inside phase P | P's rolled range still includes B's finish |
| `buildGanttMutationPlan` receives changed start and end for an id in `fixedStart` | Neither property is in the plan. A progress change is kept. |

- [ ] **Step 4: Write the failing phase-drift tests** with phase P stored as October 1–20, its only child C as October 1–3, S an FS successor of P on October 21–22, a root task R, `writePhaseDates: false`, and each shifting policy.

| Gesture | Assertion |
| --- | --- |
| Progress edit on R | No date write |
| Reorder two root tasks | No date write |
| C is moved into another phase without a date change | No date write |
| C is moved from October 1–3 to October 21–23 | C and S are written, S after the new end of P under `overlap` |

The last case keeps today's behavior: a real change in a phase's range still reaches the phase's successors.

- [ ] **Step 5: Run** `vitest tests/gantt-writeback.test.ts tests/gantt-core-cascade.test.ts tests/gantt-core-diff.test.ts`. Expected: fail.
- [ ] **Step 6: Implement.** `writeScheduleDate` uses the queue and gate, and stays outside `onTasksChange`. Dates go through `date.updateRange(path, id, value)` with three arguments. Clearing goes through `property.setProperty(path, id, null)`. In `onTasksChange`, give `fixedStart` tasks their baseline start and end verbatim and skip snapping and canonicalization for them. Pass the set to the roll-up, cascade and mutation plan. `writeScheduleDate` and the set accept only `note.` ids, including on the plan-finish path. For phase drift, pass the cascade a `before` array that combines the previous dates with the new parent structure and is rolled up the same way as `after`. Phases then differ only when a child's dates changed. Keep the raw previous array for the diff.
- [ ] **Step 7: Run** the same command plus `vitest tests/gantt-core-phases.test.ts` and the task checks. Expected: pass, with existing cases unchanged.
- [ ] **Step 8: Commit** `feat(gantt): write single schedule dates safely`.

### P1-T6: Captions and neutral lane

**Depends on:** T3. **Parallel with:** T4, T5.

**Files:**

- Modify: `src/views/gantt/scheduleTracks.ts`, `src/core/gantt/scheduleTracking.ts`, `src/styles/views/gantt.css`
- Test: `tests/gantt-tracks.test.ts`

**Interfaces:**

- Consumes: `assessScheduleHealth`, `scheduleText`.
- Produces: `healthShape(signal: HealthSignal): "●" | "▲" | "■" | "○"` exported from `scheduleTracks.ts`; CSS class `unimian-health-shape` with a `data-signal` attribute.
- [ ] **Step 1: Write failing tests.** Update existing caption expectations and assert:

```ts
expect(done.host.querySelector(".actual")?.textContent).toBe("●Recovered · Finished 2 Jan · 0d · 100%");
expect(done.host.querySelector(".unimian-health-shape")?.getAttribute("aria-hidden")).toBe("true");
expect(done.host.querySelector<HTMLElement>(".unimian-health-shape")?.dataset.signal).toBe("green");
```

| Record, performance on | Caption |
| --- | --- |
| Late start, no forecast, progress 60 | `▲At risk · 60%` |
| Late start by 2 days, forecast on baseline | `○In progress · start +2d` |
| No actuals, cutoff past baseline finish | `○Awaiting confirmation` |
| No actuals, current forecast past baseline | `▲At risk` |
| Finished without baseline | `Finished 3 Jan` |
| Event with only a planned finish of January 5, cutoff January 6 | `○Awaiting confirmation`, anchored at 500 px |
| Same event, cutoff January 4, forecast past baseline | `▲At risk`, anchored at 500 px |
| `upcoming`, `deadline` | no caption |

With `showPerformance: false`: finished work shows `Finished 2 Jan · 0d · 100%`, open work shows only its progress, and no shape or `awaiting` caption appears. An uncaptioned lane still has `tabIndex` 0 and an `aria-label`. Every caption's track has the `narrow` class, including a wide lane.

- [ ] **Step 2: Run** `vitest tests/gantt-tracks.test.ts`. Expected: fail.
- [ ] **Step 3: Implement.** Order parts as health, finish date, finish variance, then progress. Add the start variance only to `in-progress` work that started late. Separate the shape and label with CSS spacing. Anchor an unstarted caption at the planned start, or at the end of the planned finish day (the instant for Date & time) for milestones. Always place captions beside the lane through the existing `label-before` logic. Remove `performance` and `performanceLabel` from `scheduleTracking.ts`.
- [ ] **Step 4: Style.** Set the actual lane and its legend swatch to `var(--color-base-50)`. Color only `.unimian-health-shape[data-signal]` with the Global Constraints variables. Change `.overdue`, `.stale` and the stale marker from `--text-warning` to `--text-muted`. Caption text uses `--text-normal` on `--background-primary`.
- [ ] **Step 5: Run** `vitest tests/gantt-tracks.test.ts tests/gantt-core-schedule-tracking.test.ts tests/gantt-view.test.ts tests/css-merge.test.mjs` and the task checks. Expected: pass. Then `grep -rn "performanceLabel\|\.performance\b" src` prints nothing.
- [ ] **Step 6: Commit** `feat(gantt): show health beside a neutral actual lane`.

### P1-T7: Inspector layout

**Depends on:** T4, T6. **Parallel with:** T5.

**Files:**

- Create: `src/views/gantt/detailDependencies.ts`, `src/views/gantt/detailSchedule.ts`
- Modify: `src/views/gantt/detailPanel.ts`, `src/views/gantt/scheduleText.ts`, `src/views/gantt/BasesGanttView.ts`, `src/styles/views/gantt.css`
- Test: `tests/gantt-detail.test.ts`, `tests/gantt-view.test.ts`

**Interfaces:**

- Consumes: `assessScheduleHealth`, `schedulePrompts`, `scheduleText`, `healthShape`, `scheduleReport`.
- Produces:

```ts
// detailDependencies.ts
export interface DependencySectionProps {
	task: Task;
	info?: GanttDependencyInfo;
	editable: boolean;
	open: boolean;
	onToggle(open: boolean): void;
	text: ScheduleText;
	taskName?(id: string): string | null;
	onOpenNote(path: string, event?: MouseEvent): void;
	onRemove(dependency: TaskDependency): void;
}
export function renderDependencySection(props: DependencySectionProps): ComponentChild;
// detailSchedule.ts
export function renderScheduleGrid(props: ScheduleGridProps): ComponentChild; // plan, duration, baseline, actual, forecast rows
export function renderHealthSummary(props: HealthSummaryProps): ComponentChild; // health, reference, progress, prompts
// detailPanel.ts: GanttDetailPanelOptions gains
openSections: Set<"performance" | "dependencies" | "properties">; // owned by the view instance
trackingProperties?: Readonly<Partial<Record<"baselineStart" | "baselineEnd" | ScheduleField | "milestone", string>>>;
statusDate?: string; // only a date fixed by the view
```

`GanttDependencyInfo` and `GanttLinkedTask` move to `detailDependencies.ts` and stay re-exported from `detailPanel.ts`.

- [ ] **Step 1: Update the mount fixture and write failing tests.** Actual and forecast values are read-only text in this task.

| Case | Assertion |
| --- | --- |
| Header | First row holds title, open-note button (`aria-label` "Open note") and close button. Title keeps `data-note-path` and passes modifier events. |
| Late start, no forecast | Summary text contains `At risk`, `vs baseline`, `start +2d` and the prompt `No forecast finish` |
| Variance priority | Finish variance shown when observed, otherwise forecast, otherwise start |
| Fixed Status date | Summary contains the date only when `statusDate` is set |
| Grid | Rows Baseline, Plan, Duration, Actual, Forecast. Baseline has no `input` and shows `locked`. |
| Lower sections | Three closed `<details>`. Toggling one adds it to `openSections`, and a re-render keeps it open. |
| Dependency heading | `conflicts: 1, incomplete: 2` gives `Dependencies · 1 conflict · 2 waiting` |
| No duplicates | A visible property that is also start, end, progress, a dependency or a tracking role is absent from Other properties. Order of the rest is unchanged. |
| Tracking off | No health, baseline, actual, forecast or Performance text |
| Milestone | No duration, start variance or actual start. Planned start appears only when `plannedStart` exists. |
| Indonesian | Headings, prompts and section names contain no English schedule text |
| Unset progress | Input value is `""`. Committing `""` does not call `update`. `0` does. |

Keep the existing plan date, duration, precision, progress, dependency removal and time-zone assertions, updating only selectors and the superseded two-row header test.

- [ ] **Step 2: Run** `vitest tests/gantt-detail.test.ts tests/gantt-view.test.ts`. Expected: fail.
- [ ] **Step 3: Implement.** Move the dependency markup first without changing it, then add the layout. Use native `<details>` and `<summary>`. `renderDetail` runs inside a library component, so call no hooks from `renderGanttDetail` or the section functions. Keep any stateful part in its own component passed to `h`. Use "Finish" for the End label. Prompts are plain text in this task.
- [ ] **Step 4: Wire the view.** `BasesGanttView` keeps one `openSections` set for its lifetime. Pass `statusDate` from `tracking.cutoff`, not the filled-in schedule cutoff. Performance keeps following **Compare against**.
- [ ] **Step 5: Style.** Align the grid in label, Start and Finish columns. Stack Start and Finish through a container query, because the panel can be narrow in a wide window.
- [ ] **Step 6: Run** the Step 2 command, `vitest tests/gantt-navigation.test.ts tests/css-merge.test.mjs` and the task checks. Expected: pass.
- [ ] **Step 7: Commit** `feat(gantt): lead the inspector with schedule health`.

### P1-T8: Actual and forecast editing

**Depends on:** T5, T7. **Parallel with:** none.

**Files:**

- Modify: `src/views/gantt/options.ts`, `src/views/gantt/detailSchedule.ts`, `src/views/gantt/detailPanel.ts`, `src/views/gantt/scheduleText.ts`, `src/views/gantt/BasesGanttView.ts`, `src/styles/views/gantt.css`
- Test: `tests/gantt-detail.test.ts`, `tests/gantt-view.test.ts`, `tests/gantt-mapping.test.ts`

**Interfaces:**

- Consumes: `validateScheduleEdit`, `ScheduleField`, `writeScheduleDate`, `replaceScheduleGuards`.
- Produces:

```ts
// options.ts: fields that may be written, empty when any view-level condition fails
export function editableScheduleFields(options: GanttOptions): ReadonlyMap<ScheduleField, BasesPropertyId>;
// GanttDetailPanelOptions gains
scheduleFields?: Readonly<Record<ScheduleField, { type: GanttPropertyDateType; editable: boolean; reason?: string }>>;
/** Resolves to a translated error, or null when saved. */
onScheduleDate?(field: ScheduleField, value: string | null): Promise<string | null>;
```

- [ ] **Step 1: Write failing option tests.** `editableScheduleFields` returns all three fields for a writable view with **Edit actual dates** on. It returns an empty map when the view is read-only, the toggle is off, `ganttCutoff` is set, tracking is off or a mapping conflict exists. It omits only the offending field for an id without the `note.` prefix, such as a formula or `file.mtime`, or for an id shared with baseline, another schedule field, milestone, label, color, or SS/FF/SF. The option label is `Edit actual and forecast dates` and its key stays `ganttEditActual`.
- [ ] **Step 2: Write failing field tests** with `onScheduleDate` mocked.

```ts
finish.value = "2026-03-05";
finish.dispatchEvent(new Event("input", { bubbles: true }));
expect(save).not.toHaveBeenCalled();
finish.dispatchEvent(new FocusEvent("blur"));
expect(save).toHaveBeenCalledExactlyOnceWith("actualEnd", "2026-03-05");
```

Also cover: Enter commits once and the following blur does not repeat it; Escape restores the value and prevents the panel from closing; an emptied field saves `null`; an incomplete date (`validity.badInput`) saves nothing; an unchanged value saves nothing. A returned error appears beside the field, linked through `aria-describedby`, and restores the stored value. A disabled field shows its reason. Clicking a prompt with an editable field focuses it; otherwise the prompt is plain text.

- [ ] **Step 3: Write failing view tests** with a `date` and `property` grant. Saving an actual finish calls `updateRange` with exactly that property and no other mutation. With a delayed echo, saving finish `2026-03-05` and then start `2026-03-06` returns the reversed-range error. Repeat it while the first `updateRange` promise is still unresolved: the second save waits, then returns the same error without a second write. A failed write leaves the earlier value in place for the next validation. A value such as `2026-03-05T09:00Z` or malformed text is shown verbatim and disabled.
- [ ] **Step 4: Run** `vitest tests/gantt-detail.test.ts tests/gantt-view.test.ts tests/gantt-mapping.test.ts`. Expected: fail.
- [ ] **Step 5: Implement.** Build each field as a small stateful component keyed by note path and field. Choose its type from the stored value, then `PropertyTypeService.getObsidianPropertyType`, then Date. The view callback validates against the current schedule map with a fresh local `now`, writes, and updates that map entry only after success. Chain these three steps per note path, so a second save starts only when the first has settled. Pass `new Set(editableScheduleFields(options).values())` to `replaceScheduleGuards` on every update, with an empty `fixedStart` until T9. Reuse `editableScheduleFields` for the existing gestures, which still need both actual fields and a visible lane.
- [ ] **Step 6: Run** the same command plus `vitest tests/gantt-actual-gestures.test.ts tests/gantt-writeback.test.ts tests/architecture.test.ts` and the task checks. Expected: pass.
- [ ] **Step 7: Commit** `feat(gantt): edit actual and forecast dates in the inspector`.

### P1-T9: Milestone drawing

**Depends on:** T8. **Parallel with:** none.

**Files:**

- Modify: `src/views/gantt/taskMapping.ts`, `src/views/gantt/scheduleTracks.ts`, `src/views/gantt/detailPanel.ts`, `src/views/gantt/detailSchedule.ts`, `src/views/gantt/scheduleText.ts`, `src/views/gantt/BasesGanttView.ts`, `src/styles/views/gantt.css`
- Test: `tests/gantt-mapping.test.ts`, `tests/gantt-tracks.test.ts`, `tests/gantt-view.test.ts`, `tests/gantt-detail.test.ts`

**Interfaces:**

- Consumes: `replaceScheduleGuards`, `writeScheduleDate`.
- Produces: `export const MILESTONE_CLASS = "unimian-gantt-milestone"` and `GanttMappingResult.fixedStart: ReadonlySet<string>` in `taskMapping.ts`. CSS variable `--unimian-milestone-x` on `.gantt-bar-wrap`.
- [ ] **Step 1: Write failing mapping tests** for a classified note.

| Stored dates | Expected task |
| --- | --- |
| Finish `2026-03-12` only | start `2026-03-12`, end `2026-03-13`, `allowMove: false`, `allowResize: false`, in `fixedStart`, not in `unscheduled` |
| Finish `2026-03-12T09:00` only | start and end `2026-03-12T09:00`, in `fixedStart` |
| Start and finish | existing dates and permissions, class set, not in `fixedStart` |
| Start only | existing default end, class set, not in `fixedStart` |
| Malformed start | remains unscheduled |
| Unclassified note, or tracking off, finish only | remains unscheduled |

Every scheduled milestone has `MILESTONE_CLASS`, and it survives `annotateDependencyStatus`.

- [ ] **Step 2: Write failing drawing tests** on a 10-day, 1000 px range starting January 1. A planned finish of January 5 sets `--unimian-milestone-x` so the diamond center is 450 px in timeline coordinates. A minute value centers on that minute. A differing baseline finish draws `.milestone-baseline` at its own center and one `.milestone-link`; an equal finish draws neither, even when baseline start differs. An observed finish draws `.milestone-actual` with `✓` and a caption such as `■Delayed · 7 Jan · +2d`. A current forecast draws `.milestone-forecast` until the finish is observed. A stale one draws none. Each track toggle removes only its marker. An ordinary one-day task draws none of these. Removing the `.gantt-bar-wrap` and mounting a new one in an unchanged row restores `--unimian-milestone-x`. One focusable element per milestone has an `aria-label` with its name and planned finish.
- [ ] **Step 3: Write failing view and inspector tests.** For a finish-only milestone, editing the plan finish calls `updateRange("A.md", "note.end", value)` once and never `props.update`. With an active shift policy the inspector states that successors do not shift. With "none" it does not. Opening the view performs no mutation.
- [ ] **Step 4: Run** `vitest tests/gantt-mapping.test.ts tests/gantt-tracks.test.ts tests/gantt-view.test.ts tests/gantt-detail.test.ts`. Expected: fail.
- [ ] **Step 5: Implement mapping and wiring.** The start must be missing, not malformed. Pass `mapped.fixedStart` to `replaceScheduleGuards` before the model reaches the chart. Allow the plan finish edit only when `canEditEnd` allows it and the End property has the `note.` prefix.
- [ ] **Step 6: Implement drawing.** Draw the plan diamond with the native bar's `::after` and the lead-in with `::before`, positioned by `--unimian-milestone-x`. Both then follow a drag. Set the variable on every draw, outside the per-row render cache, because horizontal scrolling remounts the wrap without changing the row. The library hides these pseudo-elements with `.compact`, `.no-resize` and hover rules, so use `.unimian-gantt .gantt-task-bar.unimian-gantt-milestone::after` (and `::before`) and set size, background, opacity and transform explicitly. Hide the bar's surface, progress fill and resize marks, and keep the library's 24 px minimum width. Draw baseline, forecast and actual markers in the existing track layer. Date values center on the finish day, minute values on the instant. Show hover, selection and dependency-conflict outlines on the diamond.
- [ ] **Step 7: Run** the Step 4 command plus `vitest tests/gantt-writeback.test.ts tests/gantt-core-cascade.test.ts tests/gantt-core-phases.test.ts tests/performance.test.ts` and the task checks. Expected: pass.
- [ ] **Step 8: Commit** `feat(gantt): draw deadlines and events as milestones`.

### P1-T10: Documentation and integration

**Depends on:** T9. **Parallel with:** none.

**Files:** Modify `docs/specs/gantt-schedule-health.md` (status only), `docs/specs/gantt-schedule-tracking.md`, `docs/specs/gantt.md`, `README.md`, `docs/handoff/current.md`.

- [ ] **Step 1: Update the tracking specification.** Replace the performance and "At risk when it starts late" rules with a link to the health table. Update caption placement, the renamed toggle, inspector editing, the two milestone values and finish-only milestones.
- [ ] **Step 2: Update the Gantt contract** for the new option and the rule that an actual, forecast or finish-only milestone edit changes one property. Update the README property guide's Milestone, Actual work and Forecast rows.
- [ ] **Step 3: Verify the whole package** in the sandbox: `tsc --noEmit`, Biome, ESLint, rumdl, full Vitest, production build, `verify-build-artifacts.mjs` and conformance. Expected: every command exits 0. Fix failures in the task that owns the code.
- [ ] **Step 4: Record** the commit, exact results and the native checks still open in the handoff: both themes with a red and a green category, narrow pane, popout, keyboard only, all scales, scrolling, phase drag with a finish-only milestone, milestone diamonds at coarse zoom and after horizontal scrolling, with and without a stored start, and note YAML before and after each edit. Do not claim native acceptance.
- [ ] **Step 5: Commit** `docs(gantt): document schedule health`.

## Specification coverage

| Specification | Tasks |
| --- | --- |
| §4.1–4.3 rules and examples | T2 |
| §4.4 presentation | T3, T6 |
| §5.1 layout | T7 |
| §5.2 editing | T4, T5, T8 |
| §5.3 prompts | T4, T7, T8 |
| §6.1 classification | T1 |
| §6.2 drawing | T9 |
| §6.3 milestones without a start | T5, T9 |
| §7 boundaries and §8 acceptance | All tasks, T10 |
