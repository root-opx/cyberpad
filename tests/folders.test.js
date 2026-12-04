'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const F = require('../js/core/folders.js');
const store = require('../js/core/store.js');

const root = path.join(__dirname, '..');
const read = (...p) => fs.readFileSync(path.join(root, ...p), 'utf8');
const slice = (src, from, to) => {
  const a = src.indexOf(from);
  assert.ok(a >= 0, `missing: ${from}`);
  const b = to ? src.indexOf(to, a + from.length) : src.length;
  assert.ok(b > a, `missing end: ${to}`);
  return src.slice(a, b);
};

// --------------------------------------------------------- path validation

test('cleanSegment and cleanPath accept valid names and nested paths up to 5 levels and 200 chars', () => {
  assert.equal(F.LIMITS.segment, 40);
  assert.equal(F.LIMITS.depth, 5);
  assert.equal(F.LIMITS.path, 200);
  assert.equal(F.LIMITS.folders, 100);
  assert.equal(F.cleanSegment('  Client   work '), 'Client work');
  assert.equal(F.cleanSegment('a'.repeat(40)), 'a'.repeat(40));
  assert.equal(F.cleanPath('Acme'), 'Acme');
  assert.equal(F.cleanPath('  Acme /  Web  / Findings '), 'Acme/Web/Findings');
  assert.equal(F.cleanPath('A/B/C/D/E'), 'A/B/C/D/E');
  // 40 + 40 + 40 + 40 + 36 + 4 slashes = 200 characters: exact limit passes.
  const exact200 = ['a'.repeat(40), 'b'.repeat(40), 'c'.repeat(40), 'd'.repeat(40), 'e'.repeat(36)].join('/');
  assert.equal(exact200.length, 200);
  assert.equal(F.cleanPath(exact200), exact200);
  assert.equal(F.isValidPath(exact200), true);
  // 201 characters (even with every segment <= 40): rejected.
  const over200 = ['a'.repeat(40), 'b'.repeat(40), 'c'.repeat(40), 'd'.repeat(40), 'e'.repeat(37)].join('/');
  assert.equal(over200.length, 201);
  assert.equal(F.cleanPath(over200), '');
  assert.equal(F.isValidPath(over200), false);
  // Prototype-looking names are ordinary strings and stay safe.
  for (const name of ['__proto__', 'constructor', 'toString', 'hasOwnProperty']) {
    assert.equal(F.cleanPath(name), name);
    assert.equal(F.isValidPath(name), true);
    assert.equal(F.cleanPath(`${name}/${name}`), `${name}/${name}`);
  }
});

test('cleanPath and isValidPath reject bad segments, bad characters, empty segments and depth > 5', () => {
  const bad = [
    '', ' ', '   ', '/', '//', '/Acme', 'Acme/', 'Acme//Web', 'Acme/   /Web',
    'A/B/C/D/E/F', // 6 levels
    'a'.repeat(41), `Acme/${'b'.repeat(41)}`,
    'Acme\\Web', 'a\u0000b', 'a\nb', 'a\rb', 'a\u007fb', 'a\u0085b',
    'A\u200bB', 'Acme/Web\u200d', 'a\u202eb', '\u2066x\u2069', '\ufeffAcme',
    'a\u2028b', 'a\u2029b', // line/paragraph separators
    'a\ud800b', 'a\udfffb', // lone surrogates
    '\u3164', '\u2800 \u3164', 'Acme/\u2800', // blank-looking only
    'a'.repeat(1000),
    null, undefined, 42, true, {}, ['Acme'],
  ];
  for (const v of bad) {
    assert.equal(F.cleanPath(v), '', `cleanPath(${JSON.stringify(v)})`);
    assert.equal(F.isValidPath(v), false, `isValidPath(${JSON.stringify(v)})`);
  }
  assert.equal(F.cleanSegment('Acme/Web'), '', 'cleanSegment rejects /');
  assert.equal(F.isValidSegment('Acme/Web'), false);
});

