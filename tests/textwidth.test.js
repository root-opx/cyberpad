'use strict';
// Static checks for the adjustable text width and the ruler: the page's script, stylesheet and markup are read as
// text. What the pure helpers do is tested in store.test.js.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const store = require('../js/core/store.js');

const root = path.join(__dirname, '..');
const app = fs.readFileSync(path.join(root, 'js', 'app.js'), 'utf8');
const css = fs.readFileSync(path.join(root, 'css', 'style.css'), 'utf8');
// The version tag on script and stylesheet addresses (see tests/asset-version.test.js) is left out here.
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8').replace(/\?v=[0-9.]+"/g, '"');
const readme = fs.readFileSync(path.join(root, 'README.md'), 'utf8');

/** The source of one top-level function of app.js, from its declaration to the next blank line. */
function fn(name) {
  const start = app.indexOf(`\n  function ${name}(`);
  assert.ok(start >= 0, `${name} exists`);
  const end = app.indexOf('\n  }\n', start);
  assert.ok(end > start, `${name} ends`);
  return app.slice(start, end + 5);
}

/** The declarations of the one rule with exactly this selector. */
function rule(selector) {
  const at = css.indexOf(`\n${selector} {`);
  assert.ok(at >= 0, `${selector} rule exists`);
  return css.slice(at, css.indexOf('}', at) + 1);
}

test('the two palette commands are in Settings and are never passed bare', () => {
  assert.ok(app.includes("C('Settings', `Text width: ${store.textWidthLabel(S.settings.textWidth)} (change)`, () => cycleTextWidth()),"));
  assert.ok(app.includes("C('Settings', S.settings.ruler ? 'Hide the ruler' : 'Show the ruler', () => toggleRuler()),"));
  for (const name of ['cycleTextWidth', 'toggleRuler', 'cancelRulerDrag', 'commitTextWidth', 'applyTextWidth', 'syncRuler', 'refreshEditorLayout', 'endRulerDrag']) {
    assert.doesNotMatch(app, new RegExp(`,\\s*${name}\\s*[,)]`), `${name} is never a bare callback`);
  }
});

