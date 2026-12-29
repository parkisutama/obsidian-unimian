# Gantt schedule health (package 1)

Status: Design approved by the maintainer · 2026-12-26. Implementation has not started.
Extends [schedule tracking](gantt-schedule-tracking.md) and the [Gantt contract](gantt.md).
Source discussion: [inspector, schedule health and milestones](../../tasks/gantt/inspector-discussion.md).

## 1. Intent

Let someone scan a Gantt chart and see which work needs attention, then correct the evidence
in place. The chart must never invent evidence or change data on its own.

This is the first of three packages. Package 2 adds dependency conflicts for all four link types
and critical path analysis. Package 3 adds typed link editing and confirmed automatic shifts.
See the [dependency plan](../../tasks/gantt/dependency-task-logic.md). Package 1 ships without them.

### Goals

- One health signal per task, derived from baseline, actual and forecast dates.
- An inspector that leads with the outcome and edits the dates that determine it.
- Milestones drawn at their finish date, with deadlines and events told apart.

### Non-goals

- Editing properties outside the schedule, such as status, priority or assignee.
- Expected progress, day tolerances, configurable required fields and view presets.
- Changes to dependency rules, critical path or the existing automatic FS shift.
- Creating a milestone, or recording an event, by drawing on the chart.

### Failures even if it works

- Health colors that can be mistaken for the user's category colors.
- A green or red signal without the evidence to support it.
- Any write the user did not make explicitly, including a filled-in start date.

## 2. Decisions

Maintainer decisions from 2026-12-26:

| Topic | Decision |
| --- | --- |
| Late start | Amber without a current forecast. Neutral when a current forecast meets baseline. |
| Chart presentation | A labeled marker beside the actual lane. The lane itself is neutral gray. |
| Inspector editing | Schedule fields only. Baseline stays locked. |
| Milestones | Two kinds. Deadlines stay quiet and events ask for confirmation. |

Presented to the maintainer without objection: health always compares against baseline, a missing
baseline is neutral, and no tolerance applies.

## 3. Approaches considered

| Approach | Trade-off |
| --- | --- |
| **A. A pure health function returning a state code (chosen)** | One rule set feeds the chart, hover and inspector. Requires replacing the current label function. |
| B. Color the existing text labels | Smallest change, but ties color to translated strings and leaves the late-start rule wrong. |
| C. Let users write a Bases formula for health | Flexible, but every vault repeats the date and precision rules and can get them wrong. |

For milestones, the chart library has no milestone shape. Keep its native bar as an invisible hit
target and draw the diamond over it. This preserves click, drag, arrows and the write path.
Replacing the bar would duplicate that behavior, and patching the library would add a fork.

These were the agent's calls, approved with the design.

## 4. Health rules

### 4.1 Terms

- **Cutoff** is the view's Status date, or local today (now for Date & time).
- An actual date is **observed** when it is on or before the cutoff. Ignore later ones.
- A forecast is **current** when it is on or after the cutoff and no finish is observed.
  An earlier forecast is **stale** and never affects health.
- "Late" means strictly after. Finishing on the baseline finish is on time. Work is past its
  deadline only when the cutoff is after the baseline finish.
- Reuse the precision, inclusive-date and reversed-range rules in the tracking specification.

### 4.2 States

Evaluate in order. The first matching row wins.

| # | Evidence | State | Signal |
| --- | --- | --- | --- |
| 1 | A date needed for the comparison is malformed, reversed or mixed in precision | `unknown` | Neutral |
| 2 | Deadline milestone without an observed finish | `deadline` | Neutral |
| 2a | No baseline finish, no actual dates observed, and cutoff past the planned finish or the planned start of ordinary work | `awaiting` | Neutral |
| 3 | No baseline finish | `no-baseline` | Neutral |
| 4 | Finish observed after baseline finish | `delayed` | Red |
| 5 | Finish observed, on time or early, after a late start | `recovered` | Green |
| 6 | Finish observed before baseline finish | `ahead` | Green |
| 7 | Finish observed on baseline finish | `on-schedule` | Green |
| 8 | Start observed and cutoff past baseline finish | `delayed` | Red |
| 9 | Current forecast after baseline finish | `at-risk` | Amber |
| 10 | Late start observed and no current forecast | `at-risk` | Amber |
| 11 | Start observed | `in-progress` | Neutral |
| 12 | Cutoff past baseline finish, or past the planned start of ordinary work | `awaiting` | Neutral |
| 13 | Otherwise | `upcoming` | Neutral |

Notes:

- Row 2a was added after plan review. Without it, an event with no baseline would never ask for
  confirmation, which contradicts the milestone decision. Both states are neutral.
- Row 9 also covers work that has not started, including events. A forecast is the user's own
  statement that the finish will slip, so it outranks the neutral `awaiting` state.
- Row 11 includes a late start whose current forecast meets baseline. Show the start variance.
- Milestones have no start evidence, so rows 5, 8, 10 and 11 never apply to them.
- Without a baseline start, skip the late-start test. Finish results remain available.
- A revised plan alone does not change health. Show plan drift from baseline as a number.
- Progress never determines health.

