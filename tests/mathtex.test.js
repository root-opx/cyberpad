'use strict';
// Formulas: the LaTeX reader (js/core/mathtex.js) and the MathML it is drawn as (js/ui/mathml.js).
// The drawing code is run here against a small recording document, so the tests can check, for any input, that
// only the allowed MathML elements and attributes are ever made.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const mathtex = require('../js/core/mathtex.js');
const mathml = require('../js/ui/mathml.js');

const { parse, LIMITS, TABLES } = mathtex;
const read = (p) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
const raw = String.raw;
const NB = '\u00a0';   // no-break space
const AF = '\u2061';   // "apply function"

/** A document that records what is made in it. Nothing else is available to the drawing code. */
function fakeDocument() {
  const calls = { elements: 0, texts: 0 };
  return {
    calls,
    createElementNS(ns, name) {
      calls.elements++;
      return { ns, name, attrs: {}, children: [], setAttribute(k, v) { this.attrs[k] = v; }, appendChild(c) { this.children.push(c); return c; } };
    },
    createTextNode(text) {
      calls.texts++;
      return { text };
    },
  };
}

const serialize = (e) => (typeof e.text === 'string' && !e.name
  ? e.text
  : `<${e.name}${Object.entries(e.attrs).map(([k, v]) => ` ${k}="${v}"`).join('')}>${e.children.map(serialize).join('')}</${e.name}>`);

function draw(source, display = true) {
  const r = parse(source);
  assert.equal(r.ok, true, `${source}: ${r.error}`);
  return serialize(mathml.render(r.tree, { doc: fakeDocument(), display }));
}

const block = (inner) => `<math display="block">${inner}</math>`;
const fails = (source, pattern) => {
  const r = parse(source);
  assert.equal(r.ok, false, `${JSON.stringify(source)} must not be a formula`);
  assert.equal(typeof r.error, 'string');
  assert.ok(Number.isSafeInteger(r.at) && r.at >= 0);
  assert.equal(typeof r.what, 'string');
  assert.ok(r.what.length <= 40);
  assert.ok(!('tree' in r), 'no partial tree');
  if (pattern) assert.match(r.error, pattern, `${JSON.stringify(source)}: ${r.error}`);
  return r;
};

/** Every element and attribute of a drawing is in the two lists, with an allowed value, in the MathML namespace. */
function assertAllowed(el, where) {
  if (!el.name) { assert.equal(typeof el.text, 'string', where); return; }
  assert.equal(el.ns, 'http://www.w3.org/1998/Math/MathML', where);
  assert.ok(mathml.ELEMENTS.includes(el.name), `${where}: element ${el.name}`);
  for (const [k, v] of Object.entries(el.attrs)) {
    assert.ok(Object.prototype.hasOwnProperty.call(mathml.ATTRIBUTES, k), `${where}: attribute ${k}`);
    assert.equal(typeof v, 'string', where);
    if (k === 'aria-label') assert.equal(el.name, 'math', `${where}: the label is on <math> only`);
    else assert.ok(mathml.ATTRIBUTES[k].includes(v), `${where}: ${k}="${v}"`);
  }
  for (const c of el.children) assertAllowed(c, where);
}

test('golden trees: the reader gives plain nodes from a fixed set of types', () => {
  assert.deepEqual(parse('x^2'), {
    ok: true,
    tree: { type: 'row', children: [{ type: 'script', base: { type: 'ident', text: 'x' }, sub: null, sup: { type: 'num', text: '2' }, limits: false }] },
  });
  assert.deepEqual(parse(raw`\frac{a}{b}`).tree.children, [{
    type: 'frac', line: true, mode: null,
    num: { type: 'row', children: [{ type: 'ident', text: 'a' }] },
    den: { type: 'row', children: [{ type: 'ident', text: 'b' }] },
  }]);
  assert.deepEqual(parse(raw`\sum_i`).tree.children, [{
    type: 'script', base: { type: 'op', text: '∑', big: true, limits: true }, sub: { type: 'ident', text: 'i' }, sup: null, limits: 'auto',
  }]);
  assert.deepEqual(parse(raw`\alpha + 3.14`).tree.children, [{ type: 'ident', text: 'α' }, { type: 'op', text: '+' }, { type: 'num', text: '3.14' }]);
  const types = new Set();
  const walk = (n) => {
    if (Array.isArray(n)) { n.forEach(walk); return; }
    if (!n || typeof n !== 'object') return;
    if (typeof n.type === 'string') types.add(n.type);
    Object.values(n).forEach(walk);
  };
  for (const s of [raw`\sqrt[3]{x}`, raw`\left(\frac{a}{b}\right)`, raw`\begin{pmatrix}a&b\\c&d\end{pmatrix}`, raw`\vec{v}\,\text{a}\sin x`, 'x^2 + 1']) walk(parse(s).tree);
  assert.deepEqual([...types].sort(), [...mathtex.NODE_TYPES].sort(), 'every node type is used and no other exists');
  assert.ok(Object.isFrozen(mathtex.NODE_TYPES));
});

