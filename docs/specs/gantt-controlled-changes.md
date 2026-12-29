# Gantt controlled changes (package 3)

Status: Approved in principle by the maintainer · 2026-12-26. Implementation follows the roadmap.
Builds on [schedule health](gantt-schedule-health.md) and [dependency analysis](gantt-dependency-analysis.md).
Source decisions: [dependency plan](../../tasks/gantt/dependency-task-logic.md).
Implementation: [package 3 plan](../../tasks/gantt/packages/package-3-controlled-changes.md).

## 1. Intent

Let the user change a relation from the chart without writing to the wrong property, and let a moved
task carry its successors only after the user has seen and confirmed every affected note.

### Goals

- Choose the relation type when a drawn line could mean more than one property.
- Add or remove exactly one typed link and leave other links between the same notes intact.
- Shift successors for FS, SS, FF and SF under the existing policies, with a two-step confirmation.

### Non-goals

- Lag, lead, working-day shifts, resource leveling and automatic status or progress changes.
- A second relation type drawn between an already linked pair. The chart refuses it.
- Undo across notes, or shifting notes outside the current view.

### Failures even if it works

- A drawn line lands in a property the user did not choose.
- Any successor note changes before the second confirmation.
- A prompt appears for a move that affects nothing else.

## 2. Decisions and authorization

| Topic | Maintainer decision, 2026-12-26 |
| --- | --- |
| Relation type | Save without a menu when one type is mapped. When several are mapped, open a menu after drawing, preselect the type implied by the endpoints, and disable types that cannot be written safely. |
| FS-only views | Save a drawn FS link directly. |
| Shifts | Two confirmation layers for every type, including today's FS shifts. |
| Drawing a link | Never shifts dates. |

`AGENTS.md` bars extraneous modals and task editing interfaces unless explicitly instructed. The
maintainer explicitly requested this confirmation. It accepts no task input and only approves or
declines a write that would otherwise happen silently. `AGENTS.md` also limits dependency behavior
to `gantt.md` §3.5, so D5, D6 and §3.5 must be updated in the same change.

## 3. Approaches considered

| Approach | Trade-off |
| --- | --- |
| **A. Hold the write, preview, then write (chosen)** | The edited bar stays where it was dropped while the user decides. Needs a check for changes made meanwhile. |
| B. Write the edited task first, then offer to shift the rest | Simple, but Cancel can no longer restore the original state. |
| C. Write everything and offer Undo | Fewer clicks, but notes change before consent and multi-note undo is not atomic. |

For links, veto the chart's own change and write through the ordered queue. Letting the chart apply it
would delete every relation between the pair, because it matches only the predecessor.

## 4. Relation editing

### 4.1 Creating

- One mapped type: no menu. Save a matching line. Refuse another type with a notice that names the
  mapped type, as FS-only views do today.
- Several mapped types: open a small popover at the drop position. Show both note names and all four
  types with their meaning and mapped property. Preselect the implied type if it is writable. If it
  is not, select nothing and disable Save.
- Disable a type that is unmapped, not mapped to a note property, or shares its property with another type, and say why.
- Save writes one link to the successor's chosen property. Escape, Cancel or an outside click writes
  nothing. The line appears only after the write succeeds.
- The popover does not hold back Bases updates. Before writing, check again that both notes are in the
  view, the type is still writable, the link is absent and no cycle results. Otherwise explain and stop.
- An edit made right after a link change never removes that link.

### 4.2 Removing

- From the inspector, remove exactly the listed type, even when the view hides the predecessor.
- From an arrow, remove it directly when the pair has one relation. When it has several, the chart
  cannot say which arrow was selected, so open the same popover with only the existing types and
  nothing preselected.
- A relation line, including FS, changes only after the successor note write succeeds. Relation
  writes never move dates. The chart refuses a second drawn relation between an already linked
  pair; add that type through the successor note properties.
- Edit the text stored in the note, not the value Bases normalizes. Preserve unresolved links, the
  aliases of other links and list or text storage. If no stored link matches, or an entry cannot be
  read as a link, write nothing and say so.

## 5. Automatic shifts

### 5.1 When

Evaluate after a plan move, resize or inspector date edit when **When predecessor moves** is active.
The policy is inactive when the view is read-only, **Move bars** is off, or a needed Start or End
mapping is not a note property.
Loading, filtering, drawing or removing links, reordering, changing a phase or progress, and editing
actual or forecast dates never shift. When a moved child changes the range of its phase, the phase's
successors shift as they do today. A stored phase range that was already out of date is not a change.
If no successor needs to move, save the edit without a prompt.

### 5.2 Calculation

Process successors in dependency order. Preserve duration and visit each task once. Directly edited
tasks are authoritative and never moved again.

| Policy | Rule |
| --- | --- |
| Shift only when dates overlap | A successor moves only if a link from a changed predecessor is now violated. Shift it by the largest shortfall across all of its known incoming links. |
| Shift and maintain time | Shift by the change in the predecessor endpoint used by the link: finish for FS and FF, start for SS and SF. With several changed predecessors use the latest result. Never break a satisfied link or worsen an existing conflict with another predecessor. |

- A resize therefore moves FS and FF successors under maintain time when the finish changes. Today
  only a change of start does so.
