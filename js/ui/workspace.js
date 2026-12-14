/* UI for the workspace and settings. The controller owns note access and all mutations. */
(function (root) {
  'use strict';
  const { dom: { h }, theme, store } = root.NP;

  function icon(name) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('class', 'ui-icon');
    svg.setAttribute('aria-hidden', 'true');
    const use = document.createElementNS(ns, 'use');
    use.setAttribute('href', '#icon-' + name);
    svg.append(use);
    return svg;
  }

  function button(label, fn, attrs = {}) {
    const el = h('button', { type: 'button', ...attrs }, label);
    el.addEventListener('click', fn);
    return el;
  }

  function tab({ id, title, symbol, current, closable }) {
    return h('div', { class: 'note-tab', 'data-tab': id },
      h('button', { type: 'button', class: 'tab-open', title, 'aria-current': current ? 'page' : null },
        icon(symbol), h('span', null, title)),
      closable && h('button', { type: 'button', class: 'tab-close', 'aria-label': 'Close tab ' + title, title: 'Close tab' }, icon('close')));
  }

  function outline({ headings, tasks, links, jump, toggle, open, close }) {
    const nodes = [h('div', { class: 'outline-head' }, h('h2', null, 'Outline'),
      button(icon('close'), close, { class: 'icon-btn', 'aria-label': 'Close outline' }))];
    for (const hd of headings) {
      nodes.push(button(hd.text, () => jump(hd.line), { class: 'outline-link', 'data-level': hd.level, title: 'Line ' + (hd.line + 1) }));
    }
    if (!headings.length) nodes.push(h('p', null, 'Add a Markdown heading to jump to it here.'));
    if (tasks.length) {
      nodes.push(h('h3', null, 'Tasks · ' + tasks.filter((t) => t.done).length + '/' + tasks.length));
      for (const t of tasks) {
        const input = h('input', { type: 'checkbox', checked: t.done, 'data-task': t.line });
        input.addEventListener('change', () => toggle(t.line));
        nodes.push(h('label', null, input, h('span', null, t.text)));
      }
    }
    if (links.length) {
      nodes.push(h('h3', null, 'Linked notes'));
      for (const l of links) nodes.push(button([icon('link'), l.title], () => open(l.id), { class: 'outline-link' }));
    }
    return nodes;
  }

  const symbols = {
    'Recent notes': 'history', Note: 'note', Notes: 'note', File: 'folder', Edit: 'pen', Format: 'list',
    Text: 'pen', Insert: 'plus', View: 'eye', Settings: 'gear', Tools: 'bolt', CTF: 'code',
    Vault: 'lock', Security: 'shield', Headings: 'hash', Tags: 'hash',
  };
  function sectionIcon(name) { return icon(symbols[name] || 'bolt'); }

  const commandIcons = new Map([
    ['New note', 'plus'], ['Open today’s log', 'book'], ['Pin note', 'pin'], ['Unpin note', 'pin'],
    ['Duplicate note', 'copy'], ['Show version history', 'history'], ['Go to heading', 'hash'],
    ['Script mode: choose a language…', 'code'], ['Delete note', 'trash'], ['Move to folder…', 'folder'],
    ['Layout: Write only', 'pen'], ['Layout: Split', 'split'], ['Layout: Read only', 'book'],
    ['Zen mode', 'expand'], ['Show note outline', 'ins'], ['Hide note outline', 'ins'],
  ]);

  function paletteLabel(item, category, query) {
    const title = item.title;
    const label = h('span', { class: 'label', title });
    const text = query.trim().replace(/^[>@#]/, '').trim();
    const at = text ? title.toLowerCase().indexOf(text.toLowerCase()) : -1;
    if (at < 0) label.textContent = title;
    else label.append(title.slice(0, at), h('mark', null, title.slice(at, at + text.length)), title.slice(at + text.length));
    const symbol = !item.id && commandIcons.get(title);
    return [symbol ? icon(symbol) : sectionIcon(category), label];
  }

  function preferences({ initial, settings, change, themePicker, masterOn, unlocked, editable, action }) {
    const menu = h('nav', { class: 'pref-menu', 'aria-label': 'Settings categories' });
    const pane = h('section', { class: 'pref-pane' });
    const row = (title, control) => h('label', { class: 'pref-row' }, title, control);
    const check = (key, title) => {
      const field = h('input', { type: 'checkbox', role: 'switch', checked: settings[key] });
      field.addEventListener('change', () => change(key, field.checked));
      return row(title, field);
    };
    const select = (key, title, options) => {
      const field = h('select', null, options.map(([value, name]) => h('option', { value }, name)));
      field.value = settings[key];
      field.addEventListener('change', () => change(key, typeof settings[key] === 'number' ? Number(field.value) : field.value));
      return row(title, field);
    };
    const launch = (label, id, disabled = false) => button([label, icon('right')], () => action(id), { class: 'pref-action', disabled });
    function appearance() {
      const swatches = h('div', { class: 'pref-themes' });
      const choose = (name) => {
        if (name === 'custom' && !settings.customTheme) { action('custom'); return; }
        change('theme', name);
        themePicker.value = name;
        for (const b of swatches.children) b.setAttribute('aria-pressed', String(b.dataset.choice === name));
      };
      for (const name of ['neon', 'light', 'dark']) {
        const [bg, side, , line, , , hot, cool] = theme.builtIn(name);
        const sample = h('span', { class: 'pref-sample', 'aria-hidden': 'true' });
        for (const [k, v] of Object.entries({ bg, side, line, hot, cool })) sample.style.setProperty('--sw-' + k, v);
        swatches.append(button([sample, name[0].toUpperCase() + name.slice(1)], () => choose(name),
          { 'data-choice': name, 'aria-pressed': String(settings.theme === name) }));
      }
      themePicker.value = settings.theme;
      themePicker.onchange = () => choose(themePicker.value);
      return [swatches, row('Screen theme', themePicker), launch('Custom colours', 'custom'),
        check('compactSidebar', 'Compact note list'), check('keyboardHints', 'Keyboard hints'),
        check('paletteSections', 'Show sections in the command palette'),
        check('crt', 'CRT scanlines'), check('boot', 'Boot animation')];
    }
    function editor() {
      const size = h('input', { type: 'range', 'aria-label': 'Editor font size' });
      size.min = 13;
      size.max = 21;
      size.value = settings.editorSize;
      const value = h('output', null, size.value + ' px');
      size.addEventListener('input', () => { value.textContent = size.value + ' px'; change('editorSize', Number(size.value)); });
      return [h('div', { class: 'pref-editor-sample', 'aria-hidden': 'true' },
        h('strong', null, '## Field notes'), h('div', null, '- [x] Review the layout')),
        row('Font size', h('span', { class: 'pref-size' }, size, value)),
        select('lineNumbers', 'Line numbers', [['all', 'Every note'], ['script', 'Scripts only'], ['off', 'Off']]),
        check('highlightLine', 'Highlight the current numbered line'),
        check('ruler', 'Text width ruler'), check('selectionToolbar', 'Formatting toolbar on selection'),
        check('syntaxColors', 'Syntax colouring'), check('arrows', 'Replace arrows as you type')];
    }
    function preview() {
      const fonts = ['Arial', 'Verdana', 'Georgia', 'Cambria', 'Times New Roman', 'Consolas'];
      const family = h('select', null, h('option', { value: '' }, 'Default (Segoe UI)'),
        fonts.map((font) => h('option', { value: font }, font)), h('option', { value: 'custom' }, 'Custom…'));
      const current = settings.previewFont;
      family.value = current && !fonts.includes(current) ? 'custom' : current;
      const name = h('input', { type: 'text', maxlength: 80, autocomplete: 'off', placeholder: 'e.g. Inter',
        value: family.value === 'custom' ? current : '', 'aria-describedby': 'preview-font-help' });
      const hint = 'Enter a font installed on this device. If unavailable, the default font is used.';
      const help = h('p', { id: 'preview-font-help', role: 'status' }, hint);
      const custom = h('div', { class: 'pref-font-custom', hidden: family.value !== 'custom' },
        row('Font name', name), help);
      const applyName = () => {
        const font = store.validPreviewFont(name.value);
        const invalid = !!name.value.trim() && !font;
        name.setAttribute('aria-invalid', String(invalid));
        help.textContent = invalid ? 'Enter a single font name without double quotes, commas or a file path.' : hint;
        if (!invalid) change('previewFont', font);
      };
      name.addEventListener('input', applyName);
      family.addEventListener('change', () => {
        custom.hidden = family.value !== 'custom';
        if (custom.hidden) change('previewFont', family.value);
        else { applyName(); name.focus(); }
      });
      return [row('Preview font', family), custom,
        h('div', { class: 'pref-preview-sample', 'aria-hidden': 'true' },
          h('strong', null, 'Field notes'), 'Review the ', h('em', null, 'latest changes'), ' in ', h('code', null, 'notes.md'), '.'),
        check('largePreview', 'Larger preview text'), check('math', 'Render formulas'),
        check('syncScroll', 'Scroll the preview with the editor')];
    }
    function privacy() {
      return [h('p', null, masterOn ? 'A master passphrase protects this workspace.' : 'Protect all notes and settings with a master passphrase.'),
        masterOn ? launch('Change master passphrase', 'changeMaster') : launch('Set master passphrase', 'setMaster'),
        masterOn && launch('Remove master passphrase', 'removeMaster'),
        (masterOn || unlocked) && launch(masterOn ? 'Lock CyberPad now' : 'Lock encrypted notes', 'lock'),
        select('autoLockMinutes', 'Lock after inactivity', store.AUTOLOCK.map((n) => [n, n + ' min'])),
        check('lockOnHide', 'Lock when hidden or minimised'),
        check('clearClipboard', 'Clear copies from encrypted notes after 30 seconds')];
    }
    function tools() {
      return [h('p', null, 'Calculations run locally. Use an unlocked note to work with its text.'),
        launch('CVSS calculator · 3.1 and 4.0', 'cvss'), launch('Hash a file', 'hashFile'),
        launch('Hash selection or note', 'hash', !editable), launch('Scan note for secrets', 'scan', !editable),
        launch('Subnet calculator', 'subnet')];
    }
    function feedback() {
      return [h('p', null, 'Warnings and undo actions always appear. You can also check save status at the bottom of the window.'),
        check('saveConfirmations', 'Show confirmations after Ctrl+S'),
        check('sound', 'Typing sounds')];
    }
    function shortcuts() {
      const pairs = [['Command palette', 'Ctrl K'], ['Switch palette layout', 'F2'], ['New note', 'Alt N'],
        ['Settings', 'Ctrl ,'], ['Zen mode', 'Alt Z'], ['Lock', 'Alt L']];
      return [...pairs.map(([label, keys]) => h('div', { class: 'pref-row' }, label, h('kbd', null, keys))),
        launch('All keyboard shortcuts', 'shortcuts')];
    }
    const pages = [['Appearance', 'sun', appearance], ['Editor', 'pen', editor], ['Preview', 'book', preview], ['Privacy', 'lock', privacy],
      ['Tools', 'shield', tools], ['Notifications', 'checkCircle', feedback], ['Shortcuts', 'bolt', shortcuts]];
    function show(name, build) {
      for (const item of menu.children) item.setAttribute('aria-pressed', String(item.textContent === name));
      pane.replaceChildren(h('h3', null, name), ...build().filter(Boolean));
      pane.scrollTop = 0;
    }
    for (const [name, symbol, build] of pages) menu.append(button([icon(symbol), name], () => show(name, build)));
    const page = pages.find(([name]) => name === initial) || pages[0];
    show(page[0], page[2]);
    return h('div', { class: 'pref-layout' }, menu, pane);
  }

  root.NP.workspaceUI = { icon, tab, outline, sectionIcon, paletteLabel, preferences };
})(self);