test('golden MathML: the representative formulas', () => {
  const golden = [
    ['x^2', '<msup><mi>x</mi><mn>2</mn></msup>'],
    ['a_{ij}', '<msub><mi>a</mi><mrow><mi>i</mi><mi>j</mi></mrow></msub>'],
    ['x_1^2', '<msubsup><mi>x</mi><mn>1</mn><mn>2</mn></msubsup>'],
    [raw`\frac{a}{b}`, '<mfrac><mi>a</mi><mi>b</mi></mfrac>'],
    [raw`\frac12`, '<mfrac><mn>1</mn><mn>2</mn></mfrac>'],
    [raw`\dfrac{a}{b}`, '<mstyle displaystyle="true"><mfrac><mi>a</mi><mi>b</mi></mfrac></mstyle>'],
    [raw`\tfrac{a}{b}`, '<mstyle displaystyle="false"><mfrac><mi>a</mi><mi>b</mi></mfrac></mstyle>'],
    [raw`\binom{n}{k}`, '<mrow><mo stretchy="true" fence="true" form="prefix">(</mo><mfrac linethickness="0"><mi>n</mi><mi>k</mi></mfrac><mo stretchy="true" fence="true" form="postfix">)</mo></mrow>'],
    [raw`\sqrt{x}`, '<msqrt><mi>x</mi></msqrt>'],
    [raw`\sqrt[3]{x}`, '<mroot><mi>x</mi><mn>3</mn></mroot>'],
    [raw`\sum_{i=1}^{n} i^2`, '<munderover><mo>∑</mo><mrow><mi>i</mi><mo>=</mo><mn>1</mn></mrow><mi>n</mi></munderover><msup><mi>i</mi><mn>2</mn></msup>'],
    [raw`\int_0^\infty e^{-x^2}\,dx`, '<msubsup><mo>∫</mo><mn>0</mn><mi mathvariant="normal">∞</mi></msubsup><msup><mi>e</mi><mrow><mo>−</mo><msup><mi>x</mi><mn>2</mn></msup></mrow></msup><mspace width="0.1667em"></mspace><mi>d</mi><mi>x</mi>'],
    [raw`\lim_{x\to 0}`, '<munder><mi mathvariant="normal">lim</mi><mrow><mi>x</mi><mo>→</mo><mn>0</mn></mrow></munder>'],
    [raw`\lim_{x\to 0} \sin x`, `<munder><mi mathvariant="normal">lim</mi><mrow><mi>x</mi><mo>→</mo><mn>0</mn></mrow></munder><mo>${AF}</mo><mspace width="0.1667em"></mspace><mi mathvariant="normal">sin</mi><mo>${AF}</mo><mspace width="0.1667em"></mspace><mi>x</mi>`],
    [raw`\sin(x)`, `<mi mathvariant="normal">sin</mi><mo>${AF}</mo><mo stretchy="false">(</mo><mi>x</mi><mo stretchy="false">)</mo>`],
    [raw`\left( \frac{a}{b} \right)`, '<mrow><mo stretchy="true" fence="true" form="prefix">(</mo><mfrac><mi>a</mi><mi>b</mi></mfrac><mo stretchy="true" fence="true" form="postfix">)</mo></mrow>'],
    [raw`\left. x \right|`, '<mrow><mi>x</mi><mo stretchy="true" fence="true" form="postfix">|</mo></mrow>'],
    [raw`\begin{pmatrix} a & b \\ c & d \end{pmatrix}`, '<mrow><mo stretchy="true" fence="true" form="prefix">(</mo><mtable><mtr><mtd columnalign="center"><mi>a</mi></mtd><mtd columnalign="center"><mi>b</mi></mtd></mtr><mtr><mtd columnalign="center"><mi>c</mi></mtd><mtd columnalign="center"><mi>d</mi></mtd></mtr></mtable><mo stretchy="true" fence="true" form="postfix">)</mo></mrow>'],
    [raw`\begin{cases} 1 & \text{if } x>0 \\ 0 & \text{otherwise} \end{cases}`, `<mrow><mo stretchy="true" fence="true" form="prefix">{</mo><mtable><mtr><mtd columnalign="left"><mn>1</mn></mtd><mtd columnalign="left"><mrow><mtext>if${NB}</mtext><mi>x</mi><mo>></mo><mn>0</mn></mrow></mtd></mtr><mtr><mtd columnalign="left"><mn>0</mn></mtd><mtd columnalign="left"><mtext>otherwise</mtext></mtd></mtr></mtable></mrow>`],
    [raw`\begin{aligned} a &= b \\ &= c \end{aligned}`, '<mtable displaystyle="true"><mtr><mtd columnalign="right"><mi>a</mi></mtd><mtd columnalign="left"><mrow><mo>=</mo><mi>b</mi></mrow></mtd></mtr><mtr><mtd columnalign="right"><mrow></mrow></mtd><mtd columnalign="left"><mrow><mo>=</mo><mi>c</mi></mrow></mtd></mtr></mtable>'],
    [raw`\begin{array}{lr} a & b \end{array}`, '<mtable><mtr><mtd columnalign="left"><mi>a</mi></mtd><mtd columnalign="right"><mi>b</mi></mtd></mtr></mtable>'],
    [raw`\mathbb{R}`, '<mi>ℝ</mi>'],
    [raw`\mathbb{N} \mathcal{L} \mathbf{A1} \mathrm{d}x \mathit{x}`, '<mi>ℕ</mi><mi>ℒ</mi><mrow><mi>𝐀</mi><mn>𝟏</mn></mrow><mi mathvariant="normal">d</mi><mi>x</mi><mi>x</mi>'],
    [raw`\mathrm{kg}`, '<mi mathvariant="normal">kg</mi>'],
    [raw`\vec{v}`, '<mover accent="true"><mi>v</mi><mo stretchy="false">→</mo></mover>'],
    [raw`\overline{ab}`, '<mover accent="true"><mrow><mi>a</mi><mi>b</mi></mrow><mo stretchy="true">‾</mo></mover>'],
    [raw`\underline{x}`, '<munder><mi>x</mi><mo stretchy="true">_</mo></munder>'],
    [raw`\text{if } x>0`, `<mtext>if${NB}</mtext><mi>x</mi><mo>></mo><mn>0</mn>`],
    [raw`\operatorname{rank} A`, `<mi mathvariant="normal">rank</mi><mo>${AF}</mo><mspace width="0.1667em"></mspace><mi>A</mi>`],
    [raw`\alpha\beta\Gamma\Omega`, '<mi>α</mi><mi>β</mi><mi mathvariant="normal">Γ</mi><mi mathvariant="normal">Ω</mi>'],
    [raw`x = \frac{-b \pm \sqrt{b^2 - 4ac}}{2a}`, '<mi>x</mi><mo>=</mo><mfrac><mrow><mo>−</mo><mi>b</mi><mo>±</mo><msqrt><mrow><msup><mi>b</mi><mn>2</mn></msup><mo>−</mo><mn>4</mn><mi>a</mi><mi>c</mi></mrow></msqrt></mrow><mrow><mn>2</mn><mi>a</mi></mrow></mfrac>'],
    [raw`e^{i\pi} + 1 = 0`, '<msup><mi>e</mi><mrow><mi>i</mi><mi>π</mi></mrow></msup><mo>+</mo><mn>1</mn><mo>=</mo><mn>0</mn>'],
    ["f''", '<msup><mi>f</mi><mo>′′</mo></msup>'],
    ["f'^2", '<msup><mi>f</mi><mrow><mo>′</mo><mn>2</mn></mrow></msup>'],
    ['{}^{14}C', '<msup><mrow></mrow><mn>14</mn></msup><mi>C</mi>'],
    ['x^12', '<msup><mi>x</mi><mn>1</mn></msup><mn>2</mn>'],
    ['|x| / 2', '<mo stretchy="false" lspace="0em" rspace="0em">|</mo><mi>x</mi><mo stretchy="false" lspace="0em" rspace="0em">|</mo><mo lspace="0em" rspace="0em">/</mo><mn>2</mn>'],
    [raw`a \quad b \qquad c \: d \; e \! f`, '<mi>a</mi><mspace width="1em"></mspace><mi>b</mi><mspace width="2em"></mspace><mi>c</mi><mspace width="0.2222em"></mspace><mi>d</mi><mspace width="0.2778em"></mspace><mi>e</mi><mspace width="-0.1667em"></mspace><mi>f</mi>'],
    [raw`\sum\limits_a^b \int\limits_0^1 \sum\nolimits_a`, '<munderover><mo movablelimits="false">∑</mo><mi>a</mi><mi>b</mi></munderover><munderover><mo movablelimits="false">∫</mo><mn>0</mn><mn>1</mn></munderover><msub><mo>∑</mo><mi>a</mi></msub>'],
    [raw`\{a\} \langle b \rangle \| \$ \% \_`, '<mo stretchy="false">{</mo><mi>a</mi><mo stretchy="false">}</mo><mo stretchy="false">⟨</mo><mi>b</mi><mo stretchy="false">⟩</mo><mo stretchy="false">‖</mo><mi mathvariant="normal">$</mi><mi mathvariant="normal">%</mi><mi mathvariant="normal">_</mi>'],
    [raw`a \leq b \neq c \in S \to \infty`, '<mi>a</mi><mo>≤</mo><mi>b</mi><mo>≠</mo><mi>c</mi><mo>∈</mo><mi>S</mi><mo>→</mo><mi mathvariant="normal">∞</mi>'],
    ['a\n+\tb', '<mi>a</mi><mo>+</mo><mi>b</mi>'],
  ];
  for (const [source, inner] of golden) assert.equal(draw(source), block(inner), source);
});

