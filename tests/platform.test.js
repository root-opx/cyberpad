'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createPlatform, PlatformError, FILE_FORMATS } = require('../js/platform.js');
const store = require('../js/core/store.js');

const crypto = globalThis.crypto;

function fakeWebview() {
  const posted = [];
  let listener = null;
  const chrome = {
    webview: {
      postMessage: (m) => posted.push(m),
      addEventListener: (type, fn) => { if (type === 'message') listener = fn; },
    },
  };
  return { chrome, posted, reply: (obj) => listener({ data: obj }) };
}

function fakeStorage(init = {}) {
  const m = new Map(Object.entries(init));
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { m.set(k, String(v)); },
    removeItem: (k) => { m.delete(k); },
  };
}

const env = (extra) => ({ crypto, setTimeout, clearTimeout, ...extra });
const lastId = (fake) => fake.posted[fake.posted.length - 1].id;
const tick = () => new Promise((r) => setImmediate(r));

test('detects desktop only when chrome.webview.postMessage exists', () => {
  const fake = fakeWebview();
  const d = createPlatform(env({ chrome: fake.chrome }));
  assert.equal(d.isDesktop, true);
  assert.equal(d.maxStateChars, 64 * 1024 * 1024);
  const b = createPlatform(env({ localStorage: fakeStorage() }));
  assert.equal(b.isDesktop, false);
  assert.equal(b.maxStateChars, Infinity);
  assert.equal(createPlatform(env({ chrome: { webview: {} } })).isDesktop, false);
});

test('desktop loadState sends load and resolves with the reply', async () => {
  const fake = fakeWebview();
  const p = createPlatform(env({ chrome: fake.chrome }));
  const promise = p.loadState();
  assert.equal(fake.posted[0].type, 'load');
  assert.match(fake.posted[0].id, /^[0-9a-f]{16}$/);
  fake.reply({ type: 'loaded', id: lastId(fake), main: 'm', backup: 'b', version: '1.0.0', dataDir: 'C:\\x' });
  const s = await promise;
  assert.deepEqual(s, { main: 'm', backup: 'b', legacyKey: null, storageOk: true, version: '1.0.0', dataDir: 'C:\\x' });
});

test('desktop saveState resolves on saved and rejects on saveFailed', async () => {
  const fake = fakeWebview();
  const p = createPlatform(env({ chrome: fake.chrome }));
  const ok = p.saveState('{}');
  assert.deepEqual(fake.posted[0], { type: 'save', id: lastId(fake), data: '{}' });
  fake.reply({ type: 'saved', id: lastId(fake) });
  await ok;
  const bad = p.saveState('{}');
  fake.reply({ type: 'saveFailed', id: lastId(fake), reason: 'Disk is full.' });
  await assert.rejects(bad, (e) => e instanceof PlatformError && e.reason === 'host' && e.message === 'Disk is full.');
  const rej = p.saveState('{}');
  fake.reply({ type: 'rejected', id: lastId(fake), reason: 'bad' });
  await assert.rejects(rej, (e) => e instanceof PlatformError && e.reason === 'host');
});

test('replies with unknown ids are ignored and requests time out', async () => {
  const fake = fakeWebview();
  const p = createPlatform(env({ chrome: fake.chrome }), { timeoutMs: 20 });
  const promise = p.saveState('{}');
  fake.reply({ type: 'saved', id: 'ffffffffffffffff' });
  await assert.rejects(promise, (e) => e instanceof PlatformError && e.reason === 'timeout');
});

test('saveState rejects oversize text without posting', async () => {
  const fake = fakeWebview();
  const p = createPlatform(env({ chrome: fake.chrome }));
  await assert.rejects(p.saveState('x'.repeat(p.maxStateChars + 1)), (e) => e.reason === 'too-large');
  assert.equal(fake.posted.length, 0);
});

test('desktop posts lone surrogates as U+FFFD', async () => {
  const fake = fakeWebview();
  const p = createPlatform(env({ chrome: fake.chrome }));
  const s = p.saveState('a\uD800b');
  assert.equal(fake.posted[0].data, 'a\uFFFDb');
  fake.reply({ type: 'saved', id: lastId(fake) });
  await s;
  const e = p.exportFile({ kind: 'note', suggestedName: 'n.md', text: 'a\uD800b', mime: 'text/markdown' });
  assert.equal(fake.posted[1].text, 'a\uFFFDb');
  assert.deepEqual(Object.keys(fake.posted[1]).sort(), ['id', 'kind', 'suggestedName', 'text', 'type']);
  fake.reply({ type: 'exported', id: lastId(fake), name: 'n.md' });
  assert.deepEqual(await e, { saved: true, name: 'n.md' });
});

