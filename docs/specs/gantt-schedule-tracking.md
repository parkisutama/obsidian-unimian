# Gantt schedule tracking and variance

**Implemented on `feat/gantt-packages`; native Obsidian acceptance is pending.** The [accepted Gantt contract](gantt.md) remains in force.
This extension compares the original commitment, the current schedule and recorded work on one row.
Existing views keep their current layout until tracking is enabled.

## Configure a Base

In Gantt options, enable **Enable schedule tracking** and map the properties below. Leave **Status date**
blank for the local clock or enter a fixed date matching the source precision. Choose **Compare
against** and toggle each track independently. Hover a plan or actual bar, or focus an actual caption, for the note summary.
Click the plan to open the full detail panel. Keep cross-note comparisons in a Bases table.
The chart has no comparison tree. **Show legend** is off by default. **Show performance**
controls health shapes and labels on captions. The numeric finish delta always uses the baseline.

Tracking enables infinite scrolling to reach dates beyond the initial plan window. The initial fit
still follows planned bars. With the task list hidden, a horizontally virtualized plan bar may
lose its tracks until it returns to view. Keep the task list visible for distant comparisons.
Map a numeric Progress property (0–100) and enable Edit progress in a writable view to edit it in the panel.

Map these properties in the Gantt view. The names below are examples for a vault using Date properties.
Use six distinct properties so moving the plan cannot overwrite the evidence used to evaluate it.

| View setting | Example property | Meaning |
| --- | --- | --- |
| Baseline start | `baseline_start` | Agreed start at approval |
| Baseline end | `baseline_end` | Agreed finish at approval |
| Start date | `date_start` | Current planned start |
| End date | `date_end` | Current planned finish |
| Actual start | `actual_start` | Observed start |
| Actual end | `actual_end` | Observed finish |
| Forecast end | `forecast_end` | Optional estimate while work is open |
| Progress | `progress` | Optional Number for the existing progress display |
| Depends on | `depends_on` | Optional List of FS predecessor links. Map optional SS, FF and SF properties to edit those types. |

Example for `Development.md` after a schedule revision and completion.

```yaml
---
baseline_start: 2026-01-05
baseline_end: 2026-01-14
date_start: 2026-01-07
date_end: 2026-01-16
actual_start: 2026-01-08
actual_end: 2026-01-15
progress: 100
depends_on:
  - "[[System Design]]"
---
```

The user records the approved dates once in Properties. Revising the plan leaves those dates intact.
To retain several approvals, keep each pair under separate property names and map each saved Base
view to the desired pair. Replacing a pair discards its old values unless the user archives them.
Unimian neither snapshots revisions nor infers history from file timestamps.

## Compare the same work against two schedules

Offer **Baseline**, **Current plan** and **Both** under **Compare against**. Default to Both when
both pairs are mapped, otherwise use the mapped pair. Always name the reference in each column.
A missing baseline on one note leaves that comparison unavailable. Never substitute a revised plan
under a baseline heading.

For the example above the plan moved two days later at both ends. Actual work took eight days.

| Reference | Duration | Start variance | Finish variance | Duration variance | Result |
| --- | --- | --- | --- | --- | --- |
| Baseline | 10d | +3d | +1d | −2d | Late start, late finish |
| Current plan | 10d | +1d | −1d | −2d | Late start, early finish (recovered) |

Compute each endpoint variance as actual minus reference. Negative means early, zero means on time,
positive means late. Duration variance is actual duration minus reference duration. A shorter
duration alone does not establish an early finish. Show plan drift separately as plan minus baseline
for each endpoint, even before work starts.

### Completed work

Keep both labels visible. Add **Recovered** only when a late start leads to an on-time or early
finish against the same reference. These nine cases also serve as acceptance examples for the
January 5–14 baseline above. Dates in the first two columns are January day numbers.

| Actual start | Actual end | Start variance | Finish variance | Result |
| --- | --- | --- | --- | --- |
| 03 | 12 | −2d | −2d | Early start, early finish |
| 03 | 14 | −2d | 0d | Early start, on-time finish |
| 03 | 16 | −2d | +2d | Early start, late finish |
| 05 | 12 | 0d | −2d | On-time start, early finish |
| 05 | 14 | 0d | 0d | On schedule |
| 05 | 16 | 0d | +2d | On-time start, late finish |
| 08 | 12 | +3d | −2d | Late start, early finish (recovered) |
| 08 | 14 | +3d | 0d | Late start, on-time finish (recovered) |
| 08 | 16 | +3d | +2d | Late start, late finish |

### Open work and reporting dates

**Status date** defaults to local today for Date or local now for Date & time. Allow a fixed
reporting cutoff in the view. Only actual endpoints on or before that cutoff count as observed.
Omit future actual endpoints from the report and labels. A historical cutoff still uses the
currently mapped plan and forecast. It cannot reconstruct what the user knew on that date.

