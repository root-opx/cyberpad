'use strict';
// js/core/master.js: the decisions of the master passphrase, tested directly (no page, no storage).
const test = require('node:test');
const assert = require('node:assert/strict');
const vault = require('../js/core/vault.js');
const store = require('../js/core/store.js');
const master = require('../js/core/master.js');

const ITER = vault.MIN_ITERATIONS;
const OLD = 'orange-kettle-violin-42';
const NEW = 'a-completely-new-phrase-7';
const ID = '0f8fad5b-d9cb-469f-a165-70867728950e';

const stateText = (body) => store.serialize({ notes: [store.createNote(body, 1, ID)], settings: store.validateSettings(null), activeId: ID });
const seal = async (key, text) => vault.seal(key, text, 'state');

// ------------------------------------------------------------------ keys

test('createMasterKey enforces the 12-character minimum itself, whatever the dialog checked', async () => {
  for (const bad of ['', 'short', 'elevenchars', 'x'.repeat(11), null, undefined, 123456789012, ['a-long-enough-passphrase']]) {
    await assert.rejects(master.createMasterKey(bad, ITER), vault.VaultError, String(bad));
  }
  // Eight characters make a note key, but never a master key.
  assert.ok(await vault.createKey('8-chars!', ITER));
  await assert.rejects(master.createMasterKey('8-chars!', ITER), /at least 12 characters/);
  await assert.rejects(master.createMasterKey('x'.repeat(1025), ITER), vault.VaultError);
  const key = await master.createMasterKey('x'.repeat(12), ITER);
  assert.equal(key.key.extractable, false);
  assert.equal(key.iterations, ITER);
  assert.equal(typeof key.salt, 'string');
  const other = await master.createMasterKey('x'.repeat(12), ITER);
  assert.notEqual(other.salt, key.salt, 'a fresh salt every time');
});

// ------------------------------------------------------- opening a copy

test('openEnvelope: the state, or a refusal that never says why', async () => {
  const key = await vault.createKey(OLD, ITER);
  const env = await seal(key, stateText('hello'));
  const ok = await master.openEnvelope(OLD, env);
  assert.equal(ok.state.notes[0].body, 'hello');
  assert.equal(ok.keyInfo.key.extractable, false);
  assert.deepEqual(Object.keys(ok).sort(), ['keyInfo', 'state', 'unsupported'], 'the decrypted text is not handed out');
  assert.deepEqual(await master.openEnvelope(NEW, env), { state: null, unsupported: false });
  const bytes = Buffer.from(env.data, 'base64');
  bytes[3] ^= 1;
  assert.deepEqual(await master.openEnvelope(OLD, { ...env, data: bytes.toString('base64') }), { state: null, unsupported: false }, 'damaged data reads as a wrong passphrase');
  assert.deepEqual(await master.openEnvelope(OLD, null), { state: null, unsupported: false });
  assert.deepEqual(await master.openEnvelope('', env), { state: null, unsupported: false });
  assert.deepEqual(await master.openEnvelope(OLD, { ...env, iter: 1 }), { state: null, unsupported: false });
});

test('openEnvelope: the right passphrase over something that is not a plain state is "unsupported", not a wrong attempt', async () => {
  const key = await vault.createKey(OLD, ITER);
  const nested = store.makeVaultEnvelope(await seal(key, stateText('inner')));
  for (const text of ['', 'null', '[]', '{broken', '{"v":99}', nested, '{"app":"cyberpad-vault"}', '{"kdf":"x"}']) {
    assert.deepEqual(await master.openEnvelope(OLD, await seal(key, text)), { state: null, unsupported: true }, text.slice(0, 20));
  }
});

test('openEnvelope opens an envelope too large to be stored: a kept copy can always be unlocked', async () => {
  const key = await vault.createKey(OLD, ITER);
  const env = await seal(key, stateText('x'.repeat(5000)));
  assert.throws(() => store.makeVaultEnvelope(env, 1000), (e) => e instanceof store.StoreError && e.reason === 'too-large', 'it cannot be written within this limit');
  assert.equal((await master.openEnvelope(OLD, env)).state.notes[0].body.length, 5000, 'but it opens');
});

