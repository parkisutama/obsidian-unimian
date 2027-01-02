# Gantt packages 1–3: roadmap and shared contract

Status: Approved in principle by the maintainer · 2026-12-26. Implementation runs on `feat/gantt-packages`.

| Package | Specification | Plan |
| --- | --- | --- |
| 1. Schedule health | [Approved design](../../../docs/specs/gantt-schedule-health.md) | [Plan](../../../docs/specs/gantt-schedule-health/plan.md) |
| 2. Dependency analysis | [Approved design](../../../docs/specs/gantt-dependency-analysis.md) | [Plan](../../../docs/specs/gantt-dependency-analysis/plan.md) |
| 3. Controlled changes | [Approved design](../../../docs/specs/gantt-controlled-changes.md) | [Plan](../../../docs/specs/gantt-controlled-changes/plan.md) |

## Shared contract

A plan may refine a body but must not rename or reshape these exports without updating this table.
Task ids are `P1-T1`, `P2-T1`, `P3-T1` and so on. "Owner" introduces the export.

| Export | File | Owner | Consumers |
| --- | --- | --- | --- |
| `type MilestoneKind = "deadline" \| "event"`; `ScheduleInput.milestone?: MilestoneKind` (was boolean) | `src/core/gantt/scheduleTracking.ts` | P1 | P2, P3 |
| `type HealthSignal = "green" \| "amber" \| "red" \| "neutral"`, `type HealthState`, `interface ScheduleHealth { state; signal; startVariance?; finishVariance?; forecastVariance?; planDrift?; unit: "day" \| "minute" }` | `src/core/gantt/scheduleHealth.ts` | P1 | P1 views |
| `assessScheduleHealth(input: ScheduleInput): ScheduleHealth` | `src/core/gantt/scheduleHealth.ts` | P1 | P1 views |
| `observedFinish(input: ScheduleInput): string \| undefined`, `currentForecast(input: ScheduleInput): string \| undefined` | `src/core/gantt/scheduleHealth.ts` | P1 | P1 views. P2 reads mixed precision itself, and must agree when precision matches. |
| `scheduleText(indonesian: boolean): ScheduleText` | `src/views/gantt/scheduleText.ts` | P1 | P2, P3 add keys |
| `renderDependencySection(props): ComponentChild` | `src/views/gantt/detailDependencies.ts` | P1 (moved out of `detailPanel.ts`) | P2, P3 extend |
| `GanttWriteBack.writeScheduleDate(path: string, propertyId: string, value: string \| null): Promise<MutationResult>` | `src/views/gantt/writeBack.ts` | P1 | P1 inspector |
| `MILESTONE_CLASS`; mapping result field `fixedStart: ReadonlySet<string>` for milestones without a stored start | `src/views/gantt/taskMapping.ts` | P1 | P3 must never shift these |
| `requiredShift(type: DependencyType, predecessor: DateSpan, successor: DateSpan): number` in milliseconds, 0 when satisfied | `src/core/gantt/dependencyRules.ts` | P2 | P3 |
| `DependencyStatus.violations: DependencyViolation[]` with `{ type, predecessorId, shortfall }` | `src/core/gantt/dependencyStatus.ts` | P2 | P3 preview |
| `analyzeCriticalPath(input): CriticalPathResult` | `src/core/gantt/criticalPath.ts` | P2 | P3 preview |
| `interface DateSpan { start; end }` (ms, exclusive end), `dateSpan`, `dependencyGap` | `src/core/gantt/dependencyRules.ts` | P2 | P3 |
| `interface TaskFacts`, `buildTaskFacts`, `LinkCoverage`, `MissingPredecessor` | `src/core/gantt/taskFacts.ts` | P2 | P3 finished and deadline blocks |
| `buildLinkCoverage`, `findMissingPredecessors`, `UndatedNote` | `src/core/gantt/linkCoverage.ts` | P2 | P3 preview |
| `CRITICAL_CLASS`, `CriticalPathInput` (takes `coverage`), `CriticalPathResult`; mapping fields `phaseDependencies`, `undated` | as typed in the package 2 plan | P2 | P3 preview |
| `analyzeSchedule` returns structured `ReportLine` codes | `src/core/gantt/scheduleTracking.ts` | P1 | P2, P3 |
| `applyGanttDependencyPolicy(..., fixed?: ReadonlySet<string>)`, `GanttWriteBack.replaceScheduleGuards`, `rollUpPhaseDates(..., fixed?)`, `GanttMutationPlanOptions.fixedStart?` | `cascade.ts`, `writeBack.ts`, `phaseRollup.ts`, `mutationPlan.ts` | P1 | P3 replaces `cascade.ts` with `shiftPlan.ts` |
| `planDependencyShift(input)`: pure preview before any write. `ShiftPlanInput` includes `facts: ReadonlyMap<string, TaskFacts>` and `phaseIds: ReadonlySet<string>` | `src/core/gantt/shiftPlan.ts` | P3 | P3 views |

## Cross-package decisions after review