test('exportFile resolves saved:false on exportCancelled and never times out', async () => {
  const fake = fakeWebview();
  const p = createPlatform(env({ chrome: fake.chrome }), { timeoutMs: 20 });
  const promise = p.exportFile({ kind: 'note', suggestedName: 'n.md', text: 't', mime: 'text/markdown' });
  await new Promise((r) => setTimeout(r, 60));
  fake.reply({ type: 'exportCancelled', id: lastId(fake) });
  assert.deepEqual(await promise, { saved: false, name: null });
  const failed = p.exportFile({ kind: 'note', suggestedName: 'n.md', text: 't', mime: 'text/markdown' });
  fake.reply({ type: 'exportFailed', id: lastId(fake), reason: 'Choose a folder outside the CyberPad data folder.' });
  await assert.rejects(failed, (e) => e instanceof PlatformError && e.reason === 'host'
    && e.message === 'Choose a folder outside the CyberPad data folder.' && e.userFacing === true);
});

test('host failure reasons are user-facing only for saveFailed and exportFailed', async () => {
  const fake = fakeWebview();
  const p = createPlatform(env({ chrome: fake.chrome }));
  const bad = p.saveState('{}');
  fake.reply({ type: 'saveFailed', id: lastId(fake), reason: 'The notes could not be saved to disk.' });
  await assert.rejects(bad, (e) => e.reason === 'host' && e.message === 'The notes could not be saved to disk.' && e.userFacing === true);
  const rej = p.saveState('{}');
  fake.reply({ type: 'rejected', id: lastId(fake), reason: 'unexpected field' });
  await assert.rejects(rej, (e) => e.reason === 'host' && e.userFacing === false);
  const noReason = p.saveState('{}');
  fake.reply({ type: 'saveFailed', id: lastId(fake) });
  await assert.rejects(noReason, (e) => e.reason === 'host' && e.userFacing === false);
  const tooLong = p.saveState('{}');
  fake.reply({ type: 'saveFailed', id: lastId(fake), reason: 'x'.repeat(301) });
  await assert.rejects(tooLong, (e) => e.reason === 'host' && e.userFacing === false && e.message.length < 301);
});

test('flush handler that throws posts flushFailed', async (t) => {
  t.mock.method(console, 'error', () => {});
  const fake = fakeWebview();
  const p = createPlatform(env({ chrome: fake.chrome }));
  p.onFlushRequest(async () => { throw new Error('x'); });
  fake.reply({ type: 'flush' });
  await tick(); await tick();
  assert.deepEqual(fake.posted, [{ type: 'flushFailed' }]);
});

test('flush handler resolving true posts flushed, exactly once per request', async () => {
  const fake = fakeWebview();
  const p = createPlatform(env({ chrome: fake.chrome }));
  p.onFlushRequest(async () => true);
  fake.reply({ type: 'flush' });
  await tick(); await tick();
  assert.deepEqual(fake.posted, [{ type: 'flushed' }]);
  fake.reply({ type: 'flush' });
  await tick(); await tick();
  assert.deepEqual(fake.posted, [{ type: 'flushed' }, { type: 'flushed' }]);
});

test('flush handler resolving false (or anything but true) posts flushFailed', async () => {
  const fake = fakeWebview();
  const p = createPlatform(env({ chrome: fake.chrome }));
  p.onFlushRequest(async () => false);
  fake.reply({ type: 'flush' });
  await tick(); await tick();
  p.onFlushRequest(async () => undefined);
  fake.reply({ type: 'flush' });
  await tick(); await tick();
  assert.deepEqual(fake.posted, [{ type: 'flushFailed' }, { type: 'flushFailed' }]);
});

test('flush with no handler registered yet posts flushed', async () => {
  const fake = fakeWebview();
  createPlatform(env({ chrome: fake.chrome }));
  fake.reply({ type: 'flush' });
  await tick(); await tick();
  assert.deepEqual(fake.posted, [{ type: 'flushed' }]);
});

