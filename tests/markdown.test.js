'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { parse, parseInline, safeUrl } = require('../js/core/markdown.js');

const textOf = (nodes) => nodes.map((n) => (n.type === 'text' || n.type === 'code' ? n.value : n.children ? textOf(n.children) : '')).join('');

test('parses headings, paragraphs and code fences', () => {
  const ast = parse('# Title\n\nHello\nworld\n\n```js\nconst a = 1;\n```');
  assert.equal(ast[0].type, 'heading');
  assert.equal(ast[0].level, 1);
  assert.equal(ast[1].type, 'paragraph');
  assert.deepEqual(ast[1].children.map((n) => n.type), ['text', 'br', 'text']);
  assert.deepEqual(ast[2], { type: 'code', lang: 'js', text: 'const a = 1;', line: 5 });
});

test('parses task lists with source line numbers', () => {
  const ast = parse('intro\n\n- [ ] one\n- [x] two\n- plain');
  const list = ast[1];
  assert.equal(list.type, 'list');
  assert.deepEqual(list.items.map((i) => [i.task, i.line]), [[false, 2], [true, 3], [null, 4]]);
});

test('parses tables with alignment', () => {
  const ast = parse('| a | b |\n| :-- | --: |\n| 1 | 2 |');
  assert.equal(ast[0].type, 'table');
  assert.deepEqual(ast[0].aligns, ['left', 'right']);
  assert.equal(ast[0].rows.length, 1);
});

test('parses inline marks, wiki links and tags', () => {
  const nodes = parseInline('**bold** *it* ~~gone~~ ==hi== `x` [[Ideas|my ideas]] #todo #ff00aa');
  const types = nodes.filter((n) => n.type !== 'text').map((n) => n.type);
  assert.deepEqual(types, ['strong', 'em', 'del', 'mark', 'code', 'wiki', 'tag']);
  const wiki = nodes.find((n) => n.type === 'wiki');
  assert.deepEqual([wiki.target, wiki.label], ['Ideas', 'my ideas']);
});

test('raw HTML is kept as plain text, never markup', () => {
  const payload = '<img src=x onerror=alert(1)><script>alert(1)</script>';
  const ast = parse(payload);
  assert.equal(ast[0].type, 'paragraph');
  assert.equal(textOf(ast[0].children), payload);
});

test('only http, https and mailto links become links', () => {
  for (const bad of ['javascript:alert(1)', 'JaVaScRiPt:alert(1)', 'data:text/html,<b>x</b>', 'vbscript:x', '//evil.example', 'file:///etc/passwd']) {
    assert.equal(safeUrl(bad), null, bad);
    const nodes = parseInline(`[click](${bad})`);
    assert.ok(!nodes.some((n) => n.type === 'link'), bad);
  }
  assert.equal(safeUrl('https://example.com/a b'), null);
  assert.equal(safeUrl('https://example.com/x'), 'https://example.com/x');
  assert.equal(parseInline('see https://example.com/page.').find((n) => n.type === 'link').href, 'https://example.com/page');
});

test('very long lines are not inline-parsed (bounded work)', () => {
  const long = '**a'.repeat(3000);
  const nodes = parseInline(long);
  assert.deepEqual(nodes, [{ type: 'text', value: long }]);
});

test('deeply nested quotes are bounded', () => {
  const ast = parse('>'.repeat(50) + ' deep');
  let depth = 0;
  let node = ast[0];
  while (node && node.type === 'quote') { depth++; node = node.children[0]; }
  assert.ok(depth <= 9);
});

test('escaped characters stay literal', () => {
  assert.equal(textOf(parseInline('\\*not em\\* \\#nottag')), '*not em* #nottag');
});

test('CVE, CWE and ATT&CK IDs become reference links with fixed URLs', () => {
  const nodes = parseInline('cve-2021-44228, T1059.001, TA0001 and CWE-079.');
  const refs = nodes.filter((n) => n.type === 'ref');
  assert.deepEqual(refs.map((r) => [r.kind, r.id, r.href]), [
    ['cve', 'CVE-2021-44228', 'https://nvd.nist.gov/vuln/detail/CVE-2021-44228'],
    ['technique', 'T1059.001', 'https://attack.mitre.org/techniques/T1059/001/'],
    ['tactic', 'TA0001', 'https://attack.mitre.org/tactics/TA0001/'],
    ['cwe', 'CWE-079', 'https://cwe.mitre.org/data/definitions/79.html'],
  ]);
  assert.equal(textOf(nodes), 'cve-2021-44228, T1059.001, TA0001 and CWE-079.');
});

