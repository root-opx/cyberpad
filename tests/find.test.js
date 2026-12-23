'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const F = require('../js/core/find.js');

const RX = { regex: true };
const rx = (q, matchCase = false) => F.compile(q, { regex: true, matchCase });
const all = (text, q, repl, opts = RX) => F.replaceAll(text, F.compile(q, opts), repl, opts.regex === true, 1000000);

test('compile: plain text is matched as it is, a regular expression as multi-line, and case only when asked', () => {
  assert.equal(F.compile('', RX), null);
  assert.deepEqual(F.findMatches('a.c abc A.C', F.compile('a.c', {})).matches, [[0, 3], [8, 11]]);
  assert.deepEqual(F.findMatches('a.c A.C', F.compile('a.c', { matchCase: true })).matches, [[0, 3]]);
  assert.deepEqual(F.findMatches('ab\nab', rx('^ab$')).matches, [[0, 2], [3, 5]]);
  assert.throws(() => rx('('), (e) => e instanceof F.FindError && e.code === 'syntax');
});

test('findMatches: empty matches count, the list stops at the limit, and a character pair is never split', () => {
  assert.deepEqual(F.findMatches('a\nb', rx('^')).matches, [[0, 0], [2, 2]]);
  assert.deepEqual(F.findMatches('cat', rx('a*')).matches, [[0, 0], [1, 2], [2, 2], [3, 3]]);
  assert.deepEqual(F.findMatches('aaa', rx('a'), 2), { matches: [[0, 1], [1, 2]], capped: true });
  assert.deepEqual(F.findMatches('aa', rx('a'), 2), { matches: [[0, 1], [1, 2]], capped: false });
  assert.equal(all('\u{1F600}', 'x*', '-').text, '-\u{1F600}-');
});

test('step: goes on from the current match, also from an empty one, and wraps', () => {
  const m = [[0, 0], [2, 2], [4, 6]];
  assert.equal(F.step(m, 0, 0, 0, 1), 1);
  assert.equal(F.step(m, 2, 4, 6, 1), 0);
  assert.equal(F.step(m, 0, 0, 0, -1), 2);
  assert.equal(F.step(m, -1, 1, 1, 1), 1);
  assert.equal(F.step(m, -1, 3, 3, -1), 1);
  assert.equal(F.step(m, -1, 9, 9, 1), 0);
  assert.equal(F.step([], -1, 0, 0, 1), -1);
});

test('replaceAt: the text around the match counts', () => {
  assert.equal(F.replaceAt('foobar', rx('foo(?=bar)'), 'X', 0, true), 'X');
  assert.equal(F.replaceAt('a foo', rx('(?<=a )(f)oo'), '$1-$&', 2, true), 'f-foo');
  assert.equal(F.replaceAt('a\nb', rx('^'), '> ', 2, true), '> ');
  assert.equal(F.replaceAt('foobar', rx('foo(?=bar)'), 'X', 1, true), null, 'no match starts there');
  assert.equal(F.replaceAt('price', F.compile('price', {}), '$& $1', 0, false), '$& $1', 'plain text: no $ patterns');
});

test('replaceAll: the number is the number of replacements made', () => {
  assert.deepEqual(all('cat', 'a*', '-'), { text: '-c--t-', count: 4 });
  assert.deepEqual(all('a\nb', '^', '> '), { text: '> a\n> b', count: 2 });
  assert.deepEqual(all('foobar foo', 'foo(?=bar)', 'X'), { text: 'Xbar foo', count: 1 });
  assert.deepEqual(all('aAa', 'a', '$&', {}), { text: '$&$&$&', count: 3 });
  assert.equal(all('a'.repeat(20000), 'a', 'b').count, 20000);
  assert.deepEqual(all('abc', 'x', 'y'), { text: 'abc', count: 0 });
});

