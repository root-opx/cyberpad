'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const C = require('../js/core/cvss.js');
const C4 = require('../js/core/cvss4.js');
const DATA = require('../js/core/cvss4data.js');
const { parseInline } = require('../js/core/markdown.js');

// Expected scores from FIRST's reference calculator (cvss40.js, commit b0930b7), generated once at development time
// with a seeded generator: [vector without the prefix, score, nomenclature]. The reference file is not in the repository.
const REFERENCE = require('./fixtures/cvss4-reference.json');

const BASE_10 = 'AV:N/AC:L/AT:N/PR:N/UI:N/VC:H/VI:H/VA:H/SC:H/SI:H/SA:H';
const V = (rest) => `CVSS:4.0/${rest}`;
const read = (...p) => fs.readFileSync(path.join(__dirname, '..', ...p), 'utf8');

/** JSON with the keys of every object sorted, so the hash does not depend on how the tables are written. */
function canonical(v) {
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`;
  if (v !== null && typeof v === 'object') return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canonical(v[k])}`).join(',')}}`;
  return JSON.stringify(v);
}

test('the three FIRST tables are exactly the ones that were copied (pinned SHA-256)', () => {
  assert.deepEqual(Object.keys(DATA).sort(), ['LOOKUP_TABLE', 'MAX_COMPOSED', 'MAX_SEVERITY']);
  const hash = crypto.createHash('sha256').update(canonical(DATA), 'utf8').digest('hex');
  assert.equal(hash, '67881fc593f5cd84b760fba6e8c69bf9a05404372f8e49efc0b7ad71e7b0d02b');
  assert.equal(Object.keys(DATA.LOOKUP_TABLE).length, 270);
  assert.ok(Object.isFrozen(DATA) && Object.isFrozen(DATA.LOOKUP_TABLE) && Object.isFrozen(DATA.MAX_COMPOSED.eq3[1][1]), 'the tables cannot be changed at run time');
});

test('the data module carries the copyright line and the licence, and the notices file has the full text', () => {
  const data = read('js', 'core', 'cvss4data.js');
  assert.match(data, /Copyright \(c\) 2023 FIRST\.ORG, Inc\., Red Hat, and contributors/);
  assert.match(data, /BSD-2-Clause/);
  assert.match(data, /commit b0930b7/);
  const notices = read('THIRD-PARTY-NOTICES.md');
  assert.match(notices, /Copyright \(c\) 2023 FIRST\.ORG, Inc\., Red Hat, and contributors/);
  assert.match(notices, /Redistributions of source code must retain the above copyright notice/);
  assert.match(notices, /Redistributions in binary form must reproduce the above copyright notice/);
  assert.match(notices, /THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS"/);
  assert.match(notices, /b0930b7/);
});

test('every reference vector gets the reference score, severity band and nomenclature', () => {
  assert.ok(REFERENCE.length >= 2000, `${REFERENCE.length} vectors`);
  const band = (s) => (s === 0 ? 'None' : s < 4 ? 'Low' : s < 7 ? 'Medium' : s < 9 ? 'High' : 'Critical');
  const macros = new Set();
  const seen = Object.create(null);
  for (const [rest, score, nomenclature] of REFERENCE) {
    const r = C.calculate(V(rest));
    assert.equal(r.score, score, rest);
    assert.equal(r.nomenclature, nomenclature, rest);
    assert.equal(r.severity, band(score), rest);
    assert.equal(r.version, '4.0');
    if (r.macroVector !== null) macros.add(r.macroVector);
    for (const part of rest.split('/')) seen[part] = true;
  }
  // The data covers what it claims: every macro-vector of the table, and every value of every metric.
  assert.equal(macros.size, 270);
  for (const k of Object.keys(DATA.LOOKUP_TABLE)) assert.ok(macros.has(k), k);
  for (const k of C4.ORDER) for (const val of Object.keys(C4.METRICS[k].values)) assert.ok(seen[`${k}:${val}`], `${k}:${val}`);
  for (const n of ['CVSS-B', 'CVSS-BT', 'CVSS-BE', 'CVSS-BTE']) assert.ok(REFERENCE.some((r) => r[2] === n), n);
});

test('known vectors: the highest, the lowest, and the examples of the reference calculator', () => {
  const cases = [
    [BASE_10, 10, 'Critical', 'CVSS-B'],
    ['AV:P/AC:H/AT:P/PR:H/UI:A/VC:N/VI:N/VA:N/SC:N/SI:N/SA:N', 0, 'None', 'CVSS-B'],
    ['AV:N/AC:L/AT:N/PR:N/UI:N/VC:H/VI:H/VA:L/SC:N/SI:N/SA:N/E:A/MAV:A', 8.7, 'High', 'CVSS-BTE'],
    ['AV:N/AC:L/AT:N/PR:N/UI:N/VC:H/VI:N/VA:N/SC:N/SI:N/SA:N', 8.7, 'High', 'CVSS-B'],
    ['AV:N/AC:L/AT:N/PR:N/UI:N/VC:H/VI:H/VA:H/SC:N/SI:N/SA:N', 9.3, 'Critical', 'CVSS-B'],
  ];
  for (const [rest, score, sev, nomenclature] of cases) {
    const r = C.calculate(V(rest));
    assert.deepEqual([r.score, r.severity, r.nomenclature], [score, sev, nomenclature], rest);
    assert.ok(REFERENCE.some((row) => row[0] === rest && row[1] === score && row[2] === nomenclature), `${rest} is in the reference data`);
  }
});

test('the shared entry point gives a 4.0 result the fields every caller reads', () => {
  const r = C.calculate(V(`${BASE_10}/E:P`));
  assert.equal(r.version, '4.0');
  assert.equal(r.vector, V(`${BASE_10}/E:P`));
  assert.equal(r.base, r.score);
  assert.equal(r.baseSeverity, r.severity);
  assert.equal(r.nomenclature, 'CVSS-BT');
  assert.equal(r.macroVector, '000110');
  assert.deepEqual([r.temporal, r.temporalSeverity, r.environmental, r.environmentalSeverity, r.impact, r.exploitability], [null, null, null, null, null, null]);
  assert.equal(r.metrics.E, 'P');
  assert.equal(C.v4, C4);
  assert.equal(C.CvssError, C4.CvssError);
  assert.equal(C.calculate(V('AV:N/AC:L/AT:N/PR:N/UI:N/VC:N/VI:N/VA:N/SC:N/SI:N/SA:N')).macroVector, null);
});

test('severity bands', () => {
  assert.deepEqual([0, 0.1, 3.9, 4, 6.9, 7, 8.9, 9, 10].map(C4.severity), ['None', 'Low', 'Low', 'Medium', 'Medium', 'High', 'High', 'Critical', 'Critical']);
});

test('supplemental metrics are validated and kept, and never change the score', () => {
  const plain = C.calculate(V(BASE_10.replace('VC:H', 'VC:L')));
  const sup = C.calculate(V(`${BASE_10.replace('VC:H', 'VC:L')}/S:P/AU:Y/R:I/V:C/RE:H/U:Red`));
  assert.equal(sup.score, plain.score);
  assert.equal(sup.nomenclature, 'CVSS-B');
  assert.equal(sup.vector, V(`${BASE_10.replace('VC:H', 'VC:L')}/S:P/AU:Y/R:I/V:C/RE:H/U:Red`));
  assert.equal(sup.metrics.U, 'Red');
  assert.throws(() => C.calculate(V(`${BASE_10}/U:Blue`)), /Blue is not a valid value for U \(Provider urgency\)\. Use X, Clear, Green, Amber, Red\./);
  assert.throws(() => C.calculate(V(`${BASE_10}/U:red`)), C.CvssError);
});

test('a metric that is not defined counts as its worst case, and a modified metric replaces the base one', () => {
  const s = (rest) => C.calculate(V(rest)).score;
  const base = 'AV:L/AC:H/AT:P/PR:L/UI:P/VC:H/VI:L/VA:L/SC:L/SI:L/SA:N';
  assert.equal(s(`${base}/E:X/CR:X/IR:X/AR:X`), s(`${base}/E:A/CR:H/IR:H/AR:H`));
  assert.equal(s(`${base}/E:X`), s(base));
  assert.ok(s(`${base}/E:U`) < s(base));
  assert.equal(s(`${base}/MAV:N/MAC:L/MAT:N/MPR:N/MUI:N/MVC:H/MVI:H/MVA:H/MSC:H/MSI:H/MSA:H`), 10);
  assert.equal(s(`${BASE_10}/MVC:N/MVI:N/MVA:N/MSC:N/MSI:N/MSA:N`), 0);
  assert.equal(s(`${base}/MAV:X/MSI:X`), s(base));
  assert.equal(C.calculate(V(`${base}/MSI:S`)).macroVector[3], '0', 'Safety is only reachable through MSI or MSA');
  assert.equal(C.calculate(V(`${base}/E:X/MAV:X`)).nomenclature, 'CVSS-B', 'X is not a defined metric');
  assert.equal(C.calculate(V(`${base}/E:U/AR:L`)).nomenclature, 'CVSS-BTE');
  assert.equal(C.calculate(V(`${base}/CR:M`)).nomenclature, 'CVSS-BE');
});

test('the canonical vector keeps the order of the specification and drops X', () => {
  const r = C.calculate(`  ${V(`${BASE_10}/E:X/CR:H/MAV:X/S:X/U:Clear`)}\n`);
  assert.equal(r.vector, V(`${BASE_10}/CR:H/U:Clear`));
  assert.equal(C.buildVector('4.0', { ...r.metrics, E: 'A', MSA: 'S' }), V(`${BASE_10}/E:A/CR:H/MSA:S/U:Clear`));
  assert.throws(() => C.buildVector('4.0', { AV: 'N' }), /Missing base metric: AC\./);
  assert.throws(() => C.buildVector('4.0', { ...r.metrics, AV: 'Z' }), /Z is not a valid value for AV\./);
  assert.throws(() => C.buildVector('4.0', { ...r.metrics, AV: 'X' }), C.CvssError);
  assert.throws(() => C.buildVector('4.0', { ...r.metrics, MSC: 'S' }), C.CvssError);
  assert.throws(() => C.buildVector('4.0', { ...r.metrics, E: 5 }), C.CvssError);
  assert.throws(() => C.buildVector('4.0', Object.create({ ...r.metrics })), /Missing base metric: AV\./, 'inherited values are not read');
  for (const bad of [null, undefined, 'x', 5]) assert.throws(() => C.buildVector('4.0', bad), C.CvssError);
  // The longest valid vector fits in the limit with room to spare.
  const longest = {};
  for (const k of C4.ORDER) longest[k] = Object.keys(C4.METRICS[k].values).filter((v) => v !== 'X').sort((a, b) => b.length - a.length)[0];
  assert.ok(C4.buildVector(longest).length < C4.MAX_VECTOR);
  assert.equal(C4.MAX_VECTOR, 400);
});

test('invalid 4.0 vectors are rejected with a message that names the problem, never repaired', () => {
  const cases = [
    [V(BASE_10.replace('/AT:N', '')), /^Missing base metric: AT\.$/],
    [V('AV:N/AC:L'), /^Missing base metrics: AT, PR, UI, VC, VI, VA, SC, SI, SA\.$/],
    [V(`${BASE_10}/E:A/E:P`), /^E appears more than once\.$/],
    [V(`${BASE_10}/AV:N`), /^AV appears more than once\.$/],
    [V(`${BASE_10}/XX:N`), /^XX is not a CVSS 4\.0 metric\.$/],
    [V(`${BASE_10}/RL:O`), /^RL is not a CVSS 4\.0 metric\.$/],
    [V('AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H'), /^U is not a valid value for S \(Safety\)\. Use X, N, P\.$/],
    [V(BASE_10.replace('AV:N', 'AV:Z')), /^Z is not a valid value for AV \(Attack vector\)\. Use N, A, L, P\.$/],
    [V(BASE_10.replace('SC:H', 'SC:S')), /^S is not a valid value for SC /],
    [V(BASE_10.replace('UI:N', 'UI:R')), /^R is not a valid value for UI /],
    [V(BASE_10.replace('AV:N/AC:L', 'AC:L/AV:N')), /^AV is out of order: CVSS 4\.0 metrics follow the order of the specification, and AV comes before AC\.$/],
    [V(`${BASE_10}/CR:H/E:A`), /^E is out of order: .* E comes before CR\.$/],
    [V(`${BASE_10}/U:Red/S:P`), /^S is out of order/],
    [V(BASE_10).toLowerCase(), /^A CVSS vector starts with/],
    [V(BASE_10.toLowerCase()), /^"av:n" is not a valid metric\. Each part looks like AV:N\.$/],
    [V(BASE_10.replace('AV:N', 'AV:n')), /^n is not a valid value for AV /],
    [V(BASE_10.replace('/AC:L', ' /AC:L')), /^A CVSS vector has no spaces or line breaks\.$/],
    [V(BASE_10.replace('/AC:L', '\t/AC:L')), /^A CVSS vector has no spaces or line breaks\.$/],
    [V(`${BASE_10}\n/E:A`), /^A CVSS vector has no spaces or line breaks\.$/],
    [V(`${BASE_10}/`), /^"" is not a valid metric/],
    [V(`${BASE_10}//E:A`), /^"" is not a valid metric/],
    [V(`${BASE_10}/E`), /^"E" is not a valid metric/],
    [V(`${BASE_10}/E:`), /^"E:" is not a valid metric/],
    [V(`${BASE_10}/E:A:P`), /^"E:A:P" is not a valid metric/],
    [V(`${BASE_10}/<script>`), /^"<script>" is not a valid metric/],
    [V(`${BASE_10}/__proto__:X`), /^"__proto__:X" is not a valid metric/],
    [V(`${BASE_10}/constructor:X`), /^"constructor:X" is not a valid metric/],
    [V(`${BASE_10}/E:constructor`), /is not a valid metric/],
    [V(`${BASE_10}/toString:N`), /is not a valid metric/],
    [V(`${BASE_10}/E:${'A'.repeat(300)}`), /^"E:A{18}…" is not a valid metric/],
    [V(`${BASE_10}/E:A`).padEnd(401, '/E:A'), /^That is too long to be a CVSS vector\.$/],
    [`CVSS:4.0/${'A'.repeat(100000)}`, /^That is too long to be a CVSS vector\.$/],
    ['CVSS:4.0/', /^"" is not a valid metric/],
  ];
  for (const [vector, message] of cases) {
    assert.throws(() => C.calculate(vector), (e) => e instanceof C.CvssError && message.test(e.message) && e.message.length < 200, `${vector.slice(0, 80)} -> ${message}`);
  }
  assert.throws(() => C.calculate(V('x').padEnd(400, 'x')), /is not a valid metric/, '400 characters are still read');
});