- Round an overlap repair up to whole calendar days for a Date successor. Under maintain time, compare the
  day boundaries of the old and new endpoint, so moving a predecessor back also returns the successor.
  Keep minutes for Date & time.
- Treat a milestone as the end of its finish day, as in [dependency analysis](gantt-dependency-analysis.md) §3.
- Record the link that determined each shift and show it in the preview.

### 5.3 What is never shifted

A blocked task stays put, is listed with a reason and does not pass the shift on.

| Boundary | Reason shown | Basis |
| --- | --- | --- |
| Milestone without a stored start | No start date | Package 1 |
| Stored finish missing while End is mapped | No finish date | A shift would create it |
| Start or End is a formula | Calculated date | Existing rule |
| Phase or synthetic group | Phase dates follow their tasks | Phases are derived |
| Member of a dependency cycle | Circular dependency | No valid order |
| Finished work | Finished | **Proposed, undecided** |
| Deadline milestone | Fixed deadline, with days exceeded | **Proposed, undecided** |

Events with a stored start and unfinished work that has started still shift, in planned dates only.
Baseline, actual, forecast and progress never change. Links to notes outside the view cannot be
checked, so the preview always says that hidden notes are not included.

After shifts, recompute displayed phase ranges. Write them only if **Write phase dates** is on, and
count those notes in the confirmation. A phase that grows because of a shift does not start another
round. Any resulting conflict is shown normally.

## 6. Two-step confirmation

```text
Step 1 · Review impact                    Step 2 · Confirm
  Testing          12 → 15 Mar  +3d         Change planned dates in 3 notes?
  Final report     13 → 16 Mar  +3d  FF       Testing, Final report, Handover
  Handover         17 → 20 Mar  +3d  FS     [Back]  [Shift 3 notes]
  Not moved
    ◆ Contract end   Fixed deadline, 1d over
  Reserve to deadline   2d → −1d
  Newly critical        Final report
  Hidden notes are not included.
  [Cancel]  [Move only Testing]  [Continue]
```

- **Cancel**, Escape and closing the dialog restore the chart and write nothing, including the
  user's own move.
- **Move only** writes the direct edits and leaves successors alone. For a phase drag, label it
  **Move only the edited tasks (N)**. N counts edited tasks, not phases. New conflicts appear normally.
- **Continue** opens step 2. **Back** returns. Initial focus is Cancel, then Back, so pressing Enter
  twice cannot approve a shift.
- Show reserve and newly critical work only when package 2's critical path option is on. Mark an
  incomplete result as incomplete.
- Follow Tracking language when tracking is enabled, otherwise English. Use text beside every sign.

## 7. Concurrency and failures

- The dialog holds the edit's place in the write queue and keeps the echo gate closed. Bases updates
  wait, so the preview and chart do not change underneath the user.
- Before opening the dialog and again before writing, compare the stored plan dates and links of every note
  to be written with what the chart last rendered or this view last wrote. Any other value cancels the
  whole operation with a notice, and the view reloads. This also catches an outside edit that was
  already waiting when the dialog would open.
- A chart edit made during the dialog or while its notes are being written is discarded with one notice
  when the operation ends. Its task array predates the shift and could move successors back.
  Actual, forecast and relation writes are independent and continue in order.
- After the dialog, give Bases the normal settling time before rendering, however long it was open.
- Closing the view closes the dialog or popover as Cancel. Once a shift is confirmed, closing the view does
  not interrupt the remaining writes. A dialog error counts as Cancel and shows a notice.
- Write one note at a time: direct edits first, then successors in dependency order. Stop at the
  first failure and do not roll back, because a rollback can fail too. Tell the user which notes
  changed and which did not, show the written state, then reload from Bases.
- If a note's stored plan dates or links changed outside the chart, write nothing and cancel the
  operation.

## 8. Compatibility

- No new option keys and no migration. Remove "(read only)", set by package 2, from the SS, FF and SF labels.
- Views that map SS, FF or SF now honor their stored shift policy. It was forced off before. The
  confirmation prevents a silent change. The default remains **Do not shift automatically**.
- Include the SS, FF and SF mappings in the tracking collision check because they become writable.
- FS shifts on moves keep their dates for single links. Changes are the confirmation, propagation of
  finish resizes, checking unchanged predecessors, and leaving cycles, phases and incomplete notes in place.

## 9. Acceptance

1. Drawing each of the four types changes one property on one note. Removing FF keeps FS on that pair.
2. Chain, diamond, cycle, negative move, resize, mixed precision and every blocked reason pass under
   all policies. Compare the YAML difference with the notes listed in step 2.
3. Cancel, Escape, closing the view before confirming, and an external edit before or during the dialog
   cause no write.
4. A failure on the second of three notes reports exactly one changed note.
5. A move without a downstream effect shows no dialog.
6. Native checks: keyboard only, popout window, narrow pane, both themes and touch.

## 10. Decided behavior

1. Finished work is not shifted.
2. Deadline milestones are never shifted. The preview shows the overrun instead.
3. A move whose only effect is to breach a deadline or another blocked task saves without a prompt and
   shows the conflict afterward.
4. A partly failed shift is reported and not rolled back.
5. Under maintain time, changing either endpoint shifts successors according to their relation type,
   including FS and FF finish changes.
6. Views that map SS, FF or SF honor their stored shift policy, behind the confirmation.
7. Links stored on a phase note without a planned start stay read-only and have no arrow on the chart.
