'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const store = require('../js/core/store.js');

const ID = '0f8fad5b-d9cb-469f-a165-70867728950e';
const ENV = { v: 1, kdf: 'PBKDF2-SHA256', iter: 600000, salt: 'AAAAAAAAAAAAAAAAAAAAAA==', iv: 'AAAAAAAAAAAAAAAA', data: 'AAAA' };

test('round-trips a valid state', () => {
  const note = store.createNote('# hi', 1000, ID);
  const text = store.serialize({ notes: [note], settings: store.DEFAULT_SETTINGS, activeId: ID });
  const back = store.parseStored(text);
  assert.equal(back.error, null);
  assert.deepEqual(back.notes, [note]);
  assert.equal(back.activeId, ID);
});

test('corrupt or foreign data falls back safely', () => {
  assert.equal(store.parseStored('{not json').error, 'corrupt');
  assert.equal(store.parseStored('{"v":99}').error, 'unsupported');
  assert.deepEqual(store.parseStored('').notes, []);
});

test('invalid notes are dropped, not repaired into something unsafe', () => {
  const raw = {
    v: 1,
    notes: [
      { id: '../../etc', body: 'bad id' },
      { id: ID, body: 'x'.repeat(store.LIMITS.body + 1) },
      { id: ID, cipher: { ...ENV, iter: 10 } },
      { id: ID, body: 'ok', pinned: 'yes', history: [{ t: 'now', body: 1 }, { t: 5, body: 'old' }] },
      { id: ID, body: 'duplicate id' },
      null, 42, 'string',
    ],
  };
  const { notes } = store.validateState(raw, 7);
  assert.equal(notes.length, 1);
  assert.deepEqual(notes[0], { id: ID, body: 'ok', cipher: null, pinned: false, created: 7, updated: 7, history: [{ t: 5, body: 'old' }], file: null, folder: '', lang: '' });
});

test('encrypted notes never keep plaintext body or history', () => {
  const n = store.validateNote({ id: ID, body: 'leaked plaintext', cipher: ENV, history: [{ t: 1, body: 'old plaintext' }] });
  assert.equal(n.body, '');
  assert.deepEqual(n.history, []);
  const text = store.serialize({ notes: [{ ...n, body: 'in-memory plaintext' }], settings: store.DEFAULT_SETTINGS, activeId: null });
  assert.ok(!text.includes('plaintext'));
});

test('prototype pollution keys are ignored', () => {
  const back = store.parseStored('{"v":1,"__proto__":{"polluted":true},"settings":{"__proto__":{"x":1},"theme":"evil"},"notes":[]}');
  assert.equal({}.polluted, undefined);
  assert.equal(back.settings.theme, 'neon');
  assert.equal(Object.getPrototypeOf(back.settings), Object.prototype);
});

test('settings are allow-listed', () => {
  const s = store.validateState({ v: 1, settings: { theme: 'amber', view: 'nope', crt: 'true', autoLockMinutes: 7 } }).settings;
  assert.deepEqual(s, { ...store.DEFAULT_SETTINGS, theme: 'amber' });
});

test('themes: six settings, five screen themes, resolveTheme', () => {
  assert.deepEqual([...store.THEMES], ['system', 'light', 'dark', 'neon', 'amber', 'terminal']);
  assert.deepEqual([...store.SCREEN_THEMES], ['light', 'dark', 'neon', 'amber', 'terminal']);
  for (const t of ['light', 'dark', 'neon', 'amber', 'terminal']) {
    assert.equal(store.resolveTheme(t, true), t);
    assert.equal(store.resolveTheme(t, false), t);
  }
  assert.equal(store.resolveTheme('system', true), 'dark');
  assert.equal(store.resolveTheme('system', false), 'light');
  for (const bad of ['__proto__', 'constructor', null, 5, undefined, 'solarized']) {
    assert.equal(store.resolveTheme(bad, true), 'neon');
    assert.equal(store.resolveTheme(bad, false), 'neon');
  }
});

test('validateSettings accepts the six themes and falls back for an unknown one', () => {
  for (const t of store.THEMES) assert.equal(store.validateState({ v: 1, settings: { theme: t } }).settings.theme, t);
  assert.equal(store.validateState({ v: 1, settings: { theme: 'solarized' } }).settings.theme, 'neon');
});

test('renamed theme and legacy backups still load', () => {
  assert.equal(store.validateState({ v: 1, settings: { theme: 'phosphor' } }).settings.theme, 'terminal');
  assert.equal(store.validateState({ v: 1, settings: { theme: 'terminal' } }).settings.theme, 'terminal');
  assert.equal(store.validateState({ v: 1, settings: { theme: 'constructor' } }).settings.theme, 'neon');
  const legacy = JSON.stringify({ app: 'neonpad', v: 1, notes: [store.createNote('old', 1, ID)] });
  assert.equal(store.parseBackup(legacy).length, 1);
  assert.throws(() => store.parseBackup(JSON.stringify({ app: 'otherapp', v: 1, notes: [] })), store.StoreError);
  assert.equal(store.STORAGE_KEY, 'cyberpad.v1');
  assert.deepEqual(store.LEGACY_STORAGE_KEYS, ['neonpad.v1']);
});

test('history snapshots are throttled and bounded', () => {
  let h = [];
  h = store.addSnapshot(h, 'a', 0);
  h = store.addSnapshot(h, 'b', 1000);           // too soon
  h = store.addSnapshot(h, 'b', 61000);
  h = store.addSnapshot(h, 'b', 200000);         // unchanged
  assert.deepEqual(h.map((s) => s.body), ['a', 'b']);
  for (let i = 0; i < 50; i++) h = store.addSnapshot(h, `v${i}`, 0, true);
  assert.equal(h.length, store.LIMITS.history);
});

test('backup import validates and re-ids collisions', () => {
  const existing = [store.createNote('mine', 1, ID)];
  const backup = store.makeBackup([store.createNote('theirs', 2, ID)]);
  const incoming = store.parseBackup(backup);
  const merged = store.mergeNotes(existing, incoming);
  assert.equal(merged.notes.length, 2);
  assert.notEqual(merged.notes[1].id, ID);
  assert.throws(() => store.parseBackup('{"hello":1}'), store.StoreError);
  assert.throws(() => store.parseBackup('nope'), store.StoreError);
});

test('import file checks: extension allow-list, double extensions, size', () => {
  assert.equal(store.checkImportFile('notes.md', 10), 'md');
  assert.equal(store.checkImportFile('my.meeting.notes.txt', 10), 'txt');
  for (const bad of ['run.exe', 'page.exe', 'photo.png', 'noext', 'evil.html.md', 'x.js.txt', '']) {
    assert.throws(() => store.checkImportFile(bad, 10), store.StoreError, bad);
  }
  assert.throws(() => store.checkImportFile('big.txt', store.LIMITS.importBytes + 1), store.StoreError);
  assert.throws(() => store.checkImportFile('a.txt', -1), store.StoreError);
});

test('import decoding rejects non-UTF-8 and binary', () => {
  assert.equal(store.decodeImportBytes(new TextEncoder().encode('\ufeffhi\r\nthere')), 'hi\nthere');
  assert.throws(() => store.decodeImportBytes(new Uint8Array([0xff, 0xfe, 0x00])), store.StoreError);
  assert.throws(() => store.decodeImportBytes(new Uint8Array([0x61, 0x00, 0x62])), store.StoreError);
});

test('encrypted backup files round-trip and reject anything else', () => {
  const env = { v: 1, kdf: 'PBKDF2-SHA256', iter: 600000, salt: 'c2FsdHNhbHRzYWx0c2FsdA==', iv: 'aXZpdml2aXZpdml2', data: 'Y2lwaGVydGV4dA==' };
  const file = store.makeEncryptedBackup(env, 1700000000000);
  const parsed = JSON.parse(file);
  assert.equal(parsed.kind, 'encrypted-backup');
  assert.ok(!('notes' in parsed));
  assert.deepEqual(store.parseEncryptedBackup(file), env);

  // Plain backups and other JSON are "not an encrypted backup", so the plain path handles them.
  const notEnc = (t) => assert.throws(() => store.parseEncryptedBackup(t), (e) => e instanceof store.StoreError && e.message === 'not-encrypted-backup');
  notEnc(store.makeBackup([]));
  notEnc('{"hello": 1}');
  notEnc('not json');
  notEnc('[]');
  // Something claiming to be an encrypted backup but damaged is reported as damaged.
  const damaged = (patch) => assert.throws(
    () => store.parseEncryptedBackup(JSON.stringify({ ...parsed, ...patch })),
    (e) => e instanceof store.StoreError && /damaged/.test(e.message),
  );
  damaged({ cipher: { ...env, iter: 10 } });
  damaged({ cipher: { ...env, data: 'not base64!' } });
  damaged({ cipher: { ...env, kdf: 'MD5' } });
  damaged({ cipher: null });
  damaged({ v: 2 });
  assert.throws(() => store.makeEncryptedBackup({ ...env, iv: '' }), store.StoreError);
});

test('vault settings are validated booleans that default to on', () => {
  assert.equal(store.DEFAULT_SETTINGS.lockOnHide, true);
  assert.equal(store.DEFAULT_SETTINGS.clearClipboard, true);
  const s = store.validateState({ v: 1, settings: { lockOnHide: 'false', clearClipboard: 0 } }).settings;
  assert.equal(s.lockOnHide, true);
  assert.equal(s.clearClipboard, true);
  const off = store.validateState({ v: 1, settings: { lockOnHide: false, clearClipboard: false } }).settings;
  assert.equal(off.lockOnHide, false);
  assert.equal(off.clearClipboard, false);
});

const VALID_COPY = () => store.serialize({ notes: [store.createNote('hello', 1000, ID)], settings: { ...store.DEFAULT_SETTINGS }, activeId: ID });

test('pickState prefers a valid main copy', () => {
  const r = store.pickState(VALID_COPY(), VALID_COPY());
  assert.equal(r.source, 'main');
  assert.equal(r.unreadable, false);
  assert.equal(r.state.notes.length, 1);
});

test('pickState falls back to backup when main is damaged', () => {
  for (const bad of ['', '   ', '{"v":1,"notes":[', '\uFEFFgarbage', 'null', '[]']) {
    const r = store.pickState(bad, VALID_COPY());
    assert.equal(r.source, 'backup', JSON.stringify(bad));
    assert.equal(r.unreadable, true, JSON.stringify(bad));
    assert.equal(r.state.notes.length, 1);
  }
});

test('pickState uses backup without a warning when main is missing', () => {
  const r = store.pickState(null, VALID_COPY());
  assert.equal(r.source, 'backup');
  assert.equal(r.unreadable, false);
});