This replaces the current rule that marks every late start At risk.

### 4.3 Examples

Baseline March 2–10, cutoff March 6 unless stated.

| Actual start | Actual finish | Forecast | Cutoff | State |
| --- | --- | --- | --- | --- |
| 4 | — | — | 6 | `at-risk` |
| 4 | — | 10 | 6 | `in-progress`, start +2 days |
| 4 | — | 12 | 6 | `at-risk` |
| 4 | — | 5 (stale) | 6 | `at-risk` |
| 2 | — | — | 6 | `in-progress` |
| 2 | — | — | 10 | `in-progress` |
| 2 | — | 13 | 11 | `delayed` |
| — | — | — | 11 | `awaiting` |
| — | — | 13 | 11 | `at-risk` |
| 4 | 10 | — | 11 | `recovered` |
| 4 | 11 | — | 11 | `delayed` |

### 4.4 Presentation

| Signal | Shape | Theme variable | Schedule performance labels |
| --- | --- | --- | --- |
| Green | ● | `--text-success` | Early finish, On-time finish, Late start, finish on or before baseline |
| Amber | ▲ | `--text-warning` | Forecast finish after baseline, Late start |
| Red | ■ | `--text-error` | Late finish, Baseline finish passed, finish unconfirmed |
| Neutral | ○ | `--text-muted` | Start recorded, Upcoming, Actual dates unconfirmed, No baseline finish, Deadline milestone, Schedule unavailable |

- Use the English performance labels in both tracking languages. Date formatting and surrounding
  copy use the configured tracking language.
- Color only the shape. Keep label text in the normal text color.
- Hide the shape from assistive technology, because the label carries the meaning.
- Change the actual lane from the theme accent to a neutral theme gray. Keep the plan bar's
  category color. A missing or unknown category color keeps the existing neutral fallback.
- Place the caption beside the lane, never on it, using the existing edge placement. Example:
  `■ Late finish · Finished 12 Mar · +2d`.
- Stop using the warning color for a passed deadline without actuals and for a stale forecast.
  On the lower lane, color now means health only.
- Show captions for observed work, `awaiting` and `at-risk`. Leave `upcoming` and `deadline` rows
  uncaptioned. Show `no-baseline` in hover and the inspector, not on every row.
- **Show performance** continues to control health captions. Turning it off keeps dates and
  variances and removes the shape and label. The inspector always shows health.

## 5. Inspector

```text
Review drawings                          ↗   ×
▲ At risk              vs baseline · start +2d
Progress                              [ 60 ] %
! No forecast finish                     [Add]

Schedule            Start          Finish
  Baseline          02 Mar         10 Mar   locked
  Plan              [04 Mar]       [12 Mar]
  Duration          [9d]
  Actual            [04 Mar]       [  —   ]
  Forecast                         [  —   ]

▸ Performance
▸ Dependencies · 1 conflict
▸ Other properties
```

### 5.1 Layout

- Header: note title, open-note action and close button. Keep modifier-click and hover preview.
- Summary: health, the reference used and the most relevant signed variance. Prefer finish variance
  when finish is observed, then forecast variance, then start variance. Show the Status date when
  the view fixes one.
- Performance: the existing baseline and plan comparisons, durations and plan drift. Continue to
  follow **Compare against**.
- Dependencies: the existing Depends on and Blocks lists. Put conflict and waiting counts in the
  collapsed heading so a warning is never hidden.
- Other properties: visible Base properties, read-only, omitting any property shown above.
- Collapse the three lower sections initially and remember their state until the view closes. Make
  the headings keyboard operable. Stack start and finish on narrow panes.
- With tracking disabled, show only plan, duration, progress, dependencies and other properties.
  With tracking enabled, use Tracking language for all inspector text.
- For a milestone, show finish only, except for a planned start the note already stores.
  Omit duration, start variance and the actual start.

### 5.2 Editing

| Field | Editable when |
| --- | --- |
| Plan dates, duration, progress | Existing rules, unchanged |
| Actual start and finish, forecast finish | View is writable, **Edit actual dates** is on, no Status date is fixed, and the field maps to its own writable note property |
| Baseline | Never |

- Rename the toggle to **Edit actual and forecast dates**. Keep the stored key `ganttEditActual`
  and its default of off. The inspector does not require the actual lane to be visible.
- When a field is not editable, show its value and explain why in a title or help text.
- Write one property per change. Leave the other dates, progress, status and plan untouched.
- Clearing a field writes an empty value and keeps the property key. This reopens finished work.
- Match the input to the precision already stored in the note, then to the property's Obsidian type.
  If neither is known, use Date. Never convert an existing value's precision silently.
- Reject an actual date after today (or now) and an actual finish before the actual start. Accept a
  finish without a start, because the chart already reports that case. Allow any valid forecast.
- Show the error beside the field and keep the stored value. If a write fails, restore the
  previous value and show the failure in the same place.
- Leave an unset progress field empty instead of showing 0. Clearing the input writes nothing.

### 5.3 Missing-evidence prompts

Show these under the summary. Each prompt focuses the relevant field when it is editable. Prompts
never fill a value or block other edits.

