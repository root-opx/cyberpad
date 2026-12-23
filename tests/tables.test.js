'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const tables = require('../js/core/tables.js');
const markdown = require('../js/core/markdown.js');

const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const applyEdit = (text, ed) => text.slice(0, ed.start) + ed.text + text.slice(ed.end);

test('LIMITS are frozen and match the specification', () => {
  assert.equal(Object.isFrozen(tables.LIMITS), true);
  assert.deepEqual({ ...tables.LIMITS }, { maxCols: 50, maxRows: 2000, maxInput: 500000, maxOutput: 1000000 });
});

// ---- splitRowCells -------------------------------------------------------

test('splitRowCells: trims outer pipes and cells, keeps code-span and escaped pipes intact', () => {
  assert.deepEqual(tables.splitRowCells('| a | b | c |'), ['a', 'b', 'c']);
  assert.deepEqual(tables.splitRowCells('  a | b | c  '), ['a', 'b', 'c']);
  assert.deepEqual(tables.splitRowCells('| `a|b` | ``c|d`` | e \\| f |'), ['`a|b`', '``c|d``', 'e \\| f']);
  assert.deepEqual(tables.splitRowCells('| trailing\\\\|next |'), ['trailing\\\\', 'next']);
  assert.deepEqual(tables.splitRowCells('| unclosed `tick | next |'), ['unclosed `tick', 'next']);
  // Escaped multi-backtick runs never crash findPipeOffsets
  assert.deepEqual(tables.splitRowCells('| \\`` |'), ['\\``']);
  assert.deepEqual(tables.splitRowCells('| \\``a|b` | c |'), ['\\``a|b`', 'c']);
  assert.deepEqual(tables.splitRowCells('|  |  |'), ['', '']);
  assert.deepEqual(tables.splitRowCells(''), []);
  assert.deepEqual(tables.splitRowCells('   '), []);
  for (const bad of [null, undefined, 42, {}, []]) assert.deepEqual(tables.splitRowCells(bad), []);
});

test('splitRowCells: adversarial backticks stay linear time', () => {
  const hostile = '| ' + '`a|'.repeat(4000) + ' |';
  const t0 = process.hrtime.bigint();
  const cells = tables.splitRowCells(hostile);
  const ms = Number(process.hrtime.bigint() - t0) / 1e6;
  assert.ok(cells.length > 0);
  assert.ok(ms < 200, `took ${ms} ms`);
});

// ---- findTableAt ---------------------------------------------------------