test('replaceAll: replacement patterns give what String.replace gives', () => {
  const texts = ['foo-bar baz\nqux 12', 'aXbXc', ''];
  const patterns = ['(\\w)(\\w)?', '(?<first>o+)|(z)', 'X', '(b)(a)(r)', '^', '(x)?'];
  const templates = ['$1', '$2$1', '[$&]', '$$1', '$`|$\'', '$0$3$10$01', '$<first>!', '$<nope>', '$<open', '$', 'a$'];
  for (const t of texts) for (const p of patterns) for (const r of templates) {
    assert.equal(all(t, p, r).text, t.replace(new RegExp(p, 'gim'), r), JSON.stringify([t, p, r]));
  }
});

test('replaceAll: a result over the limit is refused before it is built', () => {
  const tooLong = (e) => e instanceof F.FindError && e.code === 'length';
  assert.throws(() => F.replaceAll('aaa', rx('a'), 'bbbb', true, 11), tooLong);
  assert.equal(F.replaceAll('aaa', rx('a'), 'bbbb', true, 12).text.length, 12);
  const big = 'a'.repeat(1000000);
  const t0 = performance.now();
  assert.throws(() => F.replaceAll(big, rx('a'), '$`'.repeat(500), true, 1000000), tooLong);
  assert.throws(() => F.replaceAll(big, rx('a'), '$&'.repeat(500), true, 1000000), tooLong);
  assert.throws(() => F.replaceAll(big, F.compile('a', {}), 'x'.repeat(1000), false, 1000000), tooLong);
  assert.ok(performance.now() - t0 < 2000);
});

test('compile: a pattern whose repeats can match the same text in many ways is refused', () => {
  for (const q of [
    '(a+)+$', '(a*)*b', '(a|a)*b', '(a|aa)+$', '(\\w+\\s?)+$', '(.*,)*x', '(?:a+)+b', '(?<n>a+)+b', '([a-z]+)*\\d', '(\\w|\\d)+$', '(a+?)+?b', '(x(|))*$',
    '^(([a-z])+.)+[A-Z]([a-z])+$', '(a+){10,}b', '(\\w{1,20}\\s?){1,20}x', '(?=(a+)+$)', '(?<=(a|a)*b)c', '((a+)b?)+c', '(?:(a+)\\1)+b', '([A]|a)+b',
  ]) assert.throws(() => rx(q), (e) => e instanceof F.FindError && e.code === 'slow', q);
  assert.doesNotThrow(() => F.compile('(a+)+$', {}), 'plain text is never a pattern');
  assert.doesNotThrow(() => rx('([A]|a)+b', true), 'different letters when case counts');
});

test('compile: common patterns are accepted', () => {
  for (const q of [
    '\\s+$', '^\\s*#+\\s', '(foo|bar)+x', '(\\w+,)+\\w+;', '(\\d{1,3}\\.){3}\\d{1,3}\\b', '([a-f0-9]{2}:?){6}$', '[a-f0-9]{32}', '[a-f0-9]{128}', '(\\d{1,3}\\.?){4}$',
    '(\\w)\\1+', '(\\w+) \\1', '.*foo.*bar.*', '(\\w+\\s?)+', '"(?:[^"\\\\]|\\\\.)*"', '(?:\\w+\\.)+[a-z]{2,24}\\b', '\\[([^\\]]*)\\]\\(([^)]*)\\)', 'a{,3}', 'x{2,}y',
    '(?<year>\\d{4})-(\\d\\d)', 'CVE-\\d{4}-\\d{4,7}', '[\\s\\S]*?end', '\\u0041\\x41\\cA', '[]]|[^]', '(?:)', '^$', '()*',
  ]) assert.doesNotThrow(() => rx(q), q);
});

test('compile: the check itself is quick for any pattern the box can hold', () => {
  const t0 = performance.now();
  for (const q of [
    '('.repeat(66) + 'a' + ')+'.repeat(66), `(${Array.from({ length: 95 }, () => '.').join('|')})*`, '(a{9,99}){9,99}'.repeat(13), '[a-z]{99}'.repeat(22), `${'(a?){8}'.repeat(28)}`,
    '\\w*'.repeat(66), `(?:${'\\w?'.repeat(63)})*b`,
  ]) { try { rx(q.slice(0, 200)); } catch (e) { assert.ok(e instanceof F.FindError, String(e)); } }
  assert.ok(performance.now() - t0 < 1500, `${performance.now() - t0}`);
});