test('isValidPath is strict: untrimmed or uncollapsed paths are rejected, never repaired', () => {
  for (const messy of [' Acme', 'Acme ', 'Acme  Web', 'Acme / Web', 'Acme/ Web', 'a\u00a0b']) {
    assert.notEqual(F.cleanPath(messy), '', `cleanPath tidies ${JSON.stringify(messy)}`);
    assert.equal(F.isValidPath(messy), false, `isValidPath rejects ${JSON.stringify(messy)}`);
  }
});

// --------------------------------------------------- path helper functions

test('ancestors, parentOf, leafName, depthOf, isUnder and matchesFolder', () => {
  assert.deepEqual(F.ancestors('Acme/Web/Findings'), ['Acme', 'Acme/Web', 'Acme/Web/Findings']);
  assert.deepEqual(F.ancestors('Solo'), ['Solo']);
  assert.deepEqual(F.ancestors(''), []);
  assert.deepEqual(F.ancestors('bad//path'), []);

  assert.equal(F.parentOf('Acme/Web/Findings'), 'Acme/Web');
  assert.equal(F.parentOf('Acme/Web'), 'Acme');
  assert.equal(F.parentOf('Acme'), '');
  assert.equal(F.parentOf(''), '');

  assert.equal(F.leafName('Acme/Web/Findings'), 'Findings');
  assert.equal(F.leafName('Acme'), 'Acme');
  assert.equal(F.leafName(''), '');

  assert.equal(F.depthOf('Acme/Web/Findings'), 3);
  assert.equal(F.depthOf('Acme'), 1);
  assert.equal(F.depthOf(''), 0);

  assert.equal(F.isUnder('Acme', 'Acme'), true);
  assert.equal(F.isUnder('Acme/Web', 'Acme'), true);
  assert.equal(F.isUnder('Acme/Web/Findings', 'Acme'), true);
  assert.equal(F.isUnder('Acme2', 'Acme'), false, 'prefix trap: Acme2 is not under Acme');
  assert.equal(F.isUnder('Acme/Web2', 'Acme/Web'), false);
  assert.equal(F.isUnder('', 'Acme'), false);

  assert.equal(F.matchesFolder('Acme/Web/Findings', 'Acme', true), true);
  assert.equal(F.matchesFolder('Acme/Web/Findings', 'Acme', false), false);
  assert.equal(F.matchesFolder('Acme', 'Acme', false), true);
  assert.equal(F.matchesFolder('Acme2', 'Acme', true), false);
  assert.equal(F.matchesFolder('', 'Acme', true), false);
  assert.equal(F.matchesFolder('Acme', '', true), false);
});

// ------------------------------------------------ 100-folder cap (all levels)

test('allFolderPaths, folderList and canAddFolder count every ancestor level toward the 100-folder limit', () => {
  const mk = (id, folder) => ({ id, folder });
  const notes = [mk('1', 'Acme/Web/Findings'), mk('2', 'Acme/API'), mk('3', 'Acme'), mk('4', '')];
  assert.deepEqual([...F.allFolderPaths(notes)].sort(), ['Acme', 'Acme/API', 'Acme/Web', 'Acme/Web/Findings']);
  assert.equal(F.countFolders(notes), 4);
  assert.deepEqual(F.folderList(notes), [
    { name: 'Acme', count: 3 },
    { name: 'Acme/API', count: 1 },
    { name: 'Acme/Web', count: 1 },
    { name: 'Acme/Web/Findings', count: 1 },
  ]);

  // 99 folders already exist: adding 'New/Child' needs 2 folders (total 101) -> refused; adding 'Solo' needs 1 (total 100) -> ok.
  const ninetyNine = Array.from({ length: 99 }, (_, i) => mk(`n${i}`, `F${i}`));
  assert.deepEqual(F.canAddFolder(ninetyNine, 'New/Child'), { ok: false, reason: 'limit' });
  assert.deepEqual(F.canAddFolder(ninetyNine, 'Solo'), { ok: true, added: 1 });
  assert.deepEqual(F.canAddFolder(ninetyNine, 'F0/Child'), { ok: true, added: 1 });
  assert.deepEqual(F.canAddFolder(ninetyNine, 'F0'), { ok: true, added: 0 });
  assert.deepEqual(F.canAddFolder(ninetyNine, 'bad//path'), { ok: false, reason: 'invalid' });
});

