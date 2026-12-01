# Master passphrase for the whole notes file: design

Date: 2026-12-01. Status: waiting for approval.

## Goal

Today only notes you encrypt one by one are protected. Everything else in `notes.json` (or the browser's storage) is
plain text: the other notes, every title, folder names, script languages, version history and settings. With a
master passphrase the whole stored state is one encrypted blob, and CyberPad asks for the passphrase before it
shows anything.

Decisions taken with the user:

- The app locks again **like encrypted notes do**: after the idle time already set, when the window is hidden or
  minimised (if that setting is on), and with `Alt+L`.
- **Per-note encryption stays.** A note with its own passphrase is encrypted inside the encrypted file and still
  asks for its own passphrase.

The feature is optional and off by default.

## What is stored

- With the master passphrase on, the saved text is a small JSON envelope instead of the notes:

  ```
  { "app": "cyberpad-vault", "v": 1, "kdf": "PBKDF2-SHA256", "iter": 600000, "salt": "...", "iv": "...", "data": "..." }
  ```

  `data` is the usual state (exactly what is saved today) encrypted with AES-256-GCM. The key comes from the
  passphrase with PBKDF2-SHA256, 600,000 iterations and a random 16-byte salt. Every save uses a fresh random
  12-byte IV. This is the existing `vault.js` code with a third purpose label, `cyberpad:state:v1`, as the AES-GCM
  associated data, so a note or a backup ciphertext can never be opened as the state or the other way round.
- The same envelope is what the desktop host writes to `notes.json` and keeps as `notes.json.bak`, and what the
  browser version keeps in `localStorage`. The host treats the text as opaque, so **the host, the bridge and the
  installer do not change**. (Checked: the host's `save` message only requires a string within the size limit, and
  `NoteStore` does not parse it.)
- The envelope is validated strictly when read: exact fields and types, the version, the KDF name, iterations
  between 100,000 and 5,000,000, Base64 fields of the right length, size limits. A text that claims to be a vault
  but fails validation is treated as unreadable (the existing "keep it aside" path), never as plain notes.
- Still outside the encrypted blob, by necessity: the theme name (so the unlock screen has the right colours),
  window size and position, the diagnostics log (never any note content), and on the desktop `links.json`, which
  holds the paths of your linked files. **Linked files themselves stay plain files on disk**; that is what linking
  means.

## Turning it on, changing it, turning it off

Palette, Vault section:

- **Set master passphrase…** New passphrase twice, with the strength hint. Minimum 12 characters for the master
  passphrase (per-note stays at 8). The dialog says, before you confirm:
  - a forgotten master passphrase cannot be recovered and every note is lost with it;
  - export an encrypted backup first (a button in the dialog does it);
  - linked files stay plain on disk;
  - copies CyberPad made earlier are not rewritten: older `notes.unreadable-…` files in the data folder (desktop)
    or `…unreadable-…` storage entries (browser), exported backups and PDFs. The dialog lists how many such
    entries the browser version can see and offers to delete those; on the desktop it names the folder.
  - the previous plain copy may still be recoverable from the disk with forensic tools; disk encryption
    (BitLocker) remains the protection for that.
- After the first encrypted save succeeds, CyberPad saves a second time, so the desktop's `notes.json.bak` is
  ciphertext too. Only then does it report "Master passphrase set."
- **Change master passphrase…** asks for the current one, then the new one twice. New salt, new key, two saves.
- **Remove master passphrase…** asks for the current one and a confirmation that notes will be stored in plain
  text again. Two saves.
- If any of these saves fails, nothing changes: the old key and the old stored copy stay in use, and a message
  says so.

## Starting and unlocking

- At start CyberPad reads the stored text. If it is a vault envelope, it shows only the **unlock screen**: the
  app name, one passphrase field, **Unlock**, and a line that a forgotten passphrase cannot be recovered. No note
  list, no title in the window caption, no palette, no shortcuts other than the field's own.
- Wrong passphrase and damaged data give the same message, because AES-GCM cannot tell them apart. Repeated
  failures back off as note unlocking already does.
- On the desktop, if the main copy does not open with the passphrase but the backup copy does, CyberPad opens the
  backup, keeps the unreadable main copy aside and says so, as it does today for an unreadable file.
- After unlocking, everything behaves as today. Files handed over by "Open with" while the app was locked are
  opened after the unlock.

## Locking

- Triggers: the idle timer (the existing 1 to 60 minute setting), the window hidden or minimised (existing
  setting), `Alt+L`, and a new palette command **Lock CyberPad now**. With a master passphrase on, these lock the
  whole app, not only the encrypted notes. `Alt+L` now also works while a dialog or the palette is open.
- Locking does this, in order: takes the text in the editor into the state, encrypts the state, saves it, then
  **reloads the page**, which lands on the unlock screen. A reload is the one way to be sure nothing is left in
  memory that the page can reach: note text, per-note keys, the master key, history, the undo-delete buffer,
  search results, the preview, the colouring layer, dialogs and toasts all go with it. The boot animation is
  skipped on this reload.
- If that last save fails (disk full, storage quota), the page is not reloaded, because that would lose the
  unsaved changes. Instead the window is covered by the unlock screen with a notice "Your latest changes are not
  saved yet" and **Try again**; the notes, keys and screen contents are cleared from the page, and only the
  encrypted blob of the latest state is kept in memory until a save succeeds or you unlock.
- Per-note encrypted notes are locked by this too, since nothing survives the reload.

## Saving while unlocked

- Every save encrypts the whole state first. Encryption is asynchronous, so saves are queued: one at a time, the
  newest state wins, and "Saved" is shown only after the encrypted copy is written.
- The desktop's close-window check already waits for pending saves and encryption; it now also waits for the
  state encryption. In the browser version a tab that is closed in the fraction of a second between a keystroke
  and its save can lose that keystroke, as today; the page saves when it is hidden to keep that window small.
- Size: the encrypted text is about a third larger than the plain one. The existing limits apply to the stored
  text, so the practical capacity drops by that much; in a browser the `localStorage` quota is reached sooner.
  The existing "storage is full" message covers it.

## Other features that touch this

- **Export backup of all notes** (plain JSON) asks for confirmation when a master passphrase is on, since it
  writes everything in plain text. **Export encrypted backup** is unchanged and is the suggested one.
- **Import** is unchanged: imported notes join the state and are encrypted with it on the next save.
- Moving between browser and desktop: an encrypted backup, as today. A vault envelope is not a backup format and
  is not importable.
- The "notes changed in another tab" warning still works: it only looks at the storage key.
- The status bar shows a small "Vault on" mark while a master passphrase is set, so you can see that it is.

## What this does not protect against

- Someone who can change files in your profile while CyberPad is closed can replace the encrypted file with a
  plain one; CyberPad would then start without asking for a passphrase. The "Vault on" mark missing is the only
  sign. Nothing stored next to the file could prevent this, since the same person could change that too.
- Malware running as you while CyberPad is unlocked.
- WebView2 crash dumps and the Windows page file can hold memory of the unlocked page, as documented today.
- A weak passphrase. Everything runs on your machine, so the only brake on guessing is the slow key derivation.

## Code

- `js/core/vault.js`: the `state` purpose label; nothing else in the crypto changes. No new algorithm, no own
  crypto.
- `js/core/store.js`: `isVaultEnvelope(text)`, `validateVaultEnvelope(raw)`, the envelope's place in choosing
  between main and backup copy, a master minimum length constant.
- `js/app.js` (or a new `js/master.js` loaded before it, if that keeps the unlock screen independent of the
  rest): start-up branch, unlock screen, the three Vault commands, the lock path, the save queue, the status
  mark.
- `index.html`, `css/style.css`: the unlock screen markup and styles (tokens only), no CSP change.
- No change under `desktop/`, to the bridge allow-lists, to `SAFE_ATTR` or to the dependencies.

## Security review points

- Cryptography: AES-256-GCM, PBKDF2-SHA256 600k, random salt per key, random IV per save, non-extractable key,
  separate associated data per purpose. Passphrases are never stored or logged; the key lives only in memory
  while unlocked.
- Fail closed: an invalid envelope is never read as notes; a failed decrypt shows nothing; a failed save never
  drops the previous good copy; turning the feature on or off is all-or-nothing.
- No plaintext written anywhere new: no temporary plain copy, no plain history, no plain content in logs, toasts
  or the window title while locked.
- Input validation on the envelope and on the passphrase fields (length limits, both entries equal).
- Resource limits: envelope size, iteration range (a hostile file cannot ask for billions of iterations).

## Tests

- `vault`: the state purpose opens only state ciphertexts; note and backup ciphertexts are refused and the
  reverse; tampered salt, IV, data and iteration count fail.
- `store`: envelope detection and validation (missing and extra fields, wrong types, wrong version, iterations out
  of range, oversized fields, prototype-polluting keys, a plain state that merely contains the word), choosing
  main or backup when one or both are envelopes or unreadable.
- A round trip in Node: state → envelope → state, a fresh IV on every save, wrong passphrase refused.
- Save queue: order, newest wins, a failed save leaves the previous copy and reports failure.
- Static checks: no passphrase or key in any `console` call, the unlock screen is built from text nodes, `Alt+L`
  is handled before the dialog and palette checks, the boot animation is skipped on a lock reload.
- The existing 947 page tests and 1,185 host tests still pass.

## Manual checks (added to the README)

- Set a master passphrase, close and reopen: only the unlock screen shows; the window title shows no note name.
- Open `notes.json` and `notes.json.bak` in a text editor: both are an envelope, no note text.
- Wrong passphrase: refused with a delay after several tries. Right passphrase: everything is back, including
  folders, history and settings.
- Minimise with lock-when-hidden on: the unlock screen is there when you restore. Leave it idle: same.
- With a per-note encrypted note: after the master unlock it is still locked and asks for its own passphrase.
- Change the passphrase, reopen with the new one; the old one is refused.
- Remove the master passphrase: `notes.json` is plain JSON again.
- Fill the disk or make the data folder read-only, then lock: the unlock screen shows the "not saved yet" notice
  and **Try again**; nothing is lost after the disk has room again.