test('openCopies with two passphrases: which copy opens, and when the caller has to ask', async () => {
  const oldKey = await vault.createKey(OLD, ITER);
  const newKey = await vault.createKey(NEW, ITER);
  const older = await seal(oldKey, stateText('older copy'));
  const newer = await seal(newKey, stateText('newer copy'));
  const sameKeyOlder = await seal(newKey, stateText('previous save'));
  const both = [{ envelope: newer, source: 'main' }, { envelope: older, source: 'backup' }];

  // A change of passphrase that did not finish: main under the new one, backup under the old one.
  const withNew = await master.openCopies(NEW, both);
  assert.equal(withNew.opened.source, 'main');
  assert.equal(withNew.opened.state.notes[0].body, 'newer copy');
  assert.equal(withNew.older, false);
  const withOld = await master.openCopies(OLD, both);
  assert.equal(withOld.opened.source, 'backup');
  assert.equal(withOld.opened.state.notes[0].body, 'older copy');
  assert.equal(withOld.older, true, 'the main copy is well formed and merely did not open: ask before replacing it');
  // Neither passphrase.
  assert.deepEqual(await master.openCopies('neither-of-the-two-00', both), { opened: null, unsupported: false, older: false });

  // The usual case: both copies under one key, main opens.
  const usual = await master.openCopies(NEW, [{ envelope: newer, source: 'main' }, { envelope: sameKeyOlder, source: 'backup' }]);
  assert.equal(usual.opened.source, 'main');
  assert.equal(usual.older, false);
  // Main damaged, backup opens: also "older", since nothing tells damage from another passphrase.
  const bytes = Buffer.from(newer.data, 'base64');
  bytes[0] ^= 1;
  const damaged = await master.openCopies(NEW, [{ envelope: { ...newer, data: bytes.toString('base64') }, source: 'main' }, { envelope: sameKeyOlder, source: 'backup' }]);
  assert.equal(damaged.opened.source, 'backup');
  assert.equal(damaged.older, true);
  // No main envelope at all (it was unreadable as an envelope): the backup opening is not "older".
  const only = await master.openCopies(OLD, [{ envelope: older, source: 'backup' }]);
  assert.equal(only.opened.source, 'backup');
  assert.equal(only.older, false);
  // Main opens but holds something unreadable, backup opens.
  const odd = await seal(oldKey, '{"v":99}');
  const mixed = await master.openCopies(OLD, [{ envelope: odd, source: 'main' }, { envelope: older, source: 'backup' }]);
  assert.equal(mixed.opened.source, 'backup');
  assert.equal(mixed.unsupported, true);
  assert.equal(mixed.older, false, 'the main copy did open with this passphrase');
  // Nothing to try.
  for (const none of [[], null, undefined, [null], [{ envelope: null, source: 'main' }]]) {
    assert.deepEqual(await master.openCopies(OLD, none), { opened: null, unsupported: false, older: false });
  }
});

// -------------------------------------------------------------- backoff

test('backoff: nothing for four wrong attempts, then 2 s doubling to 60 s, reset by a right one', () => {
  let now = 1000000;
  const b = master.createBackoff(() => now);
  for (let i = 1; i <= 4; i++) { b.fail(); assert.equal(b.wait(), 0, `attempt ${i}`); }
  const expected = [2000, 4000, 8000, 16000, 32000, 60000, 60000, 60000];
  for (const ms of expected) {
    b.fail();
    assert.equal(b.wait(), ms);
    now += ms - 1;
    assert.equal(b.wait(), 1, 'still waiting one millisecond before the end');
    now += 1;
    assert.equal(b.wait(), 0);
  }
  assert.equal(b.fails, 12);
  b.fail();
  assert.equal(b.wait(), 60000);
  b.reset();
  assert.equal(b.wait(), 0);
  assert.equal(b.fails, 0);
  for (let i = 1; i <= 4; i++) { b.fail(); assert.equal(b.wait(), 0); }
  b.fail();
  assert.equal(b.wait(), 2000, 'after a reset the count starts again');
  // Two counters do not share anything.
  assert.equal(master.createBackoff(() => now).wait(), 0);
});

