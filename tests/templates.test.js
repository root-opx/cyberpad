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
    good({ text: '' }), good({ text: 'x'.repeat(20001) }), good({ text: 'nul\u0000' }), good({ text: ['x'] }), good({ text: null }),
    { name: 'recon' }, { text: 'x' }, { desc: 'd', text: 'x' },
  ];
  for (const r of refused) assert.equal(tpl.validateTemplate(r), null, String(JSON.stringify(r)).slice(0, 60));
  // Nothing is trimmed, lower-cased or cut to make it fit.
  assert.equal(tpl.validateTemplate(good({ name: ' recon' })), null);
  assert.equal(tpl.validateTemplate(good({ name: 'RECON' })), null);
  assert.deepEqual(tpl.validateTemplate(good({ text: 'x'.repeat(20000) })).text.length, 20000);
  assert.deepEqual(tpl.validateTemplate(good({ desc: 'd'.repeat(60) })).desc.length, 60);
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
  for (const c of [good(), good({ name: 'ab' }), good({ desc: '' }), good({ name: 'Recon' }), good({ text: '' }), good({ desc: 'a\tb' })]) {
    assert.equal(p(c) === null, tpl.validateTemplate(c) !== null, JSON.stringify(c));
  }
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

test('values that are not strings count as empty, inherited ones are not read, and the title is cut at 200 characters', () => {
  assert.equal(tpl.expand('[{{date}}][{{time}}][{{utc}}][{{title}}]', { date: 5, time: null, utc: {}, title: ['x'] }).text, '[][][][]');
  assert.equal(tpl.expand('[{{date}}]', undefined).text, '[]');
  assert.equal(tpl.expand('[{{date}}]', Object.create({ date: 'inherited' })).text, '[]');
  assert.equal(tpl.expand('{{title}}', { title: 'x'.repeat(5000) }).text.length, 200);
  assert.deepEqual(tpl.expand(null, {}), { text: '', caret: 0 });
  assert.deepEqual(tpl.expand(undefined, {}), { text: '', caret: 0 });
  // The largest template full of titles stays bounded.
  const big = tpl.expand('{{title}}'.repeat(2222), { title: 'x'.repeat(5000) });
  assert.equal(big.text.length, 2222 * 200);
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

test('every dialog that shows template text is sensitive, and nothing goes on after a lock', () => {
  const code = slice(app, '// ------------------------------------------------------------- templates', '// ---------------------------------------------------------- find/replace');
  const dialogs = code.split('await showDialog({').length - 1;
  assert.equal(dialogs, 2);
  assert.equal(code.split('sensitive: true,').length - 1, dialogs);
  assert.ok(code.split('gen !== M.gen || appLocked()').length - 1 >= 3, 'checked after every wait');
  assert.doesNotMatch(code, /innerHTML|insertAdjacentHTML|setAttribute\('style'|new RegExp|eval\(|Function\(/);
  assert.doesNotMatch(code, /console\./, 'template text never reaches a log');
  // The only toasts name a template or a length, never its text.
  for (const m of code.matchAll(/toast\(([^\n]*)/g)) assert.doesNotMatch(m[1], /\b(tpl|saved|t|orig|candidate)\.text\b(?!\.length)|\bsource\b(?!\.length)|\.desc\b/, m[1]);
});

test('inserting: an editable note only, the title read only when asked for, and the note limit kept', () => {
  const ins = slice(app, 'function insertTemplate(name, start = els.editor.selectionStart, end = els.editor.selectionEnd) {', 'function templateSourceText() {');
  assert.match(ins, /if \(appLocked\(\) \|\| !isEditable\(note\) \|\| els\.editor\.hidden \|\| !tpl\) return false;/);
  assert.ok(ins.indexOf('!isEditable(note)') < ins.indexOf('titleOf(note)'), 'a locked note is refused before its title could be read');
  assert.match(ins, /title: templates\.uses\(tpl\.text, 'title'\) \? titleOf\(note\) : '',/);
  assert.match(ins, /> store\.LIMITS\.body\) \{/);
  assert.match(ins, /insertExpansion\(\{ text: ex\.text, caret: ex\.caret, block: templates\.isBlock\(tpl\) \}, start, end\);/);
});

test('the slash menu lists them after the built-in ones, marked "yours", and a built-in name wins', () => {
  const sl = slice(app, 'function updateSlash() {', 'function closeSlash() {');
  assert.match(sl, /const m = \/\\\/\(\[a-z0-9-\]\{0,20\}\)\$\/i\.exec\(v\.slice\(from, s\)\);/);
  assert.ok(sl.indexOf('...T.SLASH.filter(') < sl.indexOf('...S.templates.filter('));
  assert.match(sl, /S\.templates\.filter\(\(t\) => t\.name\.startsWith\(q\) && !SLASH_NAMES\.includes\(t\.name\)\)/);
  assert.match(sl, /c\.mine \? h\('span', \{ class: 'yours' \}, 'yours'\) : null/);
  const acc = slice(app, 'function acceptSlash(i) {', '// ------------------------------------------------------------- templates');
  assert.match(acc, /if \(cmd\.mine === true\) \{/);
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