test('a line of text and a block differ only where LaTeX does: the mode, and where \\lim puts its subscript', () => {
  assert.equal(draw(raw`\lim_{x\to 0}`, false), '<math display="inline"><msub><mi mathvariant="normal">lim</mi><mrow><mi>x</mi><mo>→</mo><mn>0</mn></mrow></msub></math>');
  assert.equal(draw(raw`\dfrac{\lim_a}{b}`, false), '<math display="inline"><mstyle displaystyle="true"><mfrac><munder><mi mathvariant="normal">lim</mi><mi>a</mi></munder><mi>b</mi></mfrac></mstyle></math>');
  assert.equal(draw(raw`x^{\max_a}`), block('<msup><mi>x</mi><msub><mi mathvariant="normal">max</mi><mi>a</mi></msub></msup>'));
  // The big operators are left to the browser, which moves the limits beside the sign in a line of text.
  assert.equal(draw(raw`\sum_a`, false), '<math display="inline"><munder><mo>∑</mo><mi>a</mi></munder></math>');
});

test('the accessible label is the formula as typed, as an attribute value on <math>', () => {
  const src = raw`\frac{a}{b} "<img src=x onerror=1>"`;
  const el = mathml.render(parse('x').tree, { doc: fakeDocument(), display: false, label: src });
  assert.deepEqual(el.attrs, { display: 'inline', 'aria-label': src });
  assert.equal(mathml.render(parse('x').tree, { doc: fakeDocument(), label: 'y'.repeat(5000) }).attrs['aria-label'].length, 2000);
  assert.deepEqual(mathml.render(parse('x').tree, { doc: fakeDocument(), label: 7 }).attrs, { display: 'inline' });
  // Direct render() callers: control/BiDi/format/surrogate chars are stripped and truncation never splits a surrogate pair.
  const emojiEdge = mathml.render(parse('x').tree, { doc: fakeDocument(), label: `${'a'.repeat(1999)}😀` }).attrs['aria-label'];
  assert.equal(emojiEdge.length, 1999);
  assert.equal(emojiEdge, 'a'.repeat(1999));
  const cleaned = mathml.render(parse('x').tree, { doc: fakeDocument(), label: 'x\u0000\u202ey\u200bz\u061c\ud800\n1' }).attrs['aria-label'];
  assert.equal(cleaned, 'xyz 1');
  assert.deepEqual(mathml.render(parse('x').tree, { doc: fakeDocument(), label: '\u0000\u202e\ud800' }).attrs, { display: 'inline' });
});