test('findTableAt: locates table, skips fenced code blocks, and computes rowIndex/colIndex', () => {
  const doc = [
    'Intro text',
    '',
    '```md',
    '| Fake | Table |',
    '| --- | --- |',
    '| 1 | 2 |',
    '```',
    '',
    '~~~~',
    '```',
    '| Still | Code |',
    '| --- | --- |',
    '~~~~',
    '',
    'prose | not header',
    '| Name | Code | Score |',
    '| :--- | :---: | ---: |',
    '| Alice | `x|y` | 10 |',
    '| Bob | a \\| b | 20 |',
    '',
    'After text',
  ].join('\n');

  // Inside backtick fence -> null
  assert.equal(tables.findTableAt(doc, doc.indexOf('Fake')), null);
  // Inside tilde fence (with ``` inside it) -> null
  assert.equal(tables.findTableAt(doc, doc.indexOf('Still')), null);
  // Outside table -> null
  assert.equal(tables.findTableAt(doc, doc.indexOf('Intro')), null);
  assert.equal(tables.findTableAt(doc, doc.indexOf('After')), null);
  // Non-table pipe line immediately above header -> null
  assert.equal(tables.findTableAt(doc, doc.indexOf('not header')), null);

  // Header col 0, 1, 2
  const h0 = tables.findTableAt(doc, doc.indexOf('Name'));
  assert.ok(h0);
  assert.equal(h0.rowIndex, 0);
  assert.equal(h0.colIndex, 0);
  assert.equal(h0.lines.length, 4);
  assert.equal(doc.slice(h0.start, h0.end), doc.slice(doc.indexOf('| Name |'), doc.indexOf('| Bob | a \\| b | 20 |') + '| Bob | a \\| b | 20 |'.length));

  const h2 = tables.findTableAt(doc, doc.indexOf('Score'));
  assert.equal(h2.rowIndex, 0);
  assert.equal(h2.colIndex, 2);

  // Separator row
  const sep = tables.findTableAt(doc, doc.indexOf(':---:'));
  assert.equal(sep.rowIndex, 1);
  assert.equal(sep.colIndex, 1);

  // Body row with pipe inside inline code span: caret on `y` is still col 1, caret on `10` is col 2
  const inCode = tables.findTableAt(doc, doc.indexOf('y`'));
  assert.equal(inCode.rowIndex, 2);
  assert.equal(inCode.colIndex, 1);
  const afterCode = tables.findTableAt(doc, doc.indexOf('10'));
  assert.equal(afterCode.rowIndex, 2);
  assert.equal(afterCode.colIndex, 2);

  // Body row with escaped pipe: caret on `b` is still col 1, caret on `20` is col 2
  const inEsc = tables.findTableAt(doc, doc.indexOf('\\| b') + 3);
  assert.equal(inEsc.rowIndex, 3);
  assert.equal(inEsc.colIndex, 1);
  const afterEsc = tables.findTableAt(doc, doc.indexOf('20'));
  assert.equal(afterEsc.rowIndex, 3);
  assert.equal(afterEsc.colIndex, 2);
});

test('findTableAt: respects fence length, CRLF, limits, and invalid inputs', () => {
  // 4-backtick fence is NOT closed by 3 backticks
  const fenced = '````\n```\n| A | B |\n| --- | --- |\n| 1 | 2 |\n````';
  assert.equal(tables.findTableAt(fenced, fenced.indexOf('| 1 |')), null);

  // CRLF line endings
  const crlf = '| A | B |\r\n| --- | --- |\r\n| 1 | 2 |\r\n';
  const f = tables.findTableAt(crlf, crlf.indexOf('2'));
  assert.ok(f);
  assert.equal(f.rowIndex, 2);
  assert.equal(f.colIndex, 1);
  assert.deepEqual(f.lines, ['| A | B |', '| --- | --- |', '| 1 | 2 |']);

  // Exceeds maxCols (51)
  const wideHeader = `| ${Array.from({ length: 51 }, (_, i) => `c${i}`).join(' | ')} |`;
  const wideSep = `| ${Array.from({ length: 51 }, () => '---').join(' | ')} |`;
  const wide = `${wideHeader}\n${wideSep}`;
  assert.equal(tables.findTableAt(wide, 3), null);

  // Exceeds maxRows (2001 data rows = 1 header + 2000 body)
  const tallLines = ['| A | B |', '| --- | --- |'];
  for (let i = 0; i < 2000; i++) tallLines.push(`| ${i} | x |`);
  const tall = tallLines.join('\n');
  assert.equal(tables.findTableAt(tall, 3), null);

  // Exact limit (2000 data rows = 1 header + 1999 body) succeeds
  const exactTall = tallLines.slice(0, 2001).join('\n');
  assert.ok(tables.findTableAt(exactTall, 3));

  // Bad inputs
  for (const [t, c] of [[null, 0], [undefined, 0], [123, 0], ['| a |\n| --- |', -1], ['| a |\n| --- |', 999], ['| a |\n| --- |', 1.5]]) {
    assert.equal(tables.findTableAt(t, c), null);
  }
});