test('reference IDs need word boundaries and stay out of code', () => {
  for (const src of ['XCVE-2024-1234', 'CVE-2024-12', 'T12345', 'aT1059', 't1059', 'CVE-2024-1234x', '`CVE-2024-1234`']) {
    assert.ok(!parseInline(src).some((n) => n.type === 'ref'), src);
  }
});

test('refUrl only accepts known kinds and full IDs', () => {
  const { refUrl } = require('../js/core/markdown.js');
  assert.equal(refUrl('cve', 'CVE-2024-3094'), 'https://nvd.nist.gov/vuln/detail/CVE-2024-3094');
  assert.equal(refUrl('cve', 'CVE-2024-3094/../../x'), null);
  assert.equal(refUrl('cve', 'CVE-24-1'), null);
  assert.equal(refUrl('__proto__', 'CVE-2024-3094'), null);
  assert.equal(refUrl('technique', 'T1059.001?x=1'), null);
  assert.equal(refUrl('cwe', 42), null);
});

test('link labels never contain nested links, tags or references', () => {
  const [link] = parseInline('[CVE-2024-3094 #tag https://x.example CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H](https://example.com)');
  assert.equal(link.type, 'link');
  assert.deepEqual(link.children, [{ type: 'text', value: 'CVE-2024-3094 #tag https://x.example CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H' }]);
  const [strongLink] = parseInline('[**T1059**](https://example.com)');
  assert.equal(strongLink.children[0].type, 'strong');
  assert.deepEqual(strongLink.children[0].children, [{ type: 'text', value: 'T1059' }]);
});

test('CVSS vectors become cvss nodes', () => {
  const v = 'CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H';
  const nodes = parseInline(`Score ${v}, done`);
  assert.deepEqual(nodes[1], { type: 'cvss', vector: v });
  assert.ok(!parseInline(`x${v}`).some((n) => n.type === 'cvss'));
});

// ---- ==highlight== (the parser already produced a mark node; these tests pin the rules) ----

const marks = (nodes) => nodes.filter((n) => n.type === 'mark');
const typesOf = (nodes) => nodes.map((n) => n.type);

test('highlight: ==text== becomes a mark node with the inner text', () => {
  const nodes = parseInline('a ==hot== b');
  assert.deepEqual(typesOf(nodes), ['text', 'mark', 'text']);
  assert.equal(textOf(marks(nodes)[0].children), 'hot');
  assert.equal(nodes[0].value, 'a ');
  assert.equal(nodes[2].value, ' b');
});

test('highlight: several marks on a line, and a mark inside a paragraph, list item, heading and table cell', () => {
  assert.equal(marks(parseInline('==a== and ==b==')).length, 2);
  const para = parse('x ==y== z')[0];
  assert.equal(marks(para.children).length, 1);
  assert.equal(marks(parse('- ==y==')[0].items[0].children).length, 1);
  assert.equal(marks(parse('# ==y==')[0].children).length, 1);
  assert.equal(marks(parse('| h |\n| --- |\n| ==y== |')[0].rows[0][0]).length, 1);
});

test('highlight: not inside code spans or code blocks', () => {
  const span = parseInline('`==x==`');
  assert.deepEqual(typesOf(span), ['code']);
  assert.equal(span[0].value, '==x==');
  const block = parse('```\n==x==\n```')[0];
  assert.equal(block.type, 'code');
  assert.equal(block.text, '==x==');
  assert.equal(marks(parseInline('a `==` b ==c==')).length, 1);
});

