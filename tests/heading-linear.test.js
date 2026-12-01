'use strict';
// The heading rule used to be a pattern that took cubic time on a long run of spaces inside the heading text.
// It is now a loop in markdown.js and in texttools.js: these tests pin the behaviour and the time.
const test = require('node:test');
const assert = require('node:assert');
const md = require('../js/core/markdown.js');
const tt = require('../js/core/texttools.js');
const pentest = require('../js/core/pentest.js');

const OLD = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/;

test('heading lines: same result as the old pattern on short lines', () => {
  const frag = ['#', '##', ' ', '  ', '\t', ' ', '　', ' ', 'a', 'b c', '>', '`', '\u000b', '#######'];
  let seed = 20261201;
  const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  const fence = /^\s{0,3}(`{3,}|~{3,})\s*([\w+#.-]{0,30})\s*$/;
  for (let k = 0; k < 20000; k++) {
    let line = '';
    const len = 1 + Math.floor(rnd() * 9);
    for (let j = 0; j < len; j++) line += frag[Math.floor(rnd() * frag.length)];
    if (fence.test(line)) continue; // a fence wins over a heading in the parser
    const old = OLD.exec(line);
    const blocks = md.parse(line);
    const isHeading = blocks.length === 1 && blocks[0].type === 'heading';
    assert.strictEqual(isHeading, !!old, JSON.stringify(line));
    if (old) {
      assert.strictEqual(blocks[0].level, old[1].length, JSON.stringify(line));
      assert.deepStrictEqual(blocks[0].children, md.parseInline(old[2]), JSON.stringify(line));
    }
  }
});

test('heading lines: known shapes', () => {
  const h = (line) => { const b = md.parse(line); return b.length === 1 && b[0].type === 'heading' ? b[0].level : 0; };
  assert.strictEqual(h('# a'), 1);
  assert.strictEqual(h('   ###### a ##'), 6);
  assert.strictEqual(h('    # a'), 0);       // four spaces: not a heading
  assert.strictEqual(h('####### a'), 0);     // seven hashes
  assert.strictEqual(h('#a'), 0);            // no space after the hashes
  assert.strictEqual(h('#'), 0);
  assert.deepStrictEqual(tt.headings('## Title ##\n##  \n### C#'), [
    { level: 2, text: 'Title', line: 0 },
    { level: 3, text: 'C', line: 2 },
  ]);
});

test('a heading with a very long run of spaces is parsed in linear time', () => {
  const line = `### x${' '.repeat(400000)}y z`;
  const body = `${line}\n${line} ###\n# ${' '.repeat(400000)}`;
  const start = Date.now();
  md.parse(body);
  tt.headings(body);
  pentest.buildReport({
    details: { engagement: 'Test' }, lang: 'en', now: new Date(Date.UTC(2026, 11, 1)),
    notes: [{ body: `## Finding: T\n${line}\n`, encrypted: false }],
  });
  assert.ok(Date.now() - start < 2000, `took ${Date.now() - start} ms`);
});
