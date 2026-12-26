# Upgrade Gantt Chart from 1.5.1 to 1.7.0

The [npm metadata](https://registry.npmjs.org/@jaeungkim/gantt-chart/1.7.0) identifies
commit `aa55ea05948b9f32720c0f32e2c1b1404f25ef0e`. The [upstream lockfile](https://github.com/jaeungkim/gantt-chart/blob/v1.7.0/pnpm-lock.yaml)
resolves Day.js 1.11.23 and Zustand 5.0.15. Both remain covered by the MIT notices.

## Integration checks

- [1.6.0](https://github.com/jaeungkim/gantt-chart/releases/tag/v1.6.0) added
  `rowHeight`, `barHeight` and `style`. Verify track alignment after resizing rows.
  Upstream also removed its keyboard and ARIA layer. Check keyboard access to
  Unimian's own detail controls in Obsidian.
- [1.7.0](https://github.com/jaeungkim/gantt-chart/releases/tag/v1.7.0) bundles
  Day.js and passes native `Date` values to formatters, range callbacks and
  working calendars. Read these dates in UTC. Task endpoints remain ISO strings
  with exclusive ends. Preserve the floating local conversion in the date adapter.
- Run type checking, the Gantt write-back round-trip tests and artifact verification.
  Record automated results and native acceptance separately in the
  [handoff](../../docs/handoff/current.md).