// ----------------------------------------------------------- another tab

const VAULT_TEXT = '{"app":"cyberpad-vault","v":1,"kdf":"PBKDF2-SHA256","iter":600000,"salt":"AAAAAAAAAAAAAAAAAAAAAA==","iv":"AAAAAAAAAAAAAAAA","data":"AAAAAAAAAAAAAAAAAAAAAAAA"}';
const VAULT_TEXT_2 = VAULT_TEXT.replace('"iv":"AAAAAAAAAAAAAAAA"', '"iv":"BBBBBBBBBBBBBBBB"');
const PLAIN = stateText('plain');

test('tabChange: plain tabs keep the old warning; anything with a master passphrase blocks this tab', () => {
  const quiet = { masterOn: false, masterEver: false, starting: false };
  // No master passphrase on either side.
  assert.equal(master.tabChange({ ...quiet, newValue: PLAIN }), 'notice');
  assert.equal(master.tabChange({ ...quiet, newValue: null }), 'notice');
  assert.equal(master.tabChange({ ...quiet, newValue: '{broken' }), 'notice');
  // The other tab set one: this tab still holds plain state and no key.
  assert.equal(master.tabChange({ ...quiet, newValue: VAULT_TEXT }), 'block');
  // A damaged or altered envelope still counts as one.
  assert.equal(master.tabChange({ ...quiet, newValue: '{"app":"cyberpad-vault"}' }), 'block');
  assert.equal(master.tabChange({ ...quiet, newValue: '{"app":"Cyberpad-Vault","kdf":"x","data":"y"}' }), 'block');
  // This tab has a key: the other tab changed the passphrase, removed it, locked, or just saved.
  for (const newValue of [VAULT_TEXT, VAULT_TEXT_2, PLAIN, null, '']) {
    assert.equal(master.tabChange({ masterOn: true, masterEver: true, starting: false, newValue }), 'block');
  }
  // This tab had one earlier (removed here, or a change was tried), or is waiting on the unlock screen.
  assert.equal(master.tabChange({ masterOn: false, masterEver: true, starting: false, newValue: PLAIN }), 'block');
  assert.equal(master.tabChange({ masterOn: false, masterEver: false, starting: true, newValue: PLAIN }), 'block');
  // Only a literal true counts as involved.
  assert.equal(master.tabChange({ masterOn: 'yes', masterEver: 1, starting: {}, newValue: PLAIN }), 'notice');
});

