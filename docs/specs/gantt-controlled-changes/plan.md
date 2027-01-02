# Gantt Controlled Changes Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Edit typed relations safely from the chart and shift successors only after a two-step confirmation.

**Architecture:** Pure link and shift planners live in `src/core/gantt/`. `GanttWriteBack` keeps sole ownership of ordering, staleness checks and writes, and receives the confirmation as an injected async function. The popover and modal only return a choice.

**Tech Stack:** TypeScript strict, Preact, Obsidian `Modal`, `@jaeungkim/gantt-chart` 1.7.0, Vitest with happy-dom.

**Spec:** [gantt-controlled-changes.md](../gantt-controlled-changes.md) (draft)

**Shared contract:** [../../../tasks/gantt/packages/roadmap.md](../../../tasks/gantt/packages/roadmap.md)

## Global Constraints

- No Package 3 task starts before the maintainer approves the specification and P0 is committed.
- P3-T6 pauses automatic shifts and P3-T7 restores them. Never deploy a build containing T6 without T7.
- Every task ends with `tsc --noEmit`, `biome check --diagnostic-level=error`, `eslint src` and its focused
  tests, all passing, before its commit step. "Run the gate" below means these four checks.
- Keep Package 1's guards: `rollUpPhaseDates(..., fixed?)` and `GanttMutationPlanOptions.fixedStart?`. A
  fixed-start milestone never gains a start and is never rewritten by a phase roll-up.
- `src/core/gantt/` never imports `obsidian`. `src/views/gantt/` writes only through granted capabilities.
- Never write baseline, actual, forecast, progress or status during a link edit or shift.
- No new option keys. The default policy stays `none`.
- Chart ends are exclusive and floating. Convert through `src/core/gantt/dates.ts`.
- Sentence case, theme variables only, color never the sole signal.
- `Run:` commands execute inside the strict sandbox described in the handoff. `VT` below means
  `vitest run --configLoader runner --maxWorkers=4`.
- Commit steps apply only on an authorized feature branch, never on `main`.

## Review Focus

1. Second gesture made behind the dialog or between two note writes: it must not move shifted successors back. (P3-T6)
2. Relative or aliased links stored in the successor: match from that note's path and keep sibling aliases. (P3-T3a, P3-T3b)
3. A Date note with End mapped but empty: a shift must not create `date_end`. (P3-T7)
4. View closed with the dialog open or while confirmed writes run: no half-finished batch, no render on a disposed chart. (P3-T6, P3-T7)
5. Double Enter or a held Enter key: must not pass both confirmation layers. (P3-T5)

## Order and parallelism

| Task | Depends on | Can start before P1 and P2 finish |
| --- | --- | --- |
| P3-T1 Typed link rules | P0 | Yes |
| P3-T5 Confirmation modal | P0 | Yes |
| P3-T2 Relation popover | P3-T5 | Yes |
| P3-T4 Shift planner | P2-T1, P1-T5 | Yes, once those two land |
| P3-T3a Relation writes | P3-T1, P1-T5 | Yes, once those two land |
| P3-T3b Relation wiring | P3-T3a, P3-T2, P1 complete, P2-T7 | No |
| P3-T6 Guarded shift writes | P3-T3a, P3-T4 | Development only. Merge directly before P3-T7. |
| P3-T7 Preview and activation | P3-T3b, P3-T5, P3-T6 | No |
| P3-T8 Documents and integration | P3-T7 | No |

T5 precedes T2 because both edit `esbuild.config.mjs`. T3a and T6 share `writeBack.ts`. T3b and T7 share
`BasesGanttView.ts`. Keep one owner for each pair.

---

### Task P3-T1: Typed link rules

**Depends on:** P0. **Parallel with:** P3-T2, P3-T4, P3-T5 and any P1 or P2 task.

**Files:** Create `src/core/gantt/linkEdit.ts`, `tests/gantt-core-link-edit.test.ts`

**Interfaces:**

- Consumes: `appendGanttDependency`, `removeGanttDependency`, `DependencyStorage`, `LinkResolver` from `dependencies.ts`
- Produces:

```ts
export interface TypedLink { predecessorId: string; successorId: string; type: DependencyType }
export interface LinkEditOptions {
  storage: DependencyStorage;
  /** Must resolve relative to the successor note. */
  resolve: LinkResolver;
  formatLink(targetPath: string): string;
}
/** null means the stored value already has, or lacks, the link. Throws when an entry is not text. */
export function editStoredLink(
  stored: unknown, predecessorId: string, action: "add" | "remove", options: LinkEditOptions,
): { value: unknown } | null;
/** Considers all four types. A self-link counts as a cycle. */
export function createsDependencyCycle(tasks: readonly Task[], link: TypedLink): boolean;
export function relationsBetween(tasks: readonly Task[], predecessorId: string, successorId: string): DependencyType[];
export function withLink(tasks: Task[], link: TypedLink, action: "add" | "remove"): Task[];
```

- [ ] **Step 1: Write failing tests**