test('every entry of every table is read and drawn', () => {
  const names = (t) => Object.keys(t);
  const sources = [
    ...names(TABLES.GREEK_LOWER), ...names(TABLES.GREEK_UPPER), ...names(TABLES.SYMBOLS_ORD), ...names(TABLES.SYMBOLS_OP),
    ...names(TABLES.SYMBOLS_DELIM), ...names(TABLES.FUNCTIONS), ...names(TABLES.BIG_OPERATORS), ...names(TABLES.SPACES), ...names(TABLES.ESCAPED_CHARS),
  ].map((n) => `x \\${n} y`);
  for (const n of names(TABLES.ACCENTS)) sources.push(`\\${n}{x}`, `\\${n} x`);
  for (const n of names(TABLES.FONTS)) sources.push(`\\${n}{Ab1}`, `\\${n} R`);
  for (const d of names(TABLES.DELIMITERS)) sources.push(`\\left${d} x \\middle${d} y \\right${d}`);
  for (const e of names(TABLES.ENVIRONMENTS)) sources.push(`\\begin{${e}}${e === 'array' ? '{lcr}' : ''} a & b \\\\ c & d \\end{${e}}`);
  sources.push(raw`\frac{a}{b}`, raw`\dfrac ab`, raw`\tfrac ab`, raw`\binom nk`, raw`\sqrt x`, raw`\text{a}`, raw`\operatorname{f}`);
  assert.ok(sources.length > 400);
  for (const s of sources) {
    const r = parse(s);
    assert.equal(r.ok, true, `${s}: ${r.error}`);
    assertAllowed(mathml.render(r.tree, { doc: fakeDocument(), display: true, label: s }), s);
  }
  // The spec's "about 200 named symbols", beside the Greek letters.
  const symbols = names(TABLES.SYMBOLS_ORD).length + names(TABLES.SYMBOLS_OP).length + names(TABLES.SYMBOLS_DELIM).length;
  assert.ok(symbols >= 200, String(symbols));
  assert.equal(names(TABLES.GREEK_LOWER).length + names(TABLES.GREEK_UPPER).length, 41);
  assert.deepEqual(names(TABLES.ENVIRONMENTS).sort(), ['Bmatrix', 'Vmatrix', 'aligned', 'array', 'bmatrix', 'cases', 'matrix', 'pmatrix', 'vmatrix']);
  assert.deepEqual(names(TABLES.FONTS).sort(), ['mathbb', 'mathbf', 'mathcal', 'mathit', 'mathrm']);
  for (const n of ['hat', 'bar', 'vec', 'dot', 'ddot', 'tilde', 'overline', 'underline']) assert.ok(n in TABLES.ACCENTS, n);
  for (const n of ['sum', 'prod', 'int', 'oint', 'bigcup', 'bigcap']) assert.ok(n in TABLES.BIG_OPERATORS, n);
  for (const n of ['lim', 'max', 'min', 'sin', 'log']) assert.ok(n in TABLES.FUNCTIONS, n);
});

test('the tables are frozen and have no prototype to fall through to', () => {
  assert.ok(Object.isFrozen(TABLES));
  assert.ok(Object.isFrozen(LIMITS));
  for (const [name, t] of Object.entries(TABLES)) {
    assert.ok(Object.isFrozen(t), name);
    assert.equal(Object.getPrototypeOf(t), null, name);
    for (const v of Object.values(t)) assert.ok(typeof v === 'string' || Object.isFrozen(v), name);
  }
  assert.deepEqual(LIMITS, { length: 2000, depth: 20, steps: 20000, rows: 30, columns: 30 });
});

test('refused by name: macros, files, links, HTML, colours', () => {
  const refused = ['def', 'gdef', 'edef', 'xdef', 'newcommand', 'renewcommand', 'providecommand', 'let', 'input', 'include', 'includegraphics',
    'href', 'url', 'htmlClass', 'htmlId', 'htmlStyle', 'htmlData', 'html', 'class', 'style', 'cssId', 'color', 'textcolor', 'colorbox', 'fcolorbox',
    'definecolor', 'require', 'catcode', 'csname', 'endcsname', 'expandafter', 'unicode', 'usepackage'];
  for (const name of refused) {
    for (const s of [`\\${name}`, `\\${name}{a}{b}`, `x + \\${name}{red}{y}`, `\\frac{\\${name}}{2}`, `\\${name}\\x{1}`]) {
      const r = fails(s, /is not supported, by design \(no (macros|files|links|HTML|colours)\)$/);
      assert.equal(r.what, `\\${name}`, s);
    }
  }
  assert.equal(fails(raw`\href{javascript:alert(1)}{x}`).what, raw`\href`);
  assert.equal(fails(raw`a \def\frac{1} b`).at, 2);
  // An environment outside the list is refused too, by its name.
  for (const env of ['verbatim', 'equation', 'align', 'document', 'tabular', 'smallmatrix', 'constructor', '__proto__', 'toString', '']) {
    fails(`\\begin{${env}} x \\end{${env}}`, /^This environment is not supported$/);
  }
});

test('unknown commands, and names that exist on every object, are unknown commands and nothing else', () => {
  for (const name of ['foo', 'constructor', 'toString', 'valueOf', 'hasOwnProperty', 'isPrototypeOf', 'prototype', 'length', 'big', 'displaystyle', 'mathfrak', 'Alpha', 'SUM', 'Frac']) {
    const r = fails(`a \\${name} b`, /^Unknown command$/);
    assert.equal(r.what, `\\${name}`);
    assert.equal(r.at, 2);
  }
  // As in TeX a command name is letters only: \__proto__ is \_ (an underscore) and then a subscript with nothing in it.
  fails(raw`\__proto__`);
  fails(raw`\__proto__{x}`);
  fails(raw`\__defineGetter__{x}`);
  fails(raw`\left\constructor x \right\toString`, /must be followed by a delimiter/);
  fails(raw`\left\__proto__ x \right)`, /must be followed by a delimiter/);
  fails(raw`\begin{array}{__proto__} a \end{array}`, /Array columns are l, c or r only/);
  fails(raw`\begin{array}{l|c} a \end{array}`, /Array columns are l, c or r only/);
  fails(raw`\(x\)`, /^Unknown command$/);
  assert.equal(Object.prototype.hasOwnProperty.call(Object.prototype, 'polluted'), false);
});