test('pickState reports none when both are unusable', () => {
  const bad = store.pickState('x', 'y');
  assert.equal(bad.source, 'none');
  assert.equal(bad.unreadable, true);
  assert.deepEqual(bad.state.notes, []);
  const none = store.pickState(null, null);
  assert.equal(none.source, 'none');
  assert.equal(none.unreadable, false);
});

test('pickState keeps a valid main and flags a damaged backup', () => {
  const r = store.pickState(VALID_COPY(), 'garbage');
  assert.equal(r.source, 'main');
  assert.equal(r.unreadable, true);
  assert.equal(r.state.notes.length, 1);
});

// ---- file links

const LINK = '0123456789abcdef0123456789abcdef';
const withFile = (file, extra = {}) => ({ id: ID, body: 'x', created: 1, updated: 1, file, ...extra });

test('validateNote keeps a valid file link and rebuilds it field by field', () => {
  const n = store.validateNote(withFile({ linkId: LINK, name: 'a.md', format: 'md', path: 'C:\\x' }));
  assert.deepEqual(n.file, { linkId: LINK, name: 'a.md', format: 'md' });
  for (const f of ['txt', 'md', 'cpnote']) assert.ok(store.FILE_FORMATS.includes(f));
  assert.equal(store.createNote('a').file, null);
  assert.equal(store.validateNote({ id: ID, body: '' }).file, null);
  const round = store.parseStored(store.serialize({ notes: [n], settings: { ...store.DEFAULT_SETTINGS }, activeId: ID }));
  assert.deepEqual(round.notes[0].file, { linkId: LINK, name: 'a.md', format: 'md' });
});

test("validateNote drops a link whose format doesn't match encryption", () => {
  assert.equal(store.validateNote(withFile({ linkId: LINK, name: 'a.cpnote', format: 'cpnote' })).file, null);
  assert.equal(store.validateNote(withFile({ linkId: LINK, name: 'a.md', format: 'md' }, { body: '', cipher: ENV })).file, null);
  assert.equal(store.validateNote(withFile({ linkId: LINK, name: 'a.txt', format: 'txt' }, { body: '', cipher: ENV })).file, null);
  assert.deepEqual(store.validateNote(withFile({ linkId: LINK, name: 'a.cpnote', format: 'cpnote' }, { body: '', cipher: ENV })).file,
    { linkId: LINK, name: 'a.cpnote', format: 'cpnote' });
});

test('validateNote drops malformed links', () => {
  const bad = [
    { linkId: 'ABC', name: 'a.md', format: 'md' },
    { linkId: LINK.toUpperCase(), name: 'a.md', format: 'md' },
    { linkId: LINK, name: 'a/b', format: 'md' },
    { linkId: LINK, name: 'a\\b', format: 'md' },
    { linkId: LINK, name: '', format: 'md' },
    { linkId: LINK, name: 'x'.repeat(256), format: 'md' },
    { linkId: LINK, name: 'a\nb', format: 'md' },
    { linkId: LINK, name: 'a\u007fb', format: 'md' },
    { linkId: LINK, name: 5, format: 'md' },
    { linkId: LINK, name: 'a.md', format: 'exe' },
    'string', [], 7, true,
  ];
  for (const f of bad) assert.equal(store.validateNote(withFile(f)).file, null, JSON.stringify(f));
  assert.equal(store.validateNote(withFile({ linkId: LINK, name: 'x'.repeat(255), format: 'txt' })).file.name.length, 255);
});

test('backups never carry file links', () => {
  const linked = store.validateNote(withFile({ linkId: LINK, name: 'a.md', format: 'md' }));
  const out = JSON.parse(store.makeBackup([linked]));
  assert.equal(out.notes[0].file, null);
  const crafted = JSON.stringify({ app: 'cyberpad', v: 1, notes: [withFile({ linkId: LINK, name: 'a.md', format: 'md' })] });
  assert.equal(store.parseBackup(crafted)[0].file, null);
});

test('mergeNotes strips links from incoming notes', () => {
  const linked = store.validateNote(withFile({ linkId: LINK, name: 'a.md', format: 'md' }));
  const r = store.mergeNotes([linked], [{ ...linked }, { ...linked, id: '1f8fad5b-d9cb-469f-a165-70867728950e' }]);
  assert.equal(r.notes[0].file.linkId, LINK);
  assert.equal(r.notes[1].file, null);
  assert.equal(r.notes[2].file, null);
});

test('validateNotes keeps a duplicate link id only on the first note', () => {
  const ID2 = '1f8fad5b-d9cb-469f-a165-70867728950e';
  const file = { linkId: LINK, name: 'a.md', format: 'md' };
  const notes = store.parseStored(JSON.stringify({ v: 1, notes: [
    { id: ID, body: 'a', created: 1, updated: 1, file },
    { id: ID2, body: 'b', created: 1, updated: 1, file },
  ] })).notes;
  assert.deepEqual(notes[0].file, file);
  assert.equal(notes[1].file, null);
});

test('cleanFolder accepts a tidy name and rejects everything else', () => {
  assert.equal(store.cleanFolder('  Client   work '), 'Client work');
  assert.equal(store.cleanFolder('a'.repeat(40)), 'a'.repeat(40));
  for (const bad of ['', '   ', 'a'.repeat(41), 'a/b', 'a\\b', 'a\u0008b', 'a\nb', '\u200b', '\u200b\u200d', '\u2060 \ufeff', '\u0085', 'a\u0000b', 'a\u007fb', 7, null, undefined, {}, ['x'], true]) {
    assert.equal(store.cleanFolder(bad), '');
  }
  assert.equal(store.cleanFolder('__proto__'), '__proto__');
  for (const bad of ['A\u200bB', 'a\u202eb', '\u2066x\u2069']) assert.equal(store.cleanFolder(bad), '');
});

test('mergeNotes does not push the folder count past the limit', () => {
  const mk = (i, folder) => ({ ...store.createNote('n', 1, `id-${String(i).padStart(8, '0')}`), folder });
  const existing = Array.from({ length: store.LIMITS.folders }, (_, i) => mk(i, `F${i}`));
  const incoming = [mk(500, 'Brand new'), mk(501, 'F7'), mk(502, 'Brand new')];
  const r = store.mergeNotes(existing, incoming);
  const byId = (id) => r.notes.find((n) => n.id === id);
  assert.equal(byId('id-00000500').folder, '');
  assert.equal(byId('id-00000501').folder, 'F7');
  assert.equal(byId('id-00000502').folder, '');
  assert.equal(store.folderList(r.notes).length, store.LIMITS.folders);
});

test('notes keep a valid folder through validate, serialize and backup', () => {
  const n = { ...store.createNote('hi', 1000, 'a'.repeat(32)), folder: 'Clients' };
  assert.equal(store.createNote('x').folder, '');
  const state = store.validateState(JSON.parse(store.serialize({ notes: [n], settings: store.DEFAULT_SETTINGS, activeId: n.id })));
  assert.equal(state.notes[0].folder, 'Clients');
  assert.equal(store.parseBackup(store.makeBackup([n]))[0].folder, 'Clients');
});

test('data written before folders existed loads with no folder', () => {
  const old = { v: 1, activeId: null, settings: { theme: 'amber' }, notes: [{ id: 'b'.repeat(32), body: 'old', pinned: true, created: 1, updated: 2, history: [] }] };
  const state = store.validateState(old);
  assert.equal(state.notes.length, 1);
  assert.equal(state.notes[0].folder, '');
  assert.equal(state.notes[0].pinned, true);
  assert.equal(state.settings.arrows, true);
  assert.deepEqual(state.settings.collapsedFolders, []);
});

test('bad folder values are dropped, the note is kept', () => {
  const mk = (i, folder) => ({ id: String(i).padStart(32, '0'), body: 'x', created: 1, updated: 1, folder });
  const notes = store.validateNotes([mk(1, 'a/b'), mk(2, 5), mk(3, 'x'.repeat(5000)), mk(4, 'line\nbreak'), mk(5, 'Fine')], 10);
  assert.deepEqual(notes.map((n) => n.folder), ['', '', '', '', 'Fine']);
});

test('at most 100 distinct folders survive validation', () => {
  const list = Array.from({ length: 120 }, (_, i) => ({ id: String(i).padStart(32, '0'), body: 'x', created: 1, updated: 1, folder: `F${i}` }));
  const notes = store.validateNotes(list, 10);
  assert.equal(notes.length, 120);
  assert.equal(new Set(notes.map((n) => n.folder).filter(Boolean)).size, 100);
  assert.equal(notes[100].folder, '');
});

test('folderList counts and sorts, ignoring case', () => {
  const f = (folder) => ({ ...store.createNote('x'), folder });
  assert.deepEqual(store.folderList([f('beta'), f('Alpha'), f(''), f('beta'), f('alpha')]),
    [{ name: 'Alpha', count: 1 }, { name: 'alpha', count: 1 }, { name: 'beta', count: 2 }]);
  assert.deepEqual(store.folderList([]), []);
});

test('collapsedFolders and arrows settings are validated', () => {
  const s = store.validateSettings({ arrows: false, collapsedFolders: ['A', 'A', 'b/c', 9, ' x', 'B'] });
  assert.equal(s.arrows, false);
  assert.deepEqual(s.collapsedFolders, ['A', 'B']);
  assert.deepEqual(store.validateSettings({ arrows: 'no', collapsedFolders: 'A' }).collapsedFolders, []);
  assert.equal(store.validateSettings({ arrows: 'no' }).arrows, true);
});

test('cleanFolder rejects C1 controls and names made only of blank-looking letters', () => {
  for (const bad of ['a\u0085b', 'ㅤ', '⠀ ㅤ', ' ᅟᅠﾠ ']) assert.equal(store.cleanFolder(bad), '');
  assert.equal(store.cleanFolder('AㅤB'), 'AㅤB');
  assert.equal(store.cleanFolder('⠀x'), '⠀x');
});

test('cleanFolder collapses a no-break space like other whitespace', () => {
  assert.equal(store.cleanFolder('a  b'), 'a b');
  assert.equal(store.cleanFolder(' a '), 'a');
  assert.equal(store.cleanFolder(' '), '');
});

test('collapsedFolders is capped at 100 valid names', () => {
  const names = Array.from({ length: 150 }, (_, i) => `F${i}`);
  const s = store.validateSettings({ collapsedFolders: names });
  assert.equal(s.collapsedFolders.length, 100);
  assert.deepEqual(s.collapsedFolders, names.slice(0, 100));
});