```ts
it("adds once and reports an existing link as no change", () => {
  expect(editStoredLink(["[[B]]"], "A.md", "add", options)).toEqual({ value: ["[[B]]", "[[A]]"] });
  expect(editStoredLink(["[[A|Alias]]"], "A.md", "add", options)).toBeNull();
});
it("removes only the resolved target and reports a missing link", () => {
  expect(editStoredLink(["[[A]]", "[[Missing]]"], "A.md", "remove", options)).toEqual({ value: ["[[Missing]]"] });
  expect(editStoredLink(["[[Missing]]"], "A.md", "remove", options)).toBeNull();
});
it("keeps sibling aliases and refuses entries it cannot read", () => {
  expect(editStoredLink(["[[A]]", "[[B|Beta]]"], "A.md", "remove", options)).toEqual({ value: ["[[B|Beta]]"] });
  // Unquoted YAML links parse as nested lists. Rewriting would drop them.
  expect(() => editStoredLink([["A"], "[[B]]"], "B.md", "remove", options)).toThrow("unreadable");
});
it("keeps sibling types on the same pair", () => {
  const next = withLink(tasks, { predecessorId: "A.md", successorId: "B.md", type: "FF" }, "remove");
  expect(relationsBetween(next, "A.md", "B.md")).toEqual(["FS"]);
});
it("detects self-links and cycles across mixed types", () => {
  // B depends on A by FF. Adding A depends on B by SS closes the loop.
  expect(createsDependencyCycle(tasks, { predecessorId: "B.md", successorId: "A.md", type: "SS" })).toBe(true);
  expect(createsDependencyCycle(tasks, { predecessorId: "A.md", successorId: "A.md", type: "FS" })).toBe(true);
});
```

- [ ] **Step 2: Run** `VT tests/gantt-core-link-edit.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement the four functions.** `withLink` keeps the identity of unchanged tasks.
- [ ] **Step 4: Run the same command.** Expected: PASS.
- [ ] **Step 5: Run the gate, then commit** `feat(gantt): add typed link edit rules`

---

### Task P3-T2: Relation popover

**Depends on:** P3-T5. **Parallel with:** P3-T1, P3-T3a, P3-T4 and any P1 or P2 task.

**Files:** Create `src/views/gantt/linkTypeMenu.ts`, `src/styles/views/gantt-controls.css`,
`tests/gantt-link-type-menu.test.ts`. Modify `esbuild.config.mjs` to list the CSS file after `gantt.css`.

**Interfaces:**

- Produces (all text arrives as props, so this does not wait for `scheduleText`):

```ts
export interface LinkTypeChoice {
  type: DependencyType; meaning: string; property: string | null;
  /** Explanation when the type cannot be chosen. */
  disabledReason?: string;
}
export interface LinkTypeMenuProps {
  title: string; choices: readonly LinkTypeChoice[]; selected: DependencyType | null;
  saveLabel: string; cancelLabel: string; at: { x: number; y: number };
}
export interface LinkTypeMenuHandle { result: Promise<DependencyType | null>; close(): void }
export function openLinkTypeMenu(host: HTMLElement, props: LinkTypeMenuProps): LinkTypeMenuHandle;
```

- [ ] **Step 1: Write failing tests**

```ts
it("preselects the implied type and returns the confirmed choice", async () => {
  const menu = openLinkTypeMenu(host, { ...props, selected: "FF" });
  expect(host.querySelector<HTMLInputElement>("input[value=FF]")!.checked).toBe(true);
  host.querySelector<HTMLInputElement>("input[value=SS]")!.click();
  save().click();
  await expect(menu.result).resolves.toBe("SS");
  expect(host.querySelector("[role=dialog]")).toBeNull();
});
it("cannot save a disabled or absent selection", () => {
  openLinkTypeMenu(host, { ...props, selected: "SF", choices: withDisabled("SF", "Not mapped") });
  expect(save().disabled).toBe(true);
  expect(host.textContent).toContain("Not mapped");
});
it.each(["Escape", "outside", "close"])("resolves null once on %s", async (how) => { /* trigger, then */
  await expect(menu.result).resolves.toBeNull();
});
```

- [ ] **Step 2: Run** `VT tests/gantt-link-type-menu.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** Use a `role="dialog"` element with radio inputs in the host's own document.
  Clamp it to the host bounds, focus the selected radio, or Cancel if none, and return focus on close.
- [ ] **Step 4: Run it again plus** `VT tests/css-merge.test.mjs`. Expected: PASS.
- [ ] **Step 5: Run the gate, then commit** `feat(gantt): add relation type popover`

---

### Task P3-T3a: Relation writes

**Depends on:** P3-T1, P1-T5. **Parallel with:** P3-T2, P3-T4, P3-T5, P1-T6 onward and every P2 task.

**Files:** Modify `src/views/gantt/writeBack.ts`, `src/core/gantt/mutationPlan.ts`.
Test `tests/gantt-writeback.test.ts`, `tests/gantt-core-diff.test.ts`

**Interfaces:**

```ts
// GanttMutationPlanOptions: FS keeps dependsOn, dependsStorage and currentDependsOn.
typedLinks?: Partial<Record<"SS" | "FF" | "SF", {
  id: string; storage: DependencyStorage; current: ReadonlyMap<string, unknown>;
}>>;
resolveLink?: (target: string, sourcePath?: string) => string | null;

// GanttWriteBack
/** Ordered, gated and revalidated. Resolves false when nothing was written. */
changeLink(link: TypedLink, action: "add" | "remove"): Promise<boolean>;
```

