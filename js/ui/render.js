/* Renders the Markdown syntax tree to DOM nodes (no innerHTML anywhere). */
(function (root) {
  'use strict';
  const { h } = root.NP.dom;

  const LINK_OK = /^(https?:|mailto:)/i;
  const CALLOUT_LABELS = Object.freeze({
    note: 'Note',
    tip: 'Tip',
    important: 'Important',
    warning: 'Warning',
    caution: 'Caution',
  });
  const surfaceOf = (ctx) => (ctx && ctx.surface === 'ref' ? 'ref' : 'preview');

  // ---- formulas -----------------------------------------------------------
  // A `math` node holds the LaTeX source only. Here it is read (js/core/mathtex.js) and drawn as MathML elements
  // made by name from a fixed list (js/ui/mathml.js). A formula that cannot be read, or that comes after the
  // first MAX_FORMULAS of a note, is shown as its source in a code style with the reason as its tooltip: never as
  // part of a formula.
  const MAX_FORMULAS = 500;
  let formulas = 0; // formulas read in the drawing under way: renderMarkdown starts the count again

  function mathFallback(n, reason) {
    const el = n.display === true
      ? h('pre', { class: 'math-error' }, h('code', null, n.source))
      : h('code', { class: 'math-error' }, `$${n.source}$`);
    el.title = reason; // a property: the reason is text, also when it quotes the formula
    return el;
  }

  function mathNode(n) {
    if (typeof n.source !== 'string') return document.createTextNode('');
    if (formulas >= MAX_FORMULAS) return mathFallback(n, `Only the first ${MAX_FORMULAS} formulas of a note are drawn.`);
    formulas++;
    const r = root.NP.mathtex.parse(n.source);
    if (!r.ok) return mathFallback(n, `Formula not drawn. ${r.error}${r.what ? `: ${r.what}` : ''}`);
    let math;
    try {
      math = root.NP.mathml.render(r.tree, { display: n.display === true, label: n.source });
    } catch (err) {
      if (!(err instanceof Error)) throw err;
      // The drawing code refused the tree (an element or attribute outside its lists): the source is shown.
      return mathFallback(n, 'Formula not drawn. It could not be drawn.');
    }
    // A block formula scrolls sideways when it is wider than the page. The wrapper has no tabindex: Chromium
    // makes a box that scrolls reachable with the keyboard by itself, and only when it does scroll.
    return n.display === true ? h('div', { class: 'math-block' }, math) : h('span', { class: 'math-inline' }, math);
  }

  function inlines(nodes, ctx) {
    return nodes.map((n) => inline(n, ctx));
  }

  function inline(n, ctx) {
    switch (n.type) {
      case 'text': return document.createTextNode(n.value);
      case 'br': return h('br');
      case 'code': return h('code', null, n.value);
      case 'strong': return h('strong', null, inlines(n.children, ctx));
      case 'em': return h('em', null, inlines(n.children, ctx));
      case 'del': return h('del', null, inlines(n.children, ctx));
      case 'mark': return h('mark', null, inlines(n.children, ctx));
      case 'link':
        // Defense in depth: the parser already allow-lists schemes.
        if (!LINK_OK.test(n.href)) return h('span', null, inlines(n.children, ctx));
        // A title is shown with the address, so it cannot pass for another one.
        return h('a', { href: n.href, target: '_blank', rel: 'noopener noreferrer', title: n.title ? `${n.title}\n${n.href}` : null }, inlines(n.children, ctx));
      case 'ref':
        if (!/^https:\/\/(nvd\.nist\.gov|cwe\.mitre\.org|attack\.mitre\.org)\//.test(n.href)) return h('span', null, inlines(n.children, ctx));
        return h('a', { href: n.href, target: '_blank', rel: 'noopener noreferrer', class: `ref ref-${n.kind}`, title: n.title }, inlines(n.children, ctx));
      case 'cvss': return cvssBadge(n.vector);
      case 'math': return mathNode(n);
      case 'wiki': {
        const exists = ctx.noteExists(n.target);
        return h('a', {
          href: '#',
          class: exists ? 'wiki' : 'wiki missing',
          'data-wiki': n.target,
          // Read-only (the reference pane): a missing note is not created from there.
          title: exists ? `Open "${n.target}"` : (ctx.readOnly ? `No note called "${n.target}" yet` : `Create "${n.target}"`),
        }, n.label);
      }
      case 'tag': return h('a', { href: '#', class: 'tag', 'data-tag': n.name, title: `Show notes tagged #${n.name}` }, `#${n.name}`);
      case 'fnref': {
        const num = Number.isSafeInteger(n.num) && n.num >= 1 ? n.num : 0;
        if (!num) return document.createTextNode('');
        const refIdx = Number.isSafeInteger(n.refIndex) && n.refIndex > 1 ? n.refIndex : 1;
        const surf = surfaceOf(ctx);
        const refId = `fnref-${surf}-${num}${refIdx > 1 ? `-${refIdx}` : ''}`;
        const targetId = `fn-${surf}-${num}`;
        return h('sup', { class: 'fn-ref', id: refId },
          h('a', { href: `#${targetId}`, 'data-fn-target': targetId, 'aria-label': `Footnote ${num}` }, String(num)));
      }
      case 'image': {
        // The node holds an id, never an address. The page looks the id up in the note being shown (ctx.image).
        const info = typeof ctx.image === 'function' ? ctx.image(n.id) : null;
        const img = info ? imageElement(info.src, n.alt, info.w, info.h) : null;
        if (!img) return h('span', { class: 'img-missing' }, '[image not available]');
        return h('button', { type: 'button', class: 'img-btn', 'data-image': n.id, title: 'Show this image larger' }, img);
      }
      default: return document.createTextNode('');
    }
  }

  /**
   * The one place a picture reaches the page: an <img> for a `blob:` address the page made from an image stored
   * with a note. Anything that is not a `blob:` address gives null, so no element ever gets a network, `data:` or
   * `file:` source from here, whatever a caller passes.
   * `src`, `alt`, `width` and `height` are set as DOM properties, not through h(): its attribute allow-list
   * (SAFE_ATTR) deliberately has no `src`, so that no other code can give an element a source, and it stays that
   * way. The description is text in a property: it is never parsed as HTML.
   */
  function imageElement(src, alt, width, height) {
    if (typeof src !== 'string' || !/^blob:/.test(src)) return null;
    if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 || height < 1) return null;
    const img = h('img', { class: 'note-img' });
    img.alt = typeof alt === 'string' ? alt : '';
    img.width = width;
    img.height = height;
    img.src = src;
    return img;
  }

  /** A CVSS vector with its score. Invalid vectors stay plain text. */
  function cvssBadge(vector) {
    const cv = root.NP.cvss;
    let r;
    try {
      r = cv.calculate(vector);
    } catch (err) {
      if (err instanceof cv.CvssError) return document.createTextNode(vector);
      throw err;
    }
    // CVSS 4.0 has one score, named by its nomenclature (CVSS-B, CVSS-BT, CVSS-BE, CVSS-BTE).
    const parts = [r.version === '4.0'
      ? `CVSS 4.0 score ${r.base.toFixed(1)} (${r.baseSeverity}), ${r.nomenclature}`
      : `CVSS ${r.version} base ${r.base} (${r.baseSeverity})`];
    if (r.temporal !== null) parts.push(`temporal ${r.temporal} (${r.temporalSeverity})`);
    if (r.environmental !== null) parts.push(`environmental ${r.environmental} (${r.environmentalSeverity})`);
    return h('span', { class: 'cvss-ref' },
      h('code', null, vector),
      h('button', {
        type: 'button',
        class: `sev sev-${r.baseSeverity.toLowerCase()}`,
        'data-cvss': vector,
        title: `${parts.join(', ')}. Open in the CVSS calculator.`,
      }, `${r.base.toFixed(1)} ${r.baseSeverity}`));
  }

  function block(b, ctx) {
    switch (b.type) {
      case 'heading': return h(`h${b.level}`, null, inlines(b.children, ctx));
      case 'paragraph': return h('p', null, inlines(b.children, ctx));
      case 'hr': return h('hr');
      case 'math': return mathNode(b);
      case 'code': {
        const pre = h('pre', b.lang ? { 'data-lang': b.lang } : null,
          h('button', { type: 'button', class: 'copy-btn', 'data-copy': '' }, 'Copy'),
          h('code', null, b.text));
        return pre;
      }
      case 'quote': {
        const nested = ctx.noTasks ? ctx : { ...ctx, noTasks: true };
        return h('blockquote', null, b.children.map((c) => block(c, nested)));
      }
      case 'callout': {
        const kind = typeof b.kind === 'string' && Object.prototype.hasOwnProperty.call(CALLOUT_LABELS, b.kind) ? b.kind : 'note';
        const label = CALLOUT_LABELS[kind];
        const nested = ctx.noTasks ? ctx : { ...ctx, noTasks: true };
        return h('aside', { class: `callout callout-${kind}` },
          h('p', { class: 'callout-title' }, label),
          ...(Array.isArray(b.children) ? b.children.map((c) => block(c, nested)) : []));
      }
      case 'footnotes': {
        if (!Array.isArray(b.items) || !b.items.length) return document.createTextNode('');
        const surf = surfaceOf(ctx);
        const nested = ctx.noTasks ? ctx : { ...ctx, noTasks: true };
        const lis = [];
        for (const item of b.items) {
          const num = Number.isSafeInteger(item && item.num) && item.num >= 1 ? item.num : 0;
          if (!num) continue;
          const fnId = `fn-${surf}-${num}`;
          const backId = `fnref-${surf}-${num}`;
          const rendered = Array.isArray(item.children) ? item.children.map((c) => block(c, nested)) : [];
          const backLink = h('a', {
            class: 'fn-back',
            href: `#${backId}`,
            'data-fn-target': backId,
            title: 'Back to text',
            'aria-label': `Back to text for footnote ${num}`,
          }, '↩');
          const last = rendered[rendered.length - 1];
          if (last && last.tagName && last.tagName.toLowerCase() === 'p') {
            last.append(document.createTextNode(' '), backLink);
          } else {
            rendered.push(backLink);
          }
          lis.push(h('li', { id: fnId }, rendered));
        }
        if (!lis.length) return document.createTextNode('');
        return h('section', { class: 'footnotes', 'aria-label': 'Footnotes' },
          h('hr', { class: 'fn-rule' }),
          h('ol', { class: 'fn-list' }, lis));
      }
      case 'list': {
        const list = h(b.ordered ? 'ol' : 'ul', b.ordered && b.start !== 1 ? { start: b.start } : null);
        for (const item of b.items) {
          const li = h('li');
          if (item.indent) li.style.marginLeft = `${item.indent * 1.25}rem`;
          if (item.task !== null) {
            li.className = item.task ? 'task done' : 'task';
            const box = ctx.noTasks
              ? h('input', {
                type: 'checkbox',
                'aria-label': item.task ? 'Done' : 'Not done',
                checked: item.task,
                disabled: true,
              })
              : h('input', {
                type: 'checkbox',
                'data-line': item.line,
                'aria-label': item.task ? 'Mark as not done' : 'Mark as done',
                checked: item.task,
                disabled: ctx.readOnly,
              });
            li.append(box, h('span', { class: 'task-text' }, inlines(item.children, ctx)));
          } else {
            li.append(...inlines(item.children, ctx));
          }
          list.append(li);
        }
        return list;
      }
      case 'table': {
        const cols = b.header.length;
        const cell = (tag, content, i) => {
          const c = h(tag, null, inlines(content || [], ctx));
          if (b.aligns[i] && b.aligns[i] !== 'left') c.style.textAlign = b.aligns[i];
          return c;
        };
        const thead = h('thead', null, h('tr', null, b.header.map((c, i) => cell('th', c, i))));
        const tbody = h('tbody', null, b.rows.map((row) => h('tr', null, Array.from({ length: cols }, (_, i) => cell('td', row[i], i)))));
        return h('div', { class: 'table-wrap' }, h('table', null, thead, tbody));
      }
      default: return document.createTextNode('');
    }
  }

  function renderMarkdown(blocks, ctx) {
    const frag = document.createDocumentFragment();
    formulas = 0;
    for (const b of blocks) frag.append(block(b, ctx));
    return frag;
  }

  root.NP.renderMarkdown = renderMarkdown;
  root.NP.imageElement = imageElement;
})(self);
