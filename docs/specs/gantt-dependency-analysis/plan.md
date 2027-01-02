# Gantt Dependency Analysis Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Report conflicts for FS, SS, FF and SF links, then show float, deadline reserve and critical work.

**Architecture:** Pure rules in `src/core/gantt/` consume chart tasks plus a `TaskFacts` map. One adapter builds those facts from Package 1 schedule data. The view only combines results, adds classes and passes them to the dependency section.

**Tech Stack:** TypeScript strict, Preact, Vitest, happy-dom, `@jaeungkim/gantt-chart` 1.7.0.

**Spec:** [docs/specs/gantt-dependency-analysis.md](../gantt-dependency-analysis.md). Shared exports: [roadmap](../../../tasks/gantt/packages/roadmap.md).

## Global Constraints

- The specification is a draft. Do not start until the maintainer approves it and P0 is committed.
- Write nothing to notes. Do not change grants, write-back, link editing or `dependencyShift`.
- `src/core/gantt/` must not import `obsidian` or anything from `src/views/`.
- Times are floating UTC milliseconds. Finishes are exclusive. Calendar days only.
- `ganttCriticalPath` defaults to `false`. When off, never call `analyzeCriticalPath`.
- No red for critical style. No hardcoded colors. Sentence case. English and Indonesian labels.
- `TaskFacts` from `buildTaskFacts` is the only source for finished work, milestone kinds and observed dates.
- Every task ends with type checking, lint and its focused tests (`CHECK` below).
- Keep the SPDX header in new files. Run repository code only in the strict sandbox from the handoff.

`TEST <files>` below means `node scripts/run-vitest.mjs --configLoader runner --maxWorkers=4 <files>` in that sandbox.
`CHECK` means `pnpm run typecheck`, `pnpm run lint` and `pnpm run lint:obsidian` in that sandbox, all exiting 0.
Commit steps apply only after the maintainer authorizes commits on the feature branch.

## Review Focus

1. **Show progress** off with a finished predecessor: it must not look unfinished (P2-T6).
2. The same pair linked by FS and FF: both results listed, one bar style, one Blocks identity (P2-T2).
3. Chart dates after an edit end in `Z` while others do not: results must match (P2-T1).
4. A deadline inside a phase that is linked onward: it must not move, merge networks or cap float (P2-T3).
5. Work after a broken link must not show free time (P2-T3).
6. An undated phase note with stored links: checked, but never moved or written (P2-T6).
7. Turning the option off after use: critical classes and text must disappear (P2-T7).

## Order

```text
P2-T1 ─┬─ P2-T2 ──────────┐
       ├─ P2-T4 ──────────┤
       ├─ P2-T5 (P1-T1) ──┴─ P2-T6 (P1-T9) ─┐
       └─ P2-T3 ────────────────────────────┴─ P2-T7 ── P2-T8 (P1-T10)
```

**Before Package 1 finishes:** P2-T1, then P2-T2, P2-T3 and P2-T4 in parallel. P2-T5 needs only `MilestoneKind`
from P1-T1. P2-T6 needs P1-T9 and can run beside P1-T10.
**Merge order:** develop P2-T2 early, but merge it immediately before P2-T6. On its own it would show new
conflicts without explaining them. P2-T6 alone is a shippable conflict-reporting stage.

---

### P2-T1: Link rules and task facts type

**Depends on:** P0. **Parallel with:** all Package 1 tasks.

**Files:** Create `src/core/gantt/dependencyRules.ts`, `src/core/gantt/taskFacts.ts`. Test `tests/gantt-core-dependency-rules.test.ts`.

**Interfaces — Produces:**

```ts
// dependencyRules.ts
export interface DateSpan { start: number; end: number } // ms, end exclusive
export function dateSpan(task: Pick<Task, "startDate" | "endDate">, milestone?: boolean): DateSpan;
export function dependencyGap(type: DependencyType, predecessor: DateSpan, successor: DateSpan): number;
export function requiredShift(type: DependencyType, predecessor: DateSpan, successor: DateSpan): number;
// taskFacts.ts (types only in this task)
export type MissingReason = "hidden" | "unscheduled" | "unresolved";
export interface MissingPredecessor { target: string; reason: MissingReason }
export interface LinkCoverage {
	missing: ReadonlyMap<string, readonly MissingPredecessor[]>;  // by successor
	undatedSuccessors: ReadonlyMap<string, readonly string[]>;    // by predecessor
	undatedChildren: ReadonlyMap<string, readonly string[]>;      // by phase row
}
export interface TaskFacts {
	kind: "work" | "deadline" | "event";
	finished: boolean;
	startObserved: boolean;
	start?: number;      // observed actual start, ms
	finish?: number;     // observed actual finish, otherwise current forecast; exclusive ms
	outdated: boolean;   // specification §5.4; always false without a cutoff
	unreadable: boolean; // open, with a malformed actual or forecast date
}
```

