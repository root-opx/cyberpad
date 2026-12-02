'use strict';
// The master passphrase: the whole stored state as one encrypted envelope.
// Round trips through the real vault, store and save queue, the all-or-nothing key switch, and static checks on the page code.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vault = require('../js/core/vault.js');
const store = require('../js/core/store.js');
const { createSaveQueue, switchKey } = require('../js/core/savequeue.js');
const master = require('../js/core/master.js');

const ITER = vault.MIN_ITERATIONS; // keep tests fast; the app uses DEFAULT_ITERATIONS
const PASS = 'orange-kettle-violin-42';
const ID = '0f8fad5b-d9cb-469f-a165-70867728950e';
const ID2 = '7c9e6679-7425-40de-944b-e07fc1f90ae7';
const tick = () => new Promise((r) => setImmediate(r));

/** What the page does for one save under a master key. */
async function sealState(keyInfo, text) {
  return store.makeVaultEnvelope(await vault.seal(keyInfo, text, 'state'));
}

/** What the page does to open one stored envelope: decrypt, then validate like any stored copy. */
async function openState(pass, stored) {
  const envelope = store.parseVaultEnvelope(stored);
  if (!envelope) return null;
  const { text } = await vault.unlock(pass, envelope, 'state');
  const copy = store.pickStored(text, null);
  return copy.kind === 'state' && copy.source === 'main' ? copy.state : null;
}

function sampleState() {
  const plain = { ...store.createNote('# Engagement\ninternal host 10.0.0.5 #pentest', 1000, ID), folder: 'Client A', pinned: true, history: [{ t: 900, body: 'older text' }] };
  const script = { ...store.createNote('print("hi")', 2000, ID2), lang: 'python' };
  return { notes: [plain, script], settings: { ...store.validateSettings(null), theme: 'amber', collapsedFolders: ['Client A'] }, activeId: ID2 };
}

// ------------------------------------------------------------- round trip

test('state -> envelope -> state: everything comes back, and nothing of it is readable in the stored text', async () => {
  const state = sampleState();
  const key = await vault.createKey(PASS, ITER);
  const stored = await sealState(key, store.serialize(state));

  assert.equal(store.isVaultEnvelope(stored), true);
  assert.deepEqual(Object.keys(JSON.parse(stored)), ['app', 'v', 'kdf', 'iter', 'salt', 'iv', 'data']);
  for (const leak of ['Engagement', '10.0.0.5', 'pentest', 'Client A', 'python', 'amber', 'older text', ID, ID2, 'notes', 'settings']) {
    assert.ok(!stored.includes(leak), `"${leak}" is not in the stored text`);
  }
  // The stored text is never notes to any of the plain readers.
  assert.equal(store.parseStored(stored).error, 'vault');
  assert.equal(store.pickState(stored, null).source, 'none');
  assert.equal(store.pickStored(stored, null).kind, 'vault');

  const back = await openState(PASS, stored);
  assert.deepEqual(back.notes, state.notes);
  assert.deepEqual(back.settings, state.settings);
  assert.equal(back.activeId, state.activeId);
});

test('a fresh IV on every save, the same salt for the same key', async () => {
  const key = await vault.createKey(PASS, ITER);
  const text = store.serialize(sampleState());
  const saves = [];
  for (let i = 0; i < 12; i++) saves.push(JSON.parse(await sealState(key, text)));
  assert.equal(new Set(saves.map((s) => s.iv)).size, 12);
  assert.equal(new Set(saves.map((s) => s.data)).size, 12, 'the same state never gives the same ciphertext');
  assert.equal(new Set(saves.map((s) => s.salt)).size, 1);
  const other = await vault.createKey(PASS, ITER);
  assert.notEqual(other.salt, key.salt, 'a new key (set or change) has a new salt, even for the same passphrase');
});

test('a wrong passphrase is refused, with the same error as damaged data', async () => {
  const key = await vault.createKey(PASS, ITER);
  const stored = await sealState(key, store.serialize(sampleState()));
  let wrong = null;
  await assert.rejects(openState('orange-kettle-violin-43', stored), (e) => { wrong = e; return e instanceof vault.VaultError; });
  const env = JSON.parse(stored);
  const bytes = Buffer.from(env.data, 'base64');
  bytes[5] ^= 1;
  const damaged = JSON.stringify({ ...env, data: bytes.toString('base64') });
  let broken = null;
  await assert.rejects(openState(PASS, damaged), (e) => { broken = e; return e instanceof vault.VaultError; });
  assert.equal(wrong.message, broken.message, 'the two cannot be told apart');
  await assert.rejects(openState('', stored), vault.VaultError);
  await assert.rejects(openState('x'.repeat(1025), stored), vault.VaultError);
});

test('an envelope that fails validation is not even tried', async () => {
  const key = await vault.createKey(PASS, ITER);
  const env = JSON.parse(await sealState(key, store.serialize(sampleState())));
  for (const bad of [{ ...env, iter: 5000001 }, { ...env, iter: 99999 }, { ...env, extra: true }, { ...env, kdf: 'none' }, { ...env, salt: 'AAAA' }]) {
    assert.equal(await openState(PASS, JSON.stringify(bad)), null);
    assert.equal(store.pickStored(JSON.stringify(bad), null).unreadable, true);
  }
});

test('a note or backup ciphertext wrapped as an envelope does not open as the state', async () => {
  const key = await vault.createKey(PASS, ITER);
  const text = store.serialize(sampleState());
  for (const purpose of ['note', 'backup']) {
    const forged = store.makeVaultEnvelope(await vault.seal(key, text, purpose));
    await assert.rejects(openState(PASS, forged), vault.VaultError, purpose);
  }
  // And the state ciphertext is not accepted as a note's cipher that the note unlock would open.
  const cipher = store.validateEnvelope(store.parseVaultEnvelope(await sealState(key, text)));
  await assert.rejects(vault.unlock(PASS, cipher), vault.VaultError);
});

test('decrypted text that is not a plain state is refused: empty, null, damaged, or another envelope', async () => {
  const key = await vault.createKey(PASS, ITER);
  const inner = await sealState(key, store.serialize(sampleState()));
  for (const text of ['', 'null', '[]', '{broken', '{"v":99}', inner, '{"app":"cyberpad-vault"}']) {
    assert.equal(await openState(PASS, await sealState(key, text)), null, JSON.stringify(text.slice(0, 20)));
  }
});

test('a note with its own passphrase stays encrypted inside the encrypted state', async () => {
  const noteKey = await vault.createKey('note-passphrase-1', ITER);
  const cipher = await vault.seal(noteKey, 'the inner secret');
  const sealedNote = { ...store.createNote('', 5, ID), cipher, body: 'plaintext kept only in memory' };
  const master = await vault.createKey(PASS, ITER);
  const stored = await sealState(master, store.serialize({ notes: [sealedNote], settings: store.validateSettings(null), activeId: ID }));
  const back = await openState(PASS, stored);
  assert.equal(back.notes[0].body, '', 'the master unlock gives no plaintext of that note');
  assert.deepEqual(back.notes[0].cipher, cipher);
  await assert.rejects(vault.unlock(PASS, back.notes[0].cipher), vault.VaultError, 'the master passphrase does not open it');
  assert.equal((await vault.unlock('note-passphrase-1', back.notes[0].cipher)).text, 'the inner secret');
});