test('highlight: no closing == on the same line stays literal', () => {
  for (const src of ['==open', 'a ==open b', '== x', 'x ==y', '==a\nb==']) {
    const nodes = parse(src)[0].children || parseInline(src);
    const all = JSON.stringify(nodes);
    assert.ok(!all.includes('"mark"'), src);
    assert.equal(textOf(nodes.filter((n) => n.type === 'text' || n.type === 'br')), src.replace('\n', ''), src);
  }
  const two = parse('==a\nb==')[0].children;
  assert.deepEqual(typesOf(two), ['text', 'br', 'text']);
});

test('highlight: an empty ==== and spaces next to the markers stay literal', () => {
  for (const src of ['====', '== ==', '== a ==', '==a ==', '== a==']) {
    const nodes = parseInline(src);
    assert.deepEqual(typesOf(nodes), ['text'], src);
    assert.equal(nodes[0].value, src, src);
  }
});

test('highlight: nests with bold, italic and strikethrough like strikethrough does', () => {
  const strongIn = marks(parseInline('==**b**=='))[0];
  assert.deepEqual(typesOf(strongIn.children), ['strong']);
  const emIn = marks(parseInline('==*i* and x=='))[0];
  assert.deepEqual(typesOf(emIn.children), ['em', 'text']);
  const delIn = marks(parseInline('==~~d~~=='))[0];
  assert.deepEqual(typesOf(delIn.children), ['del']);
  const inStrong = parseInline('**==m==**')[0];
  assert.equal(inStrong.type, 'strong');
  assert.deepEqual(typesOf(inStrong.children), ['mark']);
  const inDel = parseInline('~~==m==~~')[0];
  assert.deepEqual(typesOf(inDel.children), ['mark']);
  const inEm = parseInline('*==m==*')[0];
  assert.deepEqual(typesOf(inEm.children), ['mark']);
});

test('highlight: an escaped marker is literal; a link label may hold a mark', () => {
  const escaped = parseInline('\\==a==');
  assert.equal(marks(escaped).length, 0);
  assert.equal(textOf(escaped), '==a==');
  const link = parseInline('[==a==](https://example.com)')[0];
  assert.equal(link.type, 'link');
  assert.deepEqual(typesOf(link.children), ['mark']);
});

test('highlight: a mark holds no raw HTML, only nodes', () => {
  const m = marks(parseInline('==<b>x</b>=='))[0];
  assert.equal(textOf(m.children), '<b>x</b>');
  assert.deepEqual(typesOf(m.children), ['text']);
});

test('highlight: hostile lines of = parse fast (20,000 =, 5,000 =, and ==a repeats)', () => {
  const inputs = [
    '='.repeat(20000), '='.repeat(5000), '='.repeat(4999), `${'==a '.repeat(1249)}`, `==${'x '.repeat(2400)}`, '= '.repeat(2400), `${'=='.repeat(2400)}x`,
    `${'a==b '.repeat(990)}`,
  ];
  for (const src of inputs) {
    const t0 = process.hrtime.bigint();
    parse(src);
    const ms = Number(process.hrtime.bigint() - t0) / 1e6;
    // Typically a few ms; the limit is wide so a busy machine does not fail it, and a quadratic regression still does.
    assert.ok(ms < 1000, `${src.slice(0, 12)}... (${src.length}) took ${ms} ms`);
  }
  const long = parse('='.repeat(20000))[0];
  assert.equal(textOf(long.children), '='.repeat(20000)); // over the inline limit: plain text
});

// ------------------------------------------------------------ images in notes

const IMG = '0123456789abcdef0123456789abcdef';
const hasImage = (nodes) => nodes.some((n) => n.type === 'image' || (Array.isArray(n.children) && hasImage(n.children)));
const blockHasImage = (blocks) => JSON.stringify(blocks).includes('"type":"image"');

