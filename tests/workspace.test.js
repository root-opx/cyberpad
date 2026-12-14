'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const ws = require('../js/core/workspace.js');
const store = require('../js/core/store.js');
const markdown = require('../js/core/markdown.js');

test('returning to a note does not move its tab and deleting it prunes the tab', () => {
  const tabs = ['first', 'second', 'gone'];
  const exists = (id) => id !== 'gone';
  assert.deepEqual(ws.openTabs(tabs, 'first', exists), ['first', 'second']);
  assert.deepEqual(ws.openTabs(tabs, 'new', exists), ['first', 'second', 'new']);
  assert.deepEqual(ws.openTabs(tabs, 'gone', exists), ['first', 'second']);
  assert.deepEqual(tabs, ['first', 'second', 'gone']);
});

test('the tab strip keeps at most 24 ids and never closes the only tab', () => {
  let ids = [];
  for (let i = 0; i < 30; i++) ids = ws.openTabs(ids, String(i), () => true);
  assert.equal(ids.length, 24);
  assert.equal(ids.at(-1), '29');
  assert.equal(ids[0], '6');
  assert.deepEqual(ws.closeTab(['a'], 'a', 'a'), { ids: ['a'], active: 'a' });
});

test('closing a tab keeps the active note or selects its nearest neighbour', () => {
  const ids = ['a', 'b', 'c'];
  assert.deepEqual(ws.closeTab(ids, 'b', 'b'), { ids: ['a', 'c'], active: 'c' });
  assert.deepEqual(ws.closeTab(ids, 'c', 'c'), { ids: ['a', 'b'], active: 'b' });
  assert.deepEqual(ws.closeTab(ids, 'a', 'c'), { ids: ['a', 'b'], active: 'a' });
  assert.deepEqual(ws.closeTab(ids, 'b', 'unknown'), { ids, active: 'b' });
});

test('the outline follows the Markdown parser, including exact source lines and fenced examples', () => {
  const body = ['# Plan', '', '- [ ] Review', '- [X] Done', '', '~~~', '- [ ] Example', '~~~', '', '1. [x] Publish'].join('\n');
  assert.deepEqual(ws.outlineTasks(markdown.parse(body), body), [
    { line: 2, done: false, text: 'Review' },
    { line: 3, done: true, text: 'Done' },
    { line: 9, done: true, text: 'Publish' },
  ]);
});

test('large task lists have a bounded number of controls and labels', () => {
  const body = ('- [ ] ' + 'x'.repeat(500) + '\n').repeat(150);
  const items = ws.outlineTasks(markdown.parse(body), body);
  assert.equal(items.length, 100);
  assert.ok(items.every((item) => item.text.length === 160));
});

test('switching palette layouts keeps the same selected command and global index', () => {
  const items = ['a', 'b', 'c', 'd'];
  const ranges = [{ name: 'Recent notes', start: 0, end: 1 }, { name: 'Note', start: 1, end: 4 }];
  for (const sections of [false, true]) {
    const { shown, current, offset } = ws.paletteWindow(items, ranges, 2, sections);
    assert.equal(shown[2 - offset], 'c');
    assert.equal(current.name, 'Note');
    assert.equal(shown.length, sections ? 3 : 4);
  }
  assert.deepEqual(ws.paletteWindow([], [], 0, true), { current: null, shown: [], offset: 0 });
});

test('a local preview font survives saving and reopening without changing the note or editor', () => {
  const note = store.createNote('# Project\n\n`code`', Date.now(), 'preview-note-1');
  const settings = store.validateSettings({ previewFont: '  Source Serif 4  ', editorSize: 17 });
  const raw = store.serialize({ notes: [note], settings, activeId: note.id });
  const saved = store.validateState(JSON.parse(raw));
  assert.equal(saved.settings.previewFont, 'Source Serif 4');
  assert.equal(saved.settings.editorSize, 17);
  assert.equal(saved.notes[0].body, note.body);
  assert.equal(store.validateSettings({}).previewFont, '');
});

test('preview fonts are individual family names, never CSS fragments or external files', () => {
  for (const font of ['Georgia', 'Times New Roman', 'Cascadia Mono', 'M PLUS 1', '源ノ明朝', 'Noto Sans (UI)']) {
    assert.equal(store.validateSettings({ previewFont: font }).previewFont, font);
  }
  for (const bad of [false, null, {}, ['Arial'], 20, 'a'.repeat(81), 'Arial, serif', 'a";color:red', 'foo\\bar',
    'https://example.com/font.woff2', 'url(a)', 'var(--ink)', 'Font\nName', '<style>']) {
    assert.equal(store.validateSettings({ previewFont: bad }).previewFont, '');
  }
});

test('older settings keep explicit CRT and privacy choices, and new settings reject invalid values', () => {
  const previous = store.validateSettings({ crt: true, autoLockMinutes: 5, lockOnHide: false });
  assert.equal(previous.crt, true);
  assert.equal(previous.autoLockMinutes, 5);
  assert.equal(previous.lockOnHide, false);
  assert.equal(previous.syncScroll, true);
  assert.equal(previous.paletteSections, false);
  assert.equal(store.validateSettings(null).crt, false);
  for (const size of [0, 12, 14.5, '18', 22, Infinity, null]) assert.equal(store.validateSettings({ editorSize: size }).editorSize, 16);
  for (const size of [13, 16, 21]) assert.equal(store.validateSettings({ editorSize: size }).editorSize, size);
  for (const key of ['compactSidebar', 'largePreview', 'syncScroll', 'paletteSections', 'keyboardHints', 'highlightLine', 'saveConfirmations']) {
    assert.equal(store.validateSettings({ [key]: 'true' })[key], store.DEFAULT_SETTINGS[key]);
    for (const v of [true, false]) assert.equal(store.validateSettings({ [key]: v })[key], v);
  }
});