test('main does not open but the backup does: the backup is the copy to use', async () => {
  const key = await vault.createKey(PASS, ITER);
  const older = await sealState(key, store.serialize({ ...sampleState(), activeId: ID }));
  const newer = JSON.parse(await sealState(key, store.serialize(sampleState())));
  const bytes = Buffer.from(newer.data, 'base64');
  bytes[0] ^= 1;
  const damagedMain = JSON.stringify({ ...newer, data: bytes.toString('base64') });
  const picked = store.pickStored(damagedMain, older);
  assert.equal(picked.kind, 'vault');
  assert.ok(picked.main && picked.backup, 'both are well-formed envelopes: only the passphrase can tell which one opens');
  await assert.rejects(vault.unlock(PASS, picked.main, 'state'), vault.VaultError);
  assert.equal((await openState(PASS, older)).activeId, ID);
});

// ------------------------------------------------- the save queue with real encryption

/** The page's save path in miniature: a state, a key in use, a store that keeps main and the previous main. */
function page({ failWrites = () => false } = {}) {
  const w = {
    state: { ...sampleState(), notes: [store.createNote('v0', 1, ID)], activeId: ID },
    seq: 0, saved: 0, key: null, written: null, main: null, bak: null, writes: 0, labels: [],
  };
  w.edit = (body) => { w.state.notes[0].body = body; w.seq += 1; };
  w.queue = createSaveQueue({
    snapshot: () => ({ seq: w.seq, text: store.serialize(w.state), key: w.key }),
    seal: (snap) => (snap.key ? sealState(snap.key, snap.text) : snap.text),
    write: async (stored, snap) => {
      await tick();
      w.writes += 1;
      if (failWrites(w.writes, snap)) throw new Error('disk full');
      w.bak = w.main;
      w.main = stored;
    },
    settled: (r) => { if (r.ok) { w.saved = r.snap.seq; w.written = r.snap.key; w.labels.push('Saved'); } else w.labels.push('Not saved'); },
  });
  w.save = () => w.queue.request().then((r) => r.ok);
  w.ctx = {
    getKey: () => w.key,
    setKey: (k) => { w.key = k; },
    getWritten: () => w.written,
    setWritten: (k) => { w.written = k; },
    idle: () => w.queue.idle(),
    save: () => w.save(),
    saveAgain: () => { w.seq += 1; return w.save(); },
  };
  return w;
}

test('with a master key only envelopes are written, and edits during a save are in the last one', async () => {
  const w = page();
  w.key = await vault.createKey(PASS, ITER);
  const first = w.save();
  w.edit('typed while the first save was being encrypted');
  w.save();
  await tick();
  w.edit('typed while it was being written');
  const last = w.save();
  assert.equal(await first, true);
  await last;
  await w.queue.idle();
  assert.equal(store.isVaultEnvelope(w.main), true);
  assert.equal(store.isVaultEnvelope(w.bak), true);
  assert.ok(!w.main.includes('typed while'));
  assert.equal((await openState(PASS, w.main)).notes[0].body, 'typed while it was being written');
  assert.equal(w.saved, w.seq, 'nothing is left unsaved');
  assert.ok(w.writes <= 3, 'requests during a save share one more round');
});

test('a failed encrypted save keeps the previous copy and is reported; the next change saves', async () => {
  let failing = false;
  const w = page({ failWrites: () => failing });
  w.key = await vault.createKey(PASS, ITER);
  assert.equal(await w.save(), true);
  const good = w.main;
  failing = true;
  w.edit('not saved yet');
  assert.equal(await w.save(), false);
  assert.equal(w.main, good, 'the last good copy is untouched');
  assert.equal(w.labels[w.labels.length - 1], 'Not saved');
  assert.notEqual(w.saved, w.seq, 'the change still counts as unsaved');
  failing = false;
  w.edit('saved now');
  assert.equal(await w.save(), true);
  assert.equal((await openState(PASS, w.main)).notes[0].body, 'saved now');
  assert.equal(w.saved, w.seq);
});

// ------------------------------------------------- setting, changing, removing: all or nothing

test('set: after two saves the main copy and the backup copy are both ciphertext', async () => {
  const w = page();
  assert.equal(await w.save(), true);
  assert.equal(await w.save(), true);
  assert.equal(store.pickStored(w.main, w.bak).kind, 'state', 'plain before');
  const key = await vault.createKey(PASS, ITER);
  assert.equal(await switchKey(w.ctx, key), 'done');
  assert.equal(w.key, key);
  assert.equal(store.isVaultEnvelope(w.main), true);
  assert.equal(store.isVaultEnvelope(w.bak), true, 'the second save replaced the plain backup');
  assert.ok(!w.main.includes('"notes"') && !w.bak.includes('"notes"'));
  assert.equal((await openState(PASS, w.main)).notes[0].body, 'v0');
});

test('set: when the first save fails nothing changes: no key in use, the stored copy still the plain one', async () => {
  const w = page({ failWrites: (n) => n >= 2 });
  assert.equal(await w.save(), true);
  const before = w.main;
  const key = await vault.createKey(PASS, ITER);
  assert.equal(await switchKey(w.ctx, key), 'failed');
  assert.equal(w.key, null, 'the new key is not in use');
  assert.equal(w.written, null);
  assert.equal(w.main, before);
  assert.equal(store.pickStored(w.main, w.bak).kind, 'state');
});

test('set: when only the second save fails the passphrase is in effect, and that is said', async () => {
  const w = page({ failWrites: (n) => n === 3 });
  assert.equal(await w.save(), true);
  const key = await vault.createKey(PASS, ITER);
  assert.equal(await switchKey(w.ctx, key), 'backup-pending');
  assert.equal(w.key, key, 'the key matches what is stored as the main copy');
  assert.equal(store.isVaultEnvelope(w.main), true);
  assert.notEqual(w.saved, w.seq, 'still counted as unsaved, so the next save (or the close check) retries');
  assert.equal(await w.save(), true);
  assert.equal(store.isVaultEnvelope(w.bak), true);
});

test('change: a new salt and key; the old passphrase no longer opens either copy', async () => {
  const w = page();
  const oldKey = await vault.createKey(PASS, ITER);
  w.key = oldKey;
  w.written = oldKey;
  assert.equal(await w.save(), true);
  const newKey = await vault.createKey('a-completely-new-phrase-7', ITER);
  assert.equal(await switchKey(w.ctx, newKey), 'done');
  assert.equal(w.key, newKey);
  assert.notEqual(JSON.parse(w.main).salt, oldKey.salt);
  for (const copy of [w.main, w.bak]) {
    await assert.rejects(openState(PASS, copy), vault.VaultError);
    assert.equal((await openState('a-completely-new-phrase-7', copy)).notes[0].body, 'v0');
  }
});

test('change: when the save fails the old key stays in use and the old passphrase still opens the stored copy', async () => {
  const w = page({ failWrites: (n) => n >= 2 });
  const oldKey = await vault.createKey(PASS, ITER);
  w.key = oldKey;
  w.written = oldKey;
  assert.equal(await w.save(), true);
  const before = w.main;
  const newKey = await vault.createKey('a-completely-new-phrase-7', ITER);
  assert.equal(await switchKey(w.ctx, newKey), 'failed');
  assert.equal(w.key, oldKey);
  assert.equal(w.written, oldKey);
  assert.equal(w.main, before);
  assert.equal((await openState(PASS, w.main)).notes[0].body, 'v0');
});

