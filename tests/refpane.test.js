'use strict';
// The reference pane: a second note, read-only, beside the editor. Its decisions are pure functions of
// js/core/refpane.js and are tested by behaviour. The rest cannot be run without a page, so it is checked in the
// text of js/app.js: every lock path empties the pane, nothing renders into it while locked, the existing renderer
// draws it, and the commands are registered and never passed bare.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const RP = require('../js/core/refpane.js');

const root = path.join(__dirname, '..');
const app = fs.readFileSync(path.join(root, 'js', 'app.js'), 'utf8');
// The version tag on script and stylesheet addresses (see tests/asset-version.test.js) is left out here.
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8').replace(/\?v=[0-9.]+"/g, '"');
const css = fs.readFileSync(path.join(root, 'css', 'style.css'), 'utf8');
const render = fs.readFileSync(path.join(root, 'js', 'ui', 'render.js'), 'utf8');

function slice(text, from, to) {
  const a = text.indexOf(from);
  assert.ok(a >= 0, from);
  const b = text.indexOf(to, a + from.length);
  assert.ok(b > a, to);
  return text.slice(a, b);
}

const paneCode = slice(app, '// -------------------------------------------------------- reference pane', '  function renderBacklinks(note) {');

// ---- pure decisions -------------------------------------------------------

test('layout: without a reference note the saved layout shows and the preview is rendered unless it is Write', () => {
  for (const view of RP.VIEWS) {
    for (const narrow of [false, true]) {
      for (const zen of [false, true]) {
        assert.deepEqual(RP.layout({ view, refOpen: false, narrow, zen }), { view, ref: 'none', preview: view !== 'edit', viewLocked: false });
      }
    }
  }
});

test('layout: an open pane takes the preview\'s place, the editor beside it, whatever the saved layout', () => {
  for (const view of RP.VIEWS) {
    assert.deepEqual(RP.layout({ view, refOpen: true, narrow: false, zen: false }), { view: 'split', ref: 'side', preview: false, viewLocked: true });
    assert.deepEqual(RP.layout({ view, refOpen: true, narrow: true, zen: false }), { view: 'split', ref: 'over', preview: false, viewLocked: true });
  }
});

test('layout: Zen mode hides the pane and shows the saved layout, and the layout buttons stay off while a note is chosen', () => {
  for (const view of RP.VIEWS) {
    for (const narrow of [false, true]) {
      assert.deepEqual(RP.layout({ view, refOpen: true, narrow, zen: true }), { view, ref: 'none', preview: view !== 'edit', viewLocked: true });
    }
  }
});

test('layout: the saved layout is never changed, and hostile arguments fall back to a closed pane in Split', () => {
  const opts = Object.freeze({ view: 'preview', refOpen: true, narrow: false, zen: false });
  RP.layout(opts);
  assert.equal(opts.view, 'preview');
  const closed = { view: 'split', ref: 'none', preview: true, viewLocked: false };
  for (const bad of [undefined, null, 0, '', 'x', [], () => {}, { view: 'nope' }, { view: 'edit\n' }, { refOpen: 'true' }, { refOpen: 1, zen: 0, narrow: 'yes' }, Object.create({ refOpen: true })]) {
    const got = RP.layout(bad);
    if (bad && bad.refOpen === true) continue; // inherited true is still a plain boolean true
    assert.deepEqual(got, closed, String(bad));
  }
  // Only a literal true opens the pane, hides it (zen) or puts it over the editor (narrow).
  assert.equal(RP.layout({ refOpen: 1 }).ref, 'none');
  assert.equal(RP.layout({ refOpen: true, zen: 1 }).ref, 'side');
  assert.equal(RP.layout({ refOpen: true, narrow: 1 }).ref, 'side');
});

test('afterDelete: the pane closes only when its own note was deleted', () => {
  assert.equal(RP.afterDelete('a', 'a'), null);
  assert.equal(RP.afterDelete('a', 'b'), 'a');
  assert.equal(RP.afterDelete(null, 'b'), null);
  assert.equal(RP.afterDelete('', ''), null);
  assert.equal(RP.afterDelete('a', undefined), 'a');
  for (const bad of [undefined, 0, {}, [], true]) assert.equal(RP.afterDelete(bad, 'a'), null);
});

