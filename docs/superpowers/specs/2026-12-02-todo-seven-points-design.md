# Seven points from the TODO list: design

Date: 2026-12-02. Status: approved by the user's TODO list and three answers (math: CyberPad's own renderer for
common LaTeX; theme: one custom theme with colour pickers; sidebar: nested folders shown as a tree). Decisions
not covered by those answers were taken by the assistant and are marked "(decision)".

Rules that apply to all seven: no `innerHTML`, no `style` attributes, the Content Security Policy and the `h()`
attribute allow-list unchanged, no dependency, no change under `desktop/` and no new bridge message, every stored
value validated on load (rejected, not repaired), everything hidden and unusable while the app is locked.

---

## 1. Version number in the app

- The page learns its own version from the `?v=` tag on its `js/app.js` address (already tested to equal
  `package.json`), validated as three numbers. (decision) No new file.
- Shown: at the right end of the status bar as `v1.2.0` (a button that opens About), in **About CyberPad**, which
  is now available in the browser version too, and on the master-passphrase unlock screen in small print.
- In the desktop app About also shows the host's version; if the two differ (a mixed install) both are shown.

## 2. Check for updates

- **Check for updates…** (palette, View section; also a button in About) opens
  `https://github.com/root-opx/cyberpad/releases/latest` in the browser. (decision: the releases page of the
  repository the user named, since that is where the version to compare is.)
- It is an ordinary link the user clicks: CyberPad itself still makes no network request and does not read the
  answer. The dialog shows the installed version and says exactly that. The address is a fixed constant.

## 3. `==mark==` in the PDF

- Today print replaces the highlight with an underline, because browsers drop backgrounds when printing. The print
  rules now keep a highlight: a fixed light yellow background with dark text and `print-color-adjust: exact` (and
  the `-webkit-` form), so it prints even when "background graphics" is off. No underline.

## 4. Custom templates

- **Templates…** (palette, Insert section) opens a dialog listing your templates, each with Insert, Edit and
  Delete, plus **New template** and **Save this note as a template** (the selection if there is one, else the
  whole note).
- A template has a **name** (2 to 20 characters: lower-case letters, digits and hyphens, starting with a letter,
  not the name of a built-in quick insert), an optional **description** (up to 60 characters) and its **text** (up
  to 20,000 characters). At most 30 templates.
- Use: type `/name` at the start of a word in a Markdown note (your templates appear in the quick-insert list
  after the built-in ones, marked "yours"), or run **Template: name** from the palette. Block templates start on a
  new line, like the built-in ones.
- Placeholders, replaced when the template is inserted: `{{date}}`, `{{time}}`, `{{utc}}`, `{{title}}` (the note's
  title) and `{{cursor}}` (where the cursor lands; the first one counts). Anything else in double braces is left
  as written. No scripting, no conditionals.
- Stored with the notes (so a master passphrase covers them), included in backups, and merged on backup import
  (a template whose name already exists is skipped and counted). The dialog is closed by any lock.

## 5. Custom theme

- A sixth screen theme, **Custom**, in the theme menu and the palette. **Custom theme…** (palette, Settings) opens
  the editor: the nine colours CyberPad is built on (background, panel, raised surface, lines, text, dim text and
  the three accents), each with a colour picker and a `#rrggbb` field; **Start from** any built-in theme; a live
  preview on the app itself; **Reset**.
- A contrast check warns (it does not block) when text on the background falls below 4.5:1, dim text or an accent
  below 3:1.
- Sharing: the dialog shows the theme as one line of text (`cyberpad-theme:1:` followed by the nine colours) with
  **Copy**, and a field to paste one in. (decision: text, not a file, so no export path or bridge change is
  needed.)
- Validation: exactly nine colours, each `#` and six hex digits; anything else is refused. The colours are applied
  through the CSSOM custom properties on the root element, only from validated values.
- Light or dark behaviour (scroll bars, form controls, the CRT effect's variant, the desktop title bar and window
  background) follows the background colour's luminance: the desktop host is told `light` or `dark`, as it already
  is for System, so the title bar is the nearest built-in colour, not the custom one. (decision: no host change.)
- Start-up: the validated colours are also kept beside the theme name, outside the notes, so the page starts in
  them without a flash; like the theme name they are not secret.

## 6. Math formulas

- In a Markdown note, `$...$` inside a line and `$$...$$` as a block (also a fenced block with the language
  `math`) are shown as formulas in the preview, the reference pane and the PDF. **/math** inserts an empty block
  with the cursor inside; **Insert formula** is in the palette.
