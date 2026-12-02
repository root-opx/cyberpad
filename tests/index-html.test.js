'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

// The version tag on script and stylesheet addresses (see tests/asset-version.test.js) is left out here.
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8').replace(/\?v=[0-9.]+"/g, '"');

test('the early theme script is loaded before the stylesheet', () => {
  const script = html.indexOf('<script src="js/early-theme.js"></script>');
  const sheet = html.indexOf('<link rel="stylesheet" href="css/style.css">');
  assert.ok(script >= 0, 'early-theme script tag present');
  assert.ok(sheet >= 0, 'stylesheet link present');
  assert.ok(script < sheet, 'script before stylesheet');
  assert.ok(script < html.indexOf('</head>'), 'script is in <head>');
});

test('the Content-Security-Policy is exactly the approved one', () => {
  const m = /<meta http-equiv="Content-Security-Policy" content="([^"]*)">/.exec(html);
  assert.ok(m, 'CSP meta present');
  assert.equal(m[1], "default-src 'none'; script-src 'self'; style-src 'self'; img-src data: blob:; font-src 'self'; connect-src 'none'; media-src 'none'; object-src 'none'; frame-src 'none'; worker-src 'none'; base-uri 'none'; form-action 'none'");
});

test('no inline script and no style attribute anywhere', () => {
  const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];
  assert.ok(scripts.length > 0);
  for (const [, attrs, body] of scripts) {
    assert.match(attrs, /\bsrc="[^"]+"/, 'every script is external');
    assert.equal(body.trim(), '', 'script has no body');
  }
  assert.doesNotMatch(html, /\sstyle\s*=/i);
  assert.doesNotMatch(html, /<style\b/i);
  assert.doesNotMatch(html, /\son[a-z]+\s*=/i, 'no inline event handlers');
});

test('the import file picker accepts every importable extension, and the drop hint matches', () => {
  const store = require('../js/core/store.js');
  const m = /<input type="file" id="file-input" accept="([^"]*)" hidden>/.exec(html);
  assert.ok(m, 'file input present');
  const accepted = m[1].split(',');
  for (const ext of store.IMPORT_EXTENSIONS) assert.ok(accepted.includes(`.${ext}`), `.${ext} is accepted`);
  assert.equal(accepted.length, store.IMPORT_EXTENSIONS.length, 'nothing extra is accepted');
  assert.ok(!accepted.includes('.cpnote'));
  assert.ok(html.includes('<p>Drop a text, code or backup .json file to import it, or a picture on the editor to add it to the note</p>'));
});

test('highlight.js loads after codeedit.js, and the colouring layer is hidden from assistive technology', () => {
  assert.ok(html.indexOf('js/core/codeedit.js') < html.indexOf('js/core/highlight.js'));
  assert.ok(html.indexOf('js/core/highlight.js') < html.indexOf('js/app.js'));
  assert.match(html, /<pre class="hl" id="hl" aria-hidden="true" inert><\/pre>/);
});

test('ctf.js is loaded once, after highlight.js and before app.js', () => {
  assert.equal(html.split('js/core/ctf.js').length - 1, 1);
  assert.ok(html.indexOf('js/core/highlight.js') < html.indexOf('js/core/ctf.js'));
  assert.ok(html.indexOf('js/core/ctf.js') < html.indexOf('js/app.js'));
});

test('the copy and cut listeners never receive noteSensitiveCopy directly (an Event would count as force)', () => {
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const lines = app.split('\n').filter((l) => /addEventListener\(\s*'(copy|cut)'/.test(l));
  assert.ok(lines.length >= 2, 'copy and cut listeners present');
  for (const l of lines) assert.ok(!/,\s*noteSensitiveCopy\s*\)/.test(l), l.trim());
  assert.match(app, /force !== true/, 'only a literal true forces the clipboard clear');
});

test('pentest.js is loaded once, after cvss.js (which it uses) and before app.js', () => {
  assert.equal(html.split('<script src="js/core/pentest.js"></script>').length - 1, 1);
  assert.equal(html.split('js/core/pentest.js').length - 1, 1);
  assert.ok(html.indexOf('js/core/cvss.js') < html.indexOf('js/core/pentest.js'));
  assert.ok(html.indexOf('js/core/pentest.js') < html.indexOf('js/app.js'));
});

test('the pentest report command is wrapped in an arrow function and the DOM allow-list is unchanged', () => {
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  assert.ok(app.includes("C('Security', 'Build pentest report from this folder…', () => pentestReportDialog(),"));
  const dom = fs.readFileSync(path.join(__dirname, '..', 'js', 'ui', 'dom.js'), 'utf8');
  assert.ok(dom.includes('const SAFE_ATTR = /^(class|id|type|role|title|href|target|rel|download|start|tabindex|for|name|value|placeholder|autocomplete|maxlength|hidden|checked|disabled|aria-[a-z-]+|data-[a-z0-9-]+)$/;'));
});

