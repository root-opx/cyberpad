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

// -------------------------------------------------------------- static checks

const root = path.join(__dirname, '..');
const app = fs.readFileSync(path.join(root, 'js', 'app.js'), 'utf8');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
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

test('no passphrase, key, envelope or note text in any console call', () => {
  const calls = consoleCalls(app);
  assert.ok(calls.length > 20);
  for (const args of calls) {
    assert.doesNotMatch(args, /pass|keyInfo|\bkey\b|\.value|blob|M\.|plain|body|titleOf|serialize|envelope|\.text\b|stored/i, args);
  }
  // In the master passphrase code and the save path every log line is a fixed label and an error name.
  const savePath = slice(app, 'const VAULT_PREFIX', 'function schedulePersist()');
  const strict = [...consoleCalls(masterCode), ...consoleCalls(savePath)];
  assert.ok(strict.length >= 8);
  for (const args of strict) {
    assert.match(args, /^'[a-z ]+', (errName\((err|e)\)|res\.error && res\.error\.name|reason \|\| \(err && err\.name\))$/, args);
  }
  assert.doesNotMatch(masterCode, /console\.(log|info|debug|warn|table|dir)/);
  assert.doesNotMatch(fs.readFileSync(path.join(root, 'js', 'core', 'savequeue.js'), 'utf8'), /console\./);
  assert.doesNotMatch(fs.readFileSync(path.join(root, 'js', 'core', 'vault.js'), 'utf8'), /console\./);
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
  assert.match(screen, /^<div id="master-lock" class="masterlock" role="dialog" aria-modal="true" aria-labelledby="master-title" hidden>/);
  assert.match(screen, /<input id="master-pass" type="password" autocomplete="current-password" maxlength="1024">/);
  assert.match(screen, /<button type="submit" class="btn-primary" id="master-unlock">Unlock<\/button>/);
  assert.match(screen, /<button type="button" class="btn" id="master-retry" hidden>Try again<\/button>/);
  assert.match(screen, /A forgotten master passphrase cannot be recovered\./);
  assert.equal((screen.match(/<input\b/g) || []).length, 1, 'one field: the passphrase');
  assert.doesNotMatch(screen, /\sstyle\s*=|\son[a-z]+\s*=|<script|<a\b|href=/i);
  // It is outside the app shell, so the shell can be hidden and inert while it shows.
  assert.ok(html.indexOf('<div id="master-lock"') > html.indexOf('</footer>'));
  assert.match(slice(app, 'function showMasterScreen(mode)', 'function hideMasterScreen()'), /els\.app\.hidden = true;\n\s+els\.app\.inert = true;/);
  assert.match(slice(app, 'function showMasterScreen(mode)', 'function hideMasterScreen()'), /document\.title = 'CyberPad';/);
});