- [ ] **Step 1: Write failing tests**

```ts
it("writes only the chosen type and keeps siblings", async () => {
  // B already has FS and FF links to A.
  await h.writer.changeLink({ predecessorId: "Tasks/A.md", successorId: "Tasks/B.md", type: "FF" }, "remove");
  expect(h.dependency.setDependencies.mock.calls).toEqual([["Tasks/B.md", "note.depends_on_ff", []]]);
  expect(h.writer.tasks[1]!.dependencies).toEqual([{ targetId: "Tasks/A.md", type: "FS" }]);
  expect(h.date.updateRange).not.toHaveBeenCalled();
});
it.each(["FS", "FF"] as const)("a drag queued behind an added %s link keeps that link", async (type) => {
  const added = h.writer.changeLink({ ...link, type }, "add");
  const dragged = h.writer.onTasksChange(dragOfBWithoutTheLink);
  await Promise.all([added, dragged]);
  expect(h.dependency.setDependencies).toHaveBeenCalledOnce(); // the add, never a second write
  expect(h.writer.tasks[1]!.dependencies).toContainEqual({ targetId: "Tasks/A.md", type });
  expect(h.date.updateRange).toHaveBeenCalledOnce();
});
it("resolves stored links from the successor's folder", async () => {
  await h.writer.changeLink(link, "remove");
  expect(resolveLink).toHaveBeenCalledWith("A", "Tasks/B.md");
});
it("builds a second link on the first before Bases echoes it", /* two adds to one SS list, one final value */);
it("refuses to add a cycle or a link to a missing note", /* false, one notice, no write */);
it("removes a link whose predecessor is hidden by the filter", /* predecessor absent from tasks, one write */);
it("keeps the chart unchanged when the write fails", async () => {
  h.dependency.setDependencies.mockResolvedValue({ ok: false, reason: "error", message: "Locked" });
  await expect(h.writer.changeLink(link, "add")).resolves.toBe(false);
  expect(h.renderTasks).not.toHaveBeenCalled();
  expect(h.notice).toHaveBeenCalledWith(expect.stringContaining("Locked"));
});
// gantt-core-diff.test.ts
it("resolves FS links relative to the changed note", /* resolveLink called with (target, change.id) */);
```

- [ ] **Step 2: Run** `VT tests/gantt-writeback.test.ts tests/gantt-core-diff.test.ts`. Expected: new tests FAIL.
- [ ] **Step 3: Implement.**
  - `changeLink` joins the queue between `gate.begin()` and `gate.end()`. Validate and read the stored
    value when the job runs. Only adding requires both notes in the view and no cycle. On success update
    the baseline with `withLink`, remember the stored value for that type, then call `renderTasks`.
  - Move dependency preservation from `onTasksChange` into `apply`, against the baseline at run time.
    Carry `allowDependencyChange` with the queued job. The FS drawing path keeps its own array.
  - In `buildGanttMutationPlan`, pass `change.id` as the resolver's second argument.
- [ ] **Step 4: Run the same command.** Expected: PASS, with existing FS cases unchanged.
- [ ] **Step 5: Run the gate, then commit** `feat(gantt): write typed relations safely`

---

### Task P3-T3b: Relation wiring

**Depends on:** P3-T3a, P3-T2, P1 complete, P2-T7. **Parallel with:** P3-T4 and P3-T6 development.

**Files:** Modify `src/views/gantt/options.ts`, `src/views/gantt/BasesGanttView.ts`,
`src/views/gantt/detailDependencies.ts`, `src/views/gantt/scheduleText.ts`.
Test `tests/gantt-view.test.ts`, `tests/gantt-detail.test.ts`, `tests/gantt-mapping.test.ts`

**Interfaces:**

```ts
// GanttOptions
linkTypes: readonly DependencyType[]; // mapped, in FS, SS, FF, SF order
editableLinkTypes: readonly DependencyType[]; // excludes formulas and properties shared by two types
```

- [ ] **Step 1: Write failing tests**

```ts
it("saves FS directly when FS is the only mapped type", /* onDependencyCreate returns true, no popover */);
it("vetoes the chart and opens the popover when several types are mapped", () => {
  expect(props().onDependencyCreate!({ ...pair, type: "FF" })).toBe(false);
  expect(selectedRadio()).toBe("FF");
});
it("does not trust the chart's type when deleting from a multi-relation pair", () => {
  expect(props().onDependencyDelete!({ ...pair, type: "FS" })).toBe(false);
  expect(setDependencies).not.toHaveBeenCalled();
  expect(offeredTypes()).toEqual(["FS", "FF"]);
  expect(selectedRadio()).toBeNull();
});
it("removes one type from the inspector without calling props.update", /* update not called */);
it("removes a hidden predecessor from the inspector", /* row marked Not checked, one write */);
it("keeps sibling aliases stored in frontmatter", async () => {
  // Frontmatter holds "[[A]]" and "[[B|Beta]]". Bases reports normalized targets.
  await removeFromInspector("A.md");
  expect(setDependencies).toHaveBeenCalledWith("C.md", "note.depends_on_ss", ["[[B|Beta]]"]);
});
it("disables both types that share a property", () => {
  expect(readGanttOptions(config({ ganttDependencyFS: "note.d", ganttDependencySS: "note.d" })).editableLinkTypes).toEqual([]);
});
it("flags a tracking property reused as a typed link", /* tracking.conflict is true for ganttDependencySF */);
it("keeps automatic shifts off in mixed views", /* dependencyShift === "none" until P3-T7 */);
it("closes an open popover on unload without writing", /* setDependencies not called */);
```

