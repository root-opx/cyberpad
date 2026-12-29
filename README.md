<h1 align="center"><img src="docs/wordmark.svg" alt="CyberPad" width="640"></h1>

An offline, cyberpunk-retro notepad that runs in your browser, or as a Windows desktop app. No account, no network use of its own, no dependencies.

## Run it

**In a browser**

Double-click `index.html` (Chrome, Edge, or another Chromium browser).

Or serve the folder locally, which also gives the app its own storage origin:

```powershell
python -m http.server 8787 --bind 127.0.0.1
```

Then open http://localhost:8787.

**As a Windows app:** download the installer or the portable build from [Releases](https://github.com/root-opx/cyberpad/releases/latest). See [Desktop app](#desktop-app) below.

## What it does

**Writing**
- Markdown with a live preview. Switch between Write, Split, and Read with `Ctrl+E`.
- **Open a note beside…** (`Alt+O`, palette section View) shows a second note in a read-only reference pane on the right of the editor, in the preview's place: the challenge text next to the solve script, raw output next to the finding. Its header has **Source** (the note's plain text, for copying exact characters), **Swap** (edit that note and show the other one there), **Change…** and **Close**. A `[[link]]` clicked in the pane opens in the pane; task boxes in it cannot be ticked. `F6` moves between the editor and the pane, and `Esc` in the pane goes back to the editor. While the pane is open the Write / Split / Read buttons are off; closing it brings back the layout you had. The pane follows its note (a linked file reloaded, the note deleted), is hidden in Zen mode, is never printed, and is not remembered after a restart. On a phone-width window it opens over the editor instead of beside it: `Esc` closes it, and while it is open the hidden editor never takes the keyboard (`F6` stays in the pane, and closing the note chooser returns to the pane). A CVSS badge clicked in the pane opens the calculator to look at and copy from only: it cannot write into the note you are editing.
- **Images in notes.** Paste a screenshot into the editor of a Markdown note, drop a picture on the editor, or run **Insert image…** or **Insert redacted image…** (palette section Insert). The editor gets `![image](cyberpad-image:<id>)` on a line of its own; the text in the brackets is the description and can be edited. The picture shows in the preview, in the reference pane, in the PDF and in a report built from the note; click it to see it larger, with **Copy description** and (in the preview of an editable Markdown note, not in the read-only reference pane) **Redact…**.
  - **Screenshot redaction.** Run **Insert redacted image…** to blackout or pixelate sensitive areas *before* anything is added to the note or saved, click **Redact…** on the `"Image added"` toast right after pasting/dropping a picture, or click an existing picture in the preview and choose **Redact…**. Drag boxes across the image to permanently **Blackout** (solid `#000000`) or **Pixelate** (block-average mosaic), with **Undo box** (`Ctrl+Z`), **Clear all**, and up to 200 boxes. Original pixels are irreversibly overwritten in memory before PNG/JPEG re-encoding (and re-encrypted with the note's key when the note is encrypted); neither original bytes nor box coordinates are ever persisted, and closing or locking immediately zeroes the canvas and drops all pixel buffers.
  - Only PNG and JPEG, recognised by the file's first bytes (never by its name or by the type the browser reports), at most 10 MB as a file, at most 8,192 pixels on a side and 40 megapixels. Anything else (SVG, GIF, WebP, BMP, a renamed file) is refused with its reason.
  - Every picture is decoded and saved again by CyberPad: scaled down so that its longer side is at most 2,560 pixels, then stored as PNG (if it came as PNG) or as JPEG at quality 0.85. A PNG that comes out over 2 MB is saved once more as JPEG at quality 0.85 (see-through parts become white), and the message says it was stored as JPEG. The original file is never stored, so its metadata (EXIF, location, comments, anything appended to it) is gone. A screenshot larger than that loses detail when scaled; crop it first if the detail matters.
  - Limits after that: 2 MB per image (a result that is still larger, also as JPEG, is refused with a hint to crop or scale it), 200 images per note, and 20 MB of images in all notes and the bin together.
  - A picture belongs to one note and is stored inside it, in the same file as the notes. **Duplicate note** copies them, the bin keeps them with the note, backups include them. Version history keeps text only; a picture stays as long as the note's text or one of its earlier versions mentions it. Pictures no note mentions any more are removed when CyberPad starts (never while you edit, so undo works; plain notes only, since encrypted notes are locked at start) and by **Remove unused images** (palette section Note, which also covers encrypted notes that are unlocked). Both say how many they removed. A picture is never removed while the text or an earlier version of any other readable note still mentions its id; a locked note's text cannot be read, so a reference only it holds does not count.
  - A reference pasted into another Markdown note brings its picture along: when the pasted text mentions pictures the note lacks and another readable note has, they are copied (within the limits, encrypted with the note's key if it is encrypted), and a message says how many. A picture of an encrypted note is never copied into a plain note: that is refused and said; encrypt the target first, or add the picture again.
  - **Backups.** An image in an imported backup is not trusted because it validates: every image of a plain note is decoded and saved again exactly as an added image is, one after the other (at most 2,000 per backup), and one that fails is left out and counted in the import message; the notes still come in. The images of an encrypted note cannot be read at import: the note is marked in the saved notes (`imagesPending`, which shows that the note came from a backup and has not been unlocked since), none of its pictures is shown, exported or copied, and they are re-encoded and encrypted again the first time the note is unlocked; one that fails then is removed and said. Images are **not** re-encoded again when the saved notes are read at start; there, a picture that is animated (APNG), has a second JPEG frame header, or has any data after its end is refused each time it would be shown or exported.
  - An encrypted note's pictures are encrypted with the note's own key. A locked note shows none of them; a reference whose picture is missing or locked shows as "[image not available]".
  - **Export note as Markdown** writes each picture into the file as a `data:` address, so the file is complete on its own (the dialog says how much larger it gets, from the text it will write). A reference inside a code span or a code block is text and stays as written, and the source of a script note is never rewritten. A linked file gets the note's text only, with the references as written: the pictures stay in CyberPad.
  - Images are for Markdown notes; in a script note a message says so. Any other image syntax, such as `![x](https://…)`, is not a picture: CyberPad never loads one from the network or from a file address.
  - In the browser version the storage quota (about 5 MB) is reached after a few pictures, and "Storage is full" says so: images are practical mainly in the desktop app. With many megabytes of images every save writes all of them again (see Security notes).
- **Math formulas.** In a Markdown note, `$...$` inside a line and `$$...$$` as a block (on lines of its own, on one line, or in a fenced block with the language `math`) are drawn as MathML in the preview, in the reference pane and in the PDF, using the browser's own math font and no dependency. `/math` inserts an empty block with the cursor inside; **Insert formula** is in the palette under Insert.
  - Inline rule, so prices and shell variables stay text: the opening `$` is single, is not preceded by a letter or digit, and is followed by a non-space; the closing `$` follows a non-space and is not followed by a letter, digit, `(` or `{`; both are on one line; `\$` is a literal dollar. Nothing is a formula inside code, and arrow replacement stays off inside a formula.
  - CyberPad's own LaTeX reader supports: numbers, letters, operators, `^` and `_` (single token or `{...}`), `\frac`, `\dfrac`, `\tfrac`, `\binom`, `\sqrt` with an optional `[index]`; lower- and upper-case Greek letters and over 200 named symbols (relations, arrows, set and logic signs, dots, `\infty`, `\partial`, `\nabla`, and so on); big operators (`\sum`, `\prod`, `\int`, `\oint`, `\bigcup`, `\bigcap`, `\limits`, `\nolimits`) and named functions (`\sin`, `\log`, `\lim`, `\max`, `\min`, and so on); `\left`, `\middle` and `\right` delimiters; accents (`\hat`, `\bar`, `\vec`, `\dot`, `\ddot`, `\tilde`, `\overline`, `\underline`, `\widehat`, `\widetilde`); text and fonts (`\text`, `\mathrm`, `\mathbf`, `\mathit`, `\mathbb`, `\mathcal`, `\operatorname`) and spacing (`\,`, `\:`, `\;`, `\!`, `\quad`, `\qquad`); and environments `matrix`, `pmatrix`, `bmatrix`, `Bmatrix`, `vmatrix`, `Vmatrix`, `cases`, `aligned` and `array` (column letters `l`, `c`, `r` only).
  - Not supported, by design: macros (`\def`, `\newcommand`), anything that loads or links (`\input`, `\href`, `\url`, `\includegraphics`), colours and HTML. A formula with something unknown or malformed is shown as its source in a code style, with the reason and the unknown part in its tooltip; the rest of the note is unaffected.
  - Limits: 2,000 characters per formula, nesting depth 20, matrices up to 30 by 30, and the first 500 formulas per note drawn (any further ones stay as source).
  - **Turn off math formulas** in the palette under Settings shows formulas as plain source, as before.
- `/` quick inserts at the start of a word: `/date`, `/time`, `/now`, `/utc`, `/week`, `/todo`, `/callout`, `/table`, `/code`, `/math`, `/link`, `/wiki`, `/uuid`, and more.
- **Markdown tables & CSV/TSV conversion.** With the cursor inside a Markdown pipe table, use the palette (Format section) to **Format table**, **Table: add row below**, **Table: delete row**, **Table: add column right**, or **Table: delete column** — each in one undo step, aligning columns by Unicode code-point width, preserving `:---` / `:---:` / `---:` alignments, and keeping pipes inside inline code spans and escaped `\|` intact (capped at 50 columns and 2,000 rows; header/separator rows and the last remaining column cannot be deleted). Use **Convert selection to table (CSV/TSV)** or **Insert table from CSV/TSV…** (Insert section) to turn RFC 4180 CSV or TSV into a formatted Markdown table (auto-detecting comma, semicolon or tab, and reading `1,50` as a number in a file with semicolons, as Excel writes it in Italian; replacing embedded line breaks with spaces and escaping `|` as `\|`, up to 500,000 characters, 50 columns, and 2,000 rows).
- **Markdown callouts.** A blockquote whose first line is `[!NOTE]`, `[!TIP]`, `[!IMPORTANT]`, `[!WARNING]`, or `[!CAUTION]` (case-insensitive) renders as a themed callout box in the preview, reference pane, and PDF export, with full nested Markdown support. `/callout` inserts a Note callout block.
- **Markdown footnotes.** Inline references `[^label]` (`[A-Za-z0-9_-]{1,40}`, ignored inside code, math, and links) resolve when a matching top-level definition `[^label]: …` exists (up to 200 definitions per note; multi-line indented continuations supported; first definition wins). Referenced footnotes appear as numbered superscript links jumping smoothly to a `<section class="footnotes">` list at the bottom with `↩` back-links (hidden when printing to PDF); IDs are strictly numeric and scoped per surface so preview and reference-pane footnotes never collide.
- **Your own templates.** **Templates…** (palette, section Insert) lists your templates, each with **Insert**, **Edit** and **Delete**, and has **New template** and **Save this note as a template** (the selection if there is one, else the whole note).
  - A template has a name (2 to 20 characters: lower-case letters, digits and hyphens, starting with a letter, and not the name of a built-in quick insert), an optional one-line description (up to 60 characters) and its text (up to 20,000 characters). There can be 30 templates. A name or text that does not fit is refused with the reason; nothing is trimmed or changed to make it fit.
  - Use one by typing `/name` at the start of a word in a Markdown note: your templates come after the built-in quick inserts in the list, marked "yours". Or run **Template: name** from the palette, which also works in a script note. A template with more than one line starts on a line of its own, like the built-in blocks.
  - Placeholders, replaced when the template is inserted: `{{date}}`, `{{time}}`, `{{utc}}`, `{{title}}` (the note's title, at most 200 characters) and `{{cursor}}` (where the cursor lands; the first one counts, any others are just removed). Anything else in double braces stays as written, and so does a placeholder with spaces or capitals in it. There is no scripting and there are no conditions.
  - Templates are stored with the notes, so a master passphrase covers them. They go into both kinds of backup, and importing a backup adds its templates: one whose name you already have (or that a built-in quick insert has) is skipped and counted in the message. Older backups and a CyberPad without templates are unchanged: nothing is written when there are none.
  - A template is not under a note's own passphrase. **Save this note as a template** on an encrypted note says so before you save: without a master passphrase the template's text is stored as plain text.
  - If a later version adds a built-in quick insert with the name of one of your templates, the built-in one answers to `/name`; the template stays in the list, where the dialog says so, and **Template: name** still inserts it until you rename it.
- Inline calculator: end a line with `=` and press `Tab`, for example `1280 * 0.15 =` becomes `1280 * 0.15 = 192`. It supports `+ - * / % ^`, parentheses, `sqrt abs round floor ceil sin cos tan ln log exp pow min max`, `pi`, and `e`. A comma inside a number groups thousands when three digits follow it (`1,500` is 1500), else it is a decimal comma (`12,50`, `1.234,50`); a sum that mixes the two styles is not solved.
- Lists continue when you press Enter. Pressing Enter on an empty item ends the list.
- `Ctrl+Enter` turns a line into a task or ticks it. You can also tick tasks in the preview.
- Pasting a URL over selected text makes a Markdown link.
- Select text that contains numbers and the status bar shows their sum and average.
- Typing `->`, `<-`, `<->` or `=>` gives `→`, `←`, `↔` or `⇒`. It never happens inside a fenced code block, inline code or a math formula, or for pasted text. Backspace or `Ctrl+Z` right after a replacement puts back what was there before that keystroke, so after `<->` it gives `←>`. Find and replace never makes arrows. Turn it off in the palette under Settings (**Turn off arrow replacement**).

**Scripts**
- **Script mode** is set per note. In the palette, Note section, **Script mode: choose a language…** opens a list of languages and **Back to a Markdown note** returns. The status bar shows the language and opens the same list. Switching modes never changes the text.
- 24 languages and what one indent is. **Plain text** is a note that is not Markdown and has no colouring: no tags, no preview rendering, numbered lines, and long lines scroll sideways.

  | Language | One indent |
  | --- | --- |
  | Bash | 2 spaces |
  | Batch | 4 spaces |
  | C | 4 spaces |
  | C++ | 4 spaces |
  | C# | 4 spaces |
  | CSS | 2 spaces |
  | Go | 1 tab |
  | HTML | 2 spaces |
  | INI and TOML | 2 spaces |
  | Java | 4 spaces |
  | JavaScript | 2 spaces |
  | JSON | 2 spaces |
  | Lua | 2 spaces |
  | Perl | 4 spaces |
  | PHP | 4 spaces |
  | Plain text | 4 spaces |
  | PowerShell | 4 spaces |
  | Python | 4 spaces |
  | Ruby | 2 spaces |
  | Rust | 4 spaces |
  | SQL | 4 spaces |
  | TypeScript | 2 spaces |
  | XML | 2 spaces |
  | YAML | 2 spaces |

- `Tab` with no selection inserts spaces up to the next indent stop (a tab in Go); with a whole line or several lines selected it indents them. `Shift+Tab` removes one level from the current line or from every selected line.
- `Enter` keeps the indentation and adds one level after the language's block openers: `:` in Python, `{` in the C family, `then` or `do` in Bash, `|` in YAML, and so on. This also works when the line ends in a comment. `Enter` between a pair of brackets puts the closing bracket on its own line, but only when the bracket before the caret is one of the language's block openers (so not in Python, YAML or HTML).
- A closing bracket typed on an empty indented line steps back one level. `Backspace` steps back one level only when everything to the left of the caret on the line is spaces; in Go it deletes one tab as usual. Each of these is one undo step. `Esc`, then `Tab` still leaves the editor.
- Long lines scroll sideways instead of wrapping.
- The preview shows the note as one code block with the language name and a Copy button. **Export note as PDF** prints that block, and **Export note as Markdown** writes the code in a fenced block. In the desktop app, **Save as file** gives a script note its language's extension (see File types below); in the browser, **Export note as file** downloads it the same way.
- Switched off in a script note: arrow replacement, list continuation, `Ctrl+Enter` tasks, `/` quick inserts, the inline calculator, URL-paste links, and `#tags`, `[[links]]` and "Go to heading", so a `# comment` is not a tag or a heading. The secret scanner stays on.
- **The language of a script note is not encrypted, even for encrypted notes.**
- **Syntax colouring** draws a script note in the theme's own colours: comments dim, strings, attribute names and variables cool, keywords and tags hot, numbers, constants and section headings warn, the rest in the normal text colour. It covers comments, strings, numbers, keywords and constants in every language except Plain text, tags and attributes in HTML and XML, selectors and properties in CSS, keys in JSON, YAML and INI, and sections in INI. Turn it off in the palette under Settings (**Turn off syntax colouring**). A note over 200,000 lines, or a line over 20,000 characters, is shown without colour. The colouring is a lightweight tokenizer, not a parser, so some things are not recognised: for example JavaScript regular expressions, shell heredocs and code inside template strings.
- **Matching bracket:** with the caret next to `(`, `)`, `[`, `]`, `{` or `}`, both brackets of the pair get an outline. Brackets inside strings and comments are ignored, and the search stops after 5,000 lines in each direction.
- **Comment or uncomment** (`Ctrl+/`, script notes): toggles the language's line comment on the current line or every selected line. HTML, XML and CSS wrap or unwrap the selection in a block comment instead; JSON and Plain text have no comment, so nothing happens.
- **Duplicate line** (`Ctrl+Shift+D`) copies the current line, or the selected lines, below. **Move line** (`Alt+↑` and `Alt+↓`) moves them up or down. Both work in every kind of note.
- **Go to line** (`Ctrl+G`, every kind of note) asks for a line number from 1 to the note's last line. While the find bar is open, `Ctrl+G` finds the next match instead.
- Each of these is one undo step, and each is a command in the palette: Edit section (**Go to line…**, **Comment or uncomment lines**, **Duplicate line**, **Move line up**, **Move line down**) and, for colouring, Settings. They never run code: CyberPad does not execute what you write.
- **Line numbers** sit in a gutter at the left of the editor, and the caret's line is brighter. **Line numbers: script notes only (change)** in the palette's Settings section cycles script notes only (the default), every note, off; the title names the current state. In a Markdown note a wrapped line gets one number, at its first row. Numbers are hidden in a wrapped note of more than 3,000 lines or 200,000 characters.

**Selection toolbar**
- Select text in the editor and a small toolbar appears above the selection (below it when there is no room, and as a full-width row above the status bar on a phone). It appears when you release the mouse button or a selection key, not while you drag. It goes away when the selection collapses, when you type, scroll or press `Esc`, and when a dialog opens. It never takes focus by itself.
- **Markdown notes:** **B** (bold), **I** (italic), **S** (strikethrough), **Mark** (highlight, `==text==`, which the preview shows as marked text), **Code**, **Link**, **Quote**, **List** (bulleted) and **Decode…**, which opens the CTF decode dialog on the selection. **Script notes:** **Comment** (only for languages that have a comment), **Indent**, **Outdent** and **Decode…**.
- Each button toggles. It wraps the selection and removes the wrapping if it is already there; **Link** turns the selection into `[text](url)` and selects `url`; **Quote** and **List** add or remove `> ` or `- ` on every selected line.
- On several lines each non-blank line is formatted on its own, after its list, quote or heading marker, and fenced code blocks, rules and table separator rows are skipped. **Code** over several lines makes a fenced block.
- `Alt+F10` moves focus to the toolbar while it shows. The arrow keys, `Home` and `End` move between buttons, and `Esc` or `Tab` returns to the editor with the selection kept. The Markdown buttons are also in the palette's Format section (**Bold**, **Italic**, **Strikethrough**, **Highlight**, **Code**, **Link**, **Quote**, **Bulleted list**). Turn the toolbar off in the palette under Settings (**Turn off the selection toolbar**).

**File types**
- CyberPad opens and saves a fixed list of 69 text file types. Opening a file picks the mode from its extension. Any other extension, a file with no extension, and anything that is not text is refused.

  | Group | Extensions | Opens as |
  | --- | --- | --- |
  | Notes | `.txt`, `.md`, `.markdown` | Markdown note |
  | Encrypted | `.cpnote` | encrypted note |
  | Python | `.py`, `.pyw` | Python |
  | JavaScript | `.js`, `.mjs`, `.cjs`, `.jsx` | JavaScript |
  | TypeScript | `.ts`, `.tsx` | TypeScript |
  | Shell | `.sh`, `.bash`, `.zsh` | Bash |
  | PowerShell | `.ps1`, `.psm1`, `.psd1` | PowerShell |
  | Batch | `.bat`, `.cmd` | Batch |
  | C | `.c`, `.h` | C |
  | C++ | `.cpp`, `.cc`, `.cxx`, `.hpp` | C++ |
  | C# | `.cs` | C# |
  | Java | `.java` | Java |
  | Go | `.go` | Go |
  | Rust | `.rs` | Rust |
  | Ruby | `.rb` | Ruby |
  | PHP | `.php` | PHP |
  | Lua | `.lua` | Lua |
  | Perl | `.pl` | Perl |
  | SQL | `.sql` | SQL |
  | HTML | `.html`, `.htm` | HTML |
  | XML | `.xml`, `.xsd`, `.xsl`, `.svg` | XML |
  | CSS | `.css`, `.scss` | CSS |
  | JSON | `.json`, `.jsonl` | JSON |
  | YAML | `.yaml`, `.yml` | YAML |
  | TOML and INI | `.toml`, `.ini`, `.cfg`, `.conf`, `.properties`, `.env` | INI and TOML |
  | Plain text | `.log`, `.csv`, `.tsv`, `.diff`, `.patch`, `.nfo`, `.lst`, `.rules`, `.yar`, `.yara`, `.nse`, `.asm`, `.s`, `.tex`, `.rst`, `.gitignore` | Plain text |

- The text rules are the same for every type: UTF-8 (with or without BOM) or UTF-16 with a BOM, no NUL byte, at most 4 MB on disk and 1,000,000 characters of text. A file's CRLF line endings are kept when you save it.
- **Save as file** (desktop) offers the note's own type first: `.md` for a Markdown note, its language's first extension for a script note (`.py` for Python, `.sh` for Bash, and so on), `.txt` for a Plain text note, `.cpnote` for an encrypted note. Then comes **All supported types**. The note follows the type you pick: save a Python note as `.txt` and it becomes a Markdown note, unless you chose its language yourself. A note you save under a script or web type (such as `.bat`, `.ps1` or `.html`) is only written to the file you name in the Save dialog; CyberPad never runs it.
- `.cpnote` is the only type for an encrypted note: a plain note cannot be saved as `.cpnote`, and an encrypted note cannot be saved as anything else.
- **Open with:** the installer registers CyberPad only for `.md`, `.txt` and `.cpnote`. Every other type opens through **Open file**, the command line, or by dropping it on the window (which imports it as a note that is not linked to the file).
- **Browser version:** the file picker and the drop zone import the same types except `.cpnote`, up to 2 MB each, and a backup `.json` as before; a `.json` file that is not a CyberPad backup becomes a JSON note. **Export note as file** (palette, File section, for script notes) downloads the note with its language's extension.

**Organising**
- `[[Note title]]` links notes together. Clicking a missing link creates the note, and each note lists its backlinks. Typing `[[` in a Markdown note opens an autocomplete popup with matching note titles and folder paths (`↑`/`↓`, `Enter`/`Tab` or click inserts `[[Title]]` as one undo step; `Esc` closes). Locked encrypted notes are never listed, and the popup does not open inside code or math.
- **Back and forward note history:** `Alt+←` and `Alt+→` (also **Go back to previous note** and **Go forward to next note** in the palette under View) step back and forward through notes visited in the current session, skipping deleted or binned notes. History is session-only, never saved to storage, and cleared on any lock.
- `#tags` show up in the sidebar for filtering. A new note inherits the active tag filter.
- Pinned notes, full-text search with highlighted snippets, and a daily log (`Alt+T`). The note list shows at most 500 rows; when notes are left out, a last row says how many, and search finds them.
- Version history: the app keeps a snapshot at most once a minute while you type, up to 20 per note. You can inspect any snapshot, click **Compare** to open a line-and-word diff against the current note (**Changes only** or **Full text**), and restore any version directly from the history or diff view.
- **Compare two notes…** (palette, section View) opens a diff view comparing the active note against another readable note, with **Changes only** / **Full text** toggle and a **Swap** button. Locked encrypted notes are never listed or read, and any lock immediately closes and clears the dialog.
- **Open workspace…** in the sidebar or command palette opens a real folder on your computer. Switch between **Notes** and **Files**. The file view lists the current folder's subfolders and supported files. Only opening a file adds its contents to CyberPad. Use the up arrow to go back and refresh to pick up outside changes. Large listings stop at 1,000 items or 10,000 scanned entries.
  - In **Files**, use **New folder** to create an empty directory or **New note** (`Alt+N`) to create and open a Markdown file in the displayed folder. CyberPad adds `.md` if needed. The arrow keys navigate the list. Switching or closing a workspace keeps opened notes and their file links. The folder selection lasts for the session.
  - The Windows app uses the linked-file autosave and conflict checks described below. It skips reparse points and the CyberPad data directory. In Chrome and Edge with folder access, use **Save to file** or `Ctrl+S` to write the current text to disk. The bar above the editor says whether the text is saved to disk. If the file was changed elsewhere, it offers **Keep mine**, **Use the file's version** (your text goes to the version history) and **View diff**. Browser file links last until you unlink, reload or lock the app; opening the file again continues with the note that holds its text, and asks first when that note was changed since. For this the note keeps the SHA-256 of the file (never its path, never for an encrypted note, never in a backup). The browser keeps an internal copy and supports UTF-8 text files up to 2 MB. Embedded images stay in CyberPad. Use an app backup to include those images.
- **Folders (nested tree):** a note can sit in a folder path of up to 5 names joined by `/` (for example `Acme/Web/Findings`). Each name is 1 to 40 characters (no `/`, `\`, control characters, or invisible and text-direction characters, which also refuses emoji built with a joiner and the zero-width non-joiner), a full path is at most 200 characters, and there can be at most 100 folders in total counting every level. A folder exists while a note is in it or in one of its subfolders; existing single-name folders stay as they are.
  - The sidebar shows folders first as an indented tree with branch lines and a collapse arrow per folder: opening a folder lists its subfolders and then its notes, and each folder shows its total note count including subfolders. Notes without a folder follow at the top level. Open and closed state is remembered per folder. While a search or tag filter is active, the list is flat and shows each note's full folder path.
  - Keyboard in the tree: `Up` and `Down` move between visible rows, `Right` opens a folder or moves to its first child, `Left` closes an open folder or moves to its parent, `Home` and `End` jump to the first and last row, `Enter` opens a note or toggles a folder, and `Delete` deletes the focused note (folders are not deleted). Screen readers receive `tree`, `group` and `treeitem` roles with level, position and expanded state.
  - Palette commands (section Note): **Move to folder…** (type or pick a path; a new path is created by using it), **New subfolder here…** (creates a new note in a subfolder under the current note's folder), **Rename folder…** (renames that folder and moves its subfolders and notes with it; renaming onto an existing folder merges after a confirmation), **Move folder…** (moves a folder and everything inside it under another folder or to the top level; merging asks first), and **Remove from folder**. Dragging a note onto any folder row moves it there; dragging it below the tree takes it out of every folder. Folders themselves are not dragged.
  - A new note joins the folder of the note that was open (New note, Duplicate, the credentials note, a note made from a `[[wiki link]]` and Extract IOCs); today's log, imports and opened files start with no folder. The bin keeps a note's folder path and restoring recreates it. An older CyberPad that opens these notes does not accept `/` in a folder name and shows those notes without a folder without losing them. **Folder paths are not encrypted, even for encrypted notes (a master passphrase covers them).**
- Deleting: the `×` on a note row (or the `Delete` key on a focused row, or **Delete note** in the palette) asks what to do: **Cancel**, **Move to bin** (the default) or **Delete forever**. Either way the toast then offers **Undo** for 10 seconds. Undo restores the text, folder, pin, history and file link, and an encrypted note comes back locked. A linked file on disk is never deleted. The 10 seconds end early if you switch away from the window or minimise it. Undo is also the palette command **Undo delete**, and `Ctrl+Z` in the list does the same.
- The bin: a note moved to the bin stays there for about 30 days with its text, folder, pin, script language, version history and dates. The bin holds at most 200 notes; when it is full, the oldest one goes once the newest delete can no longer be undone. **Open the bin…** in the palette (it shows the count, and is off while the bin is empty) lists the deleted notes, newest first, each with **Restore** and **Delete forever** (which asks first, with Cancel as the default), and has **Empty the bin**. **Restore** puts the note back in its folder and opens it; the link to a file is not restored, so save it to the file again if you want the link back. An encrypted note stays encrypted in the bin, is listed only as "Encrypted note" and comes back locked. Notes in the bin are not in the note list, search, tags, backlinks, reports, the secret scanner, exports or **backups**.
- When the bin lets go of a note: the 30 days are a minimum, not an exact time, because a wrong clock must not empty the bin. Nothing is removed when CyberPad starts. While it runs, the bin is checked once an hour, not in the first ten minutes, and a note goes only after two checks in a row found it older than 30 days, so a note is removed two hours into a session at the earliest. No note is removed while the clock looks wrong, that is while any note or bin entry carries a time more than a day in the future (a clock that was set back). A time in the future is shown as "just now". If storage is full, the save is tried once more without the oldest half of the bin, and only when that save is written are those notes removed (the message says how many); version history is trimmed only when the bin is empty. If the notes are too large to be stored at all, the oldest notes in the bin are removed, as few as it takes, and the bin is left alone when emptying it would not be enough.

**Workspace in 1.5.0**
- Opening a note adds a tab for this session. The strip keeps up to 24 open notes. The × in the strip closes a tab and leaves the note in the sidebar. Closing the active tab selects its neighbour. The last tab stays open.
- **Outline** shows Markdown headings, up to 100 task checkboxes and links to other notes. Choose a heading to move the caret there. Checking a task updates its source line. On small screens the outline opens over the document.
- In Split view the chain button turns scrolling the preview with the editor on or off. History and Zen mode are also available above the editor.
- Open **Settings** with the gear or `Ctrl+,`. Changes apply immediately. Adjust the editor size (13–21 px), line numbers and current line highlight, toolbar, preview, sidebar, keyboard hints and save confirmations. Privacy includes the existing master passphrase and auto-lock controls. The shield opens Tools.

- In **Settings → Preview**, choose a font or select **Custom…** and type the name of a font installed on the device. The sample updates as you type. If the font is unavailable, the default is used. This applies to Markdown text and headings in Split, Read and the reference pane. The editor, code blocks, printed output and Markdown files stay unchanged. Search for **Markdown preview font** in the command palette to open this panel directly.

**Command palette (`Ctrl+K`)**
- Search for a command or note by typing its name. Start with `>` for commands, `@` for headings in this note or `#` for tags. The note chooser for the reference pane still searches only notes.
- With the search box empty, press `F2` or use the two buttons to switch between a continuous list and a section browser. CyberPad remembers this preference. The arrow keys move the selection, `Enter` runs it and `Esc` closes the palette.
- Commands are grouped in 13 sections, in this order: Recent notes, Note, File, Edit, Format, Text, Insert, View, Settings, Tools, CTF, Vault, Security. `Tab` moves to the next section and `Shift+Tab` back, and typing searches all of them.
- Edit, Format and Settings are new. **Find and replace** moved from View to Edit, next to **Go to line…**, **Comment or uncomment lines**, **Duplicate line** and **Move line up** and **down**. Format holds the Markdown formatting commands plus **Format table** and **Table: add/delete row or column**. Insert holds date/time, table, **Convert selection to table (CSV/TSV)**, **Insert table from CSV/TSV…**, **Insert image…**, **Insert redacted image…**, **Insert formula**, and templates. Settings holds the themes and the switches that used to sit in View (CRT, typing sounds, arrow replacement, line numbers, the boot screen), plus **Turn off syntax colouring**, **Turn off math formulas**, **Turn off the selection toolbar**, **Text width: Normal (change)**, **Show the ruler** and, while the Split halves are not equal, **Reset the split divider (now 60 / 40)**. View keeps the layout, note list, **Compare two notes…**, Zen mode, shortcuts, **About CyberPad** and **Check for updates…**.
- Text transforms on the selection, or on the whole note if nothing is selected: case changes, sort, reverse, dedupe, trim, number lines, Base64, URL encode/decode, and JSON format/minify (only the white space changes: long numbers, repeated keys and escapes stay as they are written).
- **Find and replace** (`Ctrl+F`, `Ctrl+H`) takes plain text or a regular expression (`.*`). In a regular expression `^` and `$` match at each line, empty matches count (`^` with `> ` quotes every line), and `$1`, `$&` and `$<name>` work in the replacement. A pattern that repeats a repeat of the same text, like `(a+)+`, is refused because it could freeze the app. A replacement that would make the note longer than 1,000,000 characters changes nothing.
- 25-minute focus timer and 5-minute break timer.

**Encryption**
- **Encrypt note** seals a note with AES-256-GCM. The key comes from your passphrase via PBKDF2-SHA256 with 600,000 iterations, a random salt, and a fresh IV on every save. The app only ever stores ciphertext, and turning on encryption deletes the note's plaintext history.
- Unlocked notes lock again after a set idle time (configurable from 1 to 60 minutes) or right away with `Alt+L`. Typing, clicking and scrolling with the wheel or a finger count as activity; moving the mouse does not.
- They also lock when you switch away from the tab or minimize the window. Turn this off from the palette under Vault if it gets in the way. Locking cancels any open dialog that belongs to the encrypted note, so a confirmation can never act on a note that locked in the background.
- Text copied while an encrypted note is open (with `Ctrl+C`, cut, or a Copy button) is cleared from the clipboard 30 seconds later. Browsers only let a page write to the clipboard while it has focus, so if you are in another app at that moment, it is cleared as soon as you come back. The app never reads the clipboard, so whatever is there at that point is overwritten, even if you copied something else in the meantime. You can turn this off under Vault.
- **New encrypted credentials note** (palette, Insert, or `/credentials`) asks for a passphrase and creates an encrypted note with a table for system, username, password, URL and notes. The note is encrypted before it is saved. Typed in an unlocked encrypted note, `/credentials` inserts the table at the cursor.
- A forgotten passphrase cannot be recovered.

**Master passphrase (the whole notes file)**

Encrypting notes one by one leaves the rest in plain text: the other notes, every title, folder names, script languages, version history and settings. A master passphrase encrypts all of it as one blob. It is optional and off by default.

- **Set master passphrase…** (palette, Vault) asks for a new passphrase twice, at least 12 characters. From then on what CyberPad stores (`notes.json` and `notes.json.bak` on the desktop, the storage entry in a browser) is a small JSON envelope, `{ "app": "cyberpad-vault", "v": 1, "kdf": "PBKDF2-SHA256", "iter": 600000, "salt": …, "iv": …, "data": … }`, where `data` is the usual state under AES-256-GCM. It is the same encryption as for a note, with its own label, so a note or a backup can never be opened as the notes file or the other way round. Every save uses a fresh IV.
- **A forgotten master passphrase cannot be recovered, and every note is lost with it.** Export an encrypted backup first; the dialog has a button for it.
- At start CyberPad shows only an unlock screen: the app name and one passphrase field. No note list, no note name in the window title, no palette and no shortcuts until it opens. A wrong passphrase and damaged data give the same message, and repeated failures have to wait, as for a note. Files handed over by "Open with" meanwhile open after the unlock.
- It locks again like encrypted notes do: after the idle time, when the window is hidden or minimised (if that setting is on), with `Alt+L` (also while a dialog or the palette is open) and with **Lock CyberPad now**. Locking saves the encrypted state and then reloads the page, so nothing stays in memory that the page can reach: note text, keys, history, the undo for a delete, search results, the preview and open dialogs all go. The boot animation is skipped on that reload.
- If that last save fails (disk full, storage full), the page is not reloaded, because that would lose the changes. The unlock screen covers the window with "Your latest changes are not saved yet" and **Try again**. "Cleared" here means: the notes, the per-note keys, the master key, the caches built from note text and everything on screen are emptied, and only the encrypted copy of the latest state is kept in memory, until the save succeeds or you unlock again. It is weaker than the reload: text that the JavaScript engine has not yet freed can stay in the process's memory for a while. That kept copy can always be unlocked, also when it is too large to be stored (then the screen says so, and you unlock, export a backup and delete large notes or old versions).
- If the notes cannot be encrypted at all at that moment, nothing is cleared, because there would be no copy left: the window stays covered (nothing visible, no shortcuts), the notes stay in memory, and the screen says so. The master passphrase uncovers it, and **Try again** runs the lock again. If encryption does not work at all, the passphrase cannot be checked either; the screen then says that closing the window is the only way out and that changes since the last successful save would be lost. The desktop app asks before closing when there are such changes, and a browser asks before leaving the page.
- A note with its own passphrase stays encrypted inside the encrypted file and still asks for its own passphrase after the master unlock.
- **Change master passphrase…** and **Remove master passphrase…** ask for the current one. Removing also asks you to confirm that notes are stored in plain text again. Each change is saved twice, so the desktop's backup copy is in the new form too, and takes effect only once the first of those saves is written: if it fails, nothing changes and a message says so. If only the second fails, the change is in effect, the message says that the backup copy is still in the old form (after a change, the old passphrase still opens that backup copy), and the next save replaces it.
- If the first save times out, CyberPad cannot know whether it reached the disk. It then does not say "nothing changed": it keeps the previous passphrase in use, saves again under it until two saves are written (so the main and the backup copy are certainly in the old form), and only then reports that nothing changed. In a browser it reads the stored copy back instead. If those saves fail too, it says that the change could not be confirmed and that the notes may be stored in either form: keep both passphrases until saving works again. CyberPad goes on with the previous passphrase (it does not keep the new key), and once two later saves have been written it says that the question is settled and which passphrase is in use.
- If a change is still running when CyberPad locks and it does not go through, you are told once: after the next unlock, or right away when no master passphrase is set after all (setting it failed), in which case the window is simply uncovered again.
- While it is on, the status bar shows **Vault on**, saves are encrypted before they are written (the status bar shows "Saving…" until the encrypted copy is stored, and "Saved" only after), and **Export backup of all notes** asks before it writes a plain-text file. **Export encrypted backup** is the one to use.
- Capacity: the stored file can be 64 Mi characters, and the encrypted text is about a third larger than the notes, so with a master passphrase there is room for about 48 MB of plain ASCII text, and less for text in other scripts (which takes more bytes). **Set master passphrase…** refuses when the notes would not fit, and a save that would not fit says that the notes are too large to store encrypted. In a browser the storage quota is reached much sooner.
- **Another browser tab.** A tab that was open before a master passphrase was set, changed or removed in another tab holds the wrong key, or plain text. As soon as another tab changes the stored notes while a master passphrase is involved on either side, this tab stops saving, clears what it holds and shows "Your notes were changed in another tab. Reload this tab." The same check runs right before every save, in case the browser did not deliver the notice. Without any master passphrase the earlier warning message stays as it was. Use one tab at a time with a master passphrase: a save in one tab blocks the others.
- **If the encrypted file is damaged.** A file that says it is an encrypted notes file but cannot be read as one is never treated as notes. That includes a file that no longer parses at all: cut short, with something appended, or with a byte-order mark in front. It is recognised by how it starts (`{"app":"cyberpad-vault"`), and the same test is used everywhere CyberPad asks whether stored text is an encrypted notes file. A plain notes file that merely holds those words inside a note is not affected. If the previous copy (`notes.json.bak`) is plain text and would open without a passphrase, CyberPad does not quietly carry on: before anything is saved or moved it says that the encrypted copy is unreadable, that the plain copy was opened and that the master passphrase is no longer set, and asks whether to **Continue without a master passphrase** or **Close without changing anything**. The second leaves every file as it is and saves nothing from that window. If you continue and the unreadable copy then cannot be kept aside (disk or storage full), nothing is saved either: the window is covered and what is stored stays as it was. In a browser this also holds without the question, whenever the unreadable copy says it is an encrypted notes file.
- **After a change of passphrase that did not finish**, the main copy can be under the new passphrase and the backup copy under the old one. Typing the old one opens the backup copy; CyberPad then says "Opened the older copy; it may use the previous passphrase" (it cannot tell an unfinished change from a damaged newer copy) and asks before it sets the newer copy aside. Choose **Close without changing anything** and type the newer passphrase to open the newer copy instead.
- What stays outside the encrypted blob: the theme name (so the unlock screen has the right colours), the window size and position, the diagnostics log (never note content) and, on the desktop, `links.json` with the paths of your linked files. **Linked files themselves stay plain files on disk.**
- Copies made earlier are not rewritten: `notes.unreadable-…` files in the data folder (the browser version can delete its own kept copies from the dialog), exported backups and PDFs. The plain copy stored until then may still be recoverable from the disk with forensic tools; disk encryption (BitLocker) is the protection for that.
- A vault envelope is not a backup format and cannot be imported. To move between browser and desktop, use an encrypted backup.

**Security tools** (palette group "Security")
- **Extract IOCs** (`Alt+I`) pulls URLs, domains, IPv4/IPv6 addresses, emails, MD5/SHA-1/SHA-256/SHA-512 hashes, CVE IDs, and MITRE ATT&CK technique IDs out of the selection or the whole note. It reads defanged text too (`hxxp`, `[.]`, `[@]`, `[dot]`), removes duplicates, and filters out file names like `notes.md` that look like domains. For endings that are both a country and a file type (`.md .sh .py .rs .so .pl .ps`) a name counts as a domain when it is written defanged, is used in a URL or an email address, has a subdomain (`cdn.evil.pl`), is followed by `/`, or follows a word like `domain` or `host`; a bare `evil.pl` is taken for a file. You can copy each value, download the list as CSV, or open it as a new note. Output is defanged by default.
- **Defang IOCs** / **Refang IOCs** make indicators safe to paste into tickets and chat, or turn them back into live values. Undo works as usual.
- **Secret scanner** checks the note in the background as you type and shows a warning bar when it finds a credential: private keys, AWS, GitHub, GitLab, Slack, Google, Stripe and `sk-` API keys, JWTs, Azure storage keys, passwords inside URLs, `password = …` style assignments (also with a prefix, such as `DB_PASSWORD=` or `userPassword:`), and the credentials of an `Authorization` header. From the bar you can encrypt the note, mask the secrets with `[REDACTED:type]` (which also scrubs them from version history), review each finding, or ignore them. Encrypted notes are not scanned.
- **Hash selection** / **Hash a file** give SHA-1, SHA-256, SHA-384, and SHA-512 with Web Crypto. Files are hashed locally and never leave the browser (256 MB limit).
- **Decode JWT** shows the header, payload, and claim times, and flags expired, not-yet-valid, and unsigned (`alg: none`) tokens. It decodes only and does not verify the signature.
- **Convert timestamp** reads Unix seconds, milliseconds, or microseconds, Windows FILETIME / Active Directory values, and date strings, and shows UTC, local time, and the other formats.
- Hex, HTML entity, and ROT13 encode/decode on the selection.
- **CVSS calculator** scores a vector from the selection or the cursor's line, or builds one with a metric picker. A version choice at the top switches between **3.1** (the default) and **4.0**; opening it on a 4.0 vector selects 4.0, and switching version starts a fresh vector of that version (the two metric sets do not convert). It covers base, temporal, and environmental scores for CVSS 3.0 and 3.1. For CVSS 4.0 it shows the score, the severity and the nomenclature (`CVSS-B`, `CVSS-BT`, `CVSS-BE`, `CVSS-BTE`), with the Threat, Environmental and Supplemental metrics in folded groups; supplemental metrics are checked and kept but do not change the score. **Update in note** writes the vector back. Any valid vector in a note, 3.0, 3.1 or 4.0, shows its score and severity in the preview. Click the badge to open it in the calculator. The CVSS 4.0 score tables are FIRST's (see [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md)).
- **Subnet calculator** takes `10.0.0.5/24`, `10.0.0.5 255.255.255.0`, `2001:db8::/48`, or a bare address, from the selection or the cursor's line. It shows the network, netmask, wildcard, usable range, broadcast, host count, and address type (RFC 1918, CGNAT, link-local, documentation, ULA, and so on), and can check whether an address is inside the network. **Insert summary** adds the result to the note as a list.
- **Reference links:** `CVE-2024-3094`, `CWE-79`, `T1059.001`, and `TA0001` become links to NVD, MITRE CWE, and MITRE ATT&CK in the preview. They open in a new tab and only when you click them.

**Engagement templates**
- `/finding` inserts a pentest finding: severity, CVSS, CWE, affected assets, status, reported time, description, steps to reproduce, evidence, impact, remediation, and references.
- `/ioc` inserts an IOC tracking table, `/timeline` an incident timeline table that starts with the current UTC time, and `/utc` a UTC timestamp such as `2026-11-23 14:05:12 UTC`.
- The same templates are in the palette under Insert. Block templates always start on a new line.

**Nmap import** (palette group "File")
- Drop the XML file of a scan (`nmap -oX scan.xml …`) on the window, or use **Import Nmap scan…** or **Import a file**. One scan becomes one Markdown note: the command, a table with host, name, port, service and version, a section for each host with its script output, and the hosts that are up without listed ports.
- A dialog first shows how many hosts and ports were found, and asks for the folder, the language of the headings (English or Italian), and whether to include script output, include ports in the state `open|filtered`, and encrypt the note. Closed and filtered ports are only counted.
- A scan that was interrupted gives the hosts that are complete in the file, with a warning in the note. No finding is created: write those with `/finding`.
- Names, banners and script output come from the scanned machines, so they are shown as plain words, inline code or code blocks: they cannot become links, images, headings or findings. A file with its own document type or entities is refused.
- Limits: 20 MB for the file, 2,000 table rows, 20,000 characters for each script output and 950,000 for the note. The note says what was left out. Any other `.xml` file is imported as an XML note, up to 2 MB as before.

**Pentest report** (palette group "Security")
- **Build pentest report from this folder…** (for a note that is in a folder) collects every finding written with the `/finding` template in the Markdown notes of that folder — and its subfolders when **Include subfolders** is ticked (on by default) — and creates a report note in the same folder. Script notes and earlier reports are not read.
- A finding starts at a heading of any level whose text starts with `Finding:` and ends before the next heading of the same or a higher level. A `Finding:` heading of any level, also a deeper one inside another finding, always starts a new finding and ends the one before it, so no text is copied twice. A note can hold several findings, and text outside a finding is not copied. Headings inside a fenced code block or a block quote do not start or end a finding. Headings, code blocks and quotes are recognised exactly as the preview recognises them.
- The fields are read from the list lines under the heading, before the first sub-heading: Severity, CVSS 3.1 (also `CVSS`, `CVSS 3.0` and `CVSS 4.0`), CWE, Affected assets, Status and Reported. The bold is optional, and a field written twice keeps its first value.
- Severity is one of Critical, High, Medium, Low, Info or Informational (or the Italian Critica, Alta, Media, Bassa, Informativa); only the first word counts. Without a valid severity it comes from the CVSS score (9.0 Critical, 7.0 High, 4.0 Medium, 0.1 Low, 0.0 Info), taken from a valid CVSS 3.0 or 3.1 vector (its base score) or a valid CVSS 4.0 vector (its score) or else from a number from 0.0 to 10.0 at the start of the field, written with a point or a decimal comma (`8.9` or `8,9`). With neither, the finding is Unrated. Nothing is guessed from the text.
- A dialog shows how many findings were found, then asks for the client, the engagement (required; the folder name is suggested), the tester, the test dates, the scope, the language of the report (English or Italian; the last choice is remembered) and whether to encrypt the report. Text fields refuse control characters and invisible or text-direction characters with a message; nothing is cleaned silently. Client, tester and scope are stored nowhere but in the report.
- The report has a title, the line `Generated by CyberPad pentest report.`, the details, an executive summary with the counts, the scope, a table of findings by severity, a summary table (ID, finding, severity, CVSS, status, affected assets), then every finding. Findings are sorted by severity, then by CVSS score, then by the order of the notes, and numbered `F-01`, `F-02` and so on (three digits from 100 findings). The sub-headings of a finding, also inside block quotes, are moved to levels 4 to 6, so text in a finding can never become a heading of the report.
- The text of a finding is copied as written, with these exceptions: the sub-heading levels; the Severity line, which is rewritten with the severity the report uses, keeping what you wrote after the first word, and is added at the top when the finding has none (a value that is not on the list is kept in brackets after the severity used); and a code block left open, which is closed.
- In Italian the fixed headings, the column names, the severity names, the template's own sub-headings (on an exact match) and the field labels Severity, Affected assets, Status and Reported (`Severità`, `Asset interessati`, `Stato`, `Segnalato il`) are translated, and those field lines are written as `- **Label:** value`. `CVSS` and `CWE` keep their labels, and every value stays as written. An English report leaves the field lines alone, apart from Severity.
- Limits: 500 findings and 950,000 characters in a report, 1,000 findings read from one note. Findings that do not fit are left out from the bottom of the order, and the report ends with how many. One report reads at most 20,000,000 characters of notes: notes past that, in list order, are not read, and the dialog and the report say how many.
- **Encrypted notes.** A locked note is never read: it is only counted, and the report says how many were left out, without titles. Findings in unlocked encrypted notes are included, and the report is then always created encrypted: a new passphrase is asked, the text is sealed, and only then does the note join the list. You can also choose to encrypt a report built from plain notes. Cancelling creates nothing. Both dialogs close when notes lock.
- The report is a normal Markdown note, so **Export note as PDF** turns it into a file.

**CTF** (palette group "CTF")
- **New CTF challenge…** asks for an event (which accepts a nested folder path of up to 5 levels), a challenge name, a category and the points, then makes a Markdown note from the challenge template in that folder (the open note's folder is suggested). Categories: web, pwn, crypto, reversing, forensics, stego, osint, misc, mobile, hardware.
- The challenge template has Event, Category, Points, Status (`unsolved`) and Flag lines, then the headings Description, Files and endpoints, Recon, Solution, Solve script and Notes. **Insert challenge template** (`/ctf`) and **Insert writeup template** (`/writeup`) add the templates to a Markdown note. The writeup template has the event, date and team, a summary, a results table (challenge, category, points, status), and for each challenge Summary, Steps, Flag, Lessons learned and Tools used.
- **Decode or encode…** opens a dialog with the input (the selection, or typed), a codec list, **Decode** and **Encode** buttons, the output, and **Copy**, **Replace selection** (when there is a selection) and **Insert below**. Codecs, in the groups the list shows:
  - Base: Base64, Base64 (URL-safe), Base32, Base58, Ascii85, Z85.
  - Bytes: Hex, Binary, Octal bytes, Decimal bytes.
  - Text: URL encoding, URL (form, + as space), HTML entities, Unicode escapes.
  - Ciphers: ROT13, ROT47, Atbash, Caesar (shift 1 to 25), Vigenère (key of letters), Rail fence (2 to 10 rails), XOR (a key as text or hex; decoding reads hex or Base64).
  - Other: Reverse text, Swap case, Morse code.
  - **Caesar brute force** lists all 25 shifts. **XOR brute force** lists the ten most readable single-byte keys.
  - Input is limited to 100,000 characters and output to 1,000,000; the brute-force lists show at most 30 results of 2,000 characters each. Bytes that are not valid UTF-8 are shown as hex. A bad input gives a message, never an error.
- **Try common decodings** runs the decoders on the selection, or on the cursor's line if nothing is selected, and lists every result that reads as text, best first. It tries up to three layers (for example hex, then Base64), also tries the ciphers, Caesar shifts and single-byte XOR, and shows the route taken (`Base64 → Hex`) and a score for each result. A result with a flag in it comes first. The search is bounded, and a very short result from a cipher has to look almost certain to be listed, so very short words may not be found.
- **Find flags in this note** lists every flag with how it was found, a **Line** button that jumps to it and a **Copy** button. **Find flags in all notes** does the same across every note that is not locked and shows the first 200 flags; locked notes are skipped and the dialog says how many.
- A flag is `prefix{...}` with 1 to 200 characters between the braces (no braces or line breaks), the prefix matched without regard to case and not part of a longer word. The default prefixes are `flag`, `ctf`, `HTB`, `picoCTF`, `THM` and `DUCTF`. The finder looks in plain text, in reversed text, and inside Base64, Base32 and hex runs of 12 or more characters. It reports up to 200 flags per search. **Flag formats…** edits the prefix list, one per line: letters, digits and underscores, up to 20 characters each, at most 30 prefixes, with **Reset to defaults**. There is no custom pattern or regular expression.
- **Build CTF report from this folder** (for a note that is in a folder) creates a new Markdown note, `CTF report: <folder>`, in that folder, including notes in its subfolders. It holds a header, the line `Generated by CyberPad CTF report.`, the date, a results table (challenge, category, points, status, flag found), the totals, then the text of every challenge note in the folder (a note with a `- Category:` line from the template) with its headings moved down one level, and a Solve scripts part with every script note in the folder written in a programming language, as fenced code blocks. Plain text, INI, JSON, YAML, XML, HTML and CSS notes are not copied in. An earlier report in the folder is never folded into a new one, and each run makes a new report. The report stops before it would pass the 1,000,000-character note limit and lists the notes left out.
- **Encrypted notes are never included in a report, and the report does not list their titles.** It only says how many were left out.
- **View a file as hex…** (also in the Tools section) opens a read-only view of any file up to 16 MB, chosen with **Choose a file…** or dropped on the window while the dialog is open (of several dropped files the first is shown, and the dialog says so; a folder is refused). A larger file is refused before it is read. The file is only looked at: it is never stored, run, unpacked or shown as anything but bytes, and it is not imported as a note.
  - The dialog shows the file's name (a name that is not plain ASCII is shown with every other character written as `\uXXXX`, so a text-direction or zero-width character cannot disguise it; at most 200 characters), size and SHA-256, and its type from the first bytes: PNG, JPEG, GIF, BMP, PDF, ZIP (also Office documents, APK and JAR), gzip, bzip2, xz, 7z, RAR, tar, ELF, Windows executable (MZ), Mach-O, Java class, SQLite, pcap, pcapng, RIFF (WAV, AVI, WebP), Ogg, MP3 (ID3), or "text (UTF-8)" when the first 4 KB are valid UTF-8 text. Anything else is "unknown". The extension is never trusted.
  - **Hex**: 16 bytes per row as offset, hex and printable ASCII (every other byte is a dot), 256 rows (4 KB) per page, with **First**, **Previous**, **Next**, **Last**, **Copy page** and **Go to offset** (decimal, or hex with `0x`; an offset outside the file is refused).
  - **Find** takes text or hex bytes (`de ad be ef`, spaces optional, up to 64 bytes). **Find next** and **Find previous** jump to the page and mark the match (a match that crosses a page boundary is marked on both pages); the search does not wrap around.
  - **Strings**: runs of printable ASCII of at least 4 characters (you choose 4 to 32, written without a leading zero) and, with a tick box, UTF-16LE runs, each with its offset. At most 5,000 strings of at most 256 characters are listed, 200 at a time, with a filter box (plain text, no patterns). Clicking a string shows its bytes in the hex view. **Flags** runs the flag finder over the strings, **Copy selected string** copies one, and **Open strings as a note** makes a plain-text note of the listed strings (the dialog says how many would not fit in one note, and says why instead of closing when no note can be made, for example at the note limit).
  - The bytes are in memory only while the dialog is open. Closing it, choosing another file, or any lock drops them.

**Look and feel**
- Seven theme choices, picked from Settings → Appearance or the palette: System, Light, Dark, Neon, Amber, Terminal green (classic monochrome green screen), and Custom (your own colours, below). Neon is the default. System follows your operating system's light or dark setting: Light in light mode, Dark in dark mode, and it switches live when the setting changes.
- The app starts in the colours of the theme that was last on screen, with no flash of another theme. The window and title bar use it too in the desktop app.
- In the desktop app, the Windows title bar takes the colour of the theme on screen, for all five built-in themes (Windows 11; Windows 10 shows its own dark bar). With a Custom theme the title bar and the window background are those of Light or Dark, whichever is nearer: the desktop program knows its five themes and is told nothing else.
- **Custom theme.** **Custom theme…** (palette, section Settings; choosing **Custom** in the theme menu before you have made one opens it too) is an editor for the nine colours CyberPad is built on: background, panel, raised surface, lines, text, dim text and the three accents. Each has a colour picker and a `#rrggbb` field.
  - The app behind the dialog shows the colours as you choose them. Nothing is saved until **Save and use**, which also switches the theme to Custom; **Cancel** or `Esc` puts the screen back. **Start from…** copies the colours of a built-in theme, and **Reset** returns to the colours the dialog opened with.
  - A contrast check (WCAG contrast ratio) warns when text on the background is below 4.5:1, or dim text or an accent below 3:1. It only warns: you can save anyway.
  - Sharing: the dialog shows the theme as one line of text, `cyberpad-theme:1:` followed by the nine colours with commas, with **Copy**; paste a line into the field below it and press **Use pasted line**. There is no theme file.
  - A colour is `#` and six hex digits. Upper-case digits are accepted and stored in lower case, the same in the pickers, in a pasted line and in what is stored; anything else is refused (short forms such as `#abc`, colour names, spaces). A pasted line must have exactly that shape: nothing before or after it, nine colours, eight commas.
  - Whether the theme counts as light or dark follows the background colour's luminance: scroll bars and form controls, the CRT effect (faint scanlines only on a light background; scanlines, dark corners and glow on a dark one), and the title bar in the desktop app.
  - The colours stay stored when you choose another theme, so Custom can be chosen again. The PDF of a note is not affected: paper keeps its own colours.
  - The app starts in your colours with no flash: like the theme name, the nine colours are also kept outside the notes (`cyberpad.theme.custom` in the browser's storage), also when a master passphrase is set. They are colours and nothing else.
- The optional CRT effect starts off in new workspaces. Existing workspaces keep their setting. On Light it gives faint scanlines only. On Dark it gives scanlines and dark corners, with no text glow. Flicker is disabled when your system asks for reduced motion.
- Optional synthesized typing sounds and a boot screen you can skip.
- **Version.** The right end of the status bar shows the version, for example `v1.2.0`; it is a button that opens **About CyberPad** (also in the palette, section View, in the browser version and in the desktop app). The unlock screen of a master passphrase shows it too, in small print. The page reads its version from its own script address, as three numbers; anything else is shown as "version unknown".
- **Check for updates…** (palette, section View, and a button in About) opens a dialog with the installed version and one link to the [releases page](https://github.com/root-opx/cyberpad/releases/latest). It is an ordinary link you click: CyberPad makes no network request of its own and does not read the answer, so you compare the versions yourself. The address is a fixed constant.
- Zen mode (`Alt+Z`), and a layout that works on phone screens.
- **Text width.** The text column is 74 characters wide by default. **Text width: Normal (change)** in the palette's Settings section cycles Normal (74), Wide (100), Extra wide (130) and Full width (the whole pane); the title names the current state. It applies in the Write layout (the editor's column, centred) and in the Read layout (the preview and its list of linking notes, 2 characters narrower, as before). Script notes and notes with line numbers showing use the whole editor pane, as before.
- **Split divider.** In the Split layout the line between the editor and the preview can be dragged, and the same line stands between the editor and a reference note. It sets the editor's share of the width, from 20% to 80%; equal halves are the default.
  - In Split the divider decides the widths: the text width applies to neither pane there. The editor fills its half, as before, and the preview or reference note now fills its half too. This changes the look of Split on a wide window: the preview used to stop at 72 characters.
  - Drag the line, or the short grip on it; the hit area is the first 24 pixels of the right-hand pane. `Esc` during a drag puts the old share back. Double-click for equal halves.
  - Keyboard: `Tab` to the divider. `←` and `→` move it by 2%, `Page Up` and `Page Down` by 10%, `Home` gives the editor 20% and `End` 80%.
  - **Reset the split divider (now 60 / 40)** appears in the palette's Settings section while the halves are not equal.
  - There is no divider in the Write or Read layout, in Zen mode (Split shows equal halves there), on a window 760 pixels wide or narrower (the panes stack) or on paper. The saved share is kept and comes back with Split.
- **Ruler.** **Show the ruler** in the same section puts a thin strip above the editor, with a tick every 10 characters, a number every 20 and a handle at the right edge of the text column. It is off by default.
  - The handle shows only where the text width limits the editor: in the Write layout, in a note that wraps and has no line numbers. In Split, in script notes and with line numbers the strip stays as a measure of the columns, without a handle; **Text width: … (change)** in the palette still works, and in Split it says where the width applies.
  - Drag the handle to set the width in steps of 2 characters, from 60 to 240 or to what fits in the pane; drag to the pane's edge and beyond for Full width. `Esc` during a drag puts the old width back. Double-click the handle for Normal. A width set this way shows in the palette as **Custom (N characters)**, and the next step from it is Normal.
  - Keyboard: `Tab` to the handle (a slider named "Text width"). `←` and `→` change the width by 2, `Page Up` and `Page Down` by 10, `Home` sets 60 and `End` sets Full width. A step up from the widest width that fits in the pane is Full width.
  - The ruler is not shown in Zen mode, in the Read layout, on a window 760 pixels wide or narrower, while a note is locked, or on paper. The width itself still applies there, limited by the pane.
  - Both choices are saved with the other settings (inside the encrypted state when a master passphrase is set).

**Files**
- **Export note as PDF** (`Ctrl+P` or the printer icon) opens a paged preview. Choose A4 or US Letter, portrait or landscape, margins, typeface, text size and whether to show web addresses. The preview uses your reading font by default. Switch between fit and 100% to check the layout. Choose **Print / Save PDF…**, check final page breaks in the system dialog and select **Save as PDF**. CyberPad asks before exporting an encrypted note because the PDF will be readable without its passphrase.
  - A highlight (`==text==`) is a highlight in the PDF as well: a light yellow background with dark text, the same in every theme, printed even when the print dialog's "Background graphics" box is off.
- Export a note as `.md` (or, for a script note in the browser, as a file with its language's extension), or export a JSON backup of every note. Encrypted notes stay encrypted in the backup, but the others are plain text.
- **Export encrypted backup** seals the whole backup into one file with AES-256-GCM, under a passphrase you choose (PBKDF2-SHA256 with 600,000 iterations, a fresh salt and IV each time). Notes that were already encrypted keep their own passphrase inside it. Import the file like any other backup and the app asks for the passphrase.
- Import any of the file types above (except `.cpnote` in the browser), or a backup `.json`, with the file picker or by dropping them on the window. Importing a backup again adds only the notes that are not here yet; a note you changed since then stays as it is, and the backup's version comes in once as a separate note.

## Shortcuts

| Keys | Action |
| --- | --- |
| `Ctrl+K` | Command palette |
| `F2` in the empty palette | Switch between list and sections |
| `Ctrl+,` | Settings |
| `Alt+N` / `Alt+T` | New note / today's log |
| `Alt+P` | Pin or unpin |
| `Ctrl+S` | Save now (it also saves automatically) |
| `Ctrl+P` | Print preview and PDF export |
| `Ctrl+E` | Switch layout |
| `Ctrl+B` | Show or hide the note list |
| `Ctrl+F` / `Ctrl+H` | Find / find and replace (with regex and case options) |
| `F3` / `Shift+F3` | Next / previous match |
| `Alt+Z` | Zen mode |
| `Alt+O` | Open a note beside the editor (reference pane) |
| `F6` | Move between the editor and the reference pane |
| `Alt+←` / `Alt+→` | Go back / forward in note history |
| `Alt+L` | Lock encrypted notes, or all of CyberPad when a master passphrase is set |
| `Delete` | Delete the focused note in the list |
| `Ctrl+Z` in the note list | Undo the last delete |
| `Alt+I` | Extract IOCs |
| `Tab` / `Shift+Tab` | Indent / outdent in a script note |
| `Ctrl+/` | Comment or uncomment lines (script notes) |
| `Ctrl+Shift+D` | Duplicate the line or selected lines |
| `Alt+↑` / `Alt+↓` | Move the line or selected lines |
| `Ctrl+G` | Go to line (next match while the find bar is open) |
| `Alt+F10` | Format toolbar (when text is selected) |
| `Esc`, then `Tab` | Move focus out of the editor |
| `F1` | All shortcuts |

## Desktop app

The same notepad in its own window and process. If the page inside it crashes, the window stays open and your saved notes are not lost. It is a .NET 8 + WebView2 host around the unchanged web app, for 64-bit Windows.

**Get it**
- Download either file from [Releases](https://github.com/root-opx/cyberpad/releases/latest) (each release lists their SHA-256 hashes), or build them yourself with `desktop/build.ps1` (see Development), which writes them to `dist/`:
  - `CyberPad-Setup-<version>.exe`, the installer: run it and follow the setup window (see [Installing and uninstalling](#installing-and-uninstalling)).
  - `CyberPad-win-x64-<version>.zip`, the portable build: unzip it anywhere and run `CyberPad.exe`. It installs nothing and makes no registry changes.
- Neither file is code-signed, so SmartScreen warns the first time you run the setup file, or CyberPad.exe from the portable zip. With Smart App Control on, Windows blocks unsigned programs outright. At the SmartScreen warning, click **More info**, then **Run anyway**. A company-managed PC may block unsigned programs.
- It needs the Microsoft Edge WebView2 Runtime, which is preinstalled on Windows 11. If it is missing, the app shows a message with Microsoft's download page; it never downloads anything itself.

**Installing and uninstalling**

Running the setup file shows a setup window, not the app. It installs CyberPad for your Windows account only, with no administrator prompt and no network access. You choose the folder; the default is `%LOCALAPPDATA%\Programs\CyberPad`. Your notes are stored separately, in `%LOCALAPPDATA%\CyberPad`, and setup does not touch them. A **Start CyberPad when setup finishes** box is ticked by default.

- **Folder rules.** The folder must be one of its own inside your own user folder (for example somewhere under `C:\Users\you`). Folders elsewhere, such as `C:\Tools` or another drive, can usually be changed by other accounts on the PC, so setup refuses them. It also refuses your profile, Desktop, Documents and Downloads folders themselves, the Startup and temp folders, a path with a `%` in it, a folder reached through a link, and the notes folder or any folder that contains it or is inside it. If the folder already has other files in it, setup uses a `CyberPad` subfolder and shows that path before installing.
- **What setup adds, and nothing else.**
  - The program files in the chosen folder, plus `Uninstall.exe` and `install.manifest` (the list of files setup wrote).
  - A Start menu shortcut, `%APPDATA%\Microsoft\Windows\Start Menu\Programs\CyberPad.lnk`.
  - Two registry keys under the current user: `HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall\CyberPad` (the entry under Settings, Apps, Installed apps) and `HKCU\Software\Classes\Applications\CyberPad.exe` (so CyberPad appears in Explorer's **Open with** list for `.md`, `.txt` and `.cpnote`; it is not made the default for anything).
- **Updating.** Running a setup file when CyberPad is already installed updates it in place, in the same folder. To move it, uninstall first. Setup never replaces a newer version with an older one: it says which version is installed and leaves it. The same version reinstalls as an update.
- **Running copy.** Setup never closes a running CyberPad. It asks you to close it and changes nothing.
- **No administrator.** Setup and uninstall refuse to run as administrator (for example through **Run as administrator**), and only one of them runs at a time.
- **Uninstalling.** Use Settings, Apps, Installed apps, or run `Uninstall.exe` in the install folder. It removes the files setup wrote (listed in install.manifest), Uninstall.exe, the manifest, folders left empty, the two registry keys, and the Start menu shortcut if it still points at this install. If a file cannot be deleted (for example because it is in use), the registry keys are still removed and install.manifest is rewritten to list the files that are left. If the install's folder no longer passes the folder rules, or its install.manifest is missing or damaged, uninstall deletes no file at all: it removes only its entry (and the Start menu shortcut, if that still points at this install) and tells you the files were left. Files in the folder that setup did not write are left, and then so is the folder. If CyberPad was already in the **Open with** list from the portable copy before you installed, uninstall puts that entry back instead of deleting it. Your notes are kept unless you tick **Also delete my notes and settings** and confirm a second question. A program cannot delete itself while it runs, so a copy of the uninstaller (CyberPad-Uninstall-<random>.exe, about 100 KB) is left in your temp folder; the next uninstall removes older copies.

The main app is unchanged: it makes no registry changes itself and has no code that installs or uninstalls.

**How it behaves**
- Only one copy runs at a time. Starting it again brings the open window forward, so two copies never write the same file.
- Notes are saved to disk as you type. Each save writes a temporary file and swaps it in, keeping the previous save as a backup, so a crash at any moment loses at most the last fraction of a second of typing and never corrupts your notes.
- If the web engine's page process dies, the window reloads from the last save. If that happens three times within a minute, it shows a message instead of looping. A page that is only busy (not responding for a while) is left alone, so work you have not saved yet is not thrown away.
- Closing the window waits up to 5 seconds for the last save (including any pending encryption), then exits. If that last save fails (for example, the disk is full or the folder is not writable), the app asks "CyberPad could not save your latest changes (to its notes or to a linked file). Close anyway?"; choose **No** to stay open and export a backup. If a linked file is still being written after 5 seconds (for example, on a slow network share), it asks "CyberPad is still saving to a linked file. Close anyway?" instead of closing.
- Minimizing locks encrypted notes, as the lock-when-hidden setting does in a browser.
- Exports and backups open the Windows Save dialog. They cannot be saved into the CyberPad data folder. Imports use the Open dialog or drag and drop, as before.
- Links in the preview open in your default browser only when you click them, and only `http`, `https`, and `mailto` links. The link in **Check for updates…** opens the same way.
- **About CyberPad** shows the version and the folder your notes are saved in. It shows the version of the page and, when it is not the same, the version of the desktop program around it: two different versions mean a mixed install, and installing CyberPad again brings them together.
- If the app cannot read its notes file at startup, it restores the previous save, keeps the unreadable file in the data folder, and tells you. If only the backup copy is damaged, it keeps the unreadable files aside and immediately writes your notes back as `notes.json`. If it cannot load your notes at all, saving is turned off for that session, so nothing gets overwritten.

**Your own files**

A note can be linked to a file you choose, of any type in the File types table above. The note stays in CyberPad too; the file is a second copy that CyberPad keeps in step.

- **Save as file** (Ctrl+Shift+S, or the palette) asks where to put a new file and links the note to it. The dialog offers the note's own type first (`.md` for a Markdown note, its language's extension for a script note, `.cpnote` for an encrypted note), then **All supported types**; the note follows the type you pick, and an encrypted note can only be saved as `.cpnote`. New files are UTF-8 without BOM, with LF line endings.
- **Save** (Ctrl+S) writes the note to its linked file now. Linked notes are also written as you type.
- **Open file** (Ctrl+O) opens a file as a note, linked to it, in the mode its extension gives. Opening a file that is already linked jumps to its note.
- **Open with:** if you used the installer, CyberPad is registered for **Open with** on `.txt`, `.md` and `.cpnote` files only; the other types open through **Open file**, the command line, or drag and drop. Right-click such a file in Explorer and choose **Open with**: CyberPad may be listed there directly or under **Choose another app** (which of the two lists Windows uses has not been confirmed on a real machine). With the portable zip, pick `CyberPad.exe` through **Choose another app** the first time. To make it the default, choose **Open with**, **Choose another app**, pick `CyberPad.exe` and tick **Always**. The app never makes registry changes itself; the installer registers CyberPad in the **Open with** list (the two keys above), and with the portable zip you add it by hand as described here. You can also run `CyberPad.exe "C:\path\file.md"`. A relative path is resolved against the folder you ran it from. If CyberPad is already running, the file opens in that window; if it cannot be reached within 3 seconds you get "CyberPad is already running but not responding." A file type that is not on the list is refused with "CyberPad cannot open that file type."
- **Formats:** CyberPad reads UTF-8 (with or without BOM) and UTF-16 with a BOM, keeps a file's CRLF line endings when you save it, and refuses anything else, or text containing a NUL, with "This file isn't UTF-8 or UTF-16 text." Files can be up to 4 MB on disk and at most 1,000,000 characters of text, whatever their type.
- **Encrypted notes** save as `.cpnote` only: a small JSON file holding the same encrypted envelope the note already uses, so it stays ciphertext on disk. Encrypting a note that is linked to any other type of file removes that link (the plain file is left alone, and you are told). A `.cpnote` file opens as an encrypted note and asks for its passphrase. A link cannot switch a note between an encrypted and a plain file: unlink it first.
- **Changed elsewhere:** CyberPad checks linked files when the window regains focus. If you have no unsaved changes and have not typed in the note for two seconds, the new version loads quietly; otherwise a bar offers **Keep mine**, **Use the file's version**, **View diff** (for plain-text linked files, showing CyberPad's text against the file on disk with **Use the file's version** inside the diff dialog), or **Save mine as a copy…**. A file edited while CyberPad was closed is reloaded on start if the note had no changes since it was last saved to that file; otherwise the bar asks.
- **Missing file:** the note shows "File not found" and keeps its text. You can Save as to a new file or unlink it. CyberPad never deletes your files and never recreates one on its own. If the file comes back unchanged, saving to it resumes on its own.
- A file can be linked to one note only ("That file is already linked to another note."). Duplicating a note drops the link, and backups never include it.

**Moving notes from the browser version**

The desktop app cannot read a browser's storage. In the browser version, export a backup (Command palette → **Export backup of all notes**, or **Export encrypted backup**), then import that file here. A new install's welcome note says the same.

**Your notes**

They live in `%LOCALAPPDATA%\CyberPad` (paste it into Explorer's address bar). That is the local profile, so roaming profiles do not sync it. Uninstalling keeps this folder unless you ask for it to be deleted.

| File | What it is |
| --- | --- |
| `notes.json` | all your notes |
| `notes.json.bak` | the previous good save |
| `notes.json.tmp` | a save in progress; it exists only for a moment, or after a save was cut off |
| `notes.unreadable-<time>.json`, `notes.unreadable-<time>.bak.json` | files the app could not read, kept instead of deleted |
| `links.json` | which note is linked to which file on disk (the page only ever sees file names) |
| `links.unreadable-<time>.json` | a links file the app could not read, kept instead of deleted |
| `window.json` | window size and position |
| `appearance.json` | the last theme, so the window starts in the right colours |
| `cyberpad.log`, `cyberpad.log.1` | diagnostics log: UTC time, message type, rejection reason or error type name, never note content. When it reaches 256 KB it becomes `cyberpad.log.1` (replacing the older one) and a new log starts, so the two stay around half a megabyte. |
| `WebView2\` | the web engine's own profile |

**Unencrypted notes are plain text in `notes.json`**, unless a master passphrase is set (see Encryption): then `notes.json` and `notes.json.bak` hold one encrypted envelope and no note text. Without one, anyone who can read your Windows profile or the disk can read them. Encrypt anything sensitive, and consider BitLocker for the disk. Encrypted notes are stored as ciphertext only.

## Where your data lives

**Browser version.** Notes are stored in your browser's `localStorage` on this device. Nothing ever leaves it: the Content Security Policy blocks all network connections. The theme name is also kept in `localStorage` under `cyberpad.theme`, so the page can start in the right colours.

- **Unencrypted notes are stored as plain text**, unless a master passphrase is set. Anyone with access to this browser profile can read them. Encrypt anything sensitive.
- With a master passphrase, a lock reloads the page and leaves one marker in `sessionStorage` (`cyberpad.skipBoot`), one of six fixed values: `1`, `clip`, `failed`, `unknown`, `clip failed`, `clip unknown`. It makes the next start skip the boot animation, finish clearing the clipboard (`clip`), and tell you that a change of the master passphrase did not go through or could not be confirmed while CyberPad was locking. It never holds anything of your notes and is removed when it is read. Anything else in that entry is ignored. Someone who can write to this page's `sessionStorage` could plant the value `clip`, which makes the next start clear the clipboard once and say so; nothing else follows from it.
- With a master passphrase, a tab closed in the fraction of a second between a keystroke and its encrypted save can lose that keystroke; the page saves when it is hidden and asks before closing while a save is running.
- When you open the app from `file://`, Chromium shares one storage area between all local HTML files. Serving it from `localhost`, as shown above, gives it a storage area of its own.
- Clearing site data deletes your notes, so export a backup now and then.
- Images are stored inside the notes they belong to, as Base64 text, in the same `localStorage` entry. The browser's quota for it is small (about 5 MB), so only a few pictures fit.

**Desktop app.** Notes are in `%LOCALAPPDATA%\CyberPad\notes.json` (details under [Desktop app](#desktop-app)). The app itself never sends them anywhere. Images are inside that file, in the notes they belong to; there is no separate image folder.

## Security notes

- Nothing is rendered as HTML. Markdown is parsed into a syntax tree and built with DOM text nodes, so `<script>` in a note shows up as text. Links are allowed only for `http`, `https`, and `mailto` URLs.
- Strict CSP: `default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'none'`, with no inline scripts or styles. Images may come from two places only (`img-src data: blob:`): a `data:` address, which the page icon in `index.html` is the one use of, and a `blob:` address, which can only be made by the page itself from data it already holds. No network address can match, and not even the page's own origin is allowed as an image source.
- **Images are treated as hostile files.** The type is decided by the first bytes (PNG and JPEG only; SVG is not accepted in any form), the file size is checked before the file is read, and the width and height are read from the header by CyberPad's own parser and checked before the browser decodes anything (a JPEG with two frame headers, or of a kind browsers do not decode, is refused). An added picture is then always re-encoded on a canvas and only the result is stored; so is every image of a plain note in an imported backup, and every image of an imported encrypted note the first time it is unlocked (until then it is not shown). The result's signature, size and dimensions are checked again. Whenever an address is made to show a stored picture, or it is exported, its bytes are checked in full once more: one whole still picture, no animated PNG, exactly one JPEG frame header in the whole file, and nothing after the end marker. So a notes file edited by hand cannot make CyberPad show or export an animation or bytes hidden behind a picture; what is not re-encoded is an image already in the saved notes when they are read at start. Nothing derived from an image is ever run or included. Stored images are validated field by field on load and on import (id, type from an allow-list of two, width and height, Base64, size, the signature of the stated type, 200 per note, 20 MB in all with the bin); a bad entry is dropped and the note stays.
- **No picture is ever fetched.** The Markdown parser accepts one image form only, `![description](cyberpad-image:<32 lower-case hex digits>)`, and the node it makes holds an id, never an address. `http`, `https`, `data:`, `blob:` and `file:` addresses in image syntax stay text. An `<img>` gets its source at one place in the code, which refuses anything but a `blob:` address, and the only `blob:` addresses made for images come from stored bytes that passed the checks above, typed `image/png` or `image/jpeg`. They are released when the note is left, when the picture is gone from it, when the note is deleted, and on every lock.
- **Images of an encrypted note are ciphertext at rest.** Each one is sealed with the note's key under its own associated-data label (`cyberpad:image:v1`) and stored as `{ id, cipher }`: type, dimensions and bytes are inside the ciphertext, and a ciphertext moved to another id is refused. What stays visible in the saved file is how many images an encrypted note has and the exact size in bytes of each one (it follows from the length of its ciphertext, which is how the 20 MB total is counted for a locked note), and whether the note still carries the mark of an import. There is no command that changes the passphrase of a single note; to change it, remove the encryption and encrypt again, which seals the images again too. If a `.cpnote` file sealed with another passphrase is read into its note, the note's stored pictures no longer open with the note's new key: they are not shown, the unlock says so, and the way out is to delete their lines, run **Remove unused images** and add the pictures again. The decrypted pictures live in memory only, next to the note's decrypted text, and go with it on every lock (`Alt+L`, the idle timer, a hidden window, a lock of the whole app, a `.cpnote` read in again); the larger view closes too. Encrypting a note seals its text and all its images or changes nothing; removing encryption needs every image to open, or changes nothing. A plain report never takes a picture from an encrypted note. With a master passphrase everything, images included, is inside the one encrypted file.
- **Images make saving heavier.** Every save writes the whole state, images included, as it always has; nothing is saved more often because of them. Measured with 20 MB of images (27 MB of text in plain notes): building the text takes a few hundredths of a second, and with a master passphrase encrypting it takes about half a second and on the order of 100 MB of memory for a moment, on every save. Encrypted notes store their images about a third larger (36 MB for 20 MB of images). An encrypted backup must stay under the 50 MB import limit, which 20 MB of images in encrypted notes nearly fills: the export says so when it does not fit, and a plain backup is the way out.
- The calculator uses its own bounded parser and never calls `eval` or `Function`.
- Stored data and imports are validated field by field. Note sizes, counts, and history depth are capped; bad records are dropped instead of being repaired.
- Imports must use an extension from the fixed file-type list, have no risky double extension, stay within the size limit, and decode as strict UTF-8 with no binary bytes.
- The secret scanner and IOC extractor use bounded regular expressions with capped result counts. Finding previews are masked, and secrets never go into storage outside the note itself, logs, or the URL.
- CSV exports prefix cells that start with `=`, `+`, `-`, `@`, tab, or carriage return, so a malicious indicator cannot run as a spreadsheet formula.
- CVSS vectors are checked against an allow-list of metrics and values. Unknown metrics, duplicates, bad values, missing base metrics, and vectors over 300 characters (400 for CVSS 4.0) are rejected with a specific message, never repaired. A CVSS 4.0 vector must also have its metrics in the order of the specification, and white space inside a vector is refused. CVSS 4.0 has no formula: the score comes from FIRST's lookup tables, which are data in the repository (`js/core/cvss4data.js`, BSD-2-Clause, see [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md)), so scoring needs no network access; the tables are frozen at load and a test pins their SHA-256.
- Reference links are built from fixed URL templates. The ID must match its full pattern (for example `CVE-` plus a 4-digit year and 4 to 7 digits), so note text cannot change the host or path. Links never nest inside other links.
- Encrypted backups use a different AES-GCM associated-data label from notes, so a backup ciphertext can never be opened as a note or the other way round. A file that claims to be an encrypted backup but fails validation is reported as damaged and never imported as text. After decryption, the contents go through the same field-by-field backup validation as a plain backup.
- **Master passphrase.** The stored state is sealed with AES-256-GCM under a key from PBKDF2-SHA256 (600,000 iterations, a random 16-byte salt per key, a random 12-byte IV per save) and its own associated-data label, `cyberpad:state:v1`. The key is a non-extractable `CryptoKey` held in one place in memory while unlocked; the passphrase is never stored or logged. The envelope is validated strictly before any key is derived: exactly seven own fields, the version, the KDF name, iterations between 100,000 and 5,000,000 (a hostile file cannot ask for billions), Base64 fields of the right length, and the size limit. A text that claims to be a vault and fails validation is unreadable and is kept aside, never read as notes; the decrypted text is validated field by field like any stored copy and is never logged or kept aside. Nothing in plain text is written while it is on: every save goes through one queue that encrypts first (one save at a time, the newest state wins), and a failed save never replaces the last good copy. After a reload lock nothing of the state is in the page, the window title, a message or the log; while the window is covered without a reload (a failed save) the state is cleared from the page's own data and screen, and when it cannot even be encrypted it stays in memory behind the covering screen. A browser tab that holds another key or plain text than what is stored stops saving and is cleared (checked on the browser's change notice and again before every write). A damaged encrypted file never leads to a plain copy being opened and saved without asking. The log lines of the page are a fixed label and an error name, never an error object.
- **What a master passphrase does not protect against.** Someone who can change files in your profile while CyberPad is closed can replace the encrypted file with a plain one; CyberPad then starts without asking, and the missing **Vault on** mark is the only sign (nothing stored next to the file could prevent it, since the same person could change that too). Malware running as you while CyberPad is unlocked. A weak passphrase: everything runs on your machine, so the only brake on guessing is the slow key derivation (the waiting time after wrong attempts is reset by reloading the page). Someone who can replace the file can also put an older encrypted copy back, or damage it so that the plain backup copy is offered: CyberPad asks before it uses that copy, but cannot tell an attack from a damaged disk. Memory that left the page: crash dumps and the Windows page file, as below.
- The subnet calculator rejects ambiguous input instead of guessing: no leading zeros in IPv4 octets (which some tools read as octal), no hex or short IPv4 forms, only contiguous netmasks, and no IPv6 zone IDs.
- MD5 is not offered: Web Crypto does not provide it and the app does not ship its own crypto. SHA-1 is offered only for matching against existing threat intel.
- Folder paths are validated strictly on load (rejected, never repaired): 1 to 5 segments joined by `/`, each 1 to 40 characters, at most 200 characters total, no `\`, control characters, surrogates, line separators, or invisible and text-direction characters, and at most 100 folders counting every level. This also refuses emoji built with a joiner (such as family or profession emoji) and the zero-width non-joiner some scripts use. They are stored in plain text, also for encrypted notes (covered by a master passphrase).
- The language of a script note is stored in plain text, like the folder name, also for encrypted notes. The script preview is built from text nodes and is cleared when a note locks.
- The wider file-type list is still a fixed allow-list, checked on both sides (the page and the host) with the same text and size rules. The host accepts nothing off the list, and a test keeps the two copies the same. CyberPad can now write script and web file types (such as `.bat`, `.ps1` and `.html`), but only to a path you choose in the Save dialog, and it never runs them. Relinking cannot switch a note between an encrypted and a plain file.
- The syntax colouring layer and the selection toolbar are built from text nodes, never from markup. The colouring layer holds note text, so it is emptied when a note locks, as is the line-number measuring element. Decoded output and flags are always shown as text and never interpreted. There is no user-supplied regular expression anywhere in the CTF tools: flag formats are plain prefixes. The decoders, the decoding search and the flag finder have limits on input size, output size and the number of steps, so hostile text cannot freeze the page.
- **Encrypted notes are never copied into a CTF report, and the report does not list their titles, only how many were left out.** A dialog that shows decoded text or flags from an encrypted note closes when the note locks, and copying from it clears the clipboard like copying from the note.
- `appearance.json` is read with a size cap and accepts only the five theme names; an unreadable file falls back to Neon. It holds a theme name and nothing else, as does `cyberpad.theme` in the browser (one of the seven setting names).
- **Custom theme colours.** The only other thing kept outside the saved state is `cyberpad.theme.custom`: the Custom theme's nine colours as one line. Colours are validated wherever they come from (the pickers, a pasted line, the stored state, that start-up copy) by one rule: exactly nine values, each `#` and six hex digits, upper case accepted and written in lower case, everything else refused and never repaired. The start-up script checks the line again to the same exact shape before using it and cannot throw; a test runs both checks on the same lines. The colours reach the page only as values of nine fixed custom properties set through the CSSOM (`style.setProperty` on the root element, in one function, from values that just passed the validator): no `style` attribute, no CSS text, no markup, and the CSP is unchanged. The desktop host gets no new message and no colour: for Custom it is told `light` or `dark`.
- The start-up theme script is an external file (`js/early-theme.js`) allowed by the existing CSP, so there is still no inline script.
- **Check for updates makes no request.** It is a link (`<a target="_blank" rel="noopener noreferrer">`) whose address is one constant in `js/core/about.js`; a test pins that the address is written nowhere else, that `js/app.js` holds no web address, and that no script uses `fetch`, `XMLHttpRequest`, `sendBeacon`, `WebSocket`, `EventSource` or `window.open`. The CSP still has `connect-src 'none'`. The version shown is three numbers read from the page's own script address and validated; the desktop host's version is validated the same way before it is shown.
- **Templates.** A template is validated wherever it comes from (the dialog, the stored state, a backup): name, description, text and count against fixed limits, each entry on its own, rejected and never repaired. Names are compared as strings only and never used as object keys. Placeholders are a single left-to-right replacement of five fixed tokens: nothing is evaluated, no regular expression is built from a template, and a value that was put in (a note title that reads `{{date}}`, say) is not looked at again. `{{title}}` is read only from a note that is open for editing, never from a locked one. Templates live in the saved state and nowhere else: not in `localStorage` on their own, not in a log, and messages name a template but never show its text. A lock of the whole app clears them from the page with the notes, and their dialogs close on any lock.
- **Math formulas.** The LaTeX reader (`js/core/mathtex.js`) is a single-pass, bounded parser (2,000 characters, nesting depth 20, 20,000 steps, 30 by 30 matrices) with no regular expression built from input, frozen prototype-less command tables checked by own property, and no macros, files, links, colours or HTML. The drawing code (`js/ui/mathml.js`) creates MathML elements only with `createElementNS` from a fixed allow-list of 20 tags and sets attributes from a fixed allow-list of 13 attributes with fixed values (plus `aria-label` on `<math>` as a plain attribute value); all other text goes into text nodes, with no markup strings, no `<annotation-xml>`, no `href`, no `style` and no external fonts. At most 500 formulas per note are drawn; anything unknown, malformed or over the limits is shown as its source in a code style with the reason set as its `title` property. With math formulas turned off, the Markdown parser produces no formula nodes at all.
- The credentials note is sealed before it joins the note list, and cancelling the passphrase prompt leaves nothing behind.
- **A pentest report that holds findings from encrypted notes is always encrypted.** Its text is built when the passphrase is submitted, is sealed before the note joins the list, and is never saved, kept in version history or logged in plain form. Locked notes are not read and their titles are not shown, only counted. If a note locks while the dialogs are open, they close and nothing is created. The engagement details are validated (type, length, an allow-list for the language, real dates in order) and refused, not repaired; severities are an allow-list and CVSS vectors go through the strict parser. Table cells are escaped so a finding title cannot break the table. Headings, code blocks and block quotes in a finding are read with the same rules as the preview and its headings are moved below the report's own, so the text of a finding cannot add a section to the report or hide what follows it. No regular expression is built from note text, and the number of notes, findings, field lengths, the characters scanned and the report size are capped.
- The PDF of an encrypted note is plain text once saved, and so are its pictures. A Markdown export of an encrypted note with pictures holds them unencrypted too; the dialog says so.
- The hex view checks a file's size before reading it (16 MB), keeps its bytes only while the dialog is open, and writes nothing of it to storage or to a log. Bytes reach the page only as hex digits and as printable ASCII (`0x20` to `0x7E`) in text nodes, and the file's name as text: no image, link, frame or other element is ever given the file, its bytes or an address made from them, so nothing in a file can be rendered or run. The type comes from a fixed table of signatures, the search is one bounded pass, the strings list and the page of rows are capped, and offsets, patterns, lengths and filters are checked and refused with a message, never repaired. The dialog closes on any lock. Strings become a note only when you ask, and that note is then stored like any other (encrypt it if the file was sensitive).
- The reference pane is built by the same renderer as the preview, from text nodes. A locked note in it shows a fixed sentence under the title "Encrypted note": its text is not read, and it is never unlocked from the pane. The text of an unlocked encrypted note leaves the pane the moment the note locks (`Alt+L`, the idle timer, a hidden window, a `.cpnote` reloaded from its file), and a lock of the whole app closes the pane. It is emptied while Zen mode hides it, and it is not part of the saved state. Copying from an encrypted note in the pane clears the clipboard afterwards, like copying from the editor; copying from a plain note in the pane, or from the hex view, does not, also while an encrypted note is open in the editor.
- **A note moved to the bin is not gone from storage.** It stays in the saved notes for about 30 days, and longer if CyberPad is not running or the clock looks wrong (see Organising): without a master passphrase a deleted plain note is readable on disk for that time (an encrypted note stays encrypted; with a master passphrase the bin is encrypted with everything else). **Delete forever**, in the delete dialog or in the bin, and **Empty the bin** remove a note from the saved notes at once; on the desktop the previous save is kept as `notes.json.bak` and still holds the note until the next save, as for every change. If notes are not being saved in this session, nothing is removed from storage, and CyberPad says so. After **Delete forever** in the delete dialog, Undo keeps the note only in memory for 10 seconds. The bin is checked field by field when it is read: an entry is kept only if its note is exactly what CyberPad writes (every field present and of the right type, nothing to cut or clean, no file link, no plain text next to ciphertext). Any other entry is dropped, not repaired; it stays in the stored copy until the next save. A note in the bin is never decrypted, and the bin is closed by any lock and cleared with the rest of the page.
- Unlocking backs off after repeated failures. Since everything runs client-side, the real protection is the slow PBKDF2 key derivation and a strong passphrase.

### Desktop app

- **Narrow host bridge.** The page can send only a fixed list of message types: load, save, quarantine, export, flushed, flushFailed, theme, workspace, openWorkspaceFile and the linked-file messages (save as, relink, open, write, read, check, unlink, reveal, prune). Each is checked for the exact origin (`https://cyberpad.example/`), a known `type`, exact field types, no extra fields, and size limits (64 Mi characters of note text, 4 Mi for a linked file, 120-character file names, link IDs of exactly 32 hex characters). Anything else is rejected and written to `cyberpad.log` by type and reason only; note content is never logged. The `theme` message carries only `neon`, `amber`, `terminal`, `light` or `dark`; with System chosen the page sends `light` or `dark`, never `system`, and sends again when the system setting changes; the colours are fixed in the host, and any other value is rejected. There is no message to read or write an arbitrary path or run a command. Export file names are reduced to a safe name with a forced extension, and the user picks the real path in the Save dialog. Workspace navigation uses opaque tokens for the current directory and its children. The host replaces those tokens on each listing.
- **Linked files.** The page only ever sees link IDs and file names; the host holds every path and accepts only the extensions on the fixed file-type list (also from the command line and the pipe), with `.cpnote` exactly when the note is encrypted. Writes go through a hidden temporary file in the target folder and a swap, and a file that changed since CyberPad last read it is not overwritten unless you choose to. "Open with" hands paths to a running window over a named pipe that only your own Windows account can open. It carries one path of at most 32,767 characters, which is checked again before use, and at most 20 pending opens are kept. At startup CyberPad switches its working directory to its own folder, so nothing is ever resolved against the folder of a file you opened.
- **Locked-down web view.** The app loads only from its own virtual host `cyberpad.example` (a reserved name that never resolves), keeping the strict CSP. Navigation anywhere else is cancelled, new windows are cancelled, and downloads are cancelled. Every permission request (camera, microphone, location, clipboard read, and so on) is denied. Dev tools and browser shortcut keys are off in release builds, password and form autofill are off, and SmartScreen reputation checks are off for the local page.
- **External links.** A clicked link opens in the default browser only if it is a well-formed `http`, `https`, or `mailto` URL. `file:`, `javascript:`, `ms-settings:`, UNC paths, and every other scheme are ignored.
- **Crash-safe storage.** Saves are atomic with a kept backup, and unreadable files are renamed, never deleted. The app and its host make no network requests and send no telemetry. The WebView2 runtime is Microsoft's own component and follows Microsoft's and Windows' settings for diagnostic data, which CyberPad does not control. The only runtime NuGet dependency is `Microsoft.Web.WebView2`; `Microsoft.NET.ILLink.Tasks` is a build-time package, and the published exe bundles the .NET runtime. Every build audits the NuGet packages in the lock files for known vulnerabilities, and fails if the audit finds any or cannot complete.
- **Installer.** Setup and uninstall run per user, with no administrator rights, no network access and no command shell (CyberPad.exe and the uninstaller's temp copy are started directly by full path). The chosen folder is validated before anything is written, and again when the files are copied (inside the user's own profile, not a shared, Startup, temp or system folder, not the notes folder, no link, no `%`). The payload is unpacked with every entry name checked to stay inside the install folder, and with limits of 2,000 files and 1 GB. Uninstall deletes only files listed in `install.manifest` (itself limited to 2,000 paths and 256 KB), each checked to be inside the install folder, and removes a folder only when it is empty; it never deletes an install folder recursively. The notes folder is a fixed path, checked not to be a link, and is deleted only after a second confirmation; links inside it are removed, not followed. Only the two registry keys named above are written, both under the current user. The setup file and the uninstaller are unsigned. Both programs load no library of their own from disk: the install logic is compiled into each exe, so a DLL placed beside the setup file is never used. Run the setup file from a folder that holds only files you put there: like every .NET Framework program, it reads a .config file with its own name from its folder.
- **Not covered:** the exe is unsigned, and the notes file is encrypted as a whole only when you set a master passphrase (see Encryption). WebView2 crash dumps under `%LOCALAPPDATA%\CyberPad\WebView2` and the Windows page file can contain memory from the unlocked page, including the text of unlocked encrypted notes and, with a master passphrase, of every note.

## Development

```powershell
npm test
```

The tests use Node's built-in test runner (Node 18+) and cover the calculator, Markdown parser, text tools, vault, store, security tools, CVSS scoring (3.x checked against reference scores; 4.0 checked against more than 2,500 vectors scored by FIRST's reference calculator, covering all 270 macro-vectors and every value of every metric, with the hash of the copied tables and the strict validation), the subnet calculator, the script-mode indentation and line-editing rules, the syntax-colouring tokenizer and bracket matching, the CTF helpers (codecs, decoding search, flag finder, templates, report), the pentest report (finding parser, severity allow-list, ordering, both languages, limits, the details check), the reference pane (its layout decisions, and static checks that every lock empties it), the hex view (rows, every file signature and near misses, text detection, pattern and offset parsing, the byte search, the strings list with its caps on a 16 MB buffer, hostile arguments, and static checks that the dialog is sensitive, reads only after the size check and gives no element a file as its source), the file-type table and the check that the page and the desktop host list the same file types, the `index.html` checks (the early-theme script, the exact Content-Security-Policy, no inline script or style attribute), images in notes (the two signatures and near misses, the whole-file checks against animated PNGs, a second JPEG frame header and data after the end marker, the PNG and JPEG header readers on truncated, lying, zero and huge sizes, 10 MB hostile buffers within a time bound, entry validation with every wrong field and prototype-polluting keys, reference scanning, the total accounting with the bin and what is dropped, the size of a sealed image from its ciphertext, the registry of blob addresses, the image form in the parser against every other image syntax, the image purpose of the vault, storage round trips with backups and the bin, and static checks that an `<img>` gets a source at one place and only a `blob:` one, that every lock path drops the decrypted images and releases the addresses, and that encrypting is all or nothing; the test images are built from bytes in the tests), and the master passphrase (the vault envelope and its strict validation, the choice between main and backup copy, a round trip through the real encryption, the save queue under adversarial interleavings, the all-or-nothing change of the key including saves that land but report failure, the decisions in `master.js` (which copy opens with which passphrase, the wait after wrong attempts, another tab, the size limit, the lock flag), and static checks on the page code: nothing secret in a log line, the unlock screen built from text, `Alt+L` before the dialog checks, the order of the lock path, every write to storage), including negative cases such as injection payloads, tampered ciphertext, bad imports, and prototype pollution.

```powershell
npm run test:page
```

This second test opens the real page in an installed Edge or Chrome (headless, with a temporary profile) and checks that it starts, renders what is typed without running it, saves, and reloads with no error in the console, no blocked or missing file and no request to another address. It uses Node's own modules only and downloads nothing. Set `CYBERPAD_BROWSER` to use a browser in another place.

**Continuous integration.** GitHub Actions (`.github/workflows/ci.yml`) runs four jobs on every pull request and every push to `main`: `npm test`; `dotnet test`, followed by a check that no `packages.lock.json` changed; the vulnerable package audit (`desktop/audit-packages.ps1`); and `npm run test:page`. The workflow has a read-only token and no secrets, and its actions are pinned to commit SHAs. It uses one exact .NET SDK version (`DOTNET_SDK` in the workflow), because the SDK decides the `Microsoft.NET.ILLink.Tasks` version in the lock files: raise the two together. It does not build the zip or the setup file; `desktop/build.ps1` does.

**Desktop app.** You need the .NET 8 SDK, Node 18+, and the .NET Framework 4.7.1 targeting pack (an optional Visual Studio Installer component, or Microsoft's standalone 4.7.1 Developer Pack) for the two small setup and uninstall programs, which run on the .NET Framework that is part of Windows 10 and 11. No extra package is used.

```powershell
dotnet test desktop/CyberPad.sln -c Release
powershell -ExecutionPolicy Bypass -File desktop/build.ps1
```

`desktop/build.ps1` stops at the first failing step. Its steps are:

1. `npm test`
2. `dotnet test`
3. vulnerable package audit (`desktop/audit-packages.ps1`): audits the .NET packages for known vulnerabilities and fails if it finds any
4. `dotnet publish`: a self-contained single-file build
5. `zip`: checks the publish output and writes `dist/CyberPad-win-x64-<version>.zip` (about 65 MB)
6. `build Uninstall.exe`
7. `build CyberPad-Setup.exe`: embeds the zip and `Uninstall.exe`
8. `check and copy the setup file`: fails if it is smaller than the zip or larger than 150 MB, if it does not contain exactly `payload.zip` and `Uninstall.exe`, or if either program references anything but .NET Framework assemblies (read from the files, without running them), then writes `dist/CyberPad-Setup-<version>.exe`

The version is written in `package.json`, in the three desktop projects (`CyberPad.Desktop`, `CyberPad.Setup`, `CyberPad.Uninstall`, plus the two `app.manifest` files) and as a `?v=<version>` tag on every script and stylesheet address in `index.html`. A test (`tests/asset-version.test.js`) fails if they differ, so raise them together. The tag is there so that a browser holding files of an older version fetches the new ones instead of mixing an old script or stylesheet with the new page; it changes nothing else, and the files are still loaded from the app's own folder only. `dist/` is not committed. The .NET tests include the installer and uninstaller logic.

Manual checks for the desktop app:
- Installer (do these on a PC where losing the install does not matter):
  - Run the setup file: the setup window appears, not the app.
  - Install to the default folder: CyberPad starts, is in the Start menu and under Installed apps, and appears under Open with for a `.md` file.
  - Choose your Documents folder: setup refuses. Choose a folder that already has files: setup offers a `CyberPad` subfolder.
  - Run the setup file again: it offers to update the existing install, and the folder cannot be changed.
  - With CyberPad running, run the setup file and choose Update: it asks you to close CyberPad and changes nothing.
  - Right-click the setup file and choose Run as administrator: it refuses.
  - Put a file of your own in the install folder, then uninstall from Settings: the program, shortcut and both entries are gone, your file and the folder remain, and your notes are still in `%LOCALAPPDATA%\CyberPad`.
  - Uninstall from Settings: the uninstall window comes to the front.
  - After uninstalling, a CyberPad-Uninstall-<random>.exe of about 100 KB is in your temp folder.
  - Uninstall with the box ticked and choose Keep notes at the second question: the notes are kept.
  - Back up your notes, uninstall with the box ticked: Enter and Esc at the second question keep the notes; Delete notes removes them.
- Kill the WebView render process (`msedgewebview2.exe`) in Task Manager: the window reloads with your notes intact.
- Kill `CyberPad.exe` while typing: the last save is intact on the next start.
- Hold `notes.json` open in PowerShell (`$f = [IO.File]::Open("$env:LOCALAPPDATA\CyberPad\notes.json", 'Open', 'ReadWrite', 'None')`), type something, and close the window: the app asks before closing without saving, and **No** keeps it open. Run `$f.Dispose()` afterwards.
- Minimize with an unlocked encrypted note: it is locked when you restore the window.
- Master passphrase:
  - Set a master passphrase, close and reopen: only the unlock screen shows, and the window title shows no note name.
  - Open `notes.json` and `notes.json.bak` in a text editor: both are an envelope (`"app":"cyberpad-vault"`), with no note text.
  - Wrong passphrase: refused, with a wait after several tries. Right passphrase: everything is back, including folders, history and settings.
  - Minimise with lock-when-hidden on: the unlock screen is there when you restore, without the boot animation. Leave it idle: same. Press `Alt+L` with a dialog open, and with the palette open: same.
  - With a note that has its own passphrase: after the master unlock it is still locked and asks for its own passphrase.
  - Change the passphrase, wait for "Master passphrase changed." (both saves done) and reopen with the new one; the old one is refused. If the message said the backup copy still opens with the old one, the old one opens that older copy and CyberPad asks what to do.
  - Remove the master passphrase: `notes.json` and `notes.json.bak` are plain JSON again.
  - Fill the disk or make the data folder read-only, then lock: the unlock screen shows "Your latest changes are not saved yet" and **Try again**; unlocking there brings the notes back, and nothing is lost after the disk has room again.
  - With a save failing, try to set, change and remove the master passphrase: each says that nothing changed, and the file on disk is as it was.
  - Browser, two tabs: set a master passphrase in one; the other shows "Your notes were changed in another tab. Reload this tab." and typing there changes nothing in storage. Do the same with change, remove and lock. Without any master passphrase the second tab only shows the warning message.
  - Desktop: with a master passphrase set, close CyberPad, damage `notes.json` (change `"v":1` to `"v":7`) and put a plain `notes.json.bak` next to it: CyberPad asks before it continues; **Close without changing anything** leaves both files as they were.
  - Desktop: after a change of passphrase, put back an older `notes.json.bak` sealed with the old passphrase and type the old one: "Opened the older copy; it may use the previous passphrase" appears and nothing is moved until you choose.
  - Desktop: cut the last 20 characters off an encrypted `notes.json`, with a plain `notes.json.bak` next to it: the same question appears as for any damaged encrypted file. Browser: do the same to the stored entry; CyberPad asks before it starts empty.
  - With lock-when-hidden on and a master passphrase, the palette says "Stop locking CyberPad when the window is hidden".
  - Lock while a note is linked to a file on a slow share: the lock waits at most 5 seconds for the file, then reloads.
  - "Open with" a `.md` file while the unlock screen shows: the file opens after the unlock.
  - The status bar shows **Vault on** only while a master passphrase is set, in every theme; the unlock screen has the colours of the last theme.
  - Copy from an unlocked encrypted note, switch to another app so CyberPad locks while hidden, and come back: the clipboard is cleared.
- CVSS 4.0:
  - Open the CVSS calculator, choose 4.0 and pick the base metrics for `CVSS:4.0/AV:N/AC:L/AT:N/PR:N/UI:N/VC:H/VI:H/VA:H/SC:H/SI:H/SA:H`: the score is 10.0 Critical, `CVSS-B`, as in FIRST's online calculator. Threat, Environmental and Supplemental are folded.
  - Choose 3.1 again: a fresh 3.1 vector appears, and the 4.0 one is not converted.
  - Put a 4.0 vector in a note: the preview shows the badge; clicking it opens the calculator on 4.0, and **Update in note** writes the changed vector back.
- Export note as PDF opens the print dialog, and Save as PDF gives a readable file with dark text on white.
  - A note with `==marked==` text: the PDF shows it on light yellow, also with "Background graphics" unticked, in every theme; nothing is underlined instead.
- Templates:
  - **Templates…**, **New template**: a name such as `Recon`, `a`, `date` or one already used is refused with the reason, and so is text over 20,000 characters; `recon` with two lines of text and `{{cursor}}` in the first saves.
  - In a Markdown note type `/re`: the list shows `/recon` after the built-in ones, marked "yours"; Enter inserts it on a line of its own with the cursor where `{{cursor}}` was, and `{{date}}`, `{{time}}`, `{{utc}}` and `{{title}}` replaced. `{{other}}` stays as written.
  - **Template: recon** in the palette inserts it too; `Ctrl+Z` takes the insert back in one step.
  - Select part of a note, **Save this note as a template**: the form holds the selection. On an encrypted note it warns that the template is not under the note's passphrase.
  - Export a backup, delete a template, import the backup: the template is back; importing again says it was skipped.
  - With a master passphrase: lock while the Templates dialog is open. The dialog is gone, and after unlocking the templates are there again.
  - With 30 templates **New template** and **Save this note as a template** are off.
- Custom theme:
  - **Custom theme…**: move a picker and the app behind the dialog changes at once; type `#FFAA00` in a field and it is taken as `#ffaa00`; `#abc` or `red` marks the field and **Save and use** refuses. **Cancel** puts the old colours back.
  - Make the text nearly the background colour: the warning names "Text" with its ratio, and saving still works.
  - **Copy** the line, change some colours, paste the line back and **Use pasted line**: the colours return. A line with a space in front or a tenth colour is refused with a message.
  - Save a theme with a light background: scroll bars and form controls are light, the CRT effect is faint scanlines only, and in the desktop app the title bar is Light's. With a dark background: dark controls, and Dark's title bar.
  - Reload (or restart the desktop app): the page starts in the custom colours with no flash of another theme, also on the unlock screen of a master passphrase.
  - Choose Neon, then **Custom** again in the menu: the saved colours come back without the editor opening.
  - **Export note as PDF** with a Custom theme: dark text on white, as with every theme.
  - In the browser's storage, set `cyberpad.theme.custom` to random text and reload: the page starts in Neon colours without an error, then shows the saved theme once the notes are read.
- Math formulas:
  - Write `$e^{i\pi} + 1 = 0$`, a `$$` block with `\frac{-b \pm \sqrt{b^2 - 4ac}}{2a}`, a `pmatrix`, and a fenced `math` block: all render as MathML in the preview, in the reference pane and in **Export note as PDF**.
  - Write `$5 and $10`, `$HOME:$PATH`, `\$x\$` and `` `$x$` ``: none becomes a formula.
  - Write `$\unknown$` and `$\href{https://example.com}{x}$`: both stay as code-styled source with a tooltip naming the unknown or refused command, and the rest of the note still renders.
  - Type `/math` (or run **Insert formula**): inserts `$$` lines with the cursor between them; typing `->` inside a formula does not turn into `→`.
  - Run **Turn off math formulas** in Settings: both the preview and the reference pane show the formula source as plain text; turning it back on draws them again.
- Version and updates:
  - The status bar ends with `v<version>`; clicking it opens About, in the browser and in the desktop app. In Zen mode it is hidden with the bar.
  - With a master passphrase set, lock: the unlock screen shows `CyberPad v<version>` in small print and nothing else new.
  - **Check for updates…**: the dialog shows the installed version; the link opens the releases page in a new tab (browser) or in the default browser (desktop app). With the browser's network panel open, CyberPad itself requests nothing.
- Nested folders as a tree:
  - Move a note into a nested path such as `Acme/Web/Findings`, close the app and reopen it: the tree, branch lines, recursive counts and open/closed state per folder are kept.
  - Navigate the sidebar tree from the keyboard: `Up`/`Down`, `Right` (open / first child), `Left` (close / parent), `Home`/`End`, `Enter` (toggle folder / open note), `Delete` (deletes focused note only, not folders).
  - Run **New subfolder here…**, **Rename folder…** (including merging onto an existing sibling after confirmation) and **Move folder…** (moving into another folder or top level, and refusing a move into itself or a descendant).
  - Search or filter by `#tag`: the list flattens and shows each note's full folder path (`Acme/Web/Findings`).
  - Drag a note onto a folder row and below the tree: it moves, folders themselves cannot be dragged, and the import drop zone does not appear.
  - In a parent folder with findings/challenges in subfolders, run **Build pentest report from this folder…** (toggling **Include subfolders** updates the count live) and **Build CTF report from this folder** (includes subfolders).
- Delete a linked note and undo: the note returns still linked. Delete it again and wait: the file is still on disk.
- The bin:
  - Delete a note with **Move to bin**, close and reopen CyberPad, restore it from **Open the bin…**: text, folder and history are back.
  - **Delete forever**: the note is not in the bin and, after the next save, not in `notes.json`.
  - An encrypted note in the bin shows as "Encrypted note" and comes back locked, also when it was unlocked when you deleted it.
  - Export a backup: the bin's notes are not in it.
  - With a master passphrase and the bin open, press `Alt+L`: the bin closes; after the unlock the deleted notes are still in it.
  - **Empty the bin** names the count, and Cancel brings the bin back.
  - **Delete forever** on a row asks first; Enter and Esc keep the note, and the bin comes back with the focus on that row.
  - Set the system clock two days back, or forty days forward, and start CyberPad: every note is still in the bin. Put the clock right again.
  - Delete the only note with **Move to bin**, then restore it from the bin: the empty note that took its place is gone.
- Delete a linked note, then open its file with Ctrl+O within 10 seconds: the deleted note comes back and no second note is created.
- Drag a note onto a folder header and onto the area below the folders: it moves, and the import drop zone does not appear.
- Type -> in a note and in a fenced code block: only the first becomes an arrow.
- Click an NVD link in the preview: it opens in the default browser.
- Start `CyberPad.exe` a second time: the first window comes to the front.
- With the CRT effect off, the Windows title bar is the same colour as the app's bar in each theme and changes when the theme changes. With CRT on it is the same base colour without the scanlines.
- Choose System, then switch Windows between light and dark mode: the app and its title bar follow.
- Choose Light: the title bar is light with dark text, and the CRT switch gives faint scanlines only.
- With Light chosen, close and reopen the app: the window and title bar are light from the first moment.
- Replace appearance.json in the data folder with random text and start the app: it starts in Neon colours without a message.
- In a Python script note, Tab, Shift+Tab and Enter after a colon indent by four spaces, and a long line scrolls sideways.
- With line numbers on, the numbers line up with the lines while scrolling, and disappear when an encrypted note locks.
- Text width and ruler:
  - With the default (Normal, ruler off) the Write and Read layouts look exactly as they did before this setting existed.
  - On a wide window, in the Write layout, choose Wide, Extra wide and Full width from the palette: the editor's column widens each time. In the Read layout the preview does. In the Split layout neither pane changes, and the message says the divider sets the widths there.
  - In the Write layout, show the ruler, drag the handle and release: the text follows while dragging, and the width is still there after a restart. Press `Esc` during a drag: the old width comes back. Double-click the handle: Normal.
  - The ruler's numbers stand at the same columns as the text below (type a line of 40 characters: it ends under 40).
  - With line numbers on every note and a Python note: numbers, colours and text stay aligned at every width, with the ruler shown and hidden.
  - `Tab` to the handle and use the arrow keys, `Page Up`, `Page Down`, `Home` and `End`; a screen reader says "Text width", then "N characters" or "Full width".
  - The ruler is gone in Zen mode, in the Read layout, on a narrow window and in the print preview; with a master passphrase, it does not respond after `Alt+L`.
  - In the Split layout, in a script note and with line numbers on: the strip shows without a handle, and `Tab` does not stop on it.
- Split divider:
  - In the Split layout with equal halves the two panes are as wide as before; on a wide window the preview's text now runs across its whole half.
  - Drag the line between the panes: both follow while dragging, it stops at 20% and 80%, and the share is still there after a restart. Press `Esc` during a drag: the old share comes back. Double-click: equal halves.
  - The editor's scroll bar can still be dragged next to the divider, and text in the preview can be selected from its first character.
  - `Tab` to the divider and use `←`, `→`, `Page Up`, `Page Down`, `Home` and `End`; a screen reader says "Divider between the editor and the preview", then for example "Editor 60%, preview 40%".
  - With a share other than 50 the palette lists **Reset the split divider (now 60 / 40)** with the current numbers; at 50 it does not.
  - Open a note beside (`Alt+O`): the same divider stands between the editor and the reference note.
  - With line numbers and a Python note: numbers, colours, the ruler's strip and the text stay aligned while the divider moves.
  - The divider is gone in the Write and Read layouts, in Zen mode (equal halves), on a narrow window and in the print preview; with a master passphrase, it does not respond after `Alt+L`.
- Open a .py, a .log and a .json file with Open file: each opens in the right mode. Try a .exe and a file with no extension: both are refused with "CyberPad cannot open that file type."
- The Open dialog's "All supported types" filter lists files of every type, including the last ones in the list (.rst, .gitignore).
- Save a Python note as file: the dialog proposes .py. Type a name ending in .txt instead: the note is saved as .txt and becomes a Markdown note. Type a name ending in .exe: it is refused and nothing is written.
- Type a name with a less common listed extension, such as rules.yar, with another type selected in the dialog: the file is saved as rules.yar, not rules.yar.md.
- In a Python note the code is coloured and stays aligned with the text while typing and scrolling; lock an encrypted script note and the colours and text are gone.
- Select text in a Markdown note: the toolbar appears; Alt+F10 moves focus to it.
- Build a CTF report in a folder that contains an encrypted note: the report says one encrypted note was left out and shows none of its text or title.
- Pentest report:
  - In a folder with two plain notes holding three findings, run **Build pentest report from this folder…**: the report lists them by severity with IDs.
  - With one unlocked encrypted note that holds a finding: the tick box is on and cannot be changed, a passphrase is asked, and the report is an encrypted note. Cancel the passphrase: no note is created.
  - With one locked note: the dialog and the report say one note was left out, with no title.
  - With an unlocked encrypted note in the folder and the details dialog or the passphrase dialog open, lock the notes (Alt+L, or minimise the window): the dialog closes, no note is created, and a message says that some notes locked.
  - Choose Italian: headings and severity names are Italian, the findings' own text is unchanged, and the next time the dialog opens Italian is selected.
  - Type a start date after the end date, and paste a name with an invisible character: each is refused with a message under its field.
  - Export the report as PDF: readable, tables intact.
- Hex view (**View a file as hex…**):
  - Open a PNG and an `.exe`: type, hash and first bytes are right; the page buttons and **Go to offset** work.
  - Find `50 4b 03 04` (hex bytes) in a `.docx`: the first match is at offset 0.
  - Strings on an executable lists readable strings; clicking one jumps to its bytes.
  - A 20 MB file is refused, with the 16 MB limit named.
  - Drop two files at once, then a folder: the first file is shown with a line saying so; the folder gets a message and nothing is imported.
  - Find a pattern that lies across offset 4096 (0x1000): it is marked at the end of the first page and at the top of the second.
  - Both ways of giving a file work in the desktop app: **Choose a file…** opens the Windows file dialog, and a file dropped on the window while the dialog is open shows in the hex view and does not become a note.
  - With an encrypted note unlocked, lock (`Alt+L`) while the hex view is open: the dialog closes.
- Nmap import:
  - Drop a scan saved with `nmap -oX` on the window: the dialog shows the numbers, and the note has the table and the script output. **Import Nmap scan…** does the same with a file dialog.
  - Turn on **Encrypt the note**: only the ciphertext is in the saved data. With another encrypted note unlocked, lock (`Alt+L`) while either dialog is open: it closes and no note is created.
  - An ordinary `.xml` file still becomes an XML note, and one over 2 MB is refused.
- Images in notes (none of this can be tested without a browser: decoding, the canvas and blob addresses do not exist in Node):
  - Paste a screenshot into a Markdown note: it shows in the preview; close and reopen the app: still there. Drop a PNG on the editor and use **Insert image…**: the same.
  - Encrypt the note and look at `notes.json`: no `data` field in plain form for that note, only `{ id, cipher }`; lock it: the picture disappears from the preview and from the reference pane; unlock: it is back.
  - A JPEG photo with location data: add it, export the note as Markdown, save the embedded picture and check that it has no EXIF data.
  - Try an SVG, a GIF renamed to `.png`, a 12 MB PNG and a 10,000-pixel-wide PNG: each is refused with its reason. Try a script note: the message says images are for Markdown notes.
  - Click a picture: the larger view opens; lock (`Alt+L`) with it open: it closes.
  - Build a pentest report from a finding with a screenshot: the report shows it, and the PDF too (**Export note as PDF**, also from Write layout).
  - Delete the reference line of a picture, restart: a message says one unused image was removed and it is gone from `notes.json`; **Remove unused images** does the same at once.
  - Cut a picture's line from one note and paste it into another: the picture shows there, a message says it was copied, and after a restart both notes are as they were.
  - Export a backup, add bytes to the end of an embedded PNG in the file (or put in a photo with EXIF by hand), import it: the import says the pictures were re-encoded, and the note's exported Markdown holds a clean picture. Do the same with an encrypted note: its pictures show only after the first unlock.
  - A large, noisy PNG screenshot (over 2 MB after scaling) is added as JPEG, and the message says so.
  - Add pictures until about 20 MB: typing stays usable and "Saved" comes back; with a master passphrase as well.
  - In the WebView2 developer tools, the console shows no Content-Security-Policy error for the pictures, and no request leaves the page.
- Reference pane:
  - Open a note beside another (`Alt+O`), type in the editor: the reference stays; **Swap** exchanges them; the Write / Split / Read buttons are off and say why.
  - Lock an encrypted reference note (`Alt+L`): its text disappears from the pane.
  - Delete the reference note: the pane closes and the earlier layout is back.
  - On a narrow window the pane opens over the editor.
  - `F6` moves between the editor and the pane; Zen mode hides the pane; printing shows the edited note only.
  - On a narrow window, with the pane open: press `F6`, open **Change…** and press `Esc`, then type: nothing reaches the hidden editor.
  - Click a CVSS badge in the pane: the calculator has **Close** and **Copy** only.
  - With an encrypted note in the editor and a plain note in the pane, copy a code block from the pane: the message is "Copied to the clipboard."
- Minimise, maximise, close, drag, snap and the title bar's system menu still work.
- Linked files (use a scratch folder):
  - Save a note as `.md`, edit it, and see the file change on disk.
  - Edit the file in Notepad, then switch back to CyberPad: you get a quiet reload, or the conflict bar if you had typed.
  - Close CyberPad, edit a linked file in Notepad, and start CyberPad: the note reloads quietly with "Reloaded <name> from disk." Do it again after typing in the note and closing while the file is read-only: the conflict bar asks instead.
  - Delete the file: the note shows "File not found".
  - Open a CRLF file and a UTF-16 file, save without edits, and confirm the bytes are identical (`Get-FileHash` before and after).
  - Edit a file that has mixed line endings elsewhere: **Use the file's version** loads it and the bar goes away; the file is not rewritten until you edit the note.
  - "Open with" while CyberPad is running: the file opens in the running window, which comes forward. Try an `.exe` and a second argument too: both are refused.
  - Encrypt a linked `.txt` note: the link is removed and the notice appears. If unlinking fails, the encrypt dialog closes without encrypting.
  - Make a linked file read-only, change the note and close the window: the close prompt appears. Do the same with a file in conflict.
  - Link a note to a file on a slow or unreachable network share (or pause the share), type, and close the window within a second: after 5 seconds "CyberPad is still saving to a linked file. Close anyway?" appears. **No** keeps the window open (closing again asks the page again); **Yes** closes.
  - Switch to another app and back, and close a native dialog: both trigger the file check (WebView2 focus).
  - Save as / Open dialogs: filters, `.md` as the default extension and the starting folder.
  - Ctrl+O, Ctrl+S and Ctrl+Shift+S work from the editor.
  - **Show file in folder** opens Explorer with the file selected.
  - The file status and the conflict bar fit in every theme and at narrow widths, and the toast buttons can be reached with the keyboard.

```
index.html          app shell and CSP
css/style.css       themes and layout
js/core/            pure logic, also loaded by Node tests
  about.js          the version (from the script address) and the one address of the releases page
  templates.js      your own templates: validation, limits, placeholders, merging a backup's templates
  theme.js          the Custom theme: colour validation, the share line, WCAG luminance and contrast
  folders.js        nested folder paths: validation, limits, rename/move planning, tree building and keyboard navigation
  calc.js           safe expression evaluator
  markdown.js       Markdown to syntax tree (including callouts and footnotes), URL allow-list
  mathtex.js        bounded LaTeX math reader (text to plain formula tree)
  texttools.js      stats, tags, links, transforms, slash commands, fuzzy match, palette sections, selection formatting
  find.js           find and replace: patterns, the check for slow ones, matches and replacements
  tables.js         Markdown pipe-table detection, formatting, row/column edits, and RFC 4180 CSV/TSV conversion
  nav.js            [[wiki-link]] autocomplete trigger/ranking/replacement and bounded session-only Back/Forward note history
  vault.js          PBKDF2 + AES-GCM via Web Crypto
  images.js         images in notes: signatures, PNG and JPEG header readers, limits, entry validation, references, accounting, the blob address registry
  redact.js         screenshot redaction: box normalization/clamping and irreversible blackout/pixelate RGBA pixel engine
  store.js          data model, validation, backup and import checks, the file-type table, the vault envelope
  savequeue.js      one save at a time (encrypt, then write), and the all-or-nothing change of the master key
  master.js         master passphrase decisions: which copy opens, backoff, another tab, the result of a change, the lock flag
  secops.js         IOC extraction, defang, secret scanning, decoders, hashing
  cvss.js           CVSS 3.0/3.1 parsing and scoring, and the shared entry point for every version
  cvss4.js          CVSS 4.0 parsing and scoring
  cvss4data.js      CVSS 4.0 score tables from FIRST's reference calculator (data only, BSD-2-Clause)
  pentest.js        pentest report: finding parser, severity, details check and report builder
  netcalc.js        IPv4/IPv6 subnet calculator
  nmap.js           Nmap XML import: bounded reader for hostile files, summary, Markdown note
  refpane.js        reference pane decisions: layout, swap, what a delete leaves
  hexview.js        hex view: rows, file signatures, byte search, strings, offsets
  diff.js           bounded line-based Myers diff, inline word highlights, hunks and deterministic fallback
  codeedit.js       script-mode languages, indentation rules, comment toggle and line moves
  highlight.js      syntax-colouring tokenizer and bracket matching
  ctf.js            CTF codecs, decoding search, flag finder, templates and report
js/ui/              DOM helpers: diff view (diffview.js), screenshot redaction (redact.js), Nmap import form (nmap.js), MathML builder (mathml.js), renderer, caret position, sound
js/early-theme.js   applies the last theme (and a Custom theme's colours) before first paint
js/platform.js      storage and file adapter (browser or desktop host)
js/app.js           application controller
tests/              node:test suites (tests/fixtures holds the CVSS 4.0 reference scores and the builder of the test images)
desktop/            Windows host (WinForms + WebView2), its xUnit tests, build.ps1
  CyberPad.Install/   installer and uninstaller logic (folder rules, unpacking, manifest, registry, shortcut)
  CyberPad.Setup/     the setup window, built into CyberPad-Setup-<version>.exe
  CyberPad.Uninstall/ the uninstall window, built into Uninstall.exe
  Shared/             code shared by the two windows (the check that refuses to run as administrator and the single-instance guard, plus common UI helpers)
```

## License

MIT. See [LICENSE](LICENSE). The CVSS 4.0 score tables in `js/core/cvss4data.js` are copied from FIRST's reference calculator under the BSD 2-Clause licence; see [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).