test('findTableAt: regression tests for --- rules, independent scan windows, CRLF trailing \\r, and inline triple-backtick rows', () => {
  // Table preceded directly by --- rule and two tables separated by ---
  const sepByRule = [
    '| A | B |',
    '| --- | --- |',
    '| 1 | 2 |',
    '---',
    '| C | D |',
    '| --- | --- |',
    '| 3 | 4 |',
  ].join('\n');
  const second = tables.findTableAt(sepByRule, sepByRule.indexOf('3'));
  assert.ok(second);
  assert.deepEqual(second.lines, ['| C | D |', '| --- | --- |', '| 3 | 4 |']);
  assert.equal(second.rowIndex, 2);
  assert.equal(second.colIndex, 0);
  assert.equal(tables.findTableAt(sepByRule, sepByRule.indexOf('\n---\n') + 2), null);

  // Independent above/below scan: 100 non-table pipe lines above a 2000-row table still finds all 2000 rows
  const noiseAbove = Array.from({ length: 100 }, (_, i) => `noise ${i} | x`);
  const exactTable = ['| H1 | H2 |', '| --- | --- |', ...Array.from({ length: 1999 }, (_, i) => `| ${i} | v |`)];
  const combined = [...noiseAbove, ...exactTable].join('\n');
  const foundExact = tables.findTableAt(combined, combined.indexOf('| H1 |'));
  assert.ok(foundExact);
  assert.equal(foundExact.lines.length, 2001);

  // Over-limit table (2006 rows) with caret at header is rejected cleanly (belowHitCap)
  const overTable = ['| H1 | H2 |', '| --- | --- |', ...Array.from({ length: 2005 }, (_, i) => `| ${i} | v |`)].join('\n');
  assert.equal(tables.findTableAt(overTable, 2), null);

  // CRLF table edit preserves the trailing \r\n on the last line
  const crlf = '| A | B |\r\n| -- | -- |\r\n| 1 | 2 |\r\nNext line';
  const ed = tables.formatAt(crlf, crlf.indexOf('1'));
  assert.ok(ed);
  const nextCrlf = applyEdit(crlf, ed);
  assert.equal(nextCrlf, '| A   | B   |\r\n| --- | --- |\r\n| 1   | 2   |\r\nNext line');

  // Inline triple-backtick code span at start of row is NOT mistaken for a closing/opening code fence
  const tripleTick = '```a``` | B\n--- | ---\n1 | 2';
  const fTick = tables.findTableAt(tripleTick, tripleTick.indexOf('B'));
  assert.ok(fTick);
  assert.equal(fTick.rowIndex, 0);
  assert.equal(fTick.colIndex, 1);
  assert.equal(fTick.lines.length, 3);
});

test('separator line check stays linear time on adversarial ReDoS strings and formatTable rejects >50 cols or interior blank lines', () => {
  const hostileA = `--${' '.repeat(60000)}!`;
  const hostileB = `${' '.repeat(60000)}--!`;
  for (const badSep of [hostileA, hostileB]) {
    const doc = `| a | b |\n${badSep}\n| 1 | 2 |`;
    const t0 = process.hrtime.bigint();
    assert.equal(tables.findTableAt(doc, 2), null);
    assert.equal(tables.formatTable(doc), null);
    const ms = Number(process.hrtime.bigint() - t0) / 1e6;
    assert.ok(ms < 200, `ReDoS check took ${ms} ms`);
  }

  // >50 columns rejected (not silently truncated)
  const cols51 = `| ${Array.from({ length: 51 }, (_, i) => `c${i}`).join(' | ')} |\n| ${Array.from({ length: 51 }, () => '---').join(' | ')} |`;
  assert.equal(tables.formatTable(cols51), null);

  // Interior blank line rejected
  assert.equal(tables.formatTable('| a | b |\n| --- | --- |\n\n| 1 | 2 |'), null);
});

// ---- formatTable & formatAt ----------------------------------------------

