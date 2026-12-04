'use strict';
// "Export note as PDF": a ==highlight== stays a highlight on paper.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const css = fs.readFileSync(path.join(__dirname, '..', 'css', 'style.css'), 'utf8');

test('a highlight prints as a highlight: fixed paper colours, kept when background graphics are off', () => {
  const print = css.slice(css.indexOf('@media print {'), css.indexOf('/* ---------- CTF dialogs ---------- */'));
  const m = /\n {2}\.preview mark \{([^}]*)\}/.exec(print);
  assert.ok(m, 'print rule for mark');
  assert.equal(m[1].trim(), 'background: #fff3a3; color: #111; -webkit-print-color-adjust: exact; print-color-adjust: exact;');
  assert.equal(print.split('.preview mark').length - 1, 1, 'one rule');
  assert.doesNotMatch(m[1], /border|underline|var\(/, 'no underline, and no theme colour');
  // On screen the rule is unchanged.
  assert.ok(css.includes('.preview mark { background: color-mix(in srgb, var(--warn) 30%, transparent); color: var(--ink); }'));
});

test('the print @page rule suppresses the browser URL footer while keeping margins and page numbers', () => {
  const print = css.slice(css.indexOf('@media print {'), css.indexOf('/* ---------- CTF dialogs ---------- */'));
  assert.match(print, /color-scheme:\s*light;/, 'dark screen themes do not paint dark @page margins');
  const pageStart = print.indexOf('@page {');
  assert.ok(pageStart !== -1, '@page rule present');
  const pageBlock = print.slice(pageStart, print.indexOf('\n  }\n', pageStart) + 5);
  assert.match(pageBlock, /margin:\s*18mm;/);
  assert.match(pageBlock, /@bottom-left\s*\{\s*content:\s*"";\s*\}/);
  assert.match(pageBlock, /@bottom-right\s*\{[^}]*counter\(page\)[^}]*counter\(pages\)/);
});