test('the unlock screen and the Vault mark use the colour tokens only', () => {
  const rules = slice(css, '/* The master unlock screen covers the whole window', '.field {');
  assert.doesNotMatch(rules, /#[0-9a-fA-F]{3,8}\b|rgb\(|hsl\(/);
  const used = new Set([...rules.matchAll(/var\(--([a-z-]+)\)/g)].map((m) => m[1]));
  for (const token of used) assert.ok(['void', 'panel', 'raise', 'line', 'ink', 'dim', 'hot', 'cool', 'warn', 'fs-s', 'fs-xs'].includes(token), token);
  assert.match(rules, /\.masterlock \{[^}]*z-index: 85;/, 'above the app, the toasts (60), the drop zone (70) and the boot screen (80)');
  assert.match(html, /<span class="st st-vault" id="st-vault"[^>]* hidden>Vault on<\/span>/);
  assert.match(app, /els\.stVault\.hidden = !masterOn\(\);/);
});

test('Alt+L is handled before the dialog and palette checks, and locks the whole app when a master passphrase is set', () => {
  const keys = slice(app, 'function onGlobalKeydown(e) {', 'function wireEvents() {');
  const altL = keys.indexOf("e.code === 'KeyL'");
  assert.ok(altL > 0);
  assert.ok(altL < keys.indexOf('if (els.modal.open) return;'), 'before the dialog check');
  assert.ok(altL < keys.indexOf('if (els.palette.open) return;'), 'before the palette check');
  assert.ok(altL < keys.indexOf('if (M.locked || M.locking) return;'), 'and before the locked-page check');
  assert.match(keys, /if \(e\.altKey && !mod && !e\.shiftKey && e\.code === 'KeyL'\) \{ e\.preventDefault\(\); lockNow\(\); return; \}/);
  assert.equal(keys.split('KeyL').length - 1, 1, 'one handler for Alt+L');
  const lockNow = slice(app, 'function lockNow(reason) {', 'function commitEditor()');
  assert.match(lockNow, /if \(masterOn\(\)\) return lockApp\(\);\n\s+return lockAll\(reason\);/);
  assert.ok(app.includes("C('Vault', 'Lock CyberPad now', () => lockNow(), 'Alt L', masterOn()),"));
});

test('the master commands are in Vault and nothing with an optional first parameter is passed bare', () => {
  assert.ok(app.includes("C('Vault', 'Set master passphrase…', () => setMasterPassphrase(), null, !masterOn()),"));
  assert.ok(app.includes("C('Vault', 'Change master passphrase…', () => changeMasterPassphrase(), null, masterOn()),"));
  assert.ok(app.includes("C('Vault', 'Remove master passphrase…', () => removeMasterPassphrase(), null, masterOn()),"));
  const bare = /,\s*(lockNow|lockAll|lockApp|lockInPage|showMasterScreen|retryLockedSave|setMasterPassphrase|changeMasterPassphrase|removeMasterPassphrase|switchMasterKey|reloadLocked)\s*[,)]/.exec(app);
  assert.equal(bare && bare[0], null, 'never handed over as a listener or callback: an Event would become the first argument');
  assert.doesNotMatch(app, /addEventListener\([^,]+,\s*(lockNow|lockAll|lockApp|retryLockedSave|reloadLocked)\b/);
  assert.match(app, /els\.masterRetry\.addEventListener\('click', \(\) => \{ retryLockedSave\(\); \}\);/);
});

test('the lock path: editor, state, seal and save, then the reload; on failure the page is cleared and only the envelope kept', () => {
  const lock = slice(app, 'async function lockApp() {', 'async function lockInPage() {');
  const order = ["showMasterScreen('locking')", 'commitEditor();', 'await flushSeals();', 'await saveRound();', 'reloadLocked();', 'await lockInPage();'];
  let at = -1;
  for (const step of order) {
    const next = lock.indexOf(step, at + 1);
    assert.ok(next > at, `${step} comes in order`);
    at = next;
  }
  assert.match(lock, /if \(clean\) \{ reloadLocked\(\); return; \}/, 'a reload only after a clean save');
  assert.match(lock, /clean = res\.snap\.key !== null && !hasUnsavedChanges\(\);/, 'clean means: written encrypted, and nothing changed since');
  const reload = slice(app, 'function reloadLocked() {', 'function showMasterScreen(mode)');
  assert.match(reload, /markLockReload\(\);\n\s+location\.reload\(\);/);
  assert.equal(app.split('location.reload()').length - 1, 1, 'one reload, in one place');
  assert.doesNotMatch(app, /location\.(href|assign|replace|hash|search)\b/, 'the page never navigates and puts nothing in a URL');

  const inPage = slice(app, 'async function lockInPage() {', 'function wipePage() {');
  assert.ok(inPage.indexOf('blob = await sealState(key, serializeState());') < inPage.indexOf('wipePage();'), 'sealed first, cleared after');
  assert.ok(inPage.indexOf('M.locked = true;') < inPage.indexOf('wipePage();'));
  assert.match(inPage, /M\.keyInfo = null;/, 'the master key is dropped');
  assert.match(inPage, /M\.blob = blob;/);
  assert.doesNotMatch(inPage, /location\.reload|reloadLocked/, 'no reload while the changes are not stored');

  const wipe = slice(app, 'function wipePage() {', 'async function retryLockedSave() {');
  for (const cleared of ['S.notes = [];', 'S.activeId = null;', 'S.keys.clear();', 'S.plain.clear();', 'S.meta.clear();', "els.editor.value = '';", 'clearHl();', 'clearMirror();',
    'els.preview', 'els.noteList', 'els.tagList', 'els.toasts', 'els.modal', 'els.paletteList', 'els.search', 'els.findInput', "document.title = 'CyberPad';", 'forgetFileState(n.id)', 'S.pendingDelete = null;']) {
    assert.ok(wipe.includes(cleared), `${cleared} is cleared`);
  }
  const retry = slice(app, 'async function retryLockedSave() {', 'function restoreFromBlob(opened) {');
  assert.match(retry, /await platform\.saveState\(M\.blob\);/, 'Try again writes the kept envelope, nothing else');
  assert.match(retry, /if \(ok\) \{ reloadLocked\(\); return; \}/);
});

test('while locking or locked nothing is rendered, announced, titled, imported or saved from the page', () => {
  for (const fn of ['renderAll', 'renderEditor', 'renderList', 'renderTags', 'updateStatus']) {
    assert.match(app, new RegExp(`function ${fn}\\(\\) \\{\\n\\s+if \\(appLocked\\(\\)\\) return;`), fn);
  }
  assert.match(slice(app, 'function renderPreview(force = false) {', 'if (isLocked(note))'), /if \(appLocked\(\)\) return;/);
  assert.match(slice(app, 'function toast(message', 'els.toasts.append(t);'), /if \(appLocked\(\)\) return h\('div'\);/);
  assert.match(slice(app, 'function saveRound() {', 'function saveNow() {'), /if \(M\.locked\) return Promise\.resolve\(NOT_SAVED\);/);
  assert.match(slice(app, 'snapshot() {', 'seal:'), /if \(M\.locked\) throw new Error\('locked'\);/, 'a cleared state is never serialized for a save');
  assert.match(slice(app, 'async function importFiles(files) {', 'let lastId'), /if \(M\.locked \|\| M\.locking\) return;/);
  // Every assignment to the window title is the fixed name, or sits in a function that does not run while locked.
  const titles = [...app.matchAll(/document\.title = ([^;]+);/g)].map((m) => m[1]);
  assert.ok(titles.includes("'CyberPad'"));
  assert.ok(titles.length >= 4);
});

test('the boot animation is skipped on a lock reload, and the flag holds a constant and nothing else', () => {
  assert.match(slice(app, 'function bootSequence() {', 'const kb ='), /if \(M\.skipBoot \|\| !S\.settings\.boot \|\| reducedMotion\.matches\) \{ resolve\(\); return; \}/);
  assert.match(app, /const lockFlag = takeLockFlag\(\);\n\s+M\.skipBoot = lockFlag !== null;/);
  const flag = slice(app, "const LOCK_FLAG = 'cyberpad.skipBoot';", 'function reloadLocked() {');
  assert.match(flag, /try \{\n\s+sessionStorage\.setItem\(LOCK_FLAG, clip\.pending \? 'clip' : '1'\);\n\s+\} catch \(e\) \{/, 'only one of two constants is written, inside try/catch');
  assert.match(flag, /try \{\n\s+const v = sessionStorage\.getItem\(LOCK_FLAG\);\n\s+if \(v !== null\) sessionStorage\.removeItem\(LOCK_FLAG\);\n\s+return v === '1' \|\| v === 'clip' \? v : null;\n\s+\} catch \(e\) \{/);
  assert.equal(app.split('sessionStorage.').length - 1, 3, 'sessionStorage is used for this flag only');
  assert.equal(app.replace(flag, '').split('sessionStorage').length - 1, 0);
});

test('audit: every write of the state to storage', () => {
  // platform.saveState: the save queue (sealed first when a master key is in use) and the kept envelope of a failed lock.
  const saves = [...app.matchAll(/platform\.saveState\(([^)]*)\)/g)].map((m) => m[1]);
  assert.deepEqual(saves.sort(), ['M.blob', 'stored']);
  const queue = slice(app, 'const saveQueue = window.NP.savequeue.createSaveQueue({', 'function afterSave(res) {');
  assert.match(queue, /seal: \(snap\) => \(snap\.key \? sealState\(snap\.key, snap\.text\) : snap\.text\),/);
  assert.match(queue, /if \(snap\.key && !stored\.startsWith\(VAULT_PREFIX\)\) throw new Error\('not sealed'\);\n\s+return platform\.saveState\(stored\);/);
  assert.match(queue, /return \{ seq: S\.changeSeq, text: serializeState\(\), key: M\.keyInfo \};/, 'the key is captured with the snapshot');
  assert.match(queue, /return \{ seq: S\.changeSeq, text: serializeState\(\), key: snap\.key \};/, 'the storage-full retry is sealed under the same key');
  assert.match(app, /async function sealState\(keyInfo, text\) \{\n\s+return store\.makeVaultEnvelope\(await vault\.seal\(keyInfo, text, 'state'\)\);/);
  // serializeState feeds only the queue and the lock's own seal.
  assert.equal(app.split('serializeState()').length - 1, 3);
  assert.equal(app.split('store.serialize(').length - 1, 1);
  // quarantine: once, with the raw stored text read at start-up. Decrypted text has no path to it.
  assert.deepEqual([...app.matchAll(/platform\.quarantine\(([^)]*)\)/g)].map((m) => m[1]), ['loaded.main']);
  // localStorage in the page code: the theme name only.
  assert.deepEqual([...app.matchAll(/localStorage\.[A-Za-z]+\(([^)]*)\)/g)].map((m) => m[1]), ["'cyberpad.theme', setting"]);
  // The decrypted state text stays inside openStateCopy.
  const open = slice(app, 'async function openStateCopy(pass, envelope) {', 'function masterFailed() {');
  assert.doesNotMatch(open, /console\.|toast\(|quarantine|saveState|textContent|localStorage|sessionStorage/);
  assert.match(open, /res = await vault\.unlock\(pass, envelope, 'state'\);/);
  assert.match(open, /if \(copy\.kind !== 'state' \|\| copy\.source !== 'main'\) return \{ state: null, unsupported: true \};/);
});

test('start-up: an envelope is opened only through the unlock screen, before anything else is wired', () => {
  const load = slice(app, 'async function load() {', '// ------------------------------------------------------------ encryption');
  assert.match(load, /const picked = store\.pickStored\(loaded\.main, loaded\.backup\);/);
  assert.doesNotMatch(load, /store\.pickState\(|parseStored\(/, 'the plain-only chooser is not used at start-up');
  assert.ok(load.indexOf('await unlockAtStart(picked)') < load.indexOf('platform.quarantine('), 'nothing is set aside before the passphrase opens a copy');
  assert.ok(load.indexOf('await unlockAtStart(picked)') < load.indexOf('S.notes = state.notes;'));
  const init = slice(app, 'async function init() {', '\n  init();');
  assert.ok(init.indexOf('wireMasterScreen();') < init.indexOf('await load();'));
  assert.ok(init.indexOf('await load();') < init.indexOf('wireEvents();'), 'no shortcut, palette or note list exists while the unlock screen waits');
  assert.ok(init.indexOf('await load();') < init.indexOf('renderAll();'));
  assert.ok(init.indexOf('await load();') < init.indexOf('platform.onFlushRequest('));
  assert.ok(init.indexOf('await load();') < init.indexOf('files.started = true;'), '"Open with" files wait for the unlock');
  // The same message for a wrong passphrase and damaged data, and the backoff of the note unlock.
  assert.match(app, /const MASTER_WRONG = 'Wrong passphrase, or the saved notes are damaged\.';/);
  const failed = slice(app, 'function masterFailed() {', 'function masterBlocked() {');
  assert.match(failed, /if \(M\.fails >= 5\) M\.blockedUntil = Date\.now\(\) \+ Math\.min\(60000, 2000 \* 2 \*\* \(M\.fails - 5\)\);/);
  const submit = slice(app, 'async function onMasterSubmit(e) {', 'function wireMasterScreen() {');
  assert.ok(submit.indexOf('masterBlocked()') < submit.indexOf('openStateCopy('), 'the wait is checked before any key is derived');
  assert.match(submit, /els\.masterPass\.value = '';/);
});

test('the master passphrase needs 12 characters, per-note stays at 8, and the change and remove dialogs ask for the current one', () => {
  assert.equal(store.MASTER_MIN_PASSPHRASE, 12);
  assert.equal(vault.MIN_PASSPHRASE, 8);
  assert.match(app, /function newPassphraseFields\(idPrefix, minLength = vault\.MIN_PASSPHRASE, labelText = 'Passphrase'\) \{/);
  assert.equal(app.split("newPassphraseFields('mp', store.MASTER_MIN_PASSPHRASE").length - 1, 2);
  const change = slice(app, 'async function changeMasterPassphrase() {', 'async function removeMasterPassphrase() {');
  assert.ok(change.indexOf('await checkCurrentMaster(current.input)') < change.indexOf('await switchMasterKey(keyInfo)'));
  const remove = slice(app, 'async function removeMasterPassphrase() {', '// ------------------------------------------------------------- rendering');
  assert.ok(remove.indexOf('if (!sure.checked)') < remove.indexOf('await switchMasterKey(null)'), 'plain text only after the explicit confirmation');
  assert.ok(remove.indexOf('await checkCurrentMaster(current.input)') < remove.indexOf('await switchMasterKey(null)'));
  assert.equal(app.split('switchMasterKey(null)').length - 1, 1, 'one place turns encryption off');
  const exp = slice(app, 'async function exportBackup() {', 'async function exportEncryptedBackup() {');
  assert.ok(exp.indexOf('if (masterOn())') < exp.indexOf('store.makeBackup('), 'the plain backup asks first when a master passphrase is set');
});
