# Q3a quality remediation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Close the Univeritas roadmap findings that Unimian owns, starting with Q3a, with a regression test for every confirmed defect.

**Architecture:** Fix each defect in the module that owns it: `DragController`, the Swimlane drop handler, `BasesStickyNoteView`, and the shared value helpers. Keep the existing mutation gateway and view runtime. Lint cleanup follows the defect fixes in its own pull request.

**Tech Stack:** TypeScript 6, Obsidian API 1.14.4, Vitest 5 with happy-dom, ESLint 9, Biome 2.6.8.

**Spec:** [Univeritas quality roadmap](https://github.com/parkisutama/obsidian-univeritas/blob/main/docs/quality-roadmap.md) (local: `../docs/quality-roadmap.md` from the plugin root), [engineering standard](https://github.com/parkisutama/obsidian-univeritas/blob/main/docs/obsidian-plugin-engineering-standard.md), [view write access](../../architecture/view-write-access.md).

## Status

Updated 2027-01-02T07:40+07:00.

- **Gate:** G2
- **Decision:** approved
- **Decision owner:** Parkis Utama
- **Date:** 2027-01-02
- **Subject:** this plan, the three recommended card drop decisions, local commits, native trials in Univault, and integration into `main`
- **Conditions:** the release decision stays with the maintainer

| Task | State | Evidence or blocker |
| --- | --- | --- |
| 1 Baseline on `main` | done | #44, `27c4b5f`. Dependabot #43 closed |
| 2 Drag cancellation, 3 Card drops | done | #45, `5d0eaa3`. 1,256 tests |
| 4 Sticky Note rendering | done | #47, `a6bf853`. 1,266 tests |
| 5 Value conversion | done | #48, `9be6e2f` |
| 6 Popout, 7 Lint | done | #49, `66ed050`. 1,275 tests, 1 ESLint warning |
| 8 Records | done | The pull request that carries this line |
| 9 Native acceptance | open | Agent trials are below. The maintainer's acceptance is pending |

`Verify`, `Test (Windows)` and `Commit messages` passed on every pull request above.
Tasks 6 and 7 shared one pull request because H1 did not reproduce, which left only cleanup. Steps 1 and 2 of task 6 were therefore skipped.
No independent reviewer checked the pull requests.

### Agent trials in Univault

Run on 2027-01-02 with Obsidian 1.16.3 on Linux desktop, in a temporary folder that was removed afterwards. Scripted events stood in for a real pointer, so these trials do not replace the maintainer's acceptance.

| Check | Result | Not checked |
| --- | --- | --- |
| A1 | A cancelled card drag, by touch and by mouse, wrote nothing and left no markers | Column and swimlane drags, a real Escape key, leaving the window |
| A2 | "None" emptied the property. An ambiguous folder was refused with the notice. A move also updated the swimlane property. A card stayed put when its own folder shared the name | Dropping on "Root" and on a deleted folder |
| A3 | Only the second note changed. H3 did not reproduce | |
| A4 | Six rapid creations, deletions, an empty filter and a plugin reload each left one card per note | Pinning during loading, fast scrolling in a large Base |
| A5 | Sticky Note laid out. Hover and right-click worked on Timeline bars and Gantt rows, before and after #49 | Clicks |
| A6 | The empty grid had no height | Timeline scrolling, Sticky Note resizing |
| A7 | All views except Map rendered the test notes without errors. Map opened, but the notes had no coordinates | U1 to U12 |

Mobile, Obsidian 1.14.4 and native Windows were not checked.

## Baseline

Measured on 2027-01-02 at `1504753` (code `ea8306f`), Node 24, Linux.

- `pnpm run verify` passes: 1,227 tests, 24 conformance checks, 54 ESLint warnings.
- Coverage is 79.57 / 75.08 / 81.29 / 81.06 (statements, branches, functions, lines).
- `pnpm audit --audit-level high` reports no known vulnerabilities.
- The full recommended preset adds 21 errors and 11 warnings, as the roadmap states.
- Biome at warning level reports 667 warnings, 601 of them `noNonNullAssertion`.

## Findings

### Confirmed defects

Each row was reproduced with a temporary failing test, since removed. The full preset flagged only V1 and F1.

| ID | Priority | Defect | Location | Task |
| --- | --- | --- | --- | --- |
| W1 | P1 | A card drop that moves the note and then fails to write its property says "Failed to move card". The note has moved. | `BasesSwimlaneView.handleCardDrop` | 3 |
| W2 | P1 | Dropping a card on the "None" column writes the text `None` to the note. | `handleCardDrop` | 3 |
| W4 | P1 | Folders are matched by name only. A note in `B/Done` dropped on "Done" moves to `A/Done`. | `findFolderPath` | 3 |
| D1 | P1 | After `cancelAll()`, the next touch move restarts the drag and touch end writes the note. | `swimlane/dragAndDrop.ts` | 2 |
| S2 | P1 | Overlapping renders show each card twice. | `BasesStickyNoteView.render` | 4 |
| S3 | P1 | Closing the view during a render leaves Markdown components loaded. | `BasesStickyNoteView.render` | 4 |
| S1 | P1 | "No entries match this Base." stays after entries return. | `BasesStickyNoteView.render` | 4 |
| V1 | P1 | `normalizeValue` never throws, but a value whose `toString` throws still breaks rendering in `valueText` and `normalizedValueToPlain`. | `valueText.ts:33`, `swimlane/values.ts:72` | 5 |
| W3 | P2 | Dropping on a folder that no longer exists does nothing and says nothing. | `handleCardDrop` | 3 |
| D2 | P2 | The drop highlight stays after `touchcancel`. | `swimlane/dragAndDrop.ts` | 2 |
| D3 | P2 | `cancelAll()` keeps a pending column or swimlane reorder. | `swimlane/dragAndDrop.ts` | 2 |
| F1 | P2 | A template whose frontmatter is a YAML list adds properties named `0`, `1`. | `NoteTemplateService.ts:162` | 5 |

### Suspected, needs Obsidian

| ID | Suspicion | Handling |
| --- | --- | --- |
| H1 | `instanceof` checks fail for elements of a popout window. Sticky Note would not lay out. Timeline and Gantt clicks would do nothing. happy-dom does not reproduce it. | Not a defect on 1.16.3. Popout constructors differ, but `instanceof` still returns true for elements and events |
| H2 | `normalizePath("")` may return `/`, which the vault guard rejects. Dropping on "Root" would then fail. | Fixed in task 3 by not normalizing an empty path. Native check open |
| H3 | If a re-render removes the dragged card, `dragend` may not fire. A later drop could then move the old card. | Did not reproduce on 1.16.3 |

### Full-preset errors that are not defects

| Report | Why it is safe | Action |
| --- | --- | --- |
| 8 `unbound-method` | Every current provider passes an arrow function. No receiver is lost. | Declare the callbacks as function properties, task 6 |
| `no-base-to-string` at `writeBack.ts:1022`, `:1039` | `buildGanttMutationPlan` only stores strings under the date keys. | Keep. Record the rationale |
| `prefer-promise-reject-errors` at `writeBack.ts:828` | The only caller catches any reason and cancels the shift. | Keep. Record the rationale |
| `no-unsafe-assignment` at `scheduleTracks.ts:100`, `writeBack.ts:296`, `no-unsafe-argument` at `chartHost.ts:81` | `Object.create(null)`, a link target and React types that the build aliases to Preact. All are typed at the boundary. | Keep. Record the rationale |
| `no-base-to-string` at `valueText.ts:44` | `unsupportedText()` rejects the default object text and catches a throwing `toString`. | Keep. Record the rationale |
| 4 `no-unnecessary-type-assertion`, 10 unused imports, 1 deprecated call | No behavior impact. | Remove, task 7 |

### Roadmap items by status

| Item | Status for Unimian | Handling |
| --- | --- | --- |
| LNT-01, LNT-03, LNT-04, REL-01, REL-03, REL-05, LIC-02, COV-02 | Done on the local branch, not on `main` | Task 1 |
| VER-13 | Release 0.1.1 ran the zip step and carries `unimian.zip` | Propose closing, task 8 |
| TMP-01 | Release 0.1.1 has all four assets | Propose closing for Unimian, task 8 |
| VER-22 | The revised release workflow has not run | Check on the first release after task 1 |
| TMP-04 | The repository has no ruleset | Maintainer setting |
| VER-01, 02, 04, 06, 11, 12, 14, 15, 16 | Need Obsidian | Task 9 |
| VER-24 | Dependabot #43 fails Verify. It mixes the shared lint pins with rumdl 0.4.4 | Close after task 1 |
| Q1, Q2, Q4, D2 | Univeritas goes first | Unimian supplies the tables above. Do not change shared files here |
| Q5 | Deferred: stay on TypeScript 6 | None |
| Q6 | Unimian passes with API 1.16.0. It waits for Unisastra | None |
| Q7, D1 | Waits for the distribution decision | None |

## Global Constraints

- Start from `chore/univeritas-standard` until it reaches `main`. Keep product fixes out of that branch.
- One change per pull request. Put the Q3a ID in the description, with before and after reports.
- A bug fix includes a regression test that fails before the fix.
- Coverage floors only rise: 79 / 75 / 81 / 81 or higher.
- No lint suppressions. Do not edit `conformance/`, shared workflows or shared pins here.
- No task logic, no new modals, no hardcoded colors. UI copy is sentence case.
- Writes stop at the first failure, are not rolled back, and the user is told what changed.
- `src/core/` must not import `obsidian`. Minimum app stays 1.14.4.
- Use Node 24: `fnm exec --using=24 pnpm run verify`.
- Agents never merge a Release PR, tag, publish or record native acceptance.

## Review Focus

- A card in `B/Done` changes swimlane only, and `A/Done` also exists: the note stays in `B/Done` (task 3).
- A card dropped on "None" when the column property is `tags`: the property is emptied, no `#None` (task 3).
- Pinning a note while the first render is still running: one card per note (task 4).
- One card fails to render: later updates still render (task 4).
- A second finger or a new touch after a cancelled drag: a fresh hold is needed before anything moves (task 2).

## Decisions by the maintainer

The maintainer approved all three recommendations on 2027-01-02.

1. **Drop on "None":** write an empty value (`null`). The alternative is to refuse the drop.
2. **Several folders share the name:** keep the note if it is already in one of them, otherwise refuse with a notice. The alternative is to label columns by full path, which changes saved column orders.
3. **Property write fails after a move:** leave the note in the new folder and say so. This follows the Gantt rule. The alternative is to move it back, which can fail too.

---

### Task 1: Put the shared baseline on `main`

**Files:** the two commits already on `chore/univeritas-standard`, plus the uncommitted move of 18 plans to `docs/specs/<slug>/plan.md`, the shared `AGENTS.md` sections and this plan.

- [x] **Step 1:** With the maintainer's approval, commit the documentation move and this plan. A comparison on 2027-01-02 found no lost content: each moved plan differs from its original by three lines or fewer.
- [x] **Step 2:** With the maintainer's approval, push the branch and open `chore: adopt Univeritas tooling and quality gates`.
- [x] **Step 3:** Require `Verify`, `Test (Windows)` and `Commit messages` to pass. `Verify` confirms the coverage floors on hosted CI (COV-02).
- [x] **Step 4:** The maintainer reviews and squash-merges. Rebase the fix branches on `main`.
- [x] **Step 5:** With the maintainer's approval, close Dependabot #43. Its typescript-eslint update is included, and rumdl 0.4 needs a Univeritas decision.

**Accept when:** the three checks are green on the merge commit and the next scheduled `audit.yml` run passes.

### Task 2: Cancel drags completely (D1, D2, D3)

Branch `fix/swimlane-drag-and-drop`, shared with task 3.

**Files:**

- Modify: `src/views/swimlane/dragAndDrop.ts`
- Create: `tests/swimlane-drag.test.ts`

**Interfaces:**

- Produces: `cancelAll(): void` with the same signature. It now resets all drag state and clears all drag classes. New private `clearCardDropHighlights(): void`.

- [x] **Step 1: Write the failing tests.** Mount a `DragController` on a plain host with a `.planner-kanban-cards[data-group="Done"]` zone. Stub `document.elementFromPoint` to return the zone. Use fake timers for the 200 ms hold.

```ts
it("does not restart or commit a card drag after cancelAll", () => {
	startTouchDrag(card); // touchstart, 200 ms, touchmove by 30 px
	drag.cancelAll();
	card.dispatchEvent(touch("touchmove", 60, 60));
	expect(document.querySelector(".planner-kanban-drag-clone")).toBeNull();
	card.dispatchEvent(touch("touchend", 60, 60));
	expect(host.dropCard).not.toHaveBeenCalled();
});

it("clears the drop highlight on touchcancel without writing", () => {
	startTouchDrag(card);
	card.dispatchEvent(touch("touchcancel", 30, 30));
	expect(document.querySelector(".planner-kanban-cards--dragover")).toBeNull();
	expect(host.dropCard).not.toHaveBeenCalled();
});

it("forgets a pending column and swimlane reorder after cancelAll", () => {
	startColumnDrag("A");
	startSwimlaneDrag("High");
	drag.cancelAll();
	columnB.dispatchEvent(new Event("drop"));
	rowLow.dispatchEvent(new Event("drop"));
	expect(host.reorderColumns).not.toHaveBeenCalled();
	expect(host.reorderSwimlanes).not.toHaveBeenCalled();
});

it("needs a fresh hold after a cancelled drag", () => {
	startTouchDrag(card);
	drag.cancelAll();
	card.dispatchEvent(touch("touchstart", 0, 0));
	card.dispatchEvent(touch("touchmove", 30, 30));
	expect(document.querySelector(".planner-kanban-drag-clone")).toBeNull();
});
```

- [x] **Step 2: Add characterization tests** for a completed touch drop (`dropCard("a.md", "Done", undefined)` once), a swimlane touch reorder, and a mouse drop. These pass before the fix.
- [x] **Step 3:** Run `fnm exec --using=24 node scripts/run-vitest.mjs tests/swimlane-drag.test.ts`. Expect the first three tests to fail.
- [x] **Step 4: Implement.** `cancelAll()` calls `cancelTouchHold()` and `cleanupSwimlaneTouchDrag()`. It also resets `touchSwimlaneHoldReady`, `draggedColumn`, `draggedColumnKey`, `draggedSwimlane`, `lastTouchX` and `lastTouchY`, and removes the dragging, hold-ready and drop classes. `touchcancel` and `endTouchDrag` both use `clearCardDropHighlights()`.
- [x] **Step 5:** Run the new file, `tests/swimlane-view.test.ts` and `tests/performance.test.ts`. Expect all to pass.
- [x] **Step 6:** Commit `fix(swimlane): cancel drags without leftover state`.

**Accept when:** no cancelled gesture calls `dropCard`, `reorderColumns` or `reorderSwimlanes`.

### Task 3: Make card drops safe (W1 to W4, H2)

**Files:**

- Create: `src/views/swimlane/dropFolder.ts`, `tests/swimlane-drop.test.ts`
- Modify: `src/views/BasesSwimlaneView.ts` (`handleCardDrop`, `convertValueForField`, remove `findFolderPath`)
- Modify: `tests/fixtures/swimlane.ts` (accept `folders`, record moves and frontmatter writes), `tests/fixtures/obsidian.ts` (`TFolder` path and name)

**Interfaces:**

- Produces:

```ts
export type DropFolder =
	| { kind: "stay" }
	| { kind: "move"; path: string }
	| { kind: "missing" }
	| { kind: "ambiguous" };

export function resolveDropFolder(
	folderPaths: readonly string[],
	currentFolder: string,
	name: string,
): DropFolder;
```

- [x] **Step 1: Write the failing resolver tests.**

```ts
expect(resolveDropFolder(["A/Done", "B/Done"], "B/Done", "Done")).toEqual({ kind: "stay" });
expect(resolveDropFolder(["A/Done", "B/Done"], "Inbox", "Done")).toEqual({ kind: "ambiguous" });
expect(resolveDropFolder(["A/Done"], "Inbox", "Done")).toEqual({ kind: "move", path: "A/Done" });
expect(resolveDropFolder([], "Inbox", "Done")).toEqual({ kind: "missing" });
expect(resolveDropFolder([], "Inbox", "Root")).toEqual({ kind: "move", path: "" });
expect(resolveDropFolder([], "/", "Root")).toEqual({ kind: "stay" });
```

- [x] **Step 2: Write the failing view tests** through `handleCardDrop`, with exact notices.

| Test | Expect |
| --- | --- |
| Drop on "None", column `note.status` | Writes `{ "note.status": null }` |
| Drop on "None", column `note.tags` | Writes `{ "note.tags": null }` |
| Folder missing | No write. Notice `Could not move "Build": folder "Done" was not found.` |
| Folder ambiguous | No write. Notice `Could not move "Build": more than one folder is named "Done".` |
| Move succeeds, property write fails | One move, no second move. Notice `"Build" was moved to "A/Done", but its properties were not updated.` |
| Move fails | No property write. The source path is unchanged. Notice `Could not move "Build". Check the console for details.` |
| Property write fails, no move involved | Notice `Could not update "Build". Check the console for details.` |
| Same folder, other swimlane | No move. One property write |

- [x] **Step 3:** Run both test files. Expect failures.
- [x] **Step 4: Implement.** Resolve the folder before any write. Call `normalizePath` only for a non-empty path, so "Root" stays `""` (H2). Take the current folder from the dragged note's parent.
- [x] **Step 5:** Run both test files and `tests/mutation-capability.test.ts`. Expect all to pass.
- [x] **Step 6:** Document in `README.md` the "None" and same-name folder behavior.
- [x] **Step 7:** Commit `fix(swimlane): keep notes safe when a card drop fails`.

**Accept when:** every failure path leaves the note's content and location as the notice describes.

### Task 4: Serialize Sticky Note rendering (S1, S2, S3)

Branch `fix/sticky-note-rendering`.

**Files:**

- Modify: `src/views/sticky-note/BasesStickyNoteView.ts`
- Modify: `tests/fixtures/obsidian.ts` (add `Component`, `MarkdownRenderer`, and the `hide`, `show`, `toggle` helpers)
- Create: `tests/fixtures/sticky-note.ts`, `tests/sticky-note-view.test.ts`

**Interfaces:**

- Produces: private `enqueue(work: () => Promise<void>): Promise<void>` in the view. `render()` and `flushPromotions()` run only through it, one at a time.
- Produces: fixture `createStickyNoteHarness(paths: string[])` returning `{ view, host, setEntries, holdRenders, releaseRenders, liveComponents }`.
- [x] **Step 1: Write the failing tests.**

```ts
it("removes the empty message when entries return", async () => {
	const h = await createStickyNoteHarness([]);
	h.setEntries(["a.md"]);
	await settle();
	expect(h.host.querySelectorAll(".unimian-sticky-note-empty")).toHaveLength(0);
});

it("shows each note once when updates overlap", async () => {
	h.holdRenders();
	h.setEntries(["a.md", "b.md"]);
	h.setEntries(["a.md", "b.md", "c.md"]);
	await h.releaseRenders();
	expect(titles(h)).toEqual(["a", "b", "c"]);
});

it("unloads every component when closed during a render", async () => {
	h.holdRenders();
	h.setEntries(["a.md", "b.md"]);
	h.view.onunload();
	await h.releaseRenders();
	expect(h.liveComponents()).toBe(0);
});
```

- [x] **Step 2: Add tests** for repeated empty updates (one message), a pin click during the first render (one card per note), a rejected `cachedRead` (error text, and the next update still renders), and reuse of an unchanged card.
- [x] **Step 3:** Run `tests/sticky-note-view.test.ts`. Expect the three tests in step 1 to fail.
- [x] **Step 4: Implement.** `enqueue` chains on the previous work, logs a rejection and continues. Merge waiting full renders into one. After each awaited `renderCard`, check `runtime.isDisposed`. If it is set, unload the new component, remove its element and stop. Remove the empty message at the start of every render.
- [x] **Step 5:** Run the new file and the other `tests/sticky-note-*.test.ts` files. Expect all to pass.
- [x] **Step 6:** Commit `fix(sticky-note): render updates one at a time`.

**Accept when:** the three defects are covered and line coverage of `BasesStickyNoteView.ts` rises from 2% to at least 60%.

### Task 5: Harden value and template conversion (V1, F1)

Branch `fix/value-conversion`.

**Files:**

- Modify: `src/core/entries/valueText.ts`, `src/views/swimlane/values.ts`, `src/services/NoteTemplateService.ts`
- Create: `tests/value-text.test.ts`
- Modify: `tests/note-template.test.ts`

**Interfaces:**

- Produces in `valueText.ts`: `export function unsupportedText(raw: unknown): string | null`. It returns `null` for a nullish value, a throwing `toString`, or a result that starts with `[object `.

- [x] **Step 1: Write the failing tests.**

```ts
const broken = { toString() { throw new Error("boom"); } };
expect(valueText({ kind: "unsupported", raw: broken })).toBeNull();
expect(valueText({ kind: "unsupported", raw: { a: 1 } })).toBeNull();
expect(valueText({ kind: "unsupported", raw: { toString: () => "3 days" } })).toBe("3 days");
expect(normalizedValueToPlain({ kind: "unsupported", raw: broken })).toBeUndefined();
```

In `tests/note-template.test.ts`, mock `parseYaml` to return `["a", "b"]` and expect a new note to get only the context properties, with no `0` or `1`.

- [x] **Step 2:** Run both files. Expect failures.
- [x] **Step 3: Implement.** Use `unsupportedText` in both value functions. In `parseTemplate`, type the result as `unknown` and accept only a non-array object.
- [x] **Step 4:** Run both files plus `tests/timeline-model.test.ts`. Expect all to pass.
- [x] **Step 5:** Commit `fix: tolerate unreadable values and list frontmatter`.

**Accept when:** one unreadable property never stops a view from rendering.

### Task 6: Popout-safe checks and callback types (H1, unbound methods)

Branch `fix/popout-events`. Ask the maintainer to run native check A5 on the current build first, so the result before the fix is known.

**Files:**

- Modify: the 12 `prefer-instanceof` locations in `BasesCalendarView.ts`, `gantt/navigation.ts`, `sticky-note/masonry.ts`, `timeline/BasesTimelineView.ts` and `timeline/TimelineRenderer.ts`, plus `gantt/navigation.ts:35`
- Modify: the 5 `prefer-active-doc` and 4 `prefer-window-timers` locations
- Modify: `GanttToolbarActions`, `LinkEditOptions.formatLink`, `GanttWriteBackOptions.confirmShift`, `TimelineRendererActions.colorFor`
- Modify: `tests/fixtures/obsidian.ts` (add `instanceOf` to `Node` and `UIEvent`), `tests/sticky-note-masonry.test.ts`
- [ ] **Step 1: Write the failing test.** Replace the global `HTMLElement` with an unrelated class during layout, which is how a popout element looks to the main window.

```ts
it("lays out cards that belong to another window", () => {
	const section = sectionWithCards(1);
	vi.stubGlobal("HTMLElement", class {});
	section.children[0].instanceOf = () => true;
	layoutMasonrySection(section);
	expect(section.children[0].classList.contains("unimian-masonry-item")).toBe(true);
});
```

- [ ] **Step 2:** Run it. Expect a failure.
- [x] **Step 3: Implement.** Use Obsidian's `instanceOf`. Use the owning document from `ownerDocument()` instead of the global one where an element is available. Clear timers on the window that created them.
- [x] **Step 4:** Declare the callbacks as function properties, for example `onToday: () => void`. This is a type change only.
- [x] **Step 5:** Run `pnpm run check`, then the full-preset script from the roadmap's lint evidence section. Expect 0 `unbound-method` reports and 33 or fewer shared warnings.
- [x] **Step 6:** Commit `fix: handle events and layout in popout windows`.

**Accept when:** the test passes and the maintainer confirms native check A5.

### Task 7: Remove remaining lint noise

Branch `chore/lint-cleanup`. Start after tasks 2 to 6 to avoid conflicts.

**Files:** files named by `prefer-create-el` (31), `no-global-this` (1), `no-unused-vars` (10), `no-unnecessary-type-assertion` (4), `no-deprecated` (1).

- [x] **Step 1:** Save the ESLint and full-preset output as the "before" report.
- [x] **Step 2:** Replace `document.createElement` with `createEl` or `createDiv` in the Swimlane renderers. Keep element order and classes. The characterization tests in `tests/swimlane-view.test.ts` must pass unchanged.
- [x] **Step 3:** Remove the unused imports and assertions, and the `setDynamicTooltip()` call. Obsidian now always shows the value.
- [x] **Step 4:** Leave `settings-tab/prefer-setting-definitions`. It needs a settings redesign, so record it for D2.
- [x] **Step 5:** Run `pnpm run verify`. Expect exactly 1 ESLint warning.
- [x] **Step 6:** Commit `chore: remove lint warnings in views`.

**Accept when:** every remaining full-preset report appears in the "not defects" table. Leave the 601 `noNonNullAssertion` warnings to the rule triage in Q2.

### Task 8: Update the records

Branch `docs/q3a-evidence`.

**Files:** `docs/handoff/current.md`, `tasks/todo.md`, `vitest.config.mts`.

- [x] **Step 1:** Raise each coverage floor to the integer part of the hosted CI result.
- [x] **Step 2:** Reconcile `tasks/todo.md`. T09 and T10 look finished since #36, so tick them only with their evidence. T11a to T11c and T12 stay open.
- [x] **Step 3:** Record the tested SHA, commands, results and next owner in the handoff.
- [x] **Step 4:** Propose roadmap edits in Univeritas: Q3a evidence, VER-13, TMP-01 and VER-24. The maintainer decides.
- [x] **Step 5:** Commit `docs: record Q3a evidence`.

### Task 9: Native acceptance

The maintainer runs this in a disposable vault on Obsidian 1.14.4 and on the current version. Record platform, version and SHA.

| # | Check | Covers |
| --- | --- | --- |
| A1 | Cancel a card, column and swimlane drag with Escape, by leaving the window, and by touch. Notes are unchanged. Reopen the Base and drag again. | D1 to D3 |
| A2 | Drop cards on "None", "Root", a deleted folder and a duplicate folder name. Compare the note's YAML and location with the notice. | W1 to W4, H2 |
| A3 | Edit a note while its card is being dragged, then drop another card. Only the second note changes. | H3 |
| A4 | In Sticky Note, filter to zero and back, pin during loading, and scroll fast in a large Base. Reload the plugin with the view open. | S1 to S3 |
| A5 | In a popout, use Sticky Note layout and Timeline and Gantt click, hover and right-click. | H1 |
| A6 | Scroll Timeline and resize Sticky Note, including an empty grid. | CSS changes in `ea8306f` |
| A7 | Run U1 to U12 in the [shared checklist](https://github.com/parkisutama/obsidian-univeritas/blob/main/docs/native-acceptance-checklists.md#unimian). | VER-01, 02, 04, 06, 11, 12, 14, 15, 16 |

**Accept when:** the maintainer records each result. List unchecked items under "Not checked".

## Order and done criteria

```text
Task 1 ─┬─ 2 ── 3 ─┐
        ├─ 4 ──────┼─ 6 ── 7 ── 8 ── 9
        └─ 5 ──────┘
```

Tasks 2 to 5 can be reviewed while task 1 is open if they are based on its branch.
Run A1 to A6 on the build after task 7. Any code change after that needs its own recheck.

Q3a is done when:

1. Each confirmed defect has a regression test that failed before its fix.
2. Each full-preset report is fixed or has a reviewed rationale.
3. `pnpm run verify`, `pnpm peers check` and `pnpm audit --audit-level high` pass on Linux, and the tests pass on Windows.
4. The before and after reports are attached to the pull requests.
5. The maintainer has recorded A1 to A6.
