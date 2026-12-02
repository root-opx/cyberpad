# Images in notes: design

Date: 2026-12-01. Status: approved as part of "develop every point". The user chose: images stored inside the
notes file, and one added Content Security Policy rule, `img-src blob:`. After the security review the image
policy was tightened to `img-src data: blob:` (see below), and the points marked "Review" were added.

## Goal

Evidence screenshots in findings and write-ups: paste or drop a picture into a Markdown note, see it in the
preview, the reference pane, the PDF and the pentest report. Images are covered by the same protection as the
note they belong to.

## Adding an image

- **Paste** an image from the clipboard into the editor of a Markdown note, **drop** an image file on the editor,
  or use **Insert image…** (palette, Insert section; the page's own file chooser). Only when the note is editable
  and is a Markdown note; in a script note a message says images are for Markdown notes.
- Accepted input: PNG and JPEG only, recognised by their first bytes (never by name or by the type the browser
  reports), at most 10 MB as a file. Before anything is decoded, the width and height are read from the file's
  header by CyberPad's own small parser; an image over 8,192 pixels on a side or over 40 megapixels is refused.
- Every image is **re-encoded**: decoded by the browser, drawn on a canvas, scaled down so its longer side is at
  most 2,560 pixels, and saved again as PNG (if it came as PNG) or JPEG at quality 0.85 (if it came as JPEG). The
  original bytes are never stored, so metadata (EXIF, location, comments, anything appended to the file) is gone.
  Review: a PNG whose result is over 2 MB is encoded once more as JPEG at quality 0.85 (on white) under the same
  limits, and the message says so.
- Review: what is and is not re-encoded. Re-encoded: every added image; every image of a plain note in an imported
  backup (sequentially, at most 2,000 per backup, a failure drops that image and is counted in the import
  message); every image of an imported encrypted note, the first time the note is unlocked (the note carries a
  validated boolean `imagesPending` until then, and none of its images is shown, exported or copied). Not
  re-encoded: images already in the stored state when it is read at start. For those, and for everything else,
  the full check before an image is shown or exported refuses an animated PNG, a JPEG with a second frame header
  anywhere in the file, and any data after the end marker.
- Limits after re-encoding: 2 MB per image (a larger result is refused with a hint to crop or scale it), 200
  images per note, and 20 MB of images in total across all notes and the bin. In the browser version the storage
  quota (about 5 MB) is reached long before that; the existing "storage is full" message covers it, and the
  README says images are practical mainly in the desktop app.
- The editor gets `![image](cyberpad-image:<id>)` at the cursor, on its own line. `<id>` is 32 random hex
  characters. The text in the brackets is the description (alt text) and can be edited.

## Showing an image

- The Markdown parser gains one inline form: `![alt](cyberpad-image:<id>)` with exactly that scheme and a
  32-hex-character id. Any other image syntax, including `http`, `https`, `data:` and `file:` addresses, stays
  what it is today: plain text. CyberPad never loads a picture from anywhere but its own notes.
- The renderer looks the id up in the note being shown. Found: an `<img>` whose source is a `blob:` address the
  page makes from the stored bytes, with the stored type (`image/png` or `image/jpeg`, from an allow-list), the
  description as alternative text, and the stored width and height. Not found, or the note is locked: a text
  placeholder "[image not available]".
- Blob addresses are made on demand, reused while the note is on screen and released when the note is left,
  locked, deleted or re-rendered without the image. The master-passphrase wipe releases all of them.
- Clicking an image opens it larger in a dialog (the same blob, fitted to the window), with the description and
  **Copy description**. The dialog is closed by any lock.
- **Content Security Policy**: `img-src blob:` is added, and nothing else changes. Review: `'self'` was used by
  nothing and is removed; the directive is now `img-src data: blob:` (`data:` only for the page icon).
  Originally: `blob:` addresses can only be
  made by the page itself from data it already holds; no network address can match. The `index.html` test that
  pins the exact policy is updated to the new exact text.

## Storing

- An image belongs to one note. A note gains an optional `images` list of
  `{ id, mime, w, h, data }` (`data` is Base64 of the re-encoded bytes).
- **Encrypted notes**: each image is sealed with the note's own key and a new purpose label
  (`cyberpad:image:v1`), and stored as `{ id, cipher }`; type, size and bytes are all inside the ciphertext. So
  an image of an encrypted note is ciphertext at rest exactly like its text. Encrypting a note seals its images;
  decrypting opens them; a locked note's images are not available. (There is no per-note change-passphrase
  command in CyberPad, so nothing re-seals on a change: removing the encryption and encrypting again does.) The
  number of images of an encrypted note and the exact size of each (from the length of its ciphertext) are
  visible in the saved file, as is the import mark `imagesPending`; type, dimensions and bytes are not.