test('what is malformed is refused whole, with the place and the reason', () => {
  fails('', /^An empty formula$/);
  fails('   \n\t ', /^An empty formula$/);
  fails('{', /A \{ without its \}/);
  fails('{{x}', /A \{ without its \}/);
  fails('}', /A \} without its \{/);
  fails('x}', /A \} without its \{/);
  assert.equal(fails('ab}').at, 2);
  fails(raw`\frac{a}`, /Something is missing after \\frac/);
  fails(raw`\frac`, /Something is missing after \\frac/);
  fails(raw`\sqrt[3`, /A \[ without its \]/);
  fails(raw`\sqrt`, /Something is missing/);
  fails('^', /Nothing before \^/);
  fails('_', /Nothing before _/);
  fails('^2', /Nothing before \^/);
  fails('_i', /Nothing before _/);
  fails("'", /Nothing before '/);
  fails('x^', /Something is missing after \^/);
  fails('x_', /Something is missing after _/);
  fails('x^}', /Something is missing after \^/);
  fails('x^^2', /Something is missing after \^/);
  fails('x^2^3', /Two superscripts/);
  fails("x^2'", /Two superscripts/);
  fails('x_1_2', /Two subscripts/);
  fails(raw`\left( x`, /\\left without \\right/);
  fails(raw`\left( x )`, /\\left without \\right/);
  fails(raw`x \right)`, /\\right without \\left/);
  fails(raw`\left x \right)`, /must be followed by a delimiter/);
  fails(raw`\left`, /must be followed by a delimiter/);
  fails(raw`{\left( x } \right)`, /\\left without \\right/);
  fails(raw`\begin{matrix} a & b`, /without \\end\{matrix\}/);
  fails(raw`\begin{matrix} a \end{pmatrix}`, /is closed by \\end\{pmatrix\}/);
  fails(raw`\end{matrix}`, /\\end without \\begin/);
  fails(raw`\begin matrix`, /needs braces/);
  fails('a & b', /& works only inside/);
  fails(raw`a \\ b`, /works only inside/);
  fails('a $ b', /A \$ inside a formula/);
  fails('50% of x', /% starts a comment/);
  fails('#1', /# is for macros/);
  fails('\\', /A backslash with nothing after it/);
  fails(raw`x \limits_a`, /must follow an operator/);
  fails(raw`\limits`, /must follow an operator/);
  fails(raw`\text{a {b} c}`, /Braces cannot be nested inside \\text/);
  fails(raw`\text{a \frac b}`, /Commands do not work inside \\text/);
  fails(raw`\text{abc`, /A \{ without its \}/);
  fails(raw`\text x`, /needs braces/);
  fails(raw`\operatorname{}`, /needs a name/);
  fails(`\\operatorname{${'a'.repeat(41)}}`, /Too long/);
  for (const bad of ['\u0000', 'a\u0007b', '\u001b[31m', 'a\u202eb', 'a\u2066b', '\ud800', 'x\udc00y', '\ufeffx', '\\\u0001', raw`\text{` + '\u0000}',
    'a\u061cb', 'a\u200bb', 'a\u2028b', 'a\u2029b', 'a\ufdd0b', 'a\u{1fffe}b', 'a\u00adb', 'a\u2060b', '\\text{a\u061cb}', '\\text{\\\u202eEVIL}']) {
    const r = fails(bad, /A character that cannot be in a formula/);
    assert.equal(r.what, '');
  }
  // r.what never leaks forbidden characters or lone surrogates.
  const checkCleanWhat = (s) => {
    for (let i = 0; i < s.length; ) {
      const cp = s.codePointAt(i);
      assert.ok(!(cp >= 0xd800 && cp <= 0xdfff), `lone surrogate in ${JSON.stringify(s)}`);
      assert.ok(cp >= 0x20 && !(cp >= 0x7f && cp <= 0x9f), `control char in ${JSON.stringify(s)}`);
      assert.ok(!/^\p{Cf}$/u.test(String.fromCodePoint(cp)), `format char in ${JSON.stringify(s)}`);
      i += cp > 0xffff ? 2 : 1;
    }
  };
  const leaked = fails(raw`\text{\a` + '\u202eEVIL\u0000}', /Commands do not work inside \\text/);
  assert.equal(leaked.what, raw`\a`);
  checkCleanWhat(leaked.what);
  const emojiLong = fails(`\\begin{${'😀'.repeat(20)}}\\end{}`, /Too long/);
  checkCleanWhat(emojiLong.what);
  const emojiEnv = fails(`\\begin{${'😀'.repeat(10)}}\\end{}`, /environment is not supported/);
  checkCleanWhat(emojiEnv.what);
});

test('limits: 2,000 characters, 20 levels, 30 by 30', () => {
  assert.equal(parse('x'.repeat(2000)).ok, true);
  assert.deepEqual(parse('x'.repeat(2001)), { ok: false, error: 'Longer than 2000 characters', at: 2000, what: '' });
  assert.equal(parse(`${'{'.repeat(20)}x${'}'.repeat(20)}`).ok, true);
  fails(`${'{'.repeat(21)}x${'}'.repeat(21)}`, /Nested more than 20 levels deep/);
  // Every way of nesting counts: scripts, arguments, roots, \left, environments.
  const nest = (open, close, n) => `${open.repeat(n)}x${close.repeat(n)}`;
  for (const [open, close] of [['x^{', '}'], ['x_{', '}'], [raw`\frac{1}{`, '}'], [raw`\sqrt{`, '}'], [raw`\sqrt[`, ']{y}'], [raw`\left(`, raw`\right)`],
    [raw`\begin{matrix}`, raw`\end{matrix}`], [raw`\hat{`, '}'], [raw`\mathbf{`, '}']]) {
    const deep = nest(open, close, 21);
    if (deep.length <= LIMITS.length) fails(deep, /Nested more than 20 levels deep/);
    const ok = nest(open, close, 10);
    assert.equal(parse(ok).ok, true, ok);
  }
  fails(`x${'^x'.repeat(30)}`, /Two superscripts/);
  // Unbraced nesting counts towards the 20-level depth limit too.
  assert.equal(parse(`${raw`\frac1`.repeat(20)}2`).ok, true);
  fails(`${raw`\frac1`.repeat(21)}2`, /Nested more than 20 levels deep/);
  fails(`x^${raw`\frac1`.repeat(20)}2`, /Nested more than 20 levels deep/);
  fails(`${raw`\sqrt`.repeat(21)} x`, /Nested more than 20 levels deep/);
  fails(`${raw`\hat`.repeat(21)} x`, /Nested more than 20 levels deep/);
  // A 20-level valid formula whose tree expands deeply (script + fenced + row + frac per level) still renders cleanly.
  const deepBinom = `${raw`\binom{1}{`.repeat(20)}x${`}'`.repeat(20)}`;
  const deepRes = parse(deepBinom);
  assert.equal(deepRes.ok, true);
  assertAllowed(mathml.render(deepRes.tree, { doc: fakeDocument(), display: true }), '20 nested binom with primes');
  const matrix = (rows, cols) => `\\begin{matrix}${Array.from({ length: rows }, () => Array.from({ length: cols }, () => 'a').join('&')).join('\\\\')}\\end{matrix}`;
  const ok = parse(matrix(30, 30));
  assert.equal(ok.ok, true);
  assert.equal(ok.tree.children[0].rows.length, 30);
  assert.ok(ok.tree.children[0].rows.every((r) => r.length === 30));
  assert.equal(ok.tree.children[0].align.length, 30);
  assert.ok(matrix(31, 31).length <= LIMITS.length, 'the next case is refused for its size, not its length');
  fails(matrix(31, 31), /More than 30 (rows|columns)/);
  fails(matrix(31, 1), /More than 30 rows/);
  fails(matrix(1, 31), /More than 30 columns/);
  fails(`\\begin{array}{${'c'.repeat(31)}} a \\end{array}`, /An array has 1 to 30 columns/);
  // A row break before \end adds no row.
  assert.equal(parse(raw`\begin{matrix} a \\ b \\ \end{matrix}`).tree.children[0].rows.length, 2);
});

test('anything that is not text is refused, and nothing throws', () => {
  for (const v of [undefined, null, 0, 1, NaN, true, {}, [], ['x'], () => 'x', Symbol('x'), 10n, new String('x'), { toString: () => 'x' }, { length: 1, 0: 'x' }]) {
    assert.deepEqual(parse(v), { ok: false, error: 'A formula is text', at: 0, what: '' });
  }
});

test('hostile shapes are answered quickly', () => {
  const shapes = {
    'open braces': '{'.repeat(2000),
    'close braces': '}'.repeat(2000),
    'pairs': '{}'.repeat(1000),
    'carets': '^'.repeat(2000),
    'x carets': 'x^'.repeat(1000),
    'primes': `x${"'".repeat(1999)}`,
    'backslashes': '\\'.repeat(2000),
    'left': raw`\left(`.repeat(333),
    'left right': raw`\left(\right)`.repeat(150),
    'frac': raw`\frac`.repeat(400),
    'sqrt index': raw`\sqrt[`.repeat(333),
    'begin': raw`\begin{matrix}`.repeat(140),
    'ampersands': `\\begin{matrix}${'&'.repeat(1900)}`,
    'row breaks': `\\begin{matrix}${'\\\\'.repeat(900)}`,
    'long name': `\\${'a'.repeat(1999)}`,
    'long text': `\\text{${'a'.repeat(1990)}}`,
    'digits': '9'.repeat(2000),
    'dots': '1.'.repeat(1000),
    'scripts': 'x_1^2'.repeat(400),
    'spaces': ' '.repeat(2000),
    'astral': '😀'.repeat(1000),
  };
  for (const [name, s] of Object.entries(shapes)) {
    assert.ok(s.length <= LIMITS.length, name);
    const t0 = process.hrtime.bigint();
    const r = parse(s);
    const ms = Number(process.hrtime.bigint() - t0) / 1e6;
    assert.equal(typeof r.ok, 'boolean', name);
    if (r.ok) assertAllowed(mathml.render(r.tree, { doc: fakeDocument(), display: true }), name);
    assert.ok(ms < 250, `${name} took ${ms} ms`);
  }
});

test('fuzz: 20,000 strings of LaTeX-like pieces never throw, stay fast, and draw only what the two lists allow', () => {
  // A fixed seed: the run is the same every time.
  let seed = 0x5eed1234;
  const rnd = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const pieces = ['\\frac', '\\dfrac', '\\tfrac', '\\binom', '\\sqrt', '{', '}', '{', '}', '[', ']', '^', '_', '&', '\\\\', '\\left', '\\right', '\\middle', '(', ')', '|', '.',
    '\\begin{pmatrix}', '\\end{pmatrix}', '\\begin{cases}', '\\end{cases}', '\\begin{aligned}', '\\end{aligned}', '\\begin{array}{lc}', '\\end{array}', '\\begin{', '\\end{', '\\begin', '\\end',
    'x', 'y', 'A', '1', '2.5', '+', '-', '=', '<', '>', ',', '!', '/', '*', '\\alpha', '\\Omega', '\\sum', '\\int', '\\lim', '\\sin', '\\max', '\\infty', '\\to', '\\leq', '\\cdots',
    '\\text{a b}', '\\text{', '\\text', '\\operatorname{f}', '\\operatorname', '\\mathbb{R}', '\\mathbb', '\\mathbf', '\\mathrm', '\\mathcal', '\\mathit', '\\vec', '\\hat', '\\overline', '\\underline',
    '\\,', '\\;', '\\:', '\\!', '\\ ', '\\quad', '\\qquad', '\\limits', '\\nolimits', "'", '~', ' ', '\n', '\\{', '\\}', '\\|', '\\$', '\\%', '\\langle', '\\rangle',
    '\\def', '\\newcommand', '\\href{a}{b}', '\\url', '\\input', '\\color{red}', '\\htmlClass', '\\style', '\\class', '\\constructor', '\\__proto__', '\\toString', '\\unknown',
    '\\', '$', '%', '#', '"', '`', '@', '\u0000', '\ud800', '\u202e', 'é', 'λ', '∑', '→', '😀', '<script>', '<math>', 'javascript:', 'href=', 'style='];
  const allowedTypes = new Set(mathtex.NODE_TYPES);
  const checkTree = (n, depth, where) => {
    assert.ok(depth <= 128, where);
    if (Array.isArray(n)) { for (const c of n) checkTree(c, depth + 1, where); return; }
    if (!n || typeof n !== 'object') return;
    assert.ok(allowedTypes.has(n.type), `${where}: node type ${n.type}`);
    for (const v of Object.values(n)) if (v && typeof v === 'object') checkTree(v, depth + 1, where);
  };
  let drawn = 0;
  let refused = 0;
  let slowest = 0;
  const started = process.hrtime.bigint();
  for (let i = 0; i < 20000; i++) {
    let s = '';
    const count = 1 + Math.floor(rnd() * (i % 50 === 0 ? 400 : 30));
    for (let k = 0; k < count; k++) s += pieces[Math.floor(rnd() * pieces.length)];
    const t0 = process.hrtime.bigint();
    let r;
    assert.doesNotThrow(() => { r = parse(s); }, JSON.stringify(s));
    const ms = Number(process.hrtime.bigint() - t0) / 1e6;
    if (ms > slowest) slowest = ms;
    if (r.ok) {
      drawn++;
      checkTree(r.tree, 0, JSON.stringify(s));
      for (const display of [true, false]) {
        const doc = fakeDocument();
        const el = mathml.render(r.tree, { doc, display, label: s });
        assertAllowed(el, JSON.stringify(s));
        assert.equal(el.name, 'math');
        assert.ok(doc.calls.elements <= 3 * LIMITS.length + 10, 'the drawing is no larger than the formula allows');
      }
    } else {
      refused++;
      assert.equal(typeof r.error, 'string');
      assert.ok(r.at >= 0 && r.at <= Math.max(s.length, LIMITS.length));
    }
  }
  const total = Number(process.hrtime.bigint() - started) / 1e6;
  assert.ok(drawn > 500, `some formulas of the run are valid (${drawn})`);
  assert.ok(refused > 5000, `most are not (${refused})`);
  assert.ok(slowest < 250, `the slowest single formula took ${slowest} ms`);
  assert.ok(total < 30000, `the whole run took ${total} ms`);
});

test('the drawing code refuses a tree it did not expect: no element, attribute or value outside the lists', () => {
  const doc = fakeDocument();
  const row = (...children) => ({ type: 'row', children });
  const bad = [
    null, undefined, 'x', {}, { type: 'ident', text: 'x' }, { type: 'row' },
    row({ type: 'script' }),
    row({ type: 'evil', text: 'x' }),
    row({ type: 'constructor' }),
    row({ type: '__proto__' }),
    row({ type: 'annotation-xml' }),
    row({ type: 'ident', text: { toString: () => '<b>' } }),
    row({ type: 'ident' }),
    row({ type: 'space', width: '1em" onload="alert(1)' }),
    row({ type: 'space', width: '100em' }),
    row({ type: 'space', width: 1 }),
    row({ type: 'space' }),
    row({ type: 'op', text: 'x', form: 'javascript:alert(1)' }),
    row({ type: 'op', text: 'x', form: 'infix' }),
    row({ type: 'table', rows: [[{ type: 'num', text: '1' }]], align: ['justify'] }),
    row({ type: 'table', rows: 'x', align: [] }),
    row({ type: 'fenced', open: '(', close: ')', body: { type: 'num', text: '1' } }),
    row({ type: 'frac', num: null, den: null }),
  ];
  for (const tree of bad) assert.throws(() => mathml.render(tree, { doc, display: true }), Error, JSON.stringify(tree));
  // Too deep or too large for anything the reader makes.
  let deep = { type: 'ident', text: 'x' };
  for (let i = 0; i < 200; i++) deep = { type: 'sqrt', body: deep, index: null };
  assert.throws(() => mathml.render(row(deep), { doc, display: true }), /too deep/);
  const wide = row(...Array.from({ length: 60000 }, () => ({ type: 'num', text: '1' })));
  assert.throws(() => mathml.render(wide, { doc, display: true }), /too large/);
  const emptyRows = row({ type: 'table', rows: Array.from({ length: 100000 }, () => []), align: [] });
  assert.throws(() => mathml.render(emptyRows, { doc, display: true }), /too large/);
  // Text is text, whatever it says.
  const el = mathml.render(row({ type: 'ident', text: '<img src=x onerror=alert(1)>' }), { doc, display: true });
  assert.deepEqual(el.children[0].children, [{ text: '<img src=x onerror=alert(1)>' }]);
  assert.throws(() => mathml.render(row(), { display: true }), /No document/);
});

test('the two lists: frozen, MathML only, and nothing that links, loads, styles or scripts', () => {
  assert.ok(Object.isFrozen(mathml.ELEMENTS));
  assert.ok(Object.isFrozen(mathml.ATTRIBUTES));
  for (const [name, values] of Object.entries(mathml.ATTRIBUTES)) {
    if (name === 'aria-label') { assert.equal(values, null); continue; }
    assert.ok(Object.isFrozen(values), name);
    for (const v of values) assert.match(v, /^(?:[a-z]+|-?\d(?:\.\d{1,4})?(?:em)?)$/, `${name}="${v}"`);
  }
  assert.deepEqual([...mathml.ELEMENTS].sort(), ['math', 'mfrac', 'mi', 'mn', 'mo', 'mover', 'mroot', 'mrow', 'mspace', 'msqrt', 'mstyle', 'msub', 'msubsup', 'msup',
    'mtable', 'mtd', 'mtext', 'mtr', 'munder', 'munderover']);
  assert.deepEqual(Object.keys(mathml.ATTRIBUTES).sort(), ['accent', 'aria-label', 'columnalign', 'display', 'displaystyle', 'fence', 'form', 'linethickness',
    'lspace', 'mathvariant', 'movablelimits', 'rspace', 'stretchy', 'width']);
  // A subset of what the design allows.
  const designElements = ['math', 'mrow', 'mi', 'mn', 'mo', 'mtext', 'mfrac', 'msqrt', 'mroot', 'msub', 'msup', 'msubsup', 'munder', 'mover', 'munderover', 'mtable',
    'mtr', 'mtd', 'mspace', 'mstyle', 'mpadded', 'menclose'];
  const designAttributes = ['display', 'mathvariant', 'stretchy', 'fence', 'separator', 'lspace', 'rspace', 'width', 'columnalign', 'accent', 'displaystyle',
    'scriptlevel', 'linethickness', 'form', 'movablelimits', 'largeop', 'aria-label'];
  for (const e of mathml.ELEMENTS) assert.ok(designElements.includes(e), e);
  for (const a of Object.keys(mathml.ATTRIBUTES)) assert.ok(designAttributes.includes(a), a);
  for (const never of ['annotation', 'annotation-xml', 'semantics', 'maction', 'ms', 'mglyph', 'a', 'img', 'svg', 'script', 'style', 'foreignObject', 'iframe', 'mlabeledtr']) {
    assert.ok(!mathml.ELEMENTS.includes(never), never);
  }
  for (const never of ['href', 'xlink:href', 'src', 'style', 'class', 'id', 'actiontype', 'onclick', 'onload', 'mathcolor', 'mathbackground', 'background', 'color', 'definitionURL', 'altimg', 'encoding']) {
    assert.ok(!Object.keys(mathml.ATTRIBUTES).includes(never), never);
  }
  // The widths the reader can ask for are the widths the drawing code accepts.
  assert.deepEqual([...mathtex.SPACE_WIDTHS].sort(), [...mathml.ATTRIBUTES.width].sort());
});

test('static: no markup strings, one way to make an element and one to set an attribute', () => {
  const core = read('js/core/mathtex.js');
  const ui = read('js/ui/mathml.js');
  const render = read('js/ui/render.js');
  const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  for (const [name, src] of [['mathtex.js', core], ['mathml.js', ui], ['render.js', render]]) {
    assert.doesNotMatch(code(src), /innerHTML|outerHTML|insertAdjacentHTML|document\.write|DOMParser|createContextualFragment|srcdoc/, name);
    assert.doesNotMatch(code(src), /\beval\s*\(|new Function|setTimeout|setInterval|\bimport\s*\(|fetch\(|XMLHttpRequest/, name);
  }
  // The reader builds no regular expression from its input, and touches no document.
  assert.doesNotMatch(code(core), /new RegExp|RegExp\(/);
  assert.doesNotMatch(code(core), /\b(?:document|window|createElement|createElementNS|setAttribute|setAttributeNS)\b/);
  assert.equal((code(core).match(/\/[^/\n]+\/[a-z]*\.test\(/g) || []).length, 0, 'no inline pattern is tested against the input');
  assert.equal((code(core).match(/= \/\^\\p\{L\}\$\/u;/g) || []).length, 1, 'the one fixed pattern: a single letter');
  // The drawing code: createElementNS in one place, behind the element list; setAttribute in two, behind the attribute list or for the label.
  assert.equal((code(ui).match(/createElementNS\(/g) || []).length, 1);
  assert.match(code(ui), /if \(!ELEMENTS\.includes\(name\)\) throw new Error\(`MathML element not allowed: \$\{name\}`\);\s*return doc\.createElementNS\(NS, name\);/);
  assert.doesNotMatch(code(ui), /createElement\(/);
  assert.deepEqual(code(ui).match(/\w+\.setAttribute\([^)]*\)/g), ['el.setAttribute(name, value)', "math.setAttribute('aria-label', clean)"]);
  assert.doesNotMatch(code(ui), /setAttributeNS|\.style\b|className|classList|\.href|\.src\b|NP\.dom/);
  // The page: the fallback's reason is a property, the 500 limit is there, and the setting reaches the parser as an option.
  assert.match(render, /el\.title = reason;/);
  assert.match(render, /const MAX_FORMULAS = 500;/);
  assert.match(render, /if \(formulas >= MAX_FORMULAS\) return mathFallback\(/);
  assert.match(render, /case 'math': return mathNode\(n\);/);
  assert.match(render, /case 'math': return mathNode\(b\);/);
  assert.match(render, /formulas = 0;\s*for \(const b of blocks\)/);
});

test('static: the setting, the commands and the page', () => {
  const app = read('js/app.js');
  const html = read('index.html').replace(/\?v=[0-9.]+"/g, '"');
  const store = require('../js/core/store.js');
  const T = require('../js/core/texttools.js');
  assert.equal(store.DEFAULT_SETTINGS.math, true);
  // The setting is passed to the parser: with it off, no math node is ever made (nothing is filtered afterwards).
  assert.equal(app.split('markdown.parse(body, { math: S.settings.math })').length - 1, 2);
  assert.equal(app.split('markdown.parse(').length - 1, 2, 'no other call draws a note');
  assert.ok(app.includes("C('Settings', S.settings.math ? 'Turn off math formulas' : 'Turn on math formulas', () => toggleMath()),"));
  assert.ok(app.includes("C('Insert', 'Insert formula', () => insertSlash('math'), '/math', markdownEditable),"));
  assert.match(app, /function toggleMath\(\) \{\s*S\.settings\.math = !S\.settings\.math;\s*saveSettings\(\);\s*ref\.shown = null;/);
  assert.ok(app.includes('T.arrowReplacement(value, els.editor.selectionStart, e.data, S.settings.math)'));
  // /math is a built-in quick insert: an empty block with the cursor inside, on lines of its own.
  assert.deepEqual(T.expandSlash('math', {}), { block: true, text: '$$\n\n$$', caret: 3 });
  assert.ok(T.SLASH.some((c) => c.name === 'math' && c.desc === 'Formula block'));
  // The scripts: the reader before the page code, the drawing code after dom.js and before render.js.
  for (const src of ['js/core/mathtex.js', 'js/ui/mathml.js']) assert.equal(html.split(`<script src="${src}"></script>`).length - 1, 1, src);
  assert.ok(html.indexOf('js/core/markdown.js') < html.indexOf('js/core/mathtex.js'));
  assert.ok(html.indexOf('js/ui/mathml.js') < html.indexOf('js/ui/render.js'));
  assert.ok(html.indexOf('js/core/mathtex.js') < html.indexOf('js/ui/render.js'));
  assert.doesNotMatch(html, /<math\b|<svg[^>]*><math/i, 'the page itself holds no formula');
  // The stylesheet: classes on the wrappers, alignment from the columnalign attribute, and nothing loaded.
  const css = read('css/style.css');
  assert.match(css, /\.preview \.math-block \{[^}]*overflow-x: auto;/);
  assert.match(css, /\.preview mtd\[columnalign="left"\] \{ text-align: left; \}/);
  assert.match(css, /@media print \{[\s\S]*\.preview \.math-block \{ overflow: visible; break-inside: avoid; \}/);
  assert.doesNotMatch(css, /@font-face|@import/);
});
