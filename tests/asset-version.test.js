'use strict';
// Every script and stylesheet address in index.html carries the version (`?v=1.2.0`). A browser that kept files of
// an older version then asks for the new ones, instead of mixing an old stylesheet or script with the new page.
// The version is the one in package.json and in the three desktop projects: these tests keep them together.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const version = JSON.parse(read('package.json')).version;
const html = read('index.html');

test('the version is three numbers', () => {
  assert.match(version, /^\d{1,4}\.\d{1,4}\.\d{1,4}$/);
});

test('every script and stylesheet address has this version, and nothing else has a query', () => {
  const scripts = [...html.matchAll(/<script\b[^>]*>/g)].map((m) => m[0]);
  const sheets = [...html.matchAll(/<link\b[^>]*rel="stylesheet"[^>]*>/g)].map((m) => m[0]);
  assert.ok(scripts.length >= 20, 'the page loads its scripts from files');
  assert.equal(sheets.length, 1);
  for (const tag of scripts) {
    assert.match(tag, new RegExp(`^<script src="js/[A-Za-z0-9_./-]+\\.js\\?v=${version.replace(/\./g, '\\.')}">$`), tag);
  }
  assert.equal(sheets[0], `<link rel="stylesheet" href="css/style.css?v=${version}">`);
  // The tag is only on those addresses: no other query string in the page.
  assert.equal(html.split('?v=').length - 1, scripts.length + sheets.length);
});

test('each tagged address is a file that exists', () => {
  for (const m of html.matchAll(/(?:src|href)="((?:js|css)\/[^"?]+)\?v=/g)) {
    assert.ok(fs.existsSync(path.join(root, m[1])), m[1]);
  }
});

test('the desktop projects carry the same version', () => {
  for (const p of [
    'desktop/CyberPad.Desktop/CyberPad.Desktop.csproj',
    'desktop/CyberPad.Setup/CyberPad.Setup.csproj',
    'desktop/CyberPad.Uninstall/CyberPad.Uninstall.csproj',
  ]) {
    assert.ok(read(p).includes(`<Version>${version}</Version>`), p);
  }
  for (const p of ['desktop/CyberPad.Setup/app.manifest', 'desktop/CyberPad.Uninstall/app.manifest']) {
    assert.ok(read(p).includes(`assemblyIdentity version="${version}.0"`), p);
  }
});