test('the one image form parses to an image node that holds an id and a description, never an address', () => {
  assert.deepEqual(parseInline(`![Login page](cyberpad-image:${IMG})`), [{ type: 'image', id: IMG, alt: 'Login page' }]);
  assert.deepEqual(parseInline(`see ![shot](cyberpad-image:${IMG}) here`), [
    { type: 'text', value: 'see ' }, { type: 'image', id: IMG, alt: 'shot' }, { type: 'text', value: ' here' },
  ]);
  assert.deepEqual(parseInline(`![](cyberpad-image:${IMG})`), [{ type: 'image', id: IMG, alt: '' }], 'the description may be empty');
  // The description is text as written: nothing in it is parsed.
  assert.deepEqual(parseInline(`![**b** <img src=x onerror=1> #tag CVE-2024-12345](cyberpad-image:${IMG})`), [
    { type: 'image', id: IMG, alt: '**b** <img src=x onerror=1> #tag CVE-2024-12345' },
  ]);
  assert.deepEqual(Object.keys(parseInline(`![a](cyberpad-image:${IMG})`)[0]), ['type', 'id', 'alt']);
  // In a paragraph, a heading, a list item, a quote and a table cell.
  for (const src of [`![a](cyberpad-image:${IMG})`, `# ![a](cyberpad-image:${IMG})`, `- ![a](cyberpad-image:${IMG})`, `> ![a](cyberpad-image:${IMG})`, `| x |\n| --- |\n| ![a](cyberpad-image:${IMG}) |`]) {
    assert.ok(blockHasImage(parse(src)), src);
  }
  // Inside emphasis it is still an image; inside a link's label, a code span or a code fence it is not.
  assert.ok(hasImage(parseInline(`**![a](cyberpad-image:${IMG})**`)));
  // A picture is never inside a link: the brackets of a link's label end at the image's own.
  const inLink = parseInline(`[![a](cyberpad-image:${IMG})](https://example.com)`);
  assert.deepEqual(inLink.map((n) => n.type), ['text', 'image', 'text', 'link', 'text']);
  assert.ok(inLink.filter((n) => n.type === 'link').every((n) => !hasImage(n.children)));
  assert.deepEqual(parseInline(`\`![a](cyberpad-image:${IMG})\``), [{ type: 'code', value: `![a](cyberpad-image:${IMG})` }]);
  assert.ok(!blockHasImage(parse(`\`\`\`\n![a](cyberpad-image:${IMG})\n\`\`\``)));
  // An escaped "!" or "[" keeps it text.
  assert.ok(!hasImage(parseInline(`\\![a](cyberpad-image:${IMG})`)));
  assert.ok(!hasImage(parseInline(`!\\[a](cyberpad-image:${IMG})`)));
});