- [ ] **Step 1: Write the failing tests**

```ts
const DAY = 86_400_000;
const span = (startDate: string, endDate: string, milestone = false) =>
	dateSpan({ startDate, endDate }, milestone);
const A = span("2026-01-05", "2026-01-10"); // January 5–9

it.each([
	["FS", span("2026-01-10", "2026-01-13"), span("2026-01-09", "2026-01-12")],
	["SS", span("2026-01-05", "2026-01-08"), span("2026-01-04", "2026-01-07")],
	["FF", span("2026-01-07", "2026-01-10"), span("2026-01-06", "2026-01-09")],
	["SF", span("2026-01-02", "2026-01-05"), span("2026-01-01", "2026-01-04")],
] as const)("%s accepts equality and reports a one-day shortfall", (type, equal, early) => {
	expect(requiredShift(type, A, equal)).toBe(0);
	expect(dependencyGap(type, A, early)).toBe(-DAY);
	expect(requiredShift(type, A, early)).toBe(DAY);
});
it("compares mixed precision and ignores the library's trailing Z", () => {
	const timed = span("2026-01-05T09:00", "2026-01-10T17:00");
	expect(requiredShift("FS", timed, span("2026-01-10T17:00:00.000Z", "2026-01-11T00:00:00.000Z"))).toBe(0);
	expect(requiredShift("FS", timed, span("2026-01-10", "2026-01-11"))).toBe(17 * 3_600_000);
});
it("treats a milestone as the end of its finish day", () => {
	const milestone = span("2026-01-09", "2026-01-10", true);
	expect(milestone.start).toBe(milestone.end);
	expect(requiredShift("FS", A, milestone)).toBe(0);
	expect(requiredShift("FS", milestone, span("2026-01-09", "2026-01-11"))).toBe(DAY);
});
it("counts a daylight-saving day as one calendar day", () => {
	expect(requiredShift("FS", span("2026-03-28", "2026-03-30"), span("2026-03-29", "2026-03-31"))).toBe(DAY);
});
```