test('the folder of an encrypted note survives save, load and backup', () => {
  const n = { ...store.validateNote({ id: ID, cipher: ENV }), folder: 'Vault' };
  assert.ok(n.cipher);
  const state = store.validateState(JSON.parse(store.serialize({ notes: [n], settings: store.DEFAULT_SETTINGS, activeId: ID })));
  assert.equal(state.notes[0].folder, 'Vault');
  assert.ok(state.notes[0].cipher);
  assert.equal(state.notes[0].body, '');
  const back = store.parseBackup(store.makeBackup([n]));
  assert.equal(back[0].folder, 'Vault');
  assert.ok(back[0].cipher);
});

// ---- script mode: lang and lineNumbers ----

const withLang = (lang, extra = {}) => ({ id: ID, body: 'x', created: 1, updated: 1, lang, ...extra });

test('lang: every listed id is kept, in the listed order', () => {
  assert.equal(store.LANGS.length, 24);
  assert.equal(Object.isFrozen(store.LANGS), true);
  assert.deepEqual([...store.LANGS].slice(0, 3), ['bash', 'c', 'cpp']);
  for (const id of store.LANGS) assert.equal(store.validateNote(withLang(id)).lang, id);
});

test('lang: an unknown, mixed-case, numeric, __proto__ or object value loads as empty and the note is kept', () => {
  const bad = ['cobol', 'Python', 'PYTHON', ' python', 'python ', 5, true, null, undefined, [], ['python'], {}, { toString: 'python' }, '__proto__', 'constructor', 'toString', 'hasOwnProperty', ''];
  for (const v of bad) {
    const n = store.validateNote(withLang(v));
    assert.ok(n, JSON.stringify(v));
    assert.equal(n.lang, '', JSON.stringify(v));
    assert.equal(n.body, 'x');
  }
  assert.equal(store.validateNote(JSON.parse('{"id":"' + ID + '","body":"x","lang":{"__proto__":"python"}}')).lang, '');
});

test('lang: a note saved before this change loads with an empty lang', () => {
  const old = { v: 1, activeId: null, settings: {}, notes: [{ id: ID, body: 'old', pinned: false, created: 1, updated: 1, history: [], folder: 'A' }] };
  const state = store.validateState(old);
  assert.equal(state.notes[0].lang, '');
  assert.equal(state.settings.lineNumbers, 'script');
});

test('lang: createNote gives an empty lang', () => {
  assert.equal(store.createNote('a', 1, ID).lang, '');
});

test('lang: survives serialize then load, also on an encrypted note', () => {
  const plain = { ...store.createNote('print(1)', 1, ID), lang: 'python' };
  const sealed = { ...store.createNote('', 1, '1f8fad5b-d9cb-469f-a165-70867728950e'), cipher: ENV, lang: 'go' };
  const text = store.serialize({ notes: [plain, sealed], settings: store.DEFAULT_SETTINGS, activeId: ID });
  assert.equal(JSON.parse(text).notes[1].lang, 'go');
  const back = store.parseStored(text);
  assert.deepEqual(back.notes.map((n) => n.lang), ['python', 'go']);
});

test('lang: serialize writes an invalid in-memory value as empty', () => {
  const n = { ...store.createNote('a', 1, ID), lang: '__proto__' };
  assert.equal(JSON.parse(store.serialize({ notes: [n], settings: store.DEFAULT_SETTINGS, activeId: null })).notes[0].lang, '');
});

test('lang: travels in a backup and an import; a bad value in the file loads as empty', () => {
  const n = { ...store.createNote('SELECT 1', 1, ID), lang: 'sql' };
  const text = store.makeBackup([n], 5);
  assert.equal(JSON.parse(text).notes[0].lang, 'sql');
  assert.equal(store.parseBackup(text)[0].lang, 'sql');
  const raw = JSON.parse(text);
  raw.notes[0].lang = 'Klingon';
  assert.equal(store.parseBackup(JSON.stringify(raw))[0].lang, '');
  delete raw.notes[0].lang;
  assert.equal(store.parseBackup(JSON.stringify(raw))[0].lang, '');
});

test('lang: mergeNotes keeps it, also for an imported note given a fresh id', () => {
  const a = { ...store.createNote('a', 1, ID), lang: 'rust' };
  const b = { ...store.createNote('b', 1, ID), lang: 'yaml' };
  const merged = store.mergeNotes([a], [b]);
  assert.equal(merged.notes[0].lang, 'rust');
  assert.equal(merged.notes[1].lang, 'yaml');
  assert.notEqual(merged.notes[1].id, ID);
});

test('lineNumbers setting: accepts script, all and off; defaults to script; anything else falls back to script', () => {
  assert.equal(store.DEFAULT_SETTINGS.lineNumbers, 'script');
  assert.deepEqual([...store.LINE_NUMBERS], ['script', 'all', 'off']);
  for (const v of ['script', 'all', 'off']) assert.equal(store.validateSettings({ lineNumbers: v }).lineNumbers, v);
  for (const v of ['ALL', 'on', '', true, false, 1, null, undefined, [], ['all'], {}, '__proto__']) {
    assert.equal(store.validateSettings({ lineNumbers: v }).lineNumbers, 'script', JSON.stringify(v));
  }
  assert.equal(store.validateSettings(null).lineNumbers, 'script');
  assert.equal(store.validateSettings({}).lineNumbers, 'script');
});

test('lineNumbers setting: survives serialize then load', () => {
  const text = store.serialize({ notes: [], settings: { ...store.DEFAULT_SETTINGS, lineNumbers: 'off' }, activeId: null });
  assert.equal(store.parseStored(text).settings.lineNumbers, 'off');
});

// ---- file types, languages and settings added for IDE mode and CTF

const SPEC_TABLE = {
  Notes: ['txt', 'md', 'markdown'], Encrypted: ['cpnote'], Python: ['py', 'pyw'], JavaScript: ['js', 'mjs', 'cjs', 'jsx'],
  TypeScript: ['ts', 'tsx'], Shell: ['sh', 'bash', 'zsh'], PowerShell: ['ps1', 'psm1', 'psd1'], Batch: ['bat', 'cmd'],
  C: ['c', 'h'], 'C++': ['cpp', 'cc', 'cxx', 'hpp'], 'C#': ['cs'], Java: ['java'], Go: ['go'], Rust: ['rs'], Ruby: ['rb'],
  PHP: ['php'], Lua: ['lua'], Perl: ['pl'], SQL: ['sql'], HTML: ['html', 'htm'], XML: ['xml', 'xsd', 'xsl', 'svg'],
  CSS: ['css', 'scss'], JSON: ['json', 'jsonl'], YAML: ['yaml', 'yml'],
  'TOML and INI': ['toml', 'ini', 'cfg', 'conf', 'properties', 'env'],
  'Plain text': ['log', 'csv', 'tsv', 'diff', 'patch', 'nfo', 'lst', 'rules', 'yar', 'yara', 'nse', 'asm', 's', 'tex', 'rst', 'gitignore'],
};
const SPEC_LANG = {
  Notes: '', Encrypted: '', Python: 'python', JavaScript: 'javascript', TypeScript: 'typescript', Shell: 'bash', PowerShell: 'powershell',
  Batch: 'batch', C: 'c', 'C++': 'cpp', 'C#': 'csharp', Java: 'java', Go: 'go', Rust: 'rust', Ruby: 'ruby', PHP: 'php', Lua: 'lua',
  Perl: 'perl', SQL: 'sql', HTML: 'html', XML: 'xml', CSS: 'css', JSON: 'json', YAML: 'yaml', 'TOML and INI': 'ini', 'Plain text': 'plain',
};

test('FILE_TYPES: the spec table row by row, in order, frozen', () => {
  const expected = [];
  for (const [group, exts] of Object.entries(SPEC_TABLE)) for (const ext of exts) expected.push({ ext, lang: SPEC_LANG[group], group });
  assert.deepEqual(store.FILE_TYPES.map((t) => ({ ...t })), expected);
  assert.equal(store.FILE_TYPES.length, 69);
  assert.equal(Object.isFrozen(store.FILE_TYPES), true);
  for (const t of store.FILE_TYPES) assert.equal(Object.isFrozen(t), true, t.ext);
});

test('FILE_TYPES: extensions are unique, lower-case, well formed; every lang is empty or in LANGS', () => {
  const seen = new Set();
  for (const t of store.FILE_TYPES) {
    assert.match(t.ext, /^[a-z0-9]{1,12}$/);
    assert.equal(t.ext, t.ext.toLowerCase());
    assert.equal(seen.has(t.ext), false, `duplicate ${t.ext}`);
    seen.add(t.ext);
    assert.ok(t.lang === '' || store.LANGS.includes(t.lang), t.ext);
    assert.ok(['txt', 'md', 'markdown', 'cpnote'].includes(t.ext) === (t.lang === ''), t.ext);
  }
  for (const id of store.LANGS) assert.ok(store.FILE_TYPES.some((t) => t.lang === id), `no extension opens as ${id}`);
});

test('FILE_FORMATS is the frozen list of all 69 extensions', () => {
  assert.equal(store.FILE_FORMATS.length, 69);
  assert.equal(Object.isFrozen(store.FILE_FORMATS), true);
  assert.deepEqual([...store.FILE_FORMATS], store.FILE_TYPES.map((t) => t.ext));
  for (const f of ['txt', 'md', 'cpnote']) assert.ok(store.FILE_FORMATS.includes(f));
});

test('fileTypeOf: every extension resolves to its lang; anything else is null', () => {
  for (const [group, exts] of Object.entries(SPEC_TABLE)) {
    for (const ext of exts) {
      const t = store.fileTypeOf(ext);
      assert.equal(t.ext, ext);
      assert.equal(t.lang, SPEC_LANG[group], ext);
      assert.equal(t.group, group, ext);
    }
  }
  for (const bad of ['PY', 'Py', '.py', 'py ', ' py', 'py\n', '', 'exe', 'py.exe', '__proto__', 'constructor', 'toString', 'hasOwnProperty', null, undefined, 5, true, {}, [], ['py'], { toString: () => 'py' }]) {
    assert.equal(store.fileTypeOf(bad), null, JSON.stringify(bad));
  }
});