test('formatTable: aligns columns by code-point width, preserves alignments, handles ragged rows and special pipes', () => {
  const raw = [
    '| A | Center | Right | Left |',
    '| -- | :--: | --: | :-- |',
    '| 😀 | `a|b` | 1 |',
    '| long | c \\| d | 200 | extra | ignored |',
  ].join('\n');

  const out = tables.formatTable(raw);
  assert.equal(out, [
    '| A    | Center | Right | Left  |         |',
    '| ---- | :----: | ----: | :---- | ------- |',
    '| 😀    | `a|b`  | 1     |       |         |',
    '| long | c \\| d | 200   | extra | ignored |',
  ].join('\n'));

  // Formatted table parses cleanly in markdown.js with matching alignments
  const ast = markdown.parse(out);
  assert.equal(ast.length, 1);
  assert.equal(ast[0].type, 'table');
  assert.deepEqual(ast[0].aligns, ['left', 'center', 'right', 'left', 'left']);
  assert.equal(ast[0].rows.length, 2);
});

test('formatTable: minimum widths match separator styles (---, :---, ---:, :---:)', () => {
  const out = tables.formatTable('| a | b | c | d |\n| -- | :-- | --: | :--: |\n| 1 | 2 | 3 | 4 |');
  assert.equal(out, [
    '| a   | b    | c    | d     |',
    '| --- | :--- | ---: | :---: |',
    '| 1   | 2    | 3    | 4     |',
  ].join('\n'));
  // markdown.js must accept every formatted separator cell
  const [tbl] = markdown.parse(out);
  assert.equal(tbl.type, 'table');
  assert.deepEqual(tbl.aligns, ['left', 'left', 'right', 'center']);
});

test('formatAt: formats in place and keeps caret UTF-16 offset accurate after emoji cells', () => {
  const doc = 'Before\n\n| A | B |\n| -- | -- |\n| 😀 | hi |\n\nAfter';
  const caret = doc.indexOf('hi');
  const ed = tables.formatAt(doc, caret);
  assert.ok(ed);
  const next = applyEdit(doc, ed);
  assert.equal(next, 'Before\n\n| A   | B   |\n| --- | --- |\n| 😀   | hi  |\n\nAfter');
  assert.equal(next.slice(ed.caret, ed.caret + 2), 'hi');
});

// ---- structural edits ----------------------------------------------------

test('addRowBelow: inserts empty row below body row or below separator, places caret in first cell', () => {
  const doc = '| A | B |\n| --- | --- |\n| 1 | 2 |\n| 3 | 4 |';

  // Caret on first body row -> new row between row 1 and row 2
  const r1 = tables.addRowBelow(doc, doc.indexOf('1'));
  assert.ok(r1);
  const t1 = applyEdit(doc, r1);
  assert.equal(t1, '| A   | B   |\n| --- | --- |\n| 1   | 2   |\n|     |     |\n| 3   | 4   |');
  assert.equal(t1.slice(r1.caret - 2, r1.caret + 4), '|     ');

  // Caret on header row -> new row right below separator (first body row)
  const r2 = tables.addRowBelow(doc, doc.indexOf('A'));
  assert.ok(r2);
  const t2 = applyEdit(doc, r2);
  assert.equal(t2, '| A   | B   |\n| --- | --- |\n|     |     |\n| 1   | 2   |\n| 3   | 4   |');
  assert.equal(t2.slice(0, r2.caret), '| A   | B   |\n| --- | --- |\n| ');

  // Caret on separator row -> also inserts below separator
  const r3 = tables.addRowBelow(doc, doc.indexOf('---'));
  assert.equal(applyEdit(doc, r3), t2);
});

