'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const D = require('../js/core/directory.js');
const { browserWorkspace, entryName, sortedEntries, readBrowserFile, writeBrowserFile } = D;

function folder(name, files = []) {
  const members = new Map(files.map((item) => [item.name, item]));
  function child(key, kind, create) {
    if (!members.has(key)) {
      if (!create) throw new DOMException('missing', 'NotFoundError');
      members.set(key, kind === 'file' ? { kind, name: key } : folder(key));
    }
    const item = members.get(key);
    if (item.kind !== kind) throw new DOMException('wrong type', 'TypeMismatchError');
    return item;
  }
  return {
    kind: 'directory', name, values: () => members.values(),
    getFileHandle: (key, options) => child(key, 'file', options?.create),
    getDirectoryHandle: (key, options) => child(key, 'directory', options?.create),
  };
}

test('creation normalises Markdown names and rejects paths, invalid and reserved Windows names', () => {
  assert.equal(entryName(' Appunti ', true), 'Appunti.md');
  assert.equal(entryName('Caffè.MD', true), 'Caffè.MD');
  assert.equal(entryName('Day 1', false), 'Day 1');
  for (const bad of [null, '', '..', './a', '..\\a', 'a.', 'a:b', 'a\u202eb', 'NUL', 'com1', 'AUX.md', 'a'.repeat(121)]) {
    assert.equal(entryName(bad, false), '');
  }
  for (const bad of ['.md', 'x'.repeat(118), 'invoice.exe.md']) assert.equal(entryName(bad, true), '');
});

test('listing is lazy, supports nested creation and cancellation, and never overwrites an entry', async () => {
  let cancel = false;
  const root = folder('Project', ['a10.md', 'a2.md', 'app.exe', 'locked.cpnote'].map((name) => ({ kind: 'file', name })));
  const { navigate } = browserWorkspace({ showDirectoryPicker: ({ mode }) => {
    assert.equal(mode, 'readwrite');
    if (cancel) throw new DOMException('cancelled', 'AbortError');
    return root;
  } });
  await navigate('choose');
  const list = await navigate('folder', null, 'Drafts');
  assert.deepEqual(sortedEntries(list).map((e) => e.name), ['Drafts', 'a2.md', 'a10.md']);
  await assert.rejects(navigate('folder', null, 'Drafts'), /already in use/);
  await assert.rejects(navigate('note', null, 'a2.md'), /already in use/);
  const sub = await navigate('enter', sortedEntries(list)[0]);
  assert.deepEqual(sub.trail, ['Project', 'Drafts']);
  assert.deepEqual(sub.entries, []);
  cancel = true;
  await assert.rejects(navigate('choose'), /cancelled/);
  const created = await navigate('note', null, 'Test.md');
  assert.equal(created.entries[0].handle, root.getDirectoryHandle('Drafts').getFileHandle('Test.md'));
  assert.deepEqual((await navigate('up')).trail, ['Project']);
  await navigate('close');
  await assert.rejects(navigate('refresh'), /Choose a workspace/);
  await assert.rejects(browserWorkspace({}).navigate('choose'), /Chrome/);
});

function memoryFile(name, initial) {
  let data = initial;
  const file = {
    getFile: async () => new File([data], name, { lastModified: 1 }),
    createWritable: async () => {
      let pending;
      return {
        write: async (value) => { pending = value; file.onWrite?.(); },
        close: async () => { data = pending; },
        abort: async () => { file.aborted = true; },
      };
    },
    replace: (value) => { data = value; },
    current: () => data,
  };
  return file;
}

test('browser disk writes keep the language, UTF-8 BOM and CRLF across repeated saves', async () => {
  const file = memoryFile('main.js', '\uFEFFuno\r\ndue');
  const link = await readBrowserFile(file);
  assert.equal(link.body, 'uno\ndue');
  assert.equal(link.lang, 'javascript');
  assert.equal(link.digest, require('node:crypto').createHash('sha256').update('\uFEFFuno\r\ndue').digest('hex'));
  assert.equal(await writeBrowserFile(link, 'tre\nquattro', () => true), true);
  assert.equal(file.current(), '\uFEFFtre\r\nquattro');
  assert.equal(await writeBrowserFile(link, 'done', () => true), true);
  assert.equal(file.current(), '\uFEFFdone');
  await assert.rejects(readBrowserFile(memoryFile('binary.md', 'a\0b')), /binary/);
});