test('a flush reply whose post throws never becomes an unhandled rejection', async (t) => {
  const errors = t.mock.method(console, 'error', () => {});
  const unhandled = [];
  const onUnhandled = (e) => unhandled.push(e);
  process.on('unhandledRejection', onUnhandled);
  try {
    let listener = null;
    const chrome = { webview: { postMessage: () => { throw new Error('gone'); }, addEventListener: (type, fn) => { listener = fn; } } };
    const p = createPlatform(env({ chrome }));
    p.onFlushRequest(async () => true);
    listener({ data: { type: 'flush' } });
    await tick(); await tick(); await tick();
    assert.equal(unhandled.length, 0);
    assert.ok(errors.mock.calls.length >= 1);
  } finally {
    process.off('unhandledRejection', onUnhandled);
  }
});

test('browser loadState adopts legacy key and reports storage failures', async (t) => {
  t.mock.method(console, 'error', () => {});
  const p = createPlatform(env({ localStorage: fakeStorage({ 'neonpad.v1': 'old' }) }));
  const s = await p.loadState();
  assert.equal(s.main, 'old');
  assert.equal(s.legacyKey, 'neonpad.v1');
  assert.equal(s.storageOk, true);
  const boom = { getItem() { throw new Error('denied'); } };
  const s2 = await createPlatform(env({ localStorage: boom })).loadState();
  assert.equal(s2.storageOk, false);
  assert.equal(s2.main, null);
});

test('browser saveState maps quota errors', async () => {
  const ls = { setItem() { throw new DOMException('full', 'QuotaExceededError'); } };
  const p = createPlatform(env({ localStorage: ls }));
  await assert.rejects(p.saveState('x'), (e) => e instanceof PlatformError && e.reason === 'quota');
});

// ---- file bridge

const LK = '0123456789abcdef0123456789abcdef';
const desktop = (opts) => { const fake = fakeWebview(); return { fake, p: createPlatform(env({ chrome: fake.chrome }), opts) }; };

test('saveAsFile posts saveAsFile or relinkFile and maps fileLinked/fileCancelled', async () => {
  const { fake, p } = desktop({ timeoutMs: 20 });
  const a = p.saveAsFile({ format: 'md', suggestedName: 'n.md', text: 'a\ud800' });
  const m = fake.posted[0];
  assert.deepEqual(Object.keys(m).sort(), ['format', 'id', 'suggestedName', 'text', 'type']);
  assert.equal(m.type, 'saveAsFile');
  assert.equal(m.text, 'a�');
  await new Promise((r) => setTimeout(r, 50)); // no timeout: a dialog may stay open
  fake.reply({ type: 'fileLinked', id: m.id, linkId: LK, name: 'n.md', format: 'md' });
  assert.deepEqual(await a, { linked: true, linkId: LK, name: 'n.md', format: 'md' });

  const b = p.saveAsFile({ format: 'txt', suggestedName: 'n', text: 't', relinkId: LK });
  const r = fake.posted[1];
  assert.equal(r.type, 'relinkFile');
  assert.deepEqual(Object.keys(r).sort(), ['format', 'id', 'linkId', 'suggestedName', 'text', 'type']);
  assert.equal(r.linkId, LK);
  fake.reply({ type: 'fileCancelled', id: r.id });
  assert.deepEqual(await b, { linked: false });
});

test('workspace requests use only listing tokens, child names and typed replies', async () => {
  const { fake, p } = desktop();
  const entry = { token: 'b'.repeat(32), name: 'draft.md', folder: false };
  const listing = { token: LK, trail: ['Project'], entries: [entry], truncated: false };
  const choose = p.workspace('choose');
  assert.deepEqual(fake.posted.at(-1), { type: 'workspace', id: lastId(fake), action: 'choose', token: '', name: '' });
  fake.reply({ type: 'workspaceListed', id: lastId(fake), listing });
  assert.deepEqual(await choose, listing);
  const open = p.openFile(entry.token);
  assert.deepEqual(fake.posted.at(-1), { type: 'openWorkspaceFile', id: lastId(fake), token: entry.token });
  fake.reply({ type: 'fileOpened', id: lastId(fake), name: entry.name, format: 'md', text: 'a', alreadyLinked: false, linkId: LK });
  assert.equal((await open).text, 'a');
  const refresh = p.workspace('refresh', LK);
  fake.reply({ type: 'workspaceListed', id: lastId(fake), listing: { ...listing, trail: ['some/path'] } });
  await assert.rejects(refresh, /unexpected reply/);
  const count = fake.posted.length;
  await assert.rejects(p.workspace('folder', LK, '../dir'));
  await assert.rejects(p.openFile('draft.md'));
  assert.equal(fake.posted.length, count);
});

