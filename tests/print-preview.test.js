'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function surface() {
  const values = new Map();
  const classes = new Set(['preview']);
  return {
    classes, values,
    style: { setProperty: (key, value) => values.set(key, value), removeProperty: (key) => values.delete(key) },
    classList: {
      add: (value) => classes.add(value),
      toggle: (value, on) => on ? classes.add(value) : classes.delete(value),
      remove: (...names) => names.forEach((name) => classes.delete(name)),
    },
  };
}

function fixture() {
  const root = surface();
  const preview = surface();
  const self = { NP: { dom: {}, workspaceUI: {} } };
  const script = fs.readFileSync(path.join(__dirname, '../js/ui/print.js'), 'utf8');
  vm.runInNewContext(script, { self, document: { documentElement: root } });
  return { root, preview, ui: self.NP.printUI };
}

test('landscape dimensions and type options reach the print stylesheet, and clear after printing', () => {
  const { root, preview, ui } = fixture();
  ui.start(preview, { paper: 'A4', orientation: 'landscape', margin: '25', size: '14', font: 'serif', urls: true });
  assert.equal(root.values.get('--page-size'), '297mm 210mm');
  assert.equal(root.values.get('--page-margin'), '25mm');
  assert.equal(preview.values.get('--pdf-height'), '210mm');
  assert.equal(preview.values.get('--pdf-size'), '14pt');
  assert.equal(preview.values.get('--pdf-font'), 'Georgia, serif');
  assert.ok(preview.classes.has('pdf-urls'));
  ui.clear(preview);
  assert.equal(root.values.size, 0);
  assert.equal(preview.values.size, 0);
  assert.deepEqual([...preview.classes], ['preview']);
});

test('Letter portrait can follow the screen reading font without changing it', () => {
  const { root, preview, ui } = fixture();
  root.style.setProperty('--preview-font', 'My Reading Font');
  ui.start(preview, { paper: 'letter', orientation: 'portrait', margin: '12', size: '11', font: 'preview', urls: false });
  assert.equal(root.values.get('--page-size'), '215.9mm 279.4mm');
  assert.equal(root.values.get('--page-margin'), '12mm');
  assert.equal(preview.values.get('--pdf-font'), 'var(--preview-font, var(--ui))');
  assert.ok(!preview.classes.has('pdf-urls'));
  ui.clear(preview);
  assert.equal(root.values.get('--preview-font'), 'My Reading Font');
});
