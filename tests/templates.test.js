'use strict';
// Custom templates: validation (rejected, never repaired), placeholders (plain replacement), the stored state and
// backups, and how the page keeps them under its locks.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const tpl = require('../js/core/templates.js');
const store = require('../js/core/store.js');
const T = require('../js/core/texttools.js');

const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const app = read('js/app.js');
const html = read('index.html').replace(/\?v=[0-9.]+"/g, '"');
const slice = (text, from, to) => {
  const a = text.indexOf(from);
  assert.ok(a >= 0, `found: ${from}`);
  const b = text.indexOf(to, a + from.length);
  assert.ok(b > a, `found: ${to}`);
  return text.slice(a, b);
};

const RESERVED = T.SLASH.map((c) => c.name);
const good = (over = {}) => ({ name: 'recon', desc: 'Recon checklist', text: '# Recon\n- [ ] ports\n', ...over });
const many = (n, prefix = 'tpl') => Array.from({ length: n }, (_, i) => ({ name: `${prefix}-${i}`, desc: '', text: `text ${i}` }));

test('the limits are the documented ones', () => {
  assert.deepEqual({ ...tpl.LIMITS }, { nameMin: 2, nameMax: 20, desc: 60, text: 20000, count: 30, title: 200 });
  assert.deepEqual([...tpl.PLACEHOLDERS], ['date', 'time', 'utc', 'title', 'cursor']);
});

test('names: 2 to 20 lower-case letters, digits and hyphens, starting with a letter', () => {
  for (const ok of ['ab', 'recon', 'web-finding', 'a1', 'x-1-y', 'a'.repeat(20), 'constructor', 'tostring', 'valueof']) assert.equal(tpl.validName(ok), true, ok);
  const bad = [
    '', 'a', 'a'.repeat(21), 'Recon', 'RECON', '1abc', '-abc', 'ab_c', 'ab c', ' ab', 'ab ', 'ab\n', 'ab/c', 'ab.c', 'été', 'ａｂ',
    '__proto__', 'ab\u0000', `ab${String.fromCharCode(0x200b)}`, undefined, null, 12, ['ab'], { name: 'ab' },
  ];
  for (const b of bad) assert.equal(tpl.validName(b), false, JSON.stringify(b));
});

test('a template is rebuilt from its own valid fields, or refused whole', () => {
  assert.deepEqual(tpl.validateTemplate(good()), good());
  assert.deepEqual(tpl.validateTemplate({ name: 'ab', text: 'x' }), { name: 'ab', desc: '', text: 'x' }, 'no description is the empty one');
  assert.deepEqual(tpl.validateTemplate({ ...good(), extra: 1, run: 'alert(1)' }), good(), 'unknown fields are not copied');
  const refused = [
    null, undefined, 'recon', 7, [], [good()],
    good({ name: 'Recon' }), good({ name: 'a' }), good({ name: 12 }),
    good({ desc: 'x'.repeat(61) }), good({ desc: 'two\nlines' }), good({ desc: 'tab\there' }), good({ desc: 5 }), good({ desc: null }),
    good({ desc: 'zero\u200bwidth' }), good({ desc: 'bidi\u202eoverride' }), good({ desc: 'bom\ufeffmark' }), good({ desc: 'lone\ud83dsurrogate' }),
    good({ text: '' }), good({ text: 'x'.repeat(20001) }), good({ text: 'nul\u0000' }), good({ text: ['x'] }), good({ text: null }),
    { name: 'recon' }, { text: 'x' }, { desc: 'd', text: 'x' },
  ];
  for (const r of refused) assert.equal(tpl.validateTemplate(r), null, String(JSON.stringify(r)).slice(0, 60));
  // Nothing is trimmed, lower-cased or cut to make it fit.
  assert.equal(tpl.validateTemplate(good({ name: ' recon' })), null);
  assert.equal(tpl.validateTemplate(good({ name: 'RECON' })), null);
  assert.deepEqual(tpl.validateTemplate(good({ text: 'x'.repeat(20000) })).text.length, 20000);
  assert.deepEqual(tpl.validateTemplate(good({ desc: 'd'.repeat(60) })).desc.length, 60);
  assert.deepEqual(tpl.validateTemplate(good({ desc: 'Résumé — checklist ✓ 🔥' })).desc, 'Résumé — checklist ✓ 🔥');
});

test('descriptions refuse control, invisible, direction-override and broken-surrogate characters everywhere', () => {
  const invisible = [
    '\u0000', '\n', '\r', '\t', '\u007f', '\u0085',
    '\u2028', '\u2029',
    '\u00ad', '\u061c', '\u200b', '\u200c', '\u200d', '\u200e', '\u200f',
    '\u202a', '\u202b', '\u202c', '\u202d', '\u202e',
    '\u2060', '\u2066', '\u2067', '\u2068', '\u2069', '\ufeff',
    '\ud83d', '\udc00',
  ];
  for (const ch of invisible) {
    const desc = `ok${ch}text`;
    const cp = ch.codePointAt(0).toString(16);
    assert.equal(tpl.validDesc(desc), false, `validDesc U+${cp}`);
    assert.equal(tpl.validateTemplate(good({ desc })), null, `validateTemplate U+${cp}`);
    assert.match(tpl.problem(good({ desc })), /one line/, `problem U+${cp}`);
  }
  // Rejected on load and backup import, never silently stripped or repaired.
  const raw = JSON.parse(store.serialize({ notes: [store.createNote('hi', 1700000000000, 'aaaaaaaa-1111')], settings: store.validateSettings(null), activeId: 'aaaaaaaa-1111', trash: [] }));
  const badList = [good({ name: 'zwsp', desc: 'a\u200bb' }), good({ name: 'rlo', desc: 'a\u202eb' }), good({ name: 'kept', desc: 'Clean description' })];
  const state = store.validateState({ ...raw, templates: badList });
  assert.deepEqual(state.templates, [good({ name: 'kept', desc: 'Clean description' })]);
  const bak = JSON.parse(store.makeBackup([store.createNote('hi', 1700000000000, 'aaaaaaaa-1111')], 1700000000000, [good({ name: 'kept' })]));
  bak.templates = badList;
  const stats = {};
  store.parseBackup(JSON.stringify(bak), 1700000000000, stats);
  assert.deepEqual(stats.templates, [good({ name: 'kept', desc: 'Clean description' })]);
});

test('inherited fields do not count, and a polluting key changes nothing', () => {
  const inherited = Object.create({ name: 'recon', text: 'x' });
  assert.equal(tpl.validateTemplate(inherited), null);
  const hostile = JSON.parse('{"__proto__": {"name": "recon", "text": "x"}, "constructor": {"prototype": {"polluted": true}}}');
  assert.equal(tpl.validateTemplate(hostile), null);
  assert.equal({}.polluted, undefined);
  assert.equal(Object.prototype.name, undefined);
  // Names that are also property names of every object are ordinary names.
  const list = tpl.validateTemplates([{ name: 'constructor', text: 'c' }, { name: 'tostring', text: 't' }, { name: 'hasownproperty', text: 'h' }]);
  assert.deepEqual(list.map((t) => t.name), ['constructor', 'tostring', 'hasownproperty']);
  assert.equal(tpl.find(list, 'constructor').text, 'c');
  assert.equal(tpl.find(list, 'valueof'), null);
  assert.equal(tpl.find(list, '__proto__'), null);
  assert.equal(tpl.find([], 'constructor'), null);
  assert.equal(tpl.find(null, 'x'), null);
});

test('the list: bad entries are dropped one by one, the first of a name wins, and the 31st is not kept', () => {
  assert.deepEqual(tpl.validateTemplates(null), []);
  assert.deepEqual(tpl.validateTemplates({ 0: good(), length: 1 }), []);
  assert.deepEqual(tpl.validateTemplates('x'), []);
  const mixed = [good(), null, good({ text: 'second with the same name' }), { name: 'BAD', text: 'x' }, good({ name: 'other' })];
  assert.deepEqual(tpl.validateTemplates(mixed), [good(), good({ name: 'other' })]);
  assert.equal(tpl.validateTemplates(many(30)).length, 30);
  const over = tpl.validateTemplates(many(31));
  assert.equal(over.length, 30);
  assert.equal(over[29].name, 'tpl-29');
  assert.equal(tpl.validateTemplates(many(5000)).length, 30);
  // Only the first 1,000 entries are looked at.
  assert.deepEqual(tpl.validateTemplates([...Array(1000).fill(null), good()]), []);
});

test('the dialog check gives a reason for each refusal', () => {
  const p = (c, o) => tpl.problem(c, o);
  assert.equal(p(good(), { reserved: RESERVED, taken: ['other'] }), null);
  assert.match(p(good({ name: 'a' })), /2 to 20 characters/);
  assert.match(p(good({ name: 'a'.repeat(21) })), /2 to 20 characters/);
  assert.match(p(good({ name: 'Recon' })), /lower-case letters, digits and hyphens/);
  assert.match(p(good({ name: '9lives' })), /starts with a letter/);
  for (const name of RESERVED.filter((n) => tpl.validName(n))) assert.match(p(good({ name }), { reserved: RESERVED }), /built-in quick insert/, name);
  assert.ok(RESERVED.includes('date') && RESERVED.includes('ctf') && RESERVED.includes('table'));
  assert.match(p(good(), { taken: ['recon'] }), /already have a template named recon/);
  assert.match(p(good({ desc: 'x'.repeat(61) })), /up to 60 characters/);
  assert.match(p(good({ desc: 'a\nb' })), /one line/);
  assert.match(p(good({ text: '' })), /no text/);
  assert.match(p(good({ text: 'x'.repeat(20001) })), /20,001 characters long\. A template holds up to 20,000\./);
  assert.match(p(good({ text: 'a\u0000b' })), /cannot be stored/);
  assert.match(p(good(), { full: true }), /30 templates already/);
  assert.match(p(null), /not a template/);
  // Whatever the check accepts, the validator accepts, and the other way round.
  for (const c of [good(), good({ name: 'ab' }), good({ desc: '' }), good({ name: 'Recon' }), good({ text: '' }), good({ desc: 'a\tb' }), good({ desc: 'a\u202eb' })]) {
    assert.equal(p(c) === null, tpl.validateTemplate(c) !== null, JSON.stringify(c));
  }
});

test('editing a template whose name later became a built-in allows keeping that name, but not creating or renaming to a built-in', () => {
  const p = (c, o) => tpl.problem(c, o);
  assert.ok(RESERVED.includes('math') && RESERVED.includes('date'));
  assert.equal(p(good({ name: 'math', desc: 'Updated', text: 'new text' }), { reserved: RESERVED, taken: ['other'], keep: 'math' }), null);
  assert.match(p(good({ name: 'math' }), { reserved: RESERVED, keep: null }), /built-in quick insert/, 'new template refused');
  assert.match(p(good({ name: 'math' }), { reserved: RESERVED, keep: 'recon' }), /built-in quick insert/, 'renaming another template to a built-in refused');
  assert.match(p(good({ name: 'date' }), { reserved: RESERVED, keep: 'math' }), /built-in quick insert/, 'renaming to a different built-in refused');
  assert.match(p(good({ name: 'math' }), { reserved: RESERVED, taken: ['math'], keep: 'math' }), /already have a template/, 'duplicate check still runs');
  assert.equal(p(good({ name: 'my-math' }), { reserved: RESERVED, keep: 'math' }), null, 'renaming away from built-in allowed');
});

test('placeholders are replaced once, from left to right, and nothing else is touched', () => {
  const v = { date: '2026-12-02', time: '09:30', utc: '2026-12-02 08:30Z', title: 'Acme web test' };
  assert.deepEqual(tpl.expand('Date {{date}} at {{time}} ({{utc}}) for {{title}}.', v), { text: 'Date 2026-12-02 at 09:30 (2026-12-02 08:30Z) for Acme web test.', caret: 63 });
  assert.deepEqual(tpl.expand('# {{title}}\n\n{{cursor}}\n\nDone {{date}}', v), { text: '# Acme web test\n\n\n\nDone 2026-12-02', caret: 17 });
  assert.deepEqual(tpl.expand('no placeholders', v), { text: 'no placeholders', caret: 15 });
  assert.deepEqual(tpl.expand('', v), { text: '', caret: 0 });
  assert.deepEqual(tpl.expand('{{date}}{{date}}', v), { text: '2026-12-022026-12-02', caret: 20 });
});

test('{{cursor}}: the first one counts, the others are only taken out', () => {
  assert.deepEqual(tpl.expand('a{{cursor}}b{{cursor}}c', {}), { text: 'abc', caret: 1 });
  assert.deepEqual(tpl.expand('{{cursor}}', {}), { text: '', caret: 0 });
  assert.deepEqual(tpl.expand('x{{date}}{{cursor}}', { date: '2026-12-02' }), { text: 'x2026-12-02', caret: 11 });
});

test('anything else in double braces is left as written', () => {
  const v = { date: 'D', time: 'T', utc: 'U', title: 'TITLE' };
  for (const text of ['{{name}}', '{{ date }}', '{{Date}}', '{{DATE}}', '{{date', 'date}}', '{{}}', '{{{{', '}}{{', '{{date }}', '{{da{{te}}', '{{constructor}}',
    '{{__proto__}}', '{{toString}}', '${date}', '{date}', '{{date}', '{{#if x}}y{{/if}}', '{{> partial}}', '<%= 1+1 %>', '{{7*7}}', '$&', '$1 $` $\'']) {
    assert.equal(tpl.expand(text, v).text, text, text);
  }
  assert.equal(tpl.expand('{{{date}}}', v).text, '{D}', 'the inner pair is a placeholder; the outer braces stay');
  assert.equal(tpl.expand('{{{{date}}}}', v).text, '{{D}}');
});

test('a value is never read again: a title that looks like a placeholder stays text', () => {
  const out = tpl.expand('{{title}} / {{date}}', { title: '{{date}} {{cursor}} $& $1', date: '2026-12-02' });
  assert.deepEqual(out, { text: '{{date}} {{cursor}} $& $1 / 2026-12-02', caret: 38 });
  assert.equal(tpl.expand('{{ti{{cursor}}tle}}', { title: 'X' }).text, '{{title}}', 'what removing a cursor mark leaves is not looked at again');
});

test('values that are not strings count as empty, inherited ones are not read, and the title is cut at 200 code points', () => {
  const wellFormed = (s) => !/[\ud800-\udfff]/.test(s.replace(/[\ud800-\udbff][\udc00-\udfff]/g, ''));
  assert.equal(tpl.expand('[{{date}}][{{time}}][{{utc}}][{{title}}]', { date: 5, time: null, utc: {}, title: ['x'] }).text, '[][][][]');
  assert.equal(tpl.expand('[{{date}}]', undefined).text, '[]');
  assert.equal(tpl.expand('[{{date}}]', Object.create({ date: 'inherited' })).text, '[]');
  assert.equal(tpl.expand('{{title}}', { title: 'x'.repeat(5000) }).text.length, 200);
  // An emoji spanning UTF-16 offset 200 is kept whole, never split into a lone surrogate.
  const atBoundary = tpl.expand('{{title}}', { title: `${'a'.repeat(199)}🔥after` }).text;
  assert.equal(atBoundary, `${'a'.repeat(199)}🔥`);
  assert.equal(Array.from(atBoundary).length, 200);
  assert.equal(wellFormed(atBoundary), true);
  const allEmoji = tpl.expand('{{title}}', { title: '🔥'.repeat(250) }).text;
  assert.equal(allEmoji, '🔥'.repeat(200));
  assert.equal(Array.from(allEmoji).length, 200);
  assert.equal(wellFormed(allEmoji), true);
  assert.deepEqual(tpl.expand(null, {}), { text: '', caret: 0 });
  assert.deepEqual(tpl.expand(undefined, {}), { text: '', caret: 0 });
  // The largest template full of titles stays bounded.
  const big = tpl.expand('{{title}}'.repeat(2222), { title: 'x'.repeat(5000) });
  assert.equal(big.text.length, 2222 * 200);
});

test('place computes the exact insertion range, text, caret and final note length', () => {
  const apply = (body, p) => body.slice(0, p.start) + p.text + body.slice(p.end);
  const MAX = store.LIMITS.body;
  // Inline template landing at exactly LIMITS.body fits; LIMITS.body + 1 does not.
  const nearInline = 'x'.repeat(MAX - 5);
  const pFit = tpl.place(nearInline, { text: 'hello', caret: 5, block: false }, 0, 0);
  assert.equal(pFit.length, MAX);
  assert.equal(apply(nearInline, pFit).length, MAX);
  assert.equal(tpl.place(nearInline, { text: 'hello!', caret: 6, block: false }, 0, 0).length, MAX + 1);
  // Block template at start of note or right after a newline adds no leading newline.
  const nearBlock = 'x'.repeat(MAX - 6);
  const pStart = tpl.place(nearBlock, { text: 'aa\nbbb', caret: 2, block: true }, 0, 0);
  assert.equal(pStart.length, MAX);
  assert.equal(pStart.text, 'aa\nbbb');
  assert.equal(pStart.caret, 2);
  const afterNl = `\n${'x'.repeat(MAX - 7)}`;
  const pNl = tpl.place(afterNl, { text: 'aa\nbbb', caret: 2, block: true }, 1, 1);
  assert.equal(pNl.length, MAX);
  assert.equal(pNl.text, 'aa\nbbb');
  // Block template mid-line adds one leading newline: exact at MAX fits, MAX + 1 does not.
  const midLine = `abc${'x'.repeat(MAX - 10)}`;
  const pMid = tpl.place(midLine, { text: 'aa\nbbb', caret: 2, block: true }, 3, 3);
  assert.equal(pMid.text, '\naa\nbbb');
  assert.equal(pMid.caret, 6);
  assert.equal(pMid.length, MAX);
  assert.equal(apply(midLine, pMid).length, MAX);
  assert.equal(tpl.place(`abc${'x'.repeat(MAX - 9)}`, { text: 'aa\nbbb', caret: 2, block: true }, 3, 3).length, MAX + 1);
  // Trailing spaces on a non-empty line are absorbed before the leading newline; spaces on an empty line add no newline.
  const spNonEmpty = 'abc   /tpl';
  const pSp1 = tpl.place(spNonEmpty, { text: 'a\nb', caret: 1, block: true }, 6, 10);
  assert.equal(apply(spNonEmpty, pSp1), 'abc\na\nb');
  assert.equal(pSp1.length, 7);
  const spEmpty = '   /tpl';
  const pSp2 = tpl.place(spEmpty, { text: 'a\nb', caret: 1, block: true }, 3, 7);
  assert.equal(apply(spEmpty, pSp2), 'a\nb');
  assert.equal(pSp2.length, 3);
  // Replacing a slash range subtracts its length from the total.
  const slashBody = `${'x'.repeat(MAX - 4)}/tpl`;
  const pSlash = tpl.place(slashBody, { text: '1234', caret: 4, block: false }, MAX - 4, MAX);
  assert.equal(pSlash.length, MAX);
  assert.equal(apply(slashBody, pSlash).length, MAX);
});

test('uses and isBlock', () => {
  assert.equal(tpl.uses('a {{title}} b', 'title'), true);
  assert.equal(tpl.uses('a {{ title }} b', 'title'), false);
  assert.equal(tpl.uses('a {{title}} b', 'date'), false);
  assert.equal(tpl.uses('{{constructor}}', 'constructor'), false);
  assert.equal(tpl.uses(null, 'title'), false);
  assert.equal(tpl.isBlock({ text: 'one line' }), false);
  assert.equal(tpl.isBlock({ text: 'two\nlines' }), true);
  assert.equal(tpl.isBlock(null), false);
});

test('merging a backup: an existing name, a built-in name and the 31st are skipped and counted', () => {
  const mine = [good(), good({ name: 'other' })];
  const theirs = [good({ text: 'their recon' }), good({ name: 'fresh' }), good({ name: 'date' }), { name: 'BAD', text: 'x' }, null, good({ name: 'fresh', text: 'again' })];
  const m = tpl.merge(mine, theirs, RESERVED);
  assert.deepEqual(m.templates.map((t) => t.name), ['recon', 'other', 'fresh']);
  assert.equal(m.templates[0].text, good().text, 'the one held is kept');
  assert.equal(m.added, 1);
  assert.equal(m.skipped, 5);
  assert.deepEqual(mine.map((t) => t.name), ['recon', 'other'], 'the list held is not changed in place');
  const full = tpl.merge(many(29), many(5, 'new'), RESERVED);
  assert.equal(full.templates.length, 30);
  assert.equal(full.added, 1);
  assert.equal(full.skipped, 4);
  assert.deepEqual(tpl.merge(mine, undefined, RESERVED), { templates: mine, added: 0, skipped: 0 });
  assert.deepEqual(tpl.merge(mine, 'x', RESERVED).added, 0);
  assert.deepEqual(tpl.merge(null, [good()], RESERVED).templates, [good()]);
});

// ---------------------------------------------------------------- the stored state and backups

const note = () => store.createNote('hello', 1700000000000, 'aaaaaaaa-1111');
const base = () => ({ notes: [note()], settings: store.validateSettings(null), activeId: 'aaaaaaaa-1111', trash: [] });

test('a state without templates is byte for byte what it was', () => {
  const before = store.serialize(base());
  assert.equal(store.serialize({ ...base(), templates: [] }), before);
  assert.equal(store.serialize({ ...base(), templates: undefined }), before);
  assert.equal(store.serialize({ ...base(), templates: null }), before);
  assert.equal(store.serialize({ ...base(), templates: [{ name: 'BAD', text: 'x' }] }), before, 'nothing invalid is written');
  assert.ok(!before.includes('templates'));
  const state = store.validateState(JSON.parse(before));
  assert.equal(Object.prototype.hasOwnProperty.call(state, 'templates'), false);
  assert.equal(Object.prototype.hasOwnProperty.call(store.parseStored(''), 'templates'), false);
});

test('templates are stored with the notes and read back validated', () => {
  const text = store.serialize({ ...base(), templates: [good(), good({ name: 'other', desc: '' })] });
  const raw = JSON.parse(text);
  assert.deepEqual(raw.templates, [good(), good({ name: 'other', desc: '' })]);
  assert.deepEqual(Object.keys(raw), ['v', 'activeId', 'settings', 'notes', 'templates']);
  assert.deepEqual(store.validateState(raw).templates, [good(), good({ name: 'other', desc: '' })]);
  assert.equal(JSON.parse(store.serialize({ ...base(), templates: many(40) })).templates.length, 30);
});

test('stored templates are untrusted: bad ones are dropped, good ones stay, and the notes are unaffected', () => {
  const raw = JSON.parse(store.serialize(base()));
  for (const bad of [null, 'x', 7, {}, { 0: good() }, [null], [{ name: 'A', text: 'x' }], [good({ text: 'x'.repeat(20001) })], [[good()]]]) {
    const state = store.validateState({ ...raw, templates: bad });
    assert.equal(state.templates, undefined, JSON.stringify(bad).slice(0, 40));
    assert.equal(state.notes.length, 1);
  }
  const state = store.validateState({ ...raw, templates: [good(), { name: 'no', text: '' }, ...many(40)] });
  assert.equal(state.templates.length, 30);
  assert.deepEqual(state.templates[0], good());
  const polluted = store.validateState(JSON.parse(`{"v":1,"notes":[],"templates":[{"__proto__":{"name":"recon","text":"x"}},{"name":"ok-one","text":"t","__proto__":{"evil":1}}]}`));
  assert.deepEqual(polluted.templates, [{ name: 'ok-one', desc: '', text: 't' }]);
  assert.equal({}.evil, undefined);
});

test('a master passphrase covers them: they are inside the text that is sealed, nowhere else', () => {
  const text = store.serialize({ ...base(), templates: [good({ text: 'SECRET-TEMPLATE-TEXT' })] });
  assert.ok(text.includes('SECRET-TEMPLATE-TEXT'));
  // The page seals exactly this text (serializeState), and holds templates only in S.templates.
  assert.match(app, /const serializeState = \(lists\) => store\.serialize\(\{ notes: S\.notes, settings: S\.settings, activeId: S\.activeId, trash: S\.trash, templates: S\.templates, \.\.\.lists \}\);/);
  assert.doesNotMatch(app, /localStorage\.setItem\([^)]*templat/i);
  assert.doesNotMatch(app, /console\.(log|error|warn|info|debug)\([^)]*(templat|tpl)/i, 'never logged');
  assert.equal((app.match(/localStorage\.setItem\(/g) || []).length, (app.match(/localStorage\.setItem\('cyberpad\.(theme|theme\.custom)'/g) || []).length + (app.match(/localStorage\.setItem\(LOCK_FLAG/g) || []).length,
    'the page writes localStorage itself only for the theme hint and the lock flag');
});

test('backups carry the templates only when there are some, and hand them back validated', () => {
  const plain = store.makeBackup([note()], 1700000000000);
  assert.equal(store.makeBackup([note()], 1700000000000, []), plain);
  assert.equal(store.makeBackup([note()], 1700000000000, null), plain);
  assert.ok(!plain.includes('templates'));
  const withThem = store.makeBackup([note()], 1700000000000, [good()]);
  assert.deepEqual(JSON.parse(withThem).templates, [good()]);
  const stats = {};
  const notes = store.parseBackup(withThem, 1700000000000, stats);
  assert.equal(notes.length, 1);
  assert.deepEqual(stats.templates, [good()]);
  const none = {};
  store.parseBackup(plain, 1700000000000, none);
  assert.deepEqual(none.templates, []);
  const hostile = JSON.parse(withThem);
  hostile.templates = [{ name: 'x', text: 'short name' }, good({ name: 'kept' }), 'text', { name: 'kept', text: 'twice' }];
  const got = {};
  store.parseBackup(JSON.stringify(hostile), 1700000000000, got);
  assert.deepEqual(got.templates, [good({ name: 'kept' })]);
  assert.equal(store.parseBackup(withThem).length, 1, 'works without a stats object');
});

// ---------------------------------------------------------------- the page

test('templates.js is loaded once, before store.js (which uses it) and app.js', () => {
  assert.equal(html.split('<script src="js/core/templates.js"></script>').length - 1, 1);
  assert.ok(html.indexOf('js/core/texttools.js') < html.indexOf('js/core/templates.js'));
  assert.ok(html.indexOf('js/core/templates.js') < html.indexOf('js/core/store.js'));
  assert.ok(html.indexOf('js/core/templates.js') < html.indexOf('js/app.js'));
});

test('the commands: Templates… in Insert, one command per template, none passed bare', () => {
  assert.ok(app.includes("C('Insert', 'Templates…', () => templatesDialog()),"));
  assert.ok(app.includes("...S.templates.map((t) => C('Templates', `Template: ${t.name}`, () => insertTemplate(t.name), SLASH_NAMES.includes(t.name) ? null : `/${t.name}`, editable)),"));
  assert.equal(T.sectionOf('Templates'), 'Insert');
  assert.doesNotMatch(app, /,\s*(templatesDialog|insertTemplate|editTemplateDialog)\s*[,)]/, 'an Event would become the first argument');
});

test('every template dialog (including delete confirmation) is sensitive, and nothing goes on after a lock', () => {
  const code = slice(app, '// ------------------------------------------------------------- templates', '// ---------------------------------------------------------- find/replace');
  const dialogs = code.split('await showDialog({').length - 1;
  assert.equal(dialogs, 2);
  assert.equal(code.split('sensitive: true').length - 1, dialogs + 1, 'edit, list and delete confirmation are all sensitive');
  assert.match(code, /confirmDialog\([\s\S]*?'Delete template', true, \{ sensitive: true \}\)/, 'delete confirmation closes on any lock');
  const conf = slice(app, 'function confirmDialog(', 'async function showHistory()');
  assert.match(conf, /\{ sensitive = false \} = \{\}/);
  assert.match(conf, /sensitive,/);
  const lockAll = slice(app, 'async function lockAll(reason) {', 'S.keys.clear();');
  assert.match(lockAll, /lockGen \+= 1;/);
  assert.match(lockAll, /if \(finishCurrentDialog && \(dialogSensitive \|\|/);
  assert.ok(code.split('gen !== M.gen ||').length - 1 >= 6, 'checked after every wait');
  assert.ok(code.split('lgen !== lockGen').length - 1 >= 5, 'per-note lock stops the templates loop instead of reopening');
  assert.match(code, /keep: orig \? orig\.name : null/, 'editing a template whose name became a built-in allows keeping that name');
  assert.doesNotMatch(code, /innerHTML|insertAdjacentHTML|setAttribute\('style'|new RegExp|eval\(|Function\(/);
  assert.doesNotMatch(code, /console\./, 'template text never reaches a log');
  // The only toasts name a template or a length, never its text.
  for (const m of code.matchAll(/toast\(([^\n]*)/g)) assert.doesNotMatch(m[1], /\b(tpl|saved|t|orig|candidate)\.text\b(?!\.length)|\bsource\b(?!\.length)|\.desc\b/, m[1]);
});

test('inserting: editable note only, Read layout explains why it stops, slash title strips /name, and exact note limit', () => {
  const ins = slice(app, 'function insertTemplate(name, start = els.editor.selectionStart, end = els.editor.selectionEnd, { fromSlash = false } = {}) {', 'function templateSourceText() {');
  assert.match(ins, /if \(appLocked\(\) \|\| !isEditable\(note\) \|\| els\.editor\.hidden \|\| !tpl\) return false;/);
  assert.match(ins, /if \(paneLayout\(\)\.view === 'preview'\) \{\n\s+toast\('Switch to Write or Split layout to insert a template\.'\);\n\s+return false;\n\s+\}/);
  assert.ok(ins.indexOf('!isEditable(note)') < ins.indexOf("paneLayout().view === 'preview'"), 'a locked note is refused before any toast');
  assert.ok(ins.indexOf('!isEditable(note)') < ins.indexOf('titleFromBody('), 'a locked note is refused before its title could be read');
  assert.match(ins, /title: templates\.uses\(tpl\.text, 'title'\) \? titleFromBody\(note, fromSlash \? v\.slice\(0, start\) \+ v\.slice\(end\) : v\) : '',/);
  assert.match(ins, /const p = templates\.place\(v, \{ text: ex\.text, caret: ex\.caret, block: templates\.isBlock\(tpl\) \}, start, end\);/);
  assert.match(ins, /if \(p\.length > store\.LIMITS\.body\) \{/);
  assert.doesNotMatch(ins, /\+ 1 > store\.LIMITS\.body/, 'no off-by-one + 1');
  assert.match(ins, /replaceRange\(p\.start, p\.end, p\.text, p\.caret\);/);
  // Stripping the typed /name on line 1 gives the real title (Untitled on an empty note, or the rest of line 1).
  assert.equal(T.deriveTitle('/recon'.slice(0, 0) + '/recon'.slice(6)), 'Untitled');
  assert.equal(T.deriveTitle('# Acme /recon'.slice(0, 7) + '# Acme /recon'.slice(13)), 'Acme');
  assert.equal(T.deriveTitle('/recon\n# Real Title'.slice(0, 0) + '/recon\n# Real Title'.slice(6)), 'Real Title');
  // The Templates dialog also disables Insert in Read layout while keeping Save this note as a template.
  const dlg = slice(app, 'async function templatesDialog() {', '// ---------------------------------------------------------- find/replace');
  assert.match(dlg, /const canInsert = canSave && paneLayout\(\)\.view !== 'preview';/);
});

test('the plain-backup warning under a master passphrase mentions templates alongside notes', () => {
  const exp = slice(app, 'async function exportBackup() {', 'async function exportEncryptedBackup() {');
  assert.match(exp, /if \(masterOn\(\)\)/);
  assert.match(exp, /can read your notes and templates/);
});

test('the slash menu lists them after the built-in ones, marked "yours", and a built-in name wins', () => {
  const sl = slice(app, 'function updateSlash() {', 'function closeSlash() {');
  assert.match(sl, /const m = \/\\\/\(\[a-z0-9-\]\{0,20\}\)\$\/i\.exec\(v\.slice\(from, s\)\);/);
  assert.ok(sl.indexOf('...T.SLASH.filter(') < sl.indexOf('...S.templates.filter('));
  assert.match(sl, /S\.templates\.filter\(\(t\) => t\.name\.startsWith\(q\) && !SLASH_NAMES\.includes\(t\.name\)\)/);
  assert.match(sl, /c\.mine \? h\('span', \{ class: 'yours' \}, 'yours'\) : null/);
  const acc = slice(app, 'function acceptSlash(i) {', '// ------------------------------------------------------------- templates');
  assert.match(acc, /if \(cmd\.mine === true\) \{/);
  assert.match(acc, /insertTemplate\(cmd\.name, from, to, \{ fromSlash: true \}\);/);
  assert.match(app, /const SLASH_NAMES = Object\.freeze\(T\.SLASH\.map\(\(c\) => c\.name\)\);/);
  // No built-in quick insert has a name a template could not also have typed: the wider pattern changes nothing for them.
  for (const name of RESERVED) assert.match(name, /^[a-z0-9]{1,12}$/, name);
});

test('the page clears them with the rest of the state, and loads them from the state only', () => {
  const wipe = slice(app, 'function wipePage() {', 'function blockWindow(mode) {');
  assert.ok(wipe.includes('S.templates = [];'));
  assert.ok(wipe.includes('if (finishCurrentDialog) finishCurrentDialog(null);'), 'an open template dialog is closed and emptied');
  assert.equal(app.split('S.templates = state.templates || [];').length - 1, 1);
  assert.equal(app.split('S.templates = opened.state.templates || [];').length - 1, 1);
  // Every place that sets the list: load, unlock after a failed lock, the clear, a save in the dialog, a delete, an import.
  assert.equal((app.match(/S\.templates = /g) || []).length, 6);
});

test('import merges the templates of a backup and saves when only templates were added', () => {
  const imp = slice(app, 'async function importFiles(files) {', '// --------------------------------------------------------- linked files');
  assert.match(imp, /const tm = templates\.merge\(S\.templates, theirTemplates, SLASH_NAMES\);/);
  assert.equal(imp.split('stats.templates').length - 1, 2, 'the plain and the encrypted backup');
  assert.match(imp, /if \(\(!count && !templatesAdded\) \|\| gone\(\)\) return;\n\s+persistNow\(\);/);
  assert.ok(imp.indexOf('const checked = await reencodeImported(all, gone);') < imp.indexOf('templates.merge('), 'after the last wait and its check');
});
