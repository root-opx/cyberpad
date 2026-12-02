# Second note beside the editor (reference pane): design

Date: 2026-12-01. Status: approved as part of "develop every point". The user chose: a second note in a read-only
reference pane with a swap button; one editor, as today.

## Goal

Read one note while writing another: the challenge description next to the solve script, raw output next to the
finding, yesterday's log next to today's.

## Behaviour

- **Open a note beside…** (palette, View section; shortcut `Alt+O` if it is free, otherwise none) asks which note,
  with the same search-as-you-type list the palette uses for jumping to notes (the open note is left out). The
  chosen note appears in a **reference pane** on the right of the editor.
- While the reference pane is open it takes the place of the preview pane: editor on the left, reference on the
  right. The Write / Split / Read buttons are disabled with a tooltip that says why; closing the reference pane
  brings back the layout that was in use.
- The reference pane is **read-only**. It shows the note the way the preview does (Markdown rendered; a script
  note as its code block). A **Source** button switches to the plain text of the note (and back), for copying
  exact characters. Task checkboxes in it are disabled. Its header shows the note's title and has **Source**,
  **Swap**, **Change…** (pick another note) and **Close** buttons.
- **Swap** makes the reference note the one being edited and shows the previously edited note as the reference.
- It follows the note: if the reference note changes (a linked file reloaded, a restore from history), the pane
  re-renders. If the note is deleted, the pane closes.
- Clicking a `[[wiki link]]` inside the reference pane opens that note in the reference pane (creating missing
  notes is not offered from there). Other links, reference links and the CVSS badge behave as in the preview.
  Copy buttons work, and the clipboard-clearing rule for encrypted notes applies to copies from the pane.
- **Encrypted notes**: a locked note can be chosen, but the pane shows only "This note is locked. Open it to
  unlock." It is never unlocked from the pane. When the note locks, the pane's content is removed at once, the
  same way the editor's is. With a master passphrase, the lock clears the pane with everything else.
- The pane is not remembered across restarts and is not part of the saved state.
- Narrow screens (the phone layout): the reference pane opens full width over the editor, with **Close** and
  **Swap**; there is no side-by-side view at that width.
- Printing and **Export note as PDF** ignore the reference pane.
- Keyboard: `F6` moves focus between the editor and the reference pane; the pane is a labelled region
  ("Reference note: <title>") that scrolls with the arrow keys; `Esc` in the pane returns to the editor.
- Zen mode hides the reference pane (and shows it again when Zen mode ends).

## Code

- `js/app.js`: pane state (in memory only), the picker, render, swap, lock and delete hooks, layout handling.
- `index.html`, `css/style.css`: the pane's markup and styles (tokens only).
- The renderer is the existing one (`js/ui/render.js`), called a second time with a read-only option; no second
  Markdown implementation.
- No change to the CSP, `SAFE_ATTR`, the host, the bridge, the saved state or dependencies.

## Security review points

- Text of an encrypted note in the pane is treated exactly like text in the preview: removed on lock, never kept
  in a hidden element, never logged; the pane is cleared by the master-passphrase wipe.
- A locked note's title is not shown in the pane header ("Encrypted note" instead), and its text is not read.
- Built from text nodes by the existing renderer; no new HTML path.

## Tests

Static checks: the pane is emptied in every lock path that empties the preview (per-note lock, lock on hide, the
master wipe), the command is registered and not passed bare, the pane renders through the existing renderer.
Pure helpers (the layout decision, which note to show after a delete or a swap) are tested directly.

## Manual checks

- Open a note beside another, type in the editor: the reference stays; Swap exchanges them.
- Lock an encrypted reference note (`Alt+L`): its text disappears from the pane.
- Delete the reference note: the pane closes.
- On a narrow window the pane opens over the editor.
