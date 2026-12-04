/*
 * Turns a formula tree (js/core/mathtex.js) into MathML elements.
 *
 * Every element is made by name with createElementNS, and the name must be in ELEMENTS. Every attribute goes
 * through one function, and its name and its value must be in ATTRIBUTES: a fixed set of words or widths. The one
 * attribute with free text is `aria-label` on <math>, the formula as it was typed, so a screen reader has something
 * to read; it is set with setAttribute, so it is a value and never markup. All other text is a text node.
 * There is no innerHTML here, no link, no source, no style, no class and no HTML or SVG element.
 * h() (js/ui/dom.js) is not used: it makes HTML elements only, and its attribute list is not the one for MathML.
 */
(function (root, factory) {
  'use strict';
  const mod = factory();
  if (typeof module === 'object' && module.exports) module.exports = mod;
  else (root.NP = root.NP || {}).mathml = mod;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const NS = 'http://www.w3.org/1998/Math/MathML';
  const MAX_DEPTH = 64;      // the reader stops at 20 levels; a tree from anywhere else stops here
  const MAX_NODES = 50000;
  const MAX_LABEL = 2000;

  const ELEMENTS = Object.freeze(['math', 'mrow', 'mi', 'mn', 'mo', 'mtext', 'mspace', 'mstyle', 'mfrac', 'msqrt', 'mroot',
    'msub', 'msup', 'msubsup', 'munder', 'mover', 'munderover', 'mtable', 'mtr', 'mtd']);

  const words = (...list) => Object.freeze(list);
  const ATTRIBUTES = Object.freeze({
    display: words('block', 'inline'),
    mathvariant: words('normal'),
    stretchy: words('true', 'false'),
    fence: words('true'),
    form: words('prefix', 'postfix'),
    lspace: words('0em'),
    rspace: words('0em'),
    movablelimits: words('false'),
    accent: words('true'),
    displaystyle: words('true', 'false'),
    linethickness: words('0'),
    columnalign: words('left', 'center', 'right'),
    width: words('0.1667em', '0.2222em', '0.2778em', '-0.1667em', '0.25em', '1em', '2em'),
    'aria-label': null, // free text, on <math> only: see setLabel
  });

  const own = (obj, key) => typeof key === 'string' && Object.prototype.hasOwnProperty.call(obj, key);
  const APPLY_FUNCTION = '⁡';
  const THIN = '0.1667em';

  function make(doc, name) {
    if (!ELEMENTS.includes(name)) throw new Error(`MathML element not allowed: ${name}`);
    return doc.createElementNS(NS, name);
  }

  function attr(el, name, value) {
    if (!own(ATTRIBUTES, name) || ATTRIBUTES[name] === null || typeof value !== 'string' || !ATTRIBUTES[name].includes(value)) {
      throw new Error(`MathML attribute not allowed: ${name}`);
    }
    el.setAttribute(name, value);
  }

  function setLabel(math, label) {
    if (typeof label !== 'string' || !label) return;
    math.setAttribute('aria-label', label.length > MAX_LABEL ? label.slice(0, MAX_LABEL) : label);
  }

  function leaf(st, name, text) {
    if (typeof text !== 'string') throw new Error('Formula text must be a string');
    const el = make(st.doc, name);
    el.appendChild(st.doc.createTextNode(text));
    return el;
  }

  function operator(st, text, opts) {
    const el = leaf(st, 'mo', text);
    if (opts) {
      if (opts.stretchy === true) attr(el, 'stretchy', 'true');
      if (opts.stretchy === false) attr(el, 'stretchy', 'false');
      if (opts.fence === true) attr(el, 'fence', 'true');
      if (opts.form) attr(el, 'form', opts.form);
      if (opts.tight === true) { attr(el, 'lspace', '0em'); attr(el, 'rspace', '0em'); }
      if (opts.movable === false) attr(el, 'movablelimits', 'false');
    }
    return el;
  }

  function space(st, width) {
    const el = make(st.doc, 'mspace');
    attr(el, 'width', width);
    return el;
  }

  const isFunc = (n) => !!n && (n.type === 'func' || (n.type === 'script' && !!n.base && n.base.type === 'func'));
  const opensGroup = (n) => !!n && (n.type === 'fenced' || (n.type === 'op' && (n.text === '(' || n.text === '[' || n.text === '{')));
  const isArray = Array.isArray;

  /** The children of a row, with a function name followed by the "apply function" operator and a thin space. */
  function rowInto(parent, children, st, depth) {
    if (!isArray(children)) throw new Error('A row needs a list of children');
    let spaced = false; // the last thing added was this function's thin space: two function names share one
    for (let i = 0; i < children.length; i++) {
      const c = children[i];
      const fn = isFunc(c);
      const prev = i > 0 ? children[i - 1] : null;
      if (fn && prev && !spaced && prev.type !== 'op' && prev.type !== 'space') parent.appendChild(space(st, THIN));
      parent.appendChild(node(c, st, depth));
      spaced = false;
      if (fn && i + 1 < children.length) {
        parent.appendChild(operator(st, APPLY_FUNCTION, null));
        if (!opensGroup(children[i + 1])) { parent.appendChild(space(st, THIN)); spaced = true; }
      }
    }
    return parent;
  }

  function withDisplay(st, display) {
    return st.display === display ? st : { doc: st.doc, display, count: st.count };
  }

  function node(n, st, depth) {
    if (!n || typeof n !== 'object' || typeof n.type !== 'string') throw new Error('Not a formula node');
    if (depth > MAX_DEPTH) throw new Error('Formula tree too deep');
    if (++st.count.n > MAX_NODES) throw new Error('Formula tree too large');
    const d = depth + 1;
    switch (n.type) {
      case 'row':
        if (isArray(n.children) && n.children.length === 1) return node(n.children[0], st, d);
        return rowInto(make(st.doc, 'mrow'), n.children, st, d);
      case 'ident': {
        const el = leaf(st, 'mi', n.text);
        if (n.normal === true) attr(el, 'mathvariant', 'normal');
        return el;
      }
      case 'num': return leaf(st, 'mn', n.text);
      case 'op': return operator(st, n.text, n);
      case 'text': return leaf(st, 'mtext', n.text);
      case 'space': return space(st, n.width);
      case 'func': {
        const el = leaf(st, 'mi', n.text);
        attr(el, 'mathvariant', 'normal');
        return el;
      }
      case 'frac': {
        const inner = n.mode === 'display' ? withDisplay(st, true) : n.mode === 'text' ? withDisplay(st, false) : st;
        const frac = make(st.doc, 'mfrac');
        if (n.line === false) attr(frac, 'linethickness', '0');
        frac.appendChild(node(n.num, inner, d));
        frac.appendChild(node(n.den, inner, d));
        if (n.mode !== 'display' && n.mode !== 'text') return frac;
        const style = make(st.doc, 'mstyle');
        attr(style, 'displaystyle', n.mode === 'display' ? 'true' : 'false');
        style.appendChild(frac);
        return style;
      }
      case 'sqrt': {
        if (n.index === null || n.index === undefined) {
          const el = make(st.doc, 'msqrt');
          el.appendChild(node(n.body, st, d));
          return el;
        }
        const el = make(st.doc, 'mroot');
        el.appendChild(node(n.body, st, d));
        el.appendChild(node(n.index, withDisplay(st, false), d));
        return el;
      }
      case 'script': {
        const hasSub = n.sub !== null && n.sub !== undefined;
        const hasSup = n.sup !== null && n.sup !== undefined;
        if (!hasSub && !hasSup) return node(n.base, st, d);
        // Under and over: always for \limits, for the big operators (the browser moves them beside the sign in a
        // line of text), and for \lim and its kind in a block formula.
        const stacked = n.limits === 'always' || n.limits === 'auto' || (n.limits === 'display' && st.display);
        const name = stacked
          ? (hasSub && hasSup ? 'munderover' : hasSub ? 'munder' : 'mover')
          : (hasSub && hasSup ? 'msubsup' : hasSub ? 'msub' : 'msup');
        const el = make(st.doc, name);
        const base = node(n.base, st, d);
        if (n.limits === 'always' && n.base && n.base.type === 'op') attr(base, 'movablelimits', 'false');
        el.appendChild(base);
        const small = withDisplay(st, false);
        if (hasSub) el.appendChild(node(n.sub, small, d));
        if (hasSup) el.appendChild(node(n.sup, small, d));
        return el;
      }
      case 'accent': {
        const el = make(st.doc, n.under === true ? 'munder' : 'mover');
        if (n.under !== true) attr(el, 'accent', 'true');
        el.appendChild(node(n.body, st, d));
        el.appendChild(operator(st, n.mark, { stretchy: n.stretchy === true }));
        return el;
      }
      case 'fenced': {
        const el = make(st.doc, 'mrow');
        if (n.open) el.appendChild(operator(st, n.open, { fence: true, stretchy: true, form: 'prefix' }));
        if (!n.body || n.body.type !== 'row') throw new Error('A fenced part needs a row');
        rowInto(el, n.body.children, st, d);
        if (n.close) el.appendChild(operator(st, n.close, { fence: true, stretchy: true, form: 'postfix' }));
        return el;
      }
      case 'table': {
        if (!isArray(n.rows) || !isArray(n.align)) throw new Error('A table needs rows');
        const tbl = make(st.doc, 'mtable');
        if (n.display === true) attr(tbl, 'displaystyle', 'true');
        const inner = withDisplay(st, n.display === true);
        for (const cells of n.rows) {
          if (!isArray(cells)) throw new Error('A table row needs cells');
          const tr = make(st.doc, 'mtr');
          for (let c = 0; c < cells.length; c++) {
            const td = make(st.doc, 'mtd');
            // Chromium does not read columnalign: the stylesheet aligns the cell from this attribute.
            attr(td, 'columnalign', typeof n.align[c] === 'string' ? n.align[c] : 'center');
            td.appendChild(node(cells[c], inner, d));
            tr.appendChild(td);
          }
          tbl.appendChild(tr);
        }
        if (!n.open && !n.close) return tbl;
        const el = make(st.doc, 'mrow');
        if (n.open) el.appendChild(operator(st, n.open, { fence: true, stretchy: true, form: 'prefix' }));
        el.appendChild(tbl);
        if (n.close) el.appendChild(operator(st, n.close, { fence: true, stretchy: true, form: 'postfix' }));
        return el;
      }
      default: throw new Error('Unknown formula node');
    }
  }

  /**
   * The <math> element for a tree. `opts.display`: a block formula. `opts.label`: the formula as typed, for
   * assistive technology. `opts.doc`: the document to build in (the tests pass a recording one).
   * Throws on a tree that is not what mathtex.parse makes; the caller shows the source instead.
   */
  function render(tree, opts) {
    const o = opts || {};
    const doc = o.doc || (typeof document !== 'undefined' ? document : null);
    if (!doc) throw new Error('No document to build in');
    if (!tree || tree.type !== 'row') throw new Error('A formula tree starts with a row');
    const display = o.display === true;
    const math = make(doc, 'math');
    attr(math, 'display', display ? 'block' : 'inline');
    setLabel(math, o.label);
    return rowInto(math, tree.children, { doc, display, count: { n: 0 } }, 0);
  }

  return { NS, ELEMENTS, ATTRIBUTES, render };
});
