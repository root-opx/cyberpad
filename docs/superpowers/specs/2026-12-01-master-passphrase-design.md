# Master passphrase for the whole notes file: design

Date: 2026-12-01. Status: built on `feature/master-passphrase`; this text describes what is built, including the
decisions taken during implementation and after the security review (marked "Decision").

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
  installer do not change**.
- The envelope is validated strictly when read: exactly the seven own fields, their types, the version, the KDF
  name, iterations between 100,000 and 5,000,000, Base64 fields of the right length, size limits. A text that
  claims to be a vault but fails validation is treated as unreadable (the existing "keep it aside" path), never as
  plain notes.
- Decision: "claims to be a vault" is one test, `store.claimsVaultText`, used wherever the question is asked
  (choosing a copy, the kept-aside rule, another tab, the write check): the text starts like an envelope
  (`{"app":"cyberpad-vault"` after an optional byte-order mark and white space, looked for in the first 256
  characters only), whether or not it still parses; or it parses to an object with the `app` marker, or with one
  of `kdf`, `salt`, `iv`, `data` and no `notes` list. So an envelope that was cut short, has something appended or
  carries a byte-order mark is still known to have been one. A plain state starts with `{"v":`, so a note that
  holds the marker never matches. The state parser refuses such objects by name, because the envelope also
  carries `v: 1` and would otherwise read as a valid empty state. `isVaultEnvelope` (parses and claims) and
  `parseVaultEnvelope` (strictly valid, the only thing that is unlocked) stay separate from it.
- Decision: the size limit applies to the whole stored text (64 Mi characters), not only to `data`. The code that
  writes an envelope refuses, with a "too large" reason, any text the reader would not accept, so a text that
  could be written but never read back is not produced. Capacity with a master passphrase is therefore about
  48 MB of ASCII text, less for other scripts.
- Still outside the encrypted blob, by necessity: the theme name (so the unlock screen has the right colours),
  window size and position, the diagnostics log (never any note content), and on the desktop `links.json`, which
  holds the paths of your linked files. **Linked files themselves stay plain files on disk**; that is what linking
  means.

## Turning it on, changing it, turning it off

Palette, Vault section:

- **Set master passphrase…** New passphrase twice, with the strength hint. Minimum 12 characters for the master
  passphrase (per-note stays at 8). Decision: the minimum is enforced where master keys are made
  (`master.createMasterKey`), not only in the dialog. The dialog says, before you confirm:
  - a forgotten master passphrase cannot be recovered and every note is lost with it;
  - export an encrypted backup first (a button in the dialog does it);
  - linked files stay plain on disk;
  - copies CyberPad made earlier are not rewritten: older `notes.unreadable-…` files in the data folder (desktop)
    or `…unreadable-…` storage entries (browser), exported backups and PDFs. The dialog lists how many such
    entries the browser version can see and offers to delete those; on the desktop it names the folder;
  - the previous plain copy may still be recoverable from the disk with forensic tools; disk encryption
    (BitLocker) remains the protection for that;
  - (browser) other tabs must be reloaded.
- Decision: Set is refused up front when the current notes would not fit once encrypted.
- After the first encrypted save succeeds, CyberPad saves a second time, so the desktop's `notes.json.bak` is
  ciphertext too. Only then does it report "Master passphrase set."
- **Change master passphrase…** asks for the current one, then the new one twice. New salt, new key, two saves.
- **Remove master passphrase…** asks for the current one and a confirmation that notes will be stored in plain
  text again. Two saves.
- Decision: the current passphrase is checked by sealing an empty probe under the key in memory and opening it
  with a key derived from the typed passphrase (the key is non-extractable and cannot be compared). Wrong attempts
  share the unlock screen's backoff.