test('defaultExtFor: encrypted gives cpnote, plain gives txt, Markdown gives md, a language its first extension', () => {
  assert.equal(store.defaultExtFor({ cipher: { v: 1 }, lang: 'python' }), 'cpnote');
  assert.equal(store.defaultExtFor({ cipher: null, lang: '' }), 'md');
  assert.equal(store.defaultExtFor({ lang: 'plain' }), 'txt');
  const first = { python: 'py', javascript: 'js', typescript: 'ts', bash: 'sh', powershell: 'ps1', batch: 'bat', c: 'c', cpp: 'cpp', csharp: 'cs', java: 'java', go: 'go', rust: 'rs', ruby: 'rb', php: 'php', lua: 'lua', perl: 'pl', sql: 'sql', html: 'html', xml: 'xml', css: 'css', json: 'json', yaml: 'yaml', ini: 'toml' };
  for (const [lang, ext] of Object.entries(first)) assert.equal(store.defaultExtFor({ cipher: null, lang }), ext, lang);
  for (const id of store.LANGS) assert.ok(store.FILE_FORMATS.includes(store.defaultExtFor({ lang: id })), id);
  for (const bad of [null, undefined, 5, 'x', [], {}, { lang: '__proto__' }, { lang: 'Python' }, { lang: 5 }]) {
    assert.ok(store.FILE_FORMATS.includes(store.defaultExtFor(bad)), JSON.stringify(bad));
  }
});

test('extensionsFor: all extensions of a language in table order, [] for unknown ids', () => {
  assert.deepEqual(store.extensionsFor('python'), ['py', 'pyw']);
  assert.deepEqual(store.extensionsFor('ini'), ['toml', 'ini', 'cfg', 'conf', 'properties', 'env']);
  assert.equal(store.extensionsFor('plain').length, 16);
  assert.deepEqual(store.extensionsFor(''), ['txt', 'md', 'markdown', 'cpnote']);
  for (const bad of ['__proto__', 'Python', 'cobol', null, undefined, 5, {}, []]) assert.deepEqual(store.extensionsFor(bad), [], JSON.stringify(bad));
  const all = store.LANGS.flatMap((id) => store.extensionsFor(id)).concat(store.extensionsFor(''));
  assert.equal(all.length, 69);
});

test('validateFile: every listed format is accepted for the right encryption state', () => {
  for (const ext of store.FILE_FORMATS) {
    const plain = store.validateNote(withFile({ linkId: LINK, name: `a.${ext}`, format: ext }));
    const sealed = store.validateNote(withFile({ linkId: LINK, name: `a.${ext}`, format: ext }, { cipher: ENV }));
    assert.equal(plain.file === null, ext === 'cpnote', ext);
    assert.equal(sealed.file === null, ext !== 'cpnote', ext);
    if (plain.file) assert.equal(plain.file.format, ext);
  }
  for (const bad of ['PY', 'exe', '', '__proto__', 'py ', null, 5, {}, ['py']]) {
    assert.equal(store.validateNote(withFile({ linkId: LINK, name: 'a.py', format: bad })).file, null, JSON.stringify(bad));
  }
});

test('old stored data loads unchanged: txt, md and cpnote links, no new settings', () => {
  const old = { v: 1, activeId: null, settings: { theme: 'amber', lineNumbers: 'all' }, notes: [
    { id: ID, body: 'a', created: 1, updated: 1, file: { linkId: LINK, name: 'a.txt', format: 'txt' } },
    { id: 'b'.repeat(32), body: 'b', created: 1, updated: 1, file: { linkId: 'f'.repeat(32), name: 'b.md', format: 'md' } },
    { id: 'c'.repeat(32), cipher: ENV, created: 1, updated: 1, file: { linkId: 'e'.repeat(32), name: 'c.cpnote', format: 'cpnote' } },
  ] };
  const s = store.validateState(old);
  assert.deepEqual(s.notes.map((n) => n.file.format), ['txt', 'md', 'cpnote']);
  assert.equal(s.settings.theme, 'amber');
  assert.equal(s.settings.lineNumbers, 'all');
  assert.equal(s.settings.syntaxColors, true);
  assert.equal(s.settings.selectionToolbar, true);
  assert.deepEqual(s.settings.flagPrefixes, ['flag', 'ctf', 'HTB', 'picoCTF', 'THM', 'DUCTF']);
});

test('LANGS: the eight new ids follow the sixteen, in order, and load', () => {
  assert.deepEqual([...store.LANGS].slice(16), ['batch', 'ruby', 'php', 'lua', 'perl', 'xml', 'ini', 'plain']);
  assert.deepEqual([...store.LANGS].slice(0, 16), ['bash', 'c', 'cpp', 'csharp', 'css', 'go', 'html', 'java', 'javascript', 'json', 'powershell', 'python', 'rust', 'sql', 'typescript', 'yaml']);
  assert.equal(store.validateNote(withLang('plain')).lang, 'plain');
});

test('new settings: syntaxColors and selectionToolbar are booleans defaulting to true', () => {
  assert.equal(store.DEFAULT_SETTINGS.syntaxColors, true);
  assert.equal(store.DEFAULT_SETTINGS.selectionToolbar, true);
  const off = store.validateState({ v: 1, settings: { syntaxColors: false, selectionToolbar: false } }).settings;
  assert.equal(off.syntaxColors, false);
  assert.equal(off.selectionToolbar, false);
  for (const bad of ['false', 0, null, 'no', [], {}]) {
    const s = store.validateState({ v: 1, settings: { syntaxColors: bad, selectionToolbar: bad } }).settings;
    assert.equal(s.syntaxColors, true, JSON.stringify(bad));
    assert.equal(s.selectionToolbar, true, JSON.stringify(bad));
  }
});

const DEFAULT_FLAGS = ['flag', 'ctf', 'HTB', 'picoCTF', 'THM', 'DUCTF'];
const flags = (v) => store.validateState({ v: 1, settings: { flagPrefixes: v } }).settings.flagPrefixes;

test('flagPrefixes: the default, a valid list and its order are kept', () => {
  assert.deepEqual([...store.DEFAULT_SETTINGS.flagPrefixes], DEFAULT_FLAGS);
  assert.deepEqual(flags(['abc', 'X_1', 'a']), ['abc', 'X_1', 'a']);
  assert.deepEqual(flags(undefined), DEFAULT_FLAGS);
});

test('flagPrefixes: hostile values are dropped, never repaired', () => {
  assert.deepEqual(flags(['a.*', 'flag{', '(x)', 'a b', '', 'ok', '\\d', 'x|y', 'é', 'a\n', '[a]', '$']), ['ok']);
  assert.deepEqual(flags(['x'.repeat(21), 'y'.repeat(20)]), ['y'.repeat(20)]);
  assert.deepEqual(flags([5, null, {}, ['a'], true, 'good']), ['good']);
  assert.deepEqual(flags(['__proto__', 'constructor']), ['__proto__', 'constructor']);
});

test('flagPrefixes: duplicates ignoring case keep the first spelling; at most 30', () => {
  assert.deepEqual(flags(['HTB', 'htb', 'Htb', 'THM']), ['HTB', 'THM']);
  const many = Array.from({ length: 100 }, (_, i) => `p${i}`);
  const out = flags(many);
  assert.equal(out.length, 30);
  assert.deepEqual(out, many.slice(0, 30));
});

test('flagPrefixes: not an array, or nothing valid left, gives the defaults', () => {
  for (const bad of ['flag', 5, null, true, {}, { 0: 'flag', length: 1 }, [], ['a.b'], [''], [5], 'x'.repeat(100)]) {
    assert.deepEqual(flags(bad), DEFAULT_FLAGS, JSON.stringify(bad));
  }
});

test('flagPrefixes: a fresh array every time, never the shared default', () => {
  const a = flags(undefined);
  a.push('mutated');
  assert.deepEqual(flags(undefined), DEFAULT_FLAGS);
  assert.notEqual(store.validateSettings(null).flagPrefixes, store.DEFAULT_SETTINGS.flagPrefixes);
  assert.notEqual(store.validateSettings({}).flagPrefixes, store.DEFAULT_SETTINGS.flagPrefixes);
  assert.deepEqual(DEFAULT_FLAGS, [...store.DEFAULT_SETTINGS.flagPrefixes]);
  const list = ['one', 'two'];
  assert.notEqual(flags(list), list);
});

test('flagPrefixes survive serialize and load', () => {
  const settings = { ...store.DEFAULT_SETTINGS, flagPrefixes: ['abc', 'DEF'] };
  const back = store.parseStored(store.serialize({ notes: [], settings, activeId: null }));
  assert.deepEqual(back.settings.flagPrefixes, ['abc', 'DEF']);
});

test('import extensions: every listed type except cpnote; the error sentence and the risky rule stay', () => {
  assert.deepEqual([...store.IMPORT_EXTENSIONS], store.FILE_FORMATS.filter((e) => e !== 'cpnote'));
  assert.ok(store.IMPORT_EXTENSIONS.includes('json'));
  for (const ext of store.IMPORT_EXTENSIONS) assert.equal(store.checkImportFile(`a.${ext}`, 10), ext);
  assert.equal(store.checkImportFile('A.PY', 10), 'py');
  for (const bad of ['a.cpnote', 'a.exe', 'a.py ', 'a.py:stream', 'noext', 'a.docx']) {
    assert.throws(() => store.checkImportFile(bad, 10), { message: 'CyberPad cannot import that file type.' }, bad);
  }
  assert.throws(() => store.checkImportFile('x.exe.py', 10), /suspicious double extension/);
  assert.throws(() => store.checkImportFile('x.ps1.log', 10), /suspicious double extension/);
  assert.throws(() => store.checkImportFile('x.bat.txt', 10), /suspicious double extension/);
});

test('reportLanguage: en or it, default en, anything else falls back to the default', () => {
  assert.equal(store.DEFAULT_SETTINGS.reportLanguage, 'en');
  assert.deepEqual([...store.REPORT_LANGUAGES], ['en', 'it']);
  assert.ok(Object.isFrozen(store.REPORT_LANGUAGES));
  const lang = (v) => store.validateState({ v: 1, settings: { reportLanguage: v } }).settings.reportLanguage;
  assert.equal(lang('it'), 'it');
  assert.equal(lang('en'), 'en');
  assert.equal(store.validateSettings({}).reportLanguage, 'en');
  assert.equal(store.validateSettings(null).reportLanguage, 'en');
  for (const bad of ['IT', 'It', ' it', 'it ', 'ita', 'de', '', 'en-GB', 0, 1, true, null, ['it'], { 0: 'it' }, '__proto__', 'constructor', 'toString', 'i\u0000t', 'x'.repeat(100000)]) {
    assert.equal(lang(bad), 'en', JSON.stringify(bad).slice(0, 40));
  }
});

test('reportLanguage survives serialize and load, and old stored data gets the default', () => {
  const settings = { ...store.DEFAULT_SETTINGS, reportLanguage: 'it' };
  const back = store.parseStored(store.serialize({ notes: [], settings, activeId: null }));
  assert.equal(back.settings.reportLanguage, 'it');
  assert.equal(store.validateState({ v: 1, settings: { theme: 'amber' }, notes: [] }).settings.reportLanguage, 'en');
});