test('store.validateNotes and store.mergeNotes enforce the 100-folder cap across all levels and preserve nested bin paths', () => {
  const mkRaw = (i, folder) => ({ id: String(i).padStart(32, '0'), body: 'x', created: 1, updated: 1, folder });
  // 33 notes with 3-level distinct paths = 99 folders; next note with 2 new levels (101) loses folder, next with 1 new level (100) keeps it.
  const raw = [];
  for (let i = 0; i < 33; i++) raw.push(mkRaw(i, `R${i}/M${i}/L${i}`));
  raw.push(mkRaw(90, 'Overflow/Child'));
  raw.push(mkRaw(91, 'Exact100'));
  const validated = store.validateNotes(raw, 10);
  assert.equal(validated.length, 35);
  assert.equal(validated[33].folder, '', 'note needing 2 more folders when at 99 goes to top level');
  assert.equal(validated[34].folder, 'Exact100', 'note needing 1 more folder hits 100 exactly');
  assert.equal(F.countFolders(validated), 100);

  // mergeNotes respects existing ancestor levels too.
  const existing = Array.from({ length: 99 }, (_, i) => ({ ...store.createNote('n', 1, `id-${String(i).padStart(8, '0')}`), folder: `F${i}` }));
  const incoming = [
    { ...store.createNote('a', 1, 'id-00000500'), folder: 'X/Y' },
    { ...store.createNote('b', 1, 'id-00000501'), folder: 'F0/Sub' },
  ];
  const merged = store.mergeNotes(existing, incoming);
  assert.equal(merged.notes.find((n) => n.id === 'id-00000500').folder, '');
  assert.equal(merged.notes.find((n) => n.id === 'id-00000501').folder, 'F0/Sub');
  assert.equal(F.countFolders(merged.notes), 100);

  // Bin keeps a nested folder path through serialize & parseStored.
  const nested = { ...store.createNote('secret', 1000, '1'.repeat(32)), folder: 'Acme/Web/Findings' };
  const trash = store.addToTrash([], nested, 2000);
  const saved = store.serialize({ notes: [], trash, settings: store.DEFAULT_SETTINGS, activeId: null });
  const loaded = store.parseStored(saved, 3000);
  assert.equal(loaded.trash.length, 1);
  assert.equal(loaded.trash[0].note.folder, 'Acme/Web/Findings');
});

// ------------------------------------------------------ tree construction

test('buildTree puts folders first, subfolders before direct notes, recursive counts, and loose notes last', () => {
  const mk = (id, folder) => ({ id, folder });
  const notes = [
    mk('n-loose-1', ''),
    mk('n-web-1', 'Acme/Web'),
    mk('n-web-2', 'Acme/Web'),
    mk('n-find-1', 'Acme/Web/Findings'),
    mk('n-acme-1', 'Acme'),
    mk('n-beta-1', 'beta'),
    mk('n-alpha-1', 'Alpha'),
    mk('n-loose-2', ''),
  ];
  const tree = F.buildTree(notes, ['Acme/Web']);
  assert.deepEqual(tree.folders.map((f) => [f.name, f.count, f.depth, f.collapsed]), [
    ['Acme', 4, 1, false],
    ['Alpha', 1, 1, false],
    ['beta', 1, 1, false],
  ]);
  const acme = tree.folders[0];
  assert.deepEqual(acme.children.map((f) => [f.path, f.name, f.count, f.depth, f.collapsed]), [
    ['Acme/Web', 'Web', 3, 2, true],
  ]);
  assert.deepEqual(acme.notes.map((n) => n.id), ['n-acme-1']);
  assert.deepEqual(acme.children[0].children.map((f) => [f.path, f.count, f.depth]), [
    ['Acme/Web/Findings', 1, 3],
  ]);
  assert.deepEqual(tree.loose.map((n) => n.id), ['n-loose-1', 'n-loose-2']);

  // Flattened visible rows: Acme/Web is collapsed so its children & notes are omitted.
  const rows = F.flattenTree(tree);
  assert.deepEqual(rows.map((r) => [r.kind, r.kind === 'folder' ? r.path : r.id, r.level, r.posInSet, r.setSize, r.parentIndex]), [
    ['folder', 'Acme', 1, 1, 5, -1],
    ['folder', 'Acme/Web', 2, 1, 2, 0],
    ['note', 'n-acme-1', 2, 2, 2, 0],
    ['folder', 'Alpha', 1, 2, 5, -1],
    ['note', 'n-alpha-1', 2, 1, 1, 3],
    ['folder', 'beta', 1, 3, 5, -1],
    ['note', 'n-beta-1', 2, 1, 1, 5],
    ['note', 'n-loose-1', 1, 4, 5, -1],
    ['note', 'n-loose-2', 1, 5, 5, -1],
  ]);
});