test('malformed host replies are rejected', async () => {
  const { fake, p } = desktop();
  const bad = [
    { type: 'fileLinked', linkId: 'zz', name: 'n', format: 'md' },
    { type: 'fileLinked', linkId: LK, name: '', format: 'md' },
    { type: 'fileLinked', linkId: LK, name: 'n', format: 'exe' },
    { type: 'fileLinked', linkId: LK, name: 'n', format: 'PY' },
    { type: 'fileLinked', linkId: LK, name: 'x'.repeat(256), format: 'md' },
    { type: 'fileLinked', linkId: LK, name: 'a/b', format: 'md' },
    { type: 'fileWritten' },
  ];
  for (const reply of bad) {
    const pr = p.saveAsFile({ format: 'md', suggestedName: 'n', text: 't' });
    fake.reply({ ...reply, id: lastId(fake) });
    await assert.rejects(pr, (e) => e instanceof PlatformError && e.message === 'unexpected reply');
  }
  const o = p.openFile();
  fake.reply({ type: 'fileOpened', id: lastId(fake), linkId: LK, name: 'n', format: 'md', text: 5, alreadyLinked: false });
  await assert.rejects(o, /unexpected reply/);
  const o2 = p.openFile();
  fake.reply({ type: 'fileOpened', id: lastId(fake), linkId: LK, name: 'n', format: 'md', text: 't', alreadyLinked: 'no' });
  await assert.rejects(o2, /unexpected reply/);
  const o3 = p.openFile();
  assert.deepEqual(Object.keys(fake.posted.at(-1)).sort(), ['id', 'type']);
  fake.reply({ type: 'fileOpened', id: lastId(fake), linkId: LK, name: 'n', format: 'cpnote', text: 't', alreadyLinked: true });
  assert.deepEqual(await o3, { opened: true, linkId: LK, name: 'n', format: 'cpnote', text: 't', alreadyLinked: true });
  const o4 = p.openFile();
  fake.reply({ type: 'fileCancelled', id: lastId(fake) });
  assert.deepEqual(await o4, { opened: false });
});

test('writeFile maps written/conflict/missing and fileFailed', async () => {
  const { fake, p } = desktop();
  for (const [type, want] of [['fileWritten', 'written'], ['fileConflict', 'conflict'], ['fileMissing', 'missing']]) {
    const pr = p.writeFile(LK, 'x', false);
    const m = fake.posted.at(-1);
    assert.deepEqual(Object.keys(m).sort(), ['force', 'id', 'linkId', 'text', 'type']);
    assert.equal(m.force, false);
    fake.reply({ type, id: m.id });
    assert.equal(await pr, want);
  }
  const f = p.writeFile(LK, 'x', true);
  assert.equal(fake.posted.at(-1).force, true);
  fake.reply({ type: 'fileFailed', id: lastId(fake), reason: "Couldn't write the file.", linkId: LK });
  await assert.rejects(f, (e) => e.userFacing === true && e.message === "Couldn't write the file." && e.linkId === LK);
  const g = p.writeFile(LK, 'x', false);
  fake.reply({ type: 'fileFailed', id: lastId(fake), reason: 'r', linkId: 'nope' });
  await assert.rejects(g, (e) => e.linkId === undefined && e.userFacing === true);
  const h = p.writeFile(LK, 'x', false);
  fake.reply({ type: 'fileFailed', id: lastId(fake), reason: 'x'.repeat(301) });
  await assert.rejects(h, (e) => e.userFacing === false);
  const r = p.writeFile(LK, 'x', false);
  fake.reply({ type: 'rejected', id: lastId(fake), reason: 'unknown link' });
  await assert.rejects(r, (e) => e.userFacing === false && e.message === 'unknown link');
});

test('writeFile uses a 60 s timeout, other calls the default, dialogs none', () => {
  const timers = [];
  const fake = fakeWebview();
  const p = createPlatform({ crypto, clearTimeout, chrome: fake.chrome, setTimeout: (fn, ms) => { timers.push(ms); return 1; } }, { timeoutMs: 1234 });
  p.writeFile(LK, 'x', false);
  p.readFile(LK);
  p.saveAsFile({ format: 'md', suggestedName: 'n', text: 't' });
  p.openFile();
  assert.deepEqual(timers, [60000, 1234]);
});