test('deleteRow: deletes body row, refuses header and separator', () => {
  const doc = '| A | B |\n| --- | --- |\n| 1 | 2 |\n| 3 | 4 |';
  assert.equal(tables.deleteRow(doc, doc.indexOf('A')), null);
  assert.equal(tables.deleteRow(doc, doc.indexOf('---')), null);

  // Delete first body row -> caret stays on remaining body row (col preserved)
  const r1 = tables.deleteRow(doc, doc.indexOf('2'));
  assert.ok(r1);
  const t1 = applyEdit(doc, r1);
  assert.equal(t1, '| A   | B   |\n| --- | --- |\n| 3   | 4   |');
  assert.equal(t1.slice(r1.caret, r1.caret + 1), '4');

  // Delete last remaining body row -> caret moves to header
  const r2 = tables.deleteRow(t1, t1.indexOf('3'));
  assert.ok(r2);
  const t2 = applyEdit(t1, r2);
  assert.equal(t2, '| A   | B   |\n| --- | --- |');
  assert.equal(t2.slice(r2.caret, r2.caret + 1), 'A');
});

test('addColumnRight: inserts column right of colIndex, preserves alignments, caps at maxCols', () => {
  const doc = '| A | B |\n| :--- | ---: |\n| 1 | 2 |';
  const r = tables.addColumnRight(doc, doc.indexOf('1'));
  assert.ok(r);
  const next = applyEdit(doc, r);
  assert.equal(next, '| A    |     | B    |\n| :--- | --- | ---: |\n| 1    |     | 2    |');
  // Caret lands inside the newly inserted middle column on row 2
  assert.equal(next.slice(r.caret - 2, r.caret + 4), '|     ');

  // At 50-column cap -> refuses (returns null)
  const fifty = `| ${Array.from({ length: 50 }, (_, i) => `c${i}`).join(' | ')} |\n| ${Array.from({ length: 50 }, () => '---').join(' | ')} |`;
  assert.equal(tables.addColumnRight(fifty, 3), null);
});

test('deleteColumn: deletes colIndex, refuses last remaining column', () => {
  const doc = '| A | B | C |\n| :--- | :---: | ---: |\n| 1 | 2 | 3 |';
  const r = tables.deleteColumn(doc, doc.indexOf('2'));
  assert.ok(r);
  const next = applyEdit(doc, r);
  assert.equal(next, '| A    | C    |\n| :--- | ---: |\n| 1    | 3    |');
  assert.equal(next.slice(r.caret, r.caret + 1), '3');

  const single = '| Only |\n| ---- |\n| 1    |';
  assert.equal(tables.deleteColumn(single, single.indexOf('1')), null);
});

// ---- fromDelimited (CSV / TSV) -------------------------------------------

test('fromDelimited: parses RFC 4180 CSV with quotes, escaped quotes, embedded newlines and pipes', () => {
  const csv = [
    'Name,"Role, Title",Notes',
    'Alice,"Lead ""Ops""",line1',
    '"Bob\nSmith","Dev|Sec","multi\r\nline | cell"',
  ].join('\r\n') + '\r\n';

  const res = tables.fromDelimited(csv);
  assert.equal(res.ok, true);
  assert.equal(res.rows, 3);
  assert.equal(res.cols, 3);
  assert.ok(!res.text.includes('<br>'), 'never emits raw HTML');
  assert.equal(res.text, [
    '| Name      | Role, Title | Notes              |',
    '| --------- | ----------- | ------------------ |',
    '| Alice     | Lead "Ops"  | line1              |',
    '| Bob Smith | Dev\\|Sec    | multi line \\| cell |',
  ].join('\n'));

  // Resulting table parses cleanly in markdown.js with 3 columns and literal pipes restored
  const [tbl] = markdown.parse(res.text);
  assert.equal(tbl.type, 'table');
  assert.equal(tbl.header.length, 3);
  assert.equal(tbl.rows.length, 2);
  assert.equal(tbl.rows[1][1][0].value, 'Dev|Sec');
  assert.equal(tbl.rows[1][2][0].value, 'multi line | cell');
});

