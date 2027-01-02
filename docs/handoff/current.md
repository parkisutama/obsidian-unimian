# Current handoff

## 2027-01-02 — D2 settings redesign and T11 security evidence

Ubuntu, Node 24.24.0, pnpm 12.10.1. Three local commits on `main`, stacked on the `0.1.2`
release (`59f5074`). They are not part of any release yet, and no independent reviewer has
checked them.

### Settings redesign (declarative)

- `UnimianSettingTab` implements `getSettingDefinitions()` (Obsidian 1.13+) and drops the
  imperative `display()` two-tab nav, so every setting is searchable. Values read/write through
  `getControlValue`/`setControlValue` over dotted keys; nested settings persist exactly as before.
- Removes the `settings-tab/prefer-setting-definitions` warning and the now-unused tab-nav CSS.
- Adds `tests/settings-tab.test.ts` (4 cases). `pnpm run check` passes: 1,279 tests across 84 files,
  typecheck, Biome, ESLint (zero Obsidian warnings), rumdl; production build succeeds.

### Security validation (T11a–c)

- Adds `docs/audit/2027-01-02-security-validation.md` and checks `tasks/todo.md` T11a–c.
- T11a: the pinned chart fork ships no HTML sink; task names reach the DOM as Preact text or a
  controlled input. Native Markdown/URL behavior stays a host-only check.
- T11b: path and property-key guards are unchanged and regression-tested; active-editor targeting
  and external covers need a disposable-vault check; the cover policy remains a product decision.
- T11c: release `build` enforces tag/SHA identity, `main` requires `Verify`, `Test (Windows)`,
  `Commit messages`, no review requirement, no ruleset. Live: Release PR #46 is blocked for lack of
  CI on the release-please branch (the documented default-token behavior).

### Open

- Native acceptance of the declarative settings UI (both pages, search, the toggle/dropdown/slider,
  persistence) has not run.
- Maintainer still owns plan task 9 (A1–A7) and Release PR #46.
- The remote-cover policy and the cross-plugin D2 design decision in Univeritas stay with the
  maintainer.

Next owner: maintainer for review and native acceptance.

## 2027-01-02 — Q3a remediation on `main`

Ubuntu, Node 24.24.0, pnpm 12.10.1. The tested code is `66ed050`.
See the [quality roadmap plan](../specs/quality-roadmap/plan.md) for task status, native results and what was not checked.

- Merged: #44 (baseline), #45 (Swimlane), #47 (Sticky Note), #48 (values and templates) and #49 (lint cleanup).
- `pnpm run verify` passed on the #49 tree: 1,275 tests, 24 conformance checks, 1 ESLint warning. Coverage is 85.2 / 78.68 / 84.89 / 87. Hosted Linux and Windows checks passed on every pull request.
- The build of #49 is installed in Univault, the maintainer's test vault.
- The full-suite run failed twice with timeouts in timing tests while the computer was busy (`performance.test.ts` PERF-003, and earlier `gantt-scale`). Each passed on a rerun.
- Open: native acceptance by the maintainer (task 9), and the settings redesign behind `prefer-setting-definitions` (D2).

Next owner: maintainer for A1 to A7 and for the Release PR #46.

## 2027-01-02 — Univeritas tooling candidate

Ubuntu, branch `chore/univeritas-standard`. The tested code commit is `ea8306f7aabe685adc11459450c8eda4135e1434`.
The regular checkout holds the shared skills, pins, lint rules, workflows, coverage floors and CSS positioning changes.
Offline frozen install with scripts disabled, `pnpm peers check` and `pnpm run verify` passed with 1,227 tests, 24 conformance checks and 54 ESLint warnings.
The earlier candidate audit passed at high severity. The maintainer owns review and native acceptance of virtual scrolling and Sticky Note masonry.
Plan Q3a from the Univeritas quality roadmap in the next session. No vault deployment, push or release.

## 2026-12-29 — Gantt packages 1 to 3 code complete

Ubuntu, branch `feat/gantt-packages`. Nothing pushed. Build of `a497b7d` deployed to the maintainer's
desktop vault with their approval for native checks. The previous build is backed up in that vault's
configuration folder.

- All 27 tasks are merged. The fork integration below is `00d4bf2`, package 2 is complete at `e914169`,
  and package 3 at `54db98f`.