test('readFile, checkFiles, unlinkFile, revealFile, pruneLinks', async () => {
  const { fake, p } = desktop();
  const r = p.readFile(LK);
  assert.deepEqual(Object.keys(fake.posted.at(-1)).sort(), ['id', 'linkId', 'type']);
  fake.reply({ type: 'fileRead', id: lastId(fake), text: 'hi' });
  assert.deepEqual(await r, { missing: false, text: 'hi' });
  const r2 = p.readFile(LK);
  fake.reply({ type: 'fileMissing', id: lastId(fake) });
  assert.deepEqual(await r2, { missing: true });
  const r3 = p.readFile(LK);
  fake.reply({ type: 'fileRead', id: lastId(fake), text: 7 });
  await assert.rejects(r3, /unexpected reply/);

  const c = p.checkFiles([LK]);
  assert.deepEqual(fake.posted.at(-1).linkIds, [LK]);
  const other = 'ffffffffffffffffffffffffffffffff';
  fake.reply({ type: 'fileStatus', id: lastId(fake), statuses: { [LK]: 'changed', [other]: 'bogus', nothex: 'ok' } });
  assert.deepEqual(await c, { [LK]: 'changed' });
  const c2 = p.checkFiles([LK]);
  fake.reply({ type: 'fileStatus', id: lastId(fake), statuses: [] });
  await assert.rejects(c2, /unexpected reply/);
  await assert.rejects(p.checkFiles(['bad']), PlatformError);
  await assert.rejects(p.checkFiles([LK, LK]), PlatformError);
  await assert.rejects(p.checkFiles(Array.from({ length: 2001 }, (_, i) => i.toString(16).padStart(32, '0'))), PlatformError);

  for (const [fn, ok, call] of [['unlinkFile', 'fileUnlinked', () => p.unlinkFile(LK)], ['revealFile', 'fileRevealed', () => p.revealFile(LK)], ['pruneLinks', 'linksPruned', () => p.pruneLinks([LK])]]) {
    const pr = call();
    assert.equal(fake.posted.at(-1).type, fn);
    fake.reply({ type: ok, id: lastId(fake) });
    assert.equal(await pr, undefined);
  }
  await assert.rejects(p.unlinkFile('nope'), PlatformError);
});

test('matchesLastWrite posts exactly type,id,linkId,text and validates the reply', async () => {
  const { fake, p } = desktop();
  const a = p.matchesLastWrite(LK, 'note ' + String.fromCharCode(0xd800) + ' text');
  const m = fake.posted.at(-1);
  assert.deepEqual(Object.keys(m).sort(), ['id', 'linkId', 'text', 'type']);
  assert.equal(m.type, 'matchesLastWrite');
  assert.equal(m.linkId, LK);
  assert.equal(m.text, 'note ' + String.fromCharCode(0xfffd) + ' text'); // through toWellFormed()
  fake.reply({ type: 'lastWriteMatch', id: lastId(fake), match: true });
  assert.equal(await a, true);
  const b = p.matchesLastWrite(LK, 'x');
  fake.reply({ type: 'lastWriteMatch', id: lastId(fake), match: false });
  assert.equal(await b, false);
  for (const bad of ['true', 1, null, undefined]) {
    const c = p.matchesLastWrite(LK, 'x');
    fake.reply({ type: 'lastWriteMatch', id: lastId(fake), match: bad });
    await assert.rejects(c, /unexpected reply/);
  }
  const d = p.matchesLastWrite(LK, 'x');
  fake.reply({ type: 'fileWritten', id: lastId(fake) });
  await assert.rejects(d, /unexpected reply/);
  const e = p.matchesLastWrite(LK, 'x');
  fake.reply({ type: 'rejected', id: lastId(fake), reason: 'unknown link' });
  await assert.rejects(e, (err) => err.message === 'unknown link');
  await assert.rejects(p.matchesLastWrite('bad', 'x'), PlatformError);
  await assert.rejects(p.matchesLastWrite(LK, 5), PlatformError);
  await assert.rejects(p.matchesLastWrite(LK, 'x'.repeat(4 * 1024 * 1024 + 1)), PlatformError);
});

test('onOpenRequested fires on openRequested without an id; a later handler replaces the earlier', () => {
  const { fake, p } = desktop();
  let a = 0; let b = 0;
  p.onOpenRequested(() => { a += 1; });
  fake.reply({ type: 'openRequested' });
  p.onOpenRequested(() => { b += 1; });
  fake.reply({ type: 'openRequested' });
  assert.deepEqual([a, b], [1, 1]);
  p.onOpenRequested(() => { throw new Error('boom'); });
  const orig = console.error; console.error = () => {};
  try { fake.reply({ type: 'openRequested' }); } finally { console.error = orig; }
  createPlatform(env({ localStorage: fakeStorage() })).onOpenRequested(() => {});
});

