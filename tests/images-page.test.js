'use strict';
/*
 * Static checks on the page code for images in notes. The canvas, createImageBitmap, Blob addresses and the DOM do
 * not exist in Node, so what the page does with an image is pinned here by reading the source: where an <img> gets
 * its source, where blob addresses are made and released, what every lock path drops, and the order of the checks
 * when an image is added. The decisions themselves are tested in images.test.js.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = (...p) => fs.readFileSync(path.join(root, ...p), 'utf8');
const app = read('js', 'app.js');
const render = read('js', 'ui', 'render.js');
const core = read('js', 'core', 'images.js');

function slice(text, from, to) {
  const a = text.indexOf(from);
  assert.ok(a >= 0, from);
  const b = text.indexOf(to, a + from.length);
  assert.ok(b > a, to);
  return text.slice(a, b);
}


const imageSection = slice(app, '// ---------------------------------------------------------------- images', '// ---------------------------------------------------------- note actions');

test('adding an image never looks at the file\'s name or the type the browser reports', () => {
  const add = slice(app, 'async function addImageFile(file, alt', 'const sizeText =');
  assert.doesNotMatch(add, /file\.name|file\.type/);
  // The name and the reported type only route a drop on the editor to the image path, where the bytes decide.
  const drop = slice(app, 'async function dropOnEditor(dropped) {', '/**\n   * An image larger');
  assert.match(drop, /if \(\(head && IM\.sniff\(head\)\) \|\| hinted\) pictures\.push\(file\);/);
  assert.match(drop, /await addImageFile\(file\);/);
});

test('an <img> gets its source at one place only, and only a blob address', () => {
  // The whole page code: one assignment to .src, in the renderer's imageElement, behind a blob: check.
  const sources = [app, render, read('js', 'ui', 'dom.js'), read('js', 'platform.js'), core];
  const assigns = sources.flatMap((s) => [...s.matchAll(/[^\n]*\.src\s*=[^=][^\n]*/g)].map((m) => m[0].trim()));
  assert.deepEqual(assigns, ['img.src = src;']);
  const el = slice(render, 'function imageElement(src, alt, width, height) {', '/** A CVSS vector');
  assert.match(el, /^function imageElement\(src, alt, width, height\) \{\n\s+if \(typeof src !== 'string' \|\| !\/\^blob:\/\.test\(src\)\) return null;/, 'anything but a blob address gives no element');
  assert.ok(el.indexOf("return null;") < el.indexOf('img.src = src;'));
  assert.match(el, /img\.alt = typeof alt === 'string' \? alt : '';\n\s+img\.width = width;\n\s+img\.height = height;\n\s+img\.src = src;/);
  for (const s of sources) {
    assert.doesNotMatch(s, /setAttribute\(\s*['"](src|srcset|style)['"]/);
    assert.doesNotMatch(s, /\.srcset\b|\.innerHTML|\.outerHTML|insertAdjacentHTML\(|document\.write\(/);
    assert.doesNotMatch(s, /new Image\(|createElement\(\s*['"]img['"]/);
  }
  assert.equal([...render.matchAll(/h\('img'/g)].length, 1);
  assert.equal([...app.matchAll(/h\('img'/g)].length, 0, 'the page code builds no <img> of its own: it asks the renderer');
  assert.equal(app.split('imageElement(').length - 1, 1, 'used once, for the larger view');
  // The renderer's image node carries an id and a description, never an address.
  const node = slice(render, "case 'image': {", "default: return document.createTextNode('');");
  assert.match(node, /const info = typeof ctx\.image === 'function' \? ctx\.image\(n\.id\) : null;/);
  assert.match(node, /if \(!img\) return h\('span', \{ class: 'img-missing' \}, '\[image not available\]'\);/);
  assert.doesNotMatch(node, /n\.src|n\.href|n\.url/);
});

test('blob addresses are made at one place, from checked bytes and a type from the allow-list', () => {
  assert.equal(app.split('URL.createObjectURL(').length - 1, 1);
  assert.equal(app.split('URL.revokeObjectURL(').length - 1, 1);
  const make = slice(imageSection, 'function makeImageUrl(key) {', '// The registry of those addresses');
  assert.match(make, /const bytes = entry \? IM\.entryBytes\(entry\) : null;\n\s+if \(!bytes \|\| !IM\.isMime\(entry\.mime\)\) return null;\n\s+return URL\.createObjectURL\(new Blob\(\[bytes\], \{ type: entry\.mime \}\)\);/);
  assert.match(imageSection, /const imageUrls = IM\.createUrlRegistry\(\{\n\s+create: \(key\) => makeImageUrl\(key\),\n\s+revoke: \(url\) => URL\.revokeObjectURL\(url\),\n\s+\}\);/);
  // The only other Blob made from file bytes is the one handed to the decoder, typed by the sniffed signature.
  assert.deepEqual([...app.matchAll(/new Blob\(([^)]*)\)/g)].map((m) => m[1]), ['[bytes], { type: entry.mime }', '[bytes], { type: info.mime }']);
  // A data: address appears only as text of an exported file, built in the core module.
  assert.doesNotMatch(app, /data:image|['"(]data:/);
  assert.equal(core.split('](data:${e.mime};base64,${e.data})').length - 1, 1, 'with a type that passed isMime');
  assert.doesNotMatch(render, /['"(]data:/);
  assert.match(slice(imageSection, 'function imageSource(note, id, slot) {', '/** The bytes of images held in all'), /if \(appLocked\(\)\) return null;/, 'nothing is shown from a locked page');
});

test('every lock path drops the decrypted images and releases the blob addresses', () => {
  // Wherever the decrypted text of notes is dropped, the decrypted images are dropped with it.
  const lines = (re) => [...app.matchAll(re)].length;
  assert.equal(lines(/S\.plain\.clear\(\);/g), 2);
  assert.equal(lines(/S\.plain\.clear\(\);\n\s+S\.imgPlain\.clear\(\);[^\n]*\n\s+imageUrls\.releaseAll\(\);/g), 2, 'lockAll and wipePage');
  assert.equal(lines(/S\.plain\.delete\(note\.id\);/g), 4);
  assert.equal(lines(/S\.plain\.delete\(note\.id\);\n\s+S\.imgPlain\.delete\(note\.id\);/g), 4, 'remove encryption, delete, restore from the bin, a .cpnote read in again');
  assert.equal(lines(/S\.imgPlain\.delete\(note\.id\);[^\n]*\n\s+imageUrls\.releaseNote\(note\.id\);/g), 3, 'delete, restore from the bin, a .cpnote read in again');
  // Per-note lock: Alt+L, the idle timer and a hidden tab all reach lockAll through lockNow.
  const lockAll = slice(app, 'async function lockAll(reason) {', '/** New-passphrase and repeat fields');
  assert.ok(lockAll.indexOf('imageUrls.releaseAll();') < lockAll.indexOf('renderAll();'), 'released before anything is drawn again');
  assert.match(lockAll, /if \(finishCurrentDialog && \(dialogSensitive \|\|/, 'the larger view is a sensitive dialog: any lock closes it');
  // The whole app: released as soon as the page is covered, before any of the ways the lock can end.
  const lockApp = slice(app, 'async function lockApp() {', 'async function lockInPage() {');
  assert.match(lockApp, /emptyRef\(\);[^\n]*\n\s+imageUrls\.releaseAll\(\);/);
  assert.ok(lockApp.indexOf('imageUrls.releaseAll();') < lockApp.indexOf('if (M.changing)'), 'before the first wait of the lock');
  // The master wipe (a lock that could not save, another tab, "change nothing" at start).
  const wipe = slice(app, 'function wipePage() {', 'function blockWindow(mode) {');
  assert.match(wipe, /S\.imgPlain\.clear\(\);\n\s+imageUrls\.releaseAll\(\);/);
  // The idle timer and the hidden window have no path around those.
  assert.match(slice(app, 'function lockNow(reason) {', '/** Takes the text in the editor'), /if \(masterOn\(\)\) return lockApp\(\);\n\s+return lockAll\(reason\);/);
  // The larger view closes on any lock and gives its address back when it ends.
  const dialog = slice(imageSection, 'async function showImageDialog(note, id, from) {', '/**\n   * Lets go of unused images');
  assert.match(dialog, /sensitive: true,/);
  assert.match(dialog, /imageUrls\.end\(slot\);\n\s+imageUrls\.sweep\(\);/);
  // Drawing: each place starts from nothing and sweeps afterwards, so an image no longer shown is released.
  assert.match(slice(app, 'function renderPreview(force = false) {', 'function drawPreview(force) {'), /imageUrls\.begin\('preview'\);[^\n]*\n\s+try \{\n\s+drawPreview\(force\);\n\s+\} finally \{\n\s+imageUrls\.sweep\(\);/);
  assert.match(slice(app, 'function emptyRef() {', '/** Forgets the pane'), /imageUrls\.begin\('ref'\);[^\n]*\n\s+imageUrls\.sweep\(\);/);
  // A locked note has no readable image.
  assert.match(slice(imageSection, 'function openEntry(note, stored) {', '/** The readable entry { id'), /if \(isLocked\(note\)\) return null;/);
});

test('encrypting, decrypting and adding are all-or-nothing across text and images', () => {
  const seal = slice(app, 'async function sealWithNewPassphrase(', 'async function encryptActive()');
  assert.ok(seal.indexOf('const cipher = await vault.seal(keyInfo, text);') < seal.indexOf('const more = extra ? await extra(keyInfo) : undefined;'));
  assert.ok(seal.indexOf('const more = extra ? await extra(keyInfo) : undefined;') < seal.indexOf('commit(keyInfo, cipher, text, more);'), 'a failed image seal throws before the commit');
  const enc = slice(app, 'async function encryptActive() {', 'async function newCredentialsNote() {');
  assert.match(enc, /return \{ from, sealed: await sealImages\(keyInfo, imagesOf\(note\)\) \};/);
  assert.match(enc, /if \(note\.body !== plain \|\| note\.images !== pics\.from\) throw new Error\('changed'\);\n[^\n]*\n\s+note\.cipher = cipher;/, 'nothing is assigned before the check');
  assert.match(enc, /if \(pics\.sealed\.length\) note\.images = pics\.sealed;/);
  const sealFn = slice(imageSection, 'async function sealImages(keyInfo, entries) {', '/**\n   * Opens the images');
  assert.match(sealFn, /if \(text === null\) throw new Error\('image'\);/);
  assert.match(sealFn, /vault\.seal\(keyInfo, text, 'image'\)/);
  assert.match(sealFn, /if \(store\.validateImages\(\[sealed\], true\)\.length !== 1\) throw new Error\('image'\);/);
  const dec = slice(app, 'async function decryptActive() {', 'async function onUnlockSubmit(e) {');
  assert.ok(dec.indexOf('if (pics.includes(null)) {') < dec.indexOf("note.body = S.plain.get(note.id) || '';"), 'an image that is not open stops the step before anything changes');
  const open = slice(imageSection, 'async function openImages(note, keyInfo) {', '/** Why no image can be added');
  assert.match(open, /IM\.openSealed\(await vault\.open\(keyInfo, e\.cipher, 'image'\), e\.id\)/);
  // The image purpose is used for images and nothing else.
  assert.equal([...app.matchAll(/vault\.(seal|open|unlock)\([^\n]*'image'\)/g)].length, 2);
  // Adding: validated like a stored image, limits checked against the state as it is, sealed for an encrypted note.
  const add = slice(imageSection, 'async function addImageFile(file, alt', 'const sizeText =');
  const order = ['IM.fileSizeOk(file.size)', 'await file.arrayBuffer()', 'IM.inspect(bytes)', 'await reencodeImage(bytes, info)', 'IM.validateEntry({ id: IM.newId()', 'await sealImages(key, [entry])', 'IM.addProblem({ count: imagesOf(note).length, used: imageBytesUsed(), size: made.bytes.length })', 'note.images = [...imagesOf(note)', 'replaceRange(place.start'];
  let at = -1;
  for (const step of order) { const i = add.indexOf(step, at + 1); assert.ok(i > at, step); at = i; }
  assert.equal(add.split('if (stale()) return false;').length - 1, 3, 'checked after every wait');
  const re = slice(imageSection, 'async function reencodeImage(bytes, info) {', '/** The reference of a new image');
  const steps = ['createImageBitmap(new Blob([bytes], { type: info.mime }))', 'IM.decodedMatches(info, bitmap.width, bitmap.height)', 'IM.targetSize(bitmap.width, bitmap.height)', 'await encodeBitmap(bitmap, size, info.mime)',
    'canvas.toBlob(resolve, mime, IM.LIMITS.jpegQuality)', 'blob.size > IM.LIMITS.imageBytes', 'IM.checkEncoded(mime, out, size.w, size.h)'];
  at = -1;
  for (const step of steps) { const i = re.indexOf(step, at + 1); assert.ok(i > at, step); at = i; }
  // A PNG that comes out too large is tried once more as JPEG, under the same checks, and never the other way round.
  assert.match(re, /if \(first\.ok \|\| first\.reason !== 'too-big' \|\| info\.mime !== 'image\/png'\) return first;\n\s+const second = await encodeBitmap\(bitmap, size, 'image\/jpeg'\);\n\s+return second\.ok \? \{ \.\.\.second, asJpeg: true \} : second;/);
  assert.equal(re.split('await encodeBitmap(bitmap, size,').length - 1, 2, 'one retry');
  assert.match(re, /if \(!IM\.isMime\(mime\)\) return \{ ok: false, reason: 'encode' \};/);
  assert.match(imageSection, /toast\(made\.asJpeg\n\s+\? `Image added as JPEG /, 'the message says it was stored as JPEG');
  assert.equal(app.split('createImageBitmap(').length - 1, 1, 'decoded at one place, after inspect');
  assert.doesNotMatch(app, /IM\.toBase64\(bytes\)/, 'the offered bytes are never stored');
  assert.match(add, /data: IM\.toBase64\(made\.bytes\)/, 'only the re-encoded ones are');
});

test('nothing of an image is logged, shown in a message or read from the clipboard', () => {
  const logs = [...imageSection.matchAll(/console\.[a-z]+\(([^\n]*)\);/g)].map((m) => m[1]);
  assert.ok(logs.length >= 4);
  for (const l of logs) assert.match(l, /^'[a-z ]+', errName\(err\)$/, l);
  assert.doesNotMatch(imageSection, /console\.(log|info|debug|warn)\(/);
  const toasts = [...imageSection.matchAll(/toast\(([^\n]*)/g)].map((m) => m[1]);
  for (const t of toasts) assert.doesNotMatch(t, /\.data\b|entry\.id|\.id\}|bytes\)|body/, t);
  assert.doesNotMatch(imageSection, /document\.title|location\.|history\./);
  // The clipboard is never read through the Clipboard API: a paste event's own data only.
  assert.doesNotMatch(app, /clipboard\.read\(|clipboard\.readText\(/);
  const paste = slice(app, 'function pastedImageFile(e) {', '/** Pasting a picture adds it');
  assert.match(paste, /const data = e\.clipboardData;/);
  assert.match(paste, /if \(data\.getData\('text\/plain'\)\) return null;/, 'text is pasted as text');
});

test('the commands and listeners: nothing with an optional first parameter is passed bare', () => {
  const cmds = slice(app, 'function commandList() {', '].filter((c) => c.when);');
  assert.ok(cmds.includes("C('Insert', 'Insert image…', () => insertImageCommand(), null, editable),"));
  assert.ok(cmds.includes("C('Note', 'Remove unused images', () => removeUnusedImages(), null, S.notes.some((n) => imagesOf(n).length > 0)),"));
  for (const fn of ['addImageFile', 'insertImageCommand', 'removeUnusedImages', 'showImageDialog', 'dropOnEditor', 'pruneImagesAtStart', 'reportImages', 'sealImages', 'openImages']) {
    assert.doesNotMatch(app, new RegExp(`[,(] ?${fn}\\)`), `${fn} is never handed over as a listener or callback`);
  }
  assert.match(app, /if \(pic\) showImageDialog\(active\(\), pic\.dataset\.image, pic\);/);
  assert.match(app, /if \(pic\) showImageDialog\(noteById\(ref\.id\), pic\.dataset\.image, pic\);/);
  // A script note: a message, never an image.
  assert.match(imageSection, /if \(isScript\(note\)\) return 'Images are for Markdown notes\. This is a script note\.';/);
  // The hex view still takes a dropped file first.
  const drop = slice(app, "window.addEventListener('drop', (e) => {", '    });');
  assert.ok(drop.indexOf('if (hexDrop) {') < drop.indexOf('dropOnEditor(dropped)'));
  assert.ok(drop.indexOf('if (appLocked()) return;') < drop.indexOf('dropOnEditor(dropped)'));
});

test('a plain report takes images from plain notes only; an encrypted one seals them under its own key', () => {
  // The plan decides which notes' images may be read, before the report is built; the images then come from it alone.
  const ctf = slice(app, 'function buildReportCommand() {', '// Build pentest report from this folder');
  assert.match(ctf, /const plan = reportPlan\(inFolder\.filter\(\(n\) => !n\.cipher\)\);/);
  assert.match(ctf, /: \{ title: titleOf\(n\), body: plan\.body\(n\), lang: n\.lang \|\| '', encrypted: false \}\)\);/);
  assert.match(ctf, /const picks = reportImages\(rep\.body, plan\);/);
  const pt = slice(app, 'async function pentestReportDialog() {', '// Secret scanner');
  const plain = slice(pt, 'if (!res.encrypt) {', '// Encrypted: the text is built');
  assert.match(plain, /const plan = reportPlan\(folderNotes\(\)\.filter\(\(n\) => !n\.cipher\)\);\n\s+const rep = build\(plan\);/);
  assert.match(plain, /const picks = reportImages\(rep\.body, plan\);/);
  assert.equal(app.split('reportPlan(').length - 1, 4, 'the function and its three callers');
  assert.ok(plain.indexOf('if (rep.fromEncrypted || !rep.findings)') < plain.indexOf('reportImages('), 'after the check that no encrypted text is in it');
  const enc = pt.slice(pt.indexOf('// Encrypted: the text is built'));
  assert.match(enc, /extra: \(keyInfo\) => \(over \? \[\] : sealImages\(keyInfo, picks\.kept\)\),/);
  assert.match(enc, /if \(!over\) sealed = \{ keyInfo, cipher, plain, images: pics, imagePlain: picks\.kept\.map\(copyImageEntry\) \};/);
  assert.match(enc, /const plan = reportPlan\(folderNotes\(\)\.filter\(\(n\) => !isLocked\(n\)\)\);\n\s+const rep = build\(plan\);/);
  const rep = slice(imageSection, 'function reportImages(body, plan) {', '/** A report\'s text with a closing line');
  assert.match(rep, /const found = \[\.\.\.IM\.refsIn\(body\)\]\.map\(\(id\) => plan\.lookup\.get\(id\)\)\.filter\(Boolean\);\n\s+return IM\.fitCopies\(found, \{ count: 0, used: imageBytesUsed\(\) \}\);/);
  // Each id is resolved from the note whose text mentions it, by the pure module; the page only hands over readable entries.
  const planFn = slice(imageSection, 'function reportPlan(notes) {', '/**\n   * The images a report\'s text shows');
  assert.match(planFn, /IM\.resolveSources\(/);
  assert.match(planFn, /\.map\(\(st\) => openEntry\(n, st\)\)\.filter\(\(e\) => e && IM\.entryBytes\(e\)\)/);
  assert.match(imageSection, /const line = IM\.leftOutLine\(left, lang\);/);
});

test('a linked file gets the text only, and the first image of a linked note says so', () => {
  const fl = read('js', 'core', 'filelink.js');
  assert.doesNotMatch(fl, /images/, 'what goes to a file is built without the images');
  assert.match(imageSection, /toast\('Image added\. This note is linked to a file: the file gets the text only, the pictures stay in CyberPad\.'\);/);
  assert.match(imageSection, /if \(first && platform\.isDesktop && note\.file\) \{/);
});

test('images of an imported backup are re-encoded like an added image, and are not shown before that', () => {
  // A plain note's images: the same inspect -> decode -> canvas -> validate path, one after the other.
  const one = slice(imageSection, 'async function reencodeEntry(entry) {', '/**\n   * The notes of an imported backup');
  const order = ['IM.importedBytes(entry)', 'IM.inspect(bytes)', 'await reencodeImage(bytes, info)', 'IM.validateEntry({ id: entry.id, mime: made.mime', 'IM.entryBytes(fresh)'];
  let at = -1;
  for (const step of order) { const i = one.indexOf(step, at + 1); assert.ok(i > at, step); at = i; }
  assert.doesNotMatch(one, /data: entry\.data/, 'the bytes that came in are never kept');
  const all = slice(imageSection, 'async function reencodeImported(notes, gone) {', '/**\n   * The first unlock of an encrypted note');
  assert.match(all, /let budget = IM\.LIMITS\.importImages;/);
  assert.match(all, /if \(budget <= 0\) \{ failed\+\+; continue; \}/, 'bounded: what is past the limit is left out and counted');
  assert.match(all, /const made = await reencodeEntry\(e\);\n\s+if \(gone\(\)\) return null;\n\s+if \(made\) \{ fresh\.push\(made\); kept\+\+; \} else failed\+\+;/, 'one at a time; a failure drops that image only');
  assert.match(all, /if \(n\.cipher\) \{\n\s+pending \+= list\.length;\n\s+out\.push\(\{ \.\.\.n, imagesPending: true \}\);/, 'an encrypted note is marked instead');
  const imp = slice(app, 'async function importFiles(files) {', '  // ----');
  assert.ok(imp.indexOf('await reencodeImported(all, gone)') < imp.indexOf('store.mergeNotes(S.notes, incoming)'), 're-encoded before the notes join the list');
  assert.match(imp, /if \(checked === null\) return false;/);
  assert.equal(imp.split('store.mergeNotes(').length - 1, 1, 'one way in for a backup\'s notes');
  assert.match(imp, /toast\(`Checking and re-encoding \$\{plural\(pictures, 'picture'\)\} of \$\{file\.name\}…`\);/, 'progress is said');
  assert.match(imp, /const lost = invalid \+ checked\.failed \+ fitted\.dropped;/, 'the summary counts everything that was left out');
  // Until an encrypted note's images are re-encoded, nothing reads them: not the preview, an export, a report or a copy.
  assert.match(slice(imageSection, 'function openEntry(note, stored) {', '/** The readable entry { id'), /if \(note\.imagesPending === true\) return null;/);
  // The first unlock re-encodes and re-seals them, per image all or nothing, and never stops the unlock.
  const re = slice(imageSection, 'async function recheckImages(note, keyInfo, opened) {', '  /** The reference of a new image');
  assert.match(re, /const made = plain \? await reencodeEntry\(plain\) : null;/);
  assert.match(re, /\[done\] = await sealImages\(keyInfo, \[made\]\);/);
  assert.match(re, /if \(done\) \{ sealed\.push\(done\); open\.set\(made\.id, made\); \} else dropped\+\+;/);
  assert.doesNotMatch(re, /note\.images = |delete note\.|S\.imgPlain/, 'it changes nothing itself: the unlock commits');
  const unlock = slice(app, 'async function onUnlockSubmit(e) {', '// ------------------------------------------------------ master passphrase');
  assert.match(unlock, /const checked = note\.imagesPending === true \? await recheckImages\(note, keyInfo, pics\.open\) : null;/);
  assert.ok(unlock.indexOf('await recheckImages(') < unlock.indexOf('if (gen !== M.gen || appLocked() || noteById(note.id) !== note)'), 'before the check that the page is still there');
  assert.match(unlock, /if \(checked && note\.images === checked\.from\) \{[\s\S]*?delete note\.imagesPending;[\s\S]*?persistNow\(\);/);
  assert.match(unlock, /\} else if \(note\.imagesPending === true\) \{/, 'not re-encoded: still marked, still hidden');
  assert.match(slice(app, 'async function decryptActive() {', 'async function onUnlockSubmit(e) {'), /if \(note\.imagesPending === true\) \{ toast\(/);
  // The decrypted images are written to S.imgPlain by: unlock (checked or not), encrypt, a pre-sealed note, adding, a pasted copy.
  assert.equal([...app.matchAll(/S\.imgPlain\.set\(/g)].length, 6);
});

test('a reference pasted into another note brings its picture, and never from an encrypted note into a plain one', () => {
  const paste = slice(app, 'function onEditorPaste(e) {', '// ------------------------------------------------------------ selection toolbar');
  assert.match(paste, /if \(e\.clipboardData\) adoptPastedImages\(active\(\), e\.clipboardData\.getData\('text\/plain'\)\);/);
  assert.ok(paste.indexOf('adoptPastedImages(') < paste.indexOf('if (isScript(active())) return;'));
  const adopt = slice(imageSection, 'function adoptPastedImages(note, text) {', '  /** What an imported backup\'s notes keep');
  assert.match(adopt, /if \(!isEditable\(note\) \|\| isScript\(note\) \|\| typeof text !== 'string' \|\| !text\.includes\(IM\.SCHEME\)\) return;/);
  assert.match(adopt, /const entry = openEntry\(n, stored\);\n\s+if \(!entry \|\| !IM\.entryBytes\(entry\)\) continue;/, 'only from a note that can be read, and only a picture that passes the full check');
  assert.match(adopt, /if \(n\.cipher && !note\.cipher\) \{ refused\.add\(stored\.id\); continue; \}/, 'refused, not asked: the safer choice');
  assert.match(adopt, /IM\.fitCopies\(\[\.\.\.wanted\]\.map\(\(id\) => found\.get\(id\)\)\.filter\(Boolean\), \{ count: imagesOf\(note\)\.length, used: imageBytesUsed\(\), taken: have \}\);/);
  assert.match(adopt, /sealImages\(key, copies\)\.then\(\(sealed\) => \{/, 'sealed first for an encrypted target');
  assert.match(adopt, /if \(gen !== M\.gen \|\| appLocked\(\) \|\| noteById\(note\.id\) !== note \|\| !note\.cipher \|\| S\.keys\.get\(note\.id\) !== key\) return;/);
  assert.doesNotMatch(adopt, /preventDefault/, 'the paste itself is not touched');
  for (const said of ['copied from', 'could not be copied: the limits for images are reached.', 'not copied into this plain note. Encrypt this note first']) assert.ok(adopt.includes(said), said);
});

test('unused images: every run says its count, and a picture another note still mentions is never removed', () => {
  const prune = slice(imageSection, 'function pruneImages(readable) {', '/** Remove unused images:');
  assert.match(prune, /IM\.pruneUnused\(notes\.map\(\(n\) => \(\{ images: imagesOf\(n\), body: readable\(n\), history: n\.history \}\)\)\);/, 'decided over all notes together, by the pure module');
  assert.equal(app.split('IM.dropUnused(').length - 1, 0, 'no note is pruned on its own any more');
  assert.equal(app.split('pruneImages(').length - 1, 3, 'the function, the command and the start');
  const start = slice(imageSection, 'function pruneImagesAtStart() {', '/**\n   * Before a report is built');
  assert.match(start, /const removed = pruneImages\(\(n\) => \(n\.cipher \? null : n\.body\)\);\n\s+if \(!removed\) return;\n\s+persistNow\(\);\n\s+toast\(`\$\{plural\(removed, 'unused image'\)\} removed at start/);
  const cmd = slice(imageSection, 'function removeUnusedImages() {', '/**\n   * At start only');
  assert.match(cmd, /toast\(\(removed \? `\$\{plural\(removed, 'unused image'\)\} removed\.` : 'No unused images\.'\)/);
  // At start it runs once, after the start-up question (nothing is saved before the user has answered).
  const init = app.slice(app.indexOf('  async function init() {'));
  assert.equal(app.split('pruneImagesAtStart()').length - 1, 2);
  assert.ok(init.indexOf('if (!(await askAtStart(started.ask)))') < init.indexOf('pruneImagesAtStart();'));
  assert.ok(init.indexOf('if (M.blocked) return;\n    // After a quarantine attempt') < init.indexOf('pruneImagesAtStart();'));
});

test('load, export and drop: what is said and what is left alone', () => {
  // Images dropped on load: one message, a number, no note named.
  const said = slice(imageSection, 'function saidImagesDropped(n) {', '/** Why no image can be added');
  assert.match(said, /if \(!Number\.isSafeInteger\(n\) \|\| n < 1\) return;/);
  assert.doesNotMatch(said, /titleOf|bodyOf|\.id\b|S\.notes/);
  assert.equal(app.split('saidImagesDropped(').length - 1, 3, 'the function, the load and the unlock of a kept envelope');
  assert.match(app, /saidImagesDropped\(state\.imagesDropped\);/);
  assert.match(app, /saidImagesDropped\(opened\.state\.imagesDropped\);/);
  // Export: a Markdown note goes through images.inlineData, and the dialog's numbers come from the same pass.
  const md = slice(app, 'async function exportNote() {', 'async function exportNoteFile() {');
  assert.match(md, /const pics = isScript\(note\) \? \{ count: 0, added: 0 \} : exportWithImages\(note, bodyOf\(note\)\);/);
  assert.match(md, /text = exportWithImages\(note, text\)\.text;/);
  assert.match(imageSection, /and \$\{sizeText\(plan\.added\)\} larger\./);
  // The source of a script note is never rewritten.
  const script = slice(app, 'async function exportNoteFile() {', '// Printing is the PDF route');
  assert.doesNotMatch(script, /exportWithImages|inlineData|IM\./);
  assert.match(script, /exportOut\('note', `\$\{T\.slugify\(titleOf\(note\)\) \|\| 'note'\}\.\$\{ext\}`, bodyOf\(note\), 'text\/plain;charset=utf-8'\);/);
  assert.match(md, /if \(isScript\(note\)\) \{[\s\S]*?\} else if \(pics\.count\) \{/, 'a script note exported as Markdown keeps its code as it is');
  assert.equal(app.split('exportWithImages(').length - 1, 3);
  // A drop of more files than are taken says so.
  const drop = slice(imageSection, 'async function dropOnEditor(dropped) {', '/**\n   * An image larger');
  assert.match(drop, /if \(dropped\.length > DROP_MAX\) toast\(`Only the first \$\{DROP_MAX\} of the \$\{dropped\.length\} dropped files were taken; the rest were ignored\.`, 'error'\);/);
  assert.match(drop, /for \(const file of dropped\.slice\(0, DROP_MAX\)\) \{/);
  // An image that does not open after its note was read in under another key: the message says what to do.
  assert.match(app, /this happens when the note was read in from a \.cpnote file sealed with another passphrase\)\. Delete \$\{pics\.failed === 1 \? 'its line' : 'their lines'\} and run "Remove unused images"/);
});