test('cvss4.parse itself takes only the exact text: no trimming, the exact prefix, text only', () => {
  const ok = V(BASE_10);
  assert.equal(C4.parse(ok).version, '4.0');
  assert.equal(Object.getPrototypeOf(C4.parse(ok).metrics), null, 'the metrics have no prototype');
  for (const bad of [null, undefined, 42, {}, [], [ok], true, { toString: () => ok }]) {
    assert.throws(() => C4.parse(bad), /^CvssError: The vector must be text\.$/);
    assert.throws(() => C4.calculate(bad), C4.CvssError);
    assert.throws(() => C.calculate(bad), C.CvssError);
  }
  assert.throws(() => C4.parse(''), /Enter a CVSS vector, for example CVSS:4\.0\//);
  for (const bad of [` ${ok}`, BASE_10, `CVSS:4.0${BASE_10}`, `CVSS:4.1/${BASE_10}`, `CVSS:3.1/${BASE_10}`, `cvss:4.0/${BASE_10}`, `#${ok}`, `CVSS:04.0/${BASE_10}`]) {
    assert.throws(() => C4.parse(bad), /^CvssError: A CVSS 4\.0 vector starts with "CVSS:4\.0\/"\.$/, bad);
  }
  assert.throws(() => C4.parse(`${ok} `), /no spaces or line breaks/);
  assert.throws(() => C4.parse(`${ok} `), /no spaces or line breaks/);
  // Other versions are still refused by the shared entry point, with the messages they always had.
  assert.throws(() => C.calculate(`CVSS:4.1/${BASE_10}`), /CVSS 4\.1 is not supported\. Use version 3\.0 or 3\.1\./);
  assert.throws(() => C.calculate(`CVSS:2.0/${BASE_10}`), /CVSS 2\.0 is not supported/);
});

test('a polluted prototype does not add a metric, a value or a macro-vector', () => {
  const names = ['QQ', 'Z', '999999', 'eq9'];
  try {
    Object.prototype.QQ = { group: 'base', name: 'x', values: { N: 'n' } }; // eslint-disable-line no-extend-native
    Object.prototype.Z = 'Zed'; // eslint-disable-line no-extend-native
    Object.prototype['999999'] = 10; // eslint-disable-line no-extend-native
    assert.throws(() => C.calculate(V(`${BASE_10}/QQ:N`)), /QQ is not a CVSS 4\.0 metric/);
    assert.throws(() => C.calculate(V(BASE_10.replace('AV:N', 'AV:Z'))), /Z is not a valid value for AV/);
    assert.equal(C.calculate(V(BASE_10)).score, 10);
  } finally {
    for (const n of names) delete Object.prototype[n];
  }
});

test('findVectors finds 4.0 vectors, with the word values of U, and finds 3.x vectors as before', () => {
  const v4 = V(`${BASE_10}/E:A/U:Clear`);
  const v3 = 'CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H';
  assert.deepEqual(C.findVectors(`a ${v4}, b ${v3}.`), [{ vector: v4, index: 2 }, { vector: v3, index: 6 + v4.length }]);
  for (const word of ['Clear', 'Green', 'Amber', 'Red']) assert.equal(C.findVectors(V(`${BASE_10}/U:${word}`))[0].vector, V(`${BASE_10}/U:${word}`));
  // Not widened for 3.x or for anything else: a word value ends the match after its first letter, as it always did.
  assert.equal(C.findVectors(`${v3}/U:Clear`)[0].vector, `${v3}/U:C`);
  assert.equal(C.findVectors(V(`${BASE_10}/E:Clear`))[0].vector, V(`${BASE_10}/E:C`));
  assert.equal(C.findVectors(V(`${BASE_10}/U:Blue`))[0].vector, V(`${BASE_10}/U:B`));
  assert.deepEqual(C.findVectors('CVSS:4.0 CVSS:4.0/ CVSS:4.0/av:n CVSS:40/AV:N'), []);
  assert.equal(C.findVectors(`${v4} `.repeat(200)).length, 50);
  const t0 = process.hrtime.bigint();
  assert.equal(C.findVectors('CVSS:4.0/U:Clea'.repeat(40000)).length, 50);
  assert.deepEqual(C.findVectors('CVSS:4.0/U: '.repeat(60000)), []);
  assert.ok(Number(process.hrtime.bigint() - t0) / 1e6 < 2000, 'linear on hostile text');
});

test('the preview: a 4.0 vector becomes a cvss node, also with a word value', () => {
  for (const v of [V(BASE_10), V(`${BASE_10}/E:P/MSI:S/U:Amber`)]) {
    assert.deepEqual(parseInline(`see ${v}.`)[1], { type: 'cvss', vector: v });
    assert.ok(!parseInline(`x${v}`).some((n) => n.type === 'cvss'));
    assert.ok(!parseInline(`${v}x`).some((n) => n.type === 'cvss'));
  }
  assert.ok(!parseInline('CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H/U:Clear').some((n) => n.type === 'cvss'), '3.x is as before');
});

test('the page loads the tables, then the 4.0 scorer, then cvss.js, each once', () => {
  const html = read('index.html').replace(/\?v=[0-9.]+"/g, '"');
  const tags = ['js/core/cvss4data.js', 'js/core/cvss4.js', 'js/core/cvss.js', 'js/core/pentest.js', 'js/ui/render.js', 'js/app.js'];
  for (const t of tags) assert.equal(html.split(`<script src="${t}"></script>`).length - 1, 1, t);
  for (let i = 1; i < tags.length; i++) assert.ok(html.indexOf(`"${tags[i - 1]}"`) < html.indexOf(`"${tags[i]}"`), `${tags[i - 1]} before ${tags[i]}`);
});

test('the calculator and the badge are wired for 4.0 (static checks)', () => {
  const app = read('js', 'app.js');
  const start = app.indexOf('async function cvssDialog(initial, { readOnly = false, copyFrom = false } = {}) {');
  const dialog = app.slice(start, app.indexOf('// Subnets ---', start));
  assert.ok(start > 0 && dialog.length > 1000);
  assert.match(app, /const DEFAULT_CVSS4 = 'CVSS:4\.0\/AV:N\/AC:L\/AT:N\/PR:N\/UI:N\/VC:N\/VI:N\/VA:N\/SC:N\/SI:N\/SA:N';/);
  assert.equal(C.calculate(/const DEFAULT_CVSS4 = '([^']+)'/.exec(app)[1]).score, 0, 'the fresh 4.0 vector is valid');
  assert.match(dialog, /name: 'cvss-version'/);
  assert.match(dialog, /group\('Threat metrics', v4\.THREAT\), group\('Environmental metrics', v4\.ENVIRONMENTAL\), group\('Supplemental metrics', v4\.SUPPLEMENTAL\)/);
  assert.match(dialog, /h\('details', \{ class: 'cvss-more' \}/, 'the optional groups are folded with <details>');
  assert.match(dialog, /r\.nomenclature/);
  assert.match(dialog, /maxlength: Math\.max\(cvss\.MAX_VECTOR, v4\.MAX_VECTOR\)/);
  assert.ok(!/innerHTML|insertAdjacentHTML|\.style\b|new RegExp/.test(dialog), 'no HTML strings, inline styles or built patterns');
  // The dialog takes an optional first parameter: it is never passed bare as a listener or a command.
  const calls = app.split('\n').filter((l) => l.includes('cvssDialog') && !l.includes('async function cvssDialog'));
  assert.ok(calls.length >= 2);
  // From the reference pane it opens read-only: the vector there is not in the editor's note.
  for (const l of calls) assert.match(l, /\(\) => cvssDialog\(\)|cvssDialog\(sev\.dataset\.cvss\)|cvssDialog\(sev\.dataset\.cvss, \{ readOnly: true, copyFrom: refCopySource\(\) \}\)/, l.trim());
  const render = read('js', 'ui', 'render.js');
  assert.match(render, /`CVSS 4\.0 score \$\{r\.base\.toFixed\(1\)\} \(\$\{r\.baseSeverity\}\), \$\{r\.nomenclature\}`/);
  assert.match(render, /'data-cvss': vector/);
});