test('a backup carries no settings: a reportLanguage in a backup file is never imported', () => {
  const made = JSON.parse(store.makeBackup([store.createNote('hello', 1000, ID)], 2000));
  assert.equal('settings' in made, false);
  const notes = store.parseBackup(JSON.stringify({ ...made, settings: { reportLanguage: 'it' }, reportLanguage: 'it' }));
  assert.equal(notes.length, 1);
  assert.deepEqual(Object.keys(notes[0]).sort(), Object.keys(store.validateNote(store.createNote('x', 1, ID))).sort());
  assert.equal('reportLanguage' in notes[0], false);
});

// ------------------------------------------------- master passphrase: the vault envelope

const VAULT = { app: 'cyberpad-vault', v: 1, kdf: 'PBKDF2-SHA256', iter: 600000, salt: 'AAAAAAAAAAAAAAAAAAAAAA==', iv: 'AAAAAAAAAAAAAAAA', data: 'A'.repeat(24) };
const VAULT_TEXT = JSON.stringify(VAULT);
const PLAIN_TEXT = store.serialize({ notes: [store.createNote('plain note', 1000, ID)], settings: store.DEFAULT_SETTINGS, activeId: ID });

test('vault envelope: a valid one is recognised and returned without the app field', () => {
  assert.equal(store.isVaultEnvelope(VAULT_TEXT), true);
  assert.deepEqual(store.validateVaultEnvelope(VAULT), { v: 1, kdf: 'PBKDF2-SHA256', iter: 600000, salt: VAULT.salt, iv: VAULT.iv, data: VAULT.data });
  assert.deepEqual(store.parseVaultEnvelope(VAULT_TEXT), store.validateVaultEnvelope(VAULT));
  assert.equal(store.MASTER_MIN_PASSPHRASE, 12);
  assert.equal(store.VAULT_APP, 'cyberpad-vault');
});

test('vault envelope: missing and extra fields are refused', () => {
  for (const key of Object.keys(VAULT)) {
    const missing = { ...VAULT };
    delete missing[key];
    assert.equal(store.validateVaultEnvelope(missing), null, `missing ${key}`);
  }
  assert.equal(store.validateVaultEnvelope({ ...VAULT, extra: 1 }), null);
  assert.equal(store.validateVaultEnvelope({ ...VAULT, notes: [] }), null, 'never an envelope and notes at once');
  assert.equal(store.validateVaultEnvelope({ ...VAULT, [Symbol('x')]: 1 }), null);
  const hidden = { ...VAULT };
  Object.defineProperty(hidden, 'more', { value: 1, enumerable: false });
  assert.equal(store.validateVaultEnvelope(hidden), null, 'non-enumerable extras count too');
});

test('vault envelope: wrong types, version, KDF, and iterations out of range are refused', () => {
  const bad = [
    { v: 2 }, { v: '1' }, { v: 1.5 }, { v: null },
    { kdf: 'PBKDF2-SHA1' }, { kdf: 'pbkdf2-sha256' }, { kdf: 1 },
    { iter: 99999 }, { iter: 5000001 }, { iter: 1e12 }, { iter: 600000.5 }, { iter: '600000' }, { iter: -600000 }, { iter: Infinity }, { iter: NaN }, { iter: null },
    { salt: 'AAAA' }, { salt: 'A'.repeat(24) }, { salt: `${'A'.repeat(21)}!==` }, { salt: `${VAULT.salt}AAAA` }, { salt: 5 }, { salt: null }, { salt: ['AAAAAAAAAAAAAAAAAAAAAA=='] },
    { iv: 'AAAA' }, { iv: 'A'.repeat(20) }, { iv: 'AAAAAAAAAAAAAA==' }, { iv: 'AAAAAAAAAAAAAAA*' }, { iv: 7 },
    { data: '' }, { data: 'AAAA' }, { data: 'A'.repeat(25) }, { data: `${'A'.repeat(23)}*` }, { data: 12 }, { data: null }, { data: { length: 24 } },
    { app: 'cyberpad' }, { app: 'CYBERPAD-VAULT' }, { app: ['cyberpad-vault'] },
  ];
  for (const change of bad) assert.equal(store.validateVaultEnvelope({ ...VAULT, ...change }), null, JSON.stringify(change));
  for (const notObject of [null, undefined, 'x', 5, [], [VAULT], () => VAULT]) assert.equal(store.validateVaultEnvelope(notObject), null);
  assert.ok(store.validateVaultEnvelope({ ...VAULT, iter: 100000 }));
  assert.ok(store.validateVaultEnvelope({ ...VAULT, iter: 5000000 }));
});

test('vault envelope: oversized fields and oversized texts are refused', () => {
  const max = store.LIMITS.vaultChars;
  assert.equal(max, 64 * 1024 * 1024);
  assert.equal(store.validateVaultEnvelope({ ...VAULT, data: 'A'.repeat(max + 4) }), null);
  // A text over the limit is unreadable even when its envelope would pass on its own.
  const padded = `${VAULT_TEXT}${' '.repeat(max)}`;
  assert.equal(store.isVaultEnvelope(padded), true, 'it still claims to be a vault');
  assert.equal(store.parseVaultEnvelope(padded), null);
  assert.equal(store.pickStored(padded, null).kind, 'state');
  assert.equal(store.pickStored(padded, null).unreadable, true);
});

test('vault envelope: prototype-polluting keys and inherited fields are refused', () => {
  const polluted = JSON.parse(`{"__proto__":{"polluted":true},${VAULT_TEXT.slice(1)}`);
  assert.equal(store.validateVaultEnvelope(polluted), null, '__proto__ as an own key is an extra field');
  assert.equal({}.polluted, undefined);
  // Fields that come from a prototype are not the envelope's own.
  assert.equal(store.validateVaultEnvelope(Object.create(VAULT)), null);
  const partly = Object.create({ data: VAULT.data });
  Object.assign(partly, { app: VAULT.app, v: 1, kdf: VAULT.kdf, iter: VAULT.iter, salt: VAULT.salt, iv: VAULT.iv });
  assert.equal(store.validateVaultEnvelope(partly), null);
  class Odd { constructor() { Object.assign(this, VAULT); } }
  assert.equal(store.validateVaultEnvelope(new Odd()), null, 'only a plain object');
  for (const key of ['constructor', 'toString', 'hasOwnProperty']) {
    assert.equal(store.validateVaultEnvelope({ ...VAULT, [key]: 'x' }), null);
  }
});

test('vault envelope: detection is by the own app field only', () => {
  assert.equal(store.isVaultEnvelope(PLAIN_TEXT), false);
  // A plain state that merely contains the word, in a note or as a folder, is still plain notes.
  const wordy = store.serialize({ notes: [{ ...store.createNote('cyberpad-vault {"app":"cyberpad-vault"}', 1, ID), folder: 'cyberpad-vault' }], settings: store.DEFAULT_SETTINGS, activeId: ID });
  assert.equal(store.isVaultEnvelope(wordy), false);
  assert.equal(store.pickStored(wordy, null).kind, 'state');
  assert.equal(store.pickStored(wordy, null).state.notes[0].body, 'cyberpad-vault {"app":"cyberpad-vault"}');
  for (const text of ['', 'null', '[]', '"cyberpad-vault"', '{not json', '{"app":"cyberpad"}', '[{"app":"cyberpad-vault"}]', '{"nested":{"app":"cyberpad-vault"}}']) {
    assert.equal(store.isVaultEnvelope(text), false, text);
  }
  for (const notText of [null, undefined, 5, VAULT, [VAULT_TEXT]]) assert.equal(store.isVaultEnvelope(notText), false);
  assert.equal(store.isVaultEnvelope('{"app":"cyberpad-vault"}'), true, 'claims it, although it is not a valid one');
  assert.equal(store.isVaultEnvelope(`  ${VAULT_TEXT}\n`), true);
});

test('a text that claims to be a vault is never read as notes', () => {
  // The envelope carries v: 1 like a state, so the state parser has to refuse it by name.
  assert.equal(store.parseStored(VAULT_TEXT).error, 'vault');
  assert.deepEqual(store.parseStored(VAULT_TEXT).notes, []);
  assert.equal(store.validateState(VAULT).error, 'vault');
  // A state with real notes plus the vault marker: refused as a whole, its notes are not taken.
  const mixed = JSON.stringify({ ...JSON.parse(PLAIN_TEXT), app: 'cyberpad-vault' });
  assert.equal(store.parseStored(mixed).error, 'vault');
  assert.deepEqual(store.parseStored(mixed).notes, []);
  assert.equal(store.parseVaultEnvelope(mixed), null);
  const picked = store.pickStored(mixed, null);
  assert.deepEqual([picked.kind, picked.source, picked.unreadable, picked.state.notes.length], ['state', 'none', true, 0]);
  // The older chooser treats every envelope as unreadable, so it can never return one as an empty state.
  const old = store.pickState(VAULT_TEXT, null);
  assert.deepEqual([old.source, old.unreadable], ['none', true]);
  assert.equal(store.pickState(VAULT_TEXT, PLAIN_TEXT).source, 'backup');
});

test('makeVaultEnvelope writes exactly the seven fields, and refuses anything that would not validate', () => {
  const env = { v: 1, kdf: 'PBKDF2-SHA256', iter: 600000, salt: VAULT.salt, iv: VAULT.iv, data: VAULT.data };
  const text = store.makeVaultEnvelope(env);
  assert.equal(text, VAULT_TEXT);
  assert.ok(text.startsWith('{"app":"cyberpad-vault",'));
  assert.deepEqual(Object.keys(JSON.parse(text)), ['app', 'v', 'kdf', 'iter', 'salt', 'iv', 'data']);
  assert.deepEqual(store.parseVaultEnvelope(text), env);
  assert.throws(() => store.makeVaultEnvelope({ ...env, iter: 10 }), store.StoreError);
  assert.throws(() => store.makeVaultEnvelope({ ...env, extra: 'plain text leaking' }), store.StoreError);
  assert.throws(() => store.makeVaultEnvelope({ ...env, data: undefined }), store.StoreError);
  assert.throws(() => store.makeVaultEnvelope(null), store.StoreError);
  assert.throws(() => store.makeVaultEnvelope('{"v":1}'), store.StoreError);
});