- [ ] **Step 2:** `TEST tests/gantt-core-dependency-rules.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3:** Implement the signatures. Parse a plain date as UTC midnight and an unzoned time as UTC. `requiredShift` is `Math.max(0, -gap)`, normalized so it never returns `-0`.
- [ ] **Step 4:** Run the same command and `CHECK`. Expected: PASS.
- [ ] **Step 5:** Commit `feat: add typed dependency rules`.

### P2-T2: Conflicts and waiting for all types

**Depends on:** P2-T1. **Parallel with:** P2-T3, P2-T4, P2-T5 and Package 1. **Merge:** immediately before P2-T6.

**Files:** Modify `src/core/gantt/dependencyStatus.ts`. Test `tests/gantt-core-dependency-status.test.ts`.

**Interfaces:**

- Consumes: `dateSpan`, `requiredShift`, `TaskFacts`.
- Produces:

```ts
export interface DependencyViolation { type: DependencyType; predecessorId: string; shortfall: number }
export interface DependencyStatus {
	blocks: string[];      // unique successor ids, all types
	dependsOn: string[];   // unique predecessor ids, all types
	incomplete: string[];  // FS only
	conflicts: string[];   // unique predecessor ids found in violations
	violations: DependencyViolation[];
}
export interface DependencyStatusOptions {
	trackCompletion: boolean;
	facts?: ReadonlyMap<string, TaskFacts>;
}
```

Without a fact, use the current rule: work, finished when `(progress ?? 0) >= 100`.

- [ ] **Step 1: Write the failing tests** using the file's `task` helper and `const DAY = 86_400_000`.

```ts
const fact = (value: Partial<TaskFacts> = {}): TaskFacts => ({
	kind: "work", finished: false, startObserved: false, outdated: false, unreadable: false, ...value,
});
it("reports every violated type for one pair and lists the pair once", () => {
	const status = computeDependencyStatus([
		task("A", "2026-10-05", "2026-10-10"),
		task("B", "2026-10-04", "2026-10-08", {
			dependencies: [{ targetId: "A", type: "FS" }, { targetId: "A", type: "FF" }],
		}),
	], { trackCompletion: false });
	expect(dependencyStatusOf(status, "B").violations).toEqual([
		{ type: "FS", predecessorId: "A", shortfall: 6 * DAY },
		{ type: "FF", predecessorId: "A", shortfall: 2 * DAY },
	]);
	expect(dependencyStatusOf(status, "B").conflicts).toEqual(["A"]);
	expect(dependencyStatusOf(status, "A").blocks).toEqual(["B"]);
});
it("waits only on unfinished FS predecessors that are not deadlines", () => {
	const facts = new Map([
		["Done", fact({ finished: true })],
		["Deadline", fact({ kind: "deadline" })],
		["Event", fact({ kind: "event" })],
	]);
	const status = computeDependencyStatus([
		...["Done", "Deadline", "Event", "Other"].map((id) => task(id, "2026-10-01", "2026-10-02")),
		task("B", "2026-10-05", "2026-10-08", {
			dependencies: [...fs("Done", "Deadline", "Event"), { targetId: "Other", type: "SS" }],
		}),
	], { trackCompletion: true, facts });
	expect(dependencyStatusOf(status, "B").incomplete).toEqual(["Event"]);
});
it("lets work finish on a milestone date", () => {
	const status = computeDependencyStatus([
		task("A", "2026-10-01", "2026-10-06"),
		task("M", "2026-10-05", "2026-10-06", { dependencies: fs("A") }),
	], { trackCompletion: false, facts: new Map([["M", fact({ kind: "event" })]]) });
	expect(dependencyStatusOf(status, "M").violations).toEqual([]);
});
```

Add a test that a self-link and a predecessor absent from the task array yield no status entry.

- [ ] **Step 2:** `TEST tests/gantt-core-dependency-status.test.ts`. Expected: new cases FAIL, existing cases pass.
- [ ] **Step 3:** Implement. Keep dependency order in `violations`. Leave `annotateDependencyStatus` driven by `incomplete` and `conflicts`. Update stale FS-only comments.
- [ ] **Step 4:** Run the same command and `CHECK`. Expected: PASS with existing cases unmodified.
- [ ] **Step 5:** Commit `feat: check all dependency types for conflicts`.

### P2-T3: Critical path calculation

**Depends on:** P2-T1. **Parallel with:** P2-T2, P2-T4 and Package 1.

**Files:** Create `src/core/gantt/criticalPath.ts`. Test `tests/gantt-core-critical-path.test.ts`.

**Interfaces:**

- Consumes: `dateSpan`, `dependencyGap`, `TaskFacts`, `LinkCoverage`, `MissingReason`.
- Produces:

```ts
export interface CriticalPathInput {
	tasks: readonly Task[];
	facts: ReadonlyMap<string, TaskFacts>;
	coverage: LinkCoverage;
}
export type IncompleteReason =
	| { kind: "cycle"; taskIds: string[] }
	| { kind: "phase-link"; taskId: string; predecessorId: string; type: DependencyType }
	| { kind: "missing"; taskId: string; target: string; reason: MissingReason }
	| { kind: "undated-successor" | "undated-child"; taskId: string; target: string }
	| { kind: "unreadable-date"; taskId: string };
export interface OutOfSequenceLink { predecessorId: string; successorId: string; type: DependencyType }
export interface CriticalNetwork {
	taskIds: string[];
	finish?: number;             // N, exclusive ms; absent when all finished or incomplete
	incomplete: IncompleteReason[];
	outdated: string[];
	outOfSequence: OutOfSequenceLink[];
}
export interface CriticalTask {
	network: number;             // index into networks
	state: "critical" | "float" | "finished" | "incomplete" | "out-of-sequence" | "single";
	float?: number;              // rounded ms, push subtracted; only for critical and float
	push?: number;               // rounded ms; present when above 0
	reserve?: { deadlineId: string; value: number }; // push subtracted; also for single
}
export interface CriticalPathResult {
	tasks: ReadonlyMap<string, CriticalTask>; // no phases, deadlines or unlinked tasks
	networks: readonly CriticalNetwork[];
}
export function analyzeCriticalPath(input: CriticalPathInput): CriticalPathResult;
```

- [ ] **Step 1: Write the failing tests.** Helper `t(id, start, inclusiveEnd, dependencies = [], overrides = {})` builds a March 2026 Date task from day numbers, storing `inclusiveEnd + 1`. Helper `run(tasks, facts = {}, coverage = {})` converts records to maps and fills absent coverage maps. Helper `values(result)` returns `{ id: [floatDays, reserveDays] }` for every returned task, with `undefined` for absent numbers. `days(ms)` divides by 86,400,000. `fact` matches P2-T2.

```ts
const project = [
	t("Survei", 2, 5), t("Desain", 6, 10, fs("Survei")), t("Izin", 6, 8),
	t("Konstruksi", 11, 20, fs("Desain", "Izin")), t("Serah terima", 21, 22, fs("Konstruksi")),
	t("Tenggat", 25, 25, fs("Serah terima")),
];
const deadline = { Tenggat: fact({ kind: "deadline" }) };