// --------------------------------------------------- folder operations

test('joinPath validates segment, depth <= 5 and path <= 200', () => {
  assert.deepEqual(F.joinPath('', 'Acme'), { ok: true, path: 'Acme' });
  assert.deepEqual(F.joinPath('Acme', '  Web  '), { ok: true, path: 'Acme/Web' });
  assert.deepEqual(F.joinPath('A/B/C/D', 'E'), { ok: true, path: 'A/B/C/D/E' });
  assert.deepEqual(F.joinPath('A/B/C/D/E', 'F'), { ok: false, reason: 'depth' });
  assert.deepEqual(F.joinPath('Acme', 'Web/Sub'), { ok: false, reason: 'invalid' });
  assert.deepEqual(F.joinPath('Acme', ''), { ok: false, reason: 'invalid' });
  const fourOf40 = ['a'.repeat(40), 'b'.repeat(40), 'c'.repeat(40), 'd'.repeat(40)].join('/'); // 163 chars
  assert.deepEqual(F.joinPath(fourOf40, 'e'.repeat(36)), { ok: true, path: `${fourOf40}/${'e'.repeat(36)}` });
  assert.deepEqual(F.joinPath(fourOf40, 'e'.repeat(37)), { ok: false, reason: 'length' });
});

test('planRename renames folder and descendants, detects merge, updates collapsed and enforces path length', () => {
  const notes = [
    { id: '1', folder: 'Acme/Web' },
    { id: '2', folder: 'Acme/Web/Findings' },
    { id: '3', folder: 'Acme/API' },
    { id: '4', folder: 'Other' },
  ];
  const r = F.planRename(notes, ['Acme/Web', 'Acme/Web/Findings', 'Other'], 'Acme/Web', 'App');
  assert.equal(r.ok, true);
  assert.equal(r.unchanged, false);
  assert.equal(r.merging, false);
  assert.equal(r.targetPath, 'Acme/App');
  assert.deepEqual(r.updates, [
    { id: '1', folder: 'Acme/App' },
    { id: '2', folder: 'Acme/App/Findings' },
  ]);
  assert.deepEqual(r.collapsed.sort(), ['Acme/App', 'Acme/App/Findings', 'Other']);

  // Renaming onto an existing sibling signals merge and keeps the target's open/closed state.
  const m = F.planRename(notes, ['Acme/Web', 'Acme/Web/Findings'], 'Acme/Web', 'API');
  assert.equal(m.ok, true);
  assert.equal(m.merging, true);
  assert.equal(m.targetPath, 'Acme/API');
  assert.deepEqual(m.collapsed, ['Acme/API/Findings'], 'target Acme/API stays open while new subfolder keeps closed state');

  // Unchanged name is a no-op.
  assert.equal(F.planRename(notes, [], 'Acme/Web', 'Web').unchanged, true);

  // Slash or invalid name is refused.
  assert.deepEqual(F.planRename(notes, [], 'Acme/Web', 'Other/App'), { ok: false, reason: 'invalid' });
  assert.deepEqual(F.planRename(notes, [], 'NoSuch', 'X'), { ok: false, reason: 'missing' });

  // Renaming a short parent to a long name that pushes a deep descendant past 200 chars is refused.
  const deep = [{ id: '1', folder: `A/${'b'.repeat(40)}/${'c'.repeat(40)}/${'d'.repeat(40)}/${'e'.repeat(40)}` }]; // 165 chars
  assert.deepEqual(F.planRename(deep, [], 'A', 'x'.repeat(37)), { ok: false, reason: 'length' });
  assert.equal(F.planRename(deep, [], 'A', 'x'.repeat(36)).ok, true);
});