test('pickStored: plain copies behave exactly as pickState', () => {
  const other = store.serialize({ notes: [store.createNote('backup note', 5, ID)], settings: store.DEFAULT_SETTINGS, activeId: ID });
  for (const [main, backup] of [[PLAIN_TEXT, other], [PLAIN_TEXT, null], [null, other], ['{broken', other], [PLAIN_TEXT, '{broken'], ['', other], ['null', null], [null, null], ['{broken', 'also broken'], ['{"v":99}', other]]) {
    const a = store.pickState(main, backup, 9);
    const b = store.pickStored(main, backup, 9);
    assert.equal(b.kind, 'state');
    assert.deepEqual({ state: b.state, source: b.source, unreadable: b.unreadable }, a, JSON.stringify([main && main.slice(0, 12), backup && backup.slice(0, 12)]));
  }
});

test('pickStored: main and backup when one or both are envelopes or unreadable', () => {
  const other = { ...VAULT, iv: 'BBBBBBBBBBBBBBBB' };
  const otherText = JSON.stringify(other);
  const env = store.validateVaultEnvelope(VAULT);
  const env2 = store.validateVaultEnvelope(other);
  const brokenVault = JSON.stringify({ ...VAULT, iter: 1 });

  // Both are envelopes: main first, backup offered as the fallback.
  assert.deepEqual(store.pickStored(VAULT_TEXT, otherText), { kind: 'vault', main: env, backup: env2, unreadable: false });
  // Browser: no backup.
  assert.deepEqual(store.pickStored(VAULT_TEXT, null), { kind: 'vault', main: env, backup: null, unreadable: false });
  // Main envelope, backup unreadable (damaged, or an envelope that fails validation).
  assert.deepEqual(store.pickStored(VAULT_TEXT, '{broken'), { kind: 'vault', main: env, backup: null, unreadable: true });
  assert.deepEqual(store.pickStored(VAULT_TEXT, brokenVault), { kind: 'vault', main: env, backup: null, unreadable: true });
  // Main envelope, backup still plain (the first save after setting the passphrase): the plain copy is ignored,
  // never offered in place of the copy that asks for a passphrase.
  const mixed = store.pickStored(VAULT_TEXT, PLAIN_TEXT);
  assert.deepEqual(mixed, { kind: 'vault', main: env, backup: null, unreadable: false });
  assert.equal('state' in mixed, false);
  // Main missing or unreadable, backup an envelope: ask for the passphrase and open the backup.
  assert.deepEqual(store.pickStored(null, VAULT_TEXT), { kind: 'vault', main: null, backup: env, unreadable: false });
  assert.deepEqual(store.pickStored('{broken', VAULT_TEXT), { kind: 'vault', main: null, backup: env, unreadable: true });
  assert.deepEqual(store.pickStored(brokenVault, VAULT_TEXT), { kind: 'vault', main: null, backup: env, unreadable: true });
  assert.deepEqual(store.pickStored('', VAULT_TEXT), { kind: 'vault', main: null, backup: env, unreadable: true });
  // Main plain, backup an envelope (the first save after removing the passphrase): the plain main copy is the state.
  const removed = store.pickStored(PLAIN_TEXT, VAULT_TEXT);
  assert.deepEqual([removed.kind, removed.source, removed.unreadable], ['state', 'main', false]);
  // A damaged envelope alone, or with a damaged backup: nothing usable, and never notes.
  for (const [m, b] of [[brokenVault, null], [brokenVault, '{broken'], [brokenVault, brokenVault], ['{broken', brokenVault]]) {
    const none = store.pickStored(m, b);
    assert.deepEqual([none.kind, none.source, none.unreadable, none.state.notes.length], ['state', 'none', true, 0]);
  }
  // A damaged envelope as main with a plain backup: the backup is used, and the main copy is reported unreadable.
  const fallback = store.pickStored(brokenVault, PLAIN_TEXT);
  assert.deepEqual([fallback.kind, fallback.source, fallback.unreadable], ['state', 'backup', true]);
});

test('pickStored: a main copy that claims to be a vault but is not valid never lets a plain copy open unasked', () => {
  const damaged = [
    JSON.stringify({ ...VAULT, v: 7 }),                         // wrong version
    JSON.stringify({ ...VAULT, extra: 1 }),                     // extra field
    VAULT_TEXT.replace('cyberpad-vault', 'Cyberpad-Vault'),     // the marker altered, the envelope fields still there
    JSON.stringify({ kdf: VAULT.kdf, salt: VAULT.salt }),       // truncated to a few envelope fields
    JSON.stringify({ app: 'cyberpad-vault' }),                  // the marker alone
    JSON.stringify({ data: VAULT.data, notes: 'not a list' }),
  ];
  for (const main of damaged) {
    const withBackup = store.pickStored(main, PLAIN_TEXT);
    assert.deepEqual([withBackup.kind, withBackup.source, withBackup.unreadable, withBackup.downgraded], ['state', 'backup', true, true], main.slice(0, 40));
    const alone = store.pickStored(main, null);
    assert.deepEqual([alone.kind, alone.source, alone.unreadable, alone.downgraded, alone.state.notes.length], ['state', 'none', true, true, 0], main.slice(0, 40));
    assert.equal(store.pickStored(main, '{broken').downgraded, true);
    // A valid envelope as the backup still asks for the passphrase.
    assert.equal(store.pickStored(main, VAULT_TEXT).kind, 'vault');
  }
  // Ordinary cases are not downgrades.
  assert.equal(store.pickStored(PLAIN_TEXT, null).downgraded, false);
  assert.equal(store.pickStored(PLAIN_TEXT, VAULT_TEXT).downgraded, false);
  assert.equal(store.pickStored('{broken', PLAIN_TEXT).downgraded, false);
  assert.equal(store.pickStored(null, PLAIN_TEXT).downgraded, false);
  assert.equal(store.pickStored(null, null).downgraded, false);
  assert.equal(store.pickStored('{"v":99}', PLAIN_TEXT).downgraded, false);
});

test('an object with envelope fields and no notes list is never notes, whatever its app field says', () => {
  for (const key of ['kdf', 'salt', 'iv', 'data']) {
    const raw = { v: 1, [key]: 'x', settings: { theme: 'amber' } };
    assert.equal(store.validateState(raw).error, 'vault', key);
    assert.equal(store.isVaultEnvelope(JSON.stringify(raw)), true, key);
    assert.equal(store.parseStored(JSON.stringify(raw)).settings.theme, 'neon', 'nothing of it is taken');
  }
  assert.equal(store.validateState({ app: 'Cyberpad-Vault', v: 1, kdf: 'PBKDF2-SHA256', iter: 600000, salt: VAULT.salt, iv: VAULT.iv, data: VAULT.data }).error, 'vault');
  // States as they are stored, old and new, keep loading: with a notes list such a key is just an unknown field.
  assert.equal(store.validateState({ v: 1, notes: [], data: 'x', salt: 'y' }).error, null);
  assert.equal(store.validateState({ v: 1, notes: [{ id: ID, body: 'kdf salt iv data' }] }).notes.length, 1);
  assert.equal(store.validateState({ v: 1 }).error, null, 'an empty old state');
  assert.equal(store.validateState({ v: 1, settings: { theme: 'amber' } }).settings.theme, 'amber');
  assert.equal(store.parseStored(PLAIN_TEXT).error, null);
  // Inherited fields do not make an envelope.
  assert.equal(store.validateState(Object.assign(Object.create({ kdf: 'x' }), { v: 1 })).error, null);
});

test('the size limit of a sealed state, with the limit injected small', () => {
  const env = (dataChars) => ({ v: 1, kdf: 'PBKDF2-SHA256', iter: 600000, salt: VAULT.salt, iv: VAULT.iv, data: 'A'.repeat(dataChars) });
  const tooLarge = (e) => e instanceof store.StoreError && e.reason === 'too-large';
  // Data over the limit.
  assert.throws(() => store.makeVaultEnvelope(env(1004), 1000), tooLarge);
  // The narrow case: the data fits, the whole text does not. No text is produced that could be written but not read back.
  assert.throws(() => store.makeVaultEnvelope(env(1000), 1000), tooLarge);
  assert.throws(() => store.makeVaultEnvelope(env(900), 1000), tooLarge);
  const fits = store.makeVaultEnvelope(env(800), 1000);
  assert.ok(fits.length <= 1000);
  assert.ok(store.validateVaultEnvelope(JSON.parse(fits), 1000));
  // Every text it produces is one the reader accepts, right up to the limit.
  for (let chars = 24; chars <= 1100; chars += 4) {
    let text = null;
    try { text = store.makeVaultEnvelope(env(chars), 1000); } catch (e) { assert.ok(tooLarge(e), `${chars}: only "too large" stops it`); }
    if (text !== null) { assert.ok(text.length <= 1000, String(chars)); assert.ok(store.validateVaultEnvelope(JSON.parse(text), 1000), String(chars)); }
  }
  // An invalid envelope is a different error, not "too large".
  assert.throws(() => store.makeVaultEnvelope({ ...env(24), iter: 1 }, 1000), (e) => e instanceof store.StoreError && e.reason !== 'too-large');
  // With the real limit, the text and the reader agree as well.
  assert.equal(store.makeVaultEnvelope(env(24)).length <= store.LIMITS.vaultChars, true);
});

test('sealedChars and fitsSealed predict the stored size, so a state that cannot fit is refused before a passphrase is set', async () => {
  const vault = require('../js/core/vault.js');
  const key = await vault.createKey('a-long-enough-passphrase', vault.MIN_ITERATIONS);
  for (const text of ['', 'a', 'ab', 'abc', 'x'.repeat(1000), 'è✓😀'.repeat(333), JSON.stringify({ v: 1, notes: [] })]) {
    const bytes = new TextEncoder().encode(text).length;
    const stored = store.makeVaultEnvelope(await vault.seal(key, text, 'state'));
    assert.ok(stored.length <= store.sealedChars(bytes), `${bytes} bytes: never under-estimated`);
    assert.ok(store.sealedChars(bytes) - stored.length <= 4, 'and close');
    assert.equal(store.fitsSealed(bytes, stored.length + 4), true);
    assert.equal(store.fitsSealed(bytes, stored.length - 1), false);
  }
  // About 48 MB of ASCII fits in the 64 Mi characters of the stored file; text in other scripts takes more bytes.
  assert.equal(store.fitsSealed(48 * 1000 * 1000), true);
  assert.equal(store.fitsSealed(51 * 1000 * 1000), false);
  for (const bad of [-1, 1.5, NaN, Infinity, '10', null, undefined]) assert.equal(store.fitsSealed(bad), false, String(bad));
});

