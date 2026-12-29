# Gantt dependency analysis (package 2)

Status: Approved in principle by the maintainer · 2026-12-26. Implementation follows the roadmap.
Extends the [Gantt contract](gantt.md) §3.5 and follows [schedule health](gantt-schedule-health.md).
Source decisions: [dependency plan](../../tasks/gantt/dependency-task-logic.md).
Plan: [package 2](../../tasks/gantt/packages/package-2-dependency-analysis.md).

## 1. Intent

Tell the user which planned dates contradict a dependency, which work cannot slip, and how much
room remains before a linked deadline. This package writes nothing to notes or `.base` files, except
the view option the user toggles.

Non-goals: changing the conflict or critical-path calculations, lag or lead, working-day floats,
and a computed schedule that replaces the user's dates. Relation editing and guarded shifts are
specified in [Gantt controlled changes](gantt-controlled-changes.md).

## 2. Decisions

Decided by the maintainer: check all four types, report first, show both float to the network finish
and reserve to a linked deadline, and calculate each connected network separately. Presented without
objection: dates as entered, current forecast for open work, actual dates for finished work, calendar
days, Incomplete for cycles and filtered predecessors, off by default, and no red.

The implementation follows the decisions above. See §8 for the original approval
questions and their recorded outcomes.

### Approaches considered

| Approach | Trade-off |
| --- | --- |
| **A. Entered dates, with delay pushed through broken links (proposed)** | Matches the dates on screen and still shows where a delay lands. |
| B. Full forward and backward pass | Textbook method, but shows a schedule that differs from the user's plan. |
| C. Longest chain by duration only | Simple, but ignores gaps, fixed dates and three link types. |

## 3. Conflict rules

Compare **planned** chart dates in floating time. Date finishes are exclusive, so a Date finish on
March 10 is March 11 00:00. Date and Date & time values share one time axis without conversion.
`S` and `F` are the start and exclusive finish. A is the predecessor and B the successor.

| Type | Satisfied when | Gap (negative is a conflict) |
| --- | --- | --- |
| FS | B.S ≥ A.F | B.S − A.F |
| SS | B.S ≥ A.S | B.S − A.S |
| FF | B.F ≥ A.F | B.F − A.F |
| SF | B.F ≥ A.S | B.F − A.S |

- Equality satisfies a link. The shortfall is the size of a negative gap.
- A milestone is an instant at its exclusive finish: `S = F`. Work finishing on March 10 therefore
  satisfies an FS link into a milestone dated March 10 because the exclusive endpoints are equal.
  Ordinary work starting on March 10 still conflicts with that milestone as its predecessor.
- Show whole days when the shortfall divides evenly, otherwise hours and minutes.
- The inspector lists each link with its type and result, for example `FF Testing — finishes 2 days
  too early`. FS and SS conflicts say "starts", FF and SF say "finishes".
- One pair can have several types. Check and list each one. The bar gets one conflict style.
- Ignore self-links. Mark a predecessor outside the chart as **Not checked** with its reason (§5.4).
- A phase uses the range shown on its row, rolled up from its children, not a different stored range.
- Links stored on a phase note without planned dates are checked too, using that row's range.
- Conflicts never affect health, and actual or forecast dates never affect conflicts.

## 4. Finished work and waiting

A task is **finished** at 100% progress, or when its actual finish is observed at the cutoff.

- Waiting applies to FS links only. A progress value cannot prove that an SS or SF predecessor has
  started, and FF does not prevent the successor from starting.
- A deadline milestone never causes waiting. An event does until it is finished.
- Show waiting when Progress is mapped, or tracking is on and Actual end is mapped. Otherwise
  completion is unknown.
- Read the stored progress even when **Show progress** is off. Today, turning it off makes
  every mapped predecessor look unfinished.

## 5. Critical path

### 5.1 Dates used

| Work | Start | Finish |
| --- | --- | --- |
| Finished, used only to push later work | Observed actual start, otherwise planned | Observed actual finish, otherwise planned |
| Open with a current forecast | Observed actual start, otherwise planned | Forecast |
| Other open work, including a stale forecast | Observed actual start, otherwise planned | Planned |
| Event milestone | Same instant as its finish | Current forecast, otherwise planned |
| Deadline milestone | Same instant as its finish | Planned. Never moves. |