- [ ] **Step 2: Run** `VT tests/gantt-view.test.ts tests/gantt-detail.test.ts tests/gantt-mapping.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - Replace the `mixedDependencies` vetoes. Veto and use `changeLink` whenever any non-FS type is mapped.
    Keep the current chart path for FS-only views.
  - Derive link permissions from `editableLinkTypes`, not `writable(options.dependsOn)`.
  - Fill `currentDependsOn` and `typedLinks[].current` from
    `metadataCache.getFileCache(file)?.frontmatter`. Fall back to the Bases value when the cache has no
    such key. `stored()` today rebuilds each link from its target and loses aliases.
  - Record the last pointer position in the owning document to place the popover. Fall back to the
    successor bar when there is no pointer event.
  - Pass each note path to the link resolver. Remove P2's "(read only)" suffix from the three labels.
  - `dependencyShift` must remain forced to `none` in mixed views in this task.
- [ ] **Step 4: Run the same command plus** `tests/gantt-writeback.test.ts`. Expected: PASS.
- [ ] **Step 5: Run the gate, then commit** `feat(gantt): edit typed relations from the chart`

---

### Task P3-T4: Shift planner

**Depends on:** P2-T1 (`requiredShift`, `dateSpan`, `TaskFacts`), P1-T5 (`rollUpPhaseDates` with
`fixed`). **Parallel with:** P3-T1, P3-T2, P3-T3a, P3-T5, P1-T6 onward and the other P2 tasks.

**Files:** Create `src/core/gantt/shiftPlan.ts`, `tests/gantt-core-shift-plan.test.ts`. Move
`src/views/gantt/phaseRollup.ts` to `src/core/gantt/phaseRollup.ts` if an earlier task has not, leaving a
re-export at the old path so its importers are untouched. Do not edit `cascade.ts` yet.

**Interfaces:**

- Consumes: `requiredShift`, `dateSpan`, `TaskFacts`, `rollUpPhaseDates`, `GanttDependencyPolicy` from `cascade.ts`
- Produces:

```ts
/** Boundaries only the view knows. */
export type ViewShiftBlock = "no-start" | "no-finish" | "calculated";
export type ShiftBlock = ViewShiftBlock | "phase" | "deadline" | "finished" | "cycle";
export interface ShiftPlanInput {
  before: readonly Task[]; // stored dates, phases may be stale
  after: Task[]; // contains the direct edit
  policy: GanttDependencyPolicy;
  facts: ReadonlyMap<string, TaskFacts>; // missing entry means unfinished work
  phaseIds: ReadonlySet<string>;
  blocked: ReadonlyMap<string, ViewShiftBlock>;
  /** Successors stored as Date move by whole days. */
  wholeDay(id: string): boolean;
}
export interface PlannedShift { id: string; delta: number; controlledBy: { predecessorId: string; type: DependencyType } }
export interface BlockedShift { id: string; reason: ShiftBlock; shortfall: number }
export interface ShiftPlan {
  tasks: Task[]; // direct edit plus shifts, phases rolled up, in input order
  directIds: string[]; // user edits only, never a phase
  shifts: PlannedShift[]; // dependency order, never a phase
  blocked: BlockedShift[]; // only tasks that would otherwise have moved
}
export function planDependencyShift(input: ShiftPlanInput): ShiftPlan;
```

Block precedence: phase, calculated, no-start, no-finish, deadline, finished, cycle.

- [ ] **Step 1: Write failing tests.** Port every case from `gantt-core-cascade.test.ts`, including P1-T5's
  fixed-start and phase cases, but not the old cycle case. Then add:

```ts
// A is January 5–9 and becomes 7–11. B lasts three days. Chart ends are exclusive.
it.each([["FS", "2026-01-12"], ["SS", "2026-01-07"], ["FF", "2026-01-09"], ["SF", "2026-01-04"]])(
  "repairs a violated %s link by the minimum", (type, start) => {
    const plan = run(type, "overlap"); // B begins at the earliest valid date for the old A
    expect(find(plan, "B").startDate).toBe(start);
    expect(plan.shifts[0]!.controlledBy).toEqual({ predecessorId: "A", type });
  });
