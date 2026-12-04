'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const diff = require('../js/core/diff.js');
const diffview = require('../js/ui/diffview.js');

const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const pkgVersion = JSON.parse(read('package.json')).version;
const htmlRaw = read('index.html');
const html = htmlRaw.replace(/\?v=[0-9.]+"/g, '"');
const app = read('js/app.js');
const diffSrc = read('js/core/diff.js');
const diffViewSrc = read('js/ui/diffview.js');
const domSrc = read('js/ui/dom.js');
const css = read('css/style.css');

function slice(text, from, to) {
  const a = text.indexOf(from);
  assert.ok(a >= 0, `missing start marker: ${from}`);
  const b = text.indexOf(to, a + from.length);
  assert.ok(b > a, `missing end marker: ${to}`);
  return text.slice(a, b);
}

const SAFE_ATTR = /^(class|id|type|role|title|href|target|rel|download|start|tabindex|for|name|value|placeholder|autocomplete|maxlength|hidden|checked|disabled|aria-[a-z-]+|data-[a-z0-9-]+)$/;

/** Minimal strict DOM builder mirroring js/ui/dom.js for testing buildDiffView in Node. */
function createMockH() {
  function makeNode(tag) {
    const attrs = Object.create(null);
    const listeners = Object.create(null);
    const node = {
      tag,
      attrs,
      children: [],
      setAttribute(k, v) {
        if (!SAFE_ATTR.test(k)) throw new Error(`Attribute not allowed: ${k}`);
        attrs[k] = String(v);
      },
      getAttribute(k) { return Object.prototype.hasOwnProperty.call(attrs, k) ? attrs[k] : null; },
      addEventListener(type, fn) { (listeners[type] = listeners[type] || []).push(fn); },
      click() { for (const fn of (listeners.click || [])) fn(); },
      replaceChildren(...items) {
        this.children = [];
        for (const item of items) {
          if (item != null && item !== false) this.children.push(item);
        }
      },
      text() {
        return this.children.map((c) => (typeof c === 'string' ? c : c.text())).join('');
      },
      findAll(pred, out = []) {
        if (pred(this)) out.push(this);
        for (const c of this.children) {
          if (c && typeof c === 'object') c.findAll(pred, out);
        }
        return out;
      },
    };
    return node;
  }

  function append(node, children) {
    for (const c of children) {
      if (c == null || c === false) continue;
      if (Array.isArray(c)) append(node, c);
      else if (typeof c === 'object' && c.tag) node.children.push(c);
      else node.children.push(String(c));
    }
  }

  return function h(tag, attrs, ...children) {
    const node = makeNode(tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (v == null || v === false) continue;
        node.setAttribute(k, v === true ? '' : String(v));
      }
    }
    append(node, children);
    return node;
  };
}