If the chosen start is after the finish, use the finish for both. When a date and the Status date have
different precision, compare their calendar days. A forecast on the Status date's day is therefore
current. A date that cannot be read is not ignored: see §5.4.

With tracking disabled, only planned dates and progress are known. Milestones are not classified,
and outdated work (§5.4) cannot be detected.

### 5.2 Networks

- A network is a set of tasks connected by links in any direction. Finished work keeps it connected.
- A deadline does not connect networks, so two projects can share one without merging. Two projects
  joined through ordinary work or an event form one network.
- Exclude tasks with no links. A task linked only to a deadline shows its reserve but is never
  called critical, because it is the only work in its network.
- A phase is not work. A link to or from a phase applies to its leaf tasks, excluding deadlines,
  where that is exact:

| Phase position | Exact | Not exact, so the network is Incomplete |
| --- | --- | --- |
| Predecessor | FS, FF (every leaf must finish) | SS, SF (only the earliest leaf matters) |
| Successor | FS, SS (every leaf must start later) | FF, SF (only the latest leaf matters) |

### 5.3 Calculation

A task's start is fixed once observed or finished, and its finish is fixed once finished. Fixed
boundaries are history. **Network finish** `N` is the latest finish among open tasks, excluding
deadlines. It uses the dates on screen, before any push.

**Room** looks forward from a task. A link counts here only while both boundaries it joins are open.

- Room to `N` `= min(N − F, min over counted outgoing links (gap + room of successor))`. Skip deadlines.
- Room to a deadline `= min over counted outgoing links (gap + room of successor)`, where a deadline has
  room 0 and the gap is measured to its finish. No path means no reserve. Keep the nearest deadline's name.

**Push** is the delay a task inherits from predecessors. A link counts here while the successor's
boundary is open.

- Push `= max(0, max over incoming links (push of predecessor − gap))`. A fixed predecessor boundary
  has push 0 and uses its observed date. Therefore work after a late actual finish is pushed too.
- Deadlines are never pushed and never push others. An event is pushed like other work.

**Float** `= room to N − push`. **Reserve** `= room to a deadline − push`. An open task is
**critical** when its float is 0 or less.

- Delay is not counted twice. A predecessor's room uses the successor's room before its push, and
  push is subtracted only once, for the task being reported.
- For Date tasks, round room down and push up to whole days at each task, before other tasks use them.
  Keep minutes for Date & time tasks.
- Float means how far the task can slip, keeping its duration, with later work using its own room.
  A negative float is the number of days by which the network finish shown will be missed.
- An exact phase link carries one combined limit: the latest pushed finish of its predecessor leaves
  going forward, and the earliest allowed start or finish of its successor leaves going back.

Example. Exclusive finishes are in parentheses.

| Task | March dates | Predecessor (FS) | Float | Reserve |
| --- | --- | --- | --- | --- |
| Survei | 2–5 (6) | — | 0 | 3 |
| Desain | 6–10 (11) | Survei | 0 | 3 |
| Izin | 6–8 (9) | — | 2 | 5 |
| Konstruksi | 11–20 (21) | Desain, Izin | 0 | 3 |
| Serah terima | 21–22 (23) | Konstruksi | 0 | 3 |
| Tenggat | 25 (26) | Serah terima | — | — |

Izin: `min(23 − 9, (11 − 9) + 0) = 2`, and its reserve is `2 + 3 = 5`.

**Broken link example.** Only Konstruksi moves, to March 16–25 (26). It now conflicts with Serah terima by
5 days, and `N` becomes 26.

| Task | Room to N / deadline | Push | Float | Reserve |
| --- | --- | --- | --- | --- |
| Survei | 3 / 3 | 0 | 3 | 3 |
| Desain | 3 / 3 | 0 | 3 | 3 |
| Izin | 5 / 5 | 0 | 5 | 5 |
| Konstruksi | −2 / −2 | 0 | −2 | −2 |
| Serah terima | 3 / 3 | 5 | −2 | −2 |

Serah terima must move 5 days, to finish on March 27 (28). That misses both `N` and the deadline by 2 days.
A forecast of March 25 for started Konstruksi gives the same two values, once its predecessors are finished.

The type changes the result. A is March 2–5, B is March 4–8, C is March 9–20 and follows B by FS.

| A → B | FS | SS | FF | SF |
| --- | --- | --- | --- | --- |
| Float of A | −2 | 2 | 3 | 7 |

With FS, B and C are each pushed by 2 days and also show −2.