test('planMove moves subtree to another folder or top level, refuses self/descendant/depth/length/limit, and detects merge', () => {
  const notes = [
    { id: '1', folder: 'Acme/Web' },
    { id: '2', folder: 'Acme/Web/Findings' },
    { id: '3', folder: 'Clients/Big' },
    { id: '4', folder: 'Clients/Web' },
  ];

  // Move Acme/Web under Clients/Big -> Clients/Big/Web and Clients/Big/Web/Findings.
  const ok = F.planMove(notes, ['Acme/Web/Findings'], 'Acme/Web', 'Clients/Big');
  assert.equal(ok.ok, true);
  assert.equal(ok.merging, false);
  assert.equal(ok.targetPath, 'Clients/Big/Web');
  assert.deepEqual(ok.updates, [
    { id: '1', folder: 'Clients/Big/Web' },
    { id: '2', folder: 'Clients/Big/Web/Findings' },
  ]);
  assert.deepEqual(ok.collapsed, ['Clients/Big/Web/Findings']);

  // Move to top level ('').
  const top = F.planMove(notes, ['Acme/Web'], 'Acme/Web', '');
  assert.equal(top.ok, true);
  assert.equal(top.targetPath, 'Web');
  assert.deepEqual(top.updates, [
    { id: '1', folder: 'Web' },
    { id: '2', folder: 'Web/Findings' },
  ]);
  assert.deepEqual(top.collapsed, ['Web']);

  // Move onto existing sibling (Clients/Web exists) -> merging: true.
  const merge = F.planMove(notes, ['Acme/Web'], 'Acme/Web', 'Clients');
  assert.equal(merge.ok, true);
  assert.equal(merge.merging, true);
  assert.equal(merge.targetPath, 'Clients/Web');

  // Cannot move into itself or any descendant.
  assert.deepEqual(F.planMove(notes, [], 'Acme/Web', 'Acme/Web'), { ok: false, reason: 'descendant' });
  assert.deepEqual(F.planMove(notes, [], 'Acme/Web', 'Acme/Web/Findings'), { ok: false, reason: 'descendant' });
  assert.deepEqual(F.planMove(notes, [], 'Acme', 'Acme/Web'), { ok: false, reason: 'descendant' });

  // Depth check across deepest descendant: Acme/Web has depth-2 subtree (Web + Findings). Moving under X/Y/Z/W (depth 4) makes depth 6 -> refused; under X/Y/Z (depth 3) makes depth 5 -> ok.
  assert.deepEqual(F.planMove(notes, [], 'Acme/Web', 'X/Y/Z/W'), { ok: false, reason: 'depth' });
  assert.equal(F.planMove(notes, [], 'Acme/Web', 'X/Y/Z').ok, true);

  // 100-folder limit check when moving into a brand new multi-level destination.
  const at99 = Array.from({ length: 99 }, (_, i) => ({ id: `n${i}`, folder: `F${i}` }));
  // Moving F0 into NewA/NewB/NewC removes F0 (-1) and adds NewA, NewA/NewB, NewA/NewB/NewC, NewA/NewB/NewC/F0 (+4) -> net +3 = 102 > 100.
  assert.deepEqual(F.planMove(at99, [], 'F0', 'NewA/NewB/NewC'), { ok: false, reason: 'limit' });
});

// -------------------------------------------- WAI-ARIA tree keyboard nav