it("matches the specified project", () => {
	const { tasks, networks } = run(project, deadline);
	const read = (id: string) => [days(tasks.get(id)!.float!), days(tasks.get(id)!.reserve!.value)];
	expect(["Survei", "Desain", "Izin", "Konstruksi", "Serah terima"].map(read))
		.toEqual([[0, 3], [0, 3], [2, 5], [0, 3], [0, 3]]);
	expect(tasks.get("Izin")!.state).toBe("float");
	expect(tasks.get("Konstruksi")!.state).toBe("critical");
	expect(tasks.has("Tenggat")).toBe(false);
	expect(networks[0]!.finish).toBe(Date.UTC(2026, 2, 23));
});
it("pushes delay through a broken link and reports every task", () => {
	const moved = project.map((task) =>
		task.id === "Konstruksi" ? t("Konstruksi", 16, 25, fs("Desain", "Izin")) : task);
	const result = run(moved, deadline);
	expect(values(result)).toEqual({
		Survei: [3, 3], Desain: [3, 3], Izin: [5, 5], Konstruksi: [-2, -2], "Serah terima": [-2, -2],
	});
	expect(result.networks[0]!.finish).toBe(Date.UTC(2026, 2, 26));
	expect(days(result.tasks.get("Serah terima")!.push!)).toBe(5);
	expect(result.tasks.get("Serah terima")!.state).toBe("critical");
});
it("pushes delay from a current forecast", () => {
	const done = fact({ finished: true, startObserved: true });
	const result = run(project, {
		...deadline, Survei: done, Desain: done, Izin: done,
		Konstruksi: fact({ startObserved: true, start: Date.UTC(2026, 2, 11), finish: Date.UTC(2026, 2, 26) }),
	});
	expect(values(result)).toEqual({
		Survei: [undefined, undefined], Desain: [undefined, undefined], Izin: [undefined, undefined],
		Konstruksi: [-2, -2], "Serah terima": [-2, -2],
	});
});
it("withholds values before work that started out of sequence", () => {
	const result = run(project, {
		...deadline, Izin: fact({ finished: true, startObserved: true }),
		Konstruksi: fact({ startObserved: true, start: Date.UTC(2026, 2, 11) }),
	});
	expect(values(result)).toEqual({
		Survei: [undefined, undefined], Desain: [undefined, undefined], Izin: [undefined, undefined],
		Konstruksi: [0, 3], "Serah terima": [0, 3],
	});
	expect(result.tasks.get("Desain")!.state).toBe("out-of-sequence");
	expect(result.tasks.get("Survei")!.state).toBe("out-of-sequence");
	expect(result.networks[0]!.outOfSequence).toEqual([
		{ predecessorId: "Desain", successorId: "Konstruksi", type: "FS" },
	]);
});
it("rounds each Date task before its predecessors use it", () => {
	const timed = (id: string, startDate: string, endDate: string, dependencies = fs()) =>
		({ ...t(id, 1, 1, dependencies), startDate, endDate });
	const result = run([
		timed("A", "2026-03-05T00:00", "2026-03-06T00:00"),
		t("B", 6, 6, fs("A")),
		timed("C", "2026-03-07T17:00", "2026-03-07T18:00", fs("B")),
	]);
	expect(["A", "B", "C"].map((id) => result.tasks.get(id)!.float)).toEqual([0, 0, 0]);
});
it.each([["FS", -2], ["SS", 2], ["FF", 3], ["SF", 7]] as const)("uses the %s boundaries", (type, expected) => {
	const result = run([
		t("A", 2, 5), t("B", 4, 8, [{ targetId: "A", type }]), t("C", 9, 20, fs("B")),
	]);
	expect(days(result.tasks.get("A")!.float!)).toBe(expected);
	expect(["B", "C"].map((id) => days(result.tasks.get(id)!.float!)))
		.toEqual(type === "FS" ? [-2, -2] : [0, 0]);
});
```

Add one named test for each row:

| Test | Input | Assertion |
| --- | --- | --- |
| ignores fixed starts | A→B SS from the four-type case, A `startObserved` | A float is 15 days |
| excludes finished work | Survei `finished` | state `finished`, no float; Desain remains 0 |
| pushes from a late actual finish | Survei, Izin finished; Desain finished with `finish` March 16 00:00 | Konstruksi and Serah terima: push 5, float −5, reserve −2 |
| keeps outdated work | Izin `outdated` | float 2; network `outdated` is `["Izin"]` |
| separates networks | Add an unrelated linked pair, X 2–3 → Y 4–31 | Project floats unchanged; two networks |
| does not merge at a deadline | X→Tenggat and project→Tenggat | X is `single` with a reserve; two networks |
| merges at an event | X→Event→Survei | One network |
| excludes unlinked work | One task without links | Absent from `tasks` |
| rejects cycles | A↔B, plus the project | A and B `incomplete`; project unchanged |
| rejects a self-link | A→A | A `incomplete`, reason `cycle` |
| reports missing work | `missing` hidden link on Desain | Whole project network `incomplete`, reason retained |
| reports undated successors | `undatedSuccessors` on Izin | Project `incomplete`, kind `undated-successor` |
| applies a phase's missing link to its leaves | `missing` on phase P with open leaves L1, L2, no other links | L1 and L2 in one `incomplete` network |
| rejects undated children | `undatedChildren` on P, FS P→B; repeat with FS B→P | `incomplete`, kind `undated-child` |
| rejects unreadable evidence | Izin `unreadable` | Project `incomplete`, kind `unreadable-date` |
| ignores missing history | `missing` hidden link on Desain, Desain `finished` | Network not incomplete |
| expands exact phase links | Phase P with leaves L1 2–5 and L2 2–8, FS P→B 9–10 | L1 float 3, L2 float 0; P absent |
| rejects inexact phase links | SS P→B | reason `phase-link` |
| ignores a phase's deadline | Deadline leaf on day 30 in P, FS P→B | L2 float 0; no reserve from that leaf |
| rounds Date push up | Timed A ends March 6 17:00, FS to Date B March 6 | B push 1 day |
| pushes an event | A 2–8, FS to event on day 5 | Event push 3 days |
| keeps deadlines fixed | Deadline day 5 with FS to B on day 3 | B has no push and is absent from `tasks` |
| pushes across a phase link | L1 2–5, L2 2–8 in P, FS P→B 7–8 | L1 float 1, L2 float −2, B push 2 and float −2 |
| keeps minutes | Timed A ends 09:00, timed B starts 09:30 | A float 30 minutes when B float is 0 |

Add a scale test: 2,000 leaves in two phases linked phase-to-phase FS. Assert correct floats and that 20 runs finish in under 2 seconds.

- [ ] **Step 2:** `TEST tests/gantt-core-critical-path.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3:** Implement specification §5.