test('remove: plain text only after it is written; a failed save leaves the envelope and the key', async () => {
  let failing = true;
  const w = page({ failWrites: (n) => failing && n >= 2 });
  const key = await vault.createKey(PASS, ITER);
  w.key = key;
  w.written = key;
  assert.equal(await w.save(), true);
  const before = w.main;
  assert.equal(await switchKey(w.ctx, null), 'failed');
  assert.equal(w.key, key, 'still encrypted with the same key');
  assert.equal(w.main, before);
  assert.equal(store.isVaultEnvelope(w.main), true);
  failing = false;
  assert.equal(await switchKey(w.ctx, null), 'done');
  assert.equal(w.key, null);
  assert.equal(store.pickStored(w.main, w.bak).kind, 'state');
  assert.equal(store.pickStored(w.bak, null).kind, 'state', 'the backup copy is plain again too');
  assert.equal(store.pickStored(w.main, null).state.notes[0].body, 'v0');
});

test('switch under fire: edits and failures at every point never leave the key and the stored copy apart', async () => {
  let seed = 99;
  const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  const keyA = await vault.createKey(PASS, ITER);
  const keyB = await vault.createKey('a-completely-new-phrase-7', ITER);
  for (let run = 0; run < 25; run++) {
    const failAt = new Set([2, 3, 4, 5, 6].filter(() => rnd() < 0.4));
    const w = page({ failWrites: (n) => failAt.has(n) });
    const from = [null, keyA][run % 2];
    const to = [keyA, keyB, null][run % 3];
    if (from === to) continue;
    w.key = from;
    w.written = from;
    assert.equal(await w.save(), true); // write 1 always succeeds: the copy "before"
    const before = w.main;
    const switching = switchKey(w.ctx, to);
    // Edits and saves land at random moments while the switch is running.
    for (let i = 0; i < 6; i++) {
      for (let t = 0; t < Math.floor(rnd() * 3); t++) await tick();
      w.edit(`edit ${run}.${i}`);
      w.save();
    }
    const outcome = await switching;
    await w.queue.idle();
    const formOf = (text) => (store.isVaultEnvelope(text) ? JSON.parse(text).salt : 'plain');
    const formFor = (key) => (key ? key.salt : 'plain');
    assert.ok(['done', 'backup-pending', 'failed'].includes(outcome));
    assert.equal(w.key, outcome === 'failed' ? from : to, `run ${run}: the key in use follows the outcome`);
    if (outcome === 'failed') {
      // Nothing under the new key was ever stored: the copy is the one from before, or a later save under the old key.
      assert.ok(w.main === before || formOf(w.main) === formFor(from), `run ${run}: stored copy still in the old form`);
    } else {
      assert.ok(formOf(w.main) === formFor(to), `run ${run}: stored copy in the new form`);
    }
    // Whatever happened, the next successful save is under the key in use.
    failAt.clear();
    w.edit('final');
    assert.equal(await w.save(), true);
    assert.equal(formOf(w.main), formFor(w.key));
  }
});

// ------------------------------------------------- a save that lands but is reported as failed (a timeout)

/**
 * The same page model with a host that can lie: `lands(n, snap)` true makes write n reach the disk and then
 * report a timeout. `readable` says whether the stored copy can be read back (browser) or not (desktop).
 */
function lyingPage({ lands = () => false, fails = () => false, readable = false } = {}) {
  const w = page({ failWrites: () => false });
  w.uncertain = false;
  w.unconfirmed = undefined;
  w.waits = [];
  w.queue = createSaveQueue({
    snapshot: () => ({ seq: w.seq, text: store.serialize(w.state), key: w.key }),
    seal: (snap) => (snap.key ? sealState(snap.key, snap.text) : snap.text),
    write: async (stored, snap) => {
      await tick();
      w.writes += 1;
      if (fails(w.writes, snap)) throw Object.assign(new Error('disk full'), { reason: 'host' });
      w.bak = w.main;
      w.main = stored;
      if (lands(w.writes, snap)) throw Object.assign(new Error('timeout'), { reason: 'timeout' });
    },
    settled: (r) => {
      if (r.ok) { w.saved = r.snap.seq; w.written = r.snap.key; } else if (master.mayHaveLanded(r.stage, r.error.reason)) w.uncertain = true;
    },
  });
  const formOf = (text) => (store.isVaultEnvelope(text) ? JSON.parse(text).salt : 'plain');
  w.formOf = formOf;
  w.formFor = (key) => (key ? key.salt : 'plain');
  Object.assign(w.ctx, {
    uncertain: () => w.uncertain,
    wait: async (ms) => { w.waits.push(ms); },
    unconfirmed: (key) => { w.unconfirmed = key; },
  });
  if (readable) w.ctx.readBack = () => (w.next === undefined ? undefined : (formOf(w.main) === w.formFor(w.next) ? 'next' : 'other'));
  w.switchTo = (next) => { w.next = next; w.uncertain = false; return switchKey(w.ctx, next); };
  return w;
}

test('set: the first save lands but reports a timeout (desktop, no read-back): the old form is written twice before "nothing changed"', async () => {
  const w = lyingPage({ lands: (n) => n === 2 });
  assert.equal(await w.save(), true);
  const key = await vault.createKey(PASS, ITER);
  const outcome = await w.switchTo(key);
  assert.equal(outcome, 'failed');
  assert.equal(w.key, null, 'the previous form stays in use in memory');
  assert.equal(w.formOf(w.main), 'plain', 'and it is what is stored');
  assert.equal(w.formOf(w.bak), 'plain', 'in the backup copy too: the envelope that landed is gone from both');
  assert.equal(w.writes, 4, 'the lying save, then two confirming saves');
  assert.equal(w.unconfirmed, undefined, 'the new key is let go only now');
});

test('set: the same timeout where the stored copy can be read back (browser): the stored copy decides', async () => {
  const w = lyingPage({ lands: (n) => n === 2, readable: true });
  assert.equal(await w.save(), true);
  const key = await vault.createKey(PASS, ITER);
  assert.equal(await w.switchTo(key), 'done');
  assert.equal(w.key, key, 'it was written, so the new key is the one in use');
  assert.equal(store.isVaultEnvelope(w.main) && store.isVaultEnvelope(w.bak), true);
  // And when the read-back shows the old form, nothing changed.
  const v = lyingPage({ readable: true });
  assert.equal(await v.save(), true);
  v.queue = createSaveQueue({
    snapshot: () => ({ seq: v.seq, text: store.serialize(v.state), key: v.key }),
    seal: (snap) => (snap.key ? sealState(snap.key, snap.text) : snap.text),
    write: async () => { await tick(); throw Object.assign(new Error('timeout'), { reason: 'timeout' }); },
    settled: (r) => { if (!r.ok && master.mayHaveLanded(r.stage, r.error.reason)) v.uncertain = true; },
  });
  assert.equal(await v.switchTo(await vault.createKey(PASS, ITER)), 'failed');
  assert.equal(v.key, null);
  assert.equal(v.formOf(v.main), 'plain');
});

