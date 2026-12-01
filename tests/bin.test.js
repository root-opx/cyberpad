'use strict';
// Static checks on how the page code (js/app.js) uses the bin. The rules themselves (validation, limits, what
// goes first when storage is full) are tested directly in store.test.js.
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

test('the bin dialog is sensitive, so any lock closes and empties it', () => {
  assert.match(openBin, /sensitive: true,/);
  assert.match(openBin, /if \(appLocked\(\) \|\| !S\.trash\.length\) return;/, 'nothing opens on a locked page or for an empty bin');
  assert.equal(openBin.split('await ').length - 1, 2);
  for (const m of openBin.matchAll(/await [^\n]+\n(?:[^\n]*\}\);\n)?/g)) {
    const after = openBin.slice(m.index + m[0].length);
    if (m[0].includes('showDialog({')) continue; // its options follow; the check after it is asserted below
    assert.match(after, /^\s+if \(appLocked\(\)\) return;/, 'after a wait, a lock ends the flow');
  }
  assert.match(openBin, /\}\);\n\s+if \(appLocked\(\)\) return;\n\s+if \(res === 'restore' && restoreId\)/, 'after the dialog, a lock ends the flow');
  // A lock of the encrypted notes and a lock of the app both close a sensitive dialog.
  assert.match(slice(app, 'async function lockAll(reason) {', 'S.keys.clear();'), /if \(finishCurrentDialog && \(dialogSensitive \|\|/);
  assert.match(slice(app, 'function wipePage() {', 'function blockWindow(mode) {'), /if \(finishCurrentDialog\) finishCurrentDialog\(null\);/);
});

test('the bin command is registered in the Note section, shows the count and is off for an empty bin', () => {
  const cmds = slice(app, 'function commandList() {', "C('File', 'Save'");
  assert.match(cmds, /C\('Note', S\.trash\.length \? `Open the bin… \(\$\{S\.trash\.length\}\)` : 'Open the bin…', \(\) => openBin\(\), null, S\.trash\.length > 0\),/);
  assert.match(cmds, /C\('Note', 'Delete note', \(\) => deleteNote\(\), null, !!note\),/);
  assert.doesNotMatch(app, /[,(] ?(deleteNote|undoDelete|openBin|purgeBin|restoreFromBin|deleteFromBin)\)/, 'never passed bare as a callback');
});

test('backups, exports and every reader of the notes leave the bin out', () => {
  const backups = [...app.matchAll(/store\.makeBackup\(([^)]*)\)/g)].map((m) => m[1]);
  assert.deepEqual(backups, ['S.notes', 'S.notes']);
  // S.trash is read in the save path, the delete flow and the bin's own code, nowhere else.
  const rest = app
    .replace(binCode, '')
    .replace(del, '')
    .replace(slice(app, 'const serializeState = ', 'function refusedWrite() {'), '')
    .replace(slice(app, 'function undoDelete(p = S.pendingDelete', 'function restorePendingHolding(linkId) {'), '');
  const uses = [...rest.matchAll(/[^\n]*S\.trash[^\n]*/g)].map((m) => m[0].trim());
  assert.deepEqual(uses.map((u) => u.replace(/\s*\/\/.*$/, '')), [
    'S.trash = state.trash;',
    'S.trash = [];',
    'S.trash = opened.state.trash;',
    "C('Note', S.trash.length ? `Open the bin… (${S.trash.length})` : 'Open the bin…', () => openBin(), null, S.trash.length > 0),",
  ]);
  assert.equal(app.split('trash: S.trash').length - 1, 1, 'one place puts the bin into the saved state');
});