test('an envelope that no longer parses still claims to be a vault: cut short, something appended, a byte-order mark', () => {
  const other = JSON.stringify({ ...VAULT, iv: 'BBBBBBBBBBBBBBBB' });
  const unparseable = {
    'cut short by 20 characters': VAULT_TEXT.slice(0, -20),
    'cut after the marker': VAULT_TEXT.slice(0, 30),
    'one trailing character': `${VAULT_TEXT}x`,
    'a second document appended': `${VAULT_TEXT}${PLAIN_TEXT}`,
    'a byte-order mark': `﻿${VAULT_TEXT}`,
    'a byte-order mark and white space, cut short': `﻿ \n\t${VAULT_TEXT.slice(0, -5)}`,
    'white space inside, cut short': '{ "app" : "cyberpad-vault", "v": 1, "kdf": "PBKDF2-SHA2',
  };
  for (const [what, main] of Object.entries(unparseable)) {
    assert.throws(() => JSON.parse(main), SyntaxError, `${what}: really unparseable`);
    assert.equal(store.claimsVaultText(main), true, what);
    assert.equal(store.isVaultEnvelope(main), false, `${what}: not a parseable envelope`);
    assert.equal(store.parseVaultEnvelope(main), null, `${what}: nothing to unlock`);
    assert.equal(store.parseStored(main).notes.length, 0);
    // With a plain backup: the backup is the only readable copy, and the caller is told to ask first.
    const withPlain = store.pickStored(main, PLAIN_TEXT);
    assert.deepEqual([withPlain.kind, withPlain.source, withPlain.unreadable, withPlain.downgraded], ['state', 'backup', true, true], what);
    // With an envelope as the backup: the passphrase is asked, the main copy is reported unreadable.
    const withVault = store.pickStored(main, other);
    assert.deepEqual([withVault.kind, withVault.main, withVault.unreadable], ['vault', null, true], what);
    assert.ok(withVault.backup);
    // Alone (the browser): nothing opens, and it is not an ordinary first run.
    const alone = store.pickStored(main, null);
    assert.deepEqual([alone.kind, alone.source, alone.unreadable, alone.downgraded, alone.state.notes.length], ['state', 'none', true, true, 0], what);
    // The older chooser never took it for notes either.
    assert.equal(store.pickState(main, null).source, 'none');
  }
});

test('leading white space alone leaves a valid envelope valid', () => {
  for (const main of [`  ${VAULT_TEXT}`, `\n\t${VAULT_TEXT}\n`, `${' '.repeat(300)}${VAULT_TEXT}`]) {
    assert.equal(store.claimsVaultText(main), true);
    assert.ok(store.parseVaultEnvelope(main));
    const withPlain = store.pickStored(main, PLAIN_TEXT);
    assert.equal(withPlain.kind, 'vault');
    assert.ok(withPlain.main);
    assert.equal(store.pickStored(main, null).kind, 'vault');
    assert.equal(store.pickStored(main, VAULT_TEXT).kind, 'vault');
  }
});

test('a plain state that holds the marker in a note is plain notes, parseable or not, and never a downgrade', () => {
  const body = '{"app":"cyberpad-vault","v":1,"kdf":"PBKDF2-SHA256"} cyberpad-vault';
  const marked = store.serialize({ notes: [store.createNote(body, 1, ID)], settings: store.DEFAULT_SETTINGS, activeId: ID });
  assert.ok(marked.startsWith('{"v":1,'), 'a plain state starts with its version, never with the marker');
  assert.equal(store.claimsVaultText(marked), false);
  for (const backup of [PLAIN_TEXT, VAULT_TEXT, null]) {
    const picked = store.pickStored(marked, backup);
    assert.deepEqual([picked.kind, picked.source, picked.downgraded], ['state', 'main', false]);
    assert.equal(picked.state.notes[0].body, body);
  }
  // The same state damaged: an ordinary unreadable file, as before. The marker is not at its start.
  for (const broken of [marked.slice(0, -10), `${marked}x`, `﻿${marked}`]) {
    assert.equal(store.claimsVaultText(broken), false);
    const withPlain = store.pickStored(broken, PLAIN_TEXT);
    assert.deepEqual([withPlain.kind, withPlain.source, withPlain.unreadable, withPlain.downgraded], ['state', 'backup', true, false]);
    assert.equal(store.pickStored(broken, VAULT_TEXT).kind, 'vault');
    const alone = store.pickStored(broken, null);
    assert.deepEqual([alone.source, alone.unreadable, alone.downgraded], ['none', true, false]);
  }
  // A state whose first note starts with the marker, with the notes list first (not how CyberPad writes it): still plain.
  const notesFirst = `{"notes":[{"id":"${ID}","body":"{\\"app\\":\\"cyberpad-vault\\""}],"v":1}`;
  assert.equal(store.claimsVaultText(notesFirst), false);
  assert.equal(store.pickStored(notesFirst, null).state.notes.length, 1);
});

test('claimsVaultText: bounded, and one answer for every kind of text', () => {
  assert.equal(store.claimsVaultText(VAULT_TEXT), true);
  assert.equal(store.claimsVaultText(JSON.stringify({ ...VAULT, v: 7 })), true);
  assert.equal(store.claimsVaultText('{"kdf":"x","salt":"y"}'), true, 'envelope fields without a notes list');
  assert.equal(store.claimsVaultText('{"v":1,"notes":[],"app":"cyberpad-vault"}'), true, 'the marker as an own field, anywhere');
  for (const plain of [PLAIN_TEXT, '', 'null', '[]', '{broken', '{"v":99}', '"cyberpad-vault"', 'cyberpad-vault', '{"app":"cyberpad"}', '{"app":"cyberpad-vaults"', '{"application":"cyberpad-vault"', '[{"app":"cyberpad-vault"']) {
    assert.equal(store.claimsVaultText(plain), false, plain.slice(0, 30));
  }
  for (const notText of [null, undefined, 5, {}, [VAULT_TEXT]]) assert.equal(store.claimsVaultText(notText), false);
  // Only the start of the text is looked at for an unparseable one: the marker far inside does not count.
  assert.equal(store.claimsVaultText(`${' '.repeat(300)}{"app":"cyberpad-vault"`), false);
  assert.equal(store.claimsVaultText(`{broken ${'x'.repeat(500)} {"app":"cyberpad-vault"`), false);
  // A 64 MB unparseable text is answered from its head, quickly.
  const big = `{"app":"cyberpad-vault","data":"${'A'.repeat(64 * 1024 * 1024)}`;
  const t0 = Date.now();
  assert.equal(store.claimsVaultText(big), true);
  assert.ok(Date.now() - t0 < 200);
});

// ------------------------------------------------------------------ the bin