test('treeKeyAction implements Up, Down, Right, Left, Home, End, Enter and Delete', () => {
  const mk = (id, folder) => ({ id, folder });
  const notes = [
    mk('n1', 'Acme/Web'),
    mk('n2', 'Acme'),
    mk('n3', 'Beta'),
    mk('n4', ''),
  ];
  // Acme open, Acme/Web closed, Beta closed.
  // Visible rows:
  // 0: folder Acme (open)
  // 1: folder Acme/Web (closed, parent 0)
  // 2: note n2 (parent 0)
  // 3: folder Beta (closed, parent -1)
  // 4: note n4 (loose, parent -1)
  const rows = F.flattenTree(F.buildTree(notes, ['Acme/Web', 'Beta']));
  assert.equal(rows.length, 5);

  // Down & Up (clamped at bounds).
  assert.deepEqual(F.treeKeyAction(rows, 0, 'ArrowDown'), { type: 'focus', index: 1 });
  assert.deepEqual(F.treeKeyAction(rows, 4, 'ArrowDown'), { type: 'focus', index: 4 });
  assert.deepEqual(F.treeKeyAction(rows, 4, 'ArrowUp'), { type: 'focus', index: 3 });
  assert.deepEqual(F.treeKeyAction(rows, 0, 'ArrowUp'), { type: 'focus', index: 0 });

  // Home & End.
  assert.deepEqual(F.treeKeyAction(rows, 3, 'Home'), { type: 'focus', index: 0 });
  assert.deepEqual(F.treeKeyAction(rows, 1, 'End'), { type: 'focus', index: 4 });

  // Right: open folder -> first child; closed folder -> expand; note -> noop.
  assert.deepEqual(F.treeKeyAction(rows, 0, 'ArrowRight'), { type: 'focus', index: 1 });
  assert.deepEqual(F.treeKeyAction(rows, 1, 'ArrowRight'), { type: 'expand', path: 'Acme/Web' });
  assert.deepEqual(F.treeKeyAction(rows, 3, 'ArrowRight'), { type: 'expand', path: 'Beta' });
  assert.deepEqual(F.treeKeyAction(rows, 2, 'ArrowRight'), { type: 'noop' });
  assert.deepEqual(F.treeKeyAction(rows, 4, 'ArrowRight'), { type: 'noop' });

  // Left: open folder -> collapse; closed child folder -> parent; child note -> parent; top-level closed/loose -> noop.
  assert.deepEqual(F.treeKeyAction(rows, 0, 'ArrowLeft'), { type: 'collapse', path: 'Acme' });
  assert.deepEqual(F.treeKeyAction(rows, 1, 'ArrowLeft'), { type: 'focus', index: 0 });
  assert.deepEqual(F.treeKeyAction(rows, 2, 'ArrowLeft'), { type: 'focus', index: 0 });
  assert.deepEqual(F.treeKeyAction(rows, 3, 'ArrowLeft'), { type: 'noop' });
  assert.deepEqual(F.treeKeyAction(rows, 4, 'ArrowLeft'), { type: 'noop' });

  // Enter: folder -> toggle; note -> open.
  assert.deepEqual(F.treeKeyAction(rows, 0, 'Enter'), { type: 'toggle', path: 'Acme' });
  assert.deepEqual(F.treeKeyAction(rows, 1, 'Enter'), { type: 'toggle', path: 'Acme/Web' });
  assert.deepEqual(F.treeKeyAction(rows, 2, 'Enter'), { type: 'open', id: 'n2' });
  assert.deepEqual(F.treeKeyAction(rows, 4, 'Enter'), { type: 'open', id: 'n4' });

  // Delete: note -> delete; folder -> null (never deletes folders).
  assert.deepEqual(F.treeKeyAction(rows, 2, 'Delete'), { type: 'delete', id: 'n2' });
  assert.deepEqual(F.treeKeyAction(rows, 4, 'Delete'), { type: 'delete', id: 'n4' });
  assert.equal(F.treeKeyAction(rows, 0, 'Delete'), null);
  assert.equal(F.treeKeyAction(rows, 1, 'Delete'), null);

  // Unknown keys and invalid args -> null.
  assert.equal(F.treeKeyAction(rows, 0, 'Tab'), null);
  assert.equal(F.treeKeyAction([], 0, 'ArrowDown'), null);
  assert.equal(F.treeKeyAction(rows, -1, 'ArrowDown'), null);
  assert.equal(F.treeKeyAction(rows, 99, 'ArrowDown'), null);
});

// ------------------------------------------------ static & security checks

