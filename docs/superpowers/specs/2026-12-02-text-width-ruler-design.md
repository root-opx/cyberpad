# Adjustable text width and ruler: design

Date: 2026-12-02. Status: approved ("build it"). Answers issue #1 on GitHub: the text column is fixed at about
74 characters, which wastes a large screen; the width should be the user's choice, ideally through a ruler above
the text.

## Behaviour

- A new setting, **text width**, in characters: a whole number from 60 to 240, or **full** (the whole pane).
  Default 74, which is exactly today's layout.
- **Palette, Settings section:** "Text width: Normal (change)" cycles Normal (74), Wide (100), Extra wide (130)
  and Full width. A width set by dragging shows as "Custom (N characters)", and the next step from it is Normal.
- **Ruler:** "Show the ruler" / "Hide the ruler" in the same section; off by default, so nothing changes for
  people who do not ask for it. The ruler is a thin strip at the top of the editor pane, aligned with the text
  column, with a tick every 10 characters and a number every 20, and a handle at the right edge of the column.
  - Dragging the handle changes the text width, in steps of 2 characters, from 60 to 240 or to what fits in the
    pane; dragging to the pane's edge and beyond sets Full width.
  - Double-click on the handle resets to Normal.
  - Keyboard: the handle is a slider (`role="slider"`, labelled "Text width", with its value announced as "N
    characters" or "Full width"). Left and Right change by 2, Page Up and Page Down by 10, Home sets 60, End sets
    Full width. It is in the tab order only while the ruler is shown.
  - With Full width the handle sits at the right edge of the pane and the ticks cover the pane.
- The width applies to the editor's text column, the preview and its backlinks block, and the reference pane, so
  they stay in step (the preview stays 2 characters narrower than the editor, as today).
- Script notes do not wrap; for them the setting moves the column's left edge exactly as today's fixed width does
  (the column is centred while the pane is wider than the width). The line-number gutter, the syntax-colouring
  layer, the bracket outline, the selection toolbar and the caret measurements follow the new width, because they
  all read the editor's own padding.
- The ruler is not shown in Zen mode, in the phone layout (760 pixels or narrower), in Read layout (no editor), or
  when printing. The width setting itself still applies there, capped by the pane.
- The setting and the ruler switch are remembered with the other settings. They are not secret; with a master
  passphrase they are inside the encrypted state like every other setting.

## Code

- `js/core/store.js`: settings `textWidth` (integer 60 to 240, or the string `full`; anything else falls back to
  74) and `ruler` (boolean, default false); the preset list and the pure helpers `nextTextWidth(current)`,
  `clampTextWidth(n)`, `textWidthLabel(value)`.
- `css/style.css`: the fixed `74ch` and `72ch` become custom properties (`--text-w`, and the preview's derived
  from it); the ruler strip, ticks and handle (tokens only). Ticks are drawn with CSS (a repeating background in
  `ch` units), not with one element per tick.
- `js/app.js`: applies the setting by setting the custom property on the root element through the CSSOM
  (`style.setProperty`, as the existing `--gutter-w` does: no `style` attribute in markup, no `setAttribute`),
  the two palette commands, the ruler's pointer and keyboard handling, re-measuring what depends on the editor's
  padding after a change.
- `index.html`: the ruler's static markup. No change to the CSP, `SAFE_ATTR`, the host, the bridge or
  dependencies.

## Checks

- Input: the stored value is validated (type, range, allow-list for `full`) and rejected to the default; a drag
  or key press can only produce values the same function accepts.
- No note content is involved. Nothing is logged.
- Bounded: no per-character elements; the drag handler does constant work per pointer event.

## Tests

`tests/store.test.js`: validation of both settings (numbers out of range, floats, strings, `full`, objects, old
states without the fields), the cycle, clamp and label helpers. Static checks: the commands are registered and not
passed bare; the stylesheet no longer contains a literal `74ch` or `72ch` outside the custom property's
definition; the custom property is set only from validated values. Existing tests keep passing.

## Manual checks

- On a wide window choose Wide, Extra wide and Full width: editor and preview widen together.
- Show the ruler, drag the handle, release: the width stays after a restart. Double-click resets it.
- With line numbers and a Python note: numbers, colours and text stay aligned at every width.
- Tab to the handle and use the arrow keys.