it("returns no shifts and the same task objects when nothing downstream is affected", () => {
  expect(plan.shifts).toEqual([]);
  expect(plan.tasks).toBe(input.after);
});
it("does not repair an unrelated older conflict when the moved predecessor is satisfied", /* shifts === [] */);
it("moves FS and FF successors on a finish resize under maintain-gap, but not SS and SF", /* deltas */);
it("does not pull a successor earlier than another satisfied predecessor allows", /* negative move clamped */);
it("returns a Date successor to its date after +5h then -5h", () => {
  // A ends January 10 21:00, then January 11 02:00, then 21:00 again. B started January 12.
  expect(startAfter("+5h")).toBe("2026-01-13");
  expect(startAfter("+5h", "-5h")).toBe("2026-01-12");
  expect(timedDelta("+5h")).toBe(5 * HOUR);
});
it("treats a milestone as the end of its day", () => {
  // Event M is January 12. A finishing January 12 satisfies FS. Finishing January 13 moves M one day.
  expect(shiftOf("M", { aFinishes: "2026-01-12" })).toBe(0);
  expect(shiftOf("M", { aFinishes: "2026-01-13" })).toBe(DAY);
  // SS out of M binds at the end of January 12, so B may start on January 13.
  expect(startOfSsSuccessor({ milestone: "2026-01-12" })).toBe("2026-01-13");
});
it("shifts the FS successor of a phase whose range grew because a child moved", () => {
  // Child finish +2d grows phase P. X follows P by FS.
  expect(plan.directIds).toEqual(["Child"]);
  expect(plan.shifts).toMatchObject([{ id: "X", delta: 2 * DAY, controlledBy: { predecessorId: "P", type: "FS" } }]);
});
it("ignores a phase whose stored range was already stale", () => {
  // P stores January 1–2 but its child spans 5–9. X follows P by FS.
  for (const edit of ["progress", "unrelated move"]) expect(run(edit).shifts).toEqual([]);
});
it.each(["progress", "reorder", "reparent", "link added"])("plans nothing for a %s edit", (edit) => {
  expect(run(edit).directIds).toEqual([]);
  expect(run(edit).shifts).toEqual([]);
});
it.each(["no-start", "no-finish", "calculated", "phase", "finished", "deadline"])(
  "leaves a %s task in place and stops there", (reason) => {
    expect(plan.blocked).toEqual([{ id: "B", reason, shortfall: 2 * DAY }]);
    expect(find(plan, "C")).toBe(find(input, "C"));
  });
it("never shifts cycle members but still shifts an unrelated branch", () => {
  expect(plan.blocked.map((b) => b.reason)).toEqual(["cycle", "cycle"]);
  expect(plan.shifts.map((s) => s.id)).toEqual(["D"]);
});
```

- [ ] **Step 2: Run** `VT tests/gantt-core-shift-plan.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** The algorithm is not fully determined by the tests:

```text
fixed  = ids blocked as no-start
old    = before with the parentId values from after, rolled up with phaseIds and fixed
new    = after, rolled up the same way
direct = non-phase tasks whose dates differ between old and new
if direct is empty or policy is none: return input.after with no shifts
moved  = direct + phases whose range differs between old and new   // sources, not user edits
span(task) = dateSpan(task, facts.kind is present and not "work")
cycle  = members of strongly connected components larger than one, over all known links
for each task outside moved reachable from moved, in topological order, ties by id:
  live = incoming links whose predecessor is in moved; skip the task if none
  overlap:       skip unless some live link has requiredShift > 0
                 delta = max requiredShift over ALL known incoming links
                 round up to a whole day when wholeDay(id)
  maintain-gap:  delta = max over live links of the change in the referenced endpoint,
                 where wholeDay(id) uses ceilDay(new endpoint) - ceilDay(old endpoint)
                 for other links satisfied before: delta += requiredShift(successor + delta)
                 for other links violated before:  delta = max(delta, 0)
                 round up again only if clamping left a partial day
  skip if delta is 0
  blocked: record it and do not add it to moved
  otherwise translate both ends and add it to moved
roll phases up once more; this last change starts no further round
```

  Rounding the endpoints, not the difference, prevents a Date successor from drifting later on each
  small move. Ignore unknown predecessor ids. Repeat the satisfied-link step until delta stops growing,
  at most once per link.

- [ ] **Step 4: Run it again with** `tests/gantt-core-cascade.test.ts`. Expected: PASS for both.
- [ ] **Step 5: Run the gate, then commit** `feat(gantt): plan shifts for all relation types`

---

### Task P3-T5: Two-step confirmation modal

**Depends on:** P0. **Parallel with:** P3-T1, P3-T3a, P3-T4 and any P1 or P2 task.

**Files:** Create `src/views/gantt/shiftConfirm.ts`, `src/styles/views/gantt-shift-confirm.css`,
`tests/gantt-shift-confirm.test.ts`. Modify `esbuild.config.mjs` to list the CSS file, and
`tests/fixtures/obsidian.ts` to give the `Modal` mock `contentEl`, `modalEl`, `onOpen` and `onClose`.

**Interfaces:**