test('every other image syntax stays exactly what it was before images existed', () => {
  // A web address after "!" was, and is, a "!" followed by an ordinary link: never a picture.
  assert.deepEqual(parseInline('![x](https://example.com/a.png)'), [
    { type: 'text', value: '!' },
    { type: 'link', href: 'https://example.com/a.png', children: [{ type: 'text', value: 'x' }] },
  ]);
  assert.deepEqual(parseInline('![x](http://example.com/a.png)'), [
    { type: 'text', value: '!' },
    { type: 'link', href: 'http://example.com/a.png', children: [{ type: 'text', value: 'x' }] },
  ]);
  // Everything else is plain text, character for character.
  const texts = [
    '![x](data:image/png;base64,iVBORw0KGgo=)',
    '![x](data:image/svg+xml,<svg onload=alert(1)>)',
    '![x](blob:null/0123456789abcdef0123456789abcdef)',
    '![x](file:///C:/Windows/win.ini)',
    '![x](file://server/share/a.png)',
    '![x](javascript:alert(1))',
    '![x](vbscript:msgbox(1))',
    '![x](//example.com/a.png)',
    '![x](/a.png)',
    '![x](a.png)',
    '![x](ftp://example.com/a.png)',
    `![x](cyberpad-image:${IMG.toUpperCase()})`,
    `![x](cyberpad-image:${IMG.slice(0, 31)}G)`,
    `![x](cyberpad-image:${IMG.slice(1)})`,
    `![x](cyberpad-image:${IMG}0)`,
    `![x](cyberpad-image:${IMG}00000000000000000000000000000000)`,
    '![x](cyberpad-image:)',
    `![x](CYBERPAD-IMAGE:${IMG})`,
    `![x](Cyberpad-Image:${IMG})`,
    `![x](cyberpad-image://${IMG})`,
    `![x](cyberpad-image:${IMG}?a=1)`,
    `![x](cyberpad-image:${IMG}#frag)`,
    `![x](cyberpad-image:${IMG} "title")`,
    `![x]( cyberpad-image:${IMG})`,
    `![x](cyberpad-image:${IMG} )`,
    `![x](cyberpad-image: ${IMG})`,
    `![x](cyberpad-image:${IMG.slice(0, 16)} ${IMG.slice(16)})`,
    `![x] (cyberpad-image:${IMG})`,
    `! [x](cyberpad-image:${IMG})`,
    `![x](cyberpad-image:${IMG}`,
    `![x(cyberpad-image:${IMG})`,
    `![a[b]](cyberpad-image:${IMG})`,
    `![a]b](cyberpad-image:${IMG})`,
    `![a[](cyberpad-image:${IMG})`,
    `![${'x'.repeat(201)}](cyberpad-image:${IMG})`,
    `![x][cyberpad-image:${IMG}]`,
    `<img src="cyberpad-image:${IMG}">`,
  ];
  for (const src of texts) {
    const nodes = parseInline(src);
    assert.ok(!hasImage(nodes), src);
    assert.ok(nodes.every((n) => n.type !== 'link'), `${src}: no link either`);
    assert.equal(textOf(nodes), src, `${src}: the text is kept as written`);
  }
  // Where a web address stands inside such a text it is linked as any web address is, and still nothing is a picture.
  for (const src of ['![x](blob:https://example.com/0123456789abcdef)', '<img src="https://example.com/a.png" onerror="alert(1)">', '<svg><image href="https://example.com/a.png"/></svg>']) {
    const nodes = parseInline(src);
    assert.ok(!hasImage(nodes), src);
    assert.equal(textOf(nodes), src);
    for (const n of nodes) if (n.type === 'link') assert.match(n.href, /^https:[/][/]example[.]com[/]/);
  }
  // A [[wiki link]] after "!" is still a wiki link, as before; it is not a picture.
  assert.ok(!hasImage(parseInline(`![[a]](cyberpad-image:${IMG})`)));
  // A description cannot run over a line.
  assert.ok(!blockHasImage(parse(`![a\nb](cyberpad-image:${IMG})`)));
  // The parser hands out no address of any kind for an image: the node has an id and nothing to load.
  const all = JSON.stringify(parse(texts.join('\n\n')));
  assert.ok(!all.includes('"type":"image"'));
});

test('the image form is bounded: adversarial brackets and long lines take linear time', () => {
  const inputs = [
    '!['.repeat(2400),
    `${'!['.repeat(1000)}${'](cyberpad-image:'.repeat(100)}`,
    `![${'a'.repeat(199)}`.repeat(24),
    `![a](cyberpad-image:${'0'.repeat(31)}`.repeat(90),
    `![a](cyberpad-image:${IMG})`.repeat(90),
    `!${'['.repeat(4900)}`,
    `![${']'.repeat(4900)}`,
  ];
  for (const src of inputs) {
    assert.ok(src.length <= 5000, 'within the inline limit, so it is really parsed');
    const t0 = process.hrtime.bigint();
    parseInline(src);
    const ms = Number(process.hrtime.bigint() - t0) / 1e6;
    assert.ok(ms < 1000, `${src.slice(0, 16)}... (${src.length}) took ${ms} ms`);
  }
  assert.equal(parseInline(`![a](cyberpad-image:${IMG})`.repeat(90)).filter((n) => n.type === 'image').length, 90);
  // Over the inline limit a line is plain text, images included.
  const long = `${'x'.repeat(5000)} ![a](cyberpad-image:${IMG})`;
  assert.deepEqual(parseInline(long), [{ type: 'text', value: long }]);
});

// ------------------------------------------------------------ math formulas

const mathNodes = (nodes) => nodes.filter((n) => n.type === 'math');