test('file methods reject in the browser', async () => {
  const p = createPlatform(env({ localStorage: fakeStorage() }));
  const calls = [
    () => p.saveAsFile({ format: 'md', suggestedName: 'n', text: 't' }), () => p.openFile(), () => p.writeFile(LK, 't', false),
    () => p.readFile(LK), () => p.matchesLastWrite(LK, 't'), () => p.checkFiles([LK]), () => p.unlinkFile(LK), () => p.revealFile(LK), () => p.pruneLinks([LK]),
  ];
  for (const c of calls) {
    await assert.rejects(c(), (e) => e instanceof PlatformError && e.reason === 'host' && e.message === 'Files are only available in the desktop app.');
  }
});

test('setHostTheme posts the theme and resolves on themeApplied', async () => {
  const fake = fakeWebview();
  const p = createPlatform(env({ chrome: fake.chrome }));
  const done = p.setHostTheme('amber');
  await tick();
  const m = fake.posted[fake.posted.length - 1];
  assert.deepEqual(Object.keys(m).sort(), ['id', 'theme', 'type']);
  assert.equal(m.type, 'theme');
  assert.equal(m.theme, 'amber');
  fake.reply({ type: 'themeApplied', id: m.id });
  assert.equal(await done, true);
});

test('every theme the store knows is accepted by the bridge', async () => {
  const { SCREEN_THEMES } = require('../js/core/store.js');
  assert.equal(SCREEN_THEMES.length, 5);
  for (const value of SCREEN_THEMES) {
    const fake = fakeWebview();
    const p = createPlatform(env({ chrome: fake.chrome }));
    const done = p.setHostTheme(value);
    await tick();
    const m = fake.posted[fake.posted.length - 1];
    assert.equal(m.type, 'theme');
    assert.equal(m.theme, value);
    fake.reply({ type: 'themeApplied', id: m.id });
    assert.equal(await done, true);
  }
});

test('setHostTheme refuses anything outside the five theme names and posts nothing', async () => {
  const fake = fakeWebview();
  const p = createPlatform(env({ chrome: fake.chrome }));
  for (const bad of ['Neon', 'solarized', 'system', 'Light', 'DARK', '', ' neon', '#191338', null, undefined, 3, {}, ['neon']]) {
    await assert.rejects(p.setHostTheme(bad), PlatformError);
  }
  assert.equal(fake.posted.length, 0);
});

test('setHostTheme does nothing in a browser', async () => {
  const p = createPlatform(env({ localStorage: fakeStorage() }));
  assert.equal(await p.setHostTheme('neon'), false);
});

test('setHostTheme rejects on a rejected or mismatched reply', async () => {
  const fake = fakeWebview();
  const p = createPlatform(env({ chrome: fake.chrome }));
  const a = p.setHostTheme('terminal');
  await tick();
  fake.reply({ type: 'rejected', id: lastId(fake), reason: 'Unexpected error.' });
  await assert.rejects(a, PlatformError);
  const b = p.setHostTheme('terminal');
  await tick();
  fake.reply({ type: 'quarantined', id: lastId(fake) });
  await assert.rejects(b, PlatformError);
});

test('setHostTheme rejects when the host never answers', async () => {
  const fake = fakeWebview();
  const p = createPlatform(env({ chrome: fake.chrome }), { timeoutMs: 20 });
  await assert.rejects(p.setHostTheme('neon'), (e) => e instanceof PlatformError && e.reason === 'timeout');
  const before = fake.posted.length;
  const again = p.setHostTheme('neon');
  assert.equal(fake.posted.length, before + 1);
  await assert.rejects(again, PlatformError);
});

test('platform FILE_FORMATS is the store table, exactly and frozen', () => {
  assert.deepEqual([...FILE_FORMATS], [...store.FILE_FORMATS]);
  assert.equal(FILE_FORMATS.length, 69);
  assert.equal(Object.isFrozen(FILE_FORMATS), true);
});

