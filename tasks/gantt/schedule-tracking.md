# Schedule tracking implementation plan

Source: [behavior and acceptance cases](../../docs/specs/gantt-schedule-tracking.md).

1. Test the nine completed outcomes, historical cutoffs, missing data and floating dates in the pure core.
2. In parallel, map opt-in Bases settings, retain original values and disable writes on alias conflicts.
3. In parallel, position scoped tracks against the chart's timeline and release observers on teardown.
4. Integrate the results in the detail panel and a keyboard-accessible comparison list, including unscheduled entries.
5. Verify the view with tracking on and off, nested setting changes and alias conflicts. Run isolated tests,
   type checking and diff review. Record native visual checks separately in the handoff.

Keep FS scheduling unchanged. Roll back the feature per view by disabling tracking.