test('storedMark and writeAllowed: a write is refused when the stored copy changed kind, or is another envelope', () => {
  const none = master.storedMark(null);
  const plain = master.storedMark(PLAIN);
  const v1 = master.storedMark(VAULT_TEXT);
  const v2 = master.storedMark(VAULT_TEXT_2);
  assert.equal(none, 'none');
  assert.equal(plain, 'plain');
  assert.ok(v1.startsWith('vault:') && v2.startsWith('vault:') && v1 !== v2, 'two saves differ by their IV');
  assert.ok(v1.length <= 'vault:'.length + 160, 'the mark is the head of the envelope (salt, IV, the first ciphertext characters), never the whole text');
  assert.ok(master.storedMark(`${VAULT_TEXT.slice(0, -2)}${'A'.repeat(4000)}"}`).length <= 166);
  assert.equal(master.storedMark(undefined), 'none');
  assert.equal(master.storedMark('{broken'), 'plain');
  assert.equal(master.storedMark(stateText('the word cyberpad-vault in a note')), 'plain', 'a note holding the marker is still plain notes');

  // Plain to plain, also from nothing and after the storage was emptied: as always.
  for (const [a, b] of [[none, none], [none, plain], [plain, plain], [plain, none]]) assert.equal(master.writeAllowed(a, b), true);
  // This tab knows plain text, but an envelope is stored now: another tab set a passphrase.
  assert.equal(master.writeAllowed(plain, v1), false);
  assert.equal(master.writeAllowed(none, v1), false);
  // This tab knows an envelope, but plain text (or nothing) is stored: removed, or cleared, elsewhere.
  assert.equal(master.writeAllowed(v1, plain), false);
  assert.equal(master.writeAllowed(v1, none), false);
  // The same envelope this tab wrote: go on. Another one: another tab saved, changed the passphrase or locked.
  assert.equal(master.writeAllowed(v1, v1), true);
  assert.equal(master.writeAllowed(v1, v2), false);
  // Setting a passphrase in this tab: plain is stored, and this tab knows that. The switch is allowed.
  assert.equal(master.writeAllowed(plain, master.storedMark(PLAIN)), true);
});

// ------------------------------------------- outcome of a failed write

test('mayHaveLanded: only refusals the store reports are certain', () => {
  assert.equal(master.mayHaveLanded('write', 'timeout'), true);
  assert.equal(master.mayHaveLanded('write', null), true, 'an error of an unknown kind is not proof that nothing was written');
  for (const reason of ['quota', 'too-large', 'host', 'refused']) assert.equal(master.mayHaveLanded('write', reason), false, reason);
  for (const stage of ['seal', 'snapshot', 'blocked', null]) assert.equal(master.mayHaveLanded(stage, 'timeout'), false, 'nothing was sent');
});

test('switchResult: what each outcome of set, change and remove tells the user', () => {
  for (const action of ['set', 'change', 'remove']) {
    const done = master.switchResult(action, 'done');
    assert.deepEqual([done.inEffect, done.error, done.keepOpen], [true, false, false]);
    const pending = master.switchResult(action, 'backup-pending');
    assert.deepEqual([pending.inEffect, pending.error, pending.keepOpen], [true, true, false]);
    assert.match(pending.text, /until the next save succeeds/);
    const failed = master.switchResult(action, 'failed');
    assert.deepEqual([failed.inEffect, failed.error, failed.keepOpen], [false, true, true]);
    assert.match(failed.text, /nothing changed/);
    const unknown = master.switchResult(action, 'unknown');
    assert.deepEqual([unknown.inEffect, unknown.error, unknown.keepOpen], [false, true, false]);
    assert.match(unknown.text, /could not be confirmed/);
    assert.doesNotMatch(unknown.text, /nothing changed/, '"nothing changed" is never said when the write may have landed');
    assert.match(unknown.text, /[Kk]eep/, 'and it says which passphrase to keep');
    assert.equal(new Set([done.text, pending.text, failed.text, unknown.text]).size, 4);
  }
  // Anything unexpected reads as "not confirmed", never as success or as "nothing changed".
  for (const odd of [undefined, null, '', 'ok', true, 'DONE', { refused: 'x' }]) {
    assert.equal(master.switchResult('set', odd).outcome, 'unknown');
    assert.equal(master.switchResult('set', odd).inEffect, false);
  }
  assert.equal(master.switchResult('toString', 'done').text, master.switchResult('change', 'done').text);
  assert.equal(master.switchResult('__proto__', 'failed').keepOpen, true);
});

// ---------------------------------------------------------- lock flag