Fixed algorithm choices:

1. Phases are ids referenced as `parentId` by another task in `tasks`. Leaves are descendants without children.
2. Build networks from every link, including fixed ones, but skip links that touch a deadline. Ignore links whose predecessor is absent, because `coverage` covers them. A phase with a coverage entry connects all its open leaves.
3. Represent an exact phase link with one junction. Backward, it holds the minimum late boundary of its target leaves. Forward, it holds the maximum pushed boundary of its source leaves. Do not create leaf-to-leaf pairs. If any target leaf's boundary is fixed, every source leaf with an open boundary is out of sequence.
4. Detect cycles before dropping fixed links. An incomplete network skips the remaining steps.
5. Process successors before predecessors for room, then predecessors before successors for push. Never use a pushed value to calculate room.
6. Out-of-sequence tasks and their open upstream tasks return no numbers. They still push later work through counted links.
7. For a task whose two strings are both 10 characters long, apply `Math.floor` by day to room and `Math.ceil` by day to push when that task is processed, before neighbors read them. Normalize `-0`.
8. Return a network with one non-deadline task only when it links to a deadline or has an incomplete reason. Break equal reserves by deadline id.

- [ ] **Step 4:** Run the same command and `CHECK`. Expected: PASS.
- [ ] **Step 5:** Commit `feat: calculate float and deadline reserve`.

### P2-T4: Classify predecessors outside the chart

**Depends on:** P2-T1 for `LinkCoverage`. **Parallel with:** P2-T2, P2-T3 and Package 1.

**Files:** Create `src/core/gantt/linkCoverage.ts`. Test `tests/gantt-core-link-coverage.test.ts`.

**Interfaces — Produces:**

```ts
export interface UndatedNote { dependencies: readonly TaskDependency[]; parentId: string | null }
export function findMissingPredecessors(
	tasks: readonly Task[],
	unscheduledIds: ReadonlySet<string>,
	unresolved: readonly { path: string; target: string }[],
): Map<string, MissingPredecessor[]>;
export function buildLinkCoverage(input: {
	tasks: readonly Task[]; // phase rows include their stored links
	unscheduledIds: ReadonlySet<string>;
	unresolved: readonly { path: string; target: string }[];
	undated: ReadonlyMap<string, UndatedNote>; // unscheduled notes without a chart row
	finishedIds: ReadonlySet<string>;          // may include undated notes
}): LinkCoverage;
```

Verified in code: `mapSnapshotsToGanttTasks` keeps a dependency whose note resolves, even if that note is not in the view. Its `targetId` is then absent from `mapped.tasks`. If that path is in `mapped.unscheduled`, it lacks a planned start. Otherwise the view's filter hides it. Links that resolve to no note appear only in `mapped.unresolved`. An undated note stops being mapped before its links are parsed, so P2-T6 adds the `undated` map.

