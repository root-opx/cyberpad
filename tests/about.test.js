'use strict';
// The version shown in the app and "Check for updates" (a link, never a request).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const about = require('../js/core/about.js');

const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const app = read('js/app.js');
const html = read('index.html');
const version = JSON.parse(read('package.json')).version;

function jsFiles(dir = 'js') {
  const out = [];
  for (const e of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
    const p = `${dir}/${e.name}`;
    if (e.isDirectory()) out.push(...jsFiles(p));
    else if (e.name.endsWith('.js')) out.push(p);
  }
  return out;
}

test('the version comes from the app script address, as three numbers', () => {
  assert.equal(about.versionFromSrc('js/app.js?v=1.2.0'), '1.2.0');
  assert.equal(about.versionFromSrc('https://cyberpad.example/js/app.js?v=10.0.9999'), '10.0.9999');
  assert.equal(about.versionFromSrc('file:///C:/somewhere/wwwroot/js/app.js?v=0.0.0'), '0.0.0');
});

test('anything else is no version at all', () => {
  const bad = [
    undefined, null, 0, {}, [], '', 'js/app.js', 'js/app.js?v=', 'js/app.js?v=1.2', 'js/app.js?v=1.2.0.0', 'js/app.js?v=1.2.x',
    'js/app.js?v=1.2.0 ', 'js/app.js?v= 1.2.0', 'js/app.js?v=1.2.0#x', 'js/app.js?v=1.2.0&v=9.9.9', 'js/app.js?v=1.2.0?v=1.2.0',
    'js/app.js?x=1&v=1.2.0', 'js/app.js?v=12345.0.0', 'js/app.js?v=1.2.-3', 'js/app.js?v=١.٢.٣', 'js/app.js?v=1.2.0\n',
    'js/other.js?v=1.2.0', 'xjs/app.js?v=1.2.0', 'app.js?v=1.2.0', '?v=1.2.0', 'js/app.js?v=<b>1.2.0</b>',
    `${'a/'.repeat(200)}js/app.js?v=1.2.0`,
  ];
  for (const src of bad) assert.equal(about.versionFromSrc(src), null, JSON.stringify(String(src).slice(0, 40)));
  for (const v of [undefined, null, 120, '1.2', '1.2.0.0', 'v1.2.0', '1.2.0-beta', '__proto__', '1.2.00000']) assert.equal(about.validVersion(v), null, String(v));
  assert.equal(about.validVersion('1.2.0'), '1.2.0');
});

test('the page really carries its version: index.html, package.json and the parser agree', () => {
  const m = /<script src="(js\/app\.js\?v=[^"]*)"><\/script>/.exec(html);
  assert.ok(m, 'app.js script tag found');
  assert.equal(about.versionFromSrc(m[1]), version);
  assert.match(app, /const APP_VERSION = about\.versionFromSrc\(document\.currentScript \? document\.currentScript\.getAttribute\('src'\) : null\);/);
  assert.match(html, /<script src="js\/core\/about\.js\?v=[0-9.]+"><\/script>/);
  assert.ok(html.indexOf('js/core/about.js') < html.indexOf('js/app.js'));
});

test('the labels: v1.2.0, or unknown, never the raw value', () => {
  assert.equal(about.versionLabel('1.2.0'), 'v1.2.0');
  for (const v of [null, undefined, '', '<img>', '1.2']) assert.equal(about.versionLabel(v), 'version unknown');
});

test('About: one line in a browser and when the desktop host agrees; both versions when they differ', () => {
  assert.deepEqual(about.versionLines('1.2.0', null, false), ['CyberPad 1.2.0']);
  assert.deepEqual(about.versionLines(null, null, false), ['CyberPad (version unknown)']);
  assert.deepEqual(about.versionLines('1.2.0', '9.9.9', false), ['CyberPad 1.2.0'], 'a browser has no host version');
  assert.deepEqual(about.versionLines('1.2.0', '1.2.0', true), ['CyberPad 1.2.0']);
  const mixed = about.versionLines('1.2.0', '1.1.0', true);
  assert.equal(mixed.length, 3);
  assert.equal(mixed[1], 'Desktop app: 1.1.0. Page inside it: 1.2.0.');
  assert.match(mixed[2], /mixed install/);
  // A host version that is not three numbers is never shown as it came.
  const odd = about.versionLines('1.2.0', '<script>alert(1)</script>', true);
  assert.equal(odd[1], 'Desktop app: unknown. Page inside it: 1.2.0.');
  assert.ok(!odd.join('\n').includes('<'));
  assert.equal(about.versionLines(null, null, true)[1], 'Desktop app: unknown. Page inside it: unknown.');
});

