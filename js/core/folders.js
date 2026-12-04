/*
 * Nested folders as a tree: path validation, limits, ancestor helpers,
 * rename/move planning, tree construction and WAI-ARIA keyboard navigation.
 * Pure functions, no DOM, no dependencies.
 */
(function (root, factory) {
  'use strict';
  const mod = factory();
  if (typeof module === 'object' && module.exports) module.exports = mod;
  else (root.NP = root.NP || {}).folders = mod;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const LIMITS = Object.freeze({
    segment: 40,  // characters per folder name
    depth: 5,     // maximum path levels (A/B/C/D/E)
    path: 200,    // maximum full path characters
    folders: 100, // maximum distinct folders counting every level
  });

  // Control characters (C0 & C1), format/direction marks, line/paragraph separators, lone surrogates,
  // blank-looking/invisible characters (Hangul fillers, Braille blank, CGJ, ORC, variation selectors), and backslash.
  // eslint-disable-next-line no-control-regex
  const BAD_PATH_RE = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Cs}\\\u034f\u115f\u1160\u2800\u3164\uffa0\ufffc\ufe00-\ufe0f\u{e0100}-\u{e01ef}]/u;
  // eslint-disable-next-line no-control-regex
  const BAD_SEGMENT_RE = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Cs}/\\\u034f\u115f\u1160\u2800\u3164\uffa0\ufffc\ufe00-\ufe0f\u{e0100}-\u{e01ef}]/u;
  const VISIBLE_RE = /[\p{L}\p{N}\p{P}\p{S}]/u;

  /** A single folder name (one segment): trimmed, inner whitespace collapsed; '' when anything is wrong with it. */
  function cleanSegment(value) {
    if (typeof value !== 'string' || value.length === 0 || value.length > LIMITS.segment * 8) return '';
    if (BAD_SEGMENT_RE.test(value)) return '';
    const name = value.trim().replace(/\s+/g, ' ');
    if (name.length === 0 || name.length > LIMITS.segment) return '';
    return VISIBLE_RE.test(name) ? name : '';
  }

  /** A folder path (1 to 5 segments joined by '/'): each segment tidied; '' when anything is wrong with it. */
  function cleanPath(value) {
    if (typeof value !== 'string' || value.length === 0 || value.length > LIMITS.path * 4) return '';
    if (BAD_PATH_RE.test(value)) return '';
    const raw = value.split('/');
    if (raw.length < 1 || raw.length > LIMITS.depth) return '';
    const segs = [];
    for (let i = 0; i < raw.length; i++) {
      const seg = cleanSegment(raw[i]);
      if (!seg) return '';
      segs.push(seg);
    }
    const joined = segs.join('/');
    return joined.length <= LIMITS.path ? joined : '';
  }

  /** True when `value` is already an exact, valid single folder name (needs no trimming or repair). */
  function isValidSegment(value) {
    return typeof value === 'string' && value.length > 0 && value.length <= LIMITS.segment && cleanSegment(value) === value;
  }

  /** True when `value` is already an exact, valid folder path (needs no trimming or repair). */
  function isValidPath(value) {
    return typeof value === 'string' && value.length > 0 && value.length <= LIMITS.path && cleanPath(value) === value;
  }

  /** Segments of a valid path, else []. */
  function splitPath(path) {
    return isValidPath(path) ? path.split('/') : [];
  }

  /** Every folder path from the top level down to `path` inclusive (e.g. 'A/B/C' -> ['A', 'A/B', 'A/B/C']). */
  function ancestors(path) {
    const segs = splitPath(path);
    const out = [];
    let cur = '';
    for (let i = 0; i < segs.length; i++) {
      cur = i === 0 ? segs[i] : `${cur}/${segs[i]}`;
      out.push(cur);
    }
    return out;
  }

  /** The parent folder path, or '' for a top-level folder or invalid path. */
  function parentOf(path) {
    if (!isValidPath(path)) return '';
    const idx = path.lastIndexOf('/');
    return idx === -1 ? '' : path.slice(0, idx);
  }

  /** The last segment of a valid folder path, else ''. */
  function leafName(path) {
    if (!isValidPath(path)) return '';
    const idx = path.lastIndexOf('/');
    return idx === -1 ? path : path.slice(idx + 1);
  }

  /** Nesting depth (1 to 5) of a valid path, else 0. */
  function depthOf(path) {
    return splitPath(path).length;
  }

  /** True when `path` is `prefix` itself or a descendant of `prefix`. */
  function isUnder(path, prefix) {
    if (typeof path !== 'string' || typeof prefix !== 'string' || !path || !prefix) return false;
    return path === prefix || path.startsWith(`${prefix}/`);
  }

  /** True when a note in `noteFolder` belongs to `targetFolder` (optionally including subfolders). */
  function matchesFolder(noteFolder, targetFolder, includeSubfolders = true) {
    if (!isValidPath(targetFolder) || typeof noteFolder !== 'string' || !noteFolder) return false;
    return includeSubfolders === false ? noteFolder === targetFolder : isUnder(noteFolder, targetFolder);
  }

  /** Case-insensitive name order, ties broken by plain code-unit order. */
  function compareName(a, b) {
    return a.localeCompare(b, 'en', { sensitivity: 'base' }) || (a < b ? -1 : a > b ? 1 : 0);
  }

  /** Segment-by-segment path order so a parent always precedes its subfolders. */
  function comparePath(a, b) {
    const pa = a.split('/');
    const pb = b.split('/');
    const len = Math.min(pa.length, pb.length);
    for (let i = 0; i < len; i++) {
      const d = compareName(pa[i], pb[i]);
      if (d !== 0) return d;
    }
    return pa.length - pb.length;
  }

  /** Set of every live folder path across `notes`, including all ancestor levels. */
  function allFolderPaths(notes) {
    const out = new Set();
    if (!Array.isArray(notes)) return out;
    for (let i = 0; i < notes.length; i++) {
      const n = notes[i];
      if (!n || typeof n !== 'object' || typeof n.folder !== 'string' || !n.folder) continue;
      const anc = ancestors(n.folder);
      for (let k = 0; k < anc.length; k++) out.add(anc[k]);
    }
    return out;
  }

  /** Number of distinct folders in use across all levels. */
  function countFolders(notes) {
    return allFolderPaths(notes).size;
  }

  /**
   * Every folder in use (all levels) with the count of notes in it including subfolders,
   * sorted segment-by-segment (case-insensitive, ties by plain order).
   */
  function folderList(notes) {
    const counts = new Map();
    if (Array.isArray(notes)) {
      for (let i = 0; i < notes.length; i++) {
        const n = notes[i];
        if (!n || typeof n !== 'object' || typeof n.folder !== 'string' || !n.folder) continue;
        const anc = ancestors(n.folder);
        for (let k = 0; k < anc.length; k++) {
          const p = anc[k];
          counts.set(p, (counts.get(p) || 0) + 1);
        }
      }
    }
    return [...counts]
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => comparePath(a.name, b.name));
  }

  /**
   * Whether placing a note in `targetPath` keeps total folders (counting every level) within LIMITS.folders.
   * Returns { ok: true, added } or { ok: false, reason: 'invalid' | 'limit' }.
   */
  function canAddFolder(notes, targetPath) {
    if (!isValidPath(targetPath)) return { ok: false, reason: 'invalid' };
    const live = allFolderPaths(notes);
    const anc = ancestors(targetPath);
    let added = 0;
    for (let i = 0; i < anc.length; i++) {
      if (!live.has(anc[i])) added++;
    }
    if (live.size + added > LIMITS.folders) return { ok: false, reason: 'limit' };
    return { ok: true, added };
  }

  /**
   * Composes a direct child folder path under `parentPath` ('' for top level).
   * Returns { ok: true, path } or { ok: false, reason: 'invalid' | 'depth' | 'length' }.
   */
  function joinPath(parentPath, childName) {
    const parent = parentPath === undefined || parentPath === null ? '' : parentPath;
    if (parent !== '' && !isValidPath(parent)) return { ok: false, reason: 'invalid' };
    const seg = cleanSegment(childName);
    if (!seg) return { ok: false, reason: 'invalid' };
    const depth = (parent ? depthOf(parent) : 0) + 1;
    if (depth > LIMITS.depth) return { ok: false, reason: 'depth' };
    const full = parent ? `${parent}/${seg}` : seg;
    if (full.length > LIMITS.path) return { ok: false, reason: 'length' };
    return { ok: true, path: full };
  }

  /** Shared planner for moving a folder subtree from `folderPath` to `targetPath`. */
  function planRelocate(notes, collapsed, folderPath, targetPath) {
    const list = Array.isArray(notes) ? notes : [];
    const closedList = Array.isArray(collapsed) ? collapsed : [];
    const existing = allFolderPaths(list);
    if (!isValidPath(folderPath) || !existing.has(folderPath)) return { ok: false, reason: 'missing' };
    if (targetPath === folderPath) {
      return { ok: true, unchanged: true, fromPath: folderPath, targetPath, merging: false, updates: [], collapsed: [...closedList] };
    }
    const updates = [];
    const nextFolders = new Set();
    for (let i = 0; i < list.length; i++) {
      const n = list[i];
      if (!n || typeof n !== 'object' || typeof n.folder !== 'string' || !n.folder) continue;
      let folder = n.folder;
      if (isUnder(folder, folderPath)) {
        const next = targetPath + folder.slice(folderPath.length);
        const segCount = next.split('/').length;
        if (segCount > LIMITS.depth) return { ok: false, reason: 'depth' };
        if (next.length > LIMITS.path) return { ok: false, reason: 'length' };
        if (!isValidPath(next)) return { ok: false, reason: 'invalid' };
        updates.push({ id: n.id, folder: next });
        folder = next;
      }
      const anc = ancestors(folder);
      for (let k = 0; k < anc.length; k++) nextFolders.add(anc[k]);
    }
    if (nextFolders.size > LIMITS.folders) return { ok: false, reason: 'limit' };
    const merging = existing.has(targetPath);
    const nextCollapsed = new Set();
    for (let i = 0; i < closedList.length; i++) {
      const c = closedList[i];
      if (!isValidPath(c)) continue;
      if (isUnder(c, folderPath)) {
        const mapped = targetPath + c.slice(folderPath.length);
        // When merging into an existing folder, keep that existing folder's own open/closed state.
        if (!existing.has(mapped) && nextFolders.has(mapped)) nextCollapsed.add(mapped);
      } else if (nextFolders.has(c)) {
        nextCollapsed.add(c);
      }
    }
    return {
      ok: true,
      unchanged: false,
      fromPath: folderPath,
      targetPath,
      merging,
      updates,
      collapsed: [...nextCollapsed],
    };
  }

  /**
   * Plans renaming a folder's own segment (`newLeafName`); its subfolders and notes follow.
   * Returns { ok: true, unchanged, fromPath, targetPath, merging, updates, collapsed }
   * or { ok: false, reason: 'missing' | 'invalid' | 'length' | 'limit' }.
   */
  function planRename(notes, collapsed, folderPath, newLeafName) {
    if (!isValidPath(folderPath)) return { ok: false, reason: 'missing' };
    const seg = cleanSegment(newLeafName);
    if (!seg) return { ok: false, reason: 'invalid' };
    const parent = parentOf(folderPath);
    const targetPath = parent ? `${parent}/${seg}` : seg;
    if (targetPath.length > LIMITS.path) return { ok: false, reason: 'length' };
    return planRelocate(notes, collapsed, folderPath, targetPath);
  }

  /**
   * Plans moving a folder and everything in it under `targetParentPath` ('' for top level).
   * Refuses moving into itself or one of its own descendants.
   * Returns { ok: true, unchanged, fromPath, targetPath, merging, updates, collapsed }
   * or { ok: false, reason: 'missing' | 'invalid' | 'descendant' | 'depth' | 'length' | 'limit' }.
   */
  function planMove(notes, collapsed, folderPath, targetParentPath) {
    if (!isValidPath(folderPath)) return { ok: false, reason: 'missing' };
    const rawDest = targetParentPath === undefined || targetParentPath === null ? '' : targetParentPath;
    if (typeof rawDest !== 'string' || BAD_PATH_RE.test(rawDest)) return { ok: false, reason: 'invalid' };
    const trimmed = rawDest.trim();
    const dest = trimmed === '' ? '' : cleanPath(trimmed);
    if (trimmed !== '' && !dest) return { ok: false, reason: 'invalid' };
    if (dest && isUnder(dest, folderPath)) return { ok: false, reason: 'descendant' };
    const leaf = leafName(folderPath);
    const targetPath = dest ? `${dest}/${leaf}` : leaf;
    if (targetPath.split('/').length > LIMITS.depth) return { ok: false, reason: 'depth' };
    if (targetPath.length > LIMITS.path) return { ok: false, reason: 'length' };
    return planRelocate(notes, collapsed, folderPath, targetPath);
  }

  /**
   * Builds the sidebar folder tree from `notes` (already in display order) and `collapsed` (array or Set).
   * Folders come first (sorted case-insensitively at each level), each with subfolders before direct notes,
   * and recursive note counts including subfolders. Notes without a folder follow in `loose`.
   */
  function buildTree(notes, collapsed) {
    const closedSet = collapsed instanceof Set
      ? collapsed
      : new Set(Array.isArray(collapsed) ? collapsed : []);
    const nodes = new Map();
    const roots = [];
    const loose = [];
    const list = Array.isArray(notes) ? notes : [];

    for (let i = 0; i < list.length; i++) {
      const n = list[i];
      if (!n || typeof n !== 'object') continue;
      if (typeof n.folder !== 'string' || !isValidPath(n.folder)) {
        loose.push(n);
        continue;
      }
      const anc = ancestors(n.folder);
      for (let k = 0; k < anc.length; k++) {
        const p = anc[k];
        let node = nodes.get(p);
        if (!node) {
          node = {
            path: p,
            name: leafName(p),
            depth: k + 1,
            count: 0,
            collapsed: closedSet.has(p),
            children: [],
            notes: [],
          };
          nodes.set(p, node);
          if (k === 0) roots.push(node);
          else nodes.get(anc[k - 1]).children.push(node);
        }
        node.count += 1;
      }
      nodes.get(n.folder).notes.push(n);
    }

    const sortChildren = (arr) => {
      arr.sort((a, b) => compareName(a.name, b.name));
      for (let i = 0; i < arr.length; i++) sortChildren(arr[i].children);
    };
    sortChildren(roots);
    return { folders: roots, loose };
  }

  /**
   * Flattens the visible rows of a tree (skipping children of collapsed folders) with WAI-ARIA metadata:
   * level, posInSet, setSize, parentIndex, expanded, hasChildren.
   */
  function flattenTree(tree) {
    const rows = [];
    if (!tree || typeof tree !== 'object') return rows;
    const folders = Array.isArray(tree.folders) ? tree.folders : [];
    const loose = Array.isArray(tree.loose) ? tree.loose : [];
    const topSize = folders.length + loose.length;

    const visitFolder = (node, level, posInSet, setSize, parentIndex) => {
      const expanded = !node.collapsed;
      const childCount = node.children.length + node.notes.length;
      const myIndex = rows.length;
      rows.push({
        kind: 'folder',
        path: node.path,
        name: node.name,
        level,
        posInSet,
        setSize,
        expanded,
        hasChildren: childCount > 0,
        parentIndex,
      });
      if (!expanded) return;
      for (let i = 0; i < node.children.length; i++) {
        visitFolder(node.children[i], level + 1, i + 1, childCount, myIndex);
      }
      for (let i = 0; i < node.notes.length; i++) {
        const n = node.notes[i];
        rows.push({
          kind: 'note',
          id: n.id,
          folder: n.folder || '',
          level: level + 1,
          posInSet: node.children.length + i + 1,
          setSize: childCount,
          parentIndex: myIndex,
        });
      }
    };

    for (let i = 0; i < folders.length; i++) {
      visitFolder(folders[i], 1, i + 1, topSize, -1);
    }
    for (let i = 0; i < loose.length; i++) {
      const n = loose[i];
      rows.push({
        kind: 'note',
        id: n.id,
        folder: '',
        level: 1,
        posInSet: folders.length + i + 1,
        setSize: topSize,
        parentIndex: -1,
      });
    }
    return rows;
  }

  /**
   * WAI-ARIA tree keyboard step for the visible `rows` at `index`.
   * Returns an action object ({ type: 'focus'|'expand'|'collapse'|'toggle'|'open'|'delete'|'noop', ... })
   * or null when the key is not a tree key.
   */
  function treeKeyAction(rows, index, key) {
    if (!Array.isArray(rows) || !rows.length || !Number.isInteger(index) || index < 0 || index >= rows.length || typeof key !== 'string') {
      return null;
    }
    const row = rows[index];
    switch (key) {
      case 'ArrowDown':
        return { type: 'focus', index: Math.min(rows.length - 1, index + 1) };
      case 'ArrowUp':
        return { type: 'focus', index: Math.max(0, index - 1) };
      case 'Home':
        return { type: 'focus', index: 0 };
      case 'End':
        return { type: 'focus', index: rows.length - 1 };
      case 'ArrowRight':
        if (row.kind === 'folder') {
          if (!row.expanded) return { type: 'expand', path: row.path };
          if (row.hasChildren && index + 1 < rows.length && rows[index + 1].parentIndex === index) {
            return { type: 'focus', index: index + 1 };
          }
        }
        return { type: 'noop' };
      case 'ArrowLeft':
        if (row.kind === 'folder' && row.expanded) return { type: 'collapse', path: row.path };
        if (row.parentIndex >= 0 && row.parentIndex < rows.length) return { type: 'focus', index: row.parentIndex };
        return { type: 'noop' };
      case 'Enter':
        return row.kind === 'folder' ? { type: 'toggle', path: row.path } : { type: 'open', id: row.id };
      case 'Delete':
        return row.kind === 'note' ? { type: 'delete', id: row.id } : null;
      default:
        return null;
    }
  }

  return {
    LIMITS,
    cleanSegment,
    cleanPath,
    isValidSegment,
    isValidPath,
    splitPath,
    ancestors,
    parentOf,
    leafName,
    depthOf,
    isUnder,
    matchesFolder,
    compareName,
    comparePath,
    allFolderPaths,
    countFolders,
    folderList,
    canAddFolder,
    joinPath,
    planRename,
    planMove,
    buildTree,
    flattenTree,
    treeKeyAction,
  };
});