test('folders.js is pure, loaded before store.js and app.js, and dom.js allow-list is unchanged', () => {
  const src = read('js', 'core', 'folders.js');
  assert.doesNotMatch(src, /innerHTML|outerHTML|insertAdjacentHTML|document\.|window\.|console\.|eval\(|Function\(|localStorage|sessionStorage/);

  const html = read('index.html').replace(/\?v=[0-9.]+"/g, '"');
  assert.equal(html.split('<script src="js/core/folders.js"></script>').length - 1, 1);
  assert.ok(html.indexOf('js/core/folders.js') < html.indexOf('js/core/store.js'));
  assert.ok(html.indexOf('js/core/folders.js') < html.indexOf('js/app.js'));

  const dom = read('js', 'ui', 'dom.js');
  assert.ok(dom.includes('const SAFE_ATTR = /^(class|id|type|role|title|href|target|rel|download|start|tabindex|for|name|value|placeholder|autocomplete|maxlength|hidden|checked|disabled|aria-[a-z-]+|data-[a-z0-9-]+)$/;'));
});

test('sidebar tree, drag rules, folder commands and reports are wired safely in app.js and style.css', () => {
  const app = read('js', 'app.js');
  const css = read('css', 'style.css');

  // Tree ARIA roles and attributes in renderList / noteRow.
  const listSection = slice(app, 'function noteRow(', 'function renderTags()');
  for (const token of ["role: 'treeitem'", "role: 'group'", "setAttribute('role', 'tree')", "'aria-level'", "'aria-posinset'", "'aria-setsize'", "'aria-expanded'", "'aria-selected'"]) {
    assert.ok(listSection.includes(token), `missing ${token}`);
  }
  assert.doesNotMatch(listSection, /innerHTML|insertAdjacentHTML|\.style\b|style:/);
  // Folders are never draggable: draggable = true appears only once, inside noteRow.
  assert.equal(listSection.split('.draggable = true').length - 1, 1);

  // All five folder commands registered in Note and wrapped in arrow functions (never passed bare).
  const cmds = slice(app, 'function commandList() {', 'function paletteItems(');
  for (const expected of [
    "C('Note', 'Move to folder…', () => moveToFolder(),",
    "C('Note', 'New subfolder here…', () => newSubfolderHere(),",
    "C('Note', 'Rename folder…', () => renameFolder(),",
    "C('Note', 'Move folder…', () => moveFolder(),",
    "C('Note', 'Remove from folder', () => removeFromFolder(),",
  ]) {
    assert.ok(cmds.includes(expected), `missing command: ${expected}`);
  }
  for (const fn of ['moveToFolder', 'newSubfolderHere', 'renameFolder', 'moveFolder', 'removeFromFolder']) {
    assert.doesNotMatch(cmds, new RegExp(`,\\s*${fn}\\s*[,)]`), `${fn} not passed bare`);
  }

  // Every folder dialog is marked sensitive: true so any lock closes and clears it.
  for (const fnHead of ['function folderPathDialog(', 'async function newSubfolderHere(', 'async function renameFolder(', 'async function moveFolder(']) {
    const body = slice(app, fnHead, 'actions:');
    assert.match(body, /sensitive: true/, `${fnHead} is sensitive`);
  }

  // Pentest report has Include subfolders checked by default; CTF report includes subfolders; New CTF challenge accepts paths.
  const pt = slice(app, 'async function pentestReportDialog()', '// Secret scanner');
  assert.match(pt, /id: 'pt-subfolders', checked: true/);
  assert.ok(pt.includes("'Include subfolders'"));
  assert.ok(pt.includes('folders.matchesFolder(n.folder, folder, res.includeSubfolders)'));

  const ctfRep = slice(app, 'function buildReportCommand() {', '// Build pentest report from this folder');
  assert.ok(ctfRep.includes('folders.matchesFolder(n.folder, folder, true)'));

  const ctfNew = slice(app, 'async function newChallengeDialog() {', '// Build CTF report from this folder');
  assert.ok(ctfNew.includes('maxlength: store.LIMITS.folderPath'));
  assert.ok(ctfNew.includes('folders.cleanPath(event.value)'));
  assert.match(ctfNew, /sensitive: true/);

  // Tree keyboard navigation uses folders.treeKeyAction.
  assert.ok(app.includes('folders.treeKeyAction(treeRows, idx, e.key)'));

  // CSS draws nested branch lines without inline styles.
  assert.ok(css.includes('.folder-group'));
  assert.ok(css.includes('border-left: 1px solid var(--line)'));
});