test('afterSwap: the reference note becomes the edited one and the edited one the reference', () => {
  assert.deepEqual(RP.afterSwap('a', 'b'), { activeId: 'b', refId: 'a' });
  const twice = RP.afterSwap('a', 'b');
  assert.deepEqual(RP.afterSwap(twice.activeId, twice.refId), { activeId: 'a', refId: 'b' }, 'a second swap puts both back');
  assert.equal(RP.afterSwap('a', 'a'), null, 'the same note on both sides: nothing to swap');
  for (const [a, b] of [[null, 'b'], ['a', null], ['', 'b'], ['a', ''], [1, 2], [undefined, undefined], [{}, 'b']]) assert.equal(RP.afterSwap(a, b), null);
});

test('pickable: every note but the open one, in the given order', () => {
  assert.deepEqual(RP.pickable(['a', 'b', 'c'], 'b'), ['a', 'c']);
  assert.deepEqual(RP.pickable(['a'], 'a'), []);
  assert.deepEqual(RP.pickable(['a', 'b'], null), ['a', 'b']);
  assert.deepEqual(RP.pickable(['a', '', null, 7, 'b'], 'a'), ['b']);
  for (const bad of [undefined, null, 'ab', {}, 5]) assert.deepEqual(RP.pickable(bad, 'a'), []);
});

// ---- the page code --------------------------------------------------------

