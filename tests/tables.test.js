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
  assert.deepEqual({ ...tables.LIMITS }, { maxCols: 50, maxRows: 2000, maxInput: 500000 });
});

// ---- splitRowCells -------------------------------------------------------

test('splitRowCells: trims outer pipes and cells, keeps code-span and escaped pipes intact', () => {
  assert.deepEqual(tables.splitRowCells('| a | b | c |'), ['a', 'b', 'c']);
  assert.deepEqual(tables.splitRowCells('  a | b | c  '), ['a', 'b', 'c']);
  assert.deepEqual(tables.splitRowCells('| `a|b` | ``c|d`` | e \\| f |'), ['`a|b`', '``c|d``', 'e \\| f']);
  assert.deepEqual(tables.splitRowCells('| trailing\\\\|next |'), ['trailing\\\\', 'next']);
  assert.deepEqual(tables.splitRowCells('| unclosed `tick | next |'), ['unclosed `tick', 'next']);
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
  assert.equal(tables.fromDelimited('a,b', { delimiter: ';' }).ok, false);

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
  assert.match(tblCode, /sensitive: true/);
  assert.match(tblCode, /input\.value = '';/);
  assert.match(tblCode, /gen !== M\.gen \|\| lgen !== lockGen \|\| appLocked\(\)/);
  assert.doesNotMatch(tblCode, /innerHTML|outerHTML|insertAdjacentHTML|setAttribute\('style'|console\./);
});
