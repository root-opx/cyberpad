'use strict';
// How the page code (js/app.js) uses the bin. The decisions themselves are pure functions of js/core/store.js and
// are tested by behaviour in store.test.js: validation, the limit, what a retry on full storage leaves out and when
// that is committed (planRoom, settleRoom), the size fit (fitTrash) and the purge with its clock rules (purgeStep).
// What is left here cannot be run without a page: that those functions are the ones used, and a few fixed texts.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const app = fs.readFileSync(path.join(root, 'js', 'app.js'), 'utf8');
const css = fs.readFileSync(path.join(root, 'css', 'style.css'), 'utf8');
const readme = fs.readFileSync(path.join(root, 'README.md'), 'utf8');

function slice(text, from, to) {
  const a = text.indexOf(from);
  assert.ok(a >= 0, from);
  const b = text.indexOf(to, a + from.length);
  assert.ok(b > a, to);
  return text.slice(a, b);
}

const binCode = slice(app, '// ------------------------------------------------------------------ bin', '  function setTag(tag) {');
const openBin = slice(app, 'async function openBin() {', '  function setTag(tag) {');
const del = slice(app, 'async function deleteNote(note = active()) {', '// ------------------------------------------------------------------ bin');
const queue = slice(app, 'const saveQueue = window.NP.savequeue.createSaveQueue({', 'function refusedWrite() {');

