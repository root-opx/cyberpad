/*
 * The save queue: one seal-and-write at a time, the newest state wins.
 * Pure logic with injected steps, so the ordering can be tested without a page:
 *   snapshot()            the state to save, taken synchronously when a round starts
 *   seal(snap)            the text to store: a string, or a promise of one (encryption)
 *   write(stored, snap)   stores it; resolves when the copy is written, rejects when it is not
 *   retry(error, snap)    optional: after a failed write, a second snapshot to try once (or null)
 *   settled(result)       optional: told about every round, in order
 * A request that arrives during a round is covered by one more round, which takes a
 * new snapshot. Nothing here keeps a copy of the state between rounds, and nothing is logged.
 */
(function (root, factory) {
  'use strict';
  const mod = factory();
  if (typeof module === 'object' && module.exports) module.exports = mod;
  else (root.NP = root.NP || {}).savequeue = mod;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const isThenable = (v) => v !== null && (typeof v === 'object' || typeof v === 'function') && typeof v.then === 'function';

  /**
   * request() resolves with the result of the last round it caused or joined:
   *   { ok, snap, stored, stage, error, retried }
   * `stage` is null on success, else where it stopped: 'snapshot', 'seal' or 'write'. `stored` is the sealed text
   * whenever sealing succeeded, also when the write then failed. request() never rejects.
   */
  function createSaveQueue({ snapshot, seal, write, retry = null, settled = null }) {
    if (typeof snapshot !== 'function' || typeof seal !== 'function' || typeof write !== 'function') {
      throw new TypeError('snapshot, seal and write are required');
    }
    let running = null;
    let again = false;

    /** Seals and writes one snapshot. With a seal that returns a string, the write starts in the same turn. */
    async function attempt(snap, retried) {
      let stage = 'seal';
      let stored = null;
      try {
        let out = seal(snap);
        if (isThenable(out)) out = await out;
        if (typeof out !== 'string') throw new TypeError('seal did not return text');
        stored = out;
        stage = 'write';
        await write(stored, snap);
        return { ok: true, snap, stored, stage: null, error: null, retried };
      } catch (error) {
        return { ok: false, snap, stored, stage, error, retried };
      }
    }

    async function round() {
      let snap;
      try {
        snap = snapshot();
      } catch (error) {
        return { ok: false, snap: null, stored: null, stage: 'snapshot', error, retried: false };
      }
      let result = await attempt(snap, false);
      if (!result.ok && result.stage === 'write' && retry) {
        let second = null;
        try {
          second = retry(result.error, snap);
        } catch (error) {
          return { ok: false, snap, stored: result.stored, stage: 'write', error, retried: false };
        }
        if (second !== null && second !== undefined) result = await attempt(second, true);
      }
      return result;
    }

    function report(result) {
      if (!settled) return;
      try { settled(result); } catch (err) { /* a reporting failure never stops the queue */ }
    }

    function request() {
      if (running) { again = true; return running; }
      // `running` is set before the first round starts, so a request made from inside a step joins this run.
      let done;
      const current = new Promise((resolve) => { done = resolve; });
      running = current;
      // The first round starts synchronously, so a page-hide handler still writes in time when sealing is synchronous.
      (async () => {
        let result = { ok: false, snap: null, stored: null, stage: 'snapshot', error: null, retried: false };
        try {
          do {
            again = false;
            result = await round();
            report(result);
          } while (again);
        } finally {
          running = null;
          again = false;
          done(result);
        }
      })();
      return current;
    }

    /** Resolves when no round is running or waiting. */
    async function idle() {
      while (running) await running;
    }

    return {
      request,
      idle,
      busy: () => running !== null,
      /** True while a request made during the running round still waits for its own round. */
      waiting: () => again,
    };
  }

  const PENDING = Object.freeze({ pending: true }); // "no copy written yet since the switch began"
  const CONFIRM_TRIES = 6;

  /**
   * Moves the stored copy from the key in use to `next` (another key, or null for plain text), all or nothing.
   * The caller's snapshot() must read the key through ctx (getKey) at the start of each round, and its report of
   * every successful round must call setWritten(the key that round used). ctx:
   *   getKey() / setKey(k)          the key the next round will use
   *   getWritten() / setWritten(k)  the key of the last copy written
   *   idle()                        resolves when no save is running or waiting
   *   save()                        saves now; resolves when its rounds are over
   *   saveAgain()                   records a change and saves; resolves true when that save was written
   *   uncertain()                   optional: true when a write since the switch began was reported as failed although
   *                                 it may have been written (a timeout)
   *   readBack()                    optional: 'next' or 'other' when the stored copy can be read back and is, or is
   *                                 not, in the form of `next`; anything else when it cannot be read
   *   wait(ms)                      optional: a pause between two confirming saves
   *   unconfirmed(key)              optional: told `next` while the stored copy may be under it without confirmation,
   *                                 and undefined once that is settled, so the caller never drops that key too early
   * `next` is left in use only when a copy under it is known to be written. If no write under it can have landed, the
   * previous key is back in use and the stored copy is still the previous one ('failed').
   * If a write under `next` may have landed without being confirmed, the stored copy is read back where that is
   * possible, and that decides. Where it is not, the previous key stays in use and saves under it are repeated until
   * two were written (the second also replaces the backup copy a host keeps): then nothing changed after all
   * ('failed'). If they cannot be written either, the outcome is 'unknown': the stored copy may be in either form.
   * After `next` is in effect, one more save, so a host that keeps the previous file as a backup holds the new form too.
   * Resolves 'done', 'backup-pending' (in effect; the second save failed), 'failed' or 'unknown'. Never rejects.
   */
  async function switchKey(ctx, next) {
    const prev = ctx.getKey();
    const before = ctx.getWritten();
    let began = false;
    const inEffect = () => began && ctx.getWritten() === next;
    const uncertain = () => began && typeof ctx.uncertain === 'function' && ctx.uncertain() === true;
    const hold = (key) => { if (typeof ctx.unconfirmed === 'function') ctx.unconfirmed(key); };
    const undo = () => {
      ctx.setKey(prev);
      if (began && ctx.getWritten() === PENDING) ctx.setWritten(before);
      hold(undefined);
      return 'failed';
    };
    const finish = async () => {
      ctx.setKey(next);
      hold(undefined);
      return (await ctx.saveAgain()) === true ? 'done' : 'backup-pending';
    };
    /** A write under `next` was reported as failed but may have landed. */
    const settle = async () => {
      ctx.setKey(prev);
      hold(next);
      let seen;
      try { seen = typeof ctx.readBack === 'function' ? ctx.readBack() : undefined; } catch (err) { seen = undefined; }
      if (seen === 'next') { ctx.setWritten(next); return finish(); }
      if (seen === 'other') return undo();
      let confirmed = 0;
      for (let i = 0; i < CONFIRM_TRIES && confirmed < 2; i++) {
        if (i > 0 && typeof ctx.wait === 'function') await ctx.wait(Math.min(8000, 500 * 2 ** (i - 1)));
        ctx.setKey(prev);
        if ((await ctx.saveAgain()) === true && ctx.getWritten() === prev) confirmed++;
      }
      if (confirmed >= 2) return undo();
      if (ctx.getWritten() === PENDING) ctx.setWritten(before);
      return 'unknown'; // `next` stays held by the caller: the stored copy may be under it
    };
    try {
      await ctx.idle();
      began = true;
      ctx.setWritten(PENDING);
      ctx.setKey(next);
      await ctx.save();
      if (!inEffect()) {
        ctx.setKey(prev);
        await ctx.idle(); // a round that started under `next` may still be writing
        if (!inEffect()) return uncertain() ? await settle() : undo();
      }
      return await finish();
    } catch (err) {
      if (inEffect()) { ctx.setKey(next); return 'backup-pending'; }
      if (uncertain()) { ctx.setKey(prev); hold(next); return 'unknown'; }
      return undo();
    }
  }

  return { createSaveQueue, switchKey };
});