test('the bin never decrypts and never shows the title of an encrypted note', () => {
  assert.doesNotMatch(binCode, /vault\.|S\.plain\.(get|set|has)|S\.keys\.(get|set|has)|bodyOf\(|metaOf\(|titleOf\(/);
  assert.match(binCode, /function binTitle\(n\) \{\n\s+if \(n\.cipher\) return 'Encrypted note';/);
  assert.equal(openBin.split('binTitle(entry.note)').length - 1, 1);
  assert.doesNotMatch(openBin, /\.body\b/, 'the dialog shows a title, never the text');
  // Restored: nothing of the note is in memory, so an encrypted one is locked.
  const restore = slice(binCode, 'function restoreFromBin(id) {', 'function deleteFromBin(id) {');
  for (const s of ['S.keys.delete(note.id);', 'S.plain.delete(note.id);', 'S.meta.delete(note.id);', 'file: null']) assert.ok(restore.includes(s), s);
  assert.match(restore, /if \(S\.notes\.length >= store\.LIMITS\.notes\) \{\n\s+toast\(`You have reached \$\{store\.LIMITS\.notes\} notes\. Delete some to make room\.`, 'error'\);\n\s+return false;/);
  // Deleted: the key and the plain text of the note are dropped before its copy goes to the bin.
  const order = ['S.keys.delete(note.id);', 'S.plain.delete(note.id);', 'S.trash = store.addToTrash(S.trash, note, Date.now());', 'persistNow();'];
  let at = -1;
  for (const s of order) { const i = del.indexOf(s); assert.ok(i > at, s); at = i; }
  assert.match(del, /if \(note\.cipher\) \{ await flushSeals\(\);/);
});

test('the delete dialog has three choices, Move to bin is the default, and it says how long and where', () => {
  assert.match(del, /\{ label: 'Cancel', value: null \},\n\s+\{ label: 'Delete forever', value: 'forever', className: 'btn-danger' \},\n\s+\{ label: 'Move to bin', submit: true, className: 'btn-primary' \},/);
  assert.match(del, /in the bin for \$\{BIN_DAYS\} days/);
  assert.match(del, /binStorageText\(note\)/);
  assert.match(del, /if \(\(choice !== true && choice !== 'forever'\) \|\| appLocked\(\) \|\| !noteById\(note\.id\)\) return;\n\s+const binned = choice === true;/);
  assert.match(del, /if \(binned\) S\.trash = store\.addToTrash/, 'Delete forever puts nothing in the bin');
  assert.match(binCode, /stays readable in the saved notes on this computer/);
  assert.match(openBin, /binStorageText\(null\)/, 'the bin says it too');
  assert.match(openBin, /confirmDialog\('Empty the bin\?', `\$\{binCount\(n\)\} will be removed/, 'the confirmation names the count');
});

test('the purge does nothing on a locked or blocked page, and runs at start and once an hour', () => {
  assert.match(binCode, /function purgeBin\(\) \{\n\s+if \(appLocked\(\) \|\| M\.blocked \|\| !S\.storageOk \|\| !S\.trash\.length\) return;\n\s+const kept = store\.purgeTrash\(S\.trash, Date\.now\(\)\);/);
  const init = slice(app, 'async function init() {', '\n  init();');
  assert.match(init, /purgeBin\(\);\n\s+setInterval\(\(\) => \{ purgeBin\(\); \}, 3600000\);/);
  assert.ok(init.indexOf('purgeBin();') > init.indexOf('if (M.blocked) return;\n    // After a quarantine'), 'not before the start-up question is answered');
  for (const fn of ['restoreFromBin', 'deleteFromBin']) {
    assert.match(binCode, new RegExp(`function ${fn}\\(id\\) \\{\\n\\s+if \\(appLocked\\(\\)\\) return false;`), fn);
  }
  assert.match(binCode, /function emptyBin\(\) \{\n\s+if \(appLocked\(\) \|\| !S\.trash\.length\) return;/);
});

test('storage full: the bin goes first, through store.makeRoom', () => {
  const queue = slice(app, 'const saveQueue = window.NP.savequeue.createSaveQueue({', 'function refusedWrite() {');
  assert.match(queue, /const room = store\.makeRoom\(S\.trash\);\n\s+S\.trash = room\.trash;\n\s+if \(room\.trimHistory\) for \(const n of S\.notes\) n\.history = n\.history\.slice\(-store\.HISTORY_WHEN_FULL\);/);
  assert.equal(app.split('.history.slice(-').length - 1, 1, 'history is trimmed in that one place');
});

test('the bin code builds its rows from text, logs nothing and uses no inline style', () => {
  assert.doesNotMatch(binCode, /console\.|innerHTML|insertAdjacentHTML|\.style\b|setAttribute\(/);
  const rules = [...css.matchAll(/^\s*[^{}\n]*\.bin-[^{]*\{[^}]*\}/gm)].map((m) => m[0]);
  assert.ok(rules.length >= 5);
  for (const rule of rules) assert.doesNotMatch(rule, /#[0-9a-fA-F]{3,8}\b|rgb\(|hsl\(/, 'colours only through the tokens');
});

test('the README says a note in the bin is still in storage', () => {
  assert.doesNotMatch(readme, /Deleting a note removes it from storage immediately/);
  assert.match(readme, /A note moved to the bin is not gone from storage\./);
  assert.match(readme, /\*\*Open the bin…\*\*/);
});