```ts
export type ShiftChoice = "all" | "direct" | "cancel";
export interface ShiftPreviewRow { name: string; from: string; to: string; delta: string; relation?: string }
export interface ShiftPreview {
  rows: ShiftPreviewRow[]; // direct edits first
  directCount: number;
  noteCount: number; // every note that "all" would write
  notMoved: { name: string; reason: string }[];
  impact: string[]; // reserve and critical lines, empty when unavailable
}
export interface ShiftConfirmText {
  reviewTitle: string; confirmTitle: string; notMoved: string; hiddenNotes: string;
  cancel: string; moveOnly(preview: ShiftPreview): string; next: string; back: string;
  question(notes: number): string; apply(notes: number): string;
}
export interface ShiftConfirmHandle { result: Promise<ShiftChoice>; close(): void }
export function openShiftConfirm(app: App, preview: ShiftPreview, text: ShiftConfirmText): ShiftConfirmHandle;
```

- [ ] **Step 1: Write failing tests**

```ts
it("returns all only after both steps", async () => {
  const dialog = openShiftConfirm(app, preview, text);
  button("Continue").click();
  expect(content()).toContain("Change planned dates in 3 notes?");
  button("Shift 3 notes").click();
  await expect(dialog.result).resolves.toBe("all");
});
it("focuses Cancel, then Back, and ignores a repeating Enter", () => {
  expect(document.activeElement).toBe(button("Cancel"));
  button("Continue").click();
  expect(document.activeElement).toBe(button("Back"));
});
it("returns to the review with Back", /* rows visible again, result still pending */);
it("resolves direct from step one", /* "direct" */);
it.each(["Cancel", "modal close", "handle.close()"])("resolves cancel once on %s", /* "cancel" */);
it("renders names as text, never HTML", /* name "<img src=x>" creates no img element */);
```

- [ ] **Step 2: Run** `VT tests/gantt-shift-confirm.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement one `Modal` with two views.** Resolve in `onClose` with `cancel` unless a choice
  was made. Make the row list scrollable.
- [ ] **Step 4: Run it again.** Expected: PASS.
- [ ] **Step 5: Run the gate, then commit** `feat(gantt): add two-step shift confirmation`

---

### Task P3-T6: Guarded shift writes

**Depends on:** P3-T3a, P3-T4. **Parallel with:** P3-T2, P3-T3b, P3-T5.

**Files:** Modify `src/views/gantt/writeBack.ts`, `src/views/gantt/echoGate.ts`. Delete
`src/core/gantt/cascade.ts` and `tests/gantt-core-cascade.test.ts` after moving `GanttDependencyPolicy` to
`shiftPlan.ts`. Test `tests/gantt-writeback.test.ts`, `tests/gantt-echo-gate.test.ts`

**Interfaces:**

```ts
/** Raw Bases dates, and links reduced to sorted "TYPE:resolved path" entries. */
export interface StoredPlan { start?: string; end?: string; links: string }
// GanttWriteBackOptions
/** Absent means successors are never shifted. */
confirmShift?(plan: ShiftPlan, noteCount: number): Promise<"all" | "direct" | "cancel">;
/** From the newest Bases data, even while the gate is closed. */
readStored?(ids: readonly string[]): ReadonlyMap<string, StoredPlan>;
shiftContext?(): { facts: ReadonlyMap<string, TaskFacts>; blocked: ReadonlyMap<string, ViewShiftBlock> };
// BaselineValues passed to replaceBaseline
stored?: ReadonlyMap<string, StoredPlan>;
// GanttWriteBack
/** An open confirmation becomes cancel. Confirmed writes finish without rendering. */
dispose(): void;
```

- [ ] **Step 1: Write the failing gate test**

```ts
it("gives a late echo its settle time after a ten-second dialog", () => {
  const { gate, flush } = makeGate();
  gate.begin();
  vi.advanceTimersByTime(10_000);
  gate.end();
  vi.advanceTimersByTime(300);
  expect(gate.hold()).toBe(true);
  vi.advanceTimersByTime(349);
  expect(flush).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1);
  expect(flush).toHaveBeenCalledOnce();
});
```

- [ ] **Step 2: Write failing writer tests**

```ts
it("writes nothing until the shift is confirmed", async () => {
  const job = h.writer.onTasksChange(moved);
  await flush();
  expect(h.confirmShift).toHaveBeenCalledOnce();
  expect(h.date.updateRange).not.toHaveBeenCalled();
  expect(h.gate.end).not.toHaveBeenCalled();
  answer("all"); await job;
  expect(paths(h.date.updateRange)).toEqual(["Tasks/A.md", "Tasks/B.md"]);
  expect(h.gate.end).toHaveBeenCalledOnce();
});
it("cancel restores the chart and writes nothing", /* revertTasks(before), updateRange not called */);
it("a rejected confirmation acts as cancel with one notice", /* same as cancel, later gestures still work */);
it("direct writes only the edited note", /* ["Tasks/A.md"], B keeps its dates in writer.tasks */);
it("does not prompt when no successor moves", /* confirmShift not called, A written */);
it("does not shift without a confirmation handler", /* only A written */);
it("aborts when a stored date changed during the dialog", async () => {
  stored.set("Tasks/B.md", { start: "2026-12-01", end: "2026-12-02", links: "" });
  answer("all"); await job;
  expect(h.date.updateRange).not.toHaveBeenCalled();
  expect(h.revertTasks).toHaveBeenCalledOnce();
});
it("aborts before the dialog when an external edit was already waiting", () => {
  // readStored differs from the values recorded at the last replaceBaseline.
  expect(h.confirmShift).not.toHaveBeenCalled();
  expect(h.date.updateRange).not.toHaveBeenCalled();
});
it("accepts the view's own previous write, echoed or not", /* both readings: updateRange is called */);
it.each(["during the dialog", "between the first and second write"])(
  "discards a gesture made %s", async (moment) => {
    const second = queueStaleArray(moment);
    await Promise.all([job, second]);
    expect(h.writer.tasks[1]).toMatchObject({ startDate: "2026-10-05" }); // the shifted date survives
    expect(paths(h.date.updateRange)).toEqual(["Tasks/A.md", "Tasks/B.md"]);
    expect(h.notice).toHaveBeenCalledOnce();
  });