test('fromDelimited: auto-detects TSV, supports explicit delimiter, and handles ragged/single-row inputs', () => {
  const tsv = 'Host\tIP\tPort\nweb-1\t10.0.0.1\t443\ndb-1\t10.0.0.2';
  const r1 = tables.fromDelimited(tsv);
  assert.equal(r1.ok, true);
  assert.equal(r1.rows, 3);
  assert.equal(r1.cols, 3);
  assert.equal(r1.text, [
    '| Host  | IP       | Port |',
    '| ----- | -------- | ---- |',
    '| web-1 | 10.0.0.1 | 443  |',
    '| db-1  | 10.0.0.2 |      |',
  ].join('\n'));

  // Explicit delimiter overrides auto-detection
  const forced = tables.fromDelimited('a\tb,c\n1\t2,3', { delimiter: ',' });
  assert.equal(forced.ok, true);
  assert.equal(forced.cols, 2);

  // Unescaped quote inside unquoted field handled gracefully
  const unesc = tables.fromDelimited('a,b\nfoo"bar,baz');
  assert.equal(unesc.ok, true);
  assert.ok(unesc.text.includes('foo"bar'));

  // Single row CSV produces header + separator
  const one = tables.fromDelimited('Col1,Col2');
  assert.equal(one.ok, true);
  assert.equal(one.rows, 1);
  assert.equal(one.cols, 2);
  assert.equal(one.text, '| Col1 | Col2 |\n| ---- | ---- |');
});

test('fromDelimited: enforces limits and rejects bad inputs cleanly', () => {
  for (const bad of [null, undefined, 42, {}, [], '', '   \n\t  ']) {
    assert.equal(tables.fromDelimited(bad).ok, false);
  }
  assert.equal(tables.fromDelimited('a,b', { delimiter: '|' }).ok, false);

  // Over maxInput (500,000)
  const huge = 'a'.repeat(tables.LIMITS.maxInput + 1);
  assert.equal(tables.fromDelimited(huge).ok, false);

  // Over maxCols (50)
  const wide = Array.from({ length: 51 }, (_, i) => `c${i}`).join(',');
  const rWide = tables.fromDelimited(wide);
  assert.equal(rWide.ok, false);
  assert.match(rWide.error, /50/);

  // Over maxRows (2,000)
  const tall = Array.from({ length: 2001 }, (_, i) => `r${i},v`).join('\n');
  const rTall = tables.fromDelimited(tall);
  assert.equal(rTall.ok, false);
  assert.match(rTall.error, /2,000/);

  // Exact limit 2,000 rows succeeds
  const okTall = Array.from({ length: 2000 }, (_, i) => `r${i},v`).join('\n');
  const rOk = tables.fromDelimited(okTall);
  assert.equal(rOk.ok, true);
  assert.equal(rOk.rows, 2000);

  // Quadratic output amplification guard (maxOutput = 1,000,000)
  const ampRows = [`${'x'.repeat(1000)},b`, ...Array.from({ length: 1999 }, () => 'a,b')].join('\n');
  assert.ok(ampRows.length < tables.LIMITS.maxInput);
  const rAmp = tables.fromDelimited(ampRows);
  assert.equal(rAmp.ok, false);
  assert.equal(rAmp.error, 'Formatted table exceeds the maximum size.');

  const ampTable = `| ${'x'.repeat(1000)} | b |\n| --- | --- |\n${Array.from({ length: 1200 }, () => '| a | b |').join('\n')}`;
  assert.equal(tables.formatTable(ampTable), null);
  assert.equal(tables.formatAt(ampTable, 2), null);
});