test('the lock flag is one of six constants, and anything else reads as no flag', () => {
  assert.deepEqual([...master.FLAG_VALUES], ['1', 'clip', 'failed', 'unknown', 'clip failed', 'clip unknown']);
  const seen = new Set();
  for (const clip of [false, true]) {
    for (const change of [null, 'failed', 'unknown']) {
      const v = master.encodeLockFlag({ clip, change });
      assert.ok(master.FLAG_VALUES.includes(v), v);
      seen.add(v);
      assert.deepEqual(master.decodeLockFlag(v), { skipBoot: true, clip, change });
    }
  }
  assert.equal(seen.size, 6);
  assert.equal(master.encodeLockFlag(), '1');
  // Only constants ever come out, whatever goes in.
  for (const odd of [{ clip: 'yes', change: 'done' }, { clip: 1, change: 'note title' }, { change: 'backup-pending' }, { change: { toString: () => 'failed' } }]) {
    assert.equal(master.encodeLockFlag(odd), '1');
  }
  for (const bad of [null, undefined, '', '0', 'true', ' clip', 'clip ', 'failed clip', 'clip clip', 'CLIP', 'unknown failed', '1 clip', 42, {}, 'a note title']) {
    assert.deepEqual(master.decodeLockFlag(bad), { skipBoot: false, clip: false, change: null }, String(bad));
  }
});

test('a damaged envelope counts as an envelope for another tab and for the write check, like everywhere else', () => {
  const quiet = { masterOn: false, masterEver: false, starting: false };
  for (const damaged of [VAULT_TEXT.slice(0, -20), `${VAULT_TEXT}x`, `﻿${VAULT_TEXT}`, VAULT_TEXT.slice(0, 40)]) {
    assert.equal(store.claimsVaultText(damaged), true);
    assert.equal(master.tabChange({ ...quiet, newValue: damaged }), 'block');
    const mark = master.storedMark(damaged);
    assert.ok(mark.startsWith('vault:'));
    assert.equal(master.writeAllowed(master.storedMark(PLAIN), mark), false, 'a plain tab does not write over it');
    assert.equal(master.writeAllowed(master.storedMark(VAULT_TEXT), mark), mark === master.storedMark(VAULT_TEXT), 'nor a tab that knows another envelope');
  }
  // A plain state with the marker inside a note is plain to all of them.
  const marked = stateText('{"app":"cyberpad-vault"} in a note');
  assert.equal(master.tabChange({ ...quiet, newValue: marked }), 'notice');
  assert.equal(master.storedMark(marked), 'plain');
  assert.equal(master.storedMark(`${marked}x`), 'plain');
});

test('after an outcome that could not be confirmed: two written saves in the previous form settle it, once', () => {
  const prev = { key: 'previous' };
  const other = { key: 'new' };
  const a = master.createSettler(prev);
  assert.equal(a.saved(prev), false, 'one save: the backup copy may still be in the other form');
  assert.equal(a.saved(prev), true, 'two: main and backup are in the previous form');
  assert.equal(a.saved(prev), false, 'said once');
  assert.equal(a.saved(prev), false);
  // A save under another key (a new change went through) ends it without settling.
  const b = master.createSettler(prev);
  assert.equal(b.saved(prev), false);
  assert.equal(b.saved(other), false);
  assert.equal(b.saved(prev), false);
  assert.equal(b.saved(prev), false);
  // Plain text as the previous form (a Set that could not be confirmed).
  const c = master.createSettler(null);
  assert.equal(c.saved(null), false);
  assert.equal(c.saved(null), true);
  const d = master.createSettler(null);
  assert.equal(d.saved(other), false);
  assert.equal(d.saved(null), false);
  assert.equal(d.saved(null), false);
  // Two keys with the same content are still two keys.
  const e = master.createSettler(prev);
  assert.equal(e.saved({ key: 'previous' }), false);
  assert.equal(e.saved(prev), false);
});

test('settledText says what is in use, per action', () => {
  assert.match(master.settledText('set'), /no master passphrase is set/);
  assert.match(master.settledText('change'), /the previous master passphrase is the one in use/);
  assert.match(master.settledText('remove'), /still stored encrypted/);
  assert.equal(master.settledText('constructor'), master.settledText('change'));
  assert.equal(master.settledText(undefined), master.settledText('change'));
});