| Condition | Prompt |
| --- | --- |
| Progress above 0 without an actual start, ordinary work only | No actual start |
| Progress at 100 without an actual finish | No actual finish |
| Actual finish with recorded progress below 100 | Progress is below 100 |
| Event in the `awaiting` state | Confirm the actual finish |
| Late start or overdue open work without a current forecast | No forecast finish, or Forecast is out of date |

Skip a prompt when its property is not mapped. Deadlines produce no prompts.

## 6. Milestones

### 6.1 Classification

- Keep `ganttMilestoneProperty` and `ganttMilestoneValue`. Relabel the value **Milestone deadline
  value**. Existing views keep their meaning.
- Add the optional text option `ganttMilestoneEventValue`, labeled **Milestone event value**.
- Compare exact values. If both options hold the same value, treat the note as a deadline.
- Classification requires tracking to be enabled, as it does today. Never infer it from a name,
  a one-day duration or a missing start.

### 6.2 Drawing

```text
Plan = baseline            ◆ Design approval

Plan moved             ◇───◆ Design approval

Occurred               ◇───◆ Design approval
                           ✓ 12 Mar · +2d  ■ Delayed
```

- Center the solid diamond on the planned finish day, or on the minute for Date & time. Use the
  category color. Put the name beside it.
- Draw a thin outline diamond at a differing baseline finish, joined by a thin line. Merge equal
  dates into the solid diamond and explain the match in the inspector.
- Draw the occurrence as a check mark on the actual lane. Draw a current forecast as a dashed
  outline diamond on that lane until the finish is observed.
- If a milestone has a separate planned start, draw a thin lead-in line from it. Dependency arrows
  attach to the ends of the underlying bar, so the line keeps an incoming arrow connected.
- Hide the native bar's surface, progress fill and resize handles. Keep the hit target at least
  24 px wide. Show hover, focus and selection on the diamond.
- Follow the existing track toggles for baseline, actual and forecast.

### 6.3 Milestones without a start

Today a note without a planned start is listed as unscheduled. A classified milestone with a planned
finish now appears at that date.

- Use the finish day as a temporary chart start. Never write it to the note.
- Disable chart move and resize for these notes and edit the finish in the inspector. Write only the
  finish property, through the ordered queue.
- Exclude them from being shifted by the existing FS policy. A shift would create a start date.
  Editing their finish does not shift successors in this package. State this in the inspector
  when a shift policy is active.
- Milestones with a stored start keep the existing move, resize and shift behavior.
- A milestone without a finish keeps the existing behavior.
- These notes now count toward the displayed range of their phase. Opening a view writes nothing.

## 7. Implementation boundaries

- Put health rules in `src/core/gantt/` as a pure function. Return a state code, signal and
  numeric variances. Keep translated labels in one table outside the rules. Chart captions, hover
  and inspector must all read that result.
- Replace the current performance label. Do not keep two rule sets.
- Extend the ordered write queue, echo gate and scoped grants in place. Use the granted `date` and
  `property` capabilities. Actual and forecast writes must stay outside plan diffing and cascade.
- Extend the mapping-collision check so a forecast write cannot reach another mapped role.
- Add new option keys to the option registry and the refresh schema.
- Store nothing derived. Require no migration of notes or `.base` files.
- Update the tracking specification, README property guide and Gantt contract with the change.

Left to the implementer: component split, class names, exact gray, marker sizes and animation, within
the contrast and accessibility checks below.

## 8. Delivery and acceptance

| Step | Scope | Evidence |
| --- | --- | --- |
| 1 | Health function, labels, captions, hover, neutral lane | Every row in §4.2 and §4.3 passes, including Date & time, mixed precision and missing baseline. Finished-work results match the tracking specification. |
| 2 | Inspector layout, read-only | No property appears twice. Collapsed headings show warnings. Existing detail tests pass or change for a stated reason. |
| 3 | Actual and forecast editing | A write changes exactly one property. Test clearing, future and reversed dates, failed writes, formulas, collisions, fixed Status date and read-only views. |
| 4 | Milestones | Test both kinds, equal option values, no start, start and finish, and no finish. With each shift policy, prove that no start property is created. |
| 5 | Integration | Type checking, lint, full tests, production build, artifact checks and conformance. |

Each step leaves the view usable. Native acceptance in Obsidian uses dummy notes and covers light and
dark themes, a red and a green category color, narrow panes, a popout, keyboard-only use, all
scales, scrolling, and note YAML before and after each edit. Check marker shapes at 3:1 contrast and
text at 4.5:1 against the default themes.

Tracking-disabled views must keep their chart behavior. Rollback is restoring the previous build,
because no stored data changes shape. A blank new option restores the single milestone kind.

## 9. Calls approved with this design

1. A forecast past baseline marks unstarted work At risk, even after its deadline.
2. A plan moved past baseline, without a forecast, stays neutral and shows the drift as a number.
3. One toggle controls both actual and forecast editing.
4. Views with a fixed Status date keep actual and forecast dates read-only.
5. Upcoming work and deadlines have no caption on the chart.
6. Milestones without a start can be moved only through the inspector.