it("still runs actual-date and relation writes queued behind the dialog", /* both capabilities called */);
it("does not plan a shift for progress, reorder, reparent or a drawn FS link", /* confirmShift not called */);
it("counts a changed phase only when Write phase dates writes it", /* noteCount 2, then 3 */);
it("stops at the first failed note and names both groups", async () => {
  h.date.updateRange.mockResolvedValueOnce(ok).mockResolvedValueOnce(failure); // A, B, C planned
  expect(paths(h.date.updateRange)).toEqual(["Tasks/A.md", "Tasks/B.md"]);
  expect(h.revertTasks).toHaveBeenCalledWith([shiftedA, beforeB, beforeC]);
  expect(h.notice).toHaveBeenCalledWith(expect.stringMatching(/Changed: A\..*Not changed: B, C/));
});
it("cancels an unanswered dialog on dispose", /* no write, no render, even if "all" arrives later */);
it("finishes confirmed writes after dispose without rendering", /* A and B written, no render or revert */);
```

- [ ] **Step 3: Run** `VT tests/gantt-writeback.test.ts tests/gantt-echo-gate.test.ts`. Expected: new tests FAIL.
- [ ] **Step 4: Implement.**
  - **Gate:** set `openedAt` when `active` returns to 0. The cap then measures time after our last
    write, which is what protects the view from a chatty vault.
  - **Plan:** call `planDependencyShift` after the reversed-range check. If `shifts` is empty, continue as
    today. Build the mutation plan for each choice from the raw previous array, keeping `fixedStart`.
    `noteCount` is the length of the "all" plan.
  - **Staleness:** for each note keep the accepted values: the one recorded by the last
    `replaceBaseline`, plus each later own write. Require an accepted value both before opening the
    dialog and immediately before writing. Never accept a value merely because it was present at opening.
  - **Dialog:** await the choice inside the queued job, so the gate stays closed. Treat rejection as cancel.
  - **Writes:** go note by note in the order direct edits, `shifts`, then phases. On failure, build the
    baseline from written notes plus previous values for the rest. Edits without a shift keep the
    existing parallel write and failure behavior.
  - **Epoch:** after the last write, failure or refusal, in one synchronous block, set the final baseline,
    increment `epoch`, and render or revert. This voids every gesture enqueued up to then. If there was
    one, use `revertTasks` and show one notice. Do not increment earlier: a drag enqueued between two
    writes would otherwise carry the new epoch with pre-shift dates.
- [ ] **Step 5: Update the GBETA-011 tests.** Supply `confirmShift` returning `"all"` and keep their date
  assertions unchanged. Keep every P1-T5 fixed-start and phase test.
- [ ] **Step 6: Run** the Step 3 command with `tests/gantt-core-shift-plan.test.ts tests/architecture.test.ts`.
  Expected: PASS and no import of `cascade`.
- [ ] **Step 7: Run the gate, then commit** `feat(gantt): confirm successor shifts before writing`

The view supplies no `confirmShift` yet, so FS shifts are paused until P3-T7. Do not deploy this state.

---

### Task P3-T7: Preview and activation

**Depends on:** P3-T3b, P3-T5, P3-T6, which bring in P1 (`fixedStart`, `scheduleText`) and P2
(`buildTaskFacts`, `buildLinkCoverage`, `analyzeCriticalPath`). **Parallel with:** none.

**Files:** Create `src/views/gantt/shiftPreview.ts`, `tests/gantt-shift-preview.test.ts`. Modify
`src/views/gantt/BasesGanttView.ts`, `src/views/gantt/options.ts`, `src/views/gantt/scheduleText.ts`.
Test `tests/gantt-view.test.ts`

**Interfaces:**

```ts
/** Finished, deadline, phase and cycle blocks come from the planner. First match wins: calculated, no-start, no-finish. */
export function viewShiftBlocks(input: {
  taskIds: readonly string[]; calculatedDates: boolean;
  fixedStart: ReadonlySet<string>; missingFinish: ReadonlySet<string>;
}): ReadonlyMap<string, ViewShiftBlock>;
export interface CriticalImpact {
  reserves: { deadlineId: string; before?: number; after?: number }[]; // smallest per deadline among changed tasks
  newlyCritical: string[]; incomplete: boolean;
}
/** Each side needs its own facts, because outdated depends on the planned finish. */
export function compareCriticalPath(before: CriticalPathInput, after: CriticalPathInput, changedIds: readonly string[]): CriticalImpact;
export function buildShiftPreview(
  before: readonly Task[], plan: ShiftPlan, noteCount: number,
  impact: CriticalImpact | null, text: ScheduleText,
): ShiftPreview; // directCount is plan.directIds.length, so phases never inflate it
```

- [ ] **Step 1: Write failing tests**

```ts
it("assigns view boundaries", () => {
  expect(Object.fromEntries(viewShiftBlocks(input))).toEqual({ Event: "no-start", Open: "no-finish" });
});
it("compares reserve and critical work before and after", () => {
  // Package 2's March project with Konstruksi moved by five days.
  const impact = compareCriticalPath(before, after, ["Konstruksi", "Serah terima"]);
  expect(impact.reserves).toEqual([{ deadlineId: "Tenggat", before: 3 * DAY, after: -2 * DAY }]);
  expect(impact.incomplete).toBe(false);
});
it("shows inclusive finish dates and signed days", () => {
  expect(preview.rows[1]).toEqual({ name: "Final report", from: "2026-03-13", to: "2026-03-16", delta: "+3d", relation: "FF" });
});
it("lists a deadline with its overrun", /* reason contains "1d" */);
it("shows impact only when supplied and marks it incomplete", /* impact === [] for null */);
```

- [ ] **Step 2: Run** `VT tests/gantt-shift-preview.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement `shiftPreview.ts`.** For the "after" run, call `buildTaskFacts` again on
  `plan.tasks` with the same schedules, progress and options. Reuse the `LinkCoverage` from Package 2's
  view wiring, because a shift changes neither links nor finished work. For both runs, merge
  `phaseDependencies` into copies of the tasks, as P2-T6 does. Keep those links off the chart tasks. Skip both runs when the critical path option is off.
