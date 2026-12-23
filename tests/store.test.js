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

test('themes: seven settings (Custom is the last), five screen themes, resolveTheme', () => {
  assert.deepEqual([...store.THEMES], ['system', 'light', 'dark', 'neon', 'amber', 'terminal', 'custom']);
  assert.equal(store.CUSTOM_THEME, 'custom');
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

test('validateSettings accepts the six built-in themes and falls back for an unknown one', () => {
  for (const t of store.THEMES.filter((x) => x !== 'custom')) assert.equal(store.validateState({ v: 1, settings: { theme: t } }).settings.theme, t);
  // Custom is a theme only together with nine valid colours (tests/theme.test.js).
  assert.equal(store.validateState({ v: 1, settings: { theme: 'custom' } }).settings.theme, 'neon');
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

test('splitKnown: a backup imported again brings only the notes that are not here yet', () => {
  const nid = (n) => `1f8fad5b-d9cb-469f-a165-${String(n).padStart(12, '0')}`;
  const read = (notes) => store.parseBackup(store.makeBackup(notes));
  const old = { ...store.createNote('old', 5, nid(1)), history: [{ t: 1, body: 'older' }] };
  const enc = { ...store.createNote('', 6, nid(2)), cipher: { ...ENV } };
  const twin = store.createNote('old', 5, nid(3)); // same text and time as the first, in the same backup
  const backup = read([old, enc, twin]);

  const empty = store.splitKnown([], backup);
  assert.deepEqual([empty.fresh.length, empty.known], [3, 0], 'nothing is dropped because of another note of the same backup');
  let held = store.mergeNotes([], empty.fresh).notes;
  assert.deepEqual([store.splitKnown(held, backup).fresh.length, store.splitKnown(held, backup).known], [0, 3]);

  // Moved, pinned or kept as an earlier version changes nothing about the text: still known.
  held = held.map((n) => ({ ...n, pinned: true, folder: 'work' }));
  assert.equal(store.splitKnown(held, backup).known, 3);

  // Changed since: the backup's text comes in once as a new note, and is known the next time.
  held = [{ ...old, body: 'new', updated: 9 }, enc, twin].map((n) => ({ ...n }));
  held[2].body = 'also changed';
  const again = store.splitKnown(held, backup);
  assert.deepEqual([again.fresh.map((n) => n.id), again.known], [[nid(1), nid(3)], 1]);
  held = store.mergeNotes(held, again.fresh).notes;
  assert.equal(held.length, 5);
  assert.equal(store.splitKnown(held, backup).known, 3);

  // An earlier version, another ciphertext or a picture that is not here is never lost.
  assert.equal(store.splitKnown([{ ...old, history: [] }], read([old])).known, 0);
  assert.equal(store.splitKnown([{ ...enc, cipher: { ...ENV, data: 'BBBB' } }], read([enc])).known, 0);
  assert.equal(store.splitKnown([store.createNote('old', 7, nid(9))], read([twin])).known, 0, 'the same text written at another time is another note');
  const pic = (id) => [{ id: id.repeat(32) }];
  assert.equal(store.splitKnown([{ ...twin, images: pic('a') }], [{ ...twin, images: pic('a') }]).known, 1);
  assert.equal(store.splitKnown([{ ...twin, images: pic('b') }], [{ ...twin, images: pic('a') }]).known, 0);
});

test('importing a backup leaves out the notes that are here, before any picture is checked, and says how many', () => {
  const app = require('node:fs').readFileSync(require('node:path').join(__dirname, '../js/app.js'), 'utf8').replace(/\r\n/g, '\n');
  const imp = app.slice(app.indexOf('async function importFiles(files) {'), app.indexOf('// --------------------------------------------------------- linked files'));
  const at = imp.indexOf('store.splitKnown(S.notes, ');
  assert.ok(at > 0 && at < imp.indexOf('imagesOf(n).length'));
  assert.match(imp, /already here/);
});

test('auto-lock: the mouse wheel and a finger that scrolls count as activity, movement and scripted scrolling do not', () => {
  const app = require('node:fs').readFileSync(require('node:path').join(__dirname, '../js/app.js'), 'utf8');
  const m = /for \(const type of \[([^\]]*)\]\) \{?\s*document\.addEventListener\(type, \(\) => \{ S\.lastActive = Date\.now\(\); \}, \{ passive: true, capture: true \}\);/.exec(app);
  assert.ok(m);
  assert.deepEqual(m[1].split(',').map((s) => s.trim().slice(1, -1)), ['pointerdown', 'wheel', 'touchmove']);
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

test('import file checks: an .xml file may be as large as an Nmap scan, any other text stays at 2 MB', () => {
  assert.equal(store.checkImportFile('scan.xml', store.LIMITS.scanBytes), 'xml');
  assert.throws(() => store.checkImportFile('scan.xml', store.LIMITS.scanBytes + 1), { message: 'That file is too large. The limit is 20 MB.' });
  assert.throws(() => store.checkImportFile('page.html', store.LIMITS.importBytes + 1), { message: 'That file is too large. The limit is 2 MB.' });
  assert.doesNotThrow(() => store.checkTextSize(store.LIMITS.importBytes));
  for (const bad of [store.LIMITS.importBytes + 1, -1, NaN, undefined]) assert.throws(() => store.checkTextSize(bad), store.StoreError);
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

test('cleanFolder accepts a tidy path (up to 5 levels) and rejects everything else', () => {
  assert.equal(store.cleanFolder('  Client   work '), 'Client work');
  assert.equal(store.cleanFolder('a'.repeat(40)), 'a'.repeat(40));
  assert.equal(store.cleanFolder('Acme / Web / Findings'), 'Acme/Web/Findings');
  assert.equal(store.cleanFolder('A/B/C/D/E'), 'A/B/C/D/E');
  for (const bad of ['', '   ', 'a'.repeat(41), 'a//b', '/a', 'a/', 'a/b/c/d/e/f', 'a\\b', 'a\u0008b', 'a\nb', '\u200b', '\u200b\u200d', '\u2060 \ufeff', '\u0085', 'a\u0000b', 'a\u007fb', 7, null, undefined, {}, ['x'], true]) {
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
  const notes = store.validateNotes([mk(1, 'a//b'), mk(2, 5), mk(3, 'x'.repeat(5000)), mk(4, 'line\nbreak'), mk(5, '  Untrimmed  '), mk(6, 'a/b/c/d/e/f'), mk(7, 'Acme/Web'), mk(8, 'Fine')], 10);
  assert.deepEqual(notes.map((n) => n.folder), ['', '', '', '', '', '', 'Acme/Web', 'Fine']);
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
  const s = store.validateSettings({ arrows: false, collapsedFolders: ['A', 'A', 'b/c', 'b//c', '/d', 9, ' x', '', 'B'] });
  assert.equal(s.arrows, false);
  assert.deepEqual(s.collapsedFolders, ['A', 'b/c', 'B']);
  assert.deepEqual(store.validateSettings({ arrows: 'no', collapsedFolders: 'A' }).collapsedFolders, []);
  assert.equal(store.validateSettings({ arrows: 'no' }).arrows, true);
});

test('cleanFolder rejects C1 controls and blank-looking or invisible characters anywhere', () => {
  for (const bad of ['a\u0085b', 'ㅤ', '⠀ ㅤ', ' ᅟᅠﾠ ', 'AㅤB', '⠀x', 'A\u034fB', 'A\ufffcB', 'A\ufe0fB', 'A\u{e0100}B']) {
    assert.equal(store.cleanFolder(bad), '', JSON.stringify(bad));
  }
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

test('the math setting is a boolean defaulting to true; anything else is refused, not repaired', () => {
  assert.equal(store.DEFAULT_SETTINGS.math, true);
  assert.equal(store.validateState({ v: 1, settings: {} }).settings.math, true);
  assert.equal(store.validateState({ v: 1, settings: { math: false } }).settings.math, false);
  assert.equal(store.validateState({ v: 1, settings: { math: true } }).settings.math, true);
  for (const bad of ['false', 0, 1, null, 'off', [], {}]) {
    assert.equal(store.validateState({ v: 1, settings: { math: bad } }).settings.math, true, JSON.stringify(bad));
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
const HOUR = 60 * 60 * 1000;
const NOW = 1800000000000;
const binId = (i) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`;
const binEntry = (i, at, body = `note ${i}`) => ({ note: store.createNote(body, 1000, binId(i)), deletedAt: at });
const binState = (trash, notes = []) => ({ notes, settings: store.DEFAULT_SETTINGS, activeId: null, trash });

test('the bin: a state without one is written exactly as before, and reads back with an empty bin', () => {
  const note = store.createNote('# hi', 1000, ID);
  const base = { notes: [note], settings: store.DEFAULT_SETTINGS, activeId: ID };
  const text = store.serialize(base);
  assert.equal(store.serialize({ ...base, trash: [] }), text, 'an empty bin leaves no field');
  assert.equal(store.serialize({ ...base, trash: undefined }), text);
  assert.ok(!text.includes('trash'));
  assert.deepEqual(store.parseStored(text, NOW).trash, []);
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
  assert.equal(store.serialize({ notes: back.notes, settings: back.settings, activeId: back.activeId, trash: back.trash }), text, 'stable');
});

test('the bin: an encrypted note is stored as ciphertext only, and a file link never goes in', () => {
  const sealed = { ...store.createNote('', 1, binId(1)), cipher: ENV, body: 'in-memory plaintext', history: [{ t: 1, body: 'old plaintext' }], file: { linkId: 'a'.repeat(32), name: 'x.cpnote', format: 'cpnote' } };
  const trash = store.addToTrash([], sealed, NOW);
  assert.equal(trash[0].note.body, '');
  assert.deepEqual(trash[0].note.history, []);
  assert.equal(trash[0].note.file, null);
  assert.deepEqual(trash[0].note.cipher, ENV);
  const text = store.serialize(binState([{ note: sealed, deletedAt: NOW }]));
  assert.ok(!text.includes('plaintext') && !text.includes('x.cpnote'), 'serialize strips them too, whatever the caller holds');
  assert.equal(store.parseStored(text, NOW).trash.length, 1, 'and what it writes is read back');
});

test('the bin: bad shapes are dropped', () => {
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
    { note: good.note, deletedAt: 8.64e15 },
    { note: null, deletedAt: NOW },
    { note: 'x', deletedAt: NOW },
    { note: [], deletedAt: NOW },
    good,
  ];
  assert.deepEqual(store.validateTrash(list, NOW), [good]);
  for (const notList of [null, undefined, 5, 'x', {}, { length: 1, 0: good }]) assert.deepEqual(store.validateTrash(notList, NOW), []);
  assert.deepEqual(store.validateState({ v: 1, notes: [], trash: list }, NOW).trash, [good]);
  assert.deepEqual(store.validateState({ v: 1, notes: [], trash: 'x' }, NOW).trash, []);
});

test('the bin: an entry whose note fails validation is dropped; a second entry with the same id too', () => {
  const good = binEntry(1, NOW - 10);
  const list = [
    { note: { ...good.note, id: '../../etc' }, deletedAt: NOW },
    { note: { ...good.note, id: binId(2), body: 'x'.repeat(store.LIMITS.body + 1) }, deletedAt: NOW },
    { note: { ...good.note, id: binId(3), cipher: { ...ENV, iter: 10 } }, deletedAt: NOW },
    good,
    { note: { ...good.note, body: 'same id again' }, deletedAt: NOW - 5 },
  ];
  assert.deepEqual(store.validateTrash(list, NOW), [good]);
});

test('the bin: a note that would need any repair is dropped, not repaired', () => {
  const base = { ...store.createNote('ok', 1000, binId(1)), history: [{ t: 5, body: 'old' }] };
  const kept = (note) => store.validateTrash([{ note, deletedAt: NOW }], NOW).length;
  assert.equal(kept(base), 1);
  assert.equal(kept({ ...base, cipher: ENV, body: '', history: [] }), 1, 'an encrypted note as CyberPad writes it');
  // validateNote would accept every one of these after filling in, cutting or cleaning a field. The bin refuses them.
  for (const field of ['id', 'body', 'cipher', 'pinned', 'created', 'updated', 'history', 'file', 'folder', 'lang']) {
    const without = { ...base };
    delete without[field];
    assert.equal(kept(without), 0, `no ${field}`);
    assert.equal(kept(Object.assign(Object.create({ [field]: base[field] }), without)), 0, `${field} only inherited`);
  }
  assert.equal(kept({ ...base, folder: 'Acme/Web/Findings' }), 1, 'a valid nested folder path survives the bin');
  const repaired = [
    { body: 5 }, { body: null },
    { pinned: 'yes' }, { pinned: 1 },
    { created: 'now' }, { created: -1 }, { updated: null }, { updated: 1.5 },
    { history: null }, { history: [{ t: 'now', body: 1 }, { t: 5, body: 'old' }] }, { history: new Array(25).fill({ t: 5, body: 'v' }) },
    { file: { linkId: 'b'.repeat(32), name: 'y.md', format: 'md' } }, { file: 'x' }, { file: 0 },
    { folder: 'a//b' }, { folder: 'a/b/c/d/e/f' }, { folder: '  Work  ' }, { folder: 7 }, { folder: 'x'.repeat(41) },
    { lang: '__proto__' }, { lang: 'cobol' }, { lang: null },
    { cipher: ENV }, // with plain text and history next to it
    { cipher: ENV, body: 'leak', history: [] },
    { cipher: ENV, body: '', history: [{ t: 5, body: 'old' }] },
    { cipher: { ...ENV, extra: 1 }, body: '', history: [] },
    { cipher: 0 }, { cipher: false },
  ];
  for (const change of repaired) assert.equal(kept({ ...base, ...change }), 0, JSON.stringify(change).slice(0, 60));
  // For comparison: as a stored note, the same input is repaired and kept.
  assert.ok(store.validateNote({ ...base, pinned: 'yes', folder: 'a//b', lang: 'cobol' }, NOW));
});

test('the bin: no entry is dropped on load for its date, whatever the clock says', () => {
  const trash = [binEntry(1, NOW - 29 * DAY), binEntry(2, NOW - DAY), binEntry(3, NOW)];
  const text = store.serialize(binState(trash));
  const ids = (now) => store.parseStored(text, now).trash.map((e) => e.note.id);
  const all = [binId(1), binId(2), binId(3)];
  assert.deepEqual(ids(NOW), all);
  assert.deepEqual(ids(NOW - 2 * DAY), all, 'the clock set back two days: entries from "the future" are kept');
  assert.deepEqual(ids(NOW + 40 * DAY), all, 'the clock set forward forty days: nothing is purged on load');
  assert.deepEqual(ids(0), all);
  assert.deepEqual(ids(8.64e15 - 1), all);
  assert.deepEqual(store.parseStored(text, NOW - 2 * DAY).trash, trash, 'and the stored times are not rewritten');
  assert.equal(store.LIMITS.trashMs, 30 * DAY);
  assert.equal(store.LIMITS.trash, 200);
});

test('the bin: days left, for display, are never below 0 or above 30', () => {
  assert.equal(store.trashDaysLeft(NOW, NOW), 30);
  assert.equal(store.trashDaysLeft(NOW - DAY - 1, NOW), 29);
  assert.equal(store.trashDaysLeft(NOW - 30 * DAY + 1, NOW), 1);
  assert.equal(store.trashDaysLeft(NOW - 30 * DAY, NOW), 0);
  assert.equal(store.trashDaysLeft(NOW - 400 * DAY, NOW), 0);
  assert.equal(store.trashDaysLeft(NOW + 2 * DAY, NOW), 30, 'deleted "in the future": shown as just deleted');
  assert.equal(store.trashDaysLeft(NaN, NOW), 0);
});

test('the bin: purge only after ten minutes, and only a note found expired on two checks in a row', () => {
  const old = binEntry(1, NOW - 31 * DAY);
  const edge = binEntry(2, NOW - 30 * DAY);
  const fresh = binEntry(3, NOW - DAY);
  const trash = [old, edge, fresh];
  const step = (over) => store.purgeStep({ notes: [], trash, now: NOW, runningMs: HOUR, seen: new Set(), ...over });

  const early = step({ runningMs: 10 * 60 * 1000 - 1, seen: new Set([old]) });
  assert.deepEqual([early.trash, early.removed, early.seen.size], [trash, 0, 0], 'the first ten minutes: nothing, and nothing remembered');
  for (const runningMs of [undefined, NaN, -5, 'x']) assert.equal(step({ runningMs, seen: new Set([old]) }).removed, 0);

  const first = step({});
  assert.equal(first.removed, 0, 'seen expired once: still there');
  assert.equal(first.trash, trash, 'the same list when nothing is removed');
  assert.deepEqual([...first.seen], [old], 'exactly 30 days is not yet expired');
  const second = step({ now: NOW + HOUR, runningMs: 2 * HOUR, seen: first.seen });
  assert.equal(second.removed, 1);
  assert.deepEqual(second.trash, [edge, fresh]);
  assert.deepEqual([...second.seen], [edge], 'the next one is now seen once');
  assert.equal(trash.length, 3, 'the list given is not changed');
  const third = store.purgeStep({ notes: [], trash: second.trash, now: NOW + 2 * HOUR, runningMs: 3 * HOUR, seen: second.seen });
  assert.deepEqual(third.trash, [fresh]);

  // A check in between that could not run (locked, clock wrong) breaks "in a row".
  const broken = step({ now: NOW + 2 * HOUR, runningMs: 3 * HOUR, seen: step({ runningMs: 5 }).seen });
  assert.equal(broken.removed, 0);
  // Remembered by the entry itself: a note restored and deleted again starts over.
  const again = [{ ...old }, edge, fresh];
  assert.equal(store.purgeStep({ notes: [], trash: again, now: NOW + HOUR, runningMs: 2 * HOUR, seen: first.seen }).removed, 0);
  for (const seen of [null, undefined, [old], { has: () => true }]) assert.equal(step({ seen }).removed, 0, 'only a Set counts');
  assert.deepEqual(store.purgeStep({ notes: [], trash: null, now: NOW, runningMs: HOUR, seen: new Set() }).trash, []);
});

test('the bin: a clock set back two days removes nothing', () => {
  // The notes were deleted and edited at NOW; the clock now says two days earlier.
  const trash = [binEntry(1, NOW - 45 * DAY), binEntry(2, NOW)];
  const now = NOW - 2 * DAY;
  assert.equal(store.clockLooksWrong([], trash, now), true);
  let seen = new Set(trash);
  for (let i = 1; i <= 5; i++) {
    const out = store.purgeStep({ notes: [], trash, now: now + i * HOUR, runningMs: i * HOUR, seen });
    assert.deepEqual([out.trash, out.removed, out.seen.size], [trash, 0, 0], `check ${i}`);
    seen = out.seen;
  }
  // The same when only a live note shows it (edited or created "in the future").
  const oldOnly = [binEntry(1, NOW - 45 * DAY)];
  for (const live of [{ ...store.createNote('x', 1, ID), updated: NOW }, store.createNote('x', NOW, ID)]) {
    assert.equal(store.clockLooksWrong([live], oldOnly, now), true);
    assert.equal(store.purgeStep({ notes: [live], trash: oldOnly, now, runningMs: 5 * HOUR, seen: new Set(oldOnly) }).removed, 0);
  }
  // Up to a day ahead is ordinary drift, not a wrong clock.
  assert.equal(store.clockLooksWrong([{ ...store.createNote('x', 1, ID), updated: now + DAY }], [binEntry(9, now + DAY)], now), false);
  assert.equal(store.clockLooksWrong([], [binEntry(9, now + DAY + 1)], now), true);
  for (const bad of [NaN, -1, 'x', undefined]) assert.equal(store.clockLooksWrong([], [], bad), true, 'no usable time: nothing is purged');
});

test('the bin: a clock set forward forty days removes nothing at start, and nothing on the first check', () => {
  const trash = [binEntry(1, NOW - 20 * DAY), binEntry(2, NOW - DAY), binEntry(3, NOW)];
  const text = store.serialize(binState(trash));
  const wrong = NOW + 40 * DAY;
  const loaded = store.parseStored(text, wrong).trash;
  assert.equal(loaded.length, 3, 'loading purges nothing');
  const atStart = store.purgeStep({ notes: [], trash: loaded, now: wrong, runningMs: 0, seen: new Set() });
  assert.equal(atStart.removed, 0);
  const first = store.purgeStep({ notes: [], trash: loaded, now: wrong + HOUR, runningMs: HOUR, seen: atStart.seen });
  assert.equal(first.removed, 0, 'an hour in: every note looks expired, none is removed yet');
  assert.equal(first.seen.size, 3);
  // The clock is put right before the next check: nothing was lost.
  const fixed = store.purgeStep({ notes: [], trash: loaded, now: NOW + 2 * HOUR, runningMs: 2 * HOUR, seen: first.seen });
  assert.deepEqual([fixed.removed, fixed.seen.size, fixed.trash.length], [0, 0, 3]);
  // Left wrong for two checks in a row, the bin does let go: that is the limit of what can be told from a clock.
  assert.equal(store.purgeStep({ notes: [], trash: loaded, now: wrong + 2 * HOUR, runningMs: 2 * HOUR, seen: first.seen }).removed, 3);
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
  assert.equal(JSON.parse(store.serialize(binState(many))).trash.length, 200, 'serialize never writes more than the limit');
});

test('the bin: prototype-polluting keys do nothing', () => {
  const full = (i, extra = '') => `{"id":"${binId(i)}","body":"n${i}","cipher":null,"pinned":false,"created":1,"updated":1,"history":[],"file":null,"folder":"","lang":""${extra}}`;
  const text = `{"v":1,"notes":[],"trash":[
    {"__proto__":{"note":${full(1)},"deletedAt":${NOW}}},
    {"note":${full(2, ',"__proto__":{"pinned":true,"folder":"Evil"},"constructor":{"prototype":{"x":1}}')},"deletedAt":${NOW},"__proto__":{"polluted":true}},
    {"constructor":{"prototype":{"polluted":true}},"note":${full(3)},"deletedAt":${NOW}},
    {"note":{"__proto__":${full(5)}},"deletedAt":${NOW}}
  ],"__proto__":{"trash":[{"note":${full(4)},"deletedAt":${NOW}}]}}`;
  const back = store.parseStored(text, NOW);
  assert.equal({}.polluted, undefined);
  assert.equal({}.x, undefined);
  assert.deepEqual(back.trash.map((e) => e.note.id), [binId(2), binId(3)], 'an entry and its note are read from their own fields only');
  for (const e of back.trash) {
    assert.equal(Object.getPrototypeOf(e), Object.prototype);
    assert.equal(Object.getPrototypeOf(e.note), Object.prototype);
    assert.deepEqual(Object.keys(e), ['note', 'deletedAt']);
    assert.deepEqual(Object.keys(e.note), ['id', 'body', 'cipher', 'pinned', 'created', 'updated', 'history', 'file', 'folder', 'lang']);
  }
  assert.equal(back.trash[0].note.pinned, false);
  assert.equal(back.trash[0].note.folder, '');
  // A bin, an entry or a note that exists only on a prototype is not there.
  const inherited = Object.create({ trash: [binEntry(1, NOW)] });
  inherited.v = 1;
  inherited.notes = [];
  assert.deepEqual(store.validateState(inherited, NOW).trash, []);
  assert.deepEqual(store.validateTrash([Object.create(binEntry(1, NOW))], NOW), []);
});

test('the bin: adding copies the note and replaces the same id; a full bin loses its oldest only when capped', () => {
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
  assert.equal(store.addToTrash(null, note, NOW).length, 1);

  let full = [];
  for (let i = 0; i < 200; i++) full.push(binEntry(i, NOW - 1000 + i));
  full = store.validateTrash(full, NOW);
  const next = store.addToTrash(full, store.createNote('newest', 1, binId(999)), NOW);
  assert.equal(next.length, 201, 'during the undo window nothing is pushed out');
  assert.equal(next[0], full[0]);
  // Undo: the copy leaves, and the bin is as it was.
  assert.deepEqual(next.filter((e) => e.note.id !== binId(999)), full);
  // What is written in the meantime holds the newest 200.
  const written = JSON.parse(store.serialize(binState(next))).trash;
  assert.deepEqual([written.length, written[0].note.id, written[199].note.id], [200, binId(1), binId(999)]);
  // The delete is final: the oldest goes.
  const capped = store.capTrash(next);
  assert.deepEqual([capped.length, capped[0].note.id, capped[199].note.id], [200, binId(1), binId(999)]);
  assert.equal(next.length, 201, 'a new list');
  assert.deepEqual(store.capTrash(null), []);
  assert.deepEqual(store.capTrash(full), full);
});

test('the bin: when storage is full, the retry leaves out bin entries before any history, and changes nothing by itself', () => {
  const versions = (n) => Array.from({ length: n }, (_, i) => ({ t: i + 1, body: `v${i}` }));
  const long = { ...store.createNote('a', 1, binId(101)), history: versions(10) };
  const short = { ...store.createNote('b', 1, binId(102)), history: versions(2) };
  const notes = [long, short];
  const trash = [binEntry(3, NOW - 1), binEntry(1, NOW - 3), binEntry(2, NOW - 2)];
  const before = JSON.stringify({ notes, trash });

  const plan = store.planRoom(notes, trash);
  assert.equal(plan.kind, 'bin');
  assert.deepEqual(plan.dropped.map((e) => e.note.id), [binId(1), binId(2)], 'the oldest half');
  assert.deepEqual(plan.trash.map((e) => e.note.id), [binId(3)]);
  assert.equal(plan.notes, notes, 'history is left alone while the bin holds anything');
  assert.equal(JSON.stringify({ notes, trash }), before, 'planning changes nothing');
  const text = store.serialize(binState(plan.trash, plan.notes));
  assert.ok(text.includes(binId(3)) && !text.includes(binId(1)) && !text.includes(binId(2)) && text.includes('v0'));

  // The retried save failed too: memory is exactly as it was.
  for (const ok of [false, undefined, null, 'yes', 1]) {
    const failed = store.settleRoom(plan, ok, trash);
    assert.deepEqual([failed.trash, failed.removed, failed.trimHistory], [trash, 0, false]);
  }
  // It was written: now the entries it left out go, and only those.
  const added = binEntry(9, NOW); // deleted while the save was running
  const done = store.settleRoom(plan, true, [...trash, added]);
  assert.deepEqual(done.trash.map((e) => e.note.id), [binId(3), binId(9)]);
  assert.deepEqual([done.removed, done.trimHistory], [2, false]);
  // An entry restored meanwhile is simply not there to remove.
  assert.equal(store.settleRoom(plan, true, [trash[0]]).removed, 0);
  assert.deepEqual(store.settleRoom(null, true, trash), { trash, removed: 0, trimHistory: false });

  // One entry: it goes. Then the bin is empty and history is next.
  assert.equal(store.planRoom(notes, plan.trash).dropped.length, 1);
  const hist = store.planRoom(notes, []);
  assert.equal(hist.kind, 'history');
  assert.deepEqual(hist.notes.map((n) => n.history.length), [3, 2]);
  assert.deepEqual(hist.notes[0].history, versions(10).slice(-3), 'the newest versions stay');
  assert.equal(hist.notes[1], short, 'a note with nothing to trim is passed as it is');
  assert.equal(long.history.length, 10, 'the notes given are not changed');
  assert.deepEqual(store.settleRoom(hist, false, []), { trash: [], removed: 0, trimHistory: false });
  assert.deepEqual(store.settleRoom(hist, true, []), { trash: [], removed: 0, trimHistory: true });
  assert.equal(store.HISTORY_WHEN_FULL, 3);
  // Nothing to leave out: no second try.
  assert.equal(store.planRoom([short], []), null);
  assert.equal(store.planRoom(null, null), null);

  // Failing saves never drain the bin: the plan is the same every time until one is written.
  for (let i = 0; i < 20; i++) {
    const p = store.planRoom(notes, trash);
    assert.equal(store.settleRoom(p, false, trash).trash, trash);
  }
  // Written every time, a full bin is empty after eight saves.
  let bin = [];
  for (let i = 0; i < 200; i++) bin.push(binEntry(i, NOW - i));
  let tries = 0;
  while (bin.length && tries < 50) { bin = store.settleRoom(store.planRoom([], bin), true, bin).trash; tries++; }
  assert.equal(tries, 8);
});

const utf8 = (s) => new TextEncoder().encode(s).length;

test('the bin: a text too long for the plain limit loses the oldest entries, counted in characters', () => {
  for (const ch of ['a', 'é', '€', '😀']) {
    const body = ch.repeat(400);
    const trash = [binEntry(1, NOW - 3, body), binEntry(2, NOW - 2, body), binEntry(3, NOW - 1, body)];
    const live = [store.createNote(body, 1, ID)];
    const text = store.serialize(binState(trash, live));
    const one = store.serialize(binState([trash[0]], live)).length - store.serialize(binState([], live)).length;
    assert.deepEqual(store.fitTrash(text, trash, { maxChars: text.length }), { trash, dropped: 0 }, 'it fits: untouched');
    for (const over of [1, one - 20, one + 5, 2 * one + 5]) {
      const maxChars = text.length - over;
      const fit = store.fitTrash(text, trash, { maxChars });
      const after = store.serialize(binState(fit.trash, live));
      assert.ok(after.length <= maxChars, `${ch} over by ${over}: fits`);
      assert.equal(fit.dropped, Math.ceil(over / one), `${ch} over by ${over}: no more than needed`);
      assert.deepEqual(fit.trash, trash.slice(fit.dropped), 'the newest are kept');
    }
  }
});

test('the bin: a text too long for the sealed limit is counted in bytes, for 1-, 2-, 3- and 4-byte characters', () => {
  for (const ch of ['a', 'é', '€', '😀']) {
    const body = ch.repeat(400);
    const trash = [binEntry(1, NOW - 3, body), binEntry(2, NOW - 2, body), binEntry(3, NOW - 1, body)];
    const live = [store.createNote(body, 1, ID)];
    const text = store.serialize(binState(trash, live));
    const bytes = utf8(text);
    const one = utf8(store.serialize(binState([trash[0]], live))) - utf8(store.serialize(binState([], live)));
    const exact = store.sealedChars(bytes);
    assert.equal(store.fitsSealed(bytes, exact), true);
    assert.deepEqual(store.fitTrash(text, trash, { sealed: true, maxChars: exact }), { trash, dropped: 0 }, 'it fits: untouched');
    for (const overBytes of [3, one - 30, one + 9, 2 * one + 9]) {
      const maxChars = store.sealedChars(bytes - overBytes);
      const fit = store.fitTrash(text, trash, { sealed: true, maxChars });
      assert.ok(fit.dropped >= 1 && fit.dropped <= 3, `${ch}: something goes`);
      assert.ok(store.fitsSealed(utf8(store.serialize(binState(fit.trash, live))), maxChars), `${ch} over by ${overBytes} bytes: fits sealed`);
      // Not one entry more than needed: with one entry fewer removed it would not fit.
      const fewer = store.serialize(binState(trash.slice(fit.dropped - 1), live));
      assert.equal(store.fitsSealed(utf8(fewer), maxChars), false, `${ch} over by ${overBytes} bytes: no more than needed`);
    }
  }
  assert.equal(store.fitsSealed(store.maxSealedBytes(5000), 5000), true);
  assert.equal(store.fitsSealed(store.maxSealedBytes(5000) + 1, 5000), false);
  assert.equal(store.maxSealedBytes(Infinity), Infinity);
  assert.equal(store.maxSealedBytes(10), 0);
});

test('the bin: when emptying it would not be enough, it is left untouched', () => {
  const trash = [binEntry(1, NOW - 2, 'a'.repeat(300)), binEntry(2, NOW - 1, 'b'.repeat(300))];
  const live = [store.createNote('€'.repeat(5000), 1, ID)];
  const text = store.serialize(binState(trash, live));
  const without = store.serialize(binState([], live));
  for (const sealed of [false, true]) {
    const size = (s) => (sealed ? store.sealedChars(utf8(s)) : s.length);
    const tooSmall = store.fitTrash(text, trash, { sealed, maxChars: size(without) - 40 });
    assert.deepEqual(tooSmall, { trash, dropped: 0 }, 'the notes alone are over the limit: the bin stays');
    const enough = store.fitTrash(text, trash, { sealed, maxChars: size(without) + 40 });
    assert.equal(enough.dropped, 2, 'all of it helps: all of it goes');
  }
  assert.deepEqual(store.fitTrash(text, trash, { maxChars: Infinity }), { trash, dropped: 0 });
  assert.deepEqual(store.fitTrash(text, trash, { maxChars: NaN }), { trash, dropped: 0 });
  assert.deepEqual(store.fitTrash(text, trash), { trash, dropped: 0 });
  assert.deepEqual(store.fitTrash(text, [], { maxChars: 10 }), { trash: [], dropped: 0 });
  assert.deepEqual(store.fitTrash(null, trash, { maxChars: 10 }), { trash, dropped: 0 });
  assert.deepEqual(store.fitTrash(text, null, { maxChars: 10 }), { trash: [], dropped: 0 });
});

test('the bin: backups never include it', () => {
  const live = store.createNote('live', 1, ID);
  const text = store.makeBackup([live], NOW);
  assert.ok(!Object.keys(JSON.parse(text)).includes('trash'));
  // A backup file that carries a bin anyway: its entries are not imported.
  const forged = JSON.stringify({ app: 'cyberpad', v: 1, exported: NOW, notes: [live], trash: [binEntry(1, NOW)] });
  assert.deepEqual(store.parseBackup(forged, NOW).map((n) => n.id), [ID]);
});

// ------------------------------------------------------------ images in notes

const images = require('../js/core/images.js');
const { png, jpeg, entry: imageEntry, b64: imageB64, hexId } = require('./fixtures/make-images.js');

const IMG_A = hexId(0xa);
const IMG_B = hexId(0xb);
const IMG_C = hexId(0xc);
const MBYTES = 1024 * 1024;
const noteWith = (id, list, over = {}) => ({ ...store.createNote('text', 1000, id), images: list, ...over });
const nid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
// One 2 MB image's data, shared by every entry that needs a large one (ids differ, the text is the same string).
const BIG_PNG = png({ extra: new Array(2 * MBYTES - png().length).fill(0) });
const BIG_DATA = imageB64(BIG_PNG);
const bigEntry = (n) => ({ id: hexId(n), mime: 'image/png', w: 1, h: 1, data: BIG_DATA });

test('images: a state without images is stored byte for byte as before images existed', () => {
  const note = store.createNote('# hi', 1000, ID);
  const expected = `{"v":1,"activeId":"${ID}","settings":${JSON.stringify(store.DEFAULT_SETTINGS)},"notes":[{"id":"${ID}","body":"# hi","cipher":null,"pinned":false,"created":1000,"updated":1000,"history":[],"file":null,"folder":"","lang":""}]}`;
  assert.equal(store.serialize({ notes: [note], settings: store.DEFAULT_SETTINGS, activeId: ID }), expected);
  // An empty list, or anything that is not a list, writes no field either.
  for (const v of [[], undefined, null, 'x', {}, 0]) {
    assert.equal(store.serialize({ notes: [{ ...note, images: v }], settings: store.DEFAULT_SETTINGS, activeId: ID }), expected, JSON.stringify(v));
  }
  assert.deepEqual(Object.keys(store.createNote('x')), ['id', 'body', 'cipher', 'pinned', 'created', 'updated', 'history', 'file', 'folder', 'lang']);
  // An old state, read back: the note has no `images` field at all.
  const back = store.parseStored(expected);
  assert.deepEqual(back.notes, [note]);
  assert.ok(!Object.prototype.hasOwnProperty.call(back.notes[0], 'images'));
  assert.equal(store.makeBackup([note], 5), store.makeBackup([{ ...note, images: [] }], 5));
  assert.ok(!store.makeBackup([note], 5).includes('images'));
});

test('images: a note with images round-trips through the stored state', () => {
  const list = [imageEntry(IMG_A), imageEntry(IMG_B, jpeg())];
  const note = noteWith(ID, list);
  const text = store.serialize({ notes: [note], settings: store.DEFAULT_SETTINGS, activeId: ID });
  assert.deepEqual(Object.keys(JSON.parse(text).notes[0]), ['id', 'body', 'cipher', 'pinned', 'created', 'updated', 'history', 'file', 'folder', 'lang', 'images']);
  const back = store.parseStored(text);
  assert.equal(back.error, null);
  assert.deepEqual(back.notes, [note]);
  assert.notEqual(back.notes[0].images[0], list[0], 'rebuilt, not passed through');
  // What is written is rebuilt field by field: nothing extra an entry carries in memory reaches storage.
  const dirty = noteWith(ID, [{ ...list[0], secret: 'x', bytes: [1, 2, 3] }]);
  const stored = JSON.parse(store.serialize({ notes: [dirty], settings: store.DEFAULT_SETTINGS, activeId: ID })).notes[0].images;
  assert.deepEqual(stored, [list[0]]);
});

test('images: validation on load drops a bad entry and keeps the note', () => {
  const good = imageEntry(IMG_A);
  const raw = {
    v: 1,
    notes: [{
      ...store.createNote('keep me', 1000, ID),
      images: [
        good,
        { ...imageEntry(IMG_B), mime: 'image/svg+xml' },
        { ...imageEntry(IMG_B), data: imageB64(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>')) },
        { ...imageEntry(IMG_B), data: 'not base64!' },
        { ...imageEntry(IMG_B), w: 0 },
        { ...imageEntry(IMG_B), h: 99999 },
        { ...imageEntry(IMG_B), id: 'short' },
        { ...imageEntry(IMG_B), extra: true },
        { id: IMG_B, cipher: ENV },
        good,
        null, 5, 'x', [], [good],
        imageEntry(IMG_C, jpeg()),
      ],
    }],
  };
  const state = store.validateState(raw);
  assert.equal(state.notes.length, 1);
  assert.equal(state.notes[0].body, 'keep me');
  assert.deepEqual(state.notes[0].images.map((e) => e.id), [IMG_A, IMG_C], 'the valid ones, once each; a sealed entry has no place in a plain note');
  // Every image bad: the note stays, without the field.
  const none = store.validateNote({ ...store.createNote('x', 1, ID), images: [{ ...good, mime: 'text/html' }] });
  assert.ok(none && !Object.prototype.hasOwnProperty.call(none, 'images'));
  for (const v of ['x', 5, {}, null, { length: 1, 0: good }]) {
    const n = store.validateNote({ ...store.createNote('x', 1, ID), images: v });
    assert.ok(n && !('images' in n), JSON.stringify(v));
  }
});

test('images: at most 200 per note, and the scan of a hostile list is bounded', () => {
  const data = imageB64(png());
  const many = Array.from({ length: 5000 }, (_, i) => ({ id: hexId(i + 1), mime: 'image/png', w: 1, h: 1, data }));
  assert.equal(store.validateImages(many, false).length, 200);
  assert.deepEqual(store.validateImages(many, false).map((e) => e.id), many.slice(0, 200).map((e) => e.id), 'the first 200');
  const junk = new Array(2000000).fill(null);
  const t0 = process.hrtime.bigint();
  assert.deepEqual(store.validateImages(junk, false), []);
  assert.ok(Number(process.hrtime.bigint() - t0) / 1e6 < 1000);
  // Valid entries hidden behind a thousand bad ones are not looked for.
  assert.deepEqual(store.validateImages([...new Array(1000).fill({}), many[0]], false), []);
  assert.deepEqual(store.validateImages([...new Array(999).fill({}), many[0]], false), [many[0]]);
});

test('images: an encrypted note holds { id, cipher } only, at rest and on load', () => {
  const sealed = { id: IMG_A, cipher: { ...ENV } };
  const note = { ...store.createNote('', 1000, ID), cipher: { ...ENV }, images: [sealed] };
  const text = store.serialize({ notes: [note], settings: store.DEFAULT_SETTINGS, activeId: ID });
  assert.deepEqual(JSON.parse(text).notes[0].images, [{ id: IMG_A, cipher: ENV }]);
  assert.deepEqual(store.parseStored(text).notes, [note]);
  // Whatever an entry of an encrypted note holds in memory, no image type, size or data is ever written for it.
  const plain = imageEntry(IMG_B);
  const leaky = { ...note, images: [sealed, plain, { ...sealed, id: IMG_C, data: plain.data, mime: 'image/png', w: 1, h: 1 }] };
  for (const out of [store.serialize({ notes: [leaky], settings: store.DEFAULT_SETTINGS, activeId: ID }), store.makeBackup([leaky], 5),
    store.serialize({ notes: [], settings: store.DEFAULT_SETTINGS, activeId: null, trash: store.addToTrash([], leaky, 9) })]) {
    assert.ok(!out.includes(plain.data), 'no plain image data');
    assert.ok(!out.includes('image/png') && !out.includes('"mime"') && !out.includes('"w"'), 'no type or size');
    const parsed = JSON.parse(out);
    const stored = (parsed.notes[0] || parsed.trash[0].note).images;
    assert.deepEqual(stored, [{ id: IMG_A, cipher: ENV }], 'only the entry that is ciphertext and nothing else');
  }
  // And a plain note never writes a sealed entry as if it were an image.
  const mixed = noteWith(ID, [plain, sealed]);
  assert.deepEqual(JSON.parse(store.serialize({ notes: [mixed], settings: store.DEFAULT_SETTINGS, activeId: ID })).notes[0].images, [plain]);
  // On load: a plain entry next to ciphertext is dropped; so is a sealed entry that is not exactly { id, cipher }.
  const loaded = store.validateNote({ ...note, images: [plain, sealed, { ...sealed, id: IMG_C, extra: 1 }, { id: IMG_C, cipher: { ...ENV, extra: 1 } },
    { id: IMG_C, cipher: { ...ENV, iter: 5 } }, { id: IMG_C, cipher: null }, { id: 'bad', cipher: ENV }, { id: IMG_C }, { id: IMG_C, cipher: { ...ENV, data: 'A'.repeat(images.CIPHER_DATA_MAX + 4) } }] });
  assert.deepEqual(loaded.images, [sealed]);
  assert.equal(loaded.body, '');
  // The ciphertext of the largest image is accepted.
  assert.ok(store.validateImages([{ id: IMG_C, cipher: { ...ENV, data: 'A'.repeat(images.CIPHER_DATA_MAX) } }], true).length === 1);
});

test('images: the total is 20 MB over the notes and the bin; what passes it is dropped, newest notes kept first', () => {
  // Eleven notes with one 2 MB image each: 22 MB. The note changed longest ago loses its image.
  const notes = Array.from({ length: 11 }, (_, i) => noteWith(nid(i + 1), [bigEntry(i + 1)], { updated: 5000 + i, created: 1000 }));
  const text = store.serialize({ notes, settings: store.DEFAULT_SETTINGS, activeId: null });
  const back = store.parseStored(text);
  assert.equal(back.notes.length, 11, 'no note is lost');
  const kept = back.notes.filter((n) => n.images);
  assert.equal(kept.length, 10);
  assert.ok(images.usedBytes(back.notes, back.trash) <= images.LIMITS.totalBytes);
  assert.ok(!('images' in back.notes.find((n) => n.id === nid(1))), 'the oldest note lost its image, and has no empty field');
  // The bin counts, and comes after the notes: with 9 notes (18 MB) and two binned notes, the newer binned one keeps its image.
  const live = notes.slice(0, 9);
  const trash = [
    { note: { ...noteWith(nid(50), [bigEntry(50)]), file: null }, deletedAt: 100 },
    { note: { ...noteWith(nid(51), [bigEntry(51)]), file: null }, deletedAt: 200 },
  ];
  const withBin = store.parseStored(store.serialize({ notes: live, settings: store.DEFAULT_SETTINGS, activeId: null, trash }));
  assert.equal(withBin.trash.length, 2, 'the binned notes stay');
  assert.equal(withBin.notes.filter((n) => n.images).length, 9, 'the notes keep theirs first');
  assert.deepEqual(withBin.trash.map((e) => !!e.note.images), [false, true], 'the newest of the bin fits, the older one does not');
  assert.equal(images.usedBytes(withBin.notes, withBin.trash), 10 * BIG_PNG.length);
  // Sealed images count too, by the length of their ciphertext.
  const sealedBig = (n) => ({ id: hexId(n), cipher: { ...ENV, data: 'A'.repeat(images.CIPHER_DATA_MAX) } });
  const enc = Array.from({ length: 11 }, (_, i) => ({ ...store.createNote('', 1000, nid(i + 1)), cipher: { ...ENV }, updated: 5000 + i, images: [sealedBig(i + 1)] }));
  const encBack = store.parseStored(store.serialize({ notes: enc, settings: store.DEFAULT_SETTINGS, activeId: null }));
  assert.equal(encBack.notes.length, 11);
  assert.equal(encBack.notes.filter((n) => n.images).length, 10, 'ten ciphertexts of the largest size fit, the eleventh does not');
  assert.ok(images.usedBytes(encBack.notes, []) <= images.LIMITS.totalBytes);
});

test('images: backups include them, and an imported backup is validated the same way', () => {
  const list = [imageEntry(IMG_A), imageEntry(IMG_B, jpeg())];
  const sealed = { id: IMG_C, cipher: { ...ENV } };
  const notes = [noteWith(nid(1), list, { file: { linkId: 'a'.repeat(32), name: 'n.md', format: 'md' } }), { ...store.createNote('', 1, nid(2)), cipher: { ...ENV }, images: [sealed] }];
  const text = store.makeBackup(notes, 7);
  const raw = JSON.parse(text);
  assert.deepEqual(raw.notes[0].images, list);
  assert.deepEqual(raw.notes[1].images, [sealed]);
  assert.equal(raw.notes[0].file, null);
  const back = store.parseBackup(text);
  assert.deepEqual(back[0].images, list);
  assert.deepEqual(back[1].images, [sealed]);
  // A backup with hostile image entries: they are dropped, the notes come in.
  raw.notes[0].images = [list[0], { ...list[1], mime: 'image/svg+xml' }, { ...list[1], data: imageB64(Buffer.from('GIF89a' + 'x'.repeat(40), 'latin1')) }, { id: IMG_C, mime: 'image/png', w: 1, h: 1, data: 'AAAA' }];
  raw.notes[1].images = [{ ...list[0] }, sealed];
  const cleaned = store.parseBackup(JSON.stringify(raw));
  assert.deepEqual(cleaned[0].images, [list[0]]);
  assert.deepEqual(cleaned[1].images, [sealed], 'plain image data is never taken into an encrypted note');
  // A backup on its own never brings more than the total.
  const big = Array.from({ length: 11 }, (_, i) => noteWith(nid(i + 1), [bigEntry(i + 1)], { updated: 100 + i }));
  const merged = store.parseBackup(store.makeBackup(big, 7));
  assert.equal(merged.length, 11);
  assert.ok(images.usedBytes(merged, []) <= images.LIMITS.totalBytes);
  // mergeNotes keeps the images of the notes it adds.
  const res = store.mergeNotes([store.createNote('here', 1, nid(90))], back);
  assert.deepEqual(res.notes[1].images, list);
});

test('images: the bin keeps a note\'s images with it, and stays strict about them', () => {
  const list = [imageEntry(IMG_A)];
  const note = noteWith(ID, list, { file: { linkId: 'a'.repeat(32), name: 'n.md', format: 'md' } });
  const trash = store.addToTrash([], note, 5000);
  assert.deepEqual(trash[0].note.images, list);
  assert.equal(trash[0].note.file, null);
  const text = store.serialize({ notes: [], settings: store.DEFAULT_SETTINGS, activeId: null, trash });
  const back = store.parseStored(text);
  assert.deepEqual(back.trash, [{ note: { ...note, file: null }, deletedAt: 5000 }]);
  // A binned note without images has no field, exactly as before.
  const bare = store.addToTrash([], store.createNote('x', 1, ID), 5);
  assert.deepEqual(Object.keys(bare[0].note), ['id', 'body', 'cipher', 'pinned', 'created', 'updated', 'history', 'file', 'folder', 'lang']);
  // Strict: a binned note whose image list would need any repair is refused whole, never repaired.
  const stored = JSON.parse(text).trash[0];
  const refused = (list2, why) => assert.deepEqual(store.validateTrash([{ ...stored, note: { ...stored.note, images: list2 } }]), [], why);
  refused([], 'an empty list is not what CyberPad writes');
  refused('x', 'not a list');
  refused(null, 'null');
  refused([list[0], { ...list[0], id: IMG_B, mime: 'image/gif' }], 'one bad entry');
  refused([list[0], list[0]], 'the same id twice');
  refused([{ ...list[0], extra: 1 }], 'an extra field');
  refused([{ id: IMG_A, cipher: ENV }], 'a sealed entry in a plain note');
  refused(Array.from({ length: 201 }, (_, i) => ({ ...list[0], id: hexId(i + 1) })), 'over 200');
  assert.equal(store.validateTrash([stored]).length, 1, 'the entry as written is accepted');
  // An encrypted note in the bin: ciphertext only.
  const enc = { ...store.createNote('', 1, ID), cipher: { ...ENV }, images: [{ id: IMG_A, cipher: { ...ENV } }] };
  const encTrash = store.addToTrash([], enc, 9);
  assert.deepEqual(encTrash[0].note.images, [{ id: IMG_A, cipher: ENV }]);
  assert.deepEqual(store.validateTrash(JSON.parse(JSON.stringify(encTrash))), encTrash);
  assert.deepEqual(store.validateTrash([{ note: { ...encTrash[0].note, images: [imageEntry(IMG_A)] }, deletedAt: 9 }]), [], 'plain image data next to ciphertext refuses the entry');
});

test('images: the size logic of a full store counts a binned note\'s images', () => {
  const small = { note: { ...store.createNote('old', 1, nid(1)), file: null }, deletedAt: 10 };
  const heavy = { note: { ...noteWith(nid(2), [bigEntry(2)]), file: null }, deletedAt: 20 };
  const recent = { note: { ...store.createNote('new', 1, nid(3)), file: null }, deletedAt: 30 };
  const trash = [small, heavy, recent];
  const text = store.serialize({ notes: [], settings: store.DEFAULT_SETTINGS, activeId: null, trash });
  assert.ok(text.length > BIG_DATA.length);
  // Too long by a little: the oldest entry is small, so the heavy one has to go as well.
  const fit = store.fitTrash(text, trash, { maxChars: text.length - 1000 });
  assert.equal(fit.dropped, 2);
  assert.deepEqual(fit.trash, [recent]);
  // Storage full: the plan leaves out the older half, images and all; the notes' images are never touched by it.
  const live = [noteWith(nid(9), [imageEntry(IMG_A)], { history: Array.from({ length: 10 }, (_, i) => ({ t: i, body: `v${i}` })) })];
  const plan = store.planRoom(live, trash);
  assert.equal(plan.kind, 'bin');
  assert.deepEqual(plan.dropped, [small, heavy]);
  assert.equal(plan.notes, live);
  const historyPlan = store.planRoom(live, []);
  assert.equal(historyPlan.kind, 'history');
  assert.deepEqual(historyPlan.notes[0].images, live[0].images, 'trimming old versions keeps the images');
});

test('images: prototype-polluting keys in an image list do nothing', () => {
  const data = imageB64(png());
  const raw = JSON.parse(`{"v":1,"notes":[{"id":"${ID}","body":"x","images":[{"__proto__":{"id":"${IMG_A}","mime":"image/png","w":1,"h":1,"data":"${data}"}},{"id":"${IMG_B}","mime":"image/png","w":1,"h":1,"data":"${data}","__proto__":{"polluted":1}},{"id":"${IMG_C}","mime":"image/png","w":1,"h":1,"data":"${data}"}],"__proto__":{"images":[1]}}]}`);
  const state = store.validateState(raw);
  assert.deepEqual(state.notes[0].images, [{ id: IMG_C, mime: 'image/png', w: 1, h: 1, data }]);
  assert.equal({}.polluted, undefined);
  assert.equal(Object.prototype.images, undefined);
});

test('images: the mark of images not yet re-encoded is exactly true, and only on an encrypted note with images', () => {
  const sealed = { id: IMG_A, cipher: { ...ENV } };
  const enc = { ...store.createNote('', 1000, ID), cipher: { ...ENV }, images: [sealed], imagesPending: true };
  const text = store.serialize({ notes: [enc], settings: store.DEFAULT_SETTINGS, activeId: ID });
  assert.deepEqual(Object.keys(JSON.parse(text).notes[0]), ['id', 'body', 'cipher', 'pinned', 'created', 'updated', 'history', 'file', 'folder', 'lang', 'images', 'imagesPending']);
  assert.equal(JSON.parse(text).notes[0].imagesPending, true);
  assert.deepEqual(store.parseStored(text).notes, [enc], 'it survives a restart');
  // Anything but the literal true is no mark.
  for (const v of [false, 1, 'true', 'yes', null, {}, [true]]) {
    const n = store.validateNote({ ...enc, imagesPending: v });
    assert.ok(n && !('imagesPending' in n), JSON.stringify(v));
    assert.ok(!store.serialize({ notes: [{ ...enc, imagesPending: v }], settings: store.DEFAULT_SETTINGS, activeId: ID }).includes('imagesPending'), JSON.stringify(v));
  }
  // A plain note never carries it, nor does a note without images: nothing is written and nothing is read back.
  const plain = { ...store.createNote('x', 1000, ID), images: [imageEntry(IMG_A)], imagesPending: true };
  assert.ok(!('imagesPending' in store.validateNote(plain)));
  assert.ok(!store.serialize({ notes: [plain], settings: store.DEFAULT_SETTINGS, activeId: ID }).includes('imagesPending'));
  const bare = { ...store.createNote('', 1000, ID), cipher: { ...ENV }, imagesPending: true };
  assert.ok(!('imagesPending' in store.validateNote(bare)));
  assert.ok(!store.serialize({ notes: [bare], settings: store.DEFAULT_SETTINGS, activeId: ID }).includes('imagesPending'));
  assert.ok(!('imagesPending' in store.validateNote({ ...enc, images: [{ id: 'bad', cipher: ENV }] })), 'no valid image left: no mark');
  // A backup carries it, and so does the bin, which stays strict about it.
  assert.equal(JSON.parse(store.makeBackup([enc], 5)).notes[0].imagesPending, true);
  assert.equal(store.parseBackup(store.makeBackup([enc], 5))[0].imagesPending, true);
  assert.ok(!store.makeBackup([{ ...enc, imagesPending: undefined }], 5).includes('imagesPending'));
  const trash = store.addToTrash([], enc, 9);
  assert.equal(trash[0].note.imagesPending, true);
  const stored = JSON.parse(JSON.stringify(trash));
  assert.deepEqual(store.validateTrash(stored), trash);
  for (const v of [false, 1, 'true', null]) {
    assert.deepEqual(store.validateTrash([{ note: { ...stored[0].note, imagesPending: v }, deletedAt: 9 }]), [], JSON.stringify(v));
  }
  const plainTrash = JSON.parse(JSON.stringify(store.addToTrash([], { ...store.createNote('x', 1, ID), images: [imageEntry(IMG_A)] }, 9)));
  assert.equal(store.validateTrash(plainTrash).length, 1);
  assert.deepEqual(store.validateTrash([{ note: { ...plainTrash[0].note, imagesPending: true }, deletedAt: 9 }]), [], 'a mark on a plain note in the bin refuses the entry');
});

test('images: what could not be kept on load is counted, once, as a number', () => {
  const good = imageEntry(IMG_A);
  const note = (id, list) => ({ ...store.createNote('x', 1000, id), images: list });
  // Nothing lost: the state has no such field, exactly as before.
  const clean = store.validateState({ v: 1, notes: [note(nid(1), [good])] });
  assert.ok(!('imagesDropped' in clean));
  assert.ok(!('imagesDropped' in store.validateState({ v: 1, notes: [store.createNote('x', 1, nid(1))] })));
  assert.ok(!('imagesDropped' in store.parseStored('')));
  // Invalid entries, a second entry with the same id, and more than a note may hold.
  const bad = store.validateState({ v: 1, notes: [note(nid(1), [good, { ...good, id: IMG_B, mime: 'image/gif' }, good, null])] });
  assert.equal(bad.imagesDropped, 3);
  assert.equal(bad.notes[0].images.length, 1);
  const data = imageB64(png());
  const many = store.validateState({ v: 1, notes: [note(nid(1), Array.from({ length: 230 }, (_, i) => ({ id: hexId(i + 1), mime: 'image/png', w: 1, h: 1, data })))] });
  assert.equal(many.imagesDropped, 30);
  // Past the total: counted together with the rest.
  const big = Array.from({ length: 11 }, (_, i) => ({ ...note(nid(i + 1), [bigEntry(i + 1), { nope: 1 }]), updated: 100 + i }));
  const over = store.validateState({ v: 1, notes: big });
  assert.equal(over.imagesDropped, 11 + 1);
  // A number only: no id, no title, nothing of a note.
  assert.equal(typeof over.imagesDropped, 'number');
  // A backup reports the same through the object handed in.
  const stats = { dropped: 0 };
  const notes = store.parseBackup(JSON.stringify({ app: 'cyberpad', v: 1, notes: [note(nid(1), [good, { ...good, id: IMG_B, data: 'AAAA' }])] }), 5, stats);
  assert.equal(notes[0].images.length, 1);
  assert.equal(stats.dropped, 1);
  const none = { dropped: 7 };
  store.parseBackup(JSON.stringify({ app: 'cyberpad', v: 1, notes: [note(nid(1), [good])] }), 5, none);
  assert.equal(none.dropped, 0);
  assert.doesNotThrow(() => store.parseBackup(JSON.stringify({ app: 'cyberpad', v: 1, notes: [] }), 5, 'not an object'));
});

// ---- text width and ruler ----

test('textWidth setting: a whole number from 60 to 240 or the string full; anything else falls back to 74', () => {
  assert.equal(store.DEFAULT_SETTINGS.textWidth, 74);
  assert.equal(store.TEXT_WIDTH_DEFAULT, 74);
  assert.equal(store.TEXT_WIDTH_MIN, 60);
  assert.equal(store.TEXT_WIDTH_MAX, 240);
  assert.equal(store.TEXT_WIDTH_FULL, 'full');
  const w = (v) => store.validateSettings({ textWidth: v }).textWidth;
  for (const v of [60, 61, 74, 100, 130, 239, 240, 'full']) assert.equal(w(v), v, String(v));
  const bad = [59, 241, 0, -74, 1e9, 74.5, 60.0001, NaN, Infinity, -Infinity, '74', '100', '74ch', 'Full', 'FULL', 'full ', 'wide', '', null, undefined,
    true, false, [], [74], ['full'], {}, { valueOf: () => 100 }, { toString: () => 'full' }, '100ch; color: red', '9999ch', 'calc(1px)', 'var(--x)'];
  for (const v of bad) assert.equal(w(v), 74, JSON.stringify(v) || String(v));
  // The validator used by the page is the same function.
  for (const v of [60, 240, 'full']) assert.equal(store.validTextWidth(v), v);
  for (const v of bad) assert.equal(store.validTextWidth(v), 74);
  assert.equal(store.validTextWidth(), 74);
});

test('ruler setting: a boolean, off by default; anything else falls back to off', () => {
  assert.equal(store.DEFAULT_SETTINGS.ruler, false);
  assert.equal(store.validateSettings({ ruler: true }).ruler, true);
  assert.equal(store.validateSettings({ ruler: false }).ruler, false);
  for (const v of ['true', 1, 0, null, undefined, {}, [], 'on']) assert.equal(store.validateSettings({ ruler: v }).ruler, false, JSON.stringify(v));
});

test('textWidth and ruler: old states without the fields get the defaults, and both survive serialize then load', () => {
  assert.equal(store.validateSettings(null).textWidth, 74);
  assert.equal(store.validateSettings({}).textWidth, 74);
  assert.equal(store.validateSettings(null).ruler, false);
  const old = store.validateState({ v: 1, settings: { theme: 'amber', lineNumbers: 'all' }, notes: [] });
  assert.equal(old.settings.textWidth, 74);
  assert.equal(old.settings.ruler, false);
  assert.equal(old.settings.theme, 'amber');
  for (const textWidth of [60, 86, 240, 'full']) {
    const back = store.parseStored(store.serialize({ notes: [], settings: { ...store.DEFAULT_SETTINGS, textWidth, ruler: true }, activeId: null }));
    assert.equal(back.settings.textWidth, textWidth);
    assert.equal(back.settings.ruler, true);
  }
  const tampered = store.validateState({ v: 1, settings: { textWidth: '9999ch', ruler: 'yes' }, notes: [] });
  assert.equal(tampered.settings.textWidth, 74);
  assert.equal(tampered.settings.ruler, false);
});

test('text width presets: Normal 74, Wide 100, Extra wide 130, Full width, in that order, and every value is valid', () => {
  assert.deepEqual(store.TEXT_WIDTH_PRESETS.map((p) => [p.value, p.name]), [[74, 'Normal'], [100, 'Wide'], [130, 'Extra wide'], ['full', 'Full width']]);
  assert.ok(Object.isFrozen(store.TEXT_WIDTH_PRESETS));
  for (const p of store.TEXT_WIDTH_PRESETS) {
    assert.ok(Object.isFrozen(p));
    assert.equal(store.validTextWidth(p.value), p.value);
  }
});

test('nextTextWidth: cycles the presets; from a custom or invalid width the next step is Normal', () => {
  assert.equal(store.nextTextWidth(74), 100);
  assert.equal(store.nextTextWidth(100), 130);
  assert.equal(store.nextTextWidth(130), 'full');
  assert.equal(store.nextTextWidth('full'), 74);
  for (const v of [60, 76, 98, 102, 128, 240]) assert.equal(store.nextTextWidth(v), 74, String(v));
  // An invalid value counts as the default (74), whose next step is Wide.
  for (const v of [undefined, null, '100', 59, 241, 74.5, {}, NaN]) assert.equal(store.nextTextWidth(v), 100, String(v));
  // Every step gives a value the validator accepts.
  let v = 74;
  for (let i = 0; i < 9; i++) { v = store.nextTextWidth(v); assert.equal(store.validTextWidth(v), v); }
});

test('clampTextWidth: a whole number inside 60 to 240, whatever number comes in; not a number gives 74', () => {
  assert.equal(store.clampTextWidth(74), 74);
  assert.equal(store.clampTextWidth(59), 60);
  assert.equal(store.clampTextWidth(-1e9), 60);
  assert.equal(store.clampTextWidth(-Infinity), 60);
  assert.equal(store.clampTextWidth(241), 240);
  assert.equal(store.clampTextWidth(1e9), 240);
  assert.equal(store.clampTextWidth(Infinity), 240);
  assert.equal(store.clampTextWidth(99.4), 99);
  assert.equal(store.clampTextWidth(99.5), 100);
  assert.equal(store.clampTextWidth(239.9), 240);
  for (const v of [NaN, '100', 'full', null, undefined, {}, [], true]) assert.equal(store.clampTextWidth(v), 74, String(v));
  // Whatever it returns, the validator accepts unchanged.
  for (const v of [-5, 0, 59.5, 60, 61.49, 150.5, 240, 240.4, 500, NaN]) {
    const c = store.clampTextWidth(v);
    assert.ok(Number.isInteger(c) && c >= 60 && c <= 240, String(v));
    assert.equal(store.validTextWidth(c), c);
  }
});

test('textWidthLabel: the preset names, Custom (N characters) for any other width, Normal for an invalid value', () => {
  assert.equal(store.textWidthLabel(74), 'Normal');
  assert.equal(store.textWidthLabel(100), 'Wide');
  assert.equal(store.textWidthLabel(130), 'Extra wide');
  assert.equal(store.textWidthLabel('full'), 'Full width');
  assert.equal(store.textWidthLabel(86), 'Custom (86 characters)');
  assert.equal(store.textWidthLabel(60), 'Custom (60 characters)');
  assert.equal(store.textWidthLabel(240), 'Custom (240 characters)');
  for (const v of [undefined, null, '86', 59, 241, 86.5, '<b>', {}]) assert.equal(store.textWidthLabel(v), 'Normal', String(v));
});

// ---- split ratio ----

test('splitRatio setting: a whole percentage from 20 to 80, default 50; anything else falls back to 50', () => {
  assert.equal(store.DEFAULT_SETTINGS.splitRatio, 50);
  assert.equal(store.SPLIT_RATIO_MIN, 20);
  assert.equal(store.SPLIT_RATIO_MAX, 80);
  assert.equal(store.SPLIT_RATIO_DEFAULT, 50);
  const r = (v) => store.validateSettings({ splitRatio: v }).splitRatio;
  for (const v of [20, 21, 49, 50, 51, 60, 79, 80]) assert.equal(r(v), v, String(v));
  const bad = [19, 81, 0, 100, -50, 1e9, 50.5, 20.0001, NaN, Infinity, -Infinity, '60', '60%', '60fr', 'full', '', null, undefined, true, false,
    [], [60], {}, { valueOf: () => 60 }, '60fr; color: red', 'calc(1px)', 'var(--x)'];
  for (const v of bad) assert.equal(r(v), 50, JSON.stringify(v) || String(v));
  for (const v of bad) assert.equal(store.validSplitRatio(v), 50);
  assert.equal(store.validSplitRatio(), 50);
  assert.equal(store.validateSettings(null).splitRatio, 50);
  assert.equal(store.validateSettings({}).splitRatio, 50);
});

test('splitRatio: old states get 50, a stored ratio survives serialize then load, a tampered one is dropped', () => {
  const old = store.validateState({ v: 1, settings: { theme: 'amber', textWidth: 100 }, notes: [] });
  assert.equal(old.settings.splitRatio, 50);
  assert.equal(old.settings.textWidth, 100);
  for (const splitRatio of [20, 37, 50, 80]) {
    const back = store.parseStored(store.serialize({ notes: [], settings: { ...store.DEFAULT_SETTINGS, splitRatio }, activeId: null }));
    assert.equal(back.settings.splitRatio, splitRatio);
  }
  assert.equal(store.validateState({ v: 1, settings: { splitRatio: '60fr' }, notes: [] }).settings.splitRatio, 50);
});

test('clampSplitRatio: a whole number inside 20 to 80, whatever number comes in; not a number gives 50', () => {
  assert.equal(store.clampSplitRatio(50), 50);
  assert.equal(store.clampSplitRatio(19.4), 20);
  assert.equal(store.clampSplitRatio(-1e9), 20);
  assert.equal(store.clampSplitRatio(-Infinity), 20);
  assert.equal(store.clampSplitRatio(80.6), 80);
  assert.equal(store.clampSplitRatio(Infinity), 80);
  assert.equal(store.clampSplitRatio(61.4), 61);
  assert.equal(store.clampSplitRatio(61.5), 62);
  for (const v of [NaN, '60', null, undefined, {}, [], true]) assert.equal(store.clampSplitRatio(v), 50, String(v));
  for (const v of [-5, 0, 19.5, 20, 33.3, 79.9, 80, 500]) {
    const c = store.clampSplitRatio(v);
    assert.ok(Number.isInteger(c) && c >= 20 && c <= 80, String(v));
    assert.equal(store.validSplitRatio(c), c);
  }
});

test('stepSplitRatio: moves by the step and stops at 20 and 80; an invalid current counts as 50', () => {
  assert.equal(store.stepSplitRatio(50, 2), 52);
  assert.equal(store.stepSplitRatio(50, -2), 48);
  assert.equal(store.stepSplitRatio(50, 10), 60);
  assert.equal(store.stepSplitRatio(75, 10), 80);
  assert.equal(store.stepSplitRatio(79, 2), 80);
  assert.equal(store.stepSplitRatio(80, 2), 80);
  assert.equal(store.stepSplitRatio(25, -10), 20);
  assert.equal(store.stepSplitRatio(20, -2), 20);
  assert.equal(store.stepSplitRatio(33, 2), 35);
  for (const cur of [undefined, null, '60', 19, 81, 50.5, NaN]) assert.equal(store.stepSplitRatio(cur, 2), 52, String(cur));
  for (const d of [undefined, null, '2', NaN, Infinity, {}]) assert.equal(store.stepSplitRatio(60, d), 60, String(d));
  let v = 50;
  for (let i = 0; i < 40; i++) { v = store.stepSplitRatio(v, 2); assert.equal(store.validSplitRatio(v), v); }
  assert.equal(v, 80);
});

test('diskHash: the hash of a workspace file is kept with a plain note only, and never leaves in a backup', () => {
  const hash = 'a1'.repeat(32);
  const plain = { ...store.createNote('text', 1000), diskHash: hash };
  const roundTrip = (n) => store.validateState(JSON.parse(store.serialize({ notes: [n], settings: {}, activeId: null }))).notes[0];
  assert.equal(roundTrip(plain).diskHash, hash);
  assert.ok(!('diskHash' in roundTrip(store.createNote('text', 1000))));
  for (const bad of ['', 'A1'.repeat(32), hash + '0', 'zz'.repeat(32), 5, null, { length: 64 }]) {
    assert.ok(!('diskHash' in store.validateNote({ ...plain, diskHash: bad })), JSON.stringify(bad));
    assert.ok(!store.serialize({ notes: [{ ...plain, diskHash: bad }], settings: {}, activeId: null }).includes('diskHash'));
  }
  // The hash of a plain text would say something about the text of an encrypted note.
  const enc = { ...plain, body: '', cipher: { ...ENV } };
  assert.ok(!store.serialize({ notes: [enc], settings: {}, activeId: null }).includes(hash));
  assert.ok(!('diskHash' in store.validateNote(enc)));
  assert.ok(!store.makeBackup([plain]).includes(hash));
});
