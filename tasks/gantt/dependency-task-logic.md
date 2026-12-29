# Dependency task logic for Gantt

Extension to [Gantt §3.5](../../docs/specs/gantt.md). The adapter reads all four
types for conflict checks and critical-path analysis. The chart still draws and
removes FS links only.
No automatic changes to status, progress, hierarchy, baseline, actual or forecast dates.

## Implementation status

Package 2 conflict reporting and critical-path analysis are implemented. All four
relation types are checked for conflicts. **Show critical path** is off by default
and reads dates without writing note data; see the
[dependency analysis spec](../../docs/specs/gantt-dependency-analysis.md).

Package 3 remains:

- Drawing and removing SS, FF and SF links from the chart.
- Adding a confirmation step before automatic shifts. Current automatic shifts
  have no confirmation step.

The recorded decisions below describe the intended package 3 behavior and remain
the decision record; they are not claims that package 3 behavior is implemented.

## Decisions from 2026-12-26

- Delivery is split into three packages. Package 1 covers [schedule health](../../docs/specs/gantt-schedule-health.md).
  Package 2 covers conflicts and critical path. Package 3 covers typed links and confirmed shifts.
- Deliver conflict reporting for all four types first. It writes nothing.
- Typed link editing and automatic shifts follow as separate stages. The maintainer wants shifts
  guarded by a two-step confirmation because one move can change many notes.
- Agreed order: conflict reporting, critical path analysis, typed link editing, automatic shifts.
  This lifts the earlier critical path deferral. Its calculation scope still needs a design.
- The two-step confirmation also applies to the existing FS shifts, which currently write at once.
- Finding in 1.7.0: a drawn link already carries its type. The handle sets the predecessor edge
  and the half of the target bar under the pointer sets the successor edge. The chart refuses a
  second link between the same pair even when its type differs. Views without extra mappings
  accept FS only.
- Decided: when a view maps more than one type, open a small menu after drawing. Preselect the type
  implied by the endpoints, disable unmapped types and write only after confirmation. FS-only
  views save directly. Drawing a link never shifts dates. A second type for the same pair is
  added through note properties because the chart rejects drawing it.
- Decided: critical path analysis reports two values. Float against the finish of the linked
  network marks critical work. A separate reserve counts days to a linked deadline milestone.
  A Base can hold several projects, so calculate each connected network separately.
- Proposed critical path rules, presented without objection: use planned dates as entered, a
  current forecast for open work and actual dates for finished work. Count calendar days. Show
  Incomplete for cycles or predecessors hidden by a filter. Keep it off by default, write nothing
  and avoid red for the critical style.
- Implemented: tasks without any dependency are left out of critical-path analysis. Projects
  joined by a dependency count as one network.
- Implemented: a predecessor counts as finished at 100% progress or with an observed actual finish.
  A deadline milestone never produces a waiting state.

## Vault and view contract

The view maps four optional properties on the successor: `ganttDependencyFS`,
`ganttDependencySS`, `ganttDependencyFF` and `ganttDependencySF`. FS retains its
existing list or text storage. Existing Bases need no migration. A note may omit
any unused property. SS, FF and SF are read-only in the chart.

Example for `Launch.md` with four predecessors.

```yaml
---
date_start: 2026-01-12
date_end: 2026-01-15
depends_on:
  - "[[Build]]"
depends_on_ss:
  - "[[Training]]"
depends_on_ff:
  - "[[QA]]"
depends_on_sf:
  - "[[New shift]]"
---
```

Map the four lists in table order. The first letter selects predecessor A's endpoint and the
second selects successor B's endpoint. Chart finishes are exclusive. Use the existing floating
date adapter before comparing endpoints. Equality satisfies a constraint.

| Type | Property example | Valid when | Minimum forward shift |
| --- | --- | --- | --- |
| FS | `depends_on` | B.start ≥ A.end | max(0, A.end − B.start) |
| SS | `depends_on_ss` | B.start ≥ A.start | max(0, A.start − B.start) |
| FF | `depends_on_ff` | B.end ≥ A.end | max(0, A.end − B.end) |
| SF | `depends_on_sf` | B.end ≥ A.start | max(0, A.start − B.end) |

