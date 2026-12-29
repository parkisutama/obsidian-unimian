# Gantt inspector, schedule health and milestones

Discussion record · 2026-12-26. No implementation authorized by this discussion.
The [README property guide](../../README.md#suggested-gantt-properties) is an optional convention.
The following design ideas remain proposals. The [schedule health draft](../../docs/specs/gantt-schedule-health.md)
consolidates the decisions for package 1 and takes precedence where the two differ.

## Decisions to preserve

- The vault owns category names, allowed values and colors. Follow the mapped property preset
  and Pretty Properties integration. Never ship a category-to-color dictionary, infer semantics
  from a name, or invent a palette for unknown values. Fall back to the neutral theme style.
- Keep a category's identity stable across plan revisions. Schedule health is a separate,
  derived signal. A red user-defined category can have healthy timing and vice versa.
- Keep the Gantt surface focused on dates. Hover or keyboard focus gives a short summary,
  click opens the inspector, and the Bases table handles cross-note comparison.
  Leave the comparison tree out and defer the legend.
- Users decide which properties matter in each view. Never create a property, select a status,
  fill an actual date or shift a schedule merely because a field is missing.

## Proposed inspector

Keep the note title, open-note action and close button visible. Give the outcome, reference,
signed finish variance and progress a single summary area. Collapse secondary sections.
An example of a late start recovered by the approved finish follows.

```text
Review drawings                          ↗   ×
Recovered                 Baseline · 0 days
Progress                              100%

Schedule                 Start       Finish
  Baseline               02 Mar      10 Mar   locked
  Current plan           04 Mar      12 Mar
  Actual                 04 Mar      10 Mar

Performance                    vs baseline
  Start variance                    +2 days
  Finish variance                    0 days
  Duration variance                 −2 days

▸ Dependencies
▸ Management
▸ Other properties
```

Use aligned dates and numbers. Stack start and finish on narrow panes. Show forecast only
while work is open. Reuse the mapped property's native editor and preset options where supported.
Keep formula results, derived metrics, inverse links and baseline read-only. Respect view
permissions and scoped grants. Show errors beside the affected field and retain the prior value
if a write fails. A field appears once even if it is also visible in the Base.

Decided 2026-12-26: the first version edits schedule fields only. Add actual start, actual finish
and forecast to the existing plan dates, duration and progress. Keep other properties read-only.
The public Obsidian API has no reusable property editor, so each control is ours to maintain.

## Required fields and schedule health

A view could mark mapped fields as optional, recommended or required. Derived values are
read-only. Put missing fields near the top with a direct edit action. Candidate checks include
missing actual start with positive progress, missing finish at 100%, and missing forecast on
overdue open work. Treat them as configurable warnings. Exempt milestones from duration and
actual-start requirements. Keep existing notes visible even if incomplete.

Proposed RAG presentation uses a labeled indicator beside the outcome. Pair color with text and shape. Keep the plan's preset color intact.
Show the reference and reporting date used. Separate observed outcome from current risk.

| Evidence at the reporting date | Proposed signal |
| --- | --- |
| Finished early, on time or recovered | Green · Ahead, On schedule or Recovered |
| Open and forecast exceeds the reference finish | Amber · At risk |
| Open, started late, no current forecast | Amber · At risk |
| Open, started late, current forecast meets the reference finish | Neutral · Show the signed start variance |
| Recorded late finish or confirmed open work past the deadline | Red · Delayed |
| Deadline passed without actual evidence | Neutral · Awaiting confirmation |
| Future work, missing reference or stale evidence | Neutral · Upcoming, Unknown or Stale as applicable |

Decided 2026-12-26: a current forecast overrides the risk implied by a late start. A stale
forecast does not count as current. The implementation still marks every late start At risk.

Decided 2026-12-26: show health as a labeled marker beside the actual lane, without tinting the
lane. Draw the lane in a neutral theme gray in place of the theme accent. Proposed markers are
● green, ▲ amber, ■ red and ○ neutral, using theme color variables.

Working proposal, presented 2026-12-26 without objection: always measure health against baseline.
Show a neutral No baseline marker when it is missing. Apply no day tolerance.

Do not invent a one-day or three-day tolerance. Discuss whether configurable thresholds should
affect risk only or also the health badge. Always retain the exact signed date variance.
Optional expected progress assumes linear work over the selected interval and requires an
explicit opt-in. Report actual minus expected in percentage points. Skip milestones and
invalid durations. Never use the estimate to populate progress.

## Milestone sketch

Identify a milestone through a mapped property and matching preset value. Ordinary one-day
work keeps a bar. Anchor the milestone to its finish date, including when no start exists.

| Meaning | Proposed shape |
| --- | --- |
| Planned event | ◆ solid diamond in the property's preset color |
| Different baseline | ◇ thin outline at the approved finish |
| Actual occurrence | ✓ marked diamond on the actual lane with date and signed variance |
| Forecast only | Dashed outline with a forecast label |

Merge coincident baseline and plan markers and explain the match in detail. Keep distinct
hit targets for nearby markers at coarse zoom. Attach arrows to the event date. A contract
deadline can be reference-only, with no completion prompt. An approval event may need an
actual finish. No name matching or automatic completion.

Decided 2026-12-26: support two milestone kinds. The existing Milestone value keeps meaning a
deadline and never prompts. A new optional view setting names the event value. An event past its
date without an actual finish shows the neutral Awaiting confirmation marker. Leaving the new
setting empty preserves current behavior.

## Next discussion

1. How should missing presets appear in light and dark themes?
2. After the schedule-only version, is inline editing of other mapped properties worthwhile?
3. Consider optional Basic, Advanced and Project control view presets. Keep them editable
   and independent of vault schemas. Revisit typed dependency editing and lag/lead in the
   [dependency plan](dependency-task-logic.md).
