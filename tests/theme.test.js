'use strict';
// The Custom theme: colour validation (the pickers, a pasted line, the stored state and the start-up copy all use
// one rule), the share line, the contrast check, and how the page applies the colours.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const theme = require('../js/core/theme.js');
const store = require('../js/core/store.js');

const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const app = read('js/app.js');
const css = read('css/style.css');
const html = read('index.html').replace(/\?v=[0-9.]+"/g, '"');
const EARLY = read('js/early-theme.js');
const slice = (text, from, to) => {
  const a = text.indexOf(from);
  assert.ok(a >= 0, `found: ${from}`);
  const b = text.indexOf(to, a + from.length);
  assert.ok(b > a, `found: ${to}`);
  return text.slice(a, b);
};

const NINE = ['#101010', '#202020', '#303030', '#404040', '#f0f0f0', '#a0a0a0', '#ff0066', '#00ffcc', '#ffcc00'];
const LINE = `cyberpad-theme:1:${NINE.join(',')}`;

test('nine tokens in a fixed order, with a label each', () => {
  assert.deepEqual([...theme.TOKENS], ['void', 'panel', 'raise', 'line', 'ink', 'dim', 'hot', 'cool', 'warn']);
  assert.equal(theme.LABELS.length, 9);
  assert.equal(theme.COUNT, 9);
  assert.equal(theme.LINE_PREFIX, 'cyberpad-theme:1:');
  assert.equal(theme.LINE_LENGTH, 88);
  assert.equal(LINE.length, 88);
});

test('a colour is # and six hex digits; upper case is accepted and written in lower case; nothing else passes', () => {
  assert.equal(theme.parseColour('#1a2b3c'), '#1a2b3c');
  assert.equal(theme.parseColour('#1A2B3C'), '#1a2b3c');
  assert.equal(theme.parseColour('#FfFfFf'), '#ffffff');
  const bad = [
    undefined, null, 0, 0x1a2b3c, {}, [], ['#1a2b3c'], '', '#', '1a2b3c', '#1a2b3', '#1a2b3cd', '#1a2b3c ', ' #1a2b3c', '#1a2b3g', '#abc', '#1a2b3cff',
    'red', 'rgb(1,2,3)', 'var(--x)', '#1a2b3c;', '#1a2b\n3', '# 1a2b3', '＃1a2b3c', '#１a2b3c', '#1a2b3c\n', 'url(x)', `#12345${String.fromCharCode(0x130)}`,
    '__proto__', 'constructor', '#000000;background:url(//x)',
  ];
  for (const b of bad) assert.equal(theme.parseColour(b), null, JSON.stringify(b));
});

test('exactly nine colours, as a real array; anything else is refused whole', () => {
  assert.deepEqual(theme.validateColours(NINE), NINE);
  assert.deepEqual(theme.validateColours(NINE.map((c) => c.toUpperCase())), NINE, 'upper case is normalised');
  assert.notEqual(theme.validateColours(NINE), NINE, 'a new array');
  const bad = [
    undefined, null, '', LINE, 9, {}, NINE.slice(0, 8), [...NINE, '#000000'], [], [...NINE.slice(0, 8), 'red'], [...NINE.slice(0, 8), null],
    [...NINE.slice(0, 8), ['#000000']], { ...NINE, length: 9 }, Object.assign(Object.create(null), { 0: '#000000', length: 9 }), new Array(9),
    NINE.map((c) => ` ${c}`), [NINE],
  ];
  for (const b of bad) assert.equal(theme.validateColours(b), null, String(JSON.stringify(b)).slice(0, 60));
  const hostile = JSON.parse('{"__proto__": ["#000000"], "length": 9}');
  assert.equal(theme.validateColours(hostile), null);
});

test('the share line: written from valid colours, read back only in its exact shape', () => {
  assert.equal(theme.formatLine(NINE), LINE);
  assert.equal(theme.formatLine(NINE.map((c) => c.toUpperCase())), LINE);
  assert.equal(theme.formatLine(NINE.slice(1)), null);
  assert.equal(theme.formatLine(null), null);
  assert.deepEqual(theme.parseLine(LINE), NINE);
  assert.deepEqual(theme.parseLine(`cyberpad-theme:1:${NINE.join(',').toUpperCase()}`), NINE, 'upper-case digits are accepted, as in the pickers');
  for (const name of theme.BUILT_IN_NAMES) assert.deepEqual(theme.parseLine(theme.formatLine(theme.builtIn(name))), theme.builtIn(name), name);
});

const BAD_LINES = [
  undefined, null, 5, {}, [LINE], '', 'cyberpad-theme:1:', LINE.slice(0, 87), `${LINE}0`, `${LINE} `, ` ${LINE}`, `${LINE}\n`, `\n${LINE}`,
  LINE.replace('cyberpad-theme:1:', 'cyberpad-theme:2:'), LINE.replace('cyberpad-theme:1:', 'CYBERPAD-THEME:1:'), LINE.replace('cyberpad-theme:1:', 'cyberpad_theme:1:'),
  LINE.replace(/,/g, ';'), LINE.replace(',', ' '), LINE.replace('#101010', '#10101g'), LINE.replace('#101010', '10101010'), LINE.replace('#101010,', '#101010#'),
  LINE.replace('#ffcc00', 'red;;;;'), LINE.replace('#ffcc00', '#ffcc0;'), `cyberpad-theme:1:${NINE.slice(0, 8).join(',')},#ffcc00,#000000`,
  `cyberpad-theme:1:${[...NINE.slice(0, 8), '#ffcc0'].join(',')},`, `${LINE}${'x'.repeat(10000)}`, LINE.replace('#101010', 'var(--)'),
  `cyberpad-theme:1:${',#10101'.repeat(9).slice(1)}`.padEnd(88, ','), LINE.replace('1:', '1 '), `${LINE.slice(0, 87)},`, `,${LINE.slice(0, 87)}`,
];

test('a malformed line is refused: length, prefix, separators, digits, extra text', () => {
  for (const b of BAD_LINES) assert.equal(theme.parseLine(b), null, String(JSON.stringify(b)).slice(0, 70));
});

test('WCAG relative luminance and contrast against known values', () => {
  assert.equal(theme.luminance('#000000'), 0);
  assert.equal(theme.luminance('#ffffff'), 1);
  assert.ok(Math.abs(theme.luminance('#ff0000') - 0.2126) < 1e-9);
  assert.ok(Math.abs(theme.luminance('#00ff00') - 0.7152) < 1e-9);
  assert.ok(Math.abs(theme.luminance('#0000ff') - 0.0722) < 1e-9);
  assert.ok(Math.abs(theme.luminance('#808080') - 0.2159) < 0.0001);
  assert.equal(theme.contrast('#000000', '#ffffff'), 21);
  assert.equal(theme.contrast('#ffffff', '#000000'), 21, 'the order does not matter');
  assert.equal(theme.contrast('#3ff2e8', '#3ff2e8'), 1);
  assert.equal(theme.contrast('#777777', '#ffffff').toFixed(2), '4.48', 'the well-known grey that just fails 4.5:1');
  assert.equal(theme.contrast('#767676', '#ffffff').toFixed(2), '4.54', 'and the one that just passes');
  assert.equal(theme.contrast('#0000ff', '#ffffff').toFixed(2), '8.59');
  assert.equal(theme.contrast('#FFFFFF', '#000000'), 21, 'upper case is the same colour');
  for (const bad of [null, 'red', '#fff', 5]) {
    assert.equal(theme.luminance(bad), null);
    assert.equal(theme.contrast(bad, '#000000'), null);
    assert.equal(theme.contrast('#000000', bad), null);
  }
});

test('light or dark follows the background: dark exactly when white text contrasts more than black text', () => {
  assert.equal(theme.scheme('#000000'), 'dark');
  assert.equal(theme.scheme('#ffffff'), 'light');
  assert.equal(theme.scheme(NINE), 'dark', 'given nine colours, the first is the background');
  for (let g = 0; g < 256; g++) {
    const c = `#${g.toString(16).padStart(2, '0').repeat(3)}`;
    const dark = theme.contrast(c, '#ffffff') >= theme.contrast(c, '#000000');
    assert.equal(theme.scheme(c), dark ? 'dark' : 'light', c);
  }
  for (const name of theme.BUILT_IN_NAMES) assert.equal(theme.scheme(theme.builtIn(name)), name === 'light' ? 'light' : 'dark', name);
  for (const bad of [null, 'red', [], ['red']]) assert.equal(theme.scheme(bad), 'dark');
});

test('the contrast check: text below 4.5:1, dim text or an accent below 3:1, each named', () => {
  for (const name of theme.BUILT_IN_NAMES) assert.deepEqual(theme.contrastWarnings(theme.builtIn(name)), [], `${name} passes its own check`);
  const flat = Array(9).fill('#808080');
  assert.deepEqual(theme.contrastWarnings(flat).map((w) => [w.token, w.min]), [['ink', 4.5], ['dim', 3], ['hot', 3], ['cool', 3], ['warn', 3]]);
  assert.equal(theme.contrastWarnings(flat)[0].ratio, 1);
  // #777 on white: 4.48, enough for dim text and accents, not for text.
  const grey = ['#ffffff', '#ffffff', '#ffffff', '#ffffff', '#777777', '#777777', '#777777', '#777777', '#777777'];
  const w = theme.contrastWarnings(grey);
  assert.deepEqual(w.map((x) => x.token), ['ink']);
  assert.equal(w[0].ratio.toFixed(2), '4.48');
  assert.equal(w[0].label, 'Text');
  // Panel, raised surface and lines are not text: they are not checked.
  assert.deepEqual(theme.contrastWarnings(['#000000', '#000000', '#000000', '#000000', '#ffffff', '#ffffff', '#ffffff', '#ffffff', '#ffffff']), []);
  assert.deepEqual(theme.contrastWarnings(null), []);
  assert.deepEqual(theme.contrastWarnings(NINE.slice(1)), []);
});

test('Start from: the built-in colours are the stylesheet\'s own, and any other name gives nothing', () => {
  for (const name of theme.BUILT_IN_NAMES) {
    const block = new RegExp(`\\[data-theme="${name}"\\] \\{([^}]*)\\}`).exec(css);
    assert.ok(block, name);
    const fromCss = theme.TOKENS.map((t) => new RegExp(`--${t}: (#[0-9a-f]{6});`).exec(block[1])[1]);
    assert.deepEqual(theme.builtIn(name), fromCss, name);
  }
  assert.deepEqual([...theme.BUILT_IN_NAMES].sort(), [...store.SCREEN_THEMES].sort());
  for (const bad of ['system', 'custom', '__proto__', 'constructor', 'length', '0', 0, null, undefined]) assert.equal(theme.builtIn(bad), null, String(bad));
  const a = theme.builtIn('neon');
  a[0] = '#000000';
  assert.equal(theme.builtIn('neon')[0], '#140f2e', 'a copy each time');
});

// ---------------------------------------------------------------- stored settings

test('settings without a Custom theme are exactly what they were', () => {
  const s = store.validateSettings(null);
  assert.equal(Object.prototype.hasOwnProperty.call(s, 'customTheme'), false);
  assert.deepEqual(Object.keys(s), Object.keys(store.DEFAULT_SETTINGS));
  for (const bad of [undefined, null, 'x', [], NINE.slice(1), [...NINE, '#000000'], { 0: '#000000' }, NINE.map(() => 'red')]) {
    const got = store.validateSettings({ theme: 'amber', customTheme: bad });
    assert.equal(Object.prototype.hasOwnProperty.call(got, 'customTheme'), false, String(JSON.stringify(bad)).slice(0, 40));
    assert.equal(JSON.stringify(got), JSON.stringify(store.validateSettings({ theme: 'amber' })));
  }
  const note = store.createNote('x', 1700000000000, 'aaaaaaaa-1111');
  const text = store.serialize({ notes: [note], settings: store.validateSettings({ theme: 'dark' }), activeId: note.id, trash: [] });
  assert.ok(!text.includes('customTheme') && !text.includes('templates'));
  assert.deepEqual(Object.keys(JSON.parse(text)), ['v', 'activeId', 'settings', 'notes']);
  assert.deepEqual(Object.keys(JSON.parse(text).settings), Object.keys(store.DEFAULT_SETTINGS));
});

test('Custom is a theme only together with nine valid colours; they are kept, in lower case, as the last setting', () => {
  const s = store.validateSettings({ theme: 'custom', customTheme: NINE.map((c) => c.toUpperCase()) });
  assert.equal(s.theme, 'custom');
  assert.deepEqual(s.customTheme, NINE);
  assert.equal(Object.keys(s).pop(), 'customTheme');
  // The colours stay when another theme is chosen, so Custom can be chosen again.
  assert.deepEqual(store.validateSettings({ theme: 'neon', customTheme: NINE }).customTheme, NINE);
  assert.equal(store.validateSettings({ theme: 'neon', customTheme: NINE }).theme, 'neon');
  for (const bad of [undefined, null, [], NINE.slice(1), NINE.map(() => '#12345'), 'cyberpad-theme:1:x']) {
    const got = store.validateSettings({ theme: 'custom', customTheme: bad });
    assert.equal(got.theme, 'neon', 'no valid colours: the default theme, not a half-made one');
    assert.equal(got.customTheme, undefined);
  }
  const inherited = Object.create({ customTheme: NINE });
  inherited.theme = 'custom';
  assert.equal(store.validateSettings(inherited).theme, 'neon', 'inherited colours do not count');
  const round = store.validateState(JSON.parse(store.serialize({ notes: [], settings: s, activeId: null }))).settings;
  assert.deepEqual(round, s);
  assert.deepEqual(store.validCustomTheme(NINE), NINE);
  assert.equal(store.validCustomTheme('x'), null);
});

// ---------------------------------------------------------------- the start-up script

function runEarly(items, opts = {}) {
  const props = [];
  const el = {
    dataset: { theme: 'neon' },
    style: { setProperty(name, value) { if (opts.styleThrows) throw new Error('boom'); props.push([name, value]); } },
  };
  if (opts.noStyle) delete el.style;
  const calls = [];
  const sandbox = {
    document: { documentElement: el },
    localStorage: { getItem(key) { calls.push(key); return Object.prototype.hasOwnProperty.call(items, key) ? items[key] : null; } },
    matchMedia: () => ({ matches: false }),
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(EARLY, sandbox); // must not throw
  return { theme: el.dataset.theme, scheme: el.dataset.scheme, props, calls };
}

test('start-up: a stored Custom theme sets the nine properties, the scheme and data-theme, with no flash', () => {
  const r = runEarly({ 'cyberpad.theme': 'custom', 'cyberpad.theme.custom': LINE });
  assert.equal(r.theme, 'custom');
  assert.equal(r.scheme, 'dark');
  assert.deepEqual(r.props, theme.TOKENS.map((t, i) => [`--c-${t}`, NINE[i]]));
  assert.deepEqual(r.calls, ['cyberpad.theme', 'cyberpad.theme.custom']);
  const light = runEarly({ 'cyberpad.theme': 'custom', 'cyberpad.theme.custom': theme.formatLine(theme.builtIn('light')) });
  assert.equal(light.scheme, 'light');
  const upper = runEarly({ 'cyberpad.theme': 'custom', 'cyberpad.theme.custom': `cyberpad-theme:1:${NINE.join(',').toUpperCase()}` });
  assert.deepEqual(upper.props.map((p) => p[1]), NINE, 'upper case is written in lower case, as everywhere');
});

test('start-up: the colours are read only for Custom, and a bad line leaves the default theme and sets nothing', () => {
  const other = runEarly({ 'cyberpad.theme': 'amber', 'cyberpad.theme.custom': LINE });
  assert.equal(other.theme, 'amber');
  assert.deepEqual(other.props, []);
  assert.deepEqual(other.calls, ['cyberpad.theme']);
  assert.equal(other.scheme, undefined);
  for (const bad of [...BAD_LINES.filter((b) => typeof b === 'string' || b == null), 'custom', '{"void":"#000000"}']) {
    const r = runEarly({ 'cyberpad.theme': 'custom', 'cyberpad.theme.custom': bad });
    assert.equal(r.theme, 'neon', String(JSON.stringify(bad)).slice(0, 70));
    assert.deepEqual(r.props, []);
    assert.equal(r.scheme, undefined);
  }
  assert.equal(runEarly({ 'cyberpad.theme': 'custom' }).theme, 'neon', 'no colours stored');
});

test('start-up: its check and the core check accept and refuse the same lines, and agree on light or dark', () => {
  const lines = [LINE, ...BAD_LINES.filter((b) => typeof b === 'string'), ...theme.BUILT_IN_NAMES.map((n) => theme.formatLine(theme.builtIn(n)))];
  for (let g = 0; g < 256; g += 3) lines.push(theme.formatLine([`#${g.toString(16).padStart(2, '0').repeat(3)}`, ...NINE.slice(1)]));
  for (const line of lines) {
    const core = theme.parseLine(line);
    const r = runEarly({ 'cyberpad.theme': 'custom', 'cyberpad.theme.custom': line });
    assert.equal(r.theme === 'custom', core !== null, line.slice(0, 70));
    if (core) {
      assert.deepEqual(r.props.map((p) => p[1]), core);
      assert.equal(r.scheme, theme.scheme(core), line);
    }
  }
  assert.ok(EARLY.includes("var PREFIX = 'cyberpad-theme:1:';"));
  assert.ok(EARLY.includes("var names = ['void', 'panel', 'raise', 'line', 'ink', 'dim', 'hot', 'cool', 'warn'];"));
});

test('start-up: it never throws, whatever the page gives it', () => {
  assert.equal(runEarly({ 'cyberpad.theme': 'custom', 'cyberpad.theme.custom': LINE }, { styleThrows: true }).theme, 'neon');
  assert.equal(runEarly({ 'cyberpad.theme': 'custom', 'cyberpad.theme.custom': LINE }, { noStyle: true }).theme, 'neon');
  assert.doesNotMatch(EARLY, /innerHTML|setAttribute|cssText|insertRule|eval|Function\(/);
  assert.equal(EARLY.split('setProperty(').length - 1, 1);
  assert.ok(EARLY.includes("root.style.setProperty('--c-' + names[i], colours[i]);"));
});

// ---------------------------------------------------------------- the page

test('the stylesheet maps the nine properties to its tokens, with Neon as the fallback, and print still wins', () => {
  const block = /\n\[data-theme="custom"\] \{([^}]*)\}/.exec(css);
  assert.ok(block);
  const neon = theme.builtIn('neon');
  theme.TOKENS.forEach((t, i) => assert.ok(block[1].includes(`--${t}: var(--c-${t}, ${neon[i]});`), t));
  assert.match(block[1], /--sel: color-mix\(in srgb, var\(--hot\) 32%, transparent\);/);
  assert.match(block[1], /--glow-strength: 0\.42;/);
  assert.match(css, /\n\[data-theme="custom"\]\[data-scheme="light"\] \{\n {2}--sel: color-mix\(in srgb, var\(--hot\) 18%, transparent\);\n {2}--glow-strength: 0;\n\}/);
  assert.match(css, /:root\[data-theme="light"\],\n:root\[data-theme="custom"\]\[data-scheme="light"\] \{ color-scheme: light; \}/);
  assert.match(css, /\[data-theme="light"\] body\.crt::after,\n\[data-theme="custom"\]\[data-scheme="light"\] body\.crt::after \{/);
  // Script sets --c-* only, never the tokens themselves: an inline --void would beat the print rules.
  assert.ok(css.indexOf('[data-theme="custom"] {') < css.indexOf('@media print {'));
  assert.match(slice(css, '@media print {', '@page'), /:root,\n {2}\[data-theme\] \{\n {4}--void: #fff;/);
  assert.doesNotMatch(app, /setProperty\('--(void|panel|raise|line|ink|dim|hot|cool|warn)'/);
  assert.doesNotMatch(css, /url\(/i);
});

test('the colours reach the root in one place, through the CSSOM, from validated values only', () => {
  const fn = slice(app, 'function applyTheme() {', 'function syncHostTheme() {');
  assert.match(fn, /const colours = theme === store\.CUSTOM_THEME \? store\.validCustomTheme\(customColours\(\)\) : null;/);
  theme.TOKENS.forEach((t, i) => assert.ok(fn.includes(`st.setProperty('--c-${t}', colours[${i}]);`), t));
  assert.equal(fn.split('setProperty(').length - 1, 9);
  assert.match(fn, /for \(const p of CUSTOM_PROPS\) st\.removeProperty\(p\);/);
  assert.ok(app.includes(`const CUSTOM_PROPS = Object.freeze([${theme.TOKENS.map((t) => `'--c-${t}'`).join(', ')}]);`));
  assert.equal(app.split("setProperty('--c-").length - 1, 9, 'nowhere else');
  assert.match(app, /function customColours\(\) \{ return store\.validCustomTheme\(themeDraft !== null \? themeDraft : S\.settings\.customTheme\); \}/);
  assert.doesNotMatch(app, /innerHTML|insertAdjacentHTML|setAttribute\(\s*'style'|cssText|insertRule/);
  assert.equal(app.split('dataset.theme = ').length - 1, 1, 'data-theme is written in one place');
  assert.match(slice(app, 'function applySettings() {', 'syncHostTheme();'), /applyTheme\(\);\n\s+rememberTheme\(s\.theme\);/);
});

test('the desktop host still gets one of its five names: Custom is light or dark to it', () => {
  const host = slice(app, 'function hostThemeName() {', 'let shownCustom');
  assert.match(host, /return theme === store\.CUSTOM_THEME \? themeCore\.scheme\(customColours\(\)\) : theme;/);
  assert.match(slice(app, 'function syncHostTheme() {', 'function rememberTheme(setting) {'), /const theme = hostThemeName\(\);/);
  const calls = [...app.matchAll(/platform\.setHostTheme\(([^)]*)\)/g)].map((m) => m[1]);
  assert.deepEqual(calls, ['theme', 'theme']);
  const start = slice(app, 'function showMasterScreen(mode) {', 'function hideMasterScreen() {');
  assert.match(start, /const theme = shown === store\.CUSTOM_THEME \? \(document\.documentElement\.dataset\.scheme === 'light' \? 'light' : 'dark'\) : shown;/);
  assert.match(start, /store\.SCREEN_THEMES\.includes\(theme\)/);
  const platform = read('js/platform.js');
  assert.ok(platform.includes("const HOST_THEMES = Object.freeze(['neon', 'amber', 'terminal', 'light', 'dark']);"), 'no new name for the host');
  assert.equal(theme.scheme(NINE) === 'light' || theme.scheme(NINE) === 'dark', true);
});

test('the menu, the palette and the editor: Custom is the seventh choice, and nothing is passed bare', () => {
  assert.match(html, /<option value="terminal">Terminal green<\/option>\n\s+<option value="custom">Custom<\/option>\n\s+<\/select>/);
  const options = [...html.matchAll(/<option value="([a-z]+)">/g)].map((m) => m[1]);
  assert.deepEqual(options, [...store.THEMES]);
  assert.ok(app.includes("custom: 'Custom' };"));
  assert.ok(app.includes("C('Settings', 'Custom theme…', () => customThemeDialog()),"));
  assert.doesNotMatch(app, /,\s*(customThemeDialog|applyTheme|setTheme)\s*[,)]/);
  const set = slice(app, 'function setTheme(theme) {', 'async function customThemeDialog() {');
  assert.match(set, /if \(theme === store\.CUSTOM_THEME && !store\.validCustomTheme\(S\.settings\.customTheme\)\) \{/, 'Custom without colours opens the editor instead');
  assert.equal(html.split('<script src="js/core/theme.js"></script>').length - 1, 1);
  assert.ok(html.indexOf('js/core/theme.js') < html.indexOf('js/core/store.js'));
});

test('the editor: a live preview that is never saved by itself, and colours only', () => {
  const dlg = slice(app, 'async function customThemeDialog() {', 'function toggleCrt() {');
  assert.match(dlg, /themeDraft = store\.validCustomTheme\(colours\);\n\s+applyTheme\(\);/);
  assert.match(dlg, /themeDraft = null; \/\/ whatever happened/);
  assert.ok(dlg.indexOf('themeDraft = null; // whatever happened') < dlg.indexOf('S.settings.customTheme = final;'));
  assert.match(dlg, /const final = res && gen === M\.gen && !appLocked\(\) \? store\.validCustomTheme\(res\) : null;/);
  assert.equal(dlg.split('S.settings.customTheme = ').length - 1, 1);
  assert.equal(app.split('S.settings.customTheme = ').length - 1, 1, 'saved in one place, from the validated value');
  assert.match(dlg, /const got = themeCore\.parseLine\(paste\.value\);/);
  assert.match(dlg, /h\('input', \{ type: 'color', id: `ct-\$\{token\}`, value: colours\[i\] \}\)/);
  assert.match(dlg, /copyText\(share\.value, NOT_FROM_NOTE\);/);
  assert.doesNotMatch(dlg, /S\.notes|bodyOf|titleOf|els\.editor|S\.plain|console\./, 'it reads no note');
  assert.doesNotMatch(dlg, /\.style\b/, 'no inline style: the stylesheet does the layout');
  // The start-up copy is written from the saved colours only, never from the ones being tried.
  assert.doesNotMatch(slice(app, 'function rememberTheme(setting) {', 'function applySettings() {'), /themeDraft|customColours\(/);
  // A cleared page keeps the theme on screen and forgets the colours being tried.
  const wipe = slice(app, 'function wipePage() {', 'function blockWindow(mode) {');
  assert.ok(wipe.includes('S.settings = store.validateSettings({ theme: S.settings.theme, customTheme: S.settings.customTheme });'));
  assert.ok(wipe.includes('themeDraft = null;'));
});