- All or nothing. Decision: the change takes effect when the **first** save under the new form is written.
  - The first save fails for certain (disk full, refused): nothing changes; the old key and the old stored copy
    stay in use, and a message says so.
  - The first save is written but the second fails: the change is in effect (the main copy is in the new form), the
    message says the backup copy is still in the old form, and the state stays marked unsaved so the next save or
    the close check retries. A rollback would be a third write that can also fail, and for Set it would write
    plain text again.
  - Decision: the first save fails in a way that may have landed (a timeout): the outcome is not reported as
    "nothing changed". The previous key stays in use in memory; the new key is not kept (the only key in memory
    is the one in use, and a switch that is still finishing after the page was cleared or blocked puts none
    back). Where the stored
    copy can be read back (browser), it decides. Where it cannot (desktop), saves under the previous key are
    repeated (at most six tries, with a growing pause) until two were written, so main and backup are certainly in
    the old form; only then is "nothing changed" reported. If they fail too, the user is told that the change
    could not be confirmed and that the notes may be stored in either form. Once two later saves in the previous
    form have been written, a message says that it is settled and what is in use.
- Decision: a change that is running when a lock starts finishes first. If it does not go through, the user is
  told once: after the next unlock (in the page, or through the lock flag across the reload), or right away when
  no master passphrase is set after all (a Set that failed), where the page is uncovered again. The pending note
  is cleared when it is shown and when the window is blocked, so it never appears for a later lock.

## Starting and unlocking

- At start CyberPad reads the stored text. If it is a vault envelope, it shows only the **unlock screen**: the
  app name, one passphrase field, **Unlock**, and a line that a forgotten passphrase cannot be recovered. No note
  list, no title in the window caption, no palette, no shortcuts other than the field's own.
- Wrong passphrase and damaged data give the same message, because AES-GCM cannot tell them apart. Repeated
  failures back off as note unlocking already does. Only a refused passphrase counts as a wrong attempt; a copy
  that opens but cannot be read, or a failure of the browser, does not.
- On the desktop, if the main copy does not open with the passphrase but the backup copy does, CyberPad opens the
  backup. Decision: when the main copy is a well-formed envelope, it may simply be newer and under another
  passphrase (a change that did not finish), so CyberPad says "Opened the older copy; it may use the previous
  passphrase" and asks before it resaves or sets the newer copy aside. **Close without changing anything** leaves
  every file as it is.
- Decision (silent downgrade): if the main copy claims to be a vault but is not a valid one, and the copy that
  would be used instead is plain (the backup, or nothing), CyberPad does not save or set anything aside until the
  user has answered a blocking dialog: the encrypted copy is unreadable, the plain copy was opened, the master
  passphrase is no longer set. **Continue without a master passphrase** resumes the usual behaviour;
  **Close without changing anything** covers the window with saving off.
- Decision: in a browser, an unreadable copy that claims to be a vault and cannot be kept aside (quota) is never
  overwritten: saving stays off and the window is covered. On both platforms, after one of the start-up questions
  was answered with "continue", a copy that then cannot be kept aside is not resaved over either: the dialog
  promised it would be kept, and on the desktop a save would also rotate it out of the backup file.
- A plain backup copy next to a valid encrypted main copy is ignored; it is never offered in place of the copy
  that asks for a passphrase.
- After unlocking, everything behaves as today. Files handed over by "Open with" while the app was locked are
  opened after the unlock. The time spent on the unlock screen does not count as idle time.

## Locking

- Triggers: the idle timer (the existing 1 to 60 minute setting), the window hidden or minimised (existing
  setting), `Alt+L`, and a new palette command **Lock CyberPad now**. With a master passphrase on, these lock the
  whole app, not only the encrypted notes, and the setting's wording says "CyberPad". `Alt+L` also works while a
  dialog or the palette is open (decision: with or without a master passphrase).
- Locking does this, in order: takes the text in the editor into the state, encrypts the state, saves it, waits
  up to 5 seconds for writes to linked files, then **reloads the page**, which lands on the unlock screen. A
  reload is the one way to be sure nothing is left in memory that the page can reach. The boot animation is
  skipped on this reload.
- The reload leaves one marker in `sessionStorage` (`cyberpad.skipBoot`). Decision: it is one of six constants
  (`1`, `clip`, `failed`, `unknown`, `clip failed`, `clip unknown`): skip the boot animation; a clipboard clear
  was still pending (the window had no focus) and must be finished; a change of the master passphrase failed or
  could not be confirmed while the lock waited. Never anything of the state; any other value is ignored. A
  planted `clip` value can cause one clipboard clear and its message at the next start, nothing more.