- [ ] **Step 1: Write the failing test**

```ts
it("distinguishes hidden, unscheduled and unresolved predecessors", () => {
	const missing = findMissingPredecessors(
		[task("A.md"), task("B.md", ["A.md", "Hidden.md", "Undated.md"])],
		new Set(["Undated.md"]),
		[{ path: "B.md", target: "Typo" }, { path: "Undated.md", target: "Other" }],
	);
	expect([...missing]).toEqual([["B.md", [
		{ target: "Hidden.md", reason: "hidden" },
		{ target: "Undated.md", reason: "unscheduled" },
		{ target: "Typo", reason: "unresolved" },
	]]]);
});
```

Add a test that the same missing target under FS and FF appears once. Then test `buildLinkCoverage`:

```ts
const coverage = buildLinkCoverage({
	tasks: [task("A.md"), task("Phase.md")],
	unscheduledIds: new Set(["U.md", "Done.md"]), unresolved: [],
	undated: new Map([
		["U.md", { dependencies: fs("A.md"), parentId: "Phase.md" }],
		["Done.md", { dependencies: fs("A.md"), parentId: "Phase.md" }],
	]),
	finishedIds: new Set(["Done.md"]),
});
expect([...coverage.undatedSuccessors]).toEqual([["A.md", ["U.md"]]]);
expect([...coverage.undatedChildren]).toEqual([["Phase.md", ["U.md"]]]);
```

