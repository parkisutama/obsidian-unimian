# Dependency task logic for Gantt

Decision and behavior record for [Gantt §3.5](../../docs/specs/gantt.md). Conflict and critical-path
rules live in the [dependency analysis specification](../../docs/specs/gantt-dependency-analysis.md).
Relation editing and confirmed shifts live in the
[controlled changes specification](../../docs/specs/gantt-controlled-changes.md).
No automatic changes to status, progress, hierarchy, baseline, actual or forecast dates.

## Implementation status

Package 2 conflict reporting and critical-path analysis are implemented. All four
relation types are checked for conflicts. **Show critical path** is off by default
and reads dates without writing note data; see the
[dependency analysis spec](../../docs/specs/gantt-dependency-analysis.md).

Package 3 relation editing and confirmed shifts are implemented. Native Obsidian acceptance is
still pending; see the [native checklist](native-acceptance.md).

The decisions below keep their original rationale. The specifications describe the behavior.

## Decisions from 2026-12-26

- Delivery is split into three packages. Package 1 covers [schedule health](../../docs/specs/gantt-schedule-health.md).
  Package 2 covers conflicts and critical path. Package 3 covers typed links and confirmed shifts.
- Deliver conflict reporting for all four types first. It writes nothing.
- Typed link editing and automatic shifts follow as separate stages. The maintainer wants shifts
  guarded by a two-step confirmation because one move can change many notes.
- Agreed order: conflict reporting, critical path analysis, typed link editing, automatic shifts.
  This lifts the earlier critical path deferral. Its calculation scope is recorded in the
  [dependency analysis specification](../../docs/specs/gantt-dependency-analysis.md).
- The two-step confirmation also applies to the existing FS shifts, which currently write at once.
- Finding in 1.7.0: a drawn link already carries its type. The handle sets the predecessor edge
  and the half of the target bar under the pointer sets the successor edge. The chart refuses a
  second link between the same pair even when its type differs. A view with one mapped relation
  type accepts that type directly.
- Decided: one mapped relation type saves without a menu. Several mapped types open a small menu
  after drawing, with the endpoint-implied writable type preselected. Unavailable types are disabled.
  Every relation write waits for the note write and never shifts dates. A second type for the same
  pair is added through note properties because the chart rejects drawing it.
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

Relation property mapping, write eligibility, menu behavior and removal behavior are owned by
[controlled changes §4](../../docs/specs/gantt-controlled-changes.md#4-relation-editing). All four
relation types are editable when each maps to its own note property. The conflict equations and
floating Date and Date & time boundary rules are owned by
[dependency analysis §3](../../docs/specs/gantt-dependency-analysis.md#3-conflict-rules).

The policy default, activation conditions, blocked shift reasons, two-step confirmation and
sequential write failure behavior are owned by
[controlled changes §§5–7](../../docs/specs/gantt-controlled-changes.md#5-automatic-shifts).
The implementation keeps the scoped mutation grants, ordered write queue, whole-array diff and
EchoGate. Task-array changes preserve the writer baseline's relations; relation changes go through
`GanttWriteBack.changeLink`.

Example for `Launch.md` with four predecessors, one per type:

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

## Remaining work

Native Obsidian checks are pending; see the [native checklist](native-acceptance.md).
Lag, lead, working-calendar offsets and automatic status changes are deferred.