test('fromDelimited: BOM stripping, backslash-before-pipe escaping, U+2028/U+2029, and TSV inch marks', () => {
  // Leading UTF-8 BOM stripped cleanly for both CSV and TSV
  const bomCsv = '\uFEFFName,Val\nA,1';
  const rBom = tables.fromDelimited(bomCsv);
  assert.equal(rBom.ok, true);
  assert.ok(!rBom.text.includes('\uFEFF'));
  assert.equal(rBom.text, '| Name | Val |\n| ---- | --- |\n| A    | 1   |');

  // Backslash immediately before pipe round-trips cleanly without splitting cells
  const bsPipe = 'Col1,Col2\nfoo\\|bar,ok\na\u2028b\u2029c,done';
  const rBs = tables.fromDelimited(bsPipe);
  assert.equal(rBs.ok, true);
  assert.ok(!rBs.text.includes('\u2028') && !rBs.text.includes('\u2029'));
  const lines = rBs.text.split('\n');
  assert.equal(tables.splitRowCells(lines[2]).length, 2, 'splitRowCells keeps 2 columns for foo\\|bar');
  const [parsed] = markdown.parse(rBs.text);
  assert.equal(parsed.rows[0].length, 2, 'markdown.js keeps 2 columns for foo\\|bar');
  assert.equal(parsed.rows[1][0][0].value, 'a b c');

  // Mid-field quote (inch mark) in TSV does not break TSV auto-detection
  const tsvInch = '12" pipe\tA,B\n6" tube\tC,D';
  const rTsv = tables.fromDelimited(tsvInch);
  assert.equal(rTsv.ok, true);
  assert.equal(rTsv.cols, 2);
  assert.equal(rTsv.text, '| 12" pipe | A,B |\n| -------- | --- |\n| 6" tube  | C,D |');
});

// ---- static security & wiring checks -------------------------------------