test('requests post only listed formats; replies accept only listed formats', async () => {
  const { fake, p } = desktop();
  for (const format of ['exe', 'PY', 'py ', 'py:stream', '', undefined, 7, 'tar.gz']) {
    await assert.rejects(p.saveAsFile({ format, suggestedName: 'n', text: 't' }), /invalid format/);
  }
  assert.equal(fake.posted.length, 0);
  for (const format of ['py', 'ps1', 'gitignore', 'jsonl']) {
    const pr = p.saveAsFile({ format, suggestedName: `n.${format}`, text: 't' });
    assert.equal(fake.posted.at(-1).format, format);
    fake.reply({ type: 'fileLinked', id: lastId(fake), linkId: LK, name: `n.${format}`, format: 'rs' });
    assert.deepEqual(await pr, { linked: true, linkId: LK, name: `n.${format}`, format: 'rs' });
  }
  const r = p.saveAsFile({ format: 'py', suggestedName: 'n', text: 't', relinkId: LK });
  fake.reply({ type: 'fileLinked', id: lastId(fake), linkId: LK, name: 'n', format: 'exe' });
  await assert.rejects(r, /unexpected reply/);
  const o = p.openFile();
  fake.reply({ type: 'fileOpened', id: lastId(fake), linkId: LK, name: 'a.py', format: 'py', text: 'x', alreadyLinked: false });
  assert.equal((await o).format, 'py');
  const o2 = p.openFile();
  fake.reply({ type: 'fileOpened', id: lastId(fake), linkId: LK, name: 'a.exe', format: 'exe', text: 'x', alreadyLinked: false });
  await assert.rejects(o2, /unexpected reply/);
});

// ------------------------------------------------- master passphrase: the stored text is one opaque string

const VAULT_TEXT = '{"app":"cyberpad-vault","v":1,"kdf":"PBKDF2-SHA256","iter":600000,"salt":"AAAAAAAAAAAAAAAAAAAAAA==","iv":"AAAAAAAAAAAAAAAA","data":"AAAAAAAAAAAAAAAAAAAAAAAA"}';

/** A storage fake with `length` and `key(i)`, and an optional quota on one key. */
function listStorage(init = {}, { full = false } = {}) {
  const m = new Map(Object.entries(init));
  return {
    get length() { return m.size; },
    key: (i) => [...m.keys()][i] ?? null,
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => {
      if (full) { const e = new Error('full'); e.name = 'QuotaExceededError'; throw e; }
      m.set(k, String(v));
    },
    removeItem: (k) => { m.delete(k); },
    map: m,
  };
}

test('a vault envelope is saved and loaded as it is, with the existing save message and nothing new', async () => {
  const fake = fakeWebview();
  const d = createPlatform(env({ chrome: fake.chrome }));
  const saving = d.saveState(VAULT_TEXT);
  assert.deepEqual(fake.posted[0], { type: 'save', id: lastId(fake), data: VAULT_TEXT }, 'the same message, the envelope as its data');
  fake.reply({ type: 'saved', id: lastId(fake) });
  await saving;
  const loading = d.loadState();
  fake.reply({ type: 'loaded', id: lastId(fake), main: VAULT_TEXT, backup: VAULT_TEXT });
  const loaded = await loading;
  assert.equal(loaded.main, VAULT_TEXT);
  assert.equal(loaded.backup, VAULT_TEXT);
  assert.deepEqual(store.pickStored(loaded.main, loaded.backup).kind, 'vault');

  const ls = listStorage();
  const b = createPlatform(env({ localStorage: ls }));
  await b.saveState(VAULT_TEXT);
  assert.equal(ls.map.get('cyberpad.v1'), VAULT_TEXT);
  assert.equal((await b.loadState()).main, VAULT_TEXT);
});

test('a failed browser save leaves the previous stored copy as it was', async () => {
  const ls = listStorage({ 'cyberpad.v1': VAULT_TEXT }, { full: true });
  const b = createPlatform(env({ localStorage: ls }));
  await assert.rejects(b.saveState(`${VAULT_TEXT} `), (e) => e instanceof PlatformError && e.reason === 'quota');
  assert.equal(ls.map.get('cyberpad.v1'), VAULT_TEXT);
  assert.equal(ls.map.size, 1);
});

test('browser quarantine stores exactly the raw text it is given, under an unreadable-<time> key', async () => {
  const ls = listStorage({ 'cyberpad.v1': VAULT_TEXT });
  const b = createPlatform(env({ localStorage: ls }));
  await b.quarantine(VAULT_TEXT);
  const keys = [...ls.map.keys()].filter((k) => k !== 'cyberpad.v1');
  assert.equal(keys.length, 1);
  assert.match(keys[0], /^cyberpad\.v1\.unreadable-\d+$/);
  assert.equal(ls.map.get(keys[0]), VAULT_TEXT, 'ciphertext in, the same ciphertext kept');
  assert.equal(ls.map.get('cyberpad.v1'), VAULT_TEXT, 'the main copy is not touched');
});