Health states and signals use the single ordered [schedule health table](gantt-schedule-health.md#42-states).
The performance report below retains baseline/current-plan comparisons and evidence details; it
does not define a second health rule set.

For open work omit `actual_end`. Show elapsed duration from observed start through the cutoff.
Keep finish variance blank until finish is observed. Overdue time is cutoff minus reference finish.
If a forecast exists, show forecast minus reference finish separately. Flag a past forecast for
unfinished work as stale. Hide forecasts after completion. Never extrapolate from progress.

For example, remove the actual end from the sample, set progress to 60 and forecast end to
January 17. On January 15 the task is one day overdue against baseline and still in progress
against plan. Forecast delays are +3d and +1d respectively. Neither is an actual finish variance.

## Date boundaries and incomplete records

- Follow the floating local date rules in [Gantt §3.2](gantt.md). Date ranges include both days.
  Count calendar days including weekends. January 14 is still on time for a January 14 finish.
  January 15 is one day overdue. Convert exclusive chart ends back before comparing displayed dates.
- Date & time uses wall-clock minutes without an extra day. A finish at 17:01 against 17:00 is
  +1 minute. Compare at stored precision, without rounding to the visible zoom level.
- Require matching precision for each calculation. Show an explanation for mixed precision,
  malformed dates or reversed ranges. Suppress affected calculations and preserve valid comparisons.
- A lone actual finish can yield finish variance only. Label the start unknown and omit duration
  and recovery. A missing reference endpoint disables only results requiring it. Never count a
  chart-generated default end as a commitment. Show unavailable values as a dash with a reason.
- Keep ordinary entries without a planned start in the existing unscheduled list. A classified
  milestone with a finish and no start appears at that finish without writing a start property.
  Expose available comparisons in detail. Never invent an actual start from progress, status, a
  dependency or a planned date.
- If progress is 100 without a recorded finish, flag the missing finish. If progress is below 100
  with a recorded finish, flag the mismatch. Preserve both source values and use dates for timing.

## Rendering and editing

The **Plan vs actual** switch controls the actual lane. In this mode rows measure 80 px and the
library centers a 26 px category bar on the dependency anchor. The lower lane contains a 20 px
actual bar with a focusable completion label. Its signed delta always uses baseline finish.
The key explains this reference even when the comparison panel selects current plan only.
A matching plan and baseline share one bar and the detail report explains the match.

Set **Milestone property** with **Milestone deadline value** and, optionally,
**Milestone event value** to classify deadlines and events by exact value. If both values match,
the deadline takes precedence. No classification is inferred from note names or one-day duration.
Milestones require no actual start. Deadlines have no missing-evidence prompts; events can prompt
for confirmation. Health labels remain English in both tracking languages; other tracking text
uses the selected language.

Keep the current plan as the primary bar. Show a differing baseline as a thin rule above it,
actual work as a solid separate track and the remaining forecast as a dashed extension. For open
work end the observed segment at the cutoff with an open cap. Show a forecast marker alone if work
has not started. Include visible tracks in the timeline extent. Offer independent track toggles.

Use labels, line patterns and signed values alongside theme variables and Pretty Properties colors.
At narrow widths move comparison columns into the keyboard-accessible detail panel. Keep the
reference, raw dates, variances and any missing-data explanations available there. Show dependency
conflicts separately from schedule performance. A late finish can occur without a dependency conflict.

### Actual date editing

**Edit actual and forecast dates** defaults off. In a writable tracking view with no fixed
**Status date**, it enables mapped, distinct writable note properties in the inspector. Actual
start, actual finish and forecast finish each save only their own property. A finish-only
milestone's plan finish also saves only its End property in the inspector.

Dragging an editable actual bar writes both actual date properties. This gesture requires the
actual lane, distinct mapped Date properties and no fixed cutoff. It applies to completed actual
bars. Without a recorded range, click **+** to record today or draw across the empty lower lane.
Escape cancels, and future dates are refused. Milestones and phases do not offer these gestures. No edit infers progress, status, baseline dates
or forecasts. A protected mapping collision disables editing.

Health states and caption placement follow the [schedule health specification](gantt-schedule-health.md#44-presentation).

## Related experiment

See [the interaction checklist](../../tasks/gantt/plan-vs-actual.md). Relation edits and their
write safeguards are specified in [Gantt controlled changes](gantt-controlled-changes.md).
Schedule tracking does not change the relation-editing contract.

## Acceptance checks

1. Verify all nine rows and both comparisons above. Switching reference changes labels and numbers
   without changing any note.
2. Move the cutoff from January 14 to 15 with the open example. Baseline changes from due today
   to overdue. Restore the recorded finish and verify the completed result on January 15.
3. Drag a predecessor with cascade enabled. Inspect the note diff for planned dates only.
   Refresh Bases and confirm baseline and actual tracks remain fixed.
4. Remove the baseline end, then test a reversed actual range and mixed date precision. Verify
   explanations, unaffected comparisons and no automatic repairs.
5. Check narrow panes, both themes, keyboard access, view reload and a legacy view with tracking
   disabled. Confirm that changing zoom never changes a variance.
