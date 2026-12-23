/*
 * The fields of the "Import Nmap scan" dialog. The controller (app.js) opens the dialog, checks the folder and
 * creates the note; this only builds nodes and reads them. No text from the scan is shown here, only numbers.
 */
(function (root, factory) {
  'use strict';
  const mod = factory();
  if (typeof module === 'object' && module.exports) module.exports = mod;
  else (root.NP = root.NP || {}).nmapui = mod;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const LANGS = [['en', 'English'], ['it', 'Italian']];
  const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

  /** `h` is NP.dom.h and `summary` comes from NP.nmap.summary. Returns { nodes, folder, values() }. */
  function buildForm(h, { summary, folder, folderMax, lang }) {
    const input = h('input', {
      type: 'text', id: 'nmap-folder', maxlength: folderMax, autocomplete: 'off', placeholder: 'e.g. Acme/Network', value: folder,
    });
    const language = h('select', { id: 'nmap-lang' }, LANGS.map(([value, label]) => h('option', { value }, label)));
    language.value = LANGS.some(([value]) => value === lang) ? lang : 'en';
    const box = (id, checked) => h('input', { type: 'checkbox', id, checked });
    const scripts = summary.scripts > 0 ? box('nmap-scripts', true) : null;
    const openFiltered = summary.openFiltered > 0 ? box('nmap-open-filtered', false) : null;
    const encrypt = box('nmap-encrypt', false);
    const line = (el, text) => h('div', null, h('label', { class: 'check' }, el, text)); // one on each line
    const found = `${count(summary.up, 'host')} up${summary.total === null ? '' : ` of ${summary.total}`}, ${count(summary.open, 'open port')}.`;
    const nodes = [
      h('p', { role: 'status' }, found),
      summary.complete ? null : h('p', null, 'The scan was interrupted. Only what is complete in the file is imported, and the note says so.'),
      h('label', { class: 'field' }, h('span', null, 'Folder (optional)'), input),
      h('label', { class: 'field' }, h('span', null, 'Language of the headings'), language),
      scripts && line(scripts, `Include ${count(summary.scripts, 'script output')}`),
      openFiltered && line(openFiltered, `Include ${count(summary.openFiltered, 'port')} in the state open|filtered`),
      line(encrypt, 'Encrypt the note'),
    ];
    const on = (el) => !!el && el.checked === true;
    return {
      nodes,
      folder: input,
      values: () => ({
        folder: input.value, lang: language.value, scripts: on(scripts), openFiltered: on(openFiltered), encrypt: on(encrypt),
      }),
    };
  }

  return { buildForm };
});
