# Map marker options implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Choose marker color and icon from separate properties, and right-click markers.

**Architecture:** `src/views/map/model.ts` stays free of `obsidian` imports and resolves color and icon from injected lookups. `src/views/map/index.ts` reads options, injects the lookups and owns menus.

**Tech Stack:** TypeScript, Leaflet, Obsidian API, Vitest with happy-dom.

**Spec:** [docs/specs/map.md](../../specs/map.md)

## Global Constraints

- The Map stays read-only: no vault or frontmatter writes.
- No hardcoded category colors. Only safe colors or CSS variables reach inline styles.
- UI copy is sentence case: `Color property`, `Icon property`.
- Option keys are exactly `colorBy` and `iconBy`. The legacy key is `styleBy`.
- Fallback icon is exactly `map-pin`. Fallback color is exactly `var(--interactive-accent)`.
- No new dependencies. Tabs for indentation.

## Review Focus

- A note without the property: Bases returns `NullValue`, whose text is `null`. Expect accent and pin, and no `null` in the title.
- An icon name Obsidian does not know: expect a pin in the marker and in the group menu.
- A Base saved by 0.1.0 with only `styleBy`: expect the same Unitie color and icon.
- A Unitie option with a color but no icon whose value is an icon name: expect that icon.
- Right-click on a marker in a popout: expect the menu in that window.

### Task 1: Separate color and icon properties

**Files:**

- Modify: `src/views/map/model.ts`, `src/views/map/index.ts`, `src/main.ts`, `README.md` (section "Property colors and Map")
- Modify: `tests/fixtures/obsidian.ts` (add `getIcon`)
- Test: `tests/map.test.ts`, `tests/map-view.test.ts`

**Interfaces:**

- Consumes: `unitieAppearanceColor`, `unitiePropertyKey`, `UnitieSnapshot` from `src/integrations/UnitieAdapter.ts`, `isSafeColor` from `src/platform/colors/ColorResolver.ts`, `stringToColor(value: string): string` from `src/utils/colorUtils.ts`.
- Produces in `model.ts`:
  - `appearance(snapshot: UnitieSnapshot | undefined, doc: Document, field: string, value: string, valueStyleColor?: string | null): { label: string; description?: string; color: string }`. It no longer returns `icon`.
  - `markerIcon(snapshot: UnitieSnapshot | undefined, field: string, value: string, isKnown: (icon: string) => boolean): string`
- Produces in `index.ts`: `createMapDescriptor(valueStyles: () => UnimianSettings["valueStyles"]): ViewDescriptor`, which replaces the constant `mapDescriptor`. `main.ts` passes `() => this.settings.valueStyles`.
- [ ] **Step 1: Write failing model tests** in `tests/map.test.ts`

Change the existing dictionary test: remove its `icon` expectation from `appearance`, and expect `appearance(undefined, doc, "note.kind", "url(x)").color` to be `stringToColor("url(x)")`. Add:

```ts
it("resolves color from Unitie, a literal, value styles, then the automatic color", () => {
	const doc = {} as Document;
	const api = { getOptions: () => [], getOption: () => ({ id: "1", value: "a", color: "#abcdef" }) };
	expect(appearance(api, doc, "note.kind", "a", "#111111").color).toBe("#abcdef");
	expect(appearance(undefined, doc, "note.kind", "#222222", "#111111").color).toBe("#222222");
	expect(appearance(undefined, doc, "note.kind", "a", "#111111").color).toBe("#111111");
	expect(appearance(undefined, doc, "note.kind", "a", "url(x)").color).toBe(stringToColor("a"));
	expect(appearance(undefined, doc, "note.kind", "").color).toBe("var(--interactive-accent)");
	expect(appearance(undefined, doc, "", "a").color).toBe("var(--interactive-accent)");
});

it("resolves icons from Unitie, then the value, then a pin", () => {
	const known = (icon: string) => ["trees", "coffee"].includes(icon);
	const option = (icon?: string) => ({
		getOptions: () => [],
		getOption: () => ({ id: "1", value: "coffee", icon }),
	});
	expect(markerIcon(option("trees"), "note.icon", "coffee", known)).toBe("trees");
	expect(markerIcon(option("missing"), "note.icon", "coffee", known)).toBe("coffee");
	expect(markerIcon(option(), "note.icon", "coffee", known)).toBe("coffee");
	expect(markerIcon(undefined, "note.icon", " coffee ", known)).toBe("coffee");
	expect(markerIcon(undefined, "formula.icon", "coffee", known)).toBe("coffee");
	expect(markerIcon(undefined, "note.icon", "missing", known)).toBe("map-pin");
	expect(markerIcon(undefined, "note.icon", "", known)).toBe("map-pin");
});
```

