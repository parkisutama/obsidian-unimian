# AGENTS.md — Unimian

## Development routing

1. Check the target repository, branch, HEAD and local changes. Preserve unfinished work. Read the local constraints below before editing.
2. Use `skills/univeritas-route/SKILL.md` to choose one method for the requested outcome. Read only the relevant plan, decisions, source and tests. Respect scope limits such as “review saja”.
3. Resume an existing task branch or start a short-lived GitHub Flow branch before new artifacts. Keep shared tooling changes separate from product work.
4. For stage 6, use `docs/specs/<slug>/plan.md` relative to the plugin root. Use the same lowercase kebab-case slug across plugins. This overrides skill defaults and dated filenames.
5. For the Univeritas quality roadmap, open or update `docs/specs/quality-roadmap/plan.md`. Reuse existing task registers. Create adjacent `spec.md` or `tasks.md` only as needed.
6. Resolve the current worktree with `git rev-parse --show-toplevel`. Check `git worktree list` for pending work. Move plans as regular files. Leave no symlink or redirect. Start a dependent worktree from a commit containing the plan, or coordinate with the current writer first.

Use the approved PRD, SPEC and ADRs for decisions. Record G1 in the PRD, G2 in the SPEC or bounded PR, and G3 in the release record or patch PR. Reuse explicit decisions within their scope. Never infer approval from a prompt example, elapsed time or passing tests.

## Quality and handoff