test('the bin dialog and its question are sensitive, so any lock closes and empties them', () => {
  const dialogs = [...openBin.matchAll(/showDialog\(\{\n\s+title: ([^\n]+),\n\s+className: '[a-z ]+',\n\s+sensitive: true,/g)].map((m) => m[1]);
  assert.deepEqual(dialogs, ["'Bin'", '`Delete "${binTitle(entry.note)}" forever?`'], 'both dialogs that show a title');
  assert.equal(openBin.split('showDialog({').length - 1, 2);
  assert.match(openBin, /if \(appLocked\(\) \|\| !S\.trash\.length\) return;/, 'nothing opens on a locked page or for an empty bin');
  // A lock of the encrypted notes and a lock of the app both close a sensitive dialog.
  assert.match(slice(app, 'async function lockAll(reason) {', 'S.keys.clear();'), /if \(finishCurrentDialog && \(dialogSensitive \|\|/);
  assert.match(slice(app, 'function wipePage() {', 'function blockWindow(mode) {'), /if \(finishCurrentDialog\) finishCurrentDialog\(null\);/);
});

test('the bin command is registered in the Note section, shows the count and is off for an empty bin', () => {
  const cmds = slice(app, 'function commandList() {', "C('File', 'Save'");
  assert.ok(cmds.includes("C('Note', S.trash.length ? `Open the bin… (${S.trash.length})` : 'Open the bin…', () => openBin(), null, S.trash.length > 0),"));
  assert.doesNotMatch(app, /[,(] ?(deleteNote|undoDelete|openBin|purgeBin|restoreFromBin|deleteFromBin|emptyBin)\)/, 'never passed bare as a callback');
});

test('backups, exports and every reader of the notes leave the bin out', () => {
  const backups = [...app.matchAll(/store\.makeBackup\(([^)]*)\)/g)].map((m) => m[1]);
  assert.deepEqual(backups, ['S.notes, undefined, S.templates'], 'one place builds a backup: the notes and the templates, never the bin');
  assert.equal(app.split('backupText()').length - 1, 2, 'used by the plain and the encrypted export');
  // S.trash is used in the save path, the delete and undo flow and the bin's own code. Everywhere else it is only
  // loaded, cleared, counted for the command's title, or measured for the total size of images (the bin counts).
  const rest = app
    .replace(binCode, '')
    .replace(del, '')
    .replace(slice(app, 'const serializeState = ', 'function refusedWrite() {'), '')
    .replace(slice(app, 'function finalizePendingDelete() {', 'function restorePendingHolding(linkId) {'), '');
  const uses = [...rest.matchAll(/[^\n]*S\.trash[^\n]*/g)].map((m) => m[0].trim().replace(/\s*\/\/.*$/, ''));
  assert.deepEqual(uses, [
    'S.trash = state.trash;',
    'S.trash = [];',
    'S.trash = opened.state.trash;',
    'return IM.usedBytes(S.notes, S.trash) + (p && !p.binned ? IM.usedBytes([p.note], []) : 0);',
    "C('Note', S.trash.length ? `Open the bin… (${S.trash.length})` : 'Open the bin…', () => openBin(), null, S.trash.length > 0),",
  ]);
  assert.equal(app.split('store.serialize(').length - 1, 1, 'one place puts the bin into the saved state');
});

test('the bin never decrypts and never shows the title or the text of an encrypted note', () => {
  assert.doesNotMatch(binCode, /vault\.|S\.plain\.(get|set|has)|S\.keys\.(get|set|has)|bodyOf\(|metaOf\(|titleOf\(/);
  assert.match(binCode, /function binTitle\(n\) \{\n\s+if \(n\.cipher\) return 'Encrypted note';/);
  assert.doesNotMatch(openBin, /\.body\b/, 'the dialogs show a title, never the text');
  // Restored: nothing of the note is in memory, so an encrypted one is locked; and never a file link.
  const restore = slice(binCode, 'function restoreFromBin(id) {', 'function deleteFromBin(id) {');
  for (const s of ['S.keys.delete(note.id);', 'S.plain.delete(note.id);', 'S.meta.delete(note.id);', 'file: null']) assert.ok(restore.includes(s), s);
  // Deleted: the key and the plain text of the note are dropped before its copy goes to the bin.
  let at = -1;
  for (const s of ['S.keys.delete(note.id);', 'S.plain.delete(note.id);', 'S.trash = store.addToTrash(S.trash, note, Date.now());', 'persistNow();']) {
    const i = del.indexOf(s);
    assert.ok(i > at, s);
    at = i;
  }
});

test('the delete dialog: three choices, Move to bin is the default, Delete forever puts nothing in the bin', () => {
  const labels = [...slice(del, 'actions: [', '],').matchAll(/\{ label: '([^']+)'(, value: [^,}]+)?(, submit: true)?/g)].map((m) => [m[1], !!m[3]]);
  assert.deepEqual(labels, [['Cancel', false], ['Delete forever', false], ['Move to bin', true]], 'the submit button is the default');
  assert.ok(del.includes("const binned = choice === true;"));
  assert.ok(del.includes('if (binned) S.trash = store.addToTrash('));
  assert.ok(del.includes('binStorageText(note)') && openBin.includes('binStorageText(null)'), 'both dialogs say where the text stays');
  const said = slice(binCode, 'function binStorageText(note) {', 'function warnNotWritten() {');
  assert.match(said, /stays readable in the saved notes on this computer/);
  assert.match(said, /platform\.isDesktop\) said\.push\('[^']*notes\.json\.bak[^']*until the next save\.'\)/, 'desktop: the previous save still holds it');
  assert.match(said, /if \(!S\.storageOk\) said\.push\('[^']*nothing is removed from storage\.'\)/, 'saving off: nothing is claimed');
});

test('saving off: removing for good says that nothing was written', () => {
  assert.match(binCode, /function warnNotWritten\(\) \{\n\s+if \(S\.storageOk\) return false;\n\s+toast\('Notes are not being saved in this session, so nothing was removed from storage\.', 'error'\);/);
  assert.ok(del.includes('if (!binned) warnNotWritten();'));
  assert.ok(slice(binCode, 'function deleteFromBin(id) {', 'function emptyBin() {').includes('warnNotWritten();'));
  assert.ok(slice(binCode, 'function emptyBin() {', 'const binCount').includes("if (!warnNotWritten()) toast('The bin is empty.');"));
});

test('a row\'s Delete forever asks first, with Cancel as the default, and Empty the bin names the count', () => {
  const ask = slice(openBin, 'title: `Delete "${binTitle(entry.note)}" forever?`', 'if (appLocked()) return;');
  const labels = [...ask.matchAll(/\{ label: '([^']+)'(, value: [^,}]+)?(, submit: true)?/g)].map((m) => [m[1], !!m[3]]);
  assert.deepEqual(labels, [['Delete forever', false], ['Cancel', true]], 'Enter and the first focus are Cancel');
  assert.ok(openBin.includes("if (answer !== 'forever') { focus = { id, remove: true }; continue; }"), 'anything but the button keeps the note');
  assert.equal(binCode.split('deleteFromBin(').length - 1, 2, 'defined once, called once: after that question');
  // The row buttons only close the dialog with what was picked: nothing is removed from inside a click.
  const rows = slice(openBin, 'for (const entry of entries) {', 'const shown = showDialog({');
  assert.doesNotMatch(rows, /S\.trash|deleteFromBin|restoreFromBin|emptyBin/);
  assert.ok(openBin.includes("confirmDialog('Empty the bin?', `${binCount(n)} will be removed"));
});

test('the purge is decided by store.purgeStep, runs only from the hourly timer, and never on a locked or blocked page', () => {
  const purge = slice(binCode, 'function purgeBin() {', 'function endPendingFor(ids) {');
  assert.ok(purge.includes('if (appLocked() || M.blocked || !S.storageOk) { binSeenExpired = new Set(); return; }'));
  assert.ok(purge.includes('store.purgeStep({ notes: S.notes, trash: S.trash, now: Date.now(), runningMs: performance.now() - binStartedAt, seen: binSeenExpired })'));
  assert.ok(purge.indexOf('if (!step.removed) return;') < purge.indexOf('persistNow();'), 'a save only when something went');
  assert.deepEqual([...app.matchAll(/purgeBin\(\)/g)].length, 2, 'its definition and the timer: not at start, not on load');
  const init = slice(app, 'async function init() {', '\n  init();');
  assert.ok(init.includes('setInterval(() => { purgeBin(); }, 3600000);'));
  assert.doesNotMatch(app, /trashStale|binStale/, 'no save at start for entries dropped on load');
  assert.ok(slice(app, 'function wipePage() {', 'function blockWindow(mode) {').includes('binSeenExpired = new Set();'), 'a lock forgets the entries it remembered');
  for (const fn of ['restoreFromBin', 'deleteFromBin']) assert.ok(binCode.includes(`function ${fn}(id) {\n    if (appLocked()) return false;`), fn);
  assert.ok(binCode.includes('function emptyBin() {\n    if (appLocked() || !S.trash.length) return;'));
});

test('storage full: the retry changes nothing in memory; afterSave commits through store.settleRoom', () => {
  const retry = slice(queue, 'retry(err, snap) {', 'settled: afterSave,');
  assert.doesNotMatch(retry, /S\.trash\s*=[^=]|\.history\s*=[^=]|S\.notes\s*=[^=]/, 'the retry assigns nothing of the state');
  assert.ok(retry.includes('const plan = store.planRoom(S.notes, S.trash);'));
  assert.ok(retry.includes('if (!plan) return null;'));
  const settle = slice(app, 'function settleRoomPlan(ok) {', 'const VAULT_PREFIX');
  assert.ok(settle.includes('const out = store.settleRoom(plan, ok, S.trash);'));
  assert.ok(settle.includes('if (out.trimHistory) for (const n of S.notes) n.history = n.history.slice(-store.HISTORY_WHEN_FULL);'));
  assert.ok(settle.includes('if (out.removed) S.trash = out.trash;'));
  assert.equal(app.split('.history.slice(-').length - 1, 1, 'history is trimmed in that one place');
  const after = slice(app, 'function afterSave(res) {', 'function markChanged() {');
  assert.ok(after.includes('const room = res.retried ? settleRoomPlan(res.ok === true) : null;'));
  assert.ok(after.indexOf('settleRoomPlan(') < after.indexOf('if (!res.ok) {'), 'settled for a failed retry too, so no plan is left over');
  assert.match(after, /if \(room && room\.removed\) \{\n\s+toast\(`Storage was full, so the \$\{room\.removed === 1 \?/, 'the message names how many bin notes went');
});

test('too large: the fit goes through store.fitTrash with the limit of the form being written', () => {
  const fit = slice(app, 'function fitBinForSave(key, text) {', 'function settleRoomPlan(ok) {');
  assert.ok(fit.includes('store.fitTrash(text, store.capTrash(S.trash), { sealed: !!key, maxChars: max })'));
  assert.ok(fit.includes('if (!fit.dropped) return false;'));
  assert.doesNotMatch(fit, /serializeState/, 'the text of the save is measured, never built a second time');
  const snap = slice(app, 'snapshot() {', 'seal:');
  assert.match(snap, /let text = serializeState\(\);\n\s+if \(fitBinForSave\(M\.keyInfo, text\)\) text = serializeState\(\);/, 'built again only when the bin lost notes');
  assert.ok(app.includes('lastSnapChars = S.lastStateChars;'), 'the first save already knows the size of what was loaded');
});

test('a full bin lets go of its oldest note only when the delete is final', () => {
  const fin = slice(app, 'function finalizePendingDelete() {', 'function undoDelete(p = S.pendingDelete');
  assert.ok(fin.includes('if (S.trash.length > store.LIMITS.trash) S.trash = store.capTrash(S.trash);'));
  assert.doesNotMatch(del, /capTrash/);
});

test('the bin code builds its rows from text, logs nothing and uses no inline style', () => {
  assert.doesNotMatch(binCode, /console\.|innerHTML|insertAdjacentHTML|\.style\b|setAttribute\(/);
  const rules = [...css.matchAll(/^\s*[^{}\n]*\.bin-[^{]*\{[^}]*\}/gm)].map((m) => m[0]);
  assert.ok(rules.length >= 5);
  for (const rule of rules) assert.doesNotMatch(rule, /#[0-9a-fA-F]{3,8}\b|rgb\(|hsl\(/, 'colours only through the tokens');
});

test('the README says a note in the bin is still in storage, and that the 30 days are approximate', () => {
  assert.doesNotMatch(readme, /Deleting a note removes it from storage immediately/);
  assert.match(readme, /A note moved to the bin is not gone from storage\./);
  assert.match(readme, /\*\*Open the bin…\*\*/);
  assert.match(readme, /about 30 days/);
});