### 5.4 Option, withheld values and qualifications

**Show critical path** (`ganttCriticalPath`) is off by default. When enabled, it
calculates critical-path values without writing notes or `.base` files. It works
with schedule tracking either on or off. Tasks with no dependency have no critical
path block. Finished tasks also have no critical path block.

For measured open work, the inspector can show:

- **Float to `<date>`**: how much the task can slip while keeping the displayed
  finish of its linked network. Zero or negative float is critical.
- **Reserve to `<deadline>`**: how much the task can slip before reaching the
  nearest linked deadline. A task with no path to a deadline has no reserve value.

The inspector shows **Incomplete** instead of figures when the network cannot be
measured. Its reason text means:

- **Cycle**: dependency links form a cycle, including a self-link.
- **Phase link cannot be measured**: the link type cannot be represented exactly
  for a phase. See §5.2.
- **Missing predecessor**: an open task has a predecessor that the chart cannot show. The detail identifies whether it is outside this view, unscheduled,
  or an unresolved link.
- **Successor without dates**: an open task has an unfinished successor with no planned start.
- **Phase task without dates**: a linked phase has an unfinished child with no planned start.
- **Unreadable date**: an open task has a malformed actual or forecast date.

An incomplete reason withholds float, reserve and critical styling for that
network. A missing predecessor of a phase affects its open leaf tasks. Missing
links of finished work are ignored. A problem in one network does not affect
another.

**Out of sequence** means a successor's linked boundary is fixed while its
predecessor's is still open. For example, Konstruksi started before Desain
finished. The affected predecessor and open work leading into it show the link
and reason instead of figures. Other tasks keep their values. A deadline
successor does not cause this state.

**Outdated** does not withhold values. The inspector adds **Some dates have
passed** and names the affected open tasks when a Status date is set, there is
no current forecast, and either the planned finish is before the Status date,
or the task is ordinary work with Actual start mapped, no observed start, and a
planned start before the Status date. The remaining dates may be too optimistic.
Without a Status date, outdated work cannot be detected.

Known limit: a Base cannot report a filtered-out note that depends on a visible
one, or a filtered-out child of a visible phase. The inspector describes results
as "in this view".

### 5.5 Presentation

- Critical-path behavior and the **Show critical path** option are described in §5.4.
- Critical bars get a thick outline in the normal text color and the word Critical / Kritis before
  the task name. A conflict keeps its red outline, and the critical word remains.
- The inspector's Dependencies section shows the values and qualifications described in §5.4.
  A pushed task also shows how far its predecessors push it. Its heading includes Critical when
  collapsed.
- Schedule-health labels remain English for both tracking languages; other critical-path text
  follows the selected tracking language.
- With the option off, do not calculate or apply critical-path styling.

## 6. Example inspector section

```text
▾ Dependencies · 1 conflict · Critical
  Critical path (in this view)
    Float to 22 Mar        0 days
    Reserve to Tenggat     3 days
  Depends on
    FS  Prepare drawings   Satisfied
    FF  Quality check      ! Finishes 2 days too early
    FS  Site access        Not checked · outside this view
  Blocks
    FS  Handover
```

## 7. Acceptance

- Every table above is a test. Include equality, midnight, mixed precision and a DST date.
- Existing FS fixtures pass unchanged, except the milestone rule in §3.
- Opening, filtering or toggling the view changes no note.
- The broken-link and forecast examples assert every task, not only the moved one.
- 2,000 linked tasks, including a link between two 1,000-task phases, calculate without expanding
  every pair of leaves.
- Native checks: both themes, narrow panes, task list hidden, a compact bar and a critical milestone.

## 8. Original approval questions

The implementation follows these decisions and the rules in §§3–5.

1. Finished means 100% progress or an observed actual finish.
2. An event or deadline counts as the end of its day, which removes a current false FS conflict.
3. Mapping Actual end alone is enough to show waiting, so more bars may appear faded.
4. Delay is pushed through broken links. In the example, Serah terima shows −2 days, not +3, although its
   own dates did not change.
5. Work with a started successor shows Out of sequence instead of a large float.
6. Tasks without links are left out.
7. Projects joined by ordinary work or an event form one network. A shared deadline does not join them.
8. Phase links apply to the phase's tasks. The four inexact combinations make the network Incomplete.
9. Incomplete hides all numbers for that network instead of showing estimates.
10. Outdated open work keeps its numbers with a warning.