- [ ] **Step 4: Write failing view tests**

```ts
it("prompts for an FS shift that used to be silent", /* overlap policy, drag A: modal open, no write */);
it("honors the stored policy in a mixed view", () => {
  expect(readGanttOptions(config({ ganttDependencySS: "note.s", ganttDependencyShift: "overlap" })).dependencyShift).toBe("overlap");
});
it("does not create a finish for a note whose End is empty", /* updateRange never called for that note */);
it("does not shift a milestone without a stored start", /* no write for that note */);
it("holds Bases updates during the dialog and renders once afterward", /* render count */);
it("cancels an open dialog on unload", /* no write, no chart render after dispose */);
it("never shifts finished work or a deadline", /* finished by progress with tracking off, then both from schedules */);
it("keeps the policy inactive when either date is unwritable or Move bars is off", /* confirm not opened */);
```

- [ ] **Step 5: Implement the wiring.** Supply `confirmShift`, `readStored`, `shiftContext` and the
  `stored` values for `replaceBaseline`. Build `StoredPlan` with one function for both uses. Read
  `readStored` from the current `this.data`, not from the last rendered model. Remove the forced `none`
  in mixed views. In `onunload`, call `writer.dispose()` and close the dialog before disposing the chart.
- [ ] **Step 6: Run** `VT tests/gantt-shift-preview.test.ts tests/gantt-view.test.ts tests/gantt-writeback.test.ts tests/performance.test.ts`
  and `tsc --noEmit`. Expected: PASS.
- [ ] **Step 7: Run the gate, then commit** `feat(gantt): preview and confirm shifts for all relation types`

---

### Task P3-T8: Documents and integration

**Depends on:** P3-T7. **Parallel with:** none.

**Files:** Modify `docs/specs/gantt.md` (D5, D6, §§3.2, 3.5, 3.6, 5 where affected),
`docs/specs/gantt-schedule-tracking.md` (typed relations are no longer display-only),
`docs/architecture/view-write-access.md` (properties written and sequential multi-note writes),
`AGENTS.md` (name the shift confirmation as the authorized exception), `README.md`,
`tasks/gantt/dependency-task-logic.md`, `docs/handoff/current.md`

- [ ] **Step 1: Update the documents** to match the approved specification. The `AGENTS.md` edit needs the
  maintainer's approval in review.
- [ ] **Step 2: Run the full gate in the sandbox:** `tsc --noEmit`, `biome check --diagnostic-level=error`,
  `eslint src manifest.json LICENSE`, `rumdl check .`, `VT`, `node esbuild.config.mjs production`,
  `node scripts/verify-build-artifacts.mjs`, `node --test conformance/standard.test.mjs`.
  Expected: all pass.
- [ ] **Step 3: Prepare a dummy-note checklist** from specification §9 for native acceptance, including a
  before and after YAML comparison. Record it as not yet performed.
- [ ] **Step 4: Commit** `docs(gantt): document controlled changes`

## Specification coverage

| Specification | Tasks |
| --- | --- |
| §4 Relation editing | T1, T2, T3a, T3b |
| §5 Automatic shifts | T4, T6, T7 |
| §6 Confirmation | T5, T7 |
| §7 Concurrency and failures | T3a, T6, T7 |
| §8 Compatibility | T3b, T6, T7, T8 |
| §9 Acceptance | Every task, native checks in T8 |
