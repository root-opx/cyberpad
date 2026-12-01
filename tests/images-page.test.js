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
  const dialog = slice(imageSection, 'async function showImageDialog(note, id, from) {', '/**\n   * Remove unused images');
  assert.match(dialog, /sensitive: true,/);
  assert.match(dialog, /imageUrls\.end\(slot\);\n\s+imageUrls\.sweep\(\);/);
  // Drawing: each place starts from nothing and sweeps afterwards, so an image no longer shown is released.
  assert.match(slice(app, 'function renderPreview(force = false) {', 'function drawPreview(force) {'), /imageUrls\.begin\('preview'\);[^\n]*\n\s+try \{\n\s+drawPreview\(force\);\n\s+\} finally \{\n\s+imageUrls\.sweep\(\);/);
  assert.match(slice(app, 'function emptyRef() {', '/** Forgets the pane'), /imageUrls\.begin\('ref'\);[^\n]*\n\s+imageUrls\.sweep\(\);/);
  // S.imgPlain is written only by: unlock, encrypt, a note sealed before it existed, adding an image.
  assert.equal(lines(/S\.imgPlain\.set\(/g), 4);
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
  const steps = ['createImageBitmap(new Blob([bytes], { type: info.mime }))', 'IM.decodedMatches(info, bitmap.width, bitmap.height)', 'IM.targetSize(bitmap.width, bitmap.height)', 'canvas.toBlob(resolve, info.mime, IM.LIMITS.jpegQuality)', 'blob.size > IM.LIMITS.imageBytes', 'IM.checkEncoded(info.mime, out, size.w, size.h)'];
  at = -1;
  for (const step of steps) { const i = re.indexOf(step, at + 1); assert.ok(i > at, step); at = i; }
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
  const ctf = slice(app, 'function buildReportCommand() {', '// Build pentest report from this folder');
  assert.match(ctf, /reportImages\(rep\.body, S\.notes\.filter\(\(n\) => n\.folder === folder && !n\.cipher\)\);/);
  const pt = slice(app, 'async function pentestReportDialog() {', '// Secret scanner');
  const plain = slice(pt, 'if (!res.encrypt) {', '// Encrypted: the text is built');
  assert.match(plain, /reportImages\(rep\.body, S\.notes\.filter\(\(n\) => n\.folder === folder && !isScript\(n\) && !n\.cipher\)\);/);
  assert.ok(plain.indexOf('if (rep.fromEncrypted || !rep.findings)') < plain.indexOf('reportImages('), 'after the check that no encrypted text is in it');
  const enc = pt.slice(pt.indexOf('// Encrypted: the text is built'));
  assert.match(enc, /extra: \(keyInfo\) => \(over \? \[\] : sealImages\(keyInfo, picks\.kept\)\),/);
  assert.match(enc, /if \(!over\) sealed = \{ keyInfo, cipher, plain, images: pics, imagePlain: picks\.kept\.map\(copyImageEntry\) \};/);
  const rep = slice(imageSection, 'function reportImages(body, sources) {', '/** A report\'s text with a closing line');
  assert.match(rep, /IM\.fitCopies\(\[\.\.\.ids\]\.map\(\(id\) => found\.get\(id\)\)\.filter\(Boolean\), \{ count: 0, used: imageBytesUsed\(\) \}\);/);
  assert.match(imageSection, /const line = IM\.leftOutLine\(left, lang\);/);
});

test('a linked file gets the text only, and the first image of a linked note says so', () => {
  const fl = read('js', 'core', 'filelink.js');
  assert.doesNotMatch(fl, /images/, 'what goes to a file is built without the images');
  assert.match(imageSection, /toast\('Image added\. This note is linked to a file: the file gets the text only, the pictures stay in CyberPad\.'\);/);
  assert.match(imageSection, /if \(first && platform\.isDesktop && note\.file\) \{/);
});