test('the pane is emptied in every lock path that empties the preview', () => {
  // Per-note lock (Alt+L without a master passphrase, the idle timer, a hidden tab: all reach lockAll through lockNow).
  const lockAll = slice(app, 'async function lockAll(reason) {', '  /** New-passphrase and repeat fields');
  assert.match(lockAll, /S\.keys\.clear\(\);\n\s+S\.plain\.clear\(\);\n\s+S\.imgPlain\.clear\(\);[^\n]*\n\s+imageUrls\.releaseAll\(\);[^\n]*\n\s+S\.meta\.clear\(\);\n\s+emptyRef\(\);[^\n]*\n\s+closeSlash\(\);\n\s+hideSeltools\(\);\n\s+renderAll\(\);/, 'emptied before anything is rendered again');
  // The lock of the whole app: the pane's text goes as soon as the page is covered.
  const lockApp = slice(app, 'async function lockApp() {', 'async function lockInPage() {');
  assert.match(lockApp, /M\.locking = true;\n\s+showMasterScreen\('locking'\);[^\n]*\n\s+let clean = false;\n\s+try \{\n\s+emptyRef\(\);/);
  // The master wipe closes the pane for good and clears its two elements with the preview's.
  const wipe = slice(app, 'function wipePage() {', 'function blockWindow(mode) {');
  assert.match(wipe, /\n\s+dropRef\(\);/);
  assert.doesNotMatch(wipe, /closeRef\(|renderRef\(|applySettings\(/, 'the wipe renders nothing');
  assert.match(wipe, /for \(const el of \[els\.preview, els\.refBody, els\.backlinks,[^\]]*\]\) el\.replaceChildren\(\);/);
  assert.match(wipe, /els\.refTitle\]\) el\.textContent = '';/);
  // Lock on hide goes through lockNow, which has no path around those two.
  const hide = slice(app, "document.addEventListener('visibilitychange', () => {", "window.addEventListener('beforeprint'");
  assert.match(hide, /if \(S\.settings\.lockOnHide && \(masterOn\(\) \|\| S\.keys\.size\)\) lockNow\(/);
  const lockNow = slice(app, 'function lockNow(reason) {', '/** Takes the text in the editor into the state');
  assert.match(lockNow, /if \(masterOn\(\)\) return lockApp\(\);\n\s+return lockAll\(reason\);/);
  // A .cpnote reloaded from its file locks the note again.
  const reload = slice(app, 'async function replaceWithFileText(note, text) {', 'function replaceNoteBody(note, text) {');
  assert.match(reload, /S\.plain\.delete\(note\.id\);\n\s+S\.imgPlain\.delete\(note\.id\);[^\n]*\n\s+imageUrls\.releaseNote\(note\.id\);\n\s+S\.meta\.delete\(note\.id\);\n\s+S\.sealFailed\.delete\(note\.id\);\n\s+if \(ref\.id === note\.id\) emptyRef\(\);/);
});

test('emptyRef and closeRef remove the text and the title, and closeRef renders nothing on a locked page', () => {
  const empty = slice(paneCode, 'function emptyRef() {', '/** Forgets the pane');
  assert.match(empty, /ref\.shown = null;\n\s+imageUrls\.begin\('ref'\);[^\n]*\n\s+imageUrls\.sweep\(\);\n\s+els\.refBody\.replaceChildren\(\);\n\s+els\.refTitle\.textContent = '';\n\s+els\.refPane\.setAttribute\('aria-label', 'Reference note'\);/);
  const drop = slice(paneCode, 'function dropRef() {', 'function closeRef(');
  assert.match(drop, /ref\.id = null;\n\s+ref\.source = false;\n\s+emptyRef\(\);\n\s+els\.refPane\.hidden = true;\n\s+delete els\.workspace\.dataset\.ref;\n\s+\}/);
  assert.doesNotMatch(drop, /render|applySettings/, 'safe while the page is being cleared');
  const close = slice(paneCode, 'function closeRef(', '/** Draws the pane');
  assert.match(close, /const was = refOpen\(\);\n\s+dropRef\(\);\n\s+if \(!was \|\| appLocked\(\)\) return;/);
});

test('nothing renders into the pane while the app is locked or locking, and a locked note is never read or named', () => {
  const draw = slice(paneCode, 'function renderRef() {', '/** Shows a note in the pane');
  assert.match(draw, /^function renderRef\(\) \{\n\s+if \(appLocked\(\)\) return;/, 'the lock check comes first');
  assert.match(draw, /const locked = isLocked\(note\);\n\s+const body = locked \? null : bodyOf\(note\);/);
  assert.match(draw, /const title = locked \|\| typeof body !== 'string' \? 'Encrypted note' : titleOf\(note\);/);
  assert.match(draw, /if \(locked \|\| typeof body !== 'string'\) content = h\('p', \{ class: 'preview-empty' \}, REF_LOCKED_TEXT\);/);
  assert.ok(paneCode.includes("const REF_LOCKED_TEXT = 'This note is locked. Open it to unlock.';"));
  assert.match(draw, /if \(paneLayout\(\)\.ref === 'none'\) \{ emptyRef\(\); return; \}/, 'a hidden pane (Zen mode) holds no text');
  assert.match(slice(paneCode, 'function openRef(id) {', '/** Asks which note'), /^function openRef\(id\) \{\n\s+if \(appLocked\(\) \|\| !noteById\(id\)\) return;/);
  // The pane never unlocks anything: no key, no passphrase, no plain-text cache is touched in its code.
  assert.doesNotMatch(paneCode, /S\.keys|S\.plain|vault\.|unlockPass\.value|passphrase/i);
});

test('the pane is drawn by the existing renderer with task boxes off, and has no HTML path of its own', () => {
  const draw = slice(paneCode, 'function renderRef() {', '/** Shows a note in the pane');
  assert.match(draw, /else content = renderMarkdown\(markdown\.parse\(body, \{ math: S\.settings\.math \}\), renderCtx\(true, note, 'ref'\)\);/);
  assert.match(draw, /else if \(isScript\(note\)\) content = scriptBlock\(note, body\);/);
  assert.match(draw, /else if \(ref\.source\) content = h\('pre', \{ class: 'ref-source' \}, body\);/, 'Source is one text node');
  assert.equal(app.split('renderMarkdown(').length - 1, 2, 'the preview and the pane, nothing else');
  assert.match(app, /function renderCtx\(readOnly, note = null, slot = ''\) \{\n\s+let titles = null;\n\s+let drawn = 0;\n\s+return \{\n\s+readOnly,/);
  assert.match(render, /disabled: ctx\.readOnly,/, 'the renderer turns the task boxes off');
  assert.doesNotMatch(paneCode, /innerHTML|insertAdjacentHTML|outerHTML|\.style\b|setAttribute\('style'|console\.|localStorage|sessionStorage/);
  assert.doesNotMatch(fs.readFileSync(path.join(root, 'js', 'core', 'refpane.js'), 'utf8'), /document|window|console\.|localStorage|RegExp/);
});

test('the pane follows its note: both render paths draw it, a delete closes it, and it is not part of the saved state', () => {
  assert.match(slice(app, 'function renderPreview(force = false) {', 'function renderBacklinks(note) {'), /if \(appLocked\(\)\) return;\n\s+renderRef\(\);/);
  assert.match(slice(app, 'function renderList() {', 'const list = visibleNotes();'), /if \(appLocked\(\)\) return;\n\s+renderRef\(\);/);
  assert.match(slice(paneCode, 'function renderRef() {', '/** Shows a note in the pane'), /if \(!note\) \{ closeRef\(\); return; \}/);
  const del = slice(app, 'async function deleteNote(note = active()) {', '// ------------------------------------------------------------------ bin');
  assert.match(del, /if \(refOpen\(\) && RP\.afterDelete\(ref\.id, note\.id\) === null\) closeRef\(\);/);
  assert.match(slice(paneCode, 'function swapRef() {', 'function toggleRefSource() {'), /const next = RP\.afterSwap\(S\.activeId, ref\.id\);/);
  // The state that is saved is built from S only; the pane's state is a separate object that is never serialised.
  const serialize = slice(app, 'const serializeState = ', 'let roomPlan = null;');
  assert.doesNotMatch(serialize, /\bref\b/);
  assert.doesNotMatch(fs.readFileSync(path.join(root, 'js', 'core', 'store.js'), 'utf8'), /refpane|referencePane|refId/);
});

test('the layout: the saved view is never changed by the pane, the buttons are off with a reason, printing ignores the pane', () => {
  const apply = slice(app, 'function applySettings() {', 'const EDITOR_PLACEHOLDER');
  assert.match(apply, /const lay = paneLayout\(\);\n\s+els\.workspace\.dataset\.view = lay\.view;/);
  assert.match(apply, /b\.setAttribute\('aria-disabled', String\(lay\.viewLocked\)\);\n\s+b\.title = lay\.viewLocked \? VIEW_LOCKED_TIP : VIEW_TIPS\[b\.dataset\.view\] \|\| '';/);
  assert.ok(paneCode.includes("const VIEW_LOCKED_TIP = 'Close the reference note to change the layout.';"));
  for (const [view, tip] of [['edit', 'Editor only'], ['split', 'Editor and preview'], ['preview', 'Preview only']]) {
    assert.ok(html.includes(`data-view="${view}" aria-pressed="${view === 'split'}" title="${tip}"`), view);
    assert.ok(paneCode.includes(`${view}: '${tip}'`), `the tooltip put back for ${view} is the one in the markup`);
  }
  const setView = slice(app, 'function setView(view) {', 'function cycleView() {');
  assert.match(setView, /if \(refOpen\(\)\) \{ toast\(VIEW_LOCKED_TIP\); return; \}[^\n]*\n\s+S\.settings\.view = view;/);
  assert.equal((paneCode.match(/S\.settings\.view\b/g) || []).length, 1, 'read once, for the layout decision');
  assert.doesNotMatch(paneCode, /S\.settings\.view\s*=[^=]/, 'never written');
  assert.match(css, /@media screen \{\n\s+\.workspace\[data-ref\] \.pane-preview \{ display: none; \}\n\}/);
  const print = css.slice(css.indexOf('@media print {'));
  assert.match(print, /\.pane-editor, \.pane-ref, \.backlinks,/, 'the pane is not printed');
  assert.match(slice(app, 'function prepareForPrint() {', 'function afterPrint() {'), /if \(!paneLayout\(\)\.preview\) printForced = true;\n\s+renderPreview\(true\);/);
  assert.match(css, /\.workspace\[data-ref\] \.panes \{ position: relative;[^}]*\}\n\s+\.pane-ref \{ position: absolute; inset: 0;/, 'narrow screens: over the editor');
  assert.match(slice(app, 'function toggleZen() {', '// ------------------------------------------------------------- dialogs'), /if \(refOpen\(\)\) \{ applySettings\(\); renderPreview\(\); \}/);
});

test('the commands are registered in View and nothing with an optional first parameter is passed bare', () => {
  const cmds = slice(app, 'function commandList() {', '].filter((c) => c.when);');
  assert.ok(cmds.includes("C('View', refOpen() ? 'Open another note beside…' : 'Open a note beside…', () => openRefPicker(), 'Alt O', S.notes.length > 1),"));
  assert.ok(cmds.includes("C('View', 'Swap the editor and the reference note', () => swapRef(), null, refOpen() && ref.id !== S.activeId),"));
  assert.ok(cmds.includes("C('View', 'Close the reference note', () => closeRef({ focus: true }), null, refOpen()),"));
  assert.doesNotMatch(app, /[,(] ?(openRef|openRefPicker|closeRef|dropRef|swapRef|toggleRefSource|renderRef|emptyRef|cycleRefFocus)\)/, 'never handed over as a listener or callback');
  assert.doesNotMatch(app, /[,(] ?openPalette\)/, 'openPalette takes a prefill and a chooser: never bare');
  const keys = slice(app, 'function onGlobalKeydown(e) {', 'function wireEvents() {');
  assert.match(keys, /if \(appLocked\(\)\) return;[^\n]*\n\s+if \(els\.modal\.open\) return;/);
  const guard = keys.indexOf('if (els.palette.open) return;');
  assert.ok(guard > 0 && keys.indexOf("e.code === 'KeyO'") > guard && keys.indexOf("e.key === 'F6'") > guard, 'both shortcuts come after the lock, dialog and palette checks');
  assert.match(keys, /if \(e\.altKey && !mod && !e\.shiftKey && e\.code === 'KeyO'\) \{ e\.preventDefault\(\); openRefPicker\(\); return; \}/);
  assert.match(keys, /if \(platform\.isDesktop && mod && !e\.altKey && !e\.shiftKey && k === 'o'\)/, 'Ctrl+O keeps its meaning');
});

test('the note chooser is the palette itself: the same rows and the same matching, without the open note', () => {
  const items = slice(app, 'function paletteItems(query) {', '// Chromium resets a textarea');
  assert.match(items, /const others = noteItems\(pick\.run\)\.filter\(\(n\) => n\.id !== S\.activeId\);/);
  assert.equal(items.split('T.paletteScore(q, i)').length - 1, 2, 'the palette\'s own score, for the chooser and for the palette');
  assert.equal(app.split('function fuzzyScore').length - 1, 0, 'no second matcher in the page code');
  assert.match(items, /const notes = noteItems\(\(id\) => openNote\(id\)\);/);
  // A late close event of an earlier close must not end a chooser opened since; every real close ends it.
  assert.match(app, /els\.palette\.addEventListener\('close', \(\) => \{\n\s+if \(!els\.palette\.open\) S\.pal\.pick = null;/);
  assert.match(slice(app, 'function closePalette() {', 'function runPaletteItem(i) {'), /S\.pal\.pick = null;\n\s+els\.palette\.close\(\);/);
  assert.match(slice(app, 'function wipePage() {', 'function blockWindow(mode) {'), /S\.pal\.pick = null;/);
  assert.match(slice(paneCode, 'function openRefPicker() {', 'function swapRef() {'), /^function openRefPicker\(\) \{\n\s+if \(appLocked\(\)\) return;/);
});

test('links and copies in the pane: a wiki link opens in the pane and creates nothing, an encrypted note clears the clipboard', () => {
  const wire = paneCode.slice(paneCode.indexOf('function wireRef() {'));
  assert.ok(wire.length > 200);
  assert.match(wire, /const target = findNoteByTitle\(wiki\.dataset\.wiki\);\n\s+if \(target\) openRef\(target\.id\);\n\s+else toast\(/);
  assert.doesNotMatch(paneCode, /openOrCreateByTitle|addNote\(|toggleTaskLine/, 'nothing is created or changed from the pane');
  assert.match(wire, /if \(note\) copyText\(copy\.parentElement\.querySelector\('code'\)\.textContent, refCopySource\(\)\);/);
  assert.match(app, /document\.addEventListener\('copy', \(\) => \{ noteSensitiveCopy\(selectionCopySource\(\)\); \}\);/);
  assert.match(slice(paneCode, 'function refCopySource() {', 'function selectionCopySource() {'), /return note && note\.cipher && !isLocked\(note\) \? true : NOT_FROM_NOTE;/);
  assert.match(render, /title: exists \? `Open "\$\{n\.target\}"` : \(ctx\.readOnly \? `No note called "\$\{n\.target\}" yet` : `Create "\$\{n\.target\}"`\),/);
});

test('the markup: one static pane, hidden at first, empty, with its four buttons, and refpane.js loaded once before app.js', () => {
  const start = html.indexOf('<section class="pane pane-ref" id="ref-pane"');
  assert.ok(start > html.indexOf('<section class="pane pane-preview"'), 'after the preview, inside the panes');
  const pane = html.slice(start, html.indexOf('</section>', start));
  assert.match(pane, /^<section class="pane pane-ref" id="ref-pane" aria-label="Reference note" hidden>/);
  assert.match(pane, /<h2 class="ref-title" id="ref-title"><\/h2>/);
  assert.match(pane, /<div class="ref-scroll" id="ref-scroll" tabindex="0" role="group" aria-labelledby="ref-title">\s*<article id="ref-body" class="preview ref-body"><\/article>\s*<\/div>/);
  assert.deepEqual([...pane.matchAll(/<button type="button" class="chip" id="(ref-[a-z]+)"/g)].map((m) => m[1]), ['ref-source', 'ref-swap', 'ref-change', 'ref-close']);
  for (const id of ['ref-pane', 'ref-title', 'ref-scroll', 'ref-body', 'ref-source', 'ref-swap', 'ref-change', 'ref-close']) {
    assert.equal(html.split(`id="${id}"`).length - 1, 1, `${id} is unique in the page`);
  }
  assert.equal(html.split('<script src="js/core/refpane.js"></script>').length - 1, 1);
  assert.ok(html.indexOf('js/core/refpane.js') < html.indexOf('js/app.js'));
});

// ---- review findings ----------------------------------------------------------

test('from the pane the CVSS calculator is read-only: Close and Copy only, and nothing is written into the editor\'s note', () => {
  const wire = paneCode.slice(paneCode.indexOf('function wireRef() {'));
  assert.match(wire, /if \(sev\) \{ cvssDialog\(sev\.dataset\.cvss, \{ readOnly: true, copyFrom: refCopySource\(\) \}\); return; \}/);
  assert.equal(paneCode.split('cvssDialog(').length - 1, 1, 'the only way to the calculator from the pane');
  const dlg = slice(app, 'async function cvssDialog(initial, { readOnly = false, copyFrom = false } = {}) {', '// Subnets ---');
  assert.match(dlg, /const editable = readOnly !== true && isEditable\(active\(\)\);/, 'an explicit option, not where focus is');
  // Every write action hangs on `editable`: the target in the editor, the submit button, and the write after the dialog.
  assert.match(dlg, /let target = null;\n\s+if \(editable\) target = /);
  assert.match(dlg, /const actions = \[\{ label: 'Close', value: null \}\];\n\s+if \(editable\) actions\.push\(\{ label: target \? 'Update in note' : 'Insert at cursor', submit: true, className: 'btn-primary' \}\);/);
  assert.match(dlg, /const result = await promise;\n\s+if \(!result \|\| !editable\) return;/);
  const writes = dlg.slice(dlg.indexOf('const result = await promise;'));
  assert.equal((dlg.match(/replaceRange\(|insertText\(/g) || []).length, (writes.match(/replaceRange\(|insertText\(/g) || []).length, 'no write before that check');
  assert.match(dlg, /copyText\(state\.vector, copyFrom\)/);
  // The other dialog the pane can open, the larger view of an image, only offers Redact… from the active note's preview (never from the pane).
  const image = slice(app, 'async function showImageDialog(note, id, from) {', 'function removeUnusedImages() {');
  assert.doesNotMatch(image, /replaceRange|insertText|persistNow|markChanged|note\.body\s*=|S\.plain\.set|submit: true/);
  assert.match(image, /const fromPreview = Boolean\(from && els\.preview && els\.preview\.contains\(from\)\);/);
  assert.match(image, /const canRedact = fromPreview && note === active\(\) && isEditable\(note\) && !isScript\(note\) && !appLocked\(\);/);
  assert.match(image, /\.\.\.\(canRedact \? \[\{ label: 'Redact…', value: 'redact' \}\] : \[\]\),/);
  assert.match(image, /if \(res === 'redact' && canRedact &&/);
  assert.deepEqual([...image.matchAll(/label: '([^']+)'/g)].map((m) => m[1]), ['Redact…', 'Copy description', 'Close']);
  // Nothing else in the pane opens a dialog.
  assert.deepEqual([...new Set([...paneCode.matchAll(/\b(showDialog|confirmDialog|[a-zA-Z]+Dialog)\(/g)].map((m) => m[1]))].sort(), ['cvssDialog', 'showImageDialog']);
});

test('narrow screens: while the pane covers the editor, the editor never gets focus', () => {
  assert.ok(paneCode.includes("const refCoversEditor = () => paneLayout().ref === 'over';"));
  // F6 keeps focus in the pane.
  assert.match(slice(paneCode, 'function cycleRefFocus() {', '/** Where text copied from the pane'), /if \(paneLayout\(\)\.ref === 'none'\) return false;\n\s+if \(refCoversEditor\(\)\) \{ els\.refScroll\.focus\(\); return true; \}/);
  // Closing the palette or the note chooser (Esc, a choice, a click outside) gives focus back to the pane.
  const close = slice(app, 'function closePalette() {', 'function runPaletteItem(i) {');
  const toPane = close.indexOf('if (refCoversEditor()) { if (!els.modal.open) els.refScroll.focus(); return; }');
  assert.ok(toPane > close.indexOf('els.palette.close();') && toPane < close.indexOf('els.editor.focus();'), 'before the editor is ever focused');
  const late = slice(app, "els.palette.addEventListener('close', () => {\n      if (!els.palette.open) S.pal.pick = null;", '    });');
  assert.ok(late.indexOf('if (refCoversEditor()) return;') > 0 && late.indexOf('if (refCoversEditor()) return;') < late.indexOf('els.editor.focus();'));
  // Every other path (a note opened from the list, a dialog that closes) is caught by one guard on the editor pane.
  assert.match(paneCode, /els\.editorPane\.addEventListener\('focusin', \(\) => \{ if \(refCoversEditor\(\)\) els\.refScroll\.focus\(\); \}\);/);
  // Esc in the covering pane closes it, and only then does the editor get focus.
  assert.match(paneCode, /if \(paneLayout\(\)\.ref === 'over'\) closeRef\(\{ focus: true \}\);/);
  assert.match(slice(paneCode, 'function closeRef(', '/** Draws the pane'), /dropRef\(\);[\s\S]*els\.editor\.focus\(\);/);
});

test('a copy says "encrypted" only when the text comes from an encrypted note', () => {
  assert.ok(app.includes("const NOT_FROM_NOTE = 'plain';"));
  const sensitive = slice(app, 'function noteSensitiveCopy(force = false) {', 'async function clearClipboardNow() {');
  const known = sensitive.indexOf('if (force === NOT_FROM_NOTE) return false;');
  const rule = sensitive.indexOf('if (force !== true && (!note || !note.cipher || isLocked(note))) return false;');
  assert.ok(known > 0 && rule > known && sensitive.indexOf('clip.pending = true;') > rule, 'no clear and no message for a copy known to be plain');
  assert.ok(known > sensitive.indexOf('if (!S.settings.clearClipboard) return false;'));
  // The conservative rule stays for everything else: the note in the editor decides, and true forces.
  assert.match(slice(app, 'function copyText(text, fromEncrypted = false) {', 'const CLIP_CLEAR_MS'), /\(\) => \{ if \(!noteSensitiveCopy\(fromEncrypted\)\) toast\('Copied to the clipboard\.'\); \},/);
  assert.match(app, /if \(copy\) \{ copyText\(copy\.parentElement\.querySelector\('code'\)\.textContent\); return; \}/, 'the preview: the editor\'s note decides');
  assert.match(app, /document\.addEventListener\('cut', \(\) => \{ noteSensitiveCopy\(\); \}\);/);
  const source = slice(paneCode, 'function selectionCopySource() {', 'function wireRef() {');
  assert.match(source, /if \(!node\) return false;\n\s+if \(refOpen\(\) && els\.refPane\.contains\(node\)\) return refCopySource\(\);\n\s+if \(els\.modal\.open && els\.modal\.classList\.contains\('hex'\) && els\.modal\.contains\(node\)\) return NOT_FROM_NOTE;\n\s+return false;/);
  assert.match(app, /copyText\(alt, note\.cipher \? true : NOT_FROM_NOTE\);/, 'an image description: by the note the image is in');
});