- Inline rule, to leave prices alone: the opening `$` is followed by a non-space, the closing `$` is preceded by a
  non-space and not followed by a digit, and both are on one line; `\$` is a literal dollar. Nothing is a formula
  inside code. Arrow replacement is off inside a formula.
- CyberPad's own renderer (no dependency) turns a subset of LaTeX math into MathML:
  - numbers, letters, operators; `^` and `_` with single tokens or `{...}` groups; `\frac`, `\dfrac`, `\tfrac`,
    `\binom`, `\sqrt` with an optional index;
  - Greek letters, lower and upper case; about 200 named symbols (relations, arrows, set and logic signs, dots,
    `\infty`, `\partial`, `\nabla`, and so on);
  - big operators with limits (`\sum`, `\prod`, `\int`, `\oint`, `\bigcup`, `\bigcap`, `\lim`, `\max`, `\min`) and
    named functions (`\sin`, `\log`, and so on);
  - `\left` and `\right` with the usual delimiters; accents (`\hat`, `\bar`, `\vec`, `\dot`, `\ddot`, `\tilde`,
    `\overline`, `\underline`);
  - text and fonts: `\text`, `\mathrm`, `\mathbf`, `\mathit`, `\mathbb`, `\mathcal`, `\operatorname`;
  - spacing (`\,` `\:` `\;` `\!` `\quad` `\qquad`);
  - environments: `matrix`, `pmatrix`, `bmatrix`, `Bmatrix`, `vmatrix`, `Vmatrix`, `cases`, `aligned`, `array`
    (column letters only).
- Not supported, by design: macros (`\def`, `\newcommand`), anything that loads or links (`\input`, `\href`,
  `\url`, `\includegraphics`), colours, HTML. A formula with something the renderer does not know is shown as its
  source in a code style, with the unknown part named in its tooltip; the rest of the note is unaffected.
- Limits: 2,000 characters per formula, nesting depth 20, 500 formulas per note drawn (the rest stay as source),
  matrices up to 30 by 30. The parser is a bounded loop with no regular expression built from input.
- Output: MathML elements created by name from a fixed allow-list of MathML tags and attributes, with text nodes;
  no markup strings. **Turn off math formulas** in Settings shows the source as before.

## 7. Nested folders as a tree

- A folder becomes a **path**: up to 5 names joined by `/` (for example `Acme/Web/Findings`). Each name follows
  today's rule (1 to 40 characters, no `/`, `\`, control or invisible characters); a path is at most 200
  characters; at most 100 folders in total, counting every level. A folder exists while a note is in it or in one
  of its subfolders. Existing folders are one-name paths and stay as they are.
- **Sidebar tree**: folders first, as an indented tree with branch lines and an arrow per folder; opening a folder
  shows its subfolders and then its notes as branches. Each folder shows the number of notes in it including
  subfolders. Notes without a folder follow, at the top level. Open and closed state is remembered per folder.
  While a search or a tag filter is active the list is flat, as today, with each note's folder path shown.
- Keyboard, as a tree: Up and Down move between visible rows, Right opens a folder or moves to its first child,
  Left closes it or moves to its parent, Home and End jump to the first and last row, Enter opens a note or
  toggles a folder, `Delete` deletes the focused note. Screen readers get `tree`, `group` and `treeitem` roles
  with level, position and expanded state.
- Commands (palette): **Move to folder…** (type or pick a path; a new path is created by using it), **New
  subfolder here…**, **Rename folder…** (renames that folder; its subfolders and notes follow; renaming onto an
  existing folder merges after a confirmation), **Move folder…** (puts a folder and everything in it under another
  folder or at the top level), **Remove from folder**. Dragging a note onto any folder row moves it there;
  dragging it below the tree takes it out of every folder. Folders themselves are not dragged. (decision)
- A new note joins the folder of the open note, as today.
- **Reports**: "Build pentest report from this folder" gains a tick box **Include subfolders** (on by default);
  the CTF report includes subfolders. "New CTF challenge" accepts a path for the event.
- The bin keeps a note's folder path; restoring recreates the path.
- Folder paths are stored in plain text like folder names today, also for encrypted notes (the master passphrase
  covers them).
- An older CyberPad that opens these notes does not accept a `/` in a folder name and shows such notes without a
  folder; it does not lose the notes.

---

## Order of work and review

1. Points 1 to 4 (small), one review.
2. Point 5 (custom theme), reviewed with 1.
3. Point 6 (math): security review of the parser and the MathML output.
4. Point 7 (nested folders): review of the data change and the tree's keyboard behaviour.

Each point has its own tests (pure modules tested directly; static checks for the page), a browser check on the
test port, and README sections. One release build at the end.