test('images: the only change to the policy is blob: for images, and images.js is loaded once before store.js (which uses it)', () => {
  const m = /<meta http-equiv="Content-Security-Policy" content="([^"]*)">/.exec(html);
  const parts = m[1].split('; ');
  assert.deepEqual(parts, [
    "default-src 'none'", "script-src 'self'", "style-src 'self'", "img-src data: blob:", "font-src 'self'", "connect-src 'none'",
    "media-src 'none'", "object-src 'none'", "frame-src 'none'", "worker-src 'none'", "base-uri 'none'", "form-action 'none'",
  ]);
  // Images come from two places only: a data: address (the page icon in <head>, the one use of it) and a blob:
  // address the page makes itself. Not from the page's own origin ('self'): nothing loads an image file.
  const img = parts.find((d) => d.startsWith('img-src '));
  assert.equal(img, 'img-src data: blob:');
  assert.equal((html.match(/<link rel="icon" href="data:image\/svg\+xml,/g) || []).length, 1, 'the icon is the data: image');
  assert.equal((html.match(/data:/g) || []).length, 2, 'data: appears in the policy and in the icon, nowhere else');
  const css = fs.readFileSync(path.join(__dirname, '..', 'css', 'style.css'), 'utf8');
  assert.doesNotMatch(css, /url\(/i, 'the stylesheet loads no image');
  // blob: is allowed for images and for nothing else; no directive allows a network address, inline code or eval.
  assert.equal(m[1].split('blob:').length - 1, 1);
  assert.doesNotMatch(m[1], /https?:|\*|unsafe-inline|unsafe-eval|wasm|filesystem:/);
  assert.equal((html.match(/http-equiv="Content-Security-Policy"/g) || []).length, 1);
  assert.equal(html.split('<script src="js/core/images.js"></script>').length - 1, 1);
  assert.equal(html.split('js/core/images.js').length - 1, 1);
  assert.ok(html.indexOf('js/core/images.js') < html.indexOf('js/core/store.js'));
  assert.ok(html.indexOf('js/core/vault.js') < html.indexOf('js/core/images.js'));
  assert.ok(html.indexOf('js/core/images.js') < html.indexOf('js/ui/render.js'));
  assert.ok(html.indexOf('js/core/images.js') < html.indexOf('js/app.js'));
  // The page itself has no picture, canvas or media element: every <img> is made by the renderer from a stored image.
  assert.doesNotMatch(html, /<(img|canvas|picture|video|audio|object|embed|iframe)\b/i);
});

test('savequeue.js is loaded once, after vault.js and store.js and before app.js', () => {
  assert.equal(html.split('<script src="js/core/savequeue.js"></script>').length - 1, 1);
  assert.ok(html.indexOf('js/core/vault.js') < html.indexOf('js/core/savequeue.js'));
  assert.ok(html.indexOf('js/core/store.js') < html.indexOf('js/core/savequeue.js'));
  assert.ok(html.indexOf('js/core/savequeue.js') < html.indexOf('js/app.js'));
});

test('the master unlock screen is static, hidden at first, outside the app shell, and has one passphrase field', () => {
  const start = html.indexOf('<div id="master-lock"');
  assert.ok(start > html.indexOf('</footer>'), 'after the app shell');
  assert.ok(start < html.indexOf('<div id="boot"'));
  const screen = html.slice(start, html.indexOf('<div id="boot"'));
  assert.match(screen, /^<div id="master-lock" class="masterlock" role="dialog" aria-modal="true" aria-labelledby="master-title" hidden>/);
  for (const id of ['master-form', 'master-title', 'master-intro', 'master-notice', 'master-field', 'master-pass', 'master-error', 'master-unlock', 'master-retry', 'master-hint', 'master-version']) {
    assert.equal(screen.split(`id="${id}"`).length - 1, 1, id);
    assert.equal(html.split(`id="${id}"`).length - 1, 1, `${id} is unique in the page`);
  }
  assert.match(screen, /<h2 id="master-title">CyberPad<\/h2>/);
  assert.match(screen, /<input id="master-pass" type="password" autocomplete="current-password" maxlength="1024">/);
  assert.equal((screen.match(/<input\b/g) || []).length, 1);
  assert.equal((screen.match(/<button\b/g) || []).length, 2);
  assert.match(screen, /<p class="muted master-hint" id="master-hint">A forgotten master passphrase cannot be recovered\.<\/p>/);
  // The elements the page fills are empty in the markup: nothing is shown before the code decides what applies.
  assert.match(screen, /<p class="muted" id="master-intro"><\/p>/);
  assert.match(screen, /<p class="master-notice" id="master-notice" role="alert" hidden><\/p>/);
  assert.match(screen, /<p class="form-error" id="master-error" role="alert"><\/p>/);
  // The version line too: it is the page's own version, never anything of the state.
  assert.match(screen, /<p class="muted master-version" id="master-version"><\/p>/);
  assert.match(html, /<span class="st st-vault" id="st-vault" title="[^"<>]*" hidden>Vault on<\/span>/);
});

test('master.js is loaded once, after vault.js, store.js and savequeue.js, and before app.js', () => {
  assert.equal(html.split('<script src="js/core/master.js"></script>').length - 1, 1);
  for (const dep of ['js/core/vault.js', 'js/core/store.js', 'js/core/savequeue.js']) assert.ok(html.indexOf(dep) < html.indexOf('js/core/master.js'), dep);
  assert.ok(html.indexOf('js/core/master.js') < html.indexOf('js/app.js'));
});