- [ ] **Step 2:** `TEST tests/gantt-core-link-coverage.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3:** Implement. Omit entries whose successor is not a chart task.
- [ ] **Step 4:** Run the same command and `CHECK`. Expected: PASS.
- [ ] **Step 5:** Commit `feat: classify dependencies outside the chart`.

### P2-T5: Build facts from schedule data

**Depends on:** P2-T1; `MilestoneKind` from P1-T1. **Parallel with:** P2-T2 to T4 and the rest of Package 1.

**Files:** Modify `src/core/gantt/taskFacts.ts`. Test `tests/gantt-core-task-facts.test.ts`.

**Interfaces — Produces:**

```ts
export function buildTaskFacts(
	tasks: readonly Task[],
	schedules: ReadonlyMap<string, ScheduleInput>, // cutoff already applied; empty without tracking
	progress: ReadonlyMap<string, number>,         // stored progress, independent of Show progress
	options: { actualStartMapped: boolean },
): Map<string, TaskFacts>;
```

This is the shared facts source for Packages 2 and 3. It must work with tracking off (empty `schedules`) and Show progress off. It does not call P1's `observedFinish` or `currentForecast`, because those reject a date whose precision differs from the cutoff. When precision matches, results must agree with them.

- [ ] **Step 1: Write the failing tests.** Each uses a March 2–10 task, cutoff `2026-03-06` and `actualStartMapped: true` unless stated. "Observed start" means `actualStart: "2026-03-02"`.

| Test | Input | Assertion |
| --- | --- | --- |
| finished by evidence | `actualEnd: "2026-03-05"`, no progress | `finished: true`, `finish` is March 6 00:00 UTC |
| finished by progress | progress 100, empty `schedules` | `finished: true`, `kind: "work"`, `outdated: false` |
| tracking off, open | empty `schedules` and `progress` | open work, `outdated: false`, `unreadable: false` |
| ignores future evidence | `actualStart` and `actualEnd` on March 7 | `finished: false`, `startObserved: false` |
| current forecast | `actualStart: "2026-03-04"`, `forecastEnd: "2026-03-12"` | `finish` is March 13 00:00 UTC, `start` is March 4 00:00 UTC |
| stale forecast | `forecastEnd: "2026-03-05"` | `finish` undefined |
| passed finish | observed start, cutoff March 11 | `outdated: true` |
| due date | observed start, cutoff March 10 | `outdated: false` |
| forecast clears passed date | cutoff March 11, forecast March 13 | `outdated: false` |
| passed start | no actual start, cutoff March 3 | `outdated: true` |
| start due today | no actual start, cutoff March 2 | `outdated: false` |
| start not mapped | no actual start, `actualStartMapped: false` | `outdated: false` |
| passed start with forecast | no actual start, forecast March 12 | `outdated: false` |
| timed forecast | forecast `2026-03-12T15:00`, timed cutoff | `finish` is March 12 15:00 UTC |
| Date forecast, timed work | `actualStart: "2026-03-04T09:00"`, forecast `2026-03-12`, cutoff `2026-03-06T12:00` | `finish` is March 13 00:00 UTC, `startObserved: true` |
| timed forecast, Date cutoff | forecast `2026-03-06T08:00`, cutoff `2026-03-06` | `finish` is March 6 08:00 UTC |
| timed finish, Date cutoff | `actualEnd: "2026-03-06T17:00"`, cutoff `2026-03-06` | `finished: true` |
| malformed forecast | observed start, `forecastEnd: "Invalid date"` | `unreadable: true`, `finish` undefined |
| finished ignores malformed forecast | progress 100, `forecastEnd: "Invalid date"` | `unreadable: false` |
| milestone kinds | `milestone: "deadline"` and `"event"` | matching `kind`; a deadline is never `finished` or `outdated` |
| malformed actual start | `actualStart: "bad"` | `startObserved: false`, `unreadable: true` |

- [ ] **Step 2:** `TEST tests/gantt-core-task-facts.test.ts`. Expected: FAIL, `buildTaskFacts` is not exported.
- [ ] **Step 3:** Implement. Parse every date with `scheduleMinute`. If a date and the cutoff have different precision, compare calendar days. A finished task sets `startObserved: true`. Return one fact per task.
- [ ] **Step 4:** Run the same command and `CHECK`. Expected: PASS.
- [ ] **Step 5:** Commit `feat: derive dependency facts from schedule evidence`.

### P2-T6: Show conflicts in the view and inspector

**Depends on:** P2-T2, P2-T4, P2-T5; P1-T9. **Parallel with:** P2-T3, P1-T10.

**Files:** Modify `src/views/gantt/taskMapping.ts`, `src/views/gantt/BasesGanttView.ts`, `src/views/gantt/detailDependencies.ts`, `src/views/gantt/detailPanel.ts`, `src/views/gantt/scheduleText.ts`, `src/views/gantt/options.ts`, `src/styles/views/gantt.css`. Test `tests/gantt-view.test.ts`, `tests/gantt-detail.test.ts`, `tests/gantt-mapping.test.ts`.

**Interfaces:**

- Consumes: P2-T2, T4 and T5 exports.
- Produces: extend `GanttDependencyInfo` in place, keeping Package 1's fields:

```ts
violations: readonly DependencyViolation[];
missing: readonly MissingPredecessor[];
dependencies: readonly TaskDependency[]; // replaces task.dependencies as the list source
```

`GanttMappingResult` gains:

```ts
/** Links stored on undated phase notes, by chart row. Not set on the chart task. */
phaseDependencies: ReadonlyMap<string, readonly TaskDependency[]>;
/** Undated notes without a chart row. parentId is the nearest ancestor that has one. */
undated: ReadonlyMap<string, UndatedNote>;
```

Keep these phase links off the chart task in all three packages. Today's cascade treats a linked phase row as movable, so setting them would shift the row and, with **Write phase dates** on, could create its start date. These links appear in checks and the inspector, read-only and without an arrow.

`src/views/gantt/scheduleText.ts` gains `formatShift(ms: number, indonesian: boolean): string`, returning `2 days`, `1 day`, `17 h`, `1 h 30 min`, or `2 hari`, `17 jam`, `1 jam 30 mnt`.

- [ ] **Step 1: Write the failing tests**

```ts
// gantt-detail: B depends on A by FF, with a two-day shortfall
expect(section.textContent).toContain("Finishes 2 days too early");
expect(heading.textContent).toContain("1 conflict");
// missing: [{ target: "Hidden.md", reason: "hidden" }]
expect(section.textContent).toContain("Not checked · outside this view");
// no violation and predecessor in the chart
expect(section.textContent).toContain("Satisfied");
```

In `gantt-view.test.ts`, extend the harness to accept several entries and a link resolver, then assert:

- An FF conflict adds `CONFLICT_CLASS` to the successor's chart task.
- With `ganttShowProgress: false` and predecessor progress 100, the successor lacks `BLOCKED_CLASS`.
- With only Actual end mapped and observed, the successor lacks `BLOCKED_CLASS`. Without that value it has it.
- An undated phase note with FS to A, whose child starts before A finishes, has `CONFLICT_CLASS`, lists A in the inspector, and has no `dependencies` on its chart task.
- A phase stored as March 1–31 with children March 2–5, linked FS to a task on March 6, produces no conflict. With a child ending March 8 it produces a 3-day conflict on that task.
- No mutation spy is called on load, refresh or filter change.

In `gantt-mapping.test.ts`, assert that an undated phase note appears in `phaseDependencies`, a childless undated note appears in `undated` with its links and nearest row, an unresolved link on the phase is reported, and one on the childless note is not.

- [ ] **Step 2:** `TEST tests/gantt-detail.test.ts tests/gantt-view.test.ts tests/gantt-mapping.test.ts`. Expected: new cases FAIL.
- [ ] **Step 3:** Wire the data. Read progress with `parseGanttProgress` from each entry, without the display flag. Build facts after `withScheduleCutoff`. For checks only, copy `mapped.tasks`, run `rollUpPhaseDates` on the copy with the ids that have children, then merge `phaseDependencies`. Annotate and render the original tasks, and keep them as the writer's baseline. Set `trackCompletion` when Progress is mapped, or tracking is on and Actual end is mapped. Show the type in both lists. Rename the option suffix `(display only)` to `(read only)`. Keep the mixed-view edit restrictions.
- [ ] **Step 4:** Run the same command and `CHECK`. Expected: PASS.
- [ ] **Step 5:** Commit `feat: show conflicts for every dependency type`.

### P2-T7: Show the critical path

**Depends on:** P2-T3, P2-T6; P1 `MILESTONE_CLASS`. **Parallel with:** none.

**Files:** Modify `src/core/gantt/criticalPath.ts`, `src/views/gantt/options.ts`, `src/views/gantt/legacyOptions.ts`, `src/views/gantt/BasesGanttView.ts`, `src/views/gantt/detailDependencies.ts`, `src/views/gantt/scheduleText.ts`, `src/styles/views/gantt.css`. Test `tests/gantt-core-critical-path.test.ts`, `tests/gantt-view.test.ts`, `tests/gantt-detail.test.ts`, `tests/gantt-mapping.test.ts`, `tests/gantt-legacy-options.test.ts`.

**Interfaces — Produces:**

```ts
export const CRITICAL_CLASS = "unimian-gantt-critical";
export function annotateCriticalPath(tasks: Task[], result: CriticalPathResult | null): Task[];
// GanttOptions
criticalPath: boolean; // key ganttCriticalPath, label "Show critical path", Layout group, default false
// GanttDependencyInfo
critical?: { task: CriticalTask; network: CriticalNetwork; name: (id: string) => string };
```

- [ ] **Step 1: Write the failing tests**

```ts
expect(options().criticalPath).toBe(false);
const marked = annotateCriticalPath(tasks, result);
expect(marked.find((task) => task.id === "Konstruksi")!.className).toContain(CRITICAL_CLASS);
expect(marked.find((task) => task.id === "Izin")).toBe(tasks.find((task) => task.id === "Izin"));
expect(annotateCriticalPath(marked, null).some((task) => task.className?.includes(CRITICAL_CLASS))).toBe(false);
// inspector, network finish March 23 00:00 exclusive
expect(section.textContent).toContain("Float to 22 Mar");
expect(section.textContent).toContain("Reserve to Tenggat");
expect(heading.textContent).toContain("Critical");
```

Also assert: a pushed task shows "Pushed 5 days by earlier work"; an out-of-sequence task shows "Out of sequence", names Konstruksi and shows no numbers; an incomplete network shows each reason and no numbers; an outdated network shows "Some dates have passed" and the task name; a `single` task shows reserve only; Indonesian output uses "Kritis"; enabling then disabling the option on one view clears the class; existing class tokens survive.

- [ ] **Step 2:** `TEST` the five files above. Expected: new cases FAIL.
- [ ] **Step 3:** Implement. Pass the rolled-up, link-merged copy from P2-T6 to `analyzeCriticalPath`, with `buildLinkCoverage` output. Annotate after dependency status. Use a 3px outline in `var(--text-normal)`. Prefix `.gantt-task-name` through `::before`, reading the translated word from a CSS custom property set on the view container. Let the conflict outline win when both apply. For `MILESTONE_CLASS`, outline the diamond instead of its hidden bar.
- [ ] **Step 4:** Run the same command and `CHECK`. Expected: PASS.
- [ ] **Step 5:** Commit `feat: show the critical path`.

### P2-T8: Integration evidence and documentation

**Depends on:** P2-T7, P1-T10. **Parallel with:** none.

**Files:** Modify `tests/performance.test.ts`, `docs/specs/gantt-dependency-analysis.md`, `docs/specs/gantt.md` §3.5.1 and §3.6, `README.md`, `tasks/gantt/dependency-task-logic.md`, `docs/handoff/current.md`.

- [ ] **Step 1:** Extend the existing 2,000-task test: chain each task to the previous one by FS, enable `ganttCriticalPath`, and assert the render stays within that test's existing budget.
- [ ] **Step 2:** Document the option, both values, Incomplete reasons and the known limit in §5.4. Update `gantt.md` §3.5.1 to all four types and the finished rule, and remove statements that conflicts are FS-only.
- [ ] **Step 3:** In the sandbox, run typecheck, Biome, ESLint, rumdl, the full test suite, production build, artifact verification and conformance. Expected: all exit 0.
- [ ] **Step 4:** Record the exact commit SHA, results and the native checks from specification §7 in the handoff. Mark native acceptance as not performed.
- [ ] **Step 5:** Commit `docs: document dependency analysis`.