- At `54db98f`: 1201/1201 tests in 74 files, type checking, lint, production build, artifact
  verification and conformance (20/20) passed.
- Automatic shifts now always ask in two steps, also in FS-only views that used to shift silently.
  Every link edit goes through `changeLink`; task arrays never write relations.
- Dependencies are at the latest stable release the engineering standard allows. FullCalendar 7.2 needs
  Preact 11, so both moved together; `tests/gantt-chart-host.test.ts` mounts the real chart on it.
- Merged to `main` as `957b701` (#36). The dependency pull requests it replaced are closed.
- Held back by the shared standard, whose master copy is in the workspace repository: Biome 2.6.8,
  `@eslint/json` 2.1.1, `obsidian` 1.14.4, rumdl 0.3 and ESLint 9. TypeScript 7 is outside the
  `typescript-eslint` peer range, and `@types/node` follows Node 24. A scoped
  override in `pnpm-workspace.yaml` clears the last two `minimatch` advisories.
- The chart fork is pinned to its newest commit, which builds on unreleased upstream work after 1.7.0.
- Not performed: the native checks in [the checklist](../../tasks/gantt/native-acceptance.md).
- The maintainer approved the `AGENTS.md` exception for the shift confirmation dialog, and deploying
  the final build to the desktop vault for native checks. The replaced build is backed up in that
  vault's configuration folder.
- The maintainer approved moving the fork's actual caption beside the bar. P2-T6 merged as `3bb56d4`.
- Native Obsidian checks still open: both themes with a red and a green category, narrow pane,
  popout, keyboard only, all scales, scrolling, phase drag with a finish-only milestone, milestone
  diamonds at coarse zoom and after horizontal scrolling, with and without a stored start, and note
  YAML before and after each edit, including Date & time values.

Next owner: Ubuntu integrator.

## 2026-12-29 — Gantt fork integration

Ubuntu, branch `feat/gantt-packages`, base `6ee847f7cf311172484b5c640307df0d71aba06f`
with local integration changes. The branch has no remote counterpart. The maintainer authorized
preserving local `.gitignore` and `skills/` work and pushing a separate branch in the chart fork.
The Unimian working tree was neither committed nor deployed.

- Pushed [chart extensions][chart-extensions] with progress drag, percentage labels and an
  optional secondary range API. Unimian pins fork commit
  `873cb4453946fab968050f058839487991c1bf14` in `package.json` and the lockfile. On a future
  upstream sync, update the extensions branch, verify it, rebuild its package and pin the
  new artifact commit after a frozen install check.
- Unimian maps observed Actual ranges to secondary bars and saves edits through its existing
  date grant. Baseline, forecast, milestone markers and drawing an empty Actual range still use
  the Unimian overlay. Schedule performance labels use English and the existing date evidence.
- Fork type checking, `vitest run` (675/675) and the Vite library build passed in isolation.
  The pinned GitHub package passed `pnpm install --frozen-lockfile --ignore-scripts
  --ignore-pnpmfile` in a clean temporary checkout. The installed bundle matched the build.
- Unimian type checking, Biome, ESLint, focused Markdown lint and `vitest run --configLoader
  runner --maxWorkers=4` (1059/1059) passed using the clean fork install. After adding the
  missing SPDX header to the phase rollup re-export, conformance (20/20), production build
  and artifact verification passed.
- Native Obsidian acceptance is pending. Next owner is the Ubuntu integrator for visual and
  interaction checks on a recorded code commit, including narrow bars and touch input.

[chart-extensions]: https://github.com/parkisutama/gantt-chart/tree/unimian/chart-extensions

## 2026-12-26 — Gantt package implementation, in progress

Ubuntu, branch `feat/gantt-packages`, code at `948ff1b` plus the commit with this note. Nothing pushed
or deployed. OpenCode agents write each task in its own worktree on GPT-6 Luna, which replaced the free
DeepSeek model when its limit was reached. Claude reviews, corrects and merges.

- Merged, 15 of 27 tasks: P1-T1 to T8, P2-T1, P2-T3 to T5, P3-T1, P3-T4 and P3-T5. Each merge passed
  type checking, Biome, ESLint, Markdown lint and Vitest in a no-network sandbox. Last run at
  `948ff1b`: 1026/1026 in 73 files.
- Finished but held until just before P2-T6: P2-T2, uncommitted in worktree `sub-c5a3a96846cb`.
- In progress: P3-T2, P1-T9 and P3-T3a. See the [roadmap](../../tasks/gantt/packages/roadmap.md) for order.
- P1-T5 fixes the phase drift described below in code only. Keep automatic shifts off in the installed
  plugin until package 1 is deployed.
- Not run since P0: production build, artifact checks and conformance. No native Obsidian check of the
  new captions, inspector fields or dialog. In that check, confirm how Obsidian reports Date & time values.

Next owner: Ubuntu integrator.

## 2026-12-26 — Gantt design discussion, decisions recorded

Ubuntu, main at `883ad6b7ba17b5be6d94cae15ca509bcca7f0bf4` plus prior uncommitted work.
Recorded maintainer decisions on health markers, inspector scope and milestones in the
[inspector discussion](../../tasks/gantt/inspector-discussion.md), and on typed links, critical
path and guarded shifts in the [dependency plan](../../tasks/gantt/dependency-task-logic.md).
Documentation only. No fetch, tests, lint, build, deployment or commit in this turn.
The maintainer approved three delivery packages. Drafted the design for package 1 in
[schedule health](../specs/gantt-schedule-health.md).
The maintainer approved that design. Drafted designs for packages 2 and 3, plans for all three packages
and a [roadmap](../../tasks/gantt/packages/roadmap.md) with the task order, then cross-reviewed them.
Existing defect found by review: with a shift policy on, a phase with stale stored dates can shift its
successors after any edit. P1-T5 fixes it. Until then, keep automatic shifts off.
The maintainer approved the package 2 and 3 designs in principle, authorized P0 on branch
`feat/gantt-packages` without `skills/`, and chose OpenCode agents on a free DeepSeek model for coding.
P0 gate in a no-network sandbox: type checking, ESLint, Biome and Markdown lint on repository files,
781/781 tests in 63 files, production build, artifact checks and conformance 20/20 passed.
Next owner: Ubuntu integrator for wave 1.

## 2026-12-26 — Documentation-only discussion

Ubuntu, main at `883ad6b7ba17b5be6d94cae15ca509bcca7f0bf4` plus prior local work.
Added the README property guide and [inspector discussion](../../tasks/gantt/inspector-discussion.md).
Fetch and fast-forward check found main current. No code, build, deployment or vault changes.
Next owner: maintainer for design discussion. Implementation remains deferred.

## 2026-12-26 — Direct actual editing experiment

Ubuntu main, source HEAD `883ad6b7ba17b5be6d94cae15ca509bcca7f0bf4` plus uncommitted changes.
Current and next owner: Ubuntu integrator. Authorized isolated simulation and local deployment.
No release, push or commit. See [interaction checklist](../../tasks/gantt/plan-vs-actual.md).

- Fetch and fast-forward check passed. Removed comparison tree, made legend optional, added
  per-task hover and outcome labels, opt-in actual gestures, progress and typed edge display.
- Isolated tsc, Biome, ESLint and focused rumdl passed. Vitest with configLoader runner and four
  workers passed 781/781 across 63 files. Production esbuild, artifact verification, conformance
  (20/20), git diff whitespace and deployed byte comparisons passed.
- Linux Desktop spot checks in simulation verified eight links, hover, actual movement and
  progress round trips. Restored the two test values. Additional date gestures tested in happy-dom.
  Windows, mobile, mixed edge editing and mixed cascade remain outside this checkpoint.

## 2026-12-26 — Plan versus actual

Ubuntu, main, source HEAD `883ad6b7ba17b5be6d94cae15ca509bcca7f0bf4` plus local changes.
Current and next owner: Ubuntu integrator. [Plan](../../tasks/gantt/plan-vs-actual.md).
User authorized deployment and scoped changes to two live view configurations. No commit or push.
Kept project dates and automatic scheduling settings unchanged.

- Fetched and checked fast-forward. Ran isolated tsc, Biome, ESLint, focused rumdl, Vitest
  (769/769 across 62 files), production esbuild, artifact verification and conformance (20/20).
  Fixed the documentation spacing warning. Verified deployed bytes against dist and reloaded.
- Linux Desktop 1.16.2 spot checks covered separate bars, deadline prompts, baseline equality,
  signed comparison consistency with the variance table and caption placement during scrolling.
  Existing tabs retained the older chart instance after plugin reload. Reopening refreshed it.
- Remaining native checks include scale changes, pane resizing, hierarchy toggles, live date
  editing and Windows. Record a feature commit before a Windows handoff.

## 2026-12-26 — Gantt tracking and dependency upgrade

Branch `main`, Ubuntu. Source HEAD `883ad6b7ba17b5be6d94cae15ca509bcca7f0bf4` plus uncommitted
changes. Evidence applies to this working tree only. No tested feature commit yet.
Current and next owner: Ubuntu integrator. User authorized parallel implementation and the
Gantt dependency update. No commit, push, release or native acceptance performed.

- Read handoff, checked status and HEAD, fetched origin and fast-forward checked main (up to date).
  Preserved user-supplied skills. See [tracking plan](../specs/gantt-schedule-tracking/plan.md)
  and [upgrade](../../tasks/gantt/upgrade-1.7.0.md).
- Provisioned with `pnpm add @jaeungkim/gantt-chart@1.7.0 --save-exact --ignore-scripts --ignore-pnpmfile`
  using pnpm 12.10.1. Adapted tooltip dates and row sizing, added tracking and guarded aliases.
- Node 26.14.0 in isolated bubblewrap, network disabled, read-only source, temporary output.
  `tsc --noEmit`, Biome on src/tests/package.json, ESLint on src/manifest/LICENSE and focused rumdl
  passed. `vitest run --configLoader runner --maxWorkers=4` passed 754 tests in 62 files including
  write-back and the real chart with 2,000 tasks. Production esbuild and artifact verification
  passed in scratch storage. Conformance passed 20/20 using a temporary Git directory with the
  original read-only index. Initial missing-index failure resolved. No coverage run.
- Follow-up production build on the same working tree passed `node esbuild.config.mjs production` and `node scripts/verify-build-artifacts.mjs` in isolation. Copied the three verified files to local `dist/` and confirmed byte equality with `cmp`. No vault deployment.
- Deployed the verified working-tree build with deployToVault to the configured Unimian folder. All three destination files matched dist byte for byte. No native reload verified. Next owner is Ubuntu for the [dependency probe](../../tasks/gantt/dependency-task-logic.md). Typed dependencies are planned only.
- Before native acceptance, record an exact feature commit. Check theme, popout, keyboard, row
  sizing and scrolling in Obsidian. Upstream removed keyboard and ARIA features. Initial fit
  uses the plan. With the task list hidden, horizontally unmounted bars may lose overlays.
  See [tracking acceptance cases](../specs/gantt-schedule-tracking.md).

## Previous remediation handoff

Date: 2026-11-16.
Branch: `fix/repository-remediation`.
State: Checkpoints A and B complete; T01-T07 integrated and verified; T08 is next.
Current owner: Ubuntu development agent.
Next owner: Ubuntu development agent for dependency slices; Windows agent only for a later native checkpoint.
Source base: `a53bfe9a01d1cda7c2c9ab162259c9538c33e7cb`.
Code checkpoint: `2c7c1f59f16f9dfea2545c3e8358fcdc22c3f522` (merged `main` after T03/T04 into the T01/T05-T07 branch). This exact tree passed the strict aggregate verification below.

## Read first

- [Agent instructions](../../AGENTS.md).
- [Protocol](README.md).
- [Audit](../audit/2026-11-16-repository-audit.md).
- [Implementation plan](../specs/repository-remediation/plan.md).
- [Task checklist and execution evidence](../../tasks/todo.md).

## Completed work

- Two Gantt bundle integration tests have explicit 30-second timeouts; assertions and global timeout are unchanged. Both pass independently and under full-suite load.
- The regression drafts were executed against unfixed production code first: 18 focused cases failed, plus the direct template-engine boundary case. This establishes the requested red evidence.
- The shared vault guard now rejects rooted Unix/backslash, drive, drive-relative, and UNC-shaped inputs while retaining valid relative paths.
- Move collision exhaustion now returns an existing-compatible error before any occupied destination can be overwritten.
- A shared frontmatter-key guard rejects `__proto__`, `constructor`, and `prototype` at gateway and template write boundaries. Bulk/date inputs are validated before mutation; ordinary names and formula rejection remain unchanged.
- PR #25 updated all workflow pins to `pnpm/action-setup` v6.1.1; PR #24 updated only `happy-dom` and its lockfile snapshots to 21.0.4.
- Plugin version, TypeScript exception, and preview behavior are unchanged.
- The earlier audit's missing-lockfile-resolutions claim was corrected: pnpm 12's lockfile has two YAML documents and application resolutions are in the second.
- Eleven integrated local branches, obsolete remote `dev`, and a clean documentation worktree were removed earlier with maintainer authorization. Two local historical spikes remain in Windows and are not prerequisites; they were not transferred through GitHub.

## Ubuntu environment

The workspace and three plugin repositories are independent clones under `/home/park_is_/repos/obsidian-univeritas/`. Windows checkout remains at `D:/repos/obsidian-univeritas/obsidian-unimian` for future native Windows testing; do not continue implementation there.

Ubuntu fnm Node 24.15.0 and exact pnpm 12.10.1 are active. The repository initially had no `node_modules`; the local pnpm store lacked Rolldown's Linux binding. After one explicit provisioning approval, `corepack install --global pnpm@12.10.1 && pnpm install --frozen-lockfile` installed 429 packages from the committed lockfile. Windows `node_modules` was not copied.

Merging refreshed `main` triggered an automatic dependency synchronization that downloaded one package outside bubblewrap. It changed only ignored `node_modules` and installed the committed `happy-dom` 21.0.4 graph, but it did not meet the target-lifecycle isolation policy and is not accepted as verification evidence. The integrated tree was subsequently verified from read-only source/toolchain inside the strict sandbox.

Bubblewrap, prlimit, timeout, and unshare provide the validation boundary. Target-controlled runs use no network or host credentials, a cleared allowlisted environment, read-only source/toolchain, tmpfs scratch/output, and bounded heap/address space/process/file/disk/CPU/wall time. The hook initially hit worker contention with a 512-process limit; its two affected files passed 97/97 in focused reproduction. Raising the still-bounded process/file ceilings to 1024/4096 let the unchanged full hook pass 733/733.

## Checks

- Focused post-fix suites pass: T05 53/53; T07 37/37; collision exhaustion and each T01 bundle test pass.
- Repository hook passes in strict isolation: typecheck, Biome, ESLint, Markdown lint, 60 Vitest files and 733 tests.
- Aggregate verification passes in strict isolation: hook checks plus coverage, production build, artifact verification, and 20/20 conformance tests.
- Coverage: 71.4% statements (4161/5827), 64.44% branches (2463/3822), 74.89% functions (883/1179), 72.99% lines (3838/5258).
- `pnpm audit --prod --json`: zero advisories. Post-integration development audit: 11 advisories (3 low, 7 moderate, 1 high, 0 critical). The remaining high is Vite 8.3.0 through Vitest and is assigned to T08c.
- No sandbox build or coverage artifact was promoted; outputs stayed on tmpfs. `git diff --check` passes.
- PR #24's refreshed head passed Linux Verify, Windows tests, and commit-message checks. Native Obsidian acceptance for the hardening checkpoint has not run; automated checks do not replace it.

## Dependency and remote evidence

- PR #25 passed its current-head checks and squash-merged as `410e6706474b468ad85a3477f225e26ccada6dfd`. It updates four workflow uses to the official v6.1.1 SHA `73e46992e05b19abd31f2f3c20e0e7370d762115`; permissions and release gate remain intact.
- PR #24 was refreshed onto that `main`; head `8b439facc6bc963befd17dbaa88bbcb8a10ad1f3` passed Linux Verify, Windows tests, and commit-message checks before squash-merging as `b254cba366bab6207e10ca52b0e6543f965db6e8`.
- Dependabot alert 46 is `GHSA-834v-8h66-3h79` / `CVE-2026-115895`, affecting direct development dependency `happy-dom` 17.0.0 through 21.0.3. GitHub marked it `fixed` at 2026-11-16T16:37:38Z after 21.0.4 reached `main`.
- PRs #23 and #26 still have failing current-head Verify checks and remain unsuitable unchanged. Release PR #14 was not touched.
- GitHub CLI is authenticated as `parkisutama`; this was used only for the explicitly authorized PR review, refresh, merge, and read-only alert verification.

## Decisions and authorization

- Apply engineering skills and Ponytail; continue the agreed remediation plan in small verifiable slices, preserving existing behavior and the quality bar.
- Maintainer explicitly requires strict sandbox validation and declined ordinary Windows test/install execution. The Cloudflare skill prohibits dependency installation during its audit workflow. Migration to Ubuntu does not implicitly revoke those constraints.
- Inspect existing Linux dependencies/store first. If a separate provisioning installation/download is required, explain the exact operation and obtain the missing authorization rather than treating environment migration as approval to bypass the skill.
- Keep all target-controlled test/build/lifecycle execution isolated: no network, no host credentials/home, read-only source/toolchain, bounded scratch-only output, explicit CPU/memory/process/file/disk/time limits. Provisioning and audit execution are separate activities.
- Latest stable is the dependency goal; retain the documented TypeScript exception pending official stable typescript-eslint support. Track [#10940](https://github.com/typescript-eslint/typescript-eslint/issues/10940) and published peers. Do not suppress lint or install dual compilers.
- No preview change is requested. Current quick-preview setting and Gantt detail interaction remain as inspected.
- The maintainer authorized merging PRs #25/#24, synchronizing, pushing, and opening/updating the remediation PR. No force-push, tag, publication, manual version bump, or Release PR merge is authorized.

## Next actions for Ubuntu

1. Continue T08a-c. Shared workspace policy changes need their own writable scope and must preserve the tracked TypeScript exception for typescript-eslint/typescript-eslint#10940.
2. Resolve the remaining transitive Vite, fast-uri, and minimatch advisories through supported dependency updates; do not add overrides before proving the owning direct-package path.
3. Keep preview behavior unchanged. Request native Windows testing only at a coherent later checkpoint, with exact SHA and dummy-vault steps.
4. Do not merge the remediation PR, force-push, tag, publish, manually bump the plugin version, or merge Release PR #14.

## 2027-01-01 — Optional Unitie metadata in Swimlane

Linux desktop, main at 6c1507e2e310ba4946926474b4695080e5721457 plus local
Swimlane integration changes. The changes have not been committed or pushed.
Existing local .gitignore and skills changes were preserved.

- The optional Unitie API v1 supplies ordered column options, labels, descriptions,
  and colors. Existing Bases entries, actual groups outside the dictionary,
  saved column order, and fallback colors remain available.
- TypeScript, Biome and ESLint on changed files, the production build, and
  Vitest (1,205 tests in 76 files) passed.
- Builds of Unitie and Unimian were installed in Univault and reloaded in
  Obsidian 1.16.2. A synthetic Base verified dictionary headers, actual
  unlisted values, empty active columns, and fallback when the provider API
  was simulated as unavailable. The fixture was removed and runtime state
  restored. Prior plugin artifacts are in /tmp/unitie-native-backup.
- Next owner: maintainer. No release action was taken. Mobile and theme
  variants were not checked in this run.

## 2027-01-01 — Unitie and Map in progress

Ubuntu, feat/unitie-map, base d86c4c615a07c9a59ea897746a104486327bbd3d with local changes.
Existing Swimlane work retained. No release or deployment.

### Verification and next owner

- Fast-forwarded main from 6c1507e to d86c4c615a07c9a59ea897746a104486327bbd3d
  after git fetch --no-tags origin main. Tested the uncommitted working tree on
  feat/unitie-map over that SHA. No standalone code commit yet.
- Replaced Pretty Properties with optional Unitie v1 and added read-only Map.
  npm view confirmed stable Leaflet 1.9.4 and @types/leaflet 1.9.23.
  Installed via pnpm add --ignore-scripts --save-exact, types as dev only.
- pnpm run verify could not lock the read-only engine store. Direct tsc --noEmit,
  ESLint, Biome on project sources/tests/scripts and changed configuration,
  rumdl on changed Markdown, node scripts/run-vitest.mjs --coverage (1210/1210),
  production esbuild and node scripts/verify-build-artifacts.mjs passed.
  Unscoped Biome flags two pre-existing files under skills/, left untouched.
  node --test conformance/standard.test.mjs passed 20/20 with a temporary Git
  index reflecting added/deleted files. git diff --check passed.
- Next owner is the maintainer for native acceptance after a code checkpoint.
  Check desktop/mobile, light/dark, popouts, online tile attribution and loading,
  coincident note menu, Unitie reload and fallback across views. Leaflet mount
  was tested in happy-dom only. No vault deployment, push or release.

### 2027-01-01 — Map review and regression coverage

Ubuntu, feat/unitie-map, tested local changes over d86c4c615a07c9a59ea897746a104486327bbd3d.
Fetch and fast-forward reported up to date. Cluster colors follow matching
Unitie options and fall back to the theme accent on disagreement. Fit now
waits for a visible pane and permits zoom 0. Popouts use pointer capture
for pan and disable Shift-box zoom.

- Map tests reproduced the missing color, hidden fit and foreign-document
  drag issues before the fixes. Eight Map tests passed after the fixes.
- tsc --noEmit, ESLint on Map, Biome on src/tests/scripts, node scripts/run-vitest.mjs
  (1213/1213), production esbuild and artifact verification passed.
- Next owner is the maintainer for native review. Verify touch and popout pan,
  hidden-to-visible sizing and online tile behavior. No commit or deployment.

### 2027-01-01 — Color guidance cleanup and gate rerun

Ubuntu, feat/unitie-map, local changes over d86c4c615a07c9a59ea897746a104486327bbd3d. No commit or deployment.

- AGENTS.md and three specs no longer direct work to Pretty Properties.
- tsc --noEmit, Biome (errors), ESLint, Vitest without coverage (1213/1213),
  production build, artifact verification, conformance (20/20, temporary index)
  and git diff --check passed.
- Next owner is the maintainer: code checkpoint commit, then native acceptance.

### 2027-01-01 — Native Map acceptance in Univault (desktop)

Ubuntu, Obsidian 1.16.2, build of 630e71a plus the uncommitted tile style fix.

- Found and fixed: Obsidian image rules collapsed OSM tiles to zero width and
  rounded their corners. tests/map-styles.test.ts failed on the old CSS.
  tsc, Biome (errors), Vitest (1214/1214), build and artifact verification passed.
- Passed natively: coordinates and skipping, cluster colors, cluster menu labels,
  marker opens note, tiles and attribution, dark theme, hidden tab then return,
  popout mouse pan (synthetic Electron input). Unitie fallback was only simulated
  by clearing the view snapshot.
- Open: "ResizeObserver loop completed with undelivered notifications" appears
  when the plugin reloads with a Map tab open.
- Not checked: touch and mobile, real Unitie reload or disable, opening a note
  from the cluster menu, fallback in other views.
- Univault keeps the new build and the folder "Unimian Map QA (sementara)".
  Previous plugin artifacts: /tmp/unimian-prev.BaUi2d.
- Next owner is the maintainer. No push or release.

### 2027-01-01 — Publish to main

Ubuntu, feat/unitie-map at ce06ad4 (Vitest 1214/1214 in the pre-commit hook).
The maintainer asked for push, merge to main and release-please. This supersedes
the earlier "no push" notes. Skills are vendored on chore/vendor-skills.
Next owner is the maintainer for merging the Release PR.

### 2027-01-01 — Map marker options and right-click

Ubuntu, feat/map-marker-options at cff8b47 over main 0f91353 (release 0.1.0).
Spec: docs/specs/map.md. Plan: docs/specs/map-marker-options/plan.md.

- Color property and Icon property replace Style by. Right-click opens the shared note menu.
- tsc, Biome (errors), ESLint, rumdl, Vitest with coverage (1227/1227), build,
  artifact verification and conformance (20/20) passed.
- Accepted in Univault, Obsidian 1.16.2: a Base with only Style by, both new options,
  unknown icon, missing values, automatic color, single and group menus, popout menus.
- Not checked: touch and mobile, downloaded icon sets, choosing the options in the panel.
- Univault runs this build. Previous artifacts: /tmp/unimian-prev.uI8tRt.
- Next owner is the maintainer. Not pushed. An icon property type and icon sets
  belong to Unitie.
