# Security validation evidence (T11a–c)

Date: 2027-01-02. Base: `main` at `6c16b63`. Node 24.24.0.
Source of method: [repository remediation plan](../specs/repository-remediation/plan.md) and the
earlier [repository audit](2026-11-16-repository-audit.md). This is a bounded, source-level review
enriching that audit; it is not a full six-phase security audit and it claims no machine-readable
coverage ledger. No target-controlled sandbox reproduction, no live vault probe, and no invented
severity appears here. Anything that needs Obsidian is listed as "needs native check".

No demonstrated trust-boundary failure was found. The live release-gate observation in T11c is an
operational fact, not a code defect.

## T11a — Shipped chart tooltip/detail sinks and native Markdown/URL

Inspected source: `node_modules/@jaeungkim/gantt-chart/dist/index.js` (the pinned fork build) and
Unimian's `src/views/gantt/tooltipGuard.ts` and `chartHost.ts`.

- The fork has **no `innerHTML`, `dangerouslySetInnerHTML`, or `.html()` calls**. Task `name` and
  every date/progress value reach the DOM through Preact text children (`children: e.name`) or a
  controlled text input (`value: e.name`). `grep` for the three HTML sinks over `dist/index.js`
  returned nothing.
  - Tooltip: `GanttHoverCard` (`dist/index.js`, `class gantt-bar-tooltip`) renders the name with
    `children: e.name` and the dates with string interpolation into text — no HTML insertion.
  - Detail panel: the name field is a controlled editable cell (`"aria-label": "Task name"`,
    `value: e.name`, `commit`) — value flows through React/Preact value binding, not markup.
  - `aria-label` template strings such as `` `Progress for ${e.name}` `` become text attributes only.
- Unimian's `tooltipGuard.ts` relocates the guarded `aria-label`s to a hidden `aria-labelledby`
  element using `label.textContent = name` (`tooltipGuard.ts:63`) — text assignment, not HTML.
- The earlier audit's "inspect the exact installed library and shipped bundle next" is therefore
  satisfied at source level: no application sink injects task metadata as HTML.

Needs native check: confirm the native Markdown renderer and link handling the host applies to the
detail panel and the popover on desktop and mobile, and that no postprocessor turns a task name
into a clickable element. Unimian supplies plain strings; the host owns that rendering.

## T11b — Path adapters, property keys, template active-editor, external covers

Source-verified at `6c16b63`; the path and property-key boundaries already carry regression
tests from T05/T07 (`tests/vault-path.test.ts`, `tests/mutation-capability.test.ts`,
`tests/note-template.test.ts`).

- **Path adapters** — `src/core/paths/vaultPath.ts` `assertInsideVault`/`escapesVault` reject
  rooted Unix/backslash, drive, drive-relative, and `..`-bearing paths. Applied at the template
  write boundary (`templateEngine.ts:73,85,110`) and at the mutation gateway. No change; already
  hardened.
- **Property keys** — `src/core/frontmatter/propertyKeys.ts` rejects `__proto__`, `constructor`,
  and `prototype`; `assertSafeFrontmatterKeys` runs at the gateway
  (`LegacyMutationGateway.ts:233`) and at template merge (`templateEngine.ts:109`). No change;
  already hardened.
- **Template active-editor targeting** — the core Templates path opens the note
  (`app.workspace.getLeaf("tab").openFile(file)`) and then inserts into the "active editor"
  (`core.insertTemplate`, `templateEngine.ts:130-133`). This is intentional, but the note must be
  the active editor, so an async focus change between the two awaits could aim the insert
  elsewhere. Needs native check: in a disposable vault, create a note while another editor is the
  focused/active leaf and confirm the template inserts into the new note, not the focused one.
  No code change without a demonstrated mis-target.
- **External covers** — `src/platform/dom/CoverImageResolver.ts` returns `http://`, `https://`, and
  `app://` values directly as an image `src`, unchanged from the audit's P1 privacy observation.
  Resolving a cover can therefore cause a network request by the host, not by Unimian. The
  remote-cover policy (allow, disable, or local-only) remains a product decision; no code change
  is made here.

## T11c — Release identity, repository protections, token scope

Live-checked via `gh api` on 2027-01-02, plus `.github/workflows/release.yml` and `ci.yml`.

- **Tag/build identity is enforced.** `release.yml` `build` checks out
  `refs/tags/${{ tag_name }}` with `persist-credentials: false`, then asserts both
  `git rev-parse HEAD` and `$GITHUB_SHA` equal the release SHA, and asserts the semver tag equals
  `manifest.json`'s version. The earlier audit's "validate event SHA/tag identity" note is
  therefore satisfied; no substitution gap remains in the workflow.
- **Provenance and token scope.** `publish` is job-scoped: `contents: write`, `id-token: write`,
  `attestations: write`; it attaches provenance via `attest-build-provenance` and uploads with
  `github.token`. The optional `RELEASE_TOKEN` (contents, issues, pull-requests write) exists only
  to let CI run on a Release PR by itself.
- **CI gate and permissions.** `ci.yml` runs `pnpm audit --audit-level high` and
  `pnpm run verify`, `permissions: contents: read`, SHA-pinned actions, frozen lockfile. No secret
  is interpolated into unquoted shell.
- **Repository protection (live).** Public repo, default branch `main`. Branch protection:
  `enforce_admins: true`, required status checks `Verify`, `Test (Windows)`, `Commit messages`,
  `required_pr_reviews: 0`. No branch ruleset is configured (the rulesets endpoint returns none).
- **Live release-gate observation.** Release PR #46 is `MERGEABLE` but `BLOCKED`: no status check
  is reported on the release-please branch because release-please opened it with the default token,
  which does not itself trigger `pull_request` workflows, and the three required checks gate the
  merge. This is the documented behavior: set `RELEASE_TOKEN`, or push a commit to the PR, or close
  and reopen it, to run CI on the Release PR. It is a maintainer/ops action, not a code defect.

## Residue and ownership

- Native/disposable-vault checks (T11a host rendering, T11b active-editor targeting and external
  covers) belong to the maintainer and were not run here.
- A local-only cover policy, if the maintainer chooses it, is a code change with its own
  regression-tested slice at the shared resolver. It is not part of this review.
- TMP-04 remains open: repository rules (a branch ruleset, or requiring a review) are a maintainer
  setting; nothing here adds or removes them.