- If that last save fails (disk full, storage quota), the page is not reloaded, because that would lose the
  unsaved changes. Instead the window is covered by the unlock screen with a notice "Your latest changes are not
  saved yet" and **Try again**; the notes, keys and screen contents are cleared from the page, and only the
  encrypted blob of the latest state is kept in memory until a save succeeds or you unlock.
  - Decision: the blob is kept as the envelope object from `vault.seal`, not as stored text, so it can always be
    unlocked, also when it is too large to be stored. Try again then says that the notes are too large to store
    encrypted and what to do.
  - "Cleared" is weaker than the reload: the page's own data and screen are emptied, but memory the engine has
    not freed yet may still hold text.
- Decision: if the state cannot be sealed at all, nothing is cleared (there would be no copy left). The window
  stays covered, hidden and inert, with the notes and the key in memory, and says so. The master passphrase
  (checked with the probe) uncovers it; **Try again** runs the lock again. If the probe itself cannot be sealed
  (encryption is not working at all), that is not a wrong attempt: the screen says that closing the window is the
  only way out and that changes since the last successful save would be lost; the browser asks before leaving and
  the desktop close check asks when there are unsaved changes. "Open with" files handed over meanwhile are opened
  after the page is uncovered. If only some notes with their own passphrase could not be sealed, the kept blob
  lacks those edits and the notice says so.
- Per-note encrypted notes are locked by this too, since nothing survives the reload.
- While the app is locking, locked or held: nothing is rendered, shown in a message, put in the title, opened as
  a dialog, exported or imported, and flows that were waiting on something stop when they resume.

## Saving while unlocked

- Every save encrypts the whole state first. Encryption is asynchronous, so saves are queued: one at a time, the
  newest state wins, and "Saved" is shown only after the encrypted copy is written (until then "Saving…").
- The desktop's close-window check waits for pending saves and encryption, including the state encryption. In
  the browser version a tab that is closed in the fraction of a second between a keystroke and its save can lose
  that keystroke, as today; the page saves when it is hidden and asks before closing while a save is running.
- Size: see "What is stored". A save that does not fit says the notes are too large to store encrypted.

## Another browser tab

Decision (review). A tab opened before a master passphrase was set, changed or removed in another tab holds
plain state or another key. On a `storage` event for the state key, if a master key is or was in use in this
tab, this tab is on the unlock screen, or the new value is an envelope, the tab stops saving, clears its state and
screen and shows "Your notes were changed in another tab. Reload this tab." Without any master involvement the
existing warning stays. Because a `storage` event can be missed, the same is checked right before every write in
the browser: the stored text must still be what this tab last read or wrote (same kind, and for an envelope the
same envelope). One case keeps its content: a page already covered with unsaved changes kept as a blob is not
cleared, but that blob is never written over the other tab's copy.

## Other features that touch this

- **Export backup of all notes** (plain JSON) asks for confirmation when a master passphrase is on, since it
  writes everything in plain text. **Export encrypted backup** is unchanged and is the suggested one.
- **Import** is unchanged: imported notes join the state and are encrypted with it on the next save.
- Moving between browser and desktop: an encrypted backup, as today. A vault envelope is not a backup format and
  is not importable.
- The status bar shows a small "Vault on" mark while a master passphrase is set, so you can see that it is.

## What this does not protect against

- Someone who can change files in your profile while CyberPad is closed can replace the encrypted file with a
  plain one; CyberPad would then start without asking for a passphrase. The "Vault on" mark missing is the only
  sign. They can also put an older encrypted copy back, or damage the file so that a plain backup copy is offered;
  CyberPad asks before it uses that copy, but cannot tell an attack from a damaged disk.
- Malware running as you while CyberPad is unlocked.
- WebView2 crash dumps and the Windows page file can hold memory of the unlocked page, as documented today.
- A weak passphrase. Everything runs on your machine, so the only brake on guessing is the slow key derivation;
  the wait after wrong attempts is reset by a reload.

## Code

- `js/core/vault.js`: the `state` purpose label; nothing else in the crypto changes. No new algorithm, no own
  crypto.
- `js/core/store.js`: `isVaultEnvelope`, `validateVaultEnvelope`, `parseVaultEnvelope`, `makeVaultEnvelope`,
  `pickStored` (main or backup, with `downgraded`), `sealedChars` / `fitsSealed`, the master minimum length.