test('desktop quarantine sends no text at all', async () => {
  const fake = fakeWebview();
  const d = createPlatform(env({ chrome: fake.chrome }));
  const p = d.quarantine('anything, even decrypted text by mistake');
  assert.deepEqual(fake.posted[0], { type: 'quarantine', id: lastId(fake) });
  fake.reply({ type: 'quarantined', id: lastId(fake) });
  await p;
});

test('quarantinedKeys lists only the copies quarantine() made; removeQuarantined deletes exactly those', () => {
  const ls = listStorage({
    'cyberpad.v1': VAULT_TEXT,
    'cyberpad.theme': 'amber',
    'cyberpad.v1.unreadable-1700000000000': 'old plain notes',
    'cyberpad.v1.unreadable-1700000000001': '{broken',
    'cyberpad.v1.unreadable-': 'no time',
    'cyberpad.v1.unreadable-12ab': 'not a time',
    'cyberpad.v1.unreadable-1700000000000.bak': 'something else',
    'xcyberpad.v1.unreadable-1': 'another prefix',
    'neonpad.v1': 'legacy',
    'other-app': 'x',
  });
  const b = createPlatform(env({ localStorage: ls }));
  assert.deepEqual(b.quarantinedKeys().sort(), ['cyberpad.v1.unreadable-1700000000000', 'cyberpad.v1.unreadable-1700000000001']);
  assert.equal(b.removeQuarantined(), 2);
  assert.deepEqual(b.quarantinedKeys(), []);
  assert.equal(ls.map.size, 8, 'nothing else is removed');
  assert.equal(ls.map.get('cyberpad.v1'), VAULT_TEXT);
  assert.equal(ls.map.get('cyberpad.theme'), 'amber');
  assert.equal(b.removeQuarantined(), 0);
});

test('quarantinedKeys is bounded, empty on the desktop, and survives a storage that throws', (t) => {
  const many = {};
  for (let i = 0; i < 1500; i++) many[`cyberpad.v1.unreadable-${1700000000000 + i}`] = 'x';
  assert.equal(createPlatform(env({ localStorage: listStorage(many) })).quarantinedKeys().length, 1000);

  const fake = fakeWebview();
  const d = createPlatform(env({ chrome: fake.chrome }));
  assert.deepEqual(d.quarantinedKeys(), []);
  assert.equal(d.removeQuarantined(), 0);
  assert.equal(fake.posted.length, 0, 'no bridge message');

  t.mock.method(console, 'error', () => {});
  const broken = { get length() { throw new Error('SecurityError'); } };
  const b = createPlatform(env({ localStorage: broken }));
  assert.deepEqual(b.quarantinedKeys(), []);
  assert.equal(b.removeQuarantined(), 0);
});

test('platform.js logs error names only, and has no bridge message beyond the ones the host already knows', () => {
  const src = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'js', 'platform.js'), 'utf8');
  const types = new Set([...src.matchAll(/request\((?:relink \? 'relinkFile' : )?'([A-Za-z]+)'/g)].map((m) => m[1]));
  assert.deepEqual([...types].sort(), ['checkFiles', 'exportFile', 'load', 'matchesLastWrite', 'openFile', 'openWorkspaceFile', 'pruneLinks', 'quarantine', 'readFile', 'revealFile', 'save', 'saveAsFile', 'theme', 'unlinkFile', 'workspace', 'writeFile'].sort());
  for (const [, args] of src.matchAll(/console\.[a-z]+\(([^\n]*)\);/g)) {
    assert.match(args, /^'[a-z ]+', err && err\.name$/, args);
  }
});

test('peekState reads the stored text as it is now in the browser, and is never available on the desktop', (t) => {
  const ls = listStorage({ 'cyberpad.v1': VAULT_TEXT, 'neonpad.v1': 'legacy' });
  const b = createPlatform(env({ localStorage: ls }));
  assert.equal(b.peekState(), VAULT_TEXT);
  ls.map.set('cyberpad.v1', '{"v":1,"notes":[]}'); // another tab wrote
  assert.equal(b.peekState(), '{"v":1,"notes":[]}', 'not cached');
  ls.map.delete('cyberpad.v1');
  assert.equal(b.peekState(), null, 'nothing stored under the state key: the legacy key is not consulted');
  const broken = { getItem() { throw new Error('SecurityError'); } };
  assert.equal(createPlatform(env({ localStorage: broken })).peekState(), undefined, 'unreadable is not the same as empty');

  const fake = fakeWebview();
  const d = createPlatform(env({ chrome: fake.chrome }));
  assert.equal(d.peekState(), undefined);
  assert.equal(fake.posted.length, 0, 'no bridge message is sent or added');
});