/** Verifies exact reconstruction and line numbering for a non-truncated diff result. */
function assertExactDiff(oldText, newText, res) {
  assert.equal(res.stats.truncated, false);
  const norm = (s) => (s ? s.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n') : []);
  const expOld = norm(oldText);
  const expNew = norm(newText);

  const gotOld = [];
  const gotNew = [];
  let added = 0;
  let removed = 0;
  let unchanged = 0;
  let oldLn = 0;
  let newLn = 0;

  for (const row of res.rows) {
    if (row.kind === 'same') {
      unchanged += 1;
      oldLn += 1;
      newLn += 1;
      assert.equal(row.oldLine, oldLn);
      assert.equal(row.newLine, newLn);
      gotOld.push(row.text);
      gotNew.push(row.text);
    } else if (row.kind === 'del') {
      removed += 1;
      oldLn += 1;
      assert.equal(row.oldLine, oldLn);
      assert.equal(row.newLine, null);
      gotOld.push(row.text);
    } else if (row.kind === 'add') {
      added += 1;
      newLn += 1;
      assert.equal(row.oldLine, null);
      assert.equal(row.newLine, newLn);
      gotNew.push(row.text);
    } else {
      assert.fail(`unexpected row kind: ${row.kind}`);
    }
    if (row.parts) {
      assert.equal(row.parts.map((p) => p.text).join(''), row.text, 'inline parts reconstruct exact line text');
    }
  }

  assert.deepEqual(gotOld, expOld);
  assert.deepEqual(gotNew, expNew);
  assert.equal(res.stats.added, added);
  assert.equal(res.stats.removed, removed);
  assert.equal(res.stats.unchanged, unchanged);
  assert.equal(res.stats.identical, added === 0 && removed === 0);
}

// ---- LIMITS & core diffLines behaviour ------------------------------------

test('LIMITS is frozen with the exact approved constants', () => {
  assert.ok(Object.isFrozen(diff.LIMITS));
  assert.deepEqual(diff.LIMITS, {
    maxLines: 20000,
    maxD: 2500,
    inlineLine: 1000,
    context: 3,
    maxRenderRows: 5000,
  });
});

test('diffLines: empty and identical inputs', () => {
  const empty = diff.diffLines('', '');
  assertExactDiff('', '', empty);
  assert.deepEqual(empty.rows, []);
  assert.deepEqual(empty.hunks, []);
  assert.deepEqual(empty.stats, { added: 0, removed: 0, unchanged: 0, identical: true, truncated: false });

  const same = diff.diffLines('alpha\nbeta\ngamma', 'alpha\nbeta\ngamma');
  assertExactDiff('alpha\nbeta\ngamma', 'alpha\nbeta\ngamma', same);
  assert.equal(same.rows.length, 3);
  assert.deepEqual(same.hunks, []);
  assert.deepEqual(same.stats, { added: 0, removed: 0, unchanged: 3, identical: true, truncated: false });
});

test('diffLines: insert-only and delete-only diffs', () => {
  const insAll = diff.diffLines('', 'one\ntwo');
  assertExactDiff('', 'one\ntwo', insAll);
  assert.deepEqual(insAll.stats, { added: 2, removed: 0, unchanged: 0, identical: false, truncated: false });
  assert.equal(insAll.rows[0].kind, 'add');
  assert.equal(insAll.rows[0].newLine, 1);

  const delAll = diff.diffLines('one\ntwo', '');
  assertExactDiff('one\ntwo', '', delAll);
  assert.deepEqual(delAll.stats, { added: 0, removed: 2, unchanged: 0, identical: false, truncated: false });
  assert.equal(delAll.rows[0].kind, 'del');
  assert.equal(delAll.rows[0].oldLine, 1);

  const insMid = diff.diffLines('a\nd', 'a\nb\nc\nd');
  assertExactDiff('a\nd', 'a\nb\nc\nd', insMid);
  assert.deepEqual(insMid.rows.map((r) => [r.kind, r.oldLine, r.newLine, r.text]), [
    ['same', 1, 1, 'a'],
    ['add', null, 2, 'b'],
    ['add', null, 3, 'c'],
    ['same', 2, 4, 'd'],
  ]);

  const delMid = diff.diffLines('a\nb\nc\nd', 'a\nd');
  assertExactDiff('a\nb\nc\nd', 'a\nd', delMid);
  assert.deepEqual(delMid.rows.map((r) => [r.kind, r.oldLine, r.newLine, r.text]), [
    ['same', 1, 1, 'a'],
    ['del', 2, null, 'b'],
    ['del', 3, null, 'c'],
    ['same', 4, 2, 'd'],
  ]);
});

test('diffLines: mixed edits and multi-change diffs produce shortest exact scripts', () => {
  const oldT = 'header\nkeep1\noldA\nkeep2\noldB\nfooter';
  const newT = 'header\nkeep1\nnewA\nkeep2\nadded\noldB\nfooter';
  const res = diff.diffLines(oldT, newT);
  assertExactDiff(oldT, newT, res);
  assert.equal(res.stats.removed, 1);
  assert.equal(res.stats.added, 2);
  assert.equal(res.stats.unchanged, 5);
});

test('diffLines: normalizes CRLF and CR line endings for comparison', () => {
  const res = diff.diffLines('line1\r\nline2\r\nline3', 'line1\nline2\nline3');
  assert.equal(res.stats.identical, true);
  assert.equal(res.stats.unchanged, 3);
  assert.equal(res.stats.added, 0);
  assert.equal(res.stats.removed, 0);

  const crOnly = diff.diffLines('a\rb\rc', 'a\nb\nd');
  assertExactDiff('a\rb\rc', 'a\nb\nd', crOnly);
  assert.equal(crOnly.stats.unchanged, 2);
  assert.equal(crOnly.stats.removed, 1);
  assert.equal(crOnly.stats.added, 1);
});

test('diffLines: hunks include 3-line context and exact skip counts', () => {
  const lines = Array.from({ length: 30 }, (_, i) => `line ${i + 1}`);
  const edited = [...lines];
  edited[14] = 'line 15 CHANGED'; // index 14 (1-based line 15)
  const res = diff.diffLines(lines.join('\n'), edited.join('\n'));
  assertExactDiff(lines.join('\n'), edited.join('\n'), res);

  // Leading skip: lines 1..11 (11 lines); context: 12,13,14; del 15, add 15; context: 16,17,18; trailing skip: 19..30 (12 lines).
  assert.equal(res.hunks[0].kind, 'skip');
  assert.equal(res.hunks[0].count, 11);
  assert.equal(res.hunks[res.hunks.length - 1].kind, 'skip');
  assert.equal(res.hunks[res.hunks.length - 1].count, 12);

  const sameInHunks = res.hunks.filter((r) => r.kind === 'same').length;
  const skippedInHunks = res.hunks.filter((r) => r.kind === 'skip').reduce((s, r) => s + r.count, 0);
  assert.equal(sameInHunks, 6);
  assert.equal(sameInHunks + skippedInHunks, res.stats.unchanged);

  // Two distant hunks produce a middle skip separator.
  const edited2 = [...lines];
  edited2[0] = 'FIRST CHANGED';
  edited2[29] = 'LAST CHANGED';
  const res2 = diff.diffLines(lines.join('\n'), edited2.join('\n'));
  const skips = res2.hunks.filter((r) => r.kind === 'skip');
  assert.equal(skips.length, 1);
  assert.equal(skips[0].count, 22); // 30 - 2 changed - 3 after first - 3 before last = 22
});

test('diffLines: inline word-level highlight on paired del/add lines and inlineLine cutoff', () => {
  const res = diff.diffLines('Hello world, version 1!', 'Hello CyberPad, version 2!');
  assertExactDiff('Hello world, version 1!', 'Hello CyberPad, version 2!', res);
  const delRow = res.rows.find((r) => r.kind === 'del');
  const addRow = res.rows.find((r) => r.kind === 'add');
  assert.ok(Array.isArray(delRow.parts));
  assert.ok(Array.isArray(addRow.parts));
  assert.deepEqual(delRow.parts, [
    { text: 'Hello ', changed: false },
    { text: 'world', changed: true },
    { text: ', version ', changed: false },
    { text: '1', changed: true },
    { text: '!', changed: false },
  ]);
  assert.deepEqual(addRow.parts, [
    { text: 'Hello ', changed: false },
    { text: 'CyberPad', changed: true },
    { text: ', version ', changed: false },
    { text: '2', changed: true },
    { text: '!', changed: false },
  ]);

  // Exactly LIMITS.inlineLine (1000) chars: still gets inline parts.
  const pad = 'a'.repeat(994);
  const atLimit = diff.diffLines(`${pad} alpha`, `${pad} bravo`);
  assert.equal(atLimit.rows[0].text.length, 1000);
  assert.ok(Array.isArray(atLimit.rows[0].parts));
  assert.ok(Array.isArray(atLimit.rows[1].parts));

  // Over LIMITS.inlineLine (1001 chars): inline parts skipped cleanly (null).
  const overPad = 'a'.repeat(995);
  const overLimit = diff.diffLines(`${overPad} alpha`, `${overPad} bravo`);
  assert.equal(overLimit.rows[0].text.length, 1001);
  assert.equal(overLimit.rows[0].parts, null);
  assert.equal(overLimit.rows[1].parts, null);
});

test('diffLines: hostile/huge inputs stay fast (< 200 ms) and fall back deterministically', () => {
  // 1) Exceeds maxLines (25,000 + 25,000 completely different lines).
  const aHuge = Array.from({ length: 25000 }, (_, i) => `old_${i}`).join('\n');
  const bHuge = Array.from({ length: 25000 }, (_, i) => `new_${i}`).join('\n');
  const t0 = performance.now();
  const rHuge = diff.diffLines(aHuge, bHuge);
  const msHuge = performance.now() - t0;
  assert.ok(msHuge < 200, `maxLines fallback took ${msHuge.toFixed(1)} ms`);
  assert.equal(rHuge.stats.truncated, true);
  assert.equal(rHuge.stats.removed, 25000);
  assert.equal(rHuge.stats.added, 25000);
  assert.ok(rHuge.rows.length <= 2000, 'bounded row slice prevents OOM');

  // 2) Exceeds maxD (2,000 + 2,000 distinct lines -> edit distance 4,000 > 2,500).
  const aD = Array.from({ length: 2000 }, (_, i) => `x_${i}`).join('\n');
  const bD = Array.from({ length: 2000 }, (_, i) => `y_${i}`).join('\n');
  const t1 = performance.now();
  const rD = diff.diffLines(aD, bD);
  const msD = performance.now() - t1;
  assert.ok(msD < 200, `maxD fallback took ${msD.toFixed(1)} ms`);
  assert.equal(rD.stats.truncated, true);
  assert.equal(rD.stats.removed, 2000);
  assert.equal(rD.stats.added, 2000);

  // 3) Localized 1-line edit inside a 25,000-line file: fast O(N) prefix/suffix path, exact diff!
  const big = Array.from({ length: 25000 }, (_, i) => `same line ${i}`);
  const bigEdited = [...big];
  bigEdited[12500] = 'edited middle line';
  const t2 = performance.now();
  const rMid = diff.diffLines(big.join('\n'), bigEdited.join('\n'));
  const msMid = performance.now() - t2;
  assert.ok(msMid < 200, `localized edit in 25k lines took ${msMid.toFixed(1)} ms`);
  assert.equal(rMid.stats.truncated, false);
  assert.equal(rMid.stats.removed, 1);
  assert.equal(rMid.stats.added, 1);
  assert.equal(rMid.stats.unchanged, 24999);
  assert.equal(rMid.hunks[0].kind, 'skip');
  assert.equal(rMid.hunks[0].count, 12497);

  // 4) Hostile punctuation lines right at inlineLine cap (1000 chars each, no ReDoS / DP explosion).
  const p1 = '.,;:!?/\\|-'.repeat(100);
  const p2 = '-|\\/?!:;,.'.repeat(100);
  const t3 = performance.now();
  const rInline = diff.diffLines(p1, p2);
  const msInline = performance.now() - t3;
  assert.ok(msInline < 200, `hostile inline diff took ${msInline.toFixed(1)} ms`);
  assertExactDiff(p1, p2, rInline);
});

test('diffLines: non-string inputs and hostile options never throw and never mutate arguments', () => {
  const opts = Object.freeze({ context: -5, maxLines: 'bad', maxD: NaN, inlineLine: Infinity });
  for (const bad of [null, undefined, 0, 42, {}, [], true, Symbol('x')]) {
    const r = diff.diffLines(bad, 'hello', opts);
    assert.equal(r.stats.added, 1);
    assert.equal(r.stats.removed, 0);
    const r2 = diff.diffLines('hello', bad, opts);
    assert.equal(r2.stats.removed, 1);
    assert.equal(r2.stats.added, 0);
  }
  const bothBad = diff.diffLines(null, undefined, null);
  assert.equal(bothBad.stats.identical, true);
  assert.deepEqual(bothBad.rows, []);
});

// ---- UI component: js/ui/diffview.js --------------------------------------

test('buildDiffView: renders safely with h(), toggles Changes only / Full text, supports Swap, and caps DOM rows', () => {
  const h = createMockH();
  const lines = Array.from({ length: 15 }, (_, i) => `row ${i + 1}`);
  const edited = [...lines];
  edited[7] = 'row 8 <script>alert(1)</script>';
  const res = diff.diffLines(lines.join('\n'), edited.join('\n'));

  let swapped = 0;
  const view = diffview.buildDiffView(res, {
    h,
    leftLabel: 'Before',
    rightLabel: 'After',
    onSwap: () => { swapped += 1; },
  });

  assert.equal(view.getAttribute('role'), 'region');
  assert.match(view.getAttribute('aria-label'), /Before.*After/);

  const badges = view.findAll((n) => (n.getAttribute('class') || '').includes('diff-badge'));
  assert.deepEqual(badges.map((b) => b.text()), ['+1', '-1']);

  // Default mode when there are changes: Changes only (hunks, with skip rows).
  const modeBtns = view.findAll((n) => n.tag === 'button' && (n.getAttribute('class') || '').includes('diff-mode'));
  assert.equal(modeBtns.length, 2);
  assert.equal(modeBtns[0].getAttribute('aria-pressed'), 'true');
  assert.equal(modeBtns[1].getAttribute('aria-pressed'), 'false');
  assert.ok(view.findAll((n) => (n.getAttribute('class') || '').includes('diff-skip')).length === 2);

  // Word-level spans rendered for inline parts; HTML payload stays literal text.
  const wordAdds = view.findAll((n) => n.getAttribute('class') === 'diff-word-add');
  assert.ok(wordAdds.length >= 1);
  assert.ok(wordAdds.some((w) => w.text().includes('<script>alert(1)</script>')));

  // Switch to Full text: skip rows disappear, all 16 rows appear.
  modeBtns[1].click();
  assert.equal(modeBtns[0].getAttribute('aria-pressed'), 'false');
  assert.equal(modeBtns[1].getAttribute('aria-pressed'), 'true');
  assert.equal(view.findAll((n) => (n.getAttribute('class') || '').includes('diff-skip')).length, 0);
  assert.equal(view.findAll((n) => (n.getAttribute('class') || '').includes('diff-row')).length, 16);

  // Swap button present and wired.
  const swapBtns = view.findAll((n) => (n.getAttribute('class') || '').includes('diff-swap'));
  assert.equal(swapBtns.length, 1);
  swapBtns[0].click();
  assert.equal(swapped, 1);

  // Without onSwap, Swap button is omitted; identical diff defaults to Full text and shows Identical badge.
  const sameView = diffview.buildDiffView(diff.diffLines('x\ny', 'x\ny'), { h, leftLabel: 'A', rightLabel: 'B' });
  assert.equal(sameView.findAll((n) => (n.getAttribute('class') || '').includes('diff-swap')).length, 0);
  const sameBadges = sameView.findAll((n) => (n.getAttribute('class') || '').includes('diff-badge'));
  assert.deepEqual(sameBadges.map((b) => b.text()), ['Identical']);
  const sameModes = sameView.findAll((n) => n.tag === 'button' && (n.getAttribute('class') || '').includes('diff-mode'));
  assert.equal(sameModes[0].getAttribute('aria-pressed'), 'false');
  assert.equal(sameModes[1].getAttribute('aria-pressed'), 'true');

  // Row rendering cap: > 5000 rows caps DOM rows at 5000 + 1 notice row.
  const bigRows = Array.from({ length: 6000 }, (_, i) => ({ kind: 'add', oldLine: null, newLine: i + 1, text: `r${i}`, parts: null }));
  const cappedView = diffview.buildDiffView({
    rows: bigRows,
    hunks: bigRows,
    stats: { added: 6000, removed: 0, unchanged: 0, identical: false, truncated: false },
  }, { h });
  const domRows = cappedView.findAll((n) => (n.getAttribute('class') || '').includes('diff-row'));
  assert.equal(domRows.length, diff.LIMITS.maxRenderRows + 1);
  assert.ok(domRows[domRows.length - 1].getAttribute('class').includes('diff-cap'));
});

// ---- Static / security invariants -----------------------------------------

test('security: diff.js is pure zero-DOM and diffview.js has zero innerHTML or inline styles', () => {
  const forbidden = /\b(innerHTML|outerHTML|insertAdjacentHTML|document\.write|DOMParser|eval|Function)\b/;
  assert.doesNotMatch(diffSrc, forbidden);
  assert.doesNotMatch(diffViewSrc, forbidden);
  assert.doesNotMatch(diffSrc, /\b(document|window|localStorage|sessionStorage|console\.|new\s+RegExp)\b/);
  assert.doesNotMatch(diffViewSrc, /\.style\b|setAttribute\s*\(\s*['"]style['"]|['"]style['"]\s*:/);
  assert.doesNotMatch(diffViewSrc, /\b(localStorage|sessionStorage|console\.|new\s+RegExp)\b/);
  assert.ok(domSrc.includes('const SAFE_ATTR = /^(class|id|type|role|title|href|target|rel|download|start|tabindex|for|name|value|placeholder|autocomplete|maxlength|hidden|checked|disabled|aria-[a-z-]+|data-[a-z0-9-]+)$/;'), 'SAFE_ATTR unchanged');
});

test('index.html loads diff.js and diffview.js once in the right order with matching ?v= tags', () => {
  assert.equal(htmlRaw.split(`<script src="js/core/diff.js?v=${pkgVersion}"></script>`).length - 1, 1);
  assert.equal(htmlRaw.split(`<script src="js/ui/diffview.js?v=${pkgVersion}"></script>`).length - 1, 1);
  const iDiff = html.indexOf('<script src="js/core/diff.js"></script>');
  const iDom = html.indexOf('<script src="js/ui/dom.js"></script>');
  const iView = html.indexOf('<script src="js/ui/diffview.js"></script>');
  const iApp = html.indexOf('<script src="js/app.js"></script>');
  assert.ok(iDiff > 0 && iDom > iDiff && iView > iDom && iApp > iView, 'script load order');
});

test('app.js integration: palette command, sensitive dialogs, lock checks, and no locked-note exposure', () => {
  // 1) Palette command in View, wrapped in arrow function, gated on editable + another readable note.
  const cmds = slice(app, 'function commandList() {', '].filter((c) => c.when);');
  assert.ok(cmds.includes("C('View', 'Compare two notes…', () => compareNotesDialog(), null, editable && S.notes.some((n) => n.id !== note.id && isEditable(n))),"));
  assert.doesNotMatch(app, /[,(] ?compareNotesDialog\)/, 'never passed bare');

  // 2) Version history: Compare button + sensitive diff modal + lock checks before restore.
  const hist = slice(app, 'async function showHistory() {', '/** Picks another readable');
  assert.ok(hist.includes("class: 'chip history-compare'"));
  assert.ok(hist.includes("label: 'Compare', value: 'compare'"));
  assert.ok(hist.includes('diffview.buildDiffView(diff.diffLines(snap.body, currentBody)'));
  assert.equal((hist.match(/sensitive:\s*true/g) || []).length, 2, 'both history and compare modals are sensitive');
  assert.match(hist, /if \(gen !== M\.gen \|\| lgen !== lockGen \|\| appLocked\(\) \|\| active\(\) !== note \|\| !isEditable\(note\) \|\| note\.cipher\) return;/);

  // 3) Compare two notes: filters out locked notes via isEditable & bodyOf, uses RP.pickable, sensitive: true, checks lock state.
  const cmp = slice(app, 'function compareNotesDialog() {', '/** The version where it always shows');
  assert.ok(cmp.includes('RP.pickable('));
  assert.ok(cmp.includes('isEditable(n) && typeof bodyOf(n) === \'string\''));
  assert.ok(cmp.includes('sensitive: true'));
  assert.ok(cmp.includes('onSwap:'));
  assert.match(cmp, /if \(appLocked\(\) \|\| gen !== M\.gen \|\| lgen !== lockGen\) return;/);
  assert.doesNotMatch(cmp, /S\.keys|vault\.|passphrase/i, 'never touches keys or decrypts');

  // 4) Linked file changed on disk: View diff offered only when readable & not .cpnote, uses existing platform.readFile, sensitive: true.
  const linked = slice(app, 'async function viewLinkedFileDiff(id, linkId) {', '// ---- opening');
  assert.ok(linked.includes('platform.readFile(linkId)'));
  assert.ok(linked.includes("note.file.format === 'cpnote'"));
  assert.ok(linked.includes("leftLabel: 'Current in CyberPad'"));
  assert.ok(linked.includes("rightLabel: 'File on disk'"));
  assert.ok(linked.includes('sensitive: true'));
  assert.ok(linked.includes('useFileVersion(id, linkId)'));
  assert.match(linked, /if \(gen !== M\.gen \|\| lgen !== lockGen \|\| appLocked\(\) \|\| !linkedTo\(id, linkId\)\) return;/);

  const fileUi = slice(app, 'function renderFileUi() {', '/** Runs a file bar action');
  assert.ok(fileUi.includes("const canDiff = isEditable(note) && !note.cipher && note.file.format !== 'cpnote';"));
  assert.ok(fileUi.includes("if (canDiff) barButtons.push(act('View diff', () => viewLinkedFileDiff(id, linkId)));"));
});

test('css/style.css defines theme-aware diff styles with no @import or url()', () => {
  assert.ok(css.includes('.diff-view'));
  assert.ok(css.includes('.diff-scroll'));
  assert.ok(css.includes('.diff-add'));
  assert.ok(css.includes('.diff-del'));
  assert.ok(css.includes('.diff-word-add'));
  assert.ok(css.includes('.diff-word-del'));
  assert.doesNotMatch(css, /@import\b/i);
  assert.doesNotMatch(css, /url\(/i);
});