const DAY = 24 * 60 * 60 * 1000;
const NOW = 1800000000000;
const binId = (i) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`;
const binEntry = (i, at, body = `note ${i}`) => ({ note: store.createNote(body, 1000, binId(i)), deletedAt: at });

test('the bin: a state without one is written exactly as before, and reads back with an empty bin', () => {
  const note = store.createNote('# hi', 1000, ID);
  const base = { notes: [note], settings: store.DEFAULT_SETTINGS, activeId: ID };
  const text = store.serialize(base);
  assert.equal(store.serialize({ ...base, trash: [] }), text, 'an empty bin leaves no field');
  assert.equal(store.serialize({ ...base, trash: undefined }), text);
  assert.ok(!text.includes('trash'));
  const old = store.parseStored(text, NOW);
  assert.deepEqual(old.trash, []);
  assert.equal(old.trashStale, false);
  assert.deepEqual(store.validateState({ v: 1 }, NOW).trash, []);
  assert.deepEqual(store.parseStored('', NOW).trash, []);
});

test('the bin: serialize and parse round trip, with text, folder, pin, language, history and dates', () => {
  const live = store.createNote('live', 1000, ID);
  const gone = { ...store.createNote('print(1)', 2000, binId(1)), pinned: true, folder: 'Work', lang: 'python', updated: 3000, history: [{ t: 2500, body: 'old' }] };
  const sealed = { ...store.createNote('', 2000, binId(2)), cipher: ENV };
  const trash = [{ note: gone, deletedAt: NOW - DAY }, { note: sealed, deletedAt: NOW - 5 }];
  const text = store.serialize({ notes: [live], settings: store.DEFAULT_SETTINGS, activeId: ID, trash });
  const back = store.parseStored(text, NOW);
  assert.equal(back.error, null);
  assert.deepEqual(back.notes, [live]);
  assert.deepEqual(back.trash, trash);
  assert.equal(back.trashStale, false);
  assert.equal(store.serialize({ notes: back.notes, settings: back.settings, activeId: back.activeId, trash: back.trash }), text, 'stable');
});

test('the bin: an encrypted note is stored as ciphertext only, and a file link never goes in', () => {
  const sealed = { ...store.createNote('', 1, binId(1)), cipher: ENV, body: 'in-memory plaintext', history: [{ t: 1, body: 'old plaintext' }], file: { linkId: 'a'.repeat(32), name: 'x.cpnote', format: 'cpnote' } };
  const trash = store.addToTrash([], sealed, NOW);
  assert.equal(trash[0].note.body, '');
  assert.deepEqual(trash[0].note.history, []);
  assert.equal(trash[0].note.file, null);
  assert.deepEqual(trash[0].note.cipher, ENV);
  const text = store.serialize({ notes: [], settings: store.DEFAULT_SETTINGS, activeId: null, trash: [{ note: sealed, deletedAt: NOW }] });
  assert.ok(!text.includes('plaintext') && !text.includes('x.cpnote'), 'serialize strips them too, whatever the caller holds');
  // A stored entry that carries a link (not written by CyberPad) loses it; plaintext next to ciphertext is not kept.
  const raw = { v: 1, notes: [], trash: [{ note: { id: binId(2), body: 'leak', cipher: ENV, file: { linkId: 'b'.repeat(32), name: 'y.cpnote', format: 'cpnote' } }, deletedAt: NOW }] };
  const back = store.validateState(raw, NOW).trash;
  assert.equal(back.length, 1);
  assert.equal(back[0].note.file, null);
  assert.equal(back[0].note.body, '');
});

test('the bin: bad shapes are dropped, never repaired', () => {
  const good = binEntry(1, NOW - 1000);
  const list = [
    null, 42, 'text', [], [good.note, NOW],
    {},
    { note: good.note },                                // no time
    { deletedAt: NOW },                                 // no note
    { note: good.note, deletedAt: String(NOW) },
    { note: good.note, deletedAt: -1 },
    { note: good.note, deletedAt: 1.5 },
    { note: good.note, deletedAt: NaN },
    { note: good.note, deletedAt: null },
    { note: null, deletedAt: NOW },
    { note: 'x', deletedAt: NOW },
    { note: [], deletedAt: NOW },
    good,
  ];
  assert.deepEqual(store.validateTrash(list, NOW), [good]);
  for (const notList of [null, undefined, 5, 'x', {}, { length: 1, 0: good }]) assert.deepEqual(store.validateTrash(notList, NOW), []);
  const st = store.validateState({ v: 1, notes: [], trash: list }, NOW);
  assert.deepEqual(st.trash, [good]);
  assert.equal(st.trashStale, true, 'the stored copy still holds what was dropped');
  assert.equal(store.validateState({ v: 1, notes: [], trash: 'x' }, NOW).trashStale, true);
});

test('the bin: an entry whose note fails validation is dropped; a second entry with the same id too', () => {
  const good = binEntry(1, NOW - 10);
  const list = [
    { note: { id: '../../etc', body: 'bad id' }, deletedAt: NOW },
    { note: { id: binId(2), body: 'x'.repeat(store.LIMITS.body + 1) }, deletedAt: NOW },
    { note: { id: binId(3), cipher: { ...ENV, iter: 10 } }, deletedAt: NOW },
    { note: { body: 'no id' }, deletedAt: NOW },
    good,
    { note: { ...good.note, body: 'same id again' }, deletedAt: NOW - 5 },
  ];
  assert.deepEqual(store.validateTrash(list, NOW), [good]);
  // The same field rules as a stored note: a bad folder, language or history entry is not carried over.
  const odd = store.validateTrash([{ note: { id: binId(4), body: 'ok', folder: 'a/b', lang: '__proto__', pinned: 'yes', history: [{ t: 'now', body: 1 }, { t: 5, body: 'old' }] }, deletedAt: NOW }], NOW);
  assert.deepEqual(odd[0].note, { id: binId(4), body: 'ok', cipher: null, pinned: false, created: NOW, updated: NOW, history: [{ t: 5, body: 'old' }], file: null, folder: '', lang: '' });
});

test('the bin: future and expired dates', () => {
  const at = (deletedAt) => store.validateTrash([binEntry(1, deletedAt)], NOW).length;
  assert.equal(at(NOW), 1);
  assert.equal(at(NOW - store.LIMITS.trashMs), 1, 'exactly 30 days: still kept');
  assert.equal(at(NOW - store.LIMITS.trashMs - 1), 0, 'older than 30 days');
  assert.equal(at(0), 0);
  assert.equal(at(NOW + store.LIMITS.trashFutureMs), 1, 'a clock set back by up to a day');
  assert.equal(at(NOW + store.LIMITS.trashFutureMs + 1), 0, 'more than a day in the future');
  assert.equal(at(8.64e15), 0);
  assert.equal(store.LIMITS.trashMs, 30 * DAY);
  assert.equal(store.LIMITS.trash, 200);
});

test('the bin: more than 200 entries keeps the newest 200, and the scan is bounded', () => {
  const many = [];
  for (let i = 0; i < 250; i++) many.push(binEntry(i, NOW - 250 + i));
  const kept = store.validateTrash(many, NOW);
  assert.equal(kept.length, 200);
  assert.equal(kept[0].note.id, binId(50), 'the 50 oldest went');
  assert.equal(kept[199].note.id, binId(249));
  const huge = new Array(100000).fill(binEntry(1, NOW));
  assert.equal(store.validateTrash(huge, NOW).length, 1);
  const tail = new Array(5000).fill(null).concat([binEntry(2, NOW)]);
  assert.deepEqual(store.validateTrash(tail, NOW), [], 'only the first 1,000 raw entries are looked at');
  const text = store.serialize({ notes: [], settings: store.DEFAULT_SETTINGS, activeId: null, trash: many });
  assert.equal(JSON.parse(text).trash.length, 200, 'serialize never writes more than the limit');
});

test('the bin: prototype-polluting keys do nothing', () => {
  const text = `{"v":1,"notes":[],"trash":[
    {"__proto__":{"note":{"id":"${binId(1)}","body":"inherited"},"deletedAt":${NOW}}},
    {"note":{"id":"${binId(2)}","body":"ok","__proto__":{"pinned":true,"folder":"Evil"},"constructor":{"prototype":{"x":1}}},"deletedAt":${NOW},"__proto__":{"polluted":true}},
    {"constructor":{"prototype":{"polluted":true}},"note":{"id":"${binId(3)}","body":"three"},"deletedAt":${NOW}}
  ],"__proto__":{"trash":[{"note":{"id":"${binId(4)}","body":"x"},"deletedAt":${NOW}}]}}`;
  const back = store.parseStored(text, NOW);
  assert.equal({}.polluted, undefined);
  assert.equal({}.x, undefined);
  assert.deepEqual(back.trash.map((e) => e.note.id), [binId(2), binId(3)], 'an entry is read from its own fields only');
  for (const e of back.trash) {
    assert.equal(Object.getPrototypeOf(e), Object.prototype);
    assert.equal(Object.getPrototypeOf(e.note), Object.prototype);
    assert.deepEqual(Object.keys(e), ['note', 'deletedAt']);
  }
  assert.equal(back.trash[0].note.pinned, false);
  assert.equal(back.trash[0].note.folder, '');
  // A bin that exists only on the prototype of the parsed state is not a bin.
  const inherited = Object.create({ trash: [binEntry(1, NOW)] });
  inherited.v = 1;
  inherited.notes = [];
  assert.deepEqual(store.validateState(inherited, NOW).trash, []);
});

test('the bin: adding copies the note, replaces the same id, and a full bin loses its oldest', () => {
  const note = { ...store.createNote('text', 1, binId(1)), history: [{ t: 1, body: 'v1' }] };
  const one = store.addToTrash([], note, NOW);
  assert.deepEqual(one, [{ note: { ...note, file: null }, deletedAt: NOW }]);
  assert.notEqual(one[0].note, note);
  assert.notEqual(one[0].note.history, note.history);
  assert.notEqual(one[0].note.history[0], note.history[0], 'a later edit of the note does not reach the bin');
  const again = store.addToTrash(one, { ...note, body: 'newer' }, NOW + 5);
  assert.equal(again.length, 1);
  assert.equal(again[0].note.body, 'newer');
  assert.equal(one[0].note.body, 'text', 'the list given is not changed');

  let full = [];
  for (let i = 0; i < 200; i++) full.push(binEntry(i, NOW - 1000 + i));
  full = store.validateTrash(full, NOW);
  assert.equal(full.length, 200);
  const next = store.addToTrash(full, store.createNote('newest', 1, binId(999)), NOW);
  assert.equal(next.length, 200);
  assert.ok(!next.some((e) => e.note.id === binId(0)), 'the oldest one went');
  assert.equal(next[0].note.id, binId(1));
  assert.equal(next[199].note.id, binId(999));
  assert.equal(full.length, 200);
  assert.equal(store.addToTrash(null, note, NOW).length, 1);
});

test('the bin: purge by age', () => {
  const trash = [binEntry(1, NOW - 31 * DAY), binEntry(2, NOW - 30 * DAY), binEntry(3, NOW - DAY), binEntry(4, NOW)];
  assert.deepEqual(store.purgeTrash(trash, NOW).map((e) => e.note.id), [binId(2), binId(3), binId(4)]);
  assert.deepEqual(store.purgeTrash(trash, NOW + 29 * DAY + 1).map((e) => e.note.id), [binId(4)]);
  assert.deepEqual(store.purgeTrash(trash, NOW + 31 * DAY), []);
  assert.equal(trash.length, 4, 'a new list');
  assert.deepEqual(store.purgeTrash(null, NOW), []);
  assert.deepEqual(store.purgeTrash([], NOW), []);
});

test('the bin: when storage is full, bin entries go before any history is trimmed', () => {
  const trash = [binEntry(3, NOW - 1), binEntry(1, NOW - 3), binEntry(2, NOW - 2)];
  const first = store.makeRoom(trash);
  assert.equal(first.trimHistory, false, 'history is left alone while the bin holds anything');
  assert.equal(first.dropped, 2);
  assert.deepEqual(first.trash.map((e) => e.note.id), [binId(3)], 'the oldest went, the newest stays');
  const second = store.makeRoom(first.trash);
  assert.deepEqual([second.trimHistory, second.dropped, second.trash.length], [false, 1, 0]);
  const third = store.makeRoom(second.trash);
  assert.deepEqual(third, { trash: [], dropped: 0, trimHistory: true }, 'only an empty bin lets history be trimmed');
  assert.equal(store.makeRoom(null).trimHistory, true);
  // A full bin is empty after at most eight tries.
  let bin = [];
  for (let i = 0; i < 200; i++) bin.push(binEntry(i, NOW - i));
  let tries = 0;
  while (bin.length && tries < 50) { bin = store.makeRoom(bin).trash; tries++; }
  assert.equal(tries, 8);
  assert.equal(store.HISTORY_WHEN_FULL, 3);
});

test('the bin: a state too long to store loses its oldest bin entries, as many as it takes', () => {
  const trash = [binEntry(1, NOW - 3, 'a'.repeat(1000)), binEntry(2, NOW - 2, 'b'.repeat(1000)), binEntry(3, NOW - 1, 'c'.repeat(1000))];
  const state = (t) => store.serialize({ notes: [], settings: store.DEFAULT_SETTINGS, activeId: null, trash: t });
  const full = state(trash).length;
  assert.equal(store.trimTrashToFit(trash, 0).length, 3);
  assert.equal(store.trimTrashToFit(trash, -5).length, 3);
  assert.equal(store.trimTrashToFit(trash, NaN).length, 3);
  for (const excess of [1, 500, 1200, 2500]) {
    const kept = store.trimTrashToFit(trash, excess);
    assert.ok(full - state(kept).length >= excess, `freed at least ${excess}`);
    assert.ok(kept.every((e, i) => e === trash[trash.length - kept.length + i]), 'the newest are the ones kept');
  }
  assert.equal(store.trimTrashToFit(trash, 1).length, 2);
  assert.equal(store.trimTrashToFit(trash, 1200).length, 1);
  assert.deepEqual(store.trimTrashToFit(trash, 1e9), [], 'not enough in the bin: all of it goes');
  assert.deepEqual(store.trimTrashToFit(null, 10), []);
});

test('the bin: backups never include it', () => {
  const live = store.createNote('live', 1, ID);
  const text = store.makeBackup([live], NOW);
  assert.ok(!Object.keys(JSON.parse(text)).includes('trash'));
  // A backup file that carries a bin anyway: its entries are not imported.
  const forged = JSON.stringify({ app: 'cyberpad', v: 1, exported: NOW, notes: [live], trash: [binEntry(1, NOW)] });
  assert.deepEqual(store.parseBackup(forged, NOW).map((n) => n.id), [ID]);
});
