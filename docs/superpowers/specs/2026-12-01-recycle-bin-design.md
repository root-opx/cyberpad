# Recycle bin: design

Date: 2026-12-01. Status: approved as part of "develop every point" (decisions below taken by the assistant).

## Goal

Deleting a note is final after 10 seconds today. A bin keeps deleted notes for 30 days so a mistake can be undone
later, without changing how deleting feels.

## Behaviour

- **Deleting** (the `×` on a row, `Delete` on a focused row, the palette command): the confirmation dialog now has
  three choices: **Cancel**, **Move to bin** (the default) and **Delete forever**. Its text says the note stays in
  the bin for 30 days. **Delete forever** removes it from storage at once, as deleting does today.
- The 10-second **Undo** toast stays and works as today for both choices (for "Delete forever" the note is held in
  memory for those 10 seconds only, as today).
- **The bin** holds at most 200 notes for at most 30 days. When a note is added to a full bin, the oldest one is
  removed. Expired notes are removed when the app starts and once an hour while it runs.
- A note in the bin keeps its text, folder, pin, script language, version history and dates. An encrypted note
  stays encrypted in the bin: it shows as "Encrypted note", it is never decrypted there, and it comes back locked.
- A **linked file** is never deleted. The link itself is dropped when the note goes to the bin (after the
  10-second undo window, as today), so a restored note comes back without its link.
- **Open the bin…** (palette, Note section; the title shows the count, and the command is disabled when the bin is
  empty) opens a dialog listing the deleted notes, newest first: title, folder, when it was deleted and how many
  days are left. Each row has **Restore** and **Delete forever**; the dialog has **Empty the bin** (with a
  confirmation that names the count).
- **Restore** puts the note back in the list (in its folder, even if no other note is in that folder any more) and
  opens it. If the note limit is reached, restoring is refused with the usual message.
- Notes in the bin are not in the note list, search, tags, backlinks, "Find flags in all notes", reports, the
  secret scanner or exports. **Backups do not include the bin.**
- The bin is part of the saved state, so with a master passphrase it is encrypted with everything else. Without
  one, a deleted plain note stays readable on disk for up to 30 days: the dialog and the README say so, and
  **Delete forever** is the way to remove it at once.
- The bin dialog is closed by any lock, like other dialogs that show note titles.

## Data

- The state gains an optional `trash` list: `{ note, deletedAt }` entries, where `note` is validated exactly like
  a stored note (same field checks and size limits) and `deletedAt` is a millisecond timestamp, not in the future
  by more than a day and not older than 30 days (older entries are dropped on load).
- Limits: 200 entries; the bin counts toward the total size limit of the saved state; if a save would be too large,
  the oldest bin entries are dropped first, before any history is trimmed.
- An older CyberPad that opens this state ignores the list and drops it on its next save. That is acceptable.
- The schema version stays the same.

## Code

- `js/core/store.js`: `validateTrash`, `addToTrash`, `purgeTrash`, limits, `serialize` and `validateState` carry
  the list. Pure and tested.
- `js/app.js`: the delete dialog, the bin dialog, restore, purge timer, the palette command.
- No change to the CSP, `SAFE_ATTR`, the host, the bridge or dependencies.

## Security review points

- A deleted note is no longer gone from storage at once: stated in the delete dialog, the bin dialog and the
  README security notes ("Deleting a note…" sentence is rewritten).
- Encrypted notes are never decrypted in the bin; titles of locked notes are not shown.
- The bin is validated field by field on load like the notes; bad entries are dropped, not repaired.
- Bounded: 200 entries, 30 days, the state size limit.

## Tests

Store: validation (bad shapes, future and expired dates, more than 200, prototype-polluting keys, an entry whose
note fails validation), add when full drops the oldest, purge by age, size trimming drops bin entries before
history, serialize and parse round trip, an old state without the list. Static: the bin dialog is sensitive, the
command is registered, backups exclude the bin. Existing tests keep passing.

## Manual checks

- Delete a note with **Move to bin**, reopen the app, restore it from the bin: text, folder and history are back.
- **Delete forever**: the note is not in the bin and not in `notes.json`.
- An encrypted note in the bin shows as "Encrypted note" and comes back locked.
- Export a backup: the bin's notes are not in it.

## Amendments after review (2026-12-01)

These replace the matching points above.

- **Retention is "about 30 days", a minimum.** A wrong clock must never empty the bin, so:
  - No entry is dropped on load for its `deletedAt`, neither as too old nor as in the future. `deletedAt` only has
    to be a valid time. The stored value is never rewritten; the dialog shows a future time as "just now" and
    never more than 30 days left.
  - Age-based removal happens only in the hourly check, never at start, and not before the app has run for ten
    minutes (measured with a clock that cannot be set).
  - It is skipped while the clock looks wrong: when any bin entry's `deletedAt` or any live note's `created` or
    `updated` is more than a day ahead of now.
  - An entry is removed only when two hourly checks in a row found it expired (remembered in memory only; a check
    that was skipped breaks the row).
  - There is no save at start for entries dropped as invalid: they are simply not written by the next real save.
- **Strict entries.** The note of a bin entry must be exactly what CyberPad writes: all ten fields present as own
  fields and of the right type, nothing to cut, clean or default, `file: null`, and no text or history next to
  ciphertext. An entry whose note would need any repair is dropped. (Stored notes keep their own, more lenient,
  rules.)
- **Storage full.** The save is tried once more with a text that leaves out the oldest half of the bin (at least
  one entry), or, with an empty bin, the versions beyond the newest three of each note. The page's own state
  changes only when that second save was written; when it fails too, nothing in memory changes. The message names
  how many bin notes were removed.
- **Too large to store.** Counted in the unit of the limit: characters for a plain state, UTF-8 bytes for a sealed
  one. As few of the oldest entries as it takes are removed, and none when emptying the bin would not be enough.
- **The limit of 200.** A delete into a full bin pushes the oldest entry out only when that delete is final (the
  bin may hold 201 during the 10-second undo window). What is saved never holds more than 200, the newest.
- **Delete forever on a row** asks for confirmation, names the note's bin title, and has Cancel as the default.
- **Saving off.** When notes are not being saved in the session, Delete forever and Empty the bin say that nothing
  was removed from storage.
- **Desktop.** The dialogs say that the previous save (`notes.json.bak`) still holds a note deleted forever until
  the next save.
- **Restore** removes the unused blank note that took the place of the last deleted note, as Undo does.