test('the version shows in the status bar (a button for About) and on the unlock screen, both empty in the markup', () => {
  assert.match(html, /<span class="st" id="st-clock"><\/span>\n\s+<button type="button" class="st st-version" id="st-version" title="About CyberPad" hidden><\/button>\n\s+<\/footer>/);
  assert.match(html, /<p class="muted master-version" id="master-version"><\/p>/);
  const show = app.slice(app.indexOf('function showVersion() {'), app.indexOf('async function showAbout() {'));
  assert.match(show, /els\.stVersion\.textContent = about\.versionLabel\(APP_VERSION\);/);
  assert.match(show, /els\.masterVersion\.textContent = `CyberPad \$\{about\.versionLabel\(APP_VERSION\)\}`;/);
  assert.doesNotMatch(show, /S\./, 'nothing of the state');
  // Shown before the notes are read, so the unlock screen has it.
  const init = app.slice(app.indexOf('async function init() {'));
  assert.ok(init.indexOf('showVersion();') > 0 && init.indexOf('showVersion();') < init.indexOf('await load();'));
  assert.match(app, /els\.stVersion\.addEventListener\('click', \(\) => \{ showAbout\(\); \}\);/);
});

test('About is in the browser version too, and neither command is passed bare', () => {
  assert.ok(app.includes("C('View', 'About CyberPad', () => showAbout()),"));
  assert.ok(app.includes("C('View', 'Check for updates…', () => checkForUpdates()),"));
  assert.doesNotMatch(app, /,\s*(showAbout|checkForUpdates)\s*[,)]/);
  const dlg = app.slice(app.indexOf('async function showAbout() {'), app.indexOf('function showShortcuts() {'));
  assert.match(dlg, /about\.versionLines\(APP_VERSION, S\.host\.version, platform\.isDesktop\)/);
  assert.match(dlg, /\{ label: 'Check for updates…', value: 'updates' \}/);
});

test('Check for updates is one ordinary link to a fixed address', () => {
  assert.equal(about.RELEASES_URL, 'https://github.com/root-opx/cyberpad/releases/latest');
  const dlg = app.slice(app.indexOf('function checkForUpdates() {'), app.indexOf('function showShortcuts() {'));
  assert.match(dlg, /h\('a', \{ class: 'update-link', href: about\.RELEASES_URL, target: '_blank', rel: 'noopener noreferrer' \}, 'Open the releases page'\)/);
  assert.match(dlg, /Installed version: \$\{about\.validVersion\(APP_VERSION\) \|\| 'unknown'\}\./);
  assert.match(dlg, /CyberPad makes no network request of its own and does not read the answer\./);
  // The address is written once in the whole page code, and the page builds no other web address of its own.
  let holders = 0;
  for (const f of jsFiles()) holders += read(f).split('github.com/root-opx').length - 1;
  assert.equal(holders, 1, 'the releases address is written once, in about.js');
  assert.equal(app.split('RELEASES_URL').length - 1, 2, 'used as the link href and shown as text, nowhere else');
  assert.doesNotMatch(app, /https?:\/\//, 'app.js holds no web address');
  assert.doesNotMatch(html, /https?:\/\/(?!www\.w3\.org\/2000\/svg)/, 'neither does the page');
});

test('no script makes a network request: no fetch, XMLHttpRequest, beacon, socket, event source or window.open', () => {
  const files = jsFiles();
  assert.ok(files.length >= 25);
  for (const f of files) {
    const src = read(f);
    assert.doesNotMatch(src, /\bfetch\s*\(|XMLHttpRequest|sendBeacon|\bWebSocket\b|\bEventSource\b|window\.open\s*\(|\bimportScripts\b|navigator\.serviceWorker/, f);
  }
});
