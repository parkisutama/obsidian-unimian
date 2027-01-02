# Unitie Map implementation plan

**Goal:** Keep Unitie colors meaningful when markers overlap.

**Architecture:** Resolve each marker with the existing Unitie adapter. Apply a shared color to the cluster border only when every resolved color agrees.

**Tech Stack:** TypeScript, Leaflet, Vitest, happy-dom.

**Spec:** [Map behavior](../../../README.md#property-colors-and-map)

## Global Constraints

Read-only Map. Keep tiles opt-in. Preserve count, note selection, single marker icons and Unitie refresh. Mixed colors use the existing theme accent fallback.

### Task 1 — Cluster appearance

- [x] Add a failing Leaflet DOM test in `tests/map-view.test.ts` for coincident notes, matching colors, mixed colors, and live invalidation.
- [x] Run `node_modules/.bin/vitest run tests/map-view.test.ts` and confirm a missing shared border.
- [x] Update `src/views/map/index.ts` to use the shared color without extra lookups for singletons.
- [x] Check both map suites, typecheck, and review the task diff.

## Verification

Run the full Vitest suite, production build, and artifact verifier. Review outstanding native acceptance separately.