test('--text-w is set in one place, on the root element, from a value the store has just validated', () => {
  assert.equal(app.split("'--text-w'").length - 1, 1, 'one mention of the property in the script');
  assert.equal(app.split('--text-w').length - 1, 3, 'the other two mentions are the comments that explain it');
  const body = fn('applyTextWidth');
  assert.match(body, /^\n  function applyTextWidth\(value\) \{\n    const v = store\.validTextWidth\(value\);\n/);
  assert.ok(body.includes("document.documentElement.style.setProperty('--text-w', full ? TEXT_W_FULL_CSS : `${v}ch`);"));
  assert.ok(body.includes('const full = v === store.TEXT_WIDTH_FULL;'));
  assert.equal((body.match(/\bvalue\b/g) || []).length, 2, 'the raw value is used once: to validate it');
  assert.match(app, /\n  const TEXT_W_FULL_CSS = '9999ch';/);
  // No style attribute is written from script for it, and nothing removes or rewrites it elsewhere.
  assert.doesNotMatch(app, /setAttribute\(\s*'style'/);
  assert.doesNotMatch(app, /cssText/);
  assert.doesNotMatch(app, /removeProperty\('--text-w'\)/);
});

test('every width the page can produce goes through the store: drag, keys, palette, double-click', () => {
  assert.match(fn('commitTextWidth'), /const v = store\.validTextWidth\(value\);/);
  const at = fn('rulerWidthAt');
  assert.ok(at.includes('return store.TEXT_WIDTH_FULL;'));
  assert.ok(at.includes('return store.clampTextWidth('));
  const step = fn('rulerKeyStep');
  assert.equal(step.split('return ').length - 1, 4);
  assert.equal(step.split('return store.clampTextWidth(').length - 1, 2);
  assert.ok(step.includes('return store.TEXT_WIDTH_FULL;'));
  assert.ok(step.includes('if (delta > 0) return current;'));
  assert.ok(fn('cycleTextWidth').includes('commitTextWidth(store.nextTextWidth(S.settings.textWidth));'));
  assert.ok(app.includes('commitTextWidth(store.TEXT_WIDTH_DEFAULT);'));
  // The setting itself is written in one function only.
  assert.equal(app.split('S.settings.textWidth = ').length - 1, 1);
  assert.ok(fn('commitTextWidth').includes('S.settings.textWidth = v;'));
});

test('the drag uses pointer capture, lays out once per frame, saves once at its end and cancels cleanly', () => {
  const wire = fn('wireRuler');
  for (const line of [
    "hd.addEventListener('pointerdown', onRulerPointerDown);",
    "hd.addEventListener('pointermove', onRulerPointerMove);",
    "hd.addEventListener('pointerup', onRulerPointerUp);",
    "hd.addEventListener('pointercancel', () => cancelRulerDrag());",
    "hd.addEventListener('lostpointercapture', () => cancelRulerDrag());",
    "window.addEventListener('blur', () => cancelRulerDrag());",
    "window.addEventListener('resize', () => cancelRulerDrag());",
    "hd.addEventListener('keydown', onRulerKeydown);",
  ]) assert.ok(wire.includes(line), line);
  assert.match(wire, /if \(!rul\.drag \|\| e\.key !== 'Escape'\) return;[\s\S]*cancelRulerDrag\(\);/);
  assert.doesNotMatch(wire, /'(mousedown|mousemove|mouseup|touchstart|touchmove)'/);
  assert.ok(fn('onRulerPointerDown').includes('hd.setPointerCapture(e.pointerId);'));
  assert.ok(fn('endRulerDrag').includes('if (hd.hasPointerCapture(d.id)) hd.releasePointerCapture(d.id);'));
  // A move only remembers the position and asks for one frame; it measures nothing and saves nothing.
  const move = fn('onRulerPointerMove');
  assert.ok(move.includes('if (!rul.raf) rul.raf = requestAnimationFrame(rulerFrame);'));
  assert.doesNotMatch(move, /getBoundingClientRect|getComputedStyle|saveSettings|schedulePersist|commitTextWidth|applyTextWidth|querySelector/);
  const frame = fn('rulerFrame');
  assert.ok(frame.includes('rul.raf = 0;'));
  assert.doesNotMatch(frame, /saveSettings|schedulePersist|commitTextWidth|S\.settings\.textWidth =/);
  // The geometry is read when the drag starts, not while it runs.
  assert.equal(app.split('rulerGeometry()').length - 1, 3, 'declared once, called by pointerdown and by a key press');
  // The save: once, on pointerup. Cancelling restores the saved width and does not save.
  assert.ok(fn('onRulerPointerUp').includes('commitTextWidth(v);'));
  const cancel = fn('cancelRulerDrag');
  assert.ok(cancel.includes('applyTextWidth(S.settings.textWidth)'));
  assert.doesNotMatch(cancel, /saveSettings|schedulePersist|commitTextWidth/);
});

test('the ruler does nothing while the app is locked, and is not shown then', () => {
  for (const name of ['onRulerPointerDown', 'onRulerPointerMove', 'rulerFrame', 'onRulerPointerUp', 'onRulerKeydown', 'refreshEditorLayout']) {
    assert.match(fn(name), /appLocked\(\)/, name);
  }
  assert.ok(fn('wireRuler').includes("hd.addEventListener('dblclick', () => { if (!appLocked()) {"));
  assert.ok(fn('syncRuler').includes('const show = S.settings.ruler === true && !appLocked() && !els.editor.hidden;'));
});

test('after a width change everything that depends on the editor\'s padding is refreshed', () => {
  const refresh = fn('refreshEditorLayout');
  for (const call of ['hideSeltools();', 'if (S.slash.open) renderSlash();', 'if (g.on) drawGutter();', 'hlRefresh();', 'scheduleBracket();']) assert.ok(refresh.includes(call), call);
  // The gutter's measuring copy is rebuilt when the editor's width or side padding changed.
  assert.ok(fn('gutterKey').includes('cs.paddingLeft, cs.paddingRight'));
  assert.ok(fn('applySettings').includes('if (rulerChanged || widthChanged) refreshEditorLayout();'));
  assert.ok(fn('renderEditor').includes('syncRuler();'));
});

test('the stylesheet has no fixed 74ch or 72ch left: only the custom property\'s default', () => {
  assert.equal(css.split('74ch').length - 1, 1);
  assert.match(css, /\n {2}--text-w: 74ch;\n/);
  assert.equal(css.split('72ch').length - 1, 0);
  assert.equal(css.split('--text-w:').length - 1, 1, 'defined once; script overrides it on the root element');
  assert.equal(store.TEXT_WIDTH_DEFAULT, 74);
});

test('default layout: the editor\'s padding and the preview\'s width are the same expressions as before, through the property', () => {
  const pane = rule('.pane-editor');
  assert.ok(pane.includes('--ed-pad-l: max(1.5rem, calc((100% - var(--text-w)) / 2));'));
  assert.ok(pane.includes('--ed-pad-r: max(1.5rem, calc((100% - var(--text-w)) / 2));'));
  assert.ok(rule('#editor').includes('padding: 1.5rem var(--ed-pad-r) 40vh var(--ed-pad-l);'));
  assert.ok(rule('.preview').includes('max-width: calc(var(--text-w) - 2ch);'));
  assert.ok(rule('.backlinks').includes('max-width: calc(var(--text-w) - 2ch);'));
  // The fixed paddings of the other layouts, each stated once, on the pane.
  assert.ok(css.includes('\n.workspace[data-view="split"] .pane-editor { --ed-pad-l: 1.5rem; --ed-pad-r: 1.5rem; --ed-centred: 0; }'));
  assert.ok(css.includes('\n.workspace .pane-editor.is-script { --ed-pad-l: 1.5rem; --ed-pad-r: 1.5rem; --ed-centred: 0; }'));
  assert.ok(css.includes('\n.workspace .pane-editor.has-gutter { --ed-pad-l: 0.5rem; --ed-pad-r: 1.5rem; --ed-centred: 0; }'));
  assert.ok(css.indexOf('.workspace[data-view="split"] .pane-editor {') < css.indexOf('.workspace .pane-editor.is-script {'));
  assert.ok(css.indexOf('.workspace .pane-editor.is-script {') < css.indexOf('.workspace .pane-editor.has-gutter {'));
  assert.ok(css.includes('  .workspace .pane-editor, .workspace[data-view="split"] .pane-editor, .workspace .pane-editor.is-script { --ed-pad-l: 1rem; --ed-pad-r: 1rem; --ed-centred: 0; }\n  .workspace .pane-editor.has-gutter { --ed-pad-l: 0.5rem; --ed-pad-r: 1rem; }\n  #editor { padding-block: 1rem 30vh; }'));
  // The editor's side padding is written nowhere else: no rule sets it on the editor directly.
  assert.equal(css.split('padding-inline').length - 1, 0);
  for (const m of css.matchAll(/\n[^\n{}]*#editor[^\n{}]*\{([^}]*)\}/g)) {
    const decl = m[1].replace('padding: 1.5rem var(--ed-pad-r) 40vh var(--ed-pad-l);', '').replace('padding-block: 1rem 30vh;', '');
    assert.doesNotMatch(decl, /padding/, m[0].trim().slice(0, 60));
  }
});

test('the ruler uses the editor\'s padding, draws its ticks with a background in ch, and hides where it should', () => {
  const ruler = rule('.ruler');
  assert.ok(ruler.includes('display: none;'));
  assert.ok(ruler.includes('padding: 0 var(--ed-pad-r) 0 var(--ed-pad-l);'));
  assert.ok(ruler.includes('font-size: var(--fs-editor);'), 'the same font size as the editor, so 1ch is one character');
  assert.ok(css.includes('\n.pane-editor.has-ruler .ruler { display: block; }'));
  const scale = rule('.ruler-scale');
  assert.match(scale, /repeating-linear-gradient\(90deg, var\(--dim\) 0 1px, transparent 1px 20ch\)/);
  assert.match(scale, /repeating-linear-gradient\(90deg, var\(--dim\) 0 1px, transparent 1px 10ch\)/);
  const handle = rule('.ruler-handle');
  assert.ok(handle.includes('left: calc(var(--ed-pad-l) + min(var(--text-w), 100% - var(--ed-pad-l) - var(--ed-pad-r)));'));
  assert.ok(handle.includes('min-width: 24px;') && handle.includes('min-height: 24px;'), 'a 24 by 24 pixel hit area');
  assert.ok(handle.includes('touch-action: none;'));
  assert.ok(handle.includes('transition: none;'));
  assert.match(css, /\n\.ruler-handle:focus-visible \{ outline: 2px solid var\(--cool\);/);
  assert.match(rule('.pane-editor'), /--ruler-h: 1\.5rem;/, '1.5rem is 24px at the default font size');
  // Zen mode, the phone layout and print.
  assert.ok(css.includes('\n.app.zen .pane-editor.has-ruler .ruler { display: none; }'));
  assert.ok(css.includes('\n.app.zen .pane-editor.has-ruler #editor { height: 100%; margin-top: 0; }'));
  const phone = css.slice(css.indexOf('  #editor { padding-block: 1rem 30vh; }'));
  assert.ok(phone.startsWith('  #editor { padding-block: 1rem 30vh; }\n  /* No ruler at this width (the editor takes back its strip). */\n  .pane-editor.has-ruler .ruler { display: none; }\n  .pane-editor.has-ruler #editor { height: 100%; margin-top: 0; }\n  .pane-editor.has-ruler .hl, .pane-editor.has-ruler .gutter { top: 0; }\n'));
  const print = css.slice(css.indexOf('@media print {'));
  assert.match(print, /\.hl, \.ruler, dialog \{ display: none !important; \}/);
  // Tokens only, and no animated width.
  const block = css.slice(css.indexOf('/* ---------- ruler'), css.indexOf('/* ---------- find bar'));
  assert.doesNotMatch(block, /#[0-9a-fA-F]{3,8}\b|rgb\(|hsl\(/);
  assert.doesNotMatch(block, /transition: (?!none)|animation/);
  assert.doesNotMatch(css, /transition[^;]*(padding|max-width|--text-w)/);
});

test('the ruler\'s markup is static: a decorative scale, a measuring probe and one slider handle', () => {
  const start = html.indexOf('<div class="ruler" id="ruler" hidden>');
  assert.ok(start > html.indexOf('id="gutter-mirror"') && start < html.indexOf('id="lockscreen"'), 'inside the editor pane');
  const block = html.slice(start, html.indexOf('<div class="lockscreen"'));
  assert.match(block, /<div class="ruler-handle" id="ruler-handle" role="slider" tabindex="0" aria-label="Text width" aria-orientation="horizontal" aria-valuemin="60" aria-valuemax="240" aria-valuenow="74" aria-valuetext="74 characters" title="[^"<>]*"><\/div>/);
  // The scale (numbers and measuring probe) is decorative and hidden from assistive technology as a whole.
  assert.match(block, /<div class="ruler-scale" aria-hidden="true"><span class="ruler-nums">[ 0-9]+<\/span><span class="ruler-probe" id="ruler-probe"><\/span><\/div>/);
  for (const id of ['ruler', 'ruler-handle', 'ruler-probe']) assert.equal(html.split(`id="${id}"`).length - 1, 1, id);
  assert.equal(String(store.TEXT_WIDTH_MIN), '60');
  assert.equal(String(store.TEXT_WIDTH_MAX), '240');
  // The numbers: every 20 characters, each one starting at its own column of the one line of text.
  const nums = /<span class="ruler-nums">([ 0-9]+)<\/span>/.exec(block)[1];
  const found = [...nums.matchAll(/\d+/g)];
  assert.ok(found.length >= 12, 'at least up to 240');
  found.forEach((m, i) => {
    assert.equal(Number(m[0]), (i + 1) * 20);
    assert.equal(m.index, Number(m[0]), `${m[0]} starts at column ${m[0]}`);
  });
  // One element per tick does not exist: the block has a fixed, small number of elements.
  assert.equal((block.match(/<(div|span)\b/g) || []).length, 5);
  // The handle's value attributes are the only ones script changes, with fixed words and validated numbers.
  const apply = app.slice(app.indexOf('\n  function applyTextWidth('), app.indexOf('\n  function syncRuler('));
  assert.ok(apply.includes("els.rulerHandle.setAttribute('aria-valuenow', String(full ? store.TEXT_WIDTH_MAX : v));"));
  assert.ok(apply.includes("els.rulerHandle.setAttribute('aria-valuetext', full ? 'Full width' : `${v} characters`);"));
  assert.doesNotMatch(app, /innerHTML|insertAdjacentHTML/);
});

test('the README describes the setting, the ruler and their manual checks, and adds no shortcut', () => {
  assert.ok(readme.includes('**Text width: Normal (change)**'));
  assert.ok(readme.includes('**Show the ruler**'));
  assert.ok(readme.includes('Normal (74), Wide (100), Extra wide (130) and Full width'));
  assert.ok(readme.includes('**Custom (N characters)**'));
  assert.ok(readme.includes('- Text width and ruler:'));
});

test('the ruler markup starts hidden, and only the script shows it', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  // An older cached stylesheet or script next to the new page must not leave a bare, unstyled ruler on screen.
  assert.match(html, /<div class="ruler" id="ruler" hidden>/);
  assert.match(app, /els\.ruler\.hidden = !show;/);
});