- With a master passphrase the whole state, images included, is inside the one encrypted blob.
- An image is kept while the note's text or any of its history snapshots refers to it. Unreferenced images are
  removed when the app starts (never while you are editing, so undo works) and by **Remove unused images**
  (palette, Note section), which says how many it removed.
  Review: the start-up removal covers plain notes only (encrypted notes are locked at start); both removals say
  their count; an image is never removed while the text or history of any other readable note mentions its id;
  and a reference pasted into another Markdown note copies the picture there (refused, and said, from an
  encrypted note into a plain one).
- Validation on load, field by field: id pattern, type allow-list, width and height as integers within the
  limits, Base64 of the right alphabet and within the size limit, the bytes starting with the signature of the
  stated type, at most 200 per note, the total within 20 MB (images past the total are dropped, newest notes
  first kept). A bad image entry is dropped; the note stays.
- Duplicating a note copies its images. The bin keeps a note's images with it. Version history keeps text only;
  the images it refers to are kept as described above.

## Other features

- **Backups** (plain and encrypted) include images; import validates them the same way, and then re-encodes
  them (Review: see "what is and is not re-encoded" above).
- **Export note as Markdown** (and **Export note as file**) writes each image inline as a `data:` address, so the
  file is self-contained; the export dialog says the file will be larger. The PDF and print show the images.
- **Linked files**: the file on disk gets the note's text only, with the `cyberpad-image:` references as written;
  the pictures themselves stay in CyberPad. The first time an image is added to a linked note, a message says so.
- **Pentest report and CTF report**: images referred to by the copied text are copied into the report note, within
  the limits; images that do not fit are left out and counted in the report's closing lines. The rule that an
  encrypted source forces an encrypted report already covers their images.
- **Reference pane**: shows images like the preview.
- Search, tags, the secret scanner, the IOC extractor and the flag finder do not look inside images.

## Code

- New `js/core/images.js` (pure, tested): signatures, the PNG and JPEG header readers for width and height,
  limits, id creation and pattern, entry validation, reference scanning in text and history, total-size
  accounting, the choice of what to drop.
- `js/core/markdown.js`: the one inline form. `js/ui/render.js`: the `<img>` element, with `src` and `alt` set as
  DOM properties (the `h()` helper's attribute allow-list is not widened; the reason is commented at the one
  place it happens).
- `js/core/vault.js`: the `image` purpose label. `js/core/store.js`: notes carry `images`; validation; backup.
- `js/app.js`: paste, drop, insert, re-encode on a canvas, blob address cache and release, encrypt/decrypt/change
  passphrase for images, duplicate, reports, export, the larger view, the unused-images command.
- `index.html`: the policy line and one script tag. No change under `desktop/`, to the bridge, to `SAFE_ATTR` or
  to dependencies.

## Security review points

- Uploads are treated as hostile: type by signature, size and dimension limits before decoding, re-encoding
  always, original bytes never stored, random server-side-style names (ids), nothing derived from an image is
  ever executed or included.
- The only place image bytes reach the page is an `<img>` with a `blob:` source of type PNG or JPEG. SVG is not
  accepted in any form.
- Encrypted notes: no image byte, type or size in plain form at rest; blob addresses released on lock.
- No picture is ever fetched from a network or file address; the parser accepts only the internal scheme.
- Resource limits: per file, per image, per note, in total; dimension limits against decompression bombs.

## Tests

- `tests/images.test.js`: signatures and near misses, header parsing (truncated, lying, huge dimensions, zero),
  entry validation negative cases (wrong type, bad Base64, signature not matching the stated type, oversize,
  prototype-polluting keys), reference scanning, total accounting and what is dropped, 10 MB hostile buffers
  within a time bound.
- `tests/markdown.test.js`: the internal form parses to an image node; `http`, `https`, `data:`, `file:`,
  `javascript:` and malformed ids stay text; nested and adversarial brackets.
- `tests/vault.test.js`: the image purpose is separate from note, backup and state.
- `tests/store.test.js`: notes with images round trip; backups; the bin; old states without the field.
- `tests/index-html.test.js`: the exact new policy; still no inline script or style.
- Static: every lock path releases the blob addresses; no element gets a `data:` or network source.

## Manual checks

- Paste a screenshot into a note: it shows in the preview; reopen the app: still there.
- Encrypt the note, look at `notes.json`: no `data` field in plain form for that note, only ciphertext; lock it:
  the picture disappears from the preview.
- A JPEG photo with location data: after adding it, export the note as Markdown, save the embedded picture and
  check that it has no EXIF data.
- Try an SVG, a GIF renamed to `.png`, a 12 MB PNG and a 10,000-pixel-wide PNG: each is refused with its reason.
- Build a pentest report from a finding with a screenshot: the report shows it, and the PDF too.
