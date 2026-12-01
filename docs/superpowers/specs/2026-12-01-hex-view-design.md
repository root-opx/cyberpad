# Hex view for any file: design

Date: 2026-12-01. Status: approved as part of "develop every point" (decisions below taken by the assistant).

## Goal

CyberPad refuses every file that is not text. For CTF forensics and reversing, and for a quick look at a suspicious
file, a read-only view of the bytes, the strings in them and the file type is enough. The file is only looked at:
it is never stored, never run and never rendered.

## Behaviour

- **View a file as hex…** (palette, Tools section and CTF section) opens a dialog with **Choose a file…** and a
  drop area. Any file is accepted, up to 16 MB; a larger one is refused with a message that names the limit.
- The dialog shows:
  - the file name (as text), the size, the SHA-256, and the detected type from the first bytes, from a fixed table
    of signatures: PNG, JPEG, GIF, BMP, PDF, ZIP (also the Office and APK container), gzip, bzip2, xz, 7z, RAR,
    tar, ELF, Windows executable (MZ), Mach-O, Java class, SQLite, pcap, pcapng, RIFF (WAV, AVI, WebP), Ogg, MP3
    (ID3), and "text (UTF-8)" when the first 4 KB decode as text. Anything else is "unknown". The extension is
    never trusted.
  - **Hex**: 16 bytes per row as offset, hex and printable ASCII (other bytes as `.`), 256 rows (4 KB) per page,
    with Previous, Next, First, Last and **Go to offset** (decimal or `0x` hex, checked against the file size).
  - **Find**: a pattern as text or as hex bytes (`de ad be ef`, spaces optional, up to 64 bytes); Find next and
    Find previous jump to the page and mark the match. The search is a bounded scan of the bytes.
  - **Strings**: printable ASCII runs of at least N characters (N from 4 to 32, default 4) and, with a tick box,
    UTF-16LE runs; at most 5,000 strings of at most 256 characters each, each with its offset; a filter box; a
    click on a string jumps to its offset in the hex view. **Flags** runs the CTF flag finder over the strings.
  - **Copy** for the visible hex page, for the selected string and for the SHA-256; **Open strings as a note**
    creates a plain-text note with the strings list (within the note size limit; the dialog says how many were
    left out).
- The bytes are kept in memory only while the dialog is open. Closing the dialog, locking (the dialog is closed by
  any lock, like the CTF dialogs) or choosing another file drops them.
- Nothing from the file is interpreted: no image is shown, no archive is unpacked, no link is followed. Bytes
  reach the screen only as hex digits and as printable ASCII from a fixed allow-list (`0x20` to `0x7E`).
- Browser and desktop use the same code: the page's own file chooser and drop area. No host message is added. (If
  the desktop host turns out to block the page's file chooser, the drop area remains; the build reports it and
  nothing is widened without asking.)

## Code

- New `js/core/hexview.js` (pure, tested): `LIMITS`, `formatRows(bytes, offset, rows)`, `detectType(bytes)`,
  `parsePattern(text, mode)`, `findBytes(bytes, pattern, from, direction)`, `extractStrings(bytes, opts)`,
  `parseOffset(text, size)`.
- `js/app.js`: the dialog. `index.html`: one script tag. `css/style.css`: the hex grid (tokens only).
- Hashing uses the existing Web Crypto path of **Hash a file**.
- No change to the CSP, `SAFE_ATTR`, the host, the bridge, the saved state or dependencies.

## Security review points

- Input: size cap before reading; pattern, offset and minimum-length inputs validated and rejected, not repaired.
- Output: text nodes only; file name as text; no element is ever given file bytes as a source.
- Resources: 16 MB, 5,000 strings, 256 characters per string, one page of rows in the DOM at a time, a search
  that cannot run longer than one pass over the bytes.
- Confidentiality: nothing is stored or logged; the dialog is sensitive (closed and emptied by any lock); strings
  become a note only when the user asks.

## Tests

`tests/hexview.test.js`: row formatting at the start, middle and end of a file and for an empty file; every
signature and near misses; text detection; pattern parsing (odd digit count, non-hex characters, more than 64
bytes, empty); find forward and backward, at the edges, overlapping matches, not found; strings (minimum length,
caps, UTF-16LE, offsets, a 16 MB buffer within a time bound); offset parsing (negative, past the end, hex and
decimal, junk); hostile arguments never throw. Static checks: the dialog is sensitive, the command is registered,
no element receives a blob or data URL.

## Manual checks

- Open a PNG and an `.exe`: type, hash and first bytes are right; the page buttons and Go to offset work.
- Find `50 4b 03 04` in a `.docx`: the first match is at offset 0.
- Strings on an executable lists readable strings; clicking one jumps to its bytes.
- A 20 MB file is refused.