- Follow the [engineering standard](https://github.com/parkisutama/obsidian-univeritas/blob/main/docs/obsidian-plugin-engineering-standard.md) and [quality roadmap](https://github.com/parkisutama/obsidian-univeritas/blob/main/docs/quality-roadmap.md#repository-handoff). In the local Univeritas workspace, prefer the checked-out copies in `../docs/`. Standalone checkouts use their own tracked configuration.
- Use Node from `.node-version`, pnpm from `package.json` and shared pins from `conformance/toolchain.json`. Install with `pnpm install --frozen-lockfile`. Propose shared tool, workflow and skill changes in Univeritas first.
- Work one testable task at a time. Reproduce defects with a failing regression test. Preserve data, identifiers, SPDX notices and platform constraints. Update affected documentation and link the task to evidence.
- Run focused tests and `pnpm run check` per task. Run `pnpm run verify` before integration or push. Check peers and audit the full graph for dependency changes. Report failures and skipped checks. Never bypass hooks or weaken gates.
- Keep credentials, private vault data and raw session logs out of reports and delegated work. Do not read secrets. Treat `dev`, `deploy` and native scripts as potential vault writes. Verify the authorized test target first.
- Follow the repository's explicit permissions. Review the staged diff and use Conventional Commits when authorized. A local commit grants no permission to push, open a PR, merge, change remotes, deploy or release.
- Record branch, tested SHA, results, native gaps, blockers and next action in the applicable local handoff. Distinguish local checks, hosted CI and native Obsidian acceptance.
- For a progress report, verify the Univeritas root. If the worktree is elsewhere, inspect the parent of the primary plugin checkout from `git worktree list`. From the verified Univeritas root, follow `docs/progress/README.md` and update only `docs/progress/<manifest.id>.md`. Preserve history. If unavailable, return a draft and state that it was not saved.

## Read first

Read `docs/handoff/README.md` and `docs/handoff/current.md` on the active branch. Use the view-specific contract and [write access decision](docs/architecture/view-write-access.md).
Unimian enriches Obsidian Bases with Calendar, Swimlane, Gantt, Timeline and Sticky Note views on desktop and mobile.

## Product invariants

- **Read-only by default.** Views may write only as described in the [view write access decision](docs/architecture/view-write-access.md). Do not impose a task schema, manage task states or create task hierarchies.
- **View Enrichment Only:** All logic related to task creation, quick capture, natural language date parsing, and recurrence algorithms has been intentionally stripped from the original codebase. Do not reintroduce them.

## Codebase Lineage & Architecture

This project is a heavily modified derivative work. When generating or modifying code, you must respect the existing architectural patterns derived from these sources:

1. **Base Architecture (Obsidian Planner):** - Origin: [SawyerRensel/Planner](https://github.com/SawyerRensel/Planner)
   - Retained: Calendar (FullCalendar), Kanban view implementations (the Kanban view is now named Swimlane).
   - Removed: Task list view, item modals, quick capture, `chrono-node` (date parsing), `rrule` (recurrence), and blocking dependencies.
2. **Gantt Integration:**
   - Library: [@jaeungkim/gantt-chart](https://github.com/jaeungkim/gantt-chart), a React library run on Preact through build aliases (`scripts/ui-runtime-aliases.mjs`). React itself is never installed.
   - Origin: the view was first built on Frappe Gantt, adapted from [lhassa8/obsidian-bases-gantt](https://github.com/lhassa8/obsidian-bases-gantt); that view was removed on 2026-09-20 (`docs/specs/gantt-frappe-removal.md`).
   - Objective: map Bases entries to the library's task model and write edits back to the user's own properties. The contract is `docs/specs/gantt.md` (view id `unimian-gantt`, displayed as "Gantt"; stored option keys are `gantt*`, never `ganttBeta*`).
3. **Styling & Color Configuration:**
   - Integration: the optional Unitie metadata API v1, read only through `src/integrations/UnitieAdapter.ts`. It replaced Pretty Properties; do not reintroduce it.
   - Objective: use Unitie option colors, labels, order and descriptions when the plugin is present. Without it, fall back to explicit colors, `valueStyles` or theme defaults.

## Product constraints

### 1. Feature Development (Do's)

- Focus strictly on mapping Obsidian frontmatter properties (e.g., `date_start`, `date_end`, `status`, `progress`) to the respective view engines (the Gantt chart library, FullCalendar).
- Ensure DOM elements created by third-party libraries (like the Gantt chart) are properly scoped within Obsidian's view containers (`this.containerEl`).
- Clean up all library instances, DOM listeners, and Obsidian events during view unmounting or plugin `onunload()`.
- Write clean, self-explanatory, and modular code. Avoid massive monolithic functions.

### 2. Strict Constraints (Don'ts)

- **NO Task Logic:** Do not write code to auto-update statuses or handle recurring tasks. Dependencies are the one exception, and only as specified in `docs/specs/gantt.md` §3.5: derived blocking/conflict display and the optional schedule policies, all driven by the user's Depends on property.
- **NO Extraneous Modals:** Do not implement quick capture modals or task editing interfaces unless explicitly instructed to bridge a native Obsidian Base feature.
  - **Authorized modal exception:** Gantt may show the two-step shift confirmation described in `docs/specs/gantt-controlled-changes.md` §6. It accepts no task input and only confirms or cancels scheduled writes. This exception does not authorize task-creation or task-editing modals.
- **NO Hardcoded Styles:** Do not inject hardcoded HEX/RGB colors for task categories. Resolve colors through `src/platform/colors/ColorResolver.ts` (Unitie, local styles, theme variables).
- **NO Generic Solutions:** When implementing the Gantt view, account for Obsidian's specific theme switching (light/dark mode) and Base API data lifecycle.

### 3. Gantt-Specific Guidelines

- Map Bases entries to the library `Task` shape in `src/views/gantt/taskMapping.ts`; the pure rules (dates, links, phases, sequence, cascade, derived status) live in `src/core/gantt/` and must not import `obsidian`.
- Dates are floating local time: `Date` properties are `YYYY-MM-DD` with an inclusive end, `Date & time` properties are `YYYY-MM-DDTHH:mm` with no offset. The library keeps them in UTC and reports edits as ISO strings ending in `Z`; that `Z` is not an instant. Always convert through `src/core/gantt/dates.ts`.
- Write only through the scoped grants in `src/platform/mutations/grants.ts` (`ViewRegistry.mutationsFor`). Never call `processFrontMatter` or import `LegacyMutationGateway` from `src/views/gantt/` (the architecture guard fails it). See `docs/architecture/view-write-access.md`.
- Write links through `wikiLinkText` / the vault's link settings, never by wrapping text in `[[ ]]` yourself; damaged values must heal, not grow.
- Keep the whole-array `onTasksChange` diffing, the ordered write queue, and the echo gate intact when touching `writeBack.ts`.

### 4. UI & Copy Guidelines

- Use sentence case for UI elements.
- Ensure all views remain responsive to Obsidian's pane resizing.
- Delegate UI styling to the CSS modules under `src/styles/` (merged into `dist/styles.css`) using Obsidian's standard CSS variables (`var(--background-primary)`, `var(--text-normal)`, etc.) and colors from `ColorResolver`.

## Agent handoff

- Ubuntu is the primary development environment; Windows is for native Windows acceptance on the same feature branch and an explicitly recorded code commit.
- Use one active writer per handoff turn. Fetch and fast-forward before taking a turn; stop on divergence or unrelated dirty work.
- Record commands, results, blockers, tested code SHA, and the next owner in the handoff. A handoff-only commit does not establish that its parent code passed tests.
- Keep credentials, session transcripts, local caches, dependencies, and private vault content out of handoff documents and Git.

## Release

Releases follow the workspace engineering standard. The human release gate is merging the Release PR.

- Never merge a Release PR, create a tag, or publish a release. Never edit `version` in `package.json` or `manifest.json` by hand; the Release PR does it.
- Write pull request titles as Conventional Commits: the title becomes the commit on `main` and decides the next version and the changelog entry.
- When a Release PR for a **minor or major** version is open and the maintainer asks for the release record:
    1. Copy `docs/releases/TEMPLATE.md` to `docs/releases/X.Y.Z.md` on the Release PR branch.
    2. Fill the evidence summary from the CI run of that pull request and link the changelog section.
    3. Under native acceptance, list only what the maintainer reports having checked in Obsidian; list everything else under "Not checked". Automated checks are not native acceptance.
    4. Leave `Decision: pending`. Only the maintainer sets `approved`.
- When `minAppVersion` changes, add `"<next version>": "<new minAppVersion>"` to `versions.json` in the Release PR. `pnpm run verify` fails until it is there.
- A patch release needs no release record; the Release PR description is enough.