test('change and remove: a first save that lands but reports a timeout is undone by two saves under the old key', async () => {
  for (const kind of ['change', 'remove']) {
    const w = lyingPage({ lands: (n) => n === 2 });
    const oldKey = await vault.createKey(PASS, ITER);
    w.key = oldKey;
    w.written = oldKey;
    assert.equal(await w.save(), true);
    const next = kind === 'change' ? await vault.createKey('a-completely-new-phrase-7', ITER) : null;
    assert.equal(await w.switchTo(next), 'failed', kind);
    assert.equal(w.key, oldKey, kind);
    assert.equal(w.formOf(w.main), oldKey.salt, `${kind}: main is under the old key again`);
    assert.equal(w.formOf(w.bak), oldKey.salt, `${kind}: and so is the backup`);
    assert.equal((await openState(PASS, w.main)).notes[0].body, 'v0');
  }
});

test('when the confirming saves cannot be written either, the outcome is unknown: old key in memory, new key not dropped', async () => {
  const w = lyingPage({ lands: (n) => n === 2, fails: (n) => n > 2 });
  const oldKey = await vault.createKey(PASS, ITER);
  w.key = oldKey;
  w.written = oldKey;
  assert.equal(await w.save(), true);
  const next = await vault.createKey('a-completely-new-phrase-7', ITER);
  assert.equal(await w.switchTo(next), 'unknown');
  assert.equal(w.key, oldKey, 'the previous key stays in use');
  assert.equal(w.unconfirmed, next, 'the new key is kept: the stored copy may be under it');
  assert.equal(w.formOf(w.main), next.salt, 'which here it is');
  assert.ok(w.waits.length >= 4 && w.waits.every((ms, i) => i === 0 || ms >= w.waits[i - 1]), 'bounded tries with a growing pause');
  assert.ok(w.writes <= 2 + 6, 'and they stop');
  assert.equal(w.written, oldKey, 'the mark of the last confirmed copy is not left half-set');
});

test('a timeout on the second save: the change is in effect, and said to be waiting for the backup copy', async () => {
  const w = lyingPage({ lands: (n) => n === 3 });
  assert.equal(await w.save(), true);
  const key = await vault.createKey(PASS, ITER);
  assert.equal(await w.switchTo(key), 'backup-pending');
  assert.equal(w.key, key);
  assert.equal(store.isVaultEnvelope(w.main), true);
});

test('lands-but-reports-failure at every step, with and without read-back: memory and disk never end apart without saying so', async () => {
  const keyA = await vault.createKey(PASS, ITER);
  const keyB = await vault.createKey('a-completely-new-phrase-7', ITER);
  for (const readable of [false, true]) {
    for (const [from, to] of [[null, keyA], [keyA, keyB], [keyA, null]]) {
      for (let lie = 2; lie <= 5; lie++) {
        for (const alsoFail of [0, lie + 1, lie + 2]) {
          const w = lyingPage({ lands: (n) => n === lie, fails: (n) => alsoFail !== 0 && n === alsoFail, readable });
          w.key = from;
          w.written = from;
          assert.equal(await w.save(), true);
          const outcome = await w.switchTo(to);
          await w.queue.idle();
          const label = `readable=${readable} lie=${lie} fail=${alsoFail} -> ${outcome}`;
          if (outcome === 'done') {
            assert.equal(w.key, to, label);
            assert.equal(w.formOf(w.main), w.formFor(to), label);
          } else if (outcome === 'backup-pending') {
            assert.equal(w.key, to, label);
            assert.equal(w.formOf(w.main), w.formFor(to), label);
          } else if (outcome === 'failed') {
            assert.equal(w.key, from, label);
            assert.equal(w.formOf(w.main), w.formFor(from), `${label}: "nothing changed" is only said when the stored copy is in the old form`);
          } else {
            assert.equal(outcome, 'unknown', label);
            assert.equal(w.key, from, label);
            assert.equal(w.unconfirmed, to, label);
          }
        }
      }
    }
  }
});

// -------------------------------------------------------------- static checks
// The decisions themselves are tested directly in master-core.test.js, savequeue.test.js and store.test.js.
// These checks pin how the page code uses them: the order of steps, and that nothing bypasses them.

const root = path.join(__dirname, '..');
const app = fs.readFileSync(path.join(root, 'js', 'app.js'), 'utf8');
// The version tag on script and stylesheet addresses (see tests/asset-version.test.js) is left out here.
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8').replace(/\?v=[0-9.]+"/g, '"');
const css = fs.readFileSync(path.join(root, 'css', 'style.css'), 'utf8');

function slice(text, from, to) {
  const a = text.indexOf(from);
  assert.ok(a >= 0, from);
  const b = text.indexOf(to, a + from.length);
  assert.ok(b > a, to);
  return text.slice(a, b);
}

const masterCode = slice(app, '// ------------------------------------------------------ master passphrase', '// ------------------------------------------------------------- rendering');