- A fixed-start milestone never gains a planned start: not by snapping, canonicalization, phase
  roll-up, cascade or partial edits. P1-T5 adds a last guard at mutation-plan level. P3 keeps it.
- A phase whose range really changes because a child moved still shifts its successors, as today. A
  stale stored phase range is not a change. P1-T5 fixes today's drift by comparing against `before`
  rolled up with the new parent structure. P3's planner does the same with `phaseIds` and treats
  such a phase as a source of shifts, never as a user edit in `directIds` or the preview counts.
- Dependency checks use the dates the user sees. P2-T6 rolls up phases before checking and parses the
  links of undated phase notes in `taskMapping.ts`.
- P3 uses `TaskFacts` for finished work, deadlines and milestone spans. It never reads schedules for
  those, because schedules exist only with tracking on.
- The critical path pushes delay forward through violated links before reporting float and reserve.
- P2-T2 may be developed early but merges immediately before P2-T6.
- P3-T3 splits into P3-T3a (`writeBack.ts`, `mutationPlan.ts`) and P3-T3b (view wiring).
- P3-T5 precedes P3-T2, because both edit `esbuild.config.mjs`. P3-T4 also depends on P1-T5.
- P2-T6 relabels the SS, FF and SF options "(read only)". P3-T3b removes that suffix.
- Every task ends with type checking, lint and its focused tests.

## Rules for every task

- `requiredShift` returns raw milliseconds. P3 rounds up to whole days for Date successors.
- Pure rules live in `src/core/gantt/` and never import `obsidian`. Views write only through grants.
- Follow `AGENTS.md`. Tests that run repository code use the strict sandbox recorded in the handoff.
- Start from the committed baseline in P0. One integration owner merges tasks.

## P0: committed baseline

Owner: integration owner, after the maintainer authorizes branch and commits.

1. Decide whether the untracked `skills/` directory belongs in the repository. Leave it out if unsure.
2. Create a feature branch from `main` with the current Gantt work, specifications and plans.
3. Run the full gate in the strict sandbox: type checking, both linters, Markdown lint, all tests,
   production build, artifact checks and conformance.
4. Commit, then record the SHA and results in the handoff. Every worktree starts from that SHA.

A worktree made from the current `main` would lack the tracking code that all three packages extend.

## Schedule

At most three writers work at once, each in its own worktree. The integration owner merges after each
wave and is the single active writer of the handoff. Tasks in one wave write different files.

| Wave | A | B | C | Merge note |
| --- | --- | --- | --- | --- |
| 0 | P0 | — | — | Gate passes and SHA recorded |
| 1 | P1-T1 | P1-T5 | P2-T1 | P1-T5 fixes today's phase drift |
| 2 | P1-T2 | P2-T3 | P2-T4 | |
| 3 | P1-T3 | P1-T4 | P2-T5 | |
| 4 | P1-T6 | P2-T2 | P3-T1 | Hold P2-T2 |
| 5 | P1-T7 | P3-T4 | P3-T5 | P3 tasks merge to the P3 branch |
| 6 | P1-T8 | P3-T2 | P3-T3a | |
| 7 | P1-T9 | P3-T6 | — | Hold P3-T6 on the P3 branch |
| 8 | P1-T10 | P2-T6 | — | **Package 1 ships** first, then merge P2-T2 and P2-T6 |
| 9 | P2-T7 | — | — | |
| 10 | P2-T8 | P3-T3b | — | **Package 2 ships** |
| 11 | P3-T7 | — | — | Merge the P3 branch as one unit |
| 12 | P3-T8 | — | — | **Package 3 ships** |

Longest chain: P0 → P1-T1 → T2 → T3 → T6 → T7 → T8 → T9 → P2-T6 → P2-T7 → P3-T3b → P3-T7 → P3-T8. It
has one task in every wave, so more writers would not shorten it. `BasesGanttView.ts` and
`scheduleText.ts` have one owner at a time.

The maintainer asked for implementation by OpenCode agents on a free DeepSeek model, to save frontier
model tokens. The integration owner reviews each result and runs the gate before merging it.

The free DeepSeek quota ran out during wave 5. The maintainer switched the agents to GPT-6 Luna, also
through OpenCode. P3-T1, T2, T4 and T5 add modules that nothing uses yet, so they merge to
`feat/gantt-packages` directly and later agents can build on them. P3-T3a, T3b, T6 and T7 change behavior
and stay off that branch until package 2 is complete.

### Do not deploy

- P2-T2 without P2-T6: conflict wording would be wrong.
- P3-T6 without P3-T7: stored shift policies would silently stop working.
- A partly merged Package 1: captions and the inspector could disagree.

## Review record

Three independent reviewers checked the first drafts on 2026-12-26 and reported 36 findings, 5 of them
blockers. The authors verified each against the code and revised the plans. Two were applied in part:
phases remain a source of shifts when their range really changes, and links of undated phase notes stay
off the chart row. The revised plans had a consistency check by the integration owner, not a second
independent review. No plan code or test has been executed.
