/*
 * Decisions of the master passphrase (the whole stored state as one encrypted envelope), kept out of the page
 * code so they can be tested directly: which stored copy opens, the wait after wrong attempts, what a change in
 * another tab means, whether a write may go ahead, what a change of the passphrase ended as, and the lock flag.
 * No DOM, no storage, no logging. The only crypto used is js/core/vault.js.
 */
(function (root, factory) {
  'use strict';
  const deps = typeof module === 'object' && module.exports
    ? { store: require('./store.js'), vault: require('./vault.js') }
    : { store: root.NP.store, vault: root.NP.vault };
  const mod = factory(deps);
  if (typeof module === 'object' && module.exports) module.exports = mod;
  else (root.NP = root.NP || {}).master = mod;
})(typeof self !== 'undefined' ? self : this, function (deps) {
  'use strict';

  const { store, vault } = deps;

  // ------------------------------------------------------------------ keys

  /**
   * The one place a master key is made. The 12-character minimum is enforced here, not only in a dialog.
   * Resolves the vault's key info ({ key: non-extractable CryptoKey, salt, iterations }); throws vault.VaultError.
   */
  async function createMasterKey(passphrase, iterations) {
    if (typeof passphrase !== 'string' || passphrase.length < store.MASTER_MIN_PASSPHRASE) {
      throw new vault.VaultError(`Use a master passphrase of at least ${store.MASTER_MIN_PASSPHRASE} characters.`);
    }
    return iterations === undefined ? vault.createKey(passphrase) : vault.createKey(passphrase, iterations);
  }

  // ------------------------------------------------------- opening a copy

  /**
   * Opens one envelope (the object form, as vault.seal returns it and store.parseVaultEnvelope validates it).
   *   { state, keyInfo }                 it opened and holds a valid plain state
   *   { state: null, unsupported: true } the passphrase is right, but the text inside is not a plain state
   *   { state: null, unsupported: false } wrong passphrase or damaged data (AES-GCM cannot tell them apart)
   * The decrypted text never leaves this function.
   */
  async function openEnvelope(passphrase, envelope) {
    if (!envelope) return { state: null, unsupported: false };
    let res;
    try {
      res = await vault.unlock(passphrase, envelope, 'state');
    } catch (err) {
      if (err instanceof vault.VaultError) return { state: null, unsupported: false };
      throw err;
    }
    // Validated like any stored copy. Something that is not a plain state (also a nested envelope) is refused.
    const copy = store.pickStored(res.text, null);
    if (copy.kind !== 'state' || copy.source !== 'main') return { state: null, unsupported: true };
    return { state: copy.state, keyInfo: res.keyInfo, unsupported: false };
  }

  /**
   * Tries the stored copies in order (main first, then backup): `copies` is [{ envelope, source }].
   *   opened       { state, keyInfo, source } of the first copy that opens, or null
   *   unsupported  a copy opened but could not be read as notes
   *   older        the backup opened although a well-formed main copy exists that this passphrase does not open:
   *                the main copy may simply be newer and under another passphrase (a change that did not finish),
   *                so the caller must ask before it replaces or sets aside that main copy
   */
  async function openCopies(passphrase, copies) {
    let unsupported = false;
    let mainRefused = false;
    for (const copy of Array.isArray(copies) ? copies.slice(0, 2) : []) {
      if (!copy || !copy.envelope) continue;
      const res = await openEnvelope(passphrase, copy.envelope);
      if (res.state) {
        return { opened: { state: res.state, keyInfo: res.keyInfo, source: copy.source }, unsupported, older: copy.source === 'backup' && mainRefused };
      }
      if (res.unsupported) unsupported = true;
      else if (copy.source === 'main') mainRefused = true;
    }
    return { opened: null, unsupported, older: false };
  }

  // -------------------------------------------------------------- backoff

  /** Wrong attempts back off as for a note: from the fifth on, 2 s doubling up to 60 s. `now` is injectable. */
  function createBackoff(now = () => Date.now()) {
    let fails = 0;
    let until = 0;
    return {
      /** Milliseconds still to wait, 0 when an attempt may be made. */
      wait() { return Math.max(0, until - now()); },
      /** Counts one wrong attempt. */
      fail() {
        fails += 1;
        if (fails >= 5) until = now() + Math.min(60000, 2000 * 2 ** (fails - 5));
      },
      /** A right passphrase: start again from nothing. */
      reset() { fails = 0; until = 0; },
      get fails() { return fails; },
    };
  }

  // ------------------------------------------------------ another tab

  /**
   * What a change of the stored state made by another tab means for this one.
   *   'notice'  no master passphrase is involved on either side: the existing warning
   *   'block'   stop saving from this tab and cover it: a master passphrase is, was or just became involved, so this
   *             tab may hold another key, or plain text, than what is stored now
   * `newValue` is the new stored text (null when it was removed).
   */
  function tabChange({ newValue, masterOn, masterEver, starting }) {
    const nowVault = store.claimsVaultText(newValue);
    if (masterOn === true || masterEver === true || starting === true || nowVault) return 'block';
    return 'notice';
  }

  /**
   * A short mark of a stored text, to notice a write this tab did not make. For an envelope it is the start of the
   * text, which holds the salt and the per-save IV (never note text); for anything else only that it is plain.
   */
  function storedMark(text) {
    if (typeof text !== 'string') return 'none';
    // The same test as everywhere: also a damaged envelope counts as one (store.claimsVaultText).
    return store.claimsVaultText(text) ? `vault:${text.slice(0, 160)}` : 'plain';
  }

  /**
   * True when this tab may write. `expected` is the mark of what this tab last read or wrote, `current` the mark
   * of what is stored now. A write is refused when the stored copy turned into an envelope or stopped being one
   * behind this tab's back, or is another envelope than the one this tab knows.
   */
  function writeAllowed(expected, current) {
    const isVault = (m) => typeof m === 'string' && m.startsWith('vault:');
    if (isVault(expected) !== isVault(current)) return false;
    return !isVault(expected) || expected === current;
  }

  // ------------------------------------------- outcome of a failed write

  /**
   * Whether a write that was reported as failed may have been written all the same. `reason` is the platform's
   * reason code, or null for an error of another kind. Only refusals the store itself reports are certain.
   */
  function mayHaveLanded(stage, reason) {
    if (stage !== 'write') return false;
    return !(reason === 'quota' || reason === 'too-large' || reason === 'host' || reason === 'refused');
  }

  // ------------------------------------------ set, change, remove: result

  const SWITCH_TEXT = {
    set: {
      done: 'Master passphrase set. Everything is stored encrypted from now on.',
      'backup-pending': 'Master passphrase set. The copy saved before it is still on disk in plain text until the next save succeeds.',
      failed: 'That could not be saved, so nothing changed: your notes are stored as before, without a master passphrase.',
      unknown: 'The save could not be confirmed. Your notes may now be stored under the new master passphrase, or as before. Keep the new passphrase until the saving works again.',
    },
    change: {
      done: 'Master passphrase changed.',
      'backup-pending': 'Master passphrase changed. The backup copy on disk still opens with the old one until the next save succeeds.',
      failed: 'That could not be saved, so nothing changed: the old master passphrase is still the one in use.',
      unknown: 'The save could not be confirmed. Your notes may now open with the new master passphrase, or with the old one. Keep both until the saving works again.',
    },
    remove: {
      done: 'Master passphrase removed. Your notes are stored in plain text again.',
      'backup-pending': 'Master passphrase removed. The backup copy on disk is still the encrypted one until the next save succeeds.',
      failed: 'That could not be saved, so nothing changed: your notes are still stored encrypted.',
      unknown: 'The save could not be confirmed. Your notes may now be stored in plain text, or still encrypted. Keep the master passphrase until the saving works again.',
    },
  };

  const SETTLED_TEXT = {
    set: 'The save that could not be confirmed is settled: your notes are stored as before, and no master passphrase is set.',
    change: 'The save that could not be confirmed is settled: the previous master passphrase is the one in use.',
    remove: 'The save that could not be confirmed is settled: your notes are still stored encrypted, under the same master passphrase.',
  };

  /** After an 'unknown' outcome, once two later saves in the previous form were written: what is true now. */
  function settledText(action) {
    return Object.prototype.hasOwnProperty.call(SETTLED_TEXT, action) ? SETTLED_TEXT[action] : SETTLED_TEXT.change;
  }

  /**
   * Counts the saves after an 'unknown' outcome. `prev` is the key that stayed in use (null: plain text). Each
   * written save is passed to saved(key): two under `prev` settle it (the main and the backup copy are then in the
   * previous form) and it returns true once; a save under any other key ends the count without settling.
   */
  function createSettler(prev) {
    let count = 0;
    let over = false;
    return {
      saved(key) {
        if (over) return false;
        if (key !== prev) { over = true; return false; }
        count += 1;
        if (count < 2) return false;
        over = true;
        return true;
      },
    };
  }

  /**
   * What to tell the user after a set, change or remove. `inEffect`: the new form is in use. `error`: show it as an
   * error. `keepOpen`: the dialog stays for another try (nothing changed). Unknown input reads as "not confirmed".
   */
  function switchResult(action, outcome) {
    const texts = Object.prototype.hasOwnProperty.call(SWITCH_TEXT, action) ? SWITCH_TEXT[action] : SWITCH_TEXT.change;
    const known = ['done', 'backup-pending', 'failed', 'unknown'].includes(outcome) ? outcome : 'unknown';
    return {
      outcome: known,
      text: texts[known],
      inEffect: known === 'done' || known === 'backup-pending',
      error: known !== 'done',
      keepOpen: known === 'failed',
    };
  }

  // ---------------------------------------------------------- lock flag

  // What a lock leaves for the page it reloads into: constants only, never anything of the state.
  //   boot     always: skip the boot animation
  //   clip     a clipboard clear was still pending
  //   failed / unknown   a change of the master passphrase ended like that while the lock was waiting
  const FLAG_VALUES = Object.freeze(['1', 'clip', 'failed', 'unknown', 'clip failed', 'clip unknown']);

  function encodeLockFlag({ clip = false, change = null } = {}) {
    const parts = [];
    if (clip === true) parts.push('clip');
    if (change === 'failed' || change === 'unknown') parts.push(change);
    return parts.length ? parts.join(' ') : '1';
  }

  /** { skipBoot, clip, change } for a stored flag; anything that is not one of the constants reads as no flag. */
  function decodeLockFlag(value) {
    if (typeof value !== 'string' || !FLAG_VALUES.includes(value)) return { skipBoot: false, clip: false, change: null };
    const parts = value.split(' ');
    return { skipBoot: true, clip: parts.includes('clip'), change: parts.includes('failed') ? 'failed' : (parts.includes('unknown') ? 'unknown' : null) };
  }

  return {
    createMasterKey, openEnvelope, openCopies, createBackoff, tabChange, storedMark, writeAllowed, mayHaveLanded,
    switchResult, settledText, createSettler, encodeLockFlag, decodeLockFlag, FLAG_VALUES,
  };
});