/** Every console call in a piece of source, as the text of its arguments. */
function consoleCalls(src) {
  const out = [];
  for (const m of src.matchAll(/console\.[a-zA-Z]+\(/g)) {
    let depth = 1;
    let i = m.index + m[0].length;
    while (i < src.length && depth > 0) { if (src[i] === '(') depth++; else if (src[i] === ')') depth--; i++; }
    out.push(src.slice(m.index + m[0].length, i - 1));
  }
  return out;
}

test('every console call in the page code is a fixed label and an error name: never an error object, a passphrase, a key or text', () => {
  const calls = consoleCalls(app);
  assert.ok(calls.length > 30);
  const name = /^'[a-z ]+', (errName\((err|e)\)|err && err\.name|res\.error && res\.error\.name|reason \|\| \(err && err\.name\)|err instanceof PlatformError \? err\.reason : \(err && err\.name\))$/;
  for (const args of calls) assert.match(args, name, args);
  assert.doesNotMatch(app, /console\.(log|info|debug|warn|table|dir|trace)\b/);
  for (const file of ['savequeue.js', 'vault.js', 'master.js', 'store.js']) {
    assert.doesNotMatch(fs.readFileSync(path.join(root, 'js', 'core', file), 'utf8'), /console\./, file);
  }
});

test('the unlock screen is static markup filled with text nodes only', () => {
  assert.doesNotMatch(app, /innerHTML|insertAdjacentHTML|outerHTML|document\.write|createContextualFragment|DOMParser/);
  assert.doesNotMatch(masterCode, /\.style\b|setAttribute\('style'/);
  // Each text element of the screen is only ever given text.
  for (const el of ['masterIntro', 'masterNotice', 'masterError', 'masterUnlock', 'masterRetry']) {
    const uses = [...app.matchAll(new RegExp(`els\\.${el}\\.([A-Za-z]+)`, 'g'))].map((m) => m[1]);
    assert.ok(uses.length > 0, el);
    for (const prop of uses) assert.ok(['textContent', 'hidden', 'disabled', 'focus', 'addEventListener'].includes(prop), `${el}.${prop}`);
  }
  const screen = slice(html, '<div id="master-lock"', '<div id="boot"');
  assert.match(screen, /<input id="master-pass" type="password" autocomplete="current-password" maxlength="1024">/);
  assert.equal((screen.match(/<input\b/g) || []).length, 1, 'one field: the passphrase');
  assert.doesNotMatch(screen, /\sstyle\s*=|\son[a-z]+\s*=|<script|<a\b|href=/i);
  const show = slice(app, 'function showMasterScreen(mode) {', 'function hideMasterScreen() {');
  assert.match(show, /els\.app\.hidden = true;\n\s+els\.app\.inert = true;/);
  assert.match(show, /document\.title = 'CyberPad';/);
  // Every notice of the screen is a constant of the page code.
  const modes = slice(app, 'const MASTER_MODES = {', '  const LOCK_FLAG');
  for (const mode of ['start', 'locking', 'unsaved', 'partial', 'held', 'conflict', 'closed', 'nokeep']) assert.match(modes, new RegExp(`\\n    ${mode}: \\{`), mode);
  assert.doesNotMatch(modes, /\$\{/, 'no notice is built from data');
});

test('the unlock screen and the Vault mark use the colour tokens only', () => {
  const rules = slice(css, '/* The master unlock screen covers the whole window', '.field {');
  assert.doesNotMatch(rules, /#[0-9a-fA-F]{3,8}\b|rgb\(|hsl\(/);
  const used = new Set([...rules.matchAll(/var\(--([a-z-]+)\)/g)].map((m) => m[1]));
  for (const token of used) assert.ok(['void', 'panel', 'raise', 'line', 'ink', 'dim', 'hot', 'cool', 'warn', 'fs-s', 'fs-xs'].includes(token), token);
  assert.match(rules, /\.masterlock \{[^}]*z-index: 85;/, 'above the app, the toasts (60), the drop zone (70) and the boot screen (80)');
  assert.match(app, /els\.stVault\.hidden = !masterOn\(\);/);
});

test('Alt+L is handled before the dialog and palette checks, and locks the whole app when a master passphrase is set', () => {
  const keys = slice(app, 'function onGlobalKeydown(e) {', 'function wireEvents() {');
  const altL = keys.indexOf("e.code === 'KeyL'");
  assert.ok(altL > 0);
  assert.ok(altL < keys.indexOf('if (els.modal.open) return;'), 'before the dialog check');
  assert.ok(altL < keys.indexOf('if (els.palette.open) return;'), 'before the palette check');
  assert.ok(altL < keys.indexOf('if (appLocked()) return;'), 'and before the locked-page check');
  assert.match(keys, /if \(e\.altKey && !mod && !e\.shiftKey && e\.code === 'KeyL'\) \{ e\.preventDefault\(\); lockNow\(\); return; \}/);
  assert.equal(keys.split('KeyL').length - 1, 1, 'one handler for Alt+L');
  const lockNow = slice(app, 'function lockNow(reason) {', 'function commitEditor()');
  assert.match(lockNow, /if \(appLocked\(\)\) return undefined;\n\s+if \(masterOn\(\)\) return lockApp\(\);\n\s+return lockAll\(reason\);/);
  assert.ok(app.includes("C('Vault', 'Lock CyberPad now', () => lockNow(), 'Alt L', masterOn()),"));
  assert.match(app, /const appLocked = \(\) => M\.locked \|\| M\.locking \|\| M\.held;/);
});

test('the master commands are in Vault and nothing with an optional first parameter is passed bare', () => {
  assert.ok(app.includes("C('Vault', 'Set master passphrase…', () => setMasterPassphrase(), null, !masterOn()),"));
  assert.ok(app.includes("C('Vault', 'Change master passphrase…', () => changeMasterPassphrase(), null, masterOn()),"));
  assert.ok(app.includes("C('Vault', 'Remove master passphrase…', () => removeMasterPassphrase(), null, masterOn()),"));
  const bare = /,\s*(lockNow|lockAll|lockApp|lockInPage|showMasterScreen|retryLockedSave|setMasterPassphrase|changeMasterPassphrase|removeMasterPassphrase|switchMasterKey|reloadLocked|blockWindow|onStorageEvent|noteAfterUnlock|holdCovered|askAtStart)\s*[,)]/.exec(app);
  assert.equal(bare && bare[0], null, 'never handed over as a listener or callback: an Event would become the first argument');
  assert.match(app, /els\.masterRetry\.addEventListener\('click', \(\) => \{ retryLockedSave\(\); \}\);/);
  assert.match(app, /window\.addEventListener\('storage', \(e\) => \{ onStorageEvent\(e\); \}\);/);
  // With a master passphrase the wording says what locks: the app, not only the encrypted notes.
  assert.ok(app.includes("'Lock CyberPad when the window is hidden'"));
  assert.ok(app.includes('`CyberPad now locks after ${S.settings.autoLockMinutes} min without activity.`'));
});

test('the lock path: editor, state, seal and save, linked files, then the reload', () => {
  const lock = slice(app, 'async function lockApp() {', 'async function lockInPage() {');
  const order = ["showMasterScreen('locking')", 'commitEditor();', 'await flushSeals();', 'await saveRound();', 'await linkedFilesIdle(5000);', 'reloadLocked();', 'await lockInPage();'];
  let at = -1;
  for (const step of order) {
    const next = lock.indexOf(step, at + 1);
    assert.ok(next > at, `${step} comes in order`);
    at = next;
  }
  assert.match(lock, /if \(clean\) \{ reloadLocked\(\); return; \}/, 'a reload only after a clean save');
  assert.match(lock, /if \(!res\.ok \|\| res\.snap\.key === null\) break;/, 'a save that failed, or was not encrypted, is never clean');
  assert.match(lock, /clean = !hasUnsavedChanges\(\);/);
  assert.match(lock, /if \(outcome === 'failed' \|\| outcome === 'unknown'\) M\.changeNote = \{ action, outcome \};/, 'a change that failed while the lock waited is said after the unlock');
  // Also when the passphrase is not on after all (a Set that failed): said as soon as the page is uncovered.
  const notOn = slice(lock, 'if (!masterOn()) {', 'commitEditor();');
  assert.ok(notOn.indexOf('renderAll();') < notOn.indexOf('noteAfterUnlock();'));
  const note = slice(app, 'function noteAfterUnlock(note = M.changeNote) {', 'async function isMasterPassphrase(pass) {');
  assert.match(note, /^function noteAfterUnlock\(note = M\.changeNote\) \{\n\s+M\.changeNote = null;/, 'cleared before anything else: never shown twice, never for a later lock');
  assert.match(slice(app, 'function blockWindow(mode) {', 'function onStorageEvent(e) {'), /M\.changeNote = null;/);
  assert.match(slice(app, 'function linkedFilesIdle(ms) {', 'async function lockApp() {'), /Promise\.race\(\[files\.queue\.idle\(\), new Promise\(/, 'the wait for linked files is bounded');
  const reload = slice(app, 'function reloadLocked() {', 'function showMasterScreen(mode)');
  assert.match(reload, /markLockReload\(\);\n\s+location\.reload\(\);/);
  assert.equal(app.split('location.reload()').length - 1, 1, 'one reload, in one place');
  assert.doesNotMatch(app, /location\.(href|assign|replace|hash|search)\b/, 'the page never navigates and puts nothing in a URL');
});

test('a lock that cannot save: the envelope object is kept and the page cleared; a lock that cannot seal clears nothing', () => {
  const inPage = slice(app, 'async function lockInPage() {', 'function holdCovered() {');
  assert.match(inPage, /blob = await vault\.seal\(key, serializeState\(\), 'state'\);/, 'kept as the object from vault.seal: not subject to the stored-text limit');
  assert.doesNotMatch(inPage, /makeVaultEnvelope|sealState\(/, 'so a state too large to store can still be unlocked');
  assert.ok(inPage.indexOf("blob = await vault.seal(key, serializeState(), 'state');") < inPage.indexOf('wipePage();'), 'sealed first, cleared after');
  assert.ok(inPage.indexOf('if (blob === null) { holdCovered(); return; }') < inPage.indexOf('wipePage();'), 'nothing is cleared when there is no sealed copy');
  assert.ok(inPage.indexOf('M.locked = true;') < inPage.indexOf('wipePage();'));
  assert.match(inPage, /M\.keyInfo = null;/, 'the master key is dropped once the page is cleared');
  assert.doesNotMatch(inPage, /location\.reload|reloadLocked/, 'no reload while the changes are not stored');

  const held = slice(app, 'function holdCovered() {', 'function wipePage() {');
  assert.doesNotMatch(held, /wipePage|S\.notes = |M\.keyInfo = null/, 'held: the notes and the key stay');
  assert.match(held, /M\.held = true;/);
  const submit = slice(app, 'async function onMasterSubmit(e) {', 'function wireMasterScreen() {');
  assert.match(submit, /if \(M\.held\) \{\n\s+right = await isMasterPassphrase\(pass\);/, 'held: uncovered only by the current passphrase');
  assert.match(submit, /const res = await master\.openEnvelope\(pass, M\.blob\);/, 'the kept envelope is opened as the object, never re-parsed from text');

  const wipe = slice(app, 'function wipePage() {', 'function blockWindow(mode) {');
  for (const cleared of ['M.gen += 1;', 'S.notes = [];', 'S.activeId = null;', 'S.keys.clear();', 'S.plain.clear();', 'S.meta.clear();', "els.editor.value = '';", 'clearHl();', 'clearMirror();',
    'els.preview', 'els.noteList', 'els.tagList', 'els.toasts', 'els.modal', 'els.paletteList', 'els.search', 'els.findInput', "document.title = 'CyberPad';", 'forgetFileState(n.id)', 'S.pendingDelete = null;', 'S.trash = [];', 'S.templates = [];', 'themeDraft = null;']) {
    assert.ok(wipe.includes(cleared), `${cleared} is cleared`);
  }
  const blob = slice(app, 'async function writeLockedBlob() {', 'function restoreFromBlob(opened) {');
  assert.match(blob, /const text = store\.makeVaultEnvelope\(M\.blob\);/, 'Try again writes the kept envelope, nothing else');
  assert.ok(blob.indexOf('guardWrite();') < blob.indexOf('await platform.saveState(text);'));
  assert.match(blob, /if \(M\.conflict \|\| !S\.storageOk\) return 'conflict';/, 'never written over another tab\'s copy');
  assert.match(blob, /return 'too-large';/);
  const retry = slice(app, 'async function retryLockedSave() {', 'async function writeLockedBlob() {');
  assert.match(retry, /if \(result === 'saved'\) \{ reloadLocked\(\); return; \}/);
  assert.match(retry, /'too-large': TOO_LARGE_SEALED,/, 'a state too large to store gets its own message');
});

test('while locking, locked or held nothing is rendered, announced, titled, opened, exported, imported or saved from a cleared page', () => {
  for (const fn of ['renderAll', 'renderEditor', 'renderList', 'renderTags', 'updateStatus']) {
    assert.match(app, new RegExp(`function ${fn}\\(\\) \\{\\n\\s+if \\(appLocked\\(\\)\\) return;`), fn);
  }
  assert.match(slice(app, 'function renderPreview(force = false) {', 'if (isLocked(note))'), /if \(appLocked\(\)\) return;/);
  assert.match(slice(app, 'function toast(message', 'els.toasts.append(t);'), /if \(appLocked\(\)\) return h\('div'\);/);
  assert.match(slice(app, 'function showDialog({', 'hideSeltools();'), /if \(appLocked\(\)\) return Promise\.resolve\(null\);/, 'no dialog opens');
  assert.match(slice(app, 'async function exportOut(', 'const res = await platform.exportFile'), /if \(appLocked\(\)\) return null;/);
  assert.match(slice(app, 'function saveRound() {', 'function saveNow() {'), /if \(M\.locked\) return Promise\.resolve\(NOT_SAVED\);/);
  assert.match(slice(app, 'snapshot() {', 'seal:'), /if \(M\.locked\) throw new Error\('locked'\);/, 'a cleared state is never serialized for a save');
  const afterPrint = slice(app, 'function afterPrint() {', 'async function exportBackup() {');
  assert.match(afterPrint, /document\.title = note && !appLocked\(\) \?/, 'printing never puts a note name back in the title');
  // Flows that wait on something re-check after the wait: the page may have been cleared meanwhile.
  const imp = slice(app, 'async function importFiles(files) {', '  // ----');
  assert.equal(imp.split('if (gone()) return;').length - 1, 2);
  assert.match(imp, /if \(\(!count && !templatesAdded\) \|\| gone\(\)\) return;/);
  const unlock = slice(app, 'async function onUnlockSubmit(e) {', '// ------------------------------------------------------ master passphrase');
  assert.ok(unlock.indexOf('if (gen !== M.gen || appLocked() || noteById(note.id) !== note)') < unlock.indexOf('S.keys.set(note.id, keyInfo);'), 'a note unlock in flight restores no key or text after the page was cleared');
  const seal = slice(app, 'async function sealWithNewPassphrase(', 'async function encryptActive()');
  assert.equal(seal.split('if (gen !== M.gen) return null;').length - 1, 4);
  assert.ok(seal.lastIndexOf('if (gen !== M.gen) return null;') < seal.indexOf('commit(keyInfo, cipher, text, more);'));
  assert.ok(seal.indexOf('const more = extra ? await extra(keyInfo) : undefined;') < seal.lastIndexOf('if (gen !== M.gen) return null;'), 'the images are sealed before the last check and the commit');
  const bak = slice(app, 'async function exportEncryptedBackup() {', 'function unlockBackupDialog(');
  assert.ok(bak.split('gen !== M.gen || appLocked()').length - 1 >= 4);
  assert.match(slice(app, 'async function hashFile(file) {', '// JWT'), /if \(gen !== M\.gen \|\| appLocked\(\)\) return;/);
});

test('the lock flag holds one of a few constants, is read once, and skips the boot animation', () => {
  assert.match(slice(app, 'function bootSequence() {', 'const kb ='), /if \(M\.skipBoot \|\| !S\.settings\.boot \|\| reducedMotion\.matches\) \{ resolve\(\); return; \}/);
  assert.match(app, /const lockFlag = takeLockFlag\(\);\n\s+M\.skipBoot = lockFlag\.skipBoot;/);
  const flag = slice(app, "const LOCK_FLAG = 'cyberpad.skipBoot';", 'function reloadLocked() {');
  assert.match(flag, /try \{\n\s+sessionStorage\.setItem\(LOCK_FLAG, master\.encodeLockFlag\(\{ clip: clip\.pending, change: M\.changeNote \? M\.changeNote\.outcome : null \}\)\);\n\s+\} catch \(e\) \{/, 'only a constant from master.encodeLockFlag is written, inside try/catch');
  assert.match(flag, /const v = sessionStorage\.getItem\(LOCK_FLAG\);\n\s+if \(v !== null\) sessionStorage\.removeItem\(LOCK_FLAG\);\n\s+return master\.decodeLockFlag\(v\);/);
  assert.equal(app.split('sessionStorage.').length - 1, 3, 'sessionStorage is used for this flag only');
  assert.equal(app.replace(flag, '').split('sessionStorage').length - 1, 0);
});

test('audit: every write of the state to storage', () => {
  // platform.saveState: the save queue (sealed first when a master key is in use) and the kept envelope of a failed lock.
  const saves = [...app.matchAll(/platform\.saveState\(([^)]*)\)/g)].map((m) => m[1]);
  assert.deepEqual(saves.sort(), ['stored', 'text']);
  const queue = slice(app, 'const saveQueue = window.NP.savequeue.createSaveQueue({', 'function refusedWrite() {');
  assert.match(queue, /seal: \(snap\) => \(snap\.key \? sealState\(snap\.key, snap\.text\) : snap\.text\),/);
  assert.match(queue, /if \(snap\.key && !stored\.startsWith\(VAULT_PREFIX\)\) throw refusedWrite\(\);\n[^\n]*\n\s+if \(!S\.storageOk \|\| M\.blocked\) throw refusedWrite\(\);\n\s+guardWrite\(\);[^\n]*\n\s+return platform\.saveState\(stored\);/,
    'last checks before storage: sealed when a key is in use, and not over another tab\'s change');
  assert.match(queue, /let text = serializeState\(\);\n[^\n]*\n\s+return \{ seq: S\.changeSeq, text, key: M\.keyInfo \};/, 'the key is captured with the snapshot');
  assert.match(queue, /return \{ seq: S\.changeSeq, text: serializeState\(\{ notes: plan\.notes, trash: plan\.trash \}\), key: snap\.key \};/, 'the storage-full retry is sealed under the same key');
  assert.match(app, /async function sealState\(keyInfo, text\) \{\n\s+return store\.makeVaultEnvelope\(await vault\.seal\(keyInfo, text, 'state'\)\);/);
  // serializeState feeds the queue (its retry with the lists of store.planRoom), the lock's own seal, the size check
  // before a passphrase is set, and the snapshot once more when the bin's size check (fitBinForSave) let notes go.
  // That check only measures the text the snapshot built: it stores nothing and returns only whether the bin changed.
  assert.equal(app.split('serializeState()').length - 1, 4);
  assert.equal(app.split('serializeState(').length - 1, 5);
  const fit = slice(app, 'function fitBinForSave(key, text) {', 'function settleRoomPlan(ok) {');
  assert.doesNotMatch(fit, /platform\.saveState|vault\.seal|sealState|serializeState|return (?!false;|true;)[^;]/, 'the bin size check writes nothing and hands no text on');
  assert.equal(app.split('store.serialize(').length - 1, 1);
  // quarantine: once, with the raw stored text read at start-up. Decrypted text has no path to it.
  assert.deepEqual([...app.matchAll(/platform\.quarantine\(([^)]*)\)/g)].map((m) => m[1]), ['loaded.main']);
  // localStorage in the page code: the theme name, and beside it the Custom theme's nine colours (or their removal). Nothing of the notes.
  assert.deepEqual([...app.matchAll(/localStorage\.[A-Za-z]+\(([^)]*)\)/g)].map((m) => m[1]),
    ["'cyberpad.theme', setting", "'cyberpad.theme.custom', line", "'cyberpad.theme.custom'"]);
  const hint = slice(app, 'function rememberTheme(setting) {', 'function applySettings() {');
  assert.match(hint, /const colours = store\.validCustomTheme\(S\.settings\.customTheme\);\n\s+const line = colours \? themeCore\.formatLine\(colours\) : '';/, 'the line is built from validated colours only');
  // Saving stops everywhere when storageOk goes off: the queue's only entry, and the kept envelope.
  assert.match(slice(app, 'function saveRound() {', 'function saveNow() {'), /if \(!S\.storageOk\) \{ setSaveState\('error', 'Not saving'\); return Promise\.resolve\(NOT_SAVED\); \}/);
  assert.equal(app.split('saveQueue.request()').length - 1, 1, 'one way into the queue');
});

test('another tab: the event and the write itself both go through master.js, and a blocked window saves nothing', () => {
  const ev = slice(app, 'function onStorageEvent(e) {', 'function guardWrite() {');
  assert.match(ev, /master\.tabChange\(\{ newValue: e\.newValue, masterOn: masterOn\(\), masterEver: M\.ever, starting: M\.start !== null \}\)/);
  assert.match(ev, /if \(verdict === 'block'\) \{ blockWindow\('conflict'\); return; \}/);
  assert.match(ev, /toast\('Your notes were changed in another tab\. Reload this page before editing here, or one tab will overwrite the other\.', 'error'\);/, 'without a master passphrase anywhere: the warning as before');
  const guard = slice(app, 'function guardWrite() {', 'async function retryLockedSave() {');
  assert.match(guard, /if \(master\.writeAllowed\(M\.storedMark, master\.storedMark\(current\)\)\) return;\n\s+S\.storageOk = false;/);
  assert.match(guard, /throw err;/);
  const block = slice(app, 'function blockWindow(mode) {', 'function onStorageEvent(e) {');
  assert.ok(block.indexOf('S.storageOk = false;') < block.indexOf('wipePage();'), 'saving goes off first');
  assert.match(block, /M\.keyInfo = null;/);
  assert.match(block, /M\.blob = null;/);
  const init = slice(app, 'async function init() {', '\n  init();');
  assert.ok(init.indexOf("window.addEventListener('storage'") < init.indexOf('await load();'), 'listening before the notes are read, also on the unlock screen');
  assert.match(app, /if \(!platform\.isDesktop\) M\.storedMark = master\.storedMark\(res\.stored\);/, 'the mark follows this tab\'s own writes');
});

test('start-up: an envelope is opened only through the unlock screen, and a copy that is not the protected one is never saved unasked', () => {
  const load = slice(app, 'async function load() {', '// ------------------------------------------------------------ encryption');
  assert.match(load, /const picked = store\.pickStored\(loaded\.main, loaded\.backup\);/);
  assert.doesNotMatch(load, /store\.pickState\(|parseStored\(/, 'the plain-only chooser is not used at start-up');
  assert.ok(load.indexOf('await unlockAtStart(picked)') < load.indexOf('platform.quarantine('), 'nothing is set aside before the passphrase opens a copy');
  assert.match(load, /if \(picked\.downgraded\) \{ ask = source === 'backup' \? 'downgraded' : 'downgraded-empty';/);
  assert.match(load, /if \(opened\.older\) ask = 'older';/);
  // When there is something to ask, load() returns before settle() runs, with saving off.
  const asking = slice(load, 'if (ask) {', 'return { source, ask: null');
  assert.match(asking, /S\.storageOk = false;\n\s+return \{ source, ask, settle:/);
  assert.ok(load.indexOf('const settle = async () => {') < load.indexOf('platform.quarantine('), 'setting aside happens only inside settle()');
  assert.match(load, /if \(!kept && \(asked \|\| \(!platform\.isDesktop && store\.claimsVaultText\(loaded\.main\)\)\)\) \{\n\s+blockWindow\('nokeep'\);/,
    'a copy that cannot be kept aside is never overwritten: after the question on both platforms, and in the browser whenever it claims to be a vault');
  assert.match(load, /settle: \(\) => \{ S\.storageOk = storageOk; return settle\(true\); \}/);
  assert.doesNotMatch(app, /store\.isVaultEnvelope\(/, 'the page asks "does it claim to be a vault" in one way only: store.claimsVaultText');

  const init = slice(app, 'async function init() {', '\n  init();');
  assert.ok(init.indexOf('wireMasterScreen();') < init.indexOf('await load();'));
  assert.ok(init.indexOf('await load();') < init.indexOf('wireEvents();'), 'no shortcut, palette or note list exists while the unlock screen waits');
  assert.ok(init.indexOf('await load();') < init.indexOf('renderAll();'));
  assert.ok(init.indexOf('await load();') < init.indexOf('files.started = true;'), '"Open with" files wait for the unlock');
  const order = ['if (!(await askAtStart(started.ask))) { blockWindow(\'closed\'); return; }', 'first = await started.settle();', 'if (first.resave) persistNow();', 'startLinkedFiles(source);'];
  let at = -1;
  for (const step of order) { const next = init.indexOf(step, at + 1); assert.ok(next > at, step); at = next; }
  const ask = slice(app, 'async function askAtStart(ask) {', '// ------------------------------------------------------------- rendering');
  assert.match(ask, /return res === 'go';/, 'Esc, a closed dialog and "Close without changing anything" all change nothing');
  assert.ok(ask.includes('Opened the older copy; it may use the previous passphrase.'));
  assert.ok(ask.includes('The master passphrase is no longer set.'));

  assert.match(app, /const MASTER_WRONG = 'Wrong passphrase, or the saved notes are damaged\.';/);
  const submit = slice(app, 'async function onMasterSubmit(e) {', 'function wireMasterScreen() {');
  assert.ok(submit.indexOf('masterBlocked()') < submit.indexOf('master.openCopies('), 'the wait is checked before any key is derived');
  assert.match(submit, /else \{ M\.backoff\.fail\(\); els\.masterError\.textContent = MASTER_WRONG; \}/, 'only a refused passphrase counts as a wrong attempt');
  assert.match(submit, /els\.masterPass\.value = '';/);
  assert.equal(submit.split('refocusPass(els.masterPass);').length - 1, 2, 'after a refusal the field has focus with its text selected');
});

test('set, change and remove: one place makes master keys, the current passphrase is checked first, and the result text comes from master.js', () => {
  assert.equal(store.MASTER_MIN_PASSPHRASE, 12);
  assert.equal(vault.MIN_PASSPHRASE, 8);
  assert.equal(masterCode.split('master.createMasterKey(').length - 1, 2, 'set and change');
  assert.doesNotMatch(masterCode, /vault\.createKey\(/, 'no master key is made any other way');
  assert.equal(app.split("newPassphraseFields('mp', store.MASTER_MIN_PASSPHRASE").length - 1, 2);
  const change = slice(app, 'async function changeMasterPassphrase() {', 'async function removeMasterPassphrase() {');
  assert.ok(change.indexOf('await checkCurrentMaster(current.input)') < change.indexOf("switchMasterKey(keyInfo, 'change')"));
  assert.match(change, /if \(wrong\) return \{ refused: wrong, focus: current\.input \};/);
  const remove = slice(app, 'async function removeMasterPassphrase() {', 'async function askAtStart(ask) {');
  assert.ok(remove.indexOf('if (!sure.checked)') < remove.indexOf("switchMasterKey(null, 'remove')"), 'plain text only after the explicit confirmation');
  assert.ok(remove.indexOf('await checkCurrentMaster(current.input)') < remove.indexOf("switchMasterKey(null, 'remove')"));
  assert.equal(app.split('switchMasterKey(null').length - 1, 1, 'one place turns encryption off');
  const run = slice(app, 'async function runMasterChange(', 'async function setMasterPassphrase() {');
  assert.match(run, /const result = master\.switchResult\(action, got\);\n\s+if \(result\.keepOpen\) \{ err\.textContent = result\.text; return undefined; \}/);
  assert.match(run, /if \(got\.focus\) refocusPass\(got\.focus\);/);
  const sw = slice(app, 'async function switchMasterKey(next, action) {', 'function currentMasterField(id) {');
  assert.match(sw, /window\.NP\.savequeue\.switchKey\(\{/);
  for (const hook of ['uncertain: () => M.uncertain,', 'readBack: () => readBackForm(next),', 'wait: (ms) =>']) assert.ok(sw.includes(hook), hook);
  // A switch that is still finishing after the page was cleared or blocked puts no key back into memory.
  assert.match(sw, /const live = \(\) => gen === M\.gen && !M\.blocked;/);
  assert.match(sw, /setKey: \(key\) => \{ if \(live\(\)\) M\.keyInfo = key; \},/);
  assert.doesNotMatch(app, /unconfirmedKey/, 'no key is kept anywhere but M.keyInfo');
  // After an outcome that could not be confirmed, two written saves in the previous form are announced as settled.
  assert.match(sw, /if \(outcome === 'unknown' && live\(\)\) M\.settler = \{ action, count: master\.createSettler\(prev\) \};/);
  assert.match(app, /if \(count\.saved\(res\.snap\.key\)\) \{ M\.settler = null; toast\(master\.settledText\(action\), 'info'\); \}/);
  // Held, and encryption itself fails: its own notice, a prompt before leaving, and never a wrong attempt.
  const probe = slice(app, 'async function isMasterPassphrase(pass) {', 'const reasonOf');
  assert.match(probe, /try \{\n\s+probe = await vault\.seal\(key, '', 'state'\);\n\s+\} catch \(err\) \{/);
  assert.match(app, /if \(stuck\) \{ showMasterScreen\('stuck'\); return; \}/);
  assert.match(app, /\|\| M\.held; \/\/ held: the notes exist only in this page/);
  assert.match(slice(app, 'function releaseHeld() {', 'function wipePage() {'), /drainOpens\(\);/);
  assert.match(app, /if \(master\.mayHaveLanded\(res\.stage, reasonOf\(res\.error\)\)\) M\.uncertain = true;/);
  const set = slice(app, 'async function setMasterPassphrase() {', 'async function changeMasterPassphrase() {');
  assert.ok(set.indexOf('store.fitsSealed(') < set.indexOf('showDialog({'), 'refused up front when the notes would not fit once sealed');
  const exp = slice(app, 'async function exportBackup() {', 'async function exportEncryptedBackup() {');
  assert.ok(exp.indexOf('if (masterOn())') > 0 && exp.indexOf('if (masterOn())') < exp.indexOf('backupText()'), 'the plain backup asks first when a master passphrase is set');
});

test('"Saved" only after the copy is written: a save in flight counts as pending', () => {
  assert.match(slice(app, 'function pendingWrites() {', 'function queuedWrites() {'), /return queuedWrites\(\) \|\| saveQueue\.busy\(\);/);
  assert.match(slice(app, 'function persistNow() {', 'const NOT_SAVED'), /if \(S\.storageOk && !M\.locked\) setSaveState\('writing'\);/);
  assert.match(app, /setSaveState\('error', 'Too large'\);/);
});
