/* Session navigation. No note bodies or titles are stored in the tab list. */
(function (root, factory) {
  'use strict';
  const mod = factory();
  if (typeof module === 'object' && module.exports) module.exports = mod;
  else (root.NP = root.NP || {}).workspace = mod;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function openTabs(ids, active, exists) {
    const next = ids.filter(exists);
    if (active && exists(active) && !next.includes(active)) next.push(active);
    return next.slice(-24);
  }

  function closeTab(ids, active, id) {
    const i = ids.indexOf(id);
    if (i < 0 || ids.length < 2) return { ids, active };
    const next = ids.filter((tab) => tab !== id);
    return { ids: next, active: id === active ? next[i] || next[i - 1] : active };
  }

  // Use the preview's parsed source lines so a code sample never becomes an actionable task.
  function outlineTasks(blocks, body) {
    const tasks = [];
    const lines = body.split('\n');
    for (const block of blocks) {
      if (block.type !== 'list') continue;
      for (const item of block.items) {
        if (item.task == null) continue;
        const text = lines[item.line].replace(/^\s*(?:[-+*]|\d+[.)])\s+\[[ xX]\]\s*/, '').trim();
        tasks.push({ line: item.line, done: item.task, text: text.slice(0, 160) || 'Untitled task' });
        if (tasks.length === 100) return tasks;
      }
    }
    return tasks;
  }

  function paletteWindow(items, ranges, idx, sections) {
    const current = ranges.find((r) => idx >= r.start && idx < r.end) || null;
    if (!current || !sections) return { current, shown: items, offset: 0 };
    return { current, shown: items.slice(current.start, current.end), offset: current.start };
  }

  return { openTabs, closeTab, outlineTasks, paletteWindow };
});