test('same-size edits with identical timestamps, mid-write changes and lock interrupt saves', async () => {
  const file = memoryFile('a.md', 'old');
  const link = await readBrowserFile(file);
  file.replace('new');
  await assert.rejects(writeBrowserFile(link, 'oops', () => true), /changed on disk/);
  file.replace('old');
  file.onWrite = () => file.replace('ext');
  await assert.rejects(writeBrowserFile(link, 'mine', () => true), /changed on disk/);
  assert.equal(file.aborted, true);
  assert.equal(file.current(), 'ext');
  let unlocked = true;
  file.replace('old');
  file.onWrite = () => { unlocked = false; };
  assert.equal(await writeBrowserFile(link, 'oops', () => unlocked), false);
  assert.equal(file.current(), 'old');
});

test('diskState tells saved, unsaved, changed and missing apart', async () => {
  const file = memoryFile('a.md', 'uno\r\ndue');
  const link = await D.readBrowserFile(file);
  assert.equal(D.diskState(link, 'uno\ndue'), 'saved');
  assert.equal(D.diskState(link, 'uno'), 'unsaved');
  await D.writeBrowserFile(link, 'uno', () => true);
  assert.equal(D.diskState(link, 'uno'), 'saved');
  file.replace('ext');
  await D.checkBrowserFile(link);
  assert.equal(D.diskState(link, 'uno'), 'changed');
  file.replace('uno');
  await D.checkBrowserFile(link);
  assert.equal(D.diskState(link, 'uno'), 'saved', 'the file is back as it was');
  const get = file.getFile;
  file.getFile = async () => { throw new DOMException('gone', 'NotFoundError'); };
  await D.checkBrowserFile(link);
  assert.equal(D.diskState(link, 'uno'), 'missing');
  file.getFile = async () => { throw new DOMException('no', 'NotAllowedError'); };
  await assert.rejects(D.checkBrowserFile(link), /no/);
  file.getFile = get;
  await D.checkBrowserFile(link);
  assert.equal(D.diskState(link, 'uno'), 'saved');
});

test('a refused save marks the conflict, and keeping mine writes over the version that was seen only', async () => {
  const file = memoryFile('a.md', 'old');
  const link = await D.readBrowserFile(file);
  file.replace('ext');
  await assert.rejects(D.writeBrowserFile(link, 'mine', () => true), /changed on disk/);
  assert.equal(D.diskState(link, 'mine'), 'changed');
  file.replace('ext 2');
  D.keepMine(link);
  assert.equal(D.diskState(link, 'old'), 'unsaved', 'nothing counts as saved until the write is done');
  await assert.rejects(D.writeBrowserFile(link, 'mine', () => true), /changed on disk/);
  assert.equal(file.current(), 'ext 2');
  D.keepMine(link);
  assert.equal(await D.writeBrowserFile(link, 'mine', () => true), true);
  assert.equal(file.current(), 'mine');
  assert.equal(D.diskState(link, 'mine'), 'saved');
});

test('taking the version on disk keeps the link and its line endings up to date', async () => {
  const file = memoryFile('a.md', 'old');
  const link = await D.readBrowserFile(file);
  file.replace('x\r\ny');
  await D.checkBrowserFile(link);
  D.takeDisk(link, await D.readBrowserFile(file));
  assert.equal(D.diskState(link, 'x\ny'), 'saved');
  await D.writeBrowserFile(link, 'z\ny', () => true);
  assert.equal(file.current(), 'z\r\ny');
});

test('noteForFile finds the note a file was opened as before', () => {
  const note = (over) => ({ id: 'n', body: '', cipher: null, file: null, lang: '', updated: 1, history: [], ...over });
  const file = { body: 'text', lang: '', digest: 'd1' };
  const same = note({ body: 'text' });
  const edited = note({ body: 'text 2', updated: 9, diskHash: 'd1' });
  const free = () => true;
  assert.deepEqual(D.noteForFile([edited, same], file, free), { note: same, same: true });
  assert.deepEqual(D.noteForFile([edited], file, free), { note: edited, same: false });
  assert.equal(D.noteForFile([same, edited], file, () => false), null, 'a note with a link of its own is not taken');
  for (const other of [note({ body: 'text', lang: 'python' }), note({ body: 'text', cipher: {} }), note({ body: 'text', file: {} }), note({ body: 'other' }), note({ body: 'other', diskHash: 'd2' }), note({ body: 'other', history: [{ t: 1, body: 'text' }] })]) {
    assert.equal(D.noteForFile([other], file, free), null);
  }
  assert.equal(D.noteForFile([note({ body: ' ' })], { body: ' ', lang: '' }, free), null, 'an empty file matches nothing');
});