- [ ] **Step 2: Write failing view tests** in `tests/map-view.test.ts`

Replace `mapDescriptor.factory(` with `createMapDescriptor(() => ({})).factory(`. Add `getIcon(name: string): SVGSVGElement | null` to the fixture, returning `null` for names starting with `unknown` and an `svg` element otherwise. New view tests mount one note per case with a config whose `getAsPropertyId(key)` returns `note.<property>` only for configured keys and `null` otherwise. Read the icon from the marker's `svg[data-icon]` and the color from `--unimian-marker`. Assert:

- `colorBy: status`, `iconBy: icon`, note `{ status: "todo", icon: "coffee" }`, Unitie color `#123456` for `todo`: color `#123456`, icon `coffee`.
- Only `styleBy: kind`, Unitie option `{ color: "#123456", icon: "trees" }`: color `#123456`, icon `trees`.
- `styleBy: kind` and `iconBy: icon`: color `var(--interactive-accent)`, icon from `icon`.
- `colorBy` and `iconBy` set, both values `new NullValue()` whose `toString` returns `"null"`: accent, `map-pin`, and a title equal to the note name.
- `icon: unknown-thing`: icon `map-pin`.
- `valueStyles` `{ "note.status": { todo: { color: "#111111" } } }` without Unitie: color `#111111`.
- [ ] **Step 3: Run** `node_modules/.bin/vitest run tests/map.test.ts tests/map-view.test.ts`. Expected: the new tests fail.
- [ ] **Step 4: Implement** the signatures above.

Options become: `Coordinates`; a group `Markers` with `Color property` (`colorBy`), `Icon property` (`iconBy`, placeholder `Icon name, for example coffee`) and the existing `cellSize` slider; then `tiles`. `styleBy` leaves the panel. Legacy rule: `const legacy = colorBy || iconBy ? null : styleBy`. `strings()` returns `[]` for `NullValue` and drops `NullValue` list items. Each item keeps a color value and an icon value. `isKnown` is `getIcon(name) !== null`. The group menu rows use `markerIcon`.

- [ ] **Step 5: Update README.** Describe the two options, the icon name example `icon: coffee`, the color order of the spec, and that Bases saved with **Style by** keep working until a new option is chosen.

- [ ] **Step 6: Run** the two test files again, then `node_modules/.bin/tsc --noEmit`. Expected: all pass.

- [ ] **Step 7: Commit** with `feat(map): choose marker color and icon from separate properties`.

### Task 2: Right-click menus

**Files:**

- Modify: `src/views/map/index.ts`, `README.md` (same section, one sentence)
- Test: `tests/map-view.test.ts`

**Interfaces:**

- Consumes: `createMapDescriptor` and the item shape from Task 1, `showOpenFileMenu(app: App, path: string, event: MouseEvent): void` from `src/utils/openFile.ts`.

- Produces: a private `showNotes(group, marker, choose: (path: string) => void)` in `MapView`, used by both left-click and right-click on groups.

- [ ] **Step 1: Write failing tests.** Mock `../src/utils/openFile` with `vi.mock` and spy on `Menu.prototype`. Dispatch a bubbling, cancelable `MouseEvent("contextmenu")` on the marker element. Assert:

- Single marker: `showOpenFileMenu` is called once with the app, the note path and that event. `openLinkText` is not called.

- Group of two: `showOpenFileMenu` is not called yet, and the menu lists both notes. Running the second row's `onClick` calls `showOpenFileMenu` with the second path and the original event.

- Left-click on a group: running a row's `onClick` opens that note and does not call `showOpenFileMenu`.

- The group menu is shown with `showAtPosition(position, root.ownerDocument)`.

- [ ] **Step 2: Run** `node_modules/.bin/vitest run tests/map-view.test.ts`. Expected: the new tests fail.

- [ ] **Step 3: Implement** with `marker.on("contextmenu", …)`, using Leaflet's `originalEvent`. For groups call `preventDefault()` on it before showing the list. Pass `this.runtime.doc` to `showAtPosition`.

- [ ] **Step 4: Update README** with one sentence about right-click.

- [ ] **Step 5: Run** the map tests and `node_modules/.bin/tsc --noEmit`. Expected: all pass.

- [ ] **Step 6: Commit** with `feat(map): open the shared note menu on right-click`.

## Verification

Run the full suite, lint, production build and artifact check in parallel. Then accept natively in Univault.