test('math: inline $...$ produces math nodes and shields inner markup', () => {
  assert.deepEqual(parseInline('see $x^2$ here'), [
    { type: 'text', value: 'see ' },
    { type: 'math', display: false, source: 'x^2' },
    { type: 'text', value: ' here' },
  ]);
  assert.deepEqual(mathNodes(parseInline('$x$, $y$, and $z$.')).map((n) => n.source), ['x', 'y', 'z']);
  assert.deepEqual(mathNodes(parseInline('($x$) Is $x = 1$? Look: $x = 2$!')).map((n) => n.source), ['x', 'x = 1', 'x = 2']);
  assert.deepEqual(mathNodes(parseInline('$1 + 2 = 3$ and $-1$')).map((n) => n.source), ['1 + 2 = 3', '-1']);
  // Underscores, asterisks, marks, strikethrough, links and tags inside a formula stay part of the formula.
  for (const src of ['a_1 + b_2', 'a * b * c', 'a == b', 'a ~~ b', '\\#1', '[0, 1]']) {
    assert.deepEqual(parseInline(`$${src}$`), [{ type: 'math', display: false, source: src }], src);
  }
  // Escaped dollar signs inside and outside formulas, and an escaped backslash before a formula.
  assert.deepEqual(parseInline('$\\$5$ and $\\$$'), [
    { type: 'math', display: false, source: '\\$5' },
    { type: 'text', value: ' and ' },
    { type: 'math', display: false, source: '\\$' },
  ]);
  assert.deepEqual(parseInline('\\$5 and $x$'), [
    { type: 'text', value: '$5 and ' },
    { type: 'math', display: false, source: 'x' },
  ]);
  assert.deepEqual(parseInline('\\\\$x$'), [
    { type: 'text', value: '\\' },
    { type: 'math', display: false, source: 'x' },
  ]);
  // Works inside emphasis, links, headings, lists, block quotes and table cells.
  assert.equal(parseInline('**$x$**')[0].children[0].type, 'math');
  assert.equal(parseInline('[$x$](https://example.com)')[0].children[0].type, 'math');
  assert.equal(parse('# $x$')[0].children[0].type, 'math');
  assert.equal(parse('- $x$')[0].items[0].children[0].type, 'math');
  assert.equal(parse('> $x$')[0].children[0].children[0].type, 'math');
  assert.equal(parse('| h |\n| --- |\n| $x$ |')[0].rows[0][0][0].type, 'math');
});

test('math: prices, shell variables, spaces and multiline spans stay literal text', () => {
  const plain = [
    '$5 and $10',
    '$100',
    'from $5.00 to $10.00.',
    '$5-$10',
    '($5)($10)',
    '$HOME and $PATH',
    '$HOME:$PATH',
    '$HOME/$USER',
    '$1 and $2',
    '$1,$2',
    '$(cmd1) $(cmd2)',
    '$(a)$(b)',
    '${FOO} ${BAR}',
    '${FOO}${BAR}',
    '$? and $# and $! and $@ and $*',
    'foo$bar$',
    '$x$y',
    '$x$2',
    '$ x$',
    '$x $',
    '$ x $',
    '$ $',
    '$$',
    'a $$ b',
    '\\$x\\$',
  ];
  for (const src of plain) {
    const nodes = parseInline(src);
    assert.equal(mathNodes(nodes).length, 0, src);
    assert.equal(textOf(nodes), src.replace(/\\\$/g, '$'), src);
  }
  // A price before a real formula leaves the price alone and reads the formula.
  assert.deepEqual(parseInline('$5 and $x$'), [
    { type: 'text', value: '$5 and ' },
    { type: 'math', display: false, source: 'x' },
  ]);
  // Inline formulas do not cross a line break.
  const multi = parse('$a\nb$')[0].children;
  assert.equal(mathNodes(multi).length, 0);
  assert.deepEqual(multi.map((n) => n.type), ['text', 'br', 'text']);
});

