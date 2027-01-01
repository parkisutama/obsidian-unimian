# Spec: Map marker options and note menu

Status: Approved 2027-01-01 (maintainer)
Branch: `feat/map-marker-options`

## 1. Intent

Kind and status of a place should be readable on the Map without opening its note, and markers
should answer right-click like entries in every other Unimian view.

## 2. View options

| Option | Key | Meaning |
| --- | --- | --- |
| Color property | `colorBy` | Its value selects the marker color, from Unitie first |
| Icon property | `iconBy` | Its value names the marker icon, for example `icon: coffee` |

The two are independent. They replace **Style by** (`styleBy`) in the options panel.
A Base that only stores `styleBy` keeps using it for both color and icon. As soon as either new
option is set, `styleBy` is ignored. The stored key is never rewritten.

## 3. Color

First match wins:

1. The Unitie option color. Named colors stay CSS variables, so they follow the theme.
2. The value itself, when it is a safe color such as `#268bd2`.
3. Unimian `valueStyles[<property id>][<value>].color`, when safe.
4. The automatic color for that text (`stringToColor`).

No color property, or a note without a value, uses `var(--interactive-accent)`.
A group shows its color only while all of its members resolve to the same color.

## 4. Icon

First match wins:

1. The icon of the matching Unitie option, when Obsidian knows that icon.
2. The trimmed value itself, when Obsidian knows an icon with that name.
3. `map-pin`.

Obsidian bundles Lucide. Icons another plugin registers with `addIcon` resolve the same way.
Groups keep showing their count. The group menu shows each note's own icon.

## 5. Right-click

- A single marker opens the shared open-note menu (`showOpenFileMenu`).
- A group lists its notes first. Choosing one opens the same menu for that note.
- Left-click is unchanged: it opens the note, or the note list of a group.
- Menus open in the window that owns the map, including popouts.

## 6. Non-goals

- The Map stays read-only. It has no delete, edit or create action.
- No icon mapping table and no default icon option in the view.
- An icon property type and downloadable icon sets belong to Unitie.

## 7. Approaches

- **Chosen:** two property options, with the icon read from the note value or its Unitie option.
- One shared property for both: simple, but color and icon could not differ.
- A value-to-icon list in each view: works without Unitie, but is typed by hand in every Base.