A date-only A spanning January 5–9 ends at January 10 midnight. For a three-day B the earliest
valid starts are January 10 (FS), January 5 (SS), January 7 (FF) and January 2 (SF).
A datetime A ending at 17:00 permits an FS start at 17:00. Round a required forward shift up
to whole calendar days for date-only B. Preserve floating minutes for timed B.

## Behavior and safeguards

- Identify an edge by successor path, resolved predecessor path and type. Deduplicate identical
  triples for display. Preserve distinct types between the same notes, aliases, unresolved links
  and links outside the current filter. Never infer an edge from a parent or a sequence number.
- Show the type and both endpoints in Depends on and Blocks. Report which planned constraint
  failed and its shortfall. Keep the existing FS progress-based blocked indicator. For SS and SF
  a progress number cannot establish a start. FF constrains finish and must not block starting.
  Show timing conflicts independently of [actual performance](../../docs/specs/gantt-schedule-tracking.md).
- Default to no automatic shifts. Drawing or deleting a link changes only the selected relation.
  Recompute conflicts on load, filter or property change without writing any dates.
- In overlap mode process reachable successors in topological order after a plan edit. Apply the
  largest positive shortfall across all known incoming edges once per successor. Preserve duration.
- In maintain-gap mode use the change in the referenced predecessor endpoint, including resizes.
  Translate both successor endpoints by that signed delta. For multiple changed predecessors use
  the latest proposed start and respect other known incoming bounds. Preserve single-edge FS
  behavior. If gaps cannot all be preserved, identify the controlling edge in detail.
- Reject new self-links and cycles in the known graph. Flag existing cycles and stop automatic
  propagation through them. Skip unsafe branches with missing or non-writable boundaries and
  explain why. Do not schedule hidden notes or synthesize missing stored finishes for writes.
- Disable conflicting property mappings, including aliases with tracking fields. Reject edits
  for unmapped or formula relations. Preserve read-only views, phase restrictions and grants.
  Use the ordered write queue, whole-array diff and echo gate. On failure reload persisted values
  and report any partial writes. Do not promise multi-note atomicity.

## Delivery sequence and acceptance

| Step | Scope | Evidence required |
| --- | --- | --- |
| 1 | Probe 1.7.0 create/delete callbacks with FS and FF on the same pair. Check row directions and rendered arrows. | Reproduce upstream deletion by predecessor ID. Verify a typed delete can be intercepted before persistence. If ambiguous, veto chart deletion and offer typed removal in detail only. |
| 2 | Extend options, key registry and snapshot mapping. Reuse `parseGanttDependencies`. | Existing FS fixtures pass unchanged. Four properties round-trip through the adapter. Missing links remain untouched. |
| 3 | Implement pure endpoint rules and conflict reporting in `src/core/gantt/`. | Test all four boundaries before, at and after equality, inclusive dates, midnight, mixed precision and DST. |
| 4 | Extend mutation planning, scoped grants, write-back and detail interactions. | Drawing SS writes only SS. Deleting FF retains FS on the same pair. Test damaged links, duplicate aliases, read-only fields and failed writes. |
| 5 | Extend cascade using step 3 after step 4 is safe. | Cover chain, diamond, cycle, negative move, resize, partial data and unchanged duration under all policies. Compare note diffs against the write allowlist. |
| 6 | Integrate and verify. | Run typecheck, lint, Gantt and full tests, production build, artifact checks and conformance. Record exact code SHA for native acceptance. |

Steps 2 and 3 can proceed independently after the probe. Keep one integration owner.
For native acceptance use dummy notes in light and dark themes, narrow panes and a popout.
Reload the Base after each edit. Compare the underlying YAML including baseline, actual,
forecast and progress. Verify no change after opening a view or toggling filters.

Defer lag, lead, working-calendar offsets and automatic status changes.