test('math: nothing is a formula inside inline code or fenced code blocks', () => {
  assert.deepEqual(parseInline('`$x$`'), [{ type: 'code', value: '$x$' }]);
  assert.deepEqual(parseInline('$5 and `$`'), [
    { type: 'text', value: '$5 and ' },
    { type: 'code', value: '$' },
  ]);
  assert.deepEqual(parseInline('$a and `x$` and $b$'), [
    { type: 'text', value: '$a and ' },
    { type: 'code', value: 'x$' },
    { type: 'text', value: ' and ' },
    { type: 'math', display: false, source: 'b' },
  ]);
  assert.deepEqual(parseInline('`$` and $x$'), [
    { type: 'code', value: '$' },
    { type: 'text', value: ' and ' },
    { type: 'math', display: false, source: 'x' },
  ]);
  // Inline math never crosses a backtick, preventing desync with inline code spans.
  for (const src of ['$a`$ and `x$`', '$a` and `x$`']) {
    const nodes = parseInline(src);
    assert.equal(mathNodes(nodes).length, 0, src);
    assert.ok(nodes.some((n) => n.type === 'code'), src);
  }
  const code = parse('```\n$x$\n$$\nx^2\n$$\n```');
  assert.equal(code.length, 1);
  assert.equal(code[0].type, 'code');
});

test('math: $$ blocks, one-line $$ ... $$ and fenced math blocks', () => {
  assert.deepEqual(parse('$$\nE = mc^2\n$$'), [{ type: 'math', display: true, source: 'E = mc^2' }]);
  assert.deepEqual(parse('  $$  \n\\frac{a}{b}\n  $$  '), [{ type: 'math', display: true, source: '\\frac{a}{b}' }]);
  assert.deepEqual(parse('$$ E = mc^2 $$'), [{ type: 'math', display: true, source: 'E = mc^2' }]);
  assert.deepEqual(parse('$$x$$'), [{ type: 'math', display: true, source: 'x' }]);
  assert.deepEqual(parse('```math\n\\sum_{i=1}^n i\n```'), [{ type: 'math', display: true, source: '\\sum_{i=1}^n i' }]);
  assert.deepEqual(parse('~~~math\nx^2\n~~~'), [{ type: 'math', display: true, source: 'x^2' }]);
  // Paragraph immediately followed by a $$ block splits cleanly.
  const split = parse('Intro\n$$\nx^2\n$$');
  assert.deepEqual(split.map((b) => b.type), ['paragraph', 'math']);
  // Inside a block quote.
  const quoted = parse('> $$\n> x^2\n> $$');
  assert.equal(quoted[0].type, 'quote');
  assert.deepEqual(quoted[0].children, [{ type: 'math', display: true, source: 'x^2' }]);
  // Unclosed $$ stays text and swallows nothing after it.
  const unclosed = parse('$$\nx^2\n\n# Heading');
  assert.deepEqual(unclosed.map((b) => b.type), ['paragraph', 'heading']);
  // Malformed one-line $$ stays paragraph text.
  for (const src of ['$$$$', '$$  $$', '$$$x$$$', '$$a$$ and $$b$$', '$$x\\$$']) {
    const ast = parse(src);
    assert.equal(ast[0].type, 'paragraph', src);
  }
});

test('math: { math: false } turns off every formula form', () => {
  assert.deepEqual(parseInline('$x^2$', { math: false }), [{ type: 'text', value: '$x^2$' }]);
  assert.deepEqual(parseInline('\\$5', { math: false }), [{ type: 'text', value: '\\$5' }]);
  assert.equal(parse('$$\nx^2\n$$', { math: false })[0].type, 'paragraph');
  assert.equal(parse('$$ x^2 $$', { math: false })[0].type, 'paragraph');
  assert.deepEqual(parse('```math\nx^2\n```', { math: false }), [{ type: 'code', lang: 'math', text: 'x^2', line: 0 }]);
});

test('math: hostile dollar lines and unclosed $$ blocks stay linear time', () => {
  const lines = ['$'.repeat(5000), '$a '.repeat(1200), 'a$b '.repeat(1000), `${'$$ '.repeat(1200)}x`, '`$'.repeat(2400)];
  for (const src of lines) {
    const t0 = process.hrtime.bigint();
    parseInline(src);
    const ms = Number(process.hrtime.bigint() - t0) / 1e6;
    assert.ok(ms < 1000, `${src.slice(0, 12)}... took ${ms} ms`);
  }
  const many = `${'$$\na\n'.repeat(2000)}end`;
  const t0 = process.hrtime.bigint();
  parse(many);
  const ms = Number(process.hrtime.bigint() - t0) / 1e6;
  assert.ok(ms < 1000, `many $$ took ${ms} ms`);
});
