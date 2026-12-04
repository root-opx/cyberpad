'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const nav = require('../js/core/nav.js');

const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const pkgVersion = JSON.parse(read('package.json')).version;
const htmlRaw = read('index.html');
const html = htmlRaw.replace(/\?v=[0-9.]+"/g, '"');
const app = read('js/app.js');
const navSrc = read('js/core/nav.js');
const css = read('css/style.css');

function slice(text, from, to) {
  const a = text.indexOf(from);
  assert.ok(a >= 0, `missing start marker: ${from}`);
  const b = text.indexOf(to, a + from.length);
  assert.ok(b > a, `missing end marker: ${to}`);
  return text.slice(a, b);
}

// ---- wikiTrigger ----------------------------------------------------------

test('wikiTrigger: basic trigger and query text', () => {
  assert.deepEqual(nav.wikiTrigger('[[', 2), { start: 0, end: 2, query: '', hasClosing: false, keepAlias: false });
  assert.deepEqual(nav.wikiTrigger('See [[Ideas', 11), { start: 4, end: 11, query: 'Ideas', hasClosing: false, keepAlias: false });
  assert.deepEqual(nav.wikiTrigger('Line 1\nSee [[My Note', 20), { start: 11, end: 20, query: 'My Note', hasClosing: false, keepAlias: false });
  assert.deepEqual(nav.wikiTrigger('foo [[a]] and [[b', 17), { start: 14, end: 17, query: 'b', hasClosing: false, keepAlias: false });
});

test('wikiTrigger: detects existing closing ]], middle-of-link carets, and |alias]] without swallowing later links', () => {
  assert.deepEqual(nav.wikiTrigger('[[]]', 2), { start: 0, end: 4, query: '', hasClosing: true, keepAlias: false });
  assert.deepEqual(nav.wikiTrigger('See [[Ide]] more', 9), { start: 4, end: 11, query: 'Ide', hasClosing: true, keepAlias: false });
  assert.deepEqual(nav.wikiTrigger('[[Ide]]]', 5), { start: 0, end: 7, query: 'Ide', hasClosing: true, keepAlias: false });
  // Only one ] after caret is NOT a full closing ]].
  assert.deepEqual(nav.wikiTrigger('[[Ide]', 5), { start: 0, end: 5, query: 'Ide', hasClosing: false, keepAlias: false });

  // Caret in the middle of an existing [[Ideas]] extends end past ]].
  const midDoc = 'See [[Ideas]] now';
  const mid = nav.wikiTrigger(midDoc, 8); // See [[Id¦eas]] now
  assert.deepEqual(mid, { start: 4, end: 13, query: 'Id', hasClosing: true, keepAlias: false });
  const midRep = nav.wikiReplacement(mid, 'Identity');
  assert.deepEqual(midRep, { start: 4, end: 13, text: '[[Identity]]', caret: 16 });
  assert.equal(midDoc.slice(0, midRep.start) + midRep.text + midDoc.slice(midRep.end), 'See [[Identity]] now');

  // Caret before |alias]] preserves |alias]] and places caret right before |.
  const aliasDoc = 'See [[Ideas|display label]] now';
  const aliasMid = nav.wikiTrigger(aliasDoc, 8); // See [[Id¦eas|display label]]
  assert.deepEqual(aliasMid, { start: 4, end: 11, query: 'Id', hasClosing: true, keepAlias: true });
  const aliasRep = nav.wikiReplacement(aliasMid, 'Identity');
  assert.deepEqual(aliasRep, { start: 4, end: 11, text: '[[Identity', caret: 14 });
  assert.equal(aliasDoc.slice(0, aliasRep.start) + aliasRep.text + aliasDoc.slice(aliasRep.end), 'See [[Identity|display label]] now');

  // Caret right before | in [[Id|alias]].
  const beforePipe = nav.wikiTrigger('[[Id|alias]]', 4);
  assert.deepEqual(beforePipe, { start: 0, end: 4, query: 'Id', hasClosing: true, keepAlias: true });
  const pipeRep = nav.wikiReplacement(beforePipe, 'Target');
  assert.deepEqual(pipeRep, { start: 0, end: 4, text: '[[Target', caret: 8 });
  assert.equal('[[Id|alias]]'.slice(0, pipeRep.start) + pipeRep.text + '[[Id|alias]]'.slice(pipeRep.end), '[[Target|alias]]');

  // Unclosed | without ]] does not set keepAlias.
  assert.deepEqual(nav.wikiTrigger('[[Id|broken', 4), { start: 0, end: 4, query: 'Id', hasClosing: false, keepAlias: false });

  // Later [[Other]] on the same line must NOT be swallowed when typing a new [[Id ahead of it.
  assert.deepEqual(nav.wikiTrigger('[[Id text [[Other]]', 4), { start: 0, end: 4, query: 'Id', hasClosing: false, keepAlias: false });
});

test('wikiTrigger: rejects inside inline code and fenced code blocks, including mixed fences', () => {
  assert.equal(nav.wikiTrigger('`[[foo`', 6), null);
  assert.equal(nav.wikiTrigger('`[[foo', 6), null);
  assert.equal(nav.wikiTrigger('```\n[[foo\n```', 9), null);
  assert.equal(nav.wikiTrigger('~~~\n[[foo\n~~~', 9), null);
  // Mixed code fences: ~~~ inside ``` block does not close it; closing ``` closes it cleanly.
  const mixed1 = '```\n~~~\n```\n[[foo';
  assert.deepEqual(nav.wikiTrigger(mixed1, mixed1.length), { start: 12, end: 17, query: 'foo', hasClosing: false, keepAlias: false });
  const mixed2 = '~~~\n```\n~~~\n[[foo';
  assert.deepEqual(nav.wikiTrigger(mixed2, mixed2.length), { start: 12, end: 17, query: 'foo', hasClosing: false, keepAlias: false });
  // Longer fence (````) is not closed by shorter ```.
  const nestedFence = '````\n```\n[[foo\n````';
  assert.equal(nav.wikiTrigger(nestedFence, 14), null);
  // Single-line triple-backtick inline span does not open a fenced block.
  const inlineTriple = '```code```\n[[foo';
  assert.deepEqual(nav.wikiTrigger(inlineTriple, inlineTriple.length), { start: 11, end: 16, query: 'foo', hasClosing: false, keepAlias: false });
  // Escaped backtick does not open inline code.
  assert.deepEqual(nav.wikiTrigger('\\` [[foo', 8), { start: 3, end: 8, query: 'foo', hasClosing: false, keepAlias: false });
  // Outside a closed inline code span on the same line: allowed.
  assert.deepEqual(nav.wikiTrigger('`code` [[foo', 12), { start: 7, end: 12, query: 'foo', hasClosing: false, keepAlias: false });
  // Explicit boolean overrides work too.
  assert.equal(nav.wikiTrigger('[[foo', 5, { inCode: true }), null);
  assert.deepEqual(nav.wikiTrigger('`[[foo', 6, { inCode: false }), { start: 1, end: 6, query: 'foo', hasClosing: false, keepAlias: false });
});

test('wikiTrigger: stays fast on 100,000-character notes', () => {
  const big = 'plain line of markdown text with some words\n'.repeat(2300) + 'See [[Id';
  assert.ok(big.length > 100000);
  const t0 = performance.now();
  for (let i = 0; i < 20; i += 1) {
    const res = nav.wikiTrigger(big, big.length, true);
    assert.ok(res && res.query === 'Id');
  }
  const elapsed = performance.now() - t0;
  assert.ok(elapsed < 200, `20 calls on 100k-char note took ${elapsed.toFixed(1)} ms`);
});

test('wikiTrigger: rejects inside inline and block math when math is enabled, allows when math is off', () => {
  assert.equal(nav.wikiTrigger('$x + [[foo$', 10), null);
  assert.equal(nav.wikiTrigger('$x + [[foo$', 10, true), null);
  assert.equal(nav.wikiTrigger('$$\n[[foo\n$$', 8, true), null);
  assert.equal(nav.wikiTrigger('$$ [[foo', 8, true), null);
  // Math switched off (boolean false or { math: false } or { inMath: false }).
  assert.deepEqual(nav.wikiTrigger('$x + [[foo$', 10, false), { start: 5, end: 10, query: 'foo', hasClosing: false, keepAlias: false });
  assert.deepEqual(nav.wikiTrigger('$x + [[foo$', 10, { math: false }), { start: 5, end: 10, query: 'foo', hasClosing: false, keepAlias: false });
  assert.deepEqual(nav.wikiTrigger('$x + [[foo$', 10, { inMath: false }), { start: 5, end: 10, query: 'foo', hasClosing: false, keepAlias: false });
  assert.equal(nav.wikiTrigger('[[foo', 5, { inMath: true }), null);
  // Outside closed inline math: allowed.
  assert.deepEqual(nav.wikiTrigger('$x$ [[foo', 9, true), { start: 4, end: 9, query: 'foo', hasClosing: false, keepAlias: false });
});

test('wikiTrigger: rejects pipe, line breaks, brackets, >80 chars, escaped \\[[, and [[[', () => {
  assert.equal(nav.wikiTrigger('[[Title|alias', 13), null);
  assert.equal(nav.wikiTrigger('[[Title|', 8), null);
  assert.equal(nav.wikiTrigger('[[a\nb', 5), null);
  assert.equal(nav.wikiTrigger('[[a\rb', 5), null);
  assert.equal(nav.wikiTrigger('[[a\u2028b', 5), null);
  assert.equal(nav.wikiTrigger('[[a]b', 5), null);
  assert.equal(nav.wikiTrigger('[[a[b', 5), null);
  assert.equal(nav.wikiTrigger('[a', 2), null);
  assert.equal(nav.wikiTrigger('[[[a', 4), null);
  assert.equal(nav.wikiTrigger('\\[[a', 4), null);
  assert.equal(nav.wikiTrigger('\\\\\\[[a', 6), null);
  // Even number of backslashes escapes the backslash, not the [[.
  assert.deepEqual(nav.wikiTrigger('\\\\[[a', 5), { start: 2, end: 5, query: 'a', hasClosing: false, keepAlias: false });
  // Query length boundary: 80 allowed, 81 rejected.
  const q80 = 'a'.repeat(80);
  const q81 = 'a'.repeat(81);
  assert.deepEqual(nav.wikiTrigger(`[[${q80}`, 82), { start: 0, end: 82, query: q80, hasClosing: false, keepAlias: false });
  assert.equal(nav.wikiTrigger(`[[${q81}`, 83), null);
});

test('wikiTrigger: rejects bad and out-of-range inputs without throwing', () => {
  for (const badText of [null, undefined, 42, {}, [], true]) {
    assert.equal(nav.wikiTrigger(badText, 2), null);
  }
  for (const badCaret of [-1, 0, 1, 5, 1.5, NaN, Infinity, null, undefined, '2']) {
    assert.equal(nav.wikiTrigger('[[ab', badCaret), null);
  }
});

// ---- rankWikiCandidates ---------------------------------------------------

test('rankWikiCandidates: excludes locked notes (any truthy), active note, and invalid/control/bidi/surrogate titles', () => {
  const entries = [
    { id: '1', title: 'Active Note', folder: 'Work', locked: false },
    { id: '2', title: 'Secret Plan', folder: 'Vault', locked: true },
    { id: '2b', title: 'Truthy Locked', folder: 'Vault', locked: 1 },
    { id: '3', title: 'Ideas', folder: 'Personal', locked: false },
    { id: '4', title: 'Bad [Title]', folder: '', locked: false },
    { id: '5', title: 'Bad ]Title', folder: '', locked: false },
    { id: '6', title: 'Bad|Pipe', folder: '', locked: false },
    { id: '7', title: 'Line\nBreak', folder: '', locked: false },
    { id: '8', title: '   ', folder: '', locked: false },
    { id: '9', title: 'x'.repeat(201), folder: '', locked: false },
    { id: '10', title: 'Ctrl\u0007Char', folder: '', locked: false },
    { id: '10b', title: 'C1\u0085NextLine', folder: '', locked: false },
    { id: '10c', title: 'Bidi\u202eSpoof', folder: '', locked: false },
    { id: '10d', title: 'Isolate\u2066Text', folder: '', locked: false },
    { id: '10e', title: 'Lone\ud800Surrogate', folder: '', locked: false },
    { id: '11', title: 'Project Notes', folder: 'Work/Web', locked: false },
    { id: '12', title: 'Rocket \u{1F680}', folder: '', locked: false }, // valid surrogate pair allowed
    null,
    { id: '', title: 'No ID' },
  ];
  const all = nav.rankWikiCandidates(entries, '', '1');
  assert.deepEqual(all, [
    { id: '3', title: 'Ideas', folder: 'Personal' },
    { id: '11', title: 'Project Notes', folder: 'Work/Web' },
    { id: '12', title: 'Rocket \u{1F680}', folder: '' },
  ]);
  // Even an exact query for a locked note never returns it.
  assert.deepEqual(nav.rankWikiCandidates(entries, 'Secret Plan', '1'), []);
  assert.deepEqual(nav.rankWikiCandidates(entries, 'Truthy Locked', '1'), []);
  // Nor for the active note.
  assert.deepEqual(nav.rankWikiCandidates(entries, 'Active Note', '1'), []);
});

test('rankWikiCandidates: ranks exact and prefix matches above substring and fuzzy matches, respects limit', () => {
  const entries = [
    { id: 'fuzzy', title: 'A quick red note', folder: '' },
    { id: 'sub', title: 'My recon log', folder: 'Eng' },
    { id: 'prefix', title: 'Recon checklist', folder: 'Eng/Web' },
    { id: 'exact', title: 'Recon', folder: '' },
    { id: 'other', title: 'Unrelated', folder: '' },
  ];
  const ranked = nav.rankWikiCandidates(entries, 'recon', 'active');
  assert.deepEqual(ranked.map((r) => r.id), ['exact', 'prefix', 'sub']);

  // Fuzzy match still works when no substring match exists.
  const fuzzyOnly = nav.rankWikiCandidates([
    { id: 'a', title: 'Incident Response Playbook', folder: 'Sec' },
    { id: 'b', title: 'Shopping list', folder: '' },
  ], 'irp', 'active');
  assert.deepEqual(fuzzyOnly.map((r) => r.id), ['a']);

  // Default limit is 8, custom limit works, excessive limit is capped.
  const many = Array.from({ length: 60 }, (_, i) => ({ id: `n${i}`, title: `Note ${i}`, folder: '' }));
  assert.equal(nav.rankWikiCandidates(many, '', 'x').length, 8);
  assert.equal(nav.rankWikiCandidates(many, '', 'x', 3).length, 3);
  assert.equal(nav.rankWikiCandidates(many, '', 'x', 200).length, nav.LIMITS.limit);
});

test('rankWikiCandidates: handles prototype-polluting titles and hostile inputs safely', () => {
  const entries = [
    { id: 'p1', title: '__proto__', folder: 'constructor' },
    { id: 'p2', title: 'constructor', folder: '' },
    { id: 'p3', title: 'toString', folder: '' },
    { id: 'p4', title: 'hasOwnProperty', folder: '' },
  ];
  const res = nav.rankWikiCandidates(entries, '__proto__', 'other');
  assert.deepEqual(res, [{ id: 'p1', title: '__proto__', folder: 'constructor' }]);
  assert.equal(({}).polluted, undefined);
  assert.deepEqual(nav.rankWikiCandidates(null, 'a', '1'), []);
  assert.deepEqual(nav.rankWikiCandidates('not-array', 'a', '1'), []);
});

// ---- wikiReplacement ------------------------------------------------------

test('wikiReplacement: computes exact range, text, and caret position (with and without closing ]])', () => {
  const doc1 = 'Link to [[Id now';
  const t1 = nav.wikiTrigger(doc1, 12);
  const r1 = nav.wikiReplacement(t1, 'Ideas');
  assert.deepEqual(r1, { start: 8, end: 12, text: '[[Ideas]]', caret: 17 });
  assert.equal(doc1.slice(0, r1.start) + r1.text + doc1.slice(r1.end), 'Link to [[Ideas]] now');

  const doc2 = 'Link to [[Id]] now';
  const t2 = nav.wikiTrigger(doc2, 12);
  assert.equal(t2.hasClosing, true);
  const r2 = nav.wikiReplacement(t2, 'Ideas');
  assert.deepEqual(r2, { start: 8, end: 14, text: '[[Ideas]]', caret: 17 });
  assert.equal(doc2.slice(0, r2.start) + r2.text + doc2.slice(r2.end), 'Link to [[Ideas]] now');

  // From /wiki empty [[]] with caret at 2.
  const doc3 = '[[]]';
  const t3 = nav.wikiTrigger(doc3, 2);
  const r3 = nav.wikiReplacement(t3, 'Welcome');
  assert.deepEqual(r3, { start: 0, end: 4, text: '[[Welcome]]', caret: 11 });
  assert.equal(doc3.slice(0, r3.start) + r3.text + doc3.slice(r3.end), '[[Welcome]]');

  // Refuses invalid trigger or invalid title (including C1/bidi/lone surrogate).
  assert.equal(nav.wikiReplacement(null, 'Ideas'), null);
  assert.equal(nav.wikiReplacement({ start: 5, end: 3 }, 'Ideas'), null);
  assert.equal(nav.wikiReplacement({ start: -1, end: 2 }, 'Ideas'), null);
  assert.equal(nav.wikiReplacement(t1, 'Bad]Title'), null);
  assert.equal(nav.wikiReplacement(t1, 'Bad|Title'), null);
  assert.equal(nav.wikiReplacement(t1, 'Bad\nTitle'), null);
  assert.equal(nav.wikiReplacement(t1, 'Bad\u0085Title'), null);
  assert.equal(nav.wikiReplacement(t1, 'Bad\u202eTitle'), null);
  assert.equal(nav.wikiReplacement(t1, 'Bad\ud800Title'), null);
  assert.equal(nav.wikiReplacement(t1, ''), null);
  assert.equal(nav.wikiReplacement(t1, 'x'.repeat(201)), null);
});

// ---- createHistory --------------------------------------------------------

test('createHistory: push, dedupe consecutive, back/forward, truncate forward on new push', () => {
  const h = nav.createHistory(100);
  assert.equal(h.current(), null);
  assert.equal(h.canBack(), false);
  assert.equal(h.canForward(), false);
  assert.equal(h.back(), null);
  assert.equal(h.forward(), null);

  assert.equal(h.push('a'), true);
  assert.equal(h.push('a'), false); // consecutive duplicate ignored
  assert.equal(h.push(''), false);
  assert.equal(h.push(null), false);
  assert.equal(h.current(), 'a');
  assert.equal(h.canBack(), false);

  h.push('b');
  h.push('c');
  assert.equal(h.current(), 'c');
  assert.equal(h.canBack(), true);
  assert.equal(h.canForward(), false);

  assert.equal(h.back(), 'b');
  assert.equal(h.current(), 'b');
  assert.equal(h.canBack(), true);
  assert.equal(h.canForward(), true);

  assert.equal(h.back(), 'a');
  assert.equal(h.current(), 'a');
  assert.equal(h.canBack(), false);
  assert.equal(h.canForward(), true);
  assert.equal(h.back(), null); // pointer unchanged
  assert.equal(h.current(), 'a');

  assert.equal(h.forward(), 'b');
  // Pushing a new note truncates forward ('c').
  h.push('d');
  assert.equal(h.current(), 'd');
  assert.equal(h.canForward(), false);
  assert.equal(h.forward(), null);
  assert.equal(h.back(), 'b');
  assert.equal(h.back(), 'a');
});

test('createHistory: enforces max cap and handles boundary caps (0, -1, 1, NaN, 10000)', () => {
  const h = nav.createHistory(3);
  h.push('1');
  h.push('2');
  h.push('3');
  h.push('4');
  assert.equal(h.current(), '4');
  assert.equal(h.back(), '3');
  assert.equal(h.back(), '2');
  assert.equal(h.back(), null); // '1' was dropped

  // Cap of 1 keeps only the latest note.
  const h1 = nav.createHistory(1);
  h1.push('a');
  h1.push('b');
  assert.equal(h1.current(), 'b');
  assert.equal(h1.back(), null);

  // Invalid caps fall back to defaultHistoryMax (100).
  for (const badCap of [0, -1, NaN, 1.5, '10']) {
    const hb = nav.createHistory(badCap);
    for (let i = 0; i < 105; i += 1) hb.push(`n${i}`);
    let steps = 0;
    while (hb.back() !== null) steps += 1;
    assert.equal(steps, nav.LIMITS.defaultHistoryMax - 1, `badCap=${String(badCap)}`);
  }

  // Excessive cap is bounded to LIMITS.historyMax (500).
  const hBig = nav.createHistory(10000);
  for (let i = 0; i < 600; i += 1) hBig.push(`n${i}`);
  let steps = 0;
  while (hBig.back() !== null) steps += 1;
  assert.equal(steps, nav.LIMITS.historyMax - 1);
});

test('createHistory: back/forward skip deleted notes and never self-navigate to current ID', () => {
  const h = nav.createHistory(100);
  h.push('a');
  h.push('b');
  h.push('c');
  h.push('d');
  const live = new Set(['a', 'd']);
  const exists = (id) => live.has(id);

  assert.equal(h.canBack(exists), true);
  assert.equal(h.current(), 'd'); // canBack did not mutate
  assert.equal(h.back(exists), 'a'); // skips 'c' and 'b'
  assert.equal(h.canBack(exists), false);
  assert.equal(h.canForward(exists), true);
  assert.equal(h.forward(exists), 'd');

  // If no other live notes exist, back returns null and leaves pointer unchanged.
  live.delete('a');
  assert.equal(h.canBack(exists), false);
  assert.equal(h.back(exists), null);
  assert.equal(h.current(), 'd');

  // ['a', 'b', 'a'] with 'b' missing must never self-navigate from 'a' to 'a'.
  const hSelf = nav.createHistory(100);
  hSelf.push('a');
  hSelf.push('b');
  hSelf.push('a');
  const onlyA = (id) => id === 'a';
  assert.equal(hSelf.canBack(onlyA), false);
  assert.equal(hSelf.back(onlyA), null);
  assert.equal(hSelf.current(), 'a');

  // ['x', 'a', 'b', 'a'] with 'b' missing skips both 'b' and duplicate 'a' to reach 'x'.
  const hSkip = nav.createHistory(100);
  hSkip.push('x');
  hSkip.push('a');
  hSkip.push('b');
  hSkip.push('a');
  const noB = (id) => id !== 'b';
  assert.equal(hSkip.canBack(noB), true);
  assert.equal(hSkip.back(noB), 'x');
  assert.equal(hSkip.canForward(noB), true);
  assert.equal(hSkip.forward(noB), 'a');
  // At 'a' (idx=1) with 'b' missing, forward entry 'a' (idx=3) equals current so canForward is false.
  assert.equal(hSkip.canForward(noB), false);
  assert.equal(hSkip.forward(noB), null);
});

test('createHistory: remove prunes all occurrences, collapses adjacent duplicates, keeps pointer valid', () => {
  const h = nav.createHistory(100);
  h.push('a');
  h.push('b');
  h.push('a');
  h.push('c');
  h.back(); // on second 'a'
  h.remove('b');
  // Remaining should be ['a', 'c'] with pointer on 'a'.
  assert.equal(h.current(), 'a');
  assert.equal(h.canBack(), false);
  assert.equal(h.forward(), 'c');
  assert.equal(h.forward(), null);

  // Removing the active item moves pointer to preceding item (or first remaining if none).
  const h2 = nav.createHistory(100);
  h2.push('x');
  h2.push('y');
  h2.push('z');
  h2.back(); // on 'y'
  h2.remove('y');
  assert.equal(h2.current(), 'x');
  assert.equal(h2.forward(), 'z');

  const h3 = nav.createHistory(100);
  h3.push('only');
  h3.remove('only');
  assert.equal(h3.current(), null);
  assert.equal(h3.canBack(), false);
  assert.equal(h3.canForward(), false);

  h2.clear();
  assert.equal(h2.current(), null);
  assert.equal(h2.canBack(), false);
  assert.equal(h2.canForward(), false);
});

// ---- static and security checks -------------------------------------------

test('index.html loads nav.js once with matching ?v=, after texttools.js and before app.js, and has static #wiki-menu', () => {
  assert.equal(htmlRaw.split(`<script src="js/core/nav.js?v=${pkgVersion}"></script>`).length - 1, 1);
  assert.equal(html.split('js/core/nav.js').length - 1, 1);
  assert.ok(html.indexOf('js/core/texttools.js') < html.indexOf('js/core/nav.js'));
  assert.ok(html.indexOf('js/core/nav.js') < html.indexOf('js/app.js'));
  assert.match(html, /<div id="wiki-menu" class="slash wiki-menu" role="listbox" aria-label="Link to a note" hidden><\/div>/);
});

test('js/core/nav.js is pure: no DOM, storage, network, eval, or console calls', () => {
  assert.doesNotMatch(navSrc, /\b(document|window|localStorage|sessionStorage|fetch|XMLHttpRequest|eval|Function|console)\b/);
  assert.doesNotMatch(navSrc, /innerHTML|outerHTML|insertAdjacentHTML|document\.write|DOMParser/);
});

test('app.js wires wiki autocomplete safely: lock hygiene, IME/modifier guards, seltools exclusion, positioning, and /wiki trigger', () => {
  const wikiCode = slice(app, '// ------------------------------------------------ wiki-link autocomplete', '// ------------------------------------------------------------ slash menu');
  assert.match(wikiCode, /if \(appLocked\(\) \|\| S\.slash\.open\) \{ closeWiki\(\); return; \}/);
  assert.match(wikiCode, /if \(!isEditable\(note\) \|\| isScript\(note\) \|\| paneLayout\(\)\.view === 'preview'\) \{ closeWiki\(\); return; \}/);
  assert.match(wikiCode, /isLocked\(n\)\s*\?\s*\{\s*id:\s*n\.id,\s*locked:\s*true\s*\}/);
  assert.match(wikiCode, /if \(rep\.end > v\.length \|\| v\.slice\(rep\.start, rep\.start \+ 2\) !== '\[\['\) return;/);
  assert.match(wikiCode, /if \(c\.top \+ c\.height < 0 \|\| c\.top > ed\.clientHeight\) \{ closeWiki\(\); return; \}/);
  assert.match(wikiCode, /Math\.max\(8, Math\.min\(r\.left \+ c\.left, window\.innerWidth - box\.width - 8\)\)/);
  assert.doesNotMatch(wikiCode, /innerHTML|outerHTML|insertAdjacentHTML|document\.write|DOMParser|eval|new Function|setAttribute\(['"]style['"]/);
  assert.doesNotMatch(wikiCode, /h\([^)]*style\s*:/);

  // Lock hygiene across every lock/reload/mode/print/wipe path.
  const lockAll = slice(app, 'async function lockAll(reason) {', '/** New-passphrase and repeat fields');
  assert.ok(lockAll.includes('closeWiki();'), 'lockAll closes wiki menu');
  assert.ok(lockAll.includes('navHistory.clear();'), 'lockAll clears nav history');

  const lockApp = slice(app, 'async function lockApp() {', 'async function lockInPage() {');
  assert.ok(lockApp.includes('closeWiki();'), 'lockApp closes wiki menu');
  assert.ok(lockApp.includes('navHistory.clear();'), 'lockApp clears nav history');

  const wipe = slice(app, 'function wipePage() {', 'function blockWindow(mode) {');
  assert.ok(wipe.includes('navHistory.clear();'), 'wipePage clears nav history');
  assert.ok(wipe.includes('els.wikiMenu'), 'wipePage empties and hides wikiMenu');
  assert.ok(wipe.includes('els.wikiMenu.hidden = true;'), 'wipePage hides wikiMenu');
  assert.ok(wipe.includes("els.editor.removeAttribute('aria-activedescendant');"), 'wipePage clears aria-activedescendant');

  const replaceFile = slice(app, 'async function replaceWithFileText(note, text) {', 'function replaceNoteBody(note, text) {');
  assert.ok(replaceFile.includes('closeWiki();'), 'replaceWithFileText closes wiki menu when .cpnote locks');

  const renderEd = slice(app, 'function renderEditor() {', '// ------------------------------------------------------ line-number gutter');
  assert.match(renderEd, /if \(locked\) \{[\s\S]*?closeWiki\(\);/, 'renderEditor closes wiki menu when locked');

  const setLang = slice(app, 'function setNoteLang(', 'async function chooseLanguage() {');
  assert.ok(setLang.includes('closeWiki();'), 'setNoteLang closes wiki menu');

  const prepPrint = slice(app, 'function prepareForPrint() {', 'function afterPrint() {');
  assert.ok(prepPrint.includes('closeWiki();'), 'prepareForPrint closes wiki menu');

  // #seltools exclusion and layout/scroll/selectionchange hooks.
  const selWanted = slice(app, 'function seltoolsWanted(', 'function hideSeltools() {');
  assert.ok(selWanted.includes('&& !S.wiki.open'), 'seltoolsWanted excludes open wiki menu');

  const refreshLayout = slice(app, 'function refreshEditorLayout() {', '/** Sets and saves the text width');
  assert.ok(refreshLayout.includes('if (S.wiki.open) positionWiki();'), 'refreshEditorLayout repositions wiki menu');

  const edKeydown = slice(app, 'function onEditorKeydown(e) {', '// ------------------------------------------------------ line editing');
  assert.match(edKeydown, /if \(wk\.open && !e\.isComposing && e\.keyCode !== 229 && !e\.ctrlKey && !e\.metaKey && !e\.altKey\)/);
  assert.ok(edKeydown.includes('updateWikiSelection();'), 'ArrowUp/Down updates selection without caret.coords layout');

  const accSlash = slice(app, 'function acceptSlash(i) {', '// ------------------------------------------------------------- templates');
  assert.ok(accSlash.includes("if (cmd.name === 'wiki') updateWiki();"), '/wiki opens wiki autocomplete');

  const wire = slice(app, 'function wireEvents() {', 'els.preview.addEventListener');
  assert.ok(wire.includes('if (S.wiki.open) updateWiki();'), 'selectionchange updates/closes wiki menu');
  assert.ok(wire.includes('if (S.wiki.open) scheduleWikiPosition();'), 'scroll repositions wiki menu via rAF');
  assert.ok(wire.includes('if (e.button !== 0 || !(e.target instanceof Element)) return;'), 'wikiMenu mousedown guards primary button and Element target');

  // CSS clamps width to viewport and hides .slash in @media print.
  assert.ok(css.includes('.wiki-menu { max-width: min(26rem, calc(100vw - 1rem)); }'));
  const printBlock = css.slice(css.indexOf('@media print'));
  assert.ok(printBlock.includes('.slash'));
});

test('app.js wires Back/Forward commands wrapped in arrow functions, shortcuts guarded for inputs/macOS, and delete prunes history', () => {
  assert.ok(app.includes("C('View', 'Go back to previous note', () => goBack(), 'Alt ←', navHistory.canBack(noteExists)),"));
  assert.ok(app.includes("C('View', 'Go forward to next note', () => goForward(), 'Alt →', navHistory.canForward(noteExists)),"));

  const openFn = slice(app, 'function openNote(', 'function addNote(');
  assert.match(openFn, /recordHistory = true/);
  assert.ok(openFn.includes('closeWiki();'));
  assert.ok(openFn.includes('navHistory.push(id);'));

  const goCode = slice(app, 'function goBack() {', 'function openNote(');
  assert.match(goCode, /if \(appLocked\(\)\) return false;/);
  assert.ok(goCode.includes('openNote(id, { recordHistory: false });'));

  const delFn = slice(app, 'async function deleteNote(', '// ------------------------------------------------------------------ bin');
  assert.ok(delFn.includes('navHistory.remove(note.id);'));

  const globalKey = slice(app, 'function onGlobalKeydown(e) {', 'function wireEvents() {');
  const lockCheck = globalKey.indexOf('if (appLocked()) return;');
  const modalCheck = globalKey.indexOf('if (els.modal.open) return;');
  const palCheck = globalKey.indexOf('if (els.palette.open) return;');
  const navCheck = globalKey.indexOf("e.key === 'ArrowLeft' || e.key === 'ArrowRight'");
  assert.ok(lockCheck > 0 && modalCheck > lockCheck && palCheck > modalCheck && navCheck > palCheck, 'Alt+Arrow shortcuts run only after lock, modal, and palette guards');
  assert.ok(globalKey.includes("if (tag === 'INPUT' || tag === 'SELECT' || (IS_MAC && tag === 'TEXTAREA')) return;"), 'Alt+Arrow skips inputs/selects and macOS textareas');

  const shortcuts = slice(app, 'function showShortcuts() {', '// ----');
  assert.ok(shortcuts.includes('Alt ← / Alt →'));
  assert.ok(shortcuts.includes('Link to another note (autocomplete)'));
});
