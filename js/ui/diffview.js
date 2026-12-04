/*
 * Diff view UI component. Builds every node through NP.dom.h() and text nodes,
 * with no inline styles and capped at NP.diff.LIMITS.maxRenderRows DOM rows.
 */
(function (root, factory) {
  'use strict';
  const mod = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = mod;
  else (root.NP = root.NP || {}).diffview = mod;
})(typeof self !== 'undefined' ? self : this, function (root) {
  'use strict';

  const FALLBACK_MAX_ROWS = 5000;

  function maxRenderRows() {
    const n = root && root.NP && root.NP.diff && root.NP.diff.LIMITS && root.NP.diff.LIMITS.maxRenderRows;
    return Number.isInteger(n) && n > 0 ? n : FALLBACK_MAX_ROWS;
  }

  function renderTextContent(h, row) {
    if (Array.isArray(row.parts) && row.parts.length > 0 && (row.kind === 'add' || row.kind === 'del')) {
      const cls = row.kind === 'add' ? 'diff-word-add' : 'diff-word-del';
      return row.parts.map((p) => (p.changed ? h('span', { class: cls }, p.text) : p.text));
    }
    return row.text || '';
  }

  function renderRow(h, row) {
    if (row.kind === 'skip') {
      const n = Number.isInteger(row.count) && row.count >= 0 ? row.count : 0;
      return h('div', { class: 'diff-row diff-skip' },
        h('span', { class: 'diff-ln diff-ln-old', 'aria-hidden': 'true' }, '⋯'),
        h('span', { class: 'diff-ln diff-ln-new', 'aria-hidden': 'true' }, '⋯'),
        h('span', { class: 'diff-sign', 'aria-hidden': 'true' }, ''),
        h('span', { class: 'diff-text' }, `${n} unchanged ${n === 1 ? 'line' : 'lines'} hidden`));
    }
    const kind = row.kind === 'add' || row.kind === 'del' ? row.kind : 'same';
    const sign = kind === 'add' ? '+' : (kind === 'del' ? '-' : ' ');
    const oldLn = row.oldLine != null ? String(row.oldLine) : '';
    const newLn = row.newLine != null ? String(row.newLine) : '';
    return h('div', { class: `diff-row diff-${kind}` },
      h('span', { class: 'diff-ln diff-ln-old' }, oldLn),
      h('span', { class: 'diff-ln diff-ln-new' }, newLn),
      h('span', { class: 'diff-sign', 'aria-hidden': 'true' }, sign),
      h('span', { class: 'diff-text' }, renderTextContent(h, row)));
  }

  function buildDiffView(result, opts = {}) {
    const h = (opts && typeof opts.h === 'function')
      ? opts.h
      : (root && root.NP && root.NP.dom && root.NP.dom.h);
    if (typeof h !== 'function') throw new Error('NP.dom.h is required');

    const o = opts && typeof opts === 'object' ? opts : {};
    const leftLabel = typeof o.leftLabel === 'string' ? o.leftLabel : '';
    const rightLabel = typeof o.rightLabel === 'string' ? o.rightLabel : '';
    const onSwap = typeof o.onSwap === 'function' ? o.onSwap : null;

    const r = result && typeof result === 'object' ? result : {};
    const rows = Array.isArray(r.rows) ? r.rows : [];
    const hunks = Array.isArray(r.hunks) ? r.hunks : [];
    const rawStats = r.stats && typeof r.stats === 'object' ? r.stats : {};
    const stats = {
      added: Number.isInteger(rawStats.added) ? rawStats.added : 0,
      removed: Number.isInteger(rawStats.removed) ? rawStats.removed : 0,
      unchanged: Number.isInteger(rawStats.unchanged) ? rawStats.unchanged : 0,
      identical: rawStats.identical === true,
      truncated: rawStats.truncated === true,
    };

    const rowCap = maxRenderRows();
    let changesOnly = !stats.identical;

    // Header: labels, summary badges, mode toggle, optional Swap button.
    const labelsEl = (leftLabel || rightLabel)
      ? h('div', { class: 'diff-labels' },
        h('span', { class: 'diff-label diff-label-left', title: leftLabel }, leftLabel),
        h('span', { class: 'diff-arrow', 'aria-hidden': 'true' }, '→'),
        h('span', { class: 'diff-label diff-label-right', title: rightLabel }, rightLabel))
      : null;

    const badges = [];
    if (stats.identical) {
      badges.push(h('span', { class: 'diff-badge diff-badge-same' }, 'Identical'));
    } else {
      badges.push(h('span', { class: 'diff-badge diff-badge-add' }, `+${stats.added}`));
      badges.push(h('span', { class: 'diff-badge diff-badge-del' }, `-${stats.removed}`));
      if (stats.truncated) badges.push(h('span', { class: 'diff-badge diff-badge-warn' }, 'Truncated'));
    }
    const statsEl = h('div', { class: 'diff-stats' }, badges);

    const btnChanges = h('button', {
      type: 'button',
      class: 'chip diff-mode',
      'aria-pressed': String(changesOnly),
    }, 'Changes only');

    const btnFull = h('button', {
      type: 'button',
      class: 'chip diff-mode',
      'aria-pressed': String(!changesOnly),
    }, 'Full text');

    const modeGroup = h('div', { class: 'diff-modes', role: 'group', 'aria-label': 'Diff display mode' }, btnChanges, btnFull);
    const controls = [modeGroup];
    let btnSwap = null;
    if (onSwap) {
      btnSwap = h('button', { type: 'button', class: 'chip diff-swap', title: 'Swap left and right sides' }, 'Swap');
      btnSwap.addEventListener('click', () => onSwap());
      controls.push(btnSwap);
    }

    const head = h('div', { class: 'diff-head' },
      h('div', { class: 'diff-meta' }, labelsEl, statsEl),
      h('div', { class: 'diff-controls' }, controls));

    const truncNotice = stats.truncated
      ? h('p', { class: 'diff-notice' }, 'Large diff truncated to stay responsive. Showing a bounded preview of the changed section.')
      : null;

    const linesEl = h('div', { class: 'diff-lines' });
    const scrollEl = h('div', { class: 'diff-scroll', tabindex: '0' }, linesEl);

    function renderLines() {
      btnChanges.setAttribute('aria-pressed', String(changesOnly));
      btnFull.setAttribute('aria-pressed', String(!changesOnly));

      const source = changesOnly ? hunks : rows;
      if (source.length === 0) {
        const msg = stats.identical
          ? (rows.length === 0 ? 'Both versions are empty.' : 'No differences — both sides are identical.')
          : 'No differences.';
        linesEl.replaceChildren(h('p', { class: 'diff-empty' }, msg));
        return;
      }

      const limit = Math.min(source.length, rowCap);
      const rendered = new Array(limit);
      for (let i = 0; i < limit; i += 1) rendered[i] = renderRow(h, source[i]);

      if (source.length > rowCap) {
        rendered.push(h('div', { class: 'diff-row diff-cap' },
          h('span', { class: 'diff-ln diff-ln-old', 'aria-hidden': 'true' }, ''),
          h('span', { class: 'diff-ln diff-ln-new', 'aria-hidden': 'true' }, ''),
          h('span', { class: 'diff-sign', 'aria-hidden': 'true' }, ''),
          h('span', { class: 'diff-text' }, `Showing the first ${rowCap.toLocaleString()} of ${source.length.toLocaleString()} rows.`)));
      }
      linesEl.replaceChildren(...rendered);
    }

    btnChanges.addEventListener('click', () => {
      if (changesOnly) return;
      changesOnly = true;
      renderLines();
    });

    btnFull.addEventListener('click', () => {
      if (!changesOnly) return;
      changesOnly = false;
      renderLines();
    });

    renderLines();

    const regionLabel = leftLabel && rightLabel
      ? `Diff: ${leftLabel} compared with ${rightLabel}`
      : 'Diff view';

    return h('div', { class: 'diff-view', role: 'region', 'aria-label': regionLabel }, head, truncNotice, scrollEl);
  }

  return { buildDiffView };
});