test('tables.js is pure, zero-DOM, and scans lines in place inside findTableAt', () => {
  const src = read('js/core/tables.js');
  assert.doesNotMatch(src, /\b(document|window|innerHTML|outerHTML|insertAdjacentHTML|DOMParser|eval|Function|localStorage|sessionStorage|console\.)\b/);
  const findStart = src.indexOf('function findTableAt(');
  const findEnd = src.indexOf('function parseAlignment(');
  assert.ok(findStart > 0 && findEnd > findStart);
  const findBody = src.slice(findStart, findEnd);
  assert.doesNotMatch(findBody, /\.split\(/, 'findTableAt scans lines in place without splitting the whole note');
});

test('index.html loads tables.js once after texttools.js and before app.js, and dom.js SAFE_ATTR is unchanged', () => {
  const html = read('index.html').replace(/\?v=[0-9.]+"/g, '"');
  assert.equal(html.split('<script src="js/core/tables.js"></script>').length - 1, 1);
  assert.ok(html.indexOf('js/core/texttools.js') < html.indexOf('js/core/tables.js'));
  assert.ok(html.indexOf('js/core/tables.js') < html.indexOf('js/app.js'));
  const dom = read('js/ui/dom.js');
  assert.ok(dom.includes('const SAFE_ATTR = /^(class|id|type|role|title|href|target|rel|download|start|tabindex|for|name|value|placeholder|autocomplete|maxlength|hidden|checked|disabled|aria-[a-z-]+|data-[a-z0-9-]+)$/;'));
});

test('app.js registers all table & CSV/TSV palette commands via arrow functions and keeps CSV dialog sensitive', () => {
  const app = read('js/app.js');
  for (const snippet of [
    "C('Format', 'Format table', () => runTableEdit('formatAt'), null, markdownEditable),",
    "C('Format', 'Table: add row below', () => runTableEdit('addRowBelow'), null, markdownEditable),",
    "C('Format', 'Table: delete row', () => runTableEdit('deleteRow'), null, markdownEditable),",
    "C('Format', 'Table: add column right', () => runTableEdit('addColumnRight'), null, markdownEditable),",
    "C('Format', 'Table: delete column', () => runTableEdit('deleteColumn'), null, markdownEditable),",
    "C('Insert', 'Convert selection to table (CSV/TSV)', () => convertSelectionToTable(), null, markdownEditable && els.editor.selectionStart !== els.editor.selectionEnd),",
    "C('Insert', 'Insert table from CSV/TSV…', () => insertTableFromDelimitedDialog(), null, markdownEditable),",
  ]) {
    assert.ok(app.includes(snippet), snippet);
  }
  assert.doesNotMatch(app, /,\s*(runTableEdit|convertSelectionToTable|insertTableFromDelimitedDialog)\s*[,)]/);

  const a = app.indexOf('// ----------------------------------------------------------- table tools');
  const b = app.indexOf('// -------------------------------------------------------- security tools');
  assert.ok(a > 0 && b > a);
  const tblCode = app.slice(a, b);
  assert.match(tblCode, /const TABLE_OPS = Object\.freeze\(/);
  assert.doesNotMatch(tblCode, /tables\[op\]/, 'uses explicit allow-list instead of dynamic dispatch');
  assert.match(tblCode, /value\.slice\(res\.start, res\.end\) === res\.text/);
  assert.match(tblCode, /Table is already formatted\./);
  assert.match(tblCode, /autocomplete: 'off'/);
  assert.match(tblCode, /input\.spellcheck = false;/);
  assert.match(tblCode, /className: 'wide csv-dialog'/);
  assert.match(tblCode, /sensitive: true/);
  assert.match(tblCode, /input\.value = '';/);
  assert.match(tblCode, /gen !== M\.gen \|\| lgen !== lockGen \|\| appLocked\(\)/);
  assert.doesNotMatch(tblCode, /innerHTML|outerHTML|insertAdjacentHTML|setAttribute\('style'|console\./);

  // jumpFootnote respects reducedMotion and moves keyboard focus
  const jStart = app.indexOf('function jumpFootnote(');
  const jEnd = app.indexOf('function renderCtx(', jStart);
  assert.ok(jStart > 0 && jEnd > jStart);
  const jCode = app.slice(jStart, jEnd);
  assert.match(jCode, /reducedMotion\.matches \? 'auto' : 'smooth'/);
  assert.match(jCode, /focus\(\{ preventScroll: true \}\)/);
});

test('fromDelimited: semicolon CSV, as Excel writes it where the comma is the decimal sign', () => {
  const first = (src, opts) => { const r = tables.fromDelimited(src, opts); assert.equal(r.ok, true, src); return [r.cols, r.text.split('\n')[0]]; };
  const r = tables.fromDelimited('Nome;Prezzo;Note\r\nMela;1,50;"rossa; dolce"\r\nPera;2,00;\r\n');
  assert.deepEqual([r.ok, r.cols, r.rows], [true, 3, 3]);
  assert.match(r.text, /\| Mela \| 1,50 +\| rossa; dolce \|/);
  assert.deepEqual(first('1,5;2,3'), [2, '| 1,5 | 2,3 |']);
  assert.deepEqual(first('Rossi, Mario;Roma\nVerdi;Milano'), [2, '| Rossi, Mario | Roma   |'], 'the sign every row has the same number of times');
  assert.deepEqual(first('a;b', { delimiter: ';' }), [2, '| a   | b   |']);
  // Commas and tabs are still found as before.
  assert.equal(first('a,b;c,d')[0], 3);
  assert.equal(first('name,note\nx,one; two')[0], 2);
  assert.equal(first('1,2,3\n4,5,6')[0], 3);
  assert.equal(first('a\tb;c\n1\t2')[0], 2);
  assert.equal(first('a,b;c')[0], 2);
});

test('one dash in a separator cell: the table is found and formatted', () => {
  const src = '| a | b |\n|-|:-:|\n| - | - |\n| 1 | 2 |';
  const res = tables.formatAt(src, src.length - 3);
  assert.equal(res.text, '| a   | b     |\n| --- | :---: |\n| -   | -     |\n| 1   | 2     |');
  assert.equal(tables.findTableAt('a | b\n-', 1), null);
});