- `js/core/savequeue.js`: the save queue, and `switchKey` (the all-or-nothing change of key, including writes
  that may have landed).
- `js/core/master.js`: the decisions, pure and tested directly: `createMasterKey`, `openEnvelope`, `openCopies`,
  `createBackoff`, `tabChange`, `storedMark` / `writeAllowed`, `mayHaveLanded`, `switchResult`, `createSettler` /
  `settledText`, the lock flag.
- `js/platform.js`: `quarantinedKeys`, `removeQuarantined`, `peekState` (browser only; no bridge message).
- `js/app.js`: start-up branch, unlock screen, the three Vault commands, the lock path, the covering screens, the
  status mark.
- `index.html`, `css/style.css`: the unlock screen markup and styles (tokens only), no CSP change.
- No change under `desktop/`, to the bridge allow-lists, to `SAFE_ATTR` or to the dependencies.

## Security review points

- Cryptography: AES-256-GCM, PBKDF2-SHA256 600k, random salt per key, random IV per save, non-extractable key,
  separate associated data per purpose. Passphrases are never stored or logged; the key lives only in memory
  while unlocked.
- Fail closed: an invalid envelope is never read as notes; a failed decrypt shows nothing; a failed save never
  drops the previous good copy; turning the feature on or off is all-or-nothing, and an unconfirmed write is
  never reported as "nothing changed"; a damaged encrypted file never leads to a plain copy being used unasked; a
  tab that is out of step with storage stops saving.
- No plaintext written anywhere new: no temporary plain copy, no plain history, no plain content in logs, toasts
  or the window title while locked. Log lines are a fixed label and an error name.
- Input validation on the envelope and on the passphrase fields (length limits, both entries equal).
- Resource limits: envelope size, iteration range (a hostile file cannot ask for billions of iterations), bounded
  confirming saves, bounded wait for linked files.

## Tests

- `vault`: the state purpose opens only state ciphertexts; note and backup ciphertexts are refused and the
  reverse; tampered salt, IV, data and iteration count fail.
- `store`: envelope detection and validation (missing and extra fields, wrong types, wrong version, iterations out
  of range, oversized fields, prototype-polluting keys, a plain state that merely contains the word), choosing
  main or backup when one or both are envelopes or unreadable, `downgraded`, objects with envelope fields and no
  notes list, the size limit injected small.
- `master-core`: `createMasterKey`, which copy opens with which of two passphrases, backoff counting and reset,
  another tab, the write check, which failures may have landed, the result of a change including `unknown`, the
  lock flag.
- `savequeue`: order, newest wins, no lost update at any moment of a round, a failed save leaves the previous copy
  and reports failure.
- `master`: round trips with the real encryption, the key switch with failures, with edits during it, and with
  saves that land but report failure at every step, with and without read-back; static checks on the page code:
  no error object, passphrase or key in any `console` call, the unlock screen built from text nodes, `Alt+L`
  before the dialog and palette checks, the order of the lock path, every write of the state to storage.
- `platform`, `index-html`: the opaque envelope through the existing messages, `peekState`, the kept copies, the
  markup of the unlock screen, script order.

## Manual checks (in the README)

- Set a master passphrase, close and reopen: only the unlock screen shows; the window title shows no note name.
- Open `notes.json` and `notes.json.bak` in a text editor: both are an envelope, no note text.
- Wrong passphrase: refused with a delay after several tries. Right passphrase: everything is back, including
  folders, history and settings.
- Minimise with lock-when-hidden on: the unlock screen is there when you restore. Leave it idle: same.
- With a per-note encrypted note: after the master unlock it is still locked and asks for its own passphrase.
- Change the passphrase, wait for both saves, reopen with the new one; the old one is refused.
- Remove the master passphrase: `notes.json` and `notes.json.bak` are plain JSON again.
- Fill the disk or make the data folder read-only, then lock: the unlock screen shows the "not saved yet" notice
  and **Try again**; nothing is lost after the disk has room again.
- Two browser tabs; a damaged `notes.json` with a plain backup; an older backup under the previous passphrase.
