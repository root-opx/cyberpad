/*
 * Minimal Markdown parser that produces a plain-object syntax tree.
 * It never produces HTML: the UI renders the tree with DOM APIs and text
 * nodes, so raw HTML in a note is always shown as text.
 */
(function (root, factory) {
  'use strict';
  const mod = factory();
  if (typeof module === 'object' && module.exports) module.exports = mod;
  else (root.NP = root.NP || {}).markdown = mod;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const MAX_INLINE_LINE = 5000;   // longer lines are shown as plain text
  const MAX_INLINE_DEPTH = 6;
  const MAX_QUOTE_DEPTH = 8;
  const MAX_TABLE_COLUMNS = 50;
  const MAX_FOOTNOTES = 200;

  const CALLOUT_KINDS = Object.freeze({
    note: 'Note',
    tip: 'Tip',
    important: 'Important',
    warning: 'Warning',
    caution: 'Caution',
  });

  const RE = {
    // Any text may follow the opening characters, but after backticks it cannot hold another one: that is inline code.
    fence: /^\s{0,3}(`{3,}(?=[^`]*$)|~{3,})/,
    fenceLang: /^\s*([\w+#.-]{1,30})(?=[\s{,:]|$)/,
    hr: /^\s{0,3}([-*_])(\s*\1){2,}\s*$/,
    quote: /^\s{0,3}>\s?(.*)$/,
    callout: /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]$/i,
    fnDef: /^\[\^([A-Za-z0-9_-]{1,40})\]:[ \t]*(.*)$/,
    fnCont: /^(?:\t| {2})/,
    ul: /^(\s*)([-*+])\s+(\[([ xX])\](?:\s+|$))?(.*)$/,
    ol: /^(\s*)(\d{1,9})[.)]\s+(\[([ xX])\](?:\s+|$))?(.*)$/,
  };

  const WS = /\s/;
  const LINE_END = /[\n\r\u2028\u2029]/;

  /**
   * A heading line: up to 3 white-space characters, 1 to 6 `#`, white space, the text, then optional closing `#`s.
   * Returns [whole line, hashes, text] or null. Written as loops: the pattern it replaces,
   * /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/, takes cubic time on a long run of spaces inside the text.
   */
  function matchHeading(line) {
    const n = line.length;
    let i = 0;
    while (i < n && i < 4 && WS.test(line[i])) i++;
    if (i > 3) return null;
    const h0 = i;
    while (i < n && line[i] === '#') i++;
    const hashes = i - h0;
    if (hashes < 1 || hashes > 6 || i >= n || !WS.test(line[i])) return null;
    while (i < n && WS.test(line[i])) i++;
    let end = n;
    while (end > i && WS.test(line[end - 1])) end--;
    while (end > i && line[end - 1] === '#') end--;
    while (end > i && WS.test(line[end - 1])) end--;
    const text = line.slice(i, end);
    if (LINE_END.test(text)) return null;
    return [line, line.slice(h0, h0 + hashes), text];
  }

  /** Allow only http(s) and mailto links. Returns a normalized href or null. */
  function safeUrl(raw) {
    if (typeof raw !== 'string') return null;
    const s = raw.trim();
    if (!/^(https?:\/\/|mailto:)/i.test(s) || /[\s\u0000-\u001f\u007f]/.test(s)) return null;
    try {
      const u = new URL(s);
      if (u.protocol !== 'http:' && u.protocol !== 'https:' && u.protocol !== 'mailto:') return null;
      return u.href;
    } catch (err) {
      if (err instanceof TypeError) return null;
      throw err;
    }
  }

  /**
   * Builds the reference URL for a CVE, CWE or MITRE ATT&CK ID. The ID must match
   * its full pattern, so nothing from the note can change the host or path shape.
   */
  const REF_PATTERNS = {
    cve: /^CVE-\d{4}-\d{4,7}$/,
    cwe: /^CWE-\d{1,5}$/,
    technique: /^T\d{4}(?:\.\d{3})?$/,
    tactic: /^TA\d{4}$/,
  };

  function refUrl(kind, rawId) {
    if (typeof rawId !== 'string' || !Object.prototype.hasOwnProperty.call(REF_PATTERNS, kind)) return null;
    const id = rawId.toUpperCase();
    if (!REF_PATTERNS[kind].test(id)) return null;
    switch (kind) {
      case 'cve': return `https://nvd.nist.gov/vuln/detail/${id}`;
      case 'cwe': return `https://cwe.mitre.org/data/definitions/${Number(id.slice(4))}.html`;
      case 'technique': return `https://attack.mitre.org/techniques/${id.replace('.', '/')}/`;
      default: return `https://attack.mitre.org/tactics/${id}/`;
    }
  }

  const REF_TITLES = { cve: 'on NVD', cwe: 'on MITRE CWE', technique: 'on MITRE ATT&CK', tactic: 'on MITRE ATT&CK' };

  /** Hex colour codes like #ff00aa are not tags. */
  function isTagName(name) {
    return !/^(?:[0-9a-f]{6}|[0-9a-f]{8})$/i.test(name);
  }

  function matchAt(re, src, i) {
    re.lastIndex = i;
    return re.exec(src);
  }

  const MAX_LINK_ADDRESS = 2000;
  const URL_TAIL = /[.,;:!?'"*_~]/;

  const INLINE = {
    code: /`([^`\n]+)`/y,
    wiki: /\[\[([^[\]\n|]{1,200})(?:\|([^[\]\n]{1,200}))?\]\]/y,
    fnref: /\[\^([A-Za-z0-9_-]{1,40})\](?!\()/y,
    // A link is read in three steps (see linkAt): the label, the address, and the end with an optional title.
    linkLabel: /\[([^\]\n]{1,500})\]\(/y,
    linkEnd: /(?:[ \t]{1,20}(?:"([^"\n]{0,500})"|'([^'\n]{0,500})'))?[ \t]{0,20}\)/y,
    // The one image form: a picture stored with the note, by its id (see where it is used).
    image: /!\[([^[\]\n]{0,200})\]\(cyberpad-image:([0-9a-f]{32})\)/y,
    strong: /\*\*(?=\S)([^\n]*?\S)\*\*/y,
    strongU: /__(?=\S)([^\n]*?\S)__/y,
    del: /~~(?=\S)([^\n]*?\S)~~/y,
    mark: /==(?=\S)([^\n]*?\S)==/y,
    em: /\*(?=[^\s*])([^*\n]*?[^\s*])\*/y,
    emU: /_(?=[^\s_])([^_\n]*?[^\s_])_(?![\p{L}\p{N}])/uy,
    tag: /#([\p{L}][\p{L}\p{N}_-]{0,49})/uy,
    // Parentheses belong to a bare address when they are closed in it, as in /wiki/Foo_(bar) (see urlAt).
    url: /https?:\/\/[^\s<>()]+(?:\([^\s<>()]*\)[^\s<>()]*)*/y,
    cve: /CVE-\d{4}-\d{4,7}(?![\p{L}\p{N}])/iuy,
    cwe: /CWE-\d{1,5}(?![\p{L}\p{N}])/iuy,
    attack: /T(A?)\d{4}(?:\.\d{3})?(?![\p{L}\p{N}])/uy,
    // As cvss.findVectors: the second branch is the 3.x shape; only 4.0 has a metric with word values (U:Clear to U:Red).
    cvss: /CVSS:(?:4\.0(?:\/U:(?:Clear|Green|Amber|Red)|\/[A-Z]{1,3}:[A-Z]){1,40}|\d{1,2}\.\d{1,2}(?:\/[A-Z]{1,3}:[A-Z]){1,40})(?![\p{L}\p{N}:/])/uy,
  };

  /** `[label](address)` or `[label](address "title")` at `i`, or null. Parentheses in the address must match. */
  function linkAt(src, i) {
    const label = matchAt(INLINE.linkLabel, src, i);
    if (!label) return null;
    const start = i + label[0].length;
    const limit = Math.min(src.length, start + MAX_LINK_ADDRESS + 1);
    let p = start;
    let depth = 0;
    for (; p < limit && !WS.test(src[p]); p++) {
      if (src[p] === '(') depth++;
      else if (src[p] === ')' && --depth < 0) break;
    }
    if (p === start || p - start > MAX_LINK_ADDRESS || depth > 0) return null;
    const end = matchAt(INLINE.linkEnd, src, p);
    if (!end) return null;
    return { label: label[1], address: src.slice(start, p), title: end[1] || end[2] || '', length: p + end[0].length - i };
  }

  /** The bare web address at `i` without the punctuation that ends the sentence around it, or ''. */
  function urlAt(src, i) {
    const m = matchAt(INLINE.url, src, i);
    if (!m) return '';
    let end = m[0].length;
    while (end > 0 && URL_TAIL.test(m[0][end - 1])) end--;
    const url = m[0].slice(0, end);
    return /^https?:\/\/../.test(url) ? url : '';
  }

  const ESCAPABLE = /[\\`*_~[\]()#=!|>-]/;
  const WORDY = /[\p{L}\p{N}]/u;

  // ---- formulas -----------------------------------------------------------
  // `$...$` inside a line, and as a block a line `$$`, the formula, a line `$$` (or `$$ ... $$` alone on one
  // line, or a fenced block with the language `math`). The node holds the source only: { type: 'math', display,
  // source }. The page reads the formula (js/core/mathtex.js) when it draws it.
  // The rules lean towards NOT making a formula, so that prices and shell variables stay text:
  //   - the opening `$` is single, is not after a letter, a digit or a backslash, and is followed by a non-space;
  //   - the closing `$` is single, is not escaped, follows a non-space, and is not followed by a letter, a digit,
  //     `(` or `{` (so `$5 and $10`, `$HOME:$PATH` and `$(a)$(b)` are not formulas);
  //   - the formula ends at the first `$` after the opening one: if that one cannot close it, there is no formula;
  //   - both are on one line, and `\$` is a literal dollar.
  // All of it is hand-written scanning, linear in the line: the `$` signs are found in one pass, and the search
  // through them only moves forward.

  /**
   * Every unescaped `$` on this line, in order, whether it may close a formula, and how many backticks stood before
   * it. A formula ends at the FIRST `$` after its opening one, and never crosses a backtick (so code spans stay
   * intact and never desync with `$...$`).
   */
  function mathDollars(src) {
    const at = [];
    const closes = [];
    const ticks = [];
    const n = src.length;
    let slashes = 0;
    let tickCount = 0;
    for (let k = 0; k < n; k++) {
      const c = src[k];
      if (c === '\\') { slashes++; continue; }
      if (c === '`') { tickCount++; slashes = 0; continue; }
      if (c === '$' && slashes % 2 === 0) {
        const before = k > 0 ? src[k - 1] : ' ';
        const after = k + 1 < n ? src[k + 1] : '';
        const prevDollar = at.length > 0 && at[at.length - 1] === k - 1;
        at.push(k);
        closes.push(!prevDollar && !WS.test(before) && after !== '$' && after !== '(' && after !== '{' && !(after !== '' && WORDY.test(after)));
        ticks.push(tickCount);
      }
      slashes = 0;
    }
    return { at, closes, ticks };
  }

  // A `$` before one of these is a shell variable ($#, $?, $!, $@, $*), never the start of a formula.
  const NOT_MATH_START = '#?!@*';

  /** A line that is `$$` and nothing else (white space aside). */
  function isMathFence(line) {
    const n = line.length;
    let i = 0;
    while (i < n && WS.test(line[i])) i++;
    if (line[i] !== '$' || line[i + 1] !== '$') return false;
    i += 2;
    while (i < n && WS.test(line[i])) i++;
    return i === n;
  }

  /** `$$ formula $$` alone on a line: the formula, or null. */
  function mathOneLine(line) {
    const t = line.trim();
    const n = t.length;
    if (n < 5 || t[0] !== '$' || t[1] !== '$' || t[n - 1] !== '$' || t[n - 2] !== '$') return null;
    if (t[2] === '$' || t[n - 3] === '$' || t[n - 3] === '\\') return null;
    const inner = t.slice(2, -2);
    if (inner.includes('$$')) return null;
    const source = inner.trim();
    return source || null;
  }

  /**
   * The line that closes the `$$` block opened on line `i`, or -1. `state.noClose` remembers that these lines hold
   * no closing line from some point on: no later search can find one either, so the work stays linear.
   */
  function mathBlockEnd(lines, i, state) {
    if (state.noClose) return -1;
    for (let j = i + 1; j < lines.length; j++) if (isMathFence(lines[j])) return j;
    state.noClose = true;
    return -1;
  }

  function startsMath(lines, i, state) {
    if (!state.on || !lines[i].includes('$$')) return false;
    if (isMathFence(lines[i])) return mathBlockEnd(lines, i, state) >= 0;
    return mathOneLine(lines[i]) !== null;
  }

  // noLinks is set inside a link's label: nested anchors are invalid HTML, so
  // no wiki links, tags, autolinks, footnotes or references are produced there.
  function parseInline(src, depth, noLinks = false, math = false, fnState = null) {
    if (src.length > MAX_INLINE_LINE || depth > MAX_INLINE_DEPTH) return [{ type: 'text', value: src }];
    const out = [];
    let buf = '';
    let i = 0;
    const flush = () => { if (buf) { out.push({ type: 'text', value: buf }); buf = ''; } };
    const push = (node, len) => { flush(); out.push(node); i += len; };
    let dollars = null; // the `$` signs of this line: found once, at the first one that may open a formula
    let dollar = 0;

    while (i < src.length) {
      const ch = src[i];
      const prev = i > 0 ? src[i - 1] : '';
      let m;

      if (ch === '\\' && i + 1 < src.length && ESCAPABLE.test(src[i + 1])) {
        buf += src[i + 1];
        i += 2;
        continue;
      }
      if (math && ch === '\\' && src[i + 1] === '$') {
        buf += '$';
        i += 2;
        continue;
      }
      if (ch === '`' && (m = matchAt(INLINE.code, src, i))) {
        push({ type: 'code', value: m[1] }, m[0].length);
        continue;
      }
      if (math && ch === '$') {
        let run = i + 1;
        while (run < src.length && src[run] === '$') run++;
        const after = run < src.length ? src[run] : '';
        if (run === i + 1 && after && !WS.test(after) && !NOT_MATH_START.includes(after) && !WORDY.test(prev)) {
          if (dollars === null) dollars = mathDollars(src);
          while (dollar < dollars.at.length && dollars.at[dollar] <= i) dollar++;
          const end = dollar < dollars.at.length ? dollars.at[dollar] : -1;
          const openTicks = dollar > 0 && dollars.at[dollar - 1] === i ? dollars.ticks[dollar - 1] : -1;
          if (end >= i + 2 && dollars.closes[dollar] && dollars.ticks[dollar] === openTicks) {
            push({ type: 'math', display: false, source: src.slice(i + 1, end) }, end + 1 - i);
            continue;
          }
        }
        // Not a formula: the dollar signs are text, and a run of them is passed in one step.
        buf += src.slice(i, run);
        i = run;
        continue;
      }
      if (!noLinks && ch === '[' && src[i + 1] === '[' && (m = matchAt(INLINE.wiki, src, i))) {
        const target = m[1].trim();
        if (target) {
          push({ type: 'wiki', target, label: (m[2] || m[1]).trim() }, m[0].length);
          continue;
        }
      }
      if (!noLinks && fnState && ch === '[' && src[i + 1] === '^' && (m = matchAt(INLINE.fnref, src, i))) {
        const label = m[1];
        if (fnState.defs.has(label)) {
          let entry = fnState.used.get(label);
          if (!entry) {
            entry = { label, num: fnState.order.length + 1, count: 0 };
            fnState.used.set(label, entry);
            fnState.order.push(entry);
          }
          entry.count += 1;
          push({ type: 'fnref', num: entry.num, refIndex: entry.count }, m[0].length);
          continue;
        }
      }
      // An image is only ever `![description](cyberpad-image:<32 lower-case hex digits>)`: the id of a picture stored
      // with the note. There is no address in the node, so no other image syntax (http, https, data:, blob:, file:
      // or anything else) can become a picture: it stays the text and links it was before images existed.
      if (!noLinks && ch === '!' && src[i + 1] === '[' && (m = matchAt(INLINE.image, src, i))) {
        push({ type: 'image', id: m[2], alt: m[1] }, m[0].length);
        continue;
      }
      if (!noLinks && ch === '[' && (m = linkAt(src, i))) {
        const href = safeUrl(m.address);
        if (href) {
          const node = { type: 'link', href, children: parseInline(m.label, depth + 1, true, math, fnState) };
          if (m.title) node.title = m.title;
          push(node, m.length);
          continue;
        }
      }
      if (ch === '*' && src[i + 1] === '*' && (m = matchAt(INLINE.strong, src, i))) {
        push({ type: 'strong', children: parseInline(m[1], depth + 1, noLinks, math, fnState) }, m[0].length);
        continue;
      }
      if (ch === '_' && src[i + 1] === '_' && !WORDY.test(prev) && (m = matchAt(INLINE.strongU, src, i))) {
        push({ type: 'strong', children: parseInline(m[1], depth + 1, noLinks, math, fnState) }, m[0].length);
        continue;
      }
      if (ch === '~' && src[i + 1] === '~' && (m = matchAt(INLINE.del, src, i))) {
        push({ type: 'del', children: parseInline(m[1], depth + 1, noLinks, math, fnState) }, m[0].length);
        continue;
      }
      if (ch === '=' && src[i + 1] === '=' && (m = matchAt(INLINE.mark, src, i))) {
        push({ type: 'mark', children: parseInline(m[1], depth + 1, noLinks, math, fnState) }, m[0].length);
        continue;
      }
      if (ch === '*' && (m = matchAt(INLINE.em, src, i))) {
        push({ type: 'em', children: parseInline(m[1], depth + 1, noLinks, math, fnState) }, m[0].length);
        continue;
      }
      if (ch === '_' && !WORDY.test(prev) && (m = matchAt(INLINE.emU, src, i))) {
        push({ type: 'em', children: parseInline(m[1], depth + 1, noLinks, math, fnState) }, m[0].length);
        continue;
      }
      if (!noLinks && ch === '#' && (prev === '' || /[\s(]/.test(prev)) && (m = matchAt(INLINE.tag, src, i)) && isTagName(m[1])) {
        push({ type: 'tag', name: m[1].toLowerCase() }, m[0].length);
        continue;
      }
      if (!noLinks && ch === 'h' && !WORDY.test(prev) && (m = urlAt(src, i))) {
        const href = safeUrl(m);
        if (href) {
          push({ type: 'link', href, children: [{ type: 'text', value: m }] }, m.length);
          continue;
        }
      }
      if (!noLinks && !WORDY.test(prev) && (ch === 'C' || ch === 'c' || ch === 'T')) {
        if (ch === 'C' && src.startsWith('CVSS:', i) && (m = matchAt(INLINE.cvss, src, i))) {
          push({ type: 'cvss', vector: m[0] }, m[0].length);
          continue;
        }
        let kind = null;
        if (ch === 'T') { if ((m = matchAt(INLINE.attack, src, i))) kind = m[1] ? 'tactic' : 'technique'; }
        else if ((m = matchAt(INLINE.cve, src, i))) kind = 'cve';
        else if ((m = matchAt(INLINE.cwe, src, i))) kind = 'cwe';
        const href = kind && refUrl(kind, m[0]);
        if (href) {
          const id = m[0].toUpperCase();
          push({ type: 'ref', kind, id, href, title: `Open ${id} ${REF_TITLES[kind]}`, children: [{ type: 'text', value: m[0] }] }, m[0].length);
          continue;
        }
      }
      buf += ch;
      i++;
    }
    flush();
    return out;
  }

  const mathOn = (opts) => !(opts && opts.math === false);

  /** `opts.math === false`: no formulas, a `$` is text as it always was. */
  function inline(text, opts) {
    return parseInline(text, 0, false, mathOn(opts));
  }

  function inlineLines(lines, math, fnState) {
    const out = [];
    lines.forEach((line, idx) => {
      if (idx > 0) out.push({ type: 'br' });
      out.push(...parseInline(line.trim(), 0, false, math, fnState));
    });
    return out;
  }

  /**
   * Top-level pass that collects `[^label]: ...` footnote definitions while skipping fenced
   * code blocks and `$$` math blocks. Consumed definition lines are replaced with `''` so
   * source line indices (headings, code blocks, task checkboxes) remain exact.
   */
  function extractFootnoteDefs(lines, math) {
    const defs = new Map();
    const bodyLines = lines.slice();
    const mathState = { on: math, noClose: false };
    let i = 0;

    while (i < lines.length) {
      const line = lines[i];
      let m;

      if ((m = RE.fence.exec(line))) {
        const fenceChar = m[1][0];
        const fenceLen = m[1].length;
        i++;
        while (i < lines.length) {
          const t = lines[i].trim();
          if (t.length >= fenceLen && t[0] === fenceChar && t === fenceChar.repeat(t.length)) break;
          i++;
        }
        i++;
        continue;
      }

      if (math && line.includes('$$') && isMathFence(line)) {
        const end = mathBlockEnd(lines, i, mathState);
        if (end >= 0) {
          i = end + 1;
          continue;
        }
      }

      if ((m = RE.fnDef.exec(line))) {
        const label = m[1];
        const first = m[2];
        const accepted = defs.has(label) || defs.size < MAX_FOOTNOTES;
        if (!accepted) { i++; continue; }

        const defLines = [first];
        let j = i + 1;
        while (j < lines.length) {
          if (RE.fnCont.test(lines[j])) {
            defLines.push(lines[j].replace(/^(?:\t| {2,4})/, ''));
            j++;
            continue;
          }
          if (!lines[j].trim()) {
            let k = j + 1;
            while (k < lines.length && !lines[k].trim()) k++;
            if (k < lines.length && RE.fnCont.test(lines[k])) {
              for (let b = j; b < k; b++) defLines.push('');
              j = k;
              continue;
            }
            break;
          }
          break;
        }

        if (!defs.has(label)) defs.set(label, defLines);
        for (let p = i; p < j; p++) bodyLines[p] = '';
        i = j;
        continue;
      }

      i++;
    }

    return { bodyLines, defs };
  }

  function splitRow(line) {
    let s = line.trim();
    if (s.startsWith('|')) s = s.slice(1);
    if (s.endsWith('|') && !s.endsWith('\\|')) s = s.slice(0, -1);
    return s.split(/(?<!\\)\|/).slice(0, MAX_TABLE_COLUMNS).map((c) => c.trim().replace(/\\\|/g, '|'));
  }

  /**
   * True when `line` is a valid Markdown table alignment separator row.
   * Written as an O(n) character scan (no backtracking regex quantifiers).
   */
  function isTableSep(line) {
    const n = line.length;
    let s = 0;
    let e = n;
    while (s < e && WS.test(line[s])) s++;
    while (e > s && WS.test(line[e - 1])) e--;
    if (s >= e) return false;

    let dashes = 0;
    for (let i = s; i < e; i++) {
      const ch = line[i];
      if (ch === '-') dashes++;
      else if (ch !== '|' && ch !== ':' && ch !== ' ' && ch !== '\t' && ch !== '\r') return false;
    }
    if (dashes < 2 && !line.includes('|')) return false; // a dash alone is a list item

    if (line[s] === '|') s++;
    if (e > s && line[e - 1] === '|') e--;
    if (s >= e) return false;

    let i = s;
    for (;;) {
      while (i < e && WS.test(line[i])) i++;
      if (i < e && line[i] === ':') i++;
      let d = 0;
      while (i < e && line[i] === '-') { d++; i++; }
      if (d < 1) return false;
      if (i < e && line[i] === ':') i++;
      while (i < e && WS.test(line[i])) i++;
      if (i === e) return true;
      if (line[i] !== '|') return false;
      i++;
      if (i === e) return false;
    }
  }

  function isTableStart(lines, i) {
    return lines[i].includes('|') && i + 1 < lines.length && lines[i + 1].includes('-') && isTableSep(lines[i + 1]);
  }

  function startsBlock(lines, i, state) {
    const line = lines[i];
    return RE.fence.test(line) || matchHeading(line) !== null || RE.hr.test(line) || RE.quote.test(line)
      || RE.ul.test(line) || RE.ol.test(line) || isTableStart(lines, i) || startsMath(lines, i, state);
  }

  function parseBlocks(lines, offset, depth, math, fnState = null) {
    const blocks = [];
    const state = { on: math, noClose: false };
    const inl = (text) => parseInline(text, 0, false, math, fnState);
    let i = 0;
    while (i < lines.length) {
      const line = lines[i];
      if (!line.trim()) { i++; continue; }
      let m;

      if ((m = RE.fence.exec(line))) {
        const fenceChar = m[1][0];
        const fenceLen = m[1].length;
        const word = RE.fenceLang.exec(line.slice(m[0].length));
        const lang = word ? word[1] : '';
        const start = i;
        const body = [];
        i++;
        while (i < lines.length) {
          const t = lines[i].trim();
          if (t.length >= fenceLen && t[0] === fenceChar && t === fenceChar.repeat(t.length)) break;
          body.push(lines[i]);
          i++;
        }
        if (math && lang === 'math') blocks.push({ type: 'math', display: true, source: body.join('\n') });
        else blocks.push({ type: 'code', lang, text: body.join('\n'), line: offset + start });
        i++; // skip closing fence (or move past the end)
        continue;
      }

      // A `$$` block needs its closing line: without one the `$$` is text and nothing after it is swallowed.
      if (math && line.includes('$$')) {
        if (isMathFence(line)) {
          const end = mathBlockEnd(lines, i, state);
          if (end >= 0) {
            blocks.push({ type: 'math', display: true, source: lines.slice(i + 1, end).join('\n') });
            i = end + 1;
            continue;
          }
        } else {
          const source = mathOneLine(line);
          if (source !== null) {
            blocks.push({ type: 'math', display: true, source });
            i++;
            continue;
          }
        }
      }

      if ((m = matchHeading(line))) {
        blocks.push({ type: 'heading', level: m[1].length, children: inl(m[2]), line: offset + i });
        i++;
        continue;
      }

      if (RE.hr.test(line)) {
        blocks.push({ type: 'hr' });
        i++;
        continue;
      }

      if (RE.quote.test(line)) {
        const start = i;
        const inner = [];
        while (i < lines.length && (m = RE.quote.exec(lines[i]))) { inner.push(m[1]); i++; }
        const cm = inner.length > 0 ? RE.callout.exec(inner[0].trim()) : null;
        if (cm) {
          const kind = cm[1].toLowerCase();
          const rest = inner.slice(1);
          const children = depth < MAX_QUOTE_DEPTH
            ? parseBlocks(rest, offset + start + 1, depth + 1, math, fnState)
            : [{ type: 'paragraph', children: [{ type: 'text', value: rest.join('\n') }] }];
          blocks.push({ type: 'callout', kind, children });
          continue;
        }
        const children = depth < MAX_QUOTE_DEPTH
          ? parseBlocks(inner, offset + start, depth + 1, math, fnState)
          : [{ type: 'paragraph', children: [{ type: 'text', value: inner.join('\n') }] }];
        blocks.push({ type: 'quote', children });
        continue;
      }

      if (RE.ul.test(line) || RE.ol.test(line)) {
        const ordered = !RE.ul.test(line);
        const re = ordered ? RE.ol : RE.ul;
        const start = ordered ? Number.parseInt(RE.ol.exec(line)[2], 10) : 1;
        const items = [];
        while (i < lines.length && (m = re.exec(lines[i]))) {
          const indent = Math.min(6, Math.floor(m[1].replace(/\t/g, '    ').length / 2));
          items.push({
            indent,
            task: m[3] ? m[4].toLowerCase() === 'x' : null,
            line: offset + i,
            children: inl(m[5]),
          });
          i++;
        }
        blocks.push({ type: 'list', ordered, start, items });
        continue;
      }

      if (isTableStart(lines, i)) {
        const header = splitRow(line);
        const aligns = splitRow(lines[i + 1]).map((c) => {
          if (c.startsWith(':') && c.endsWith(':')) return 'center';
          if (c.endsWith(':')) return 'right';
          return 'left';
        });
        i += 2;
        const rows = [];
        while (i < lines.length && lines[i].trim() && lines[i].includes('|')) {
          rows.push(splitRow(lines[i]).map(inl));
          i++;
        }
        blocks.push({ type: 'table', header: header.map(inl), aligns, rows });
        continue;
      }

      const para = [line];
      i++;
      while (i < lines.length && lines[i].trim() && !startsBlock(lines, i, state)) { para.push(lines[i]); i++; }
      blocks.push({ type: 'paragraph', children: inlineLines(para, math, fnState) });
    }
    return blocks;
  }

  /** `opts.math === false`: no formula nodes at all (the "Turn off math formulas" setting). */
  function parse(src, opts) {
    const raw = String(src == null ? '' : src).replace(/\r\n?/g, '\n');
    const lines = raw.split('\n');
    const math = mathOn(opts);
    if (!raw.includes('[^')) return parseBlocks(lines, 0, 0, math, null);
    const { bodyLines, defs } = extractFootnoteDefs(lines, math);
    const fnState = defs.size > 0 ? { defs, used: new Map(), order: [] } : null;
    const blocks = parseBlocks(bodyLines, 0, 0, math, fnState);
    if (fnState && fnState.order.length > 0) {
      const items = fnState.order.map((entry) => ({
        num: entry.num,
        refCount: entry.count,
        children: parseBlocks(fnState.defs.get(entry.label), 0, 0, math, null),
      }));
      blocks.push({ type: 'footnotes', items });
    }
    return blocks;
  }

  return { parse, parseInline: inline, safeUrl, isTagName, refUrl, CALLOUT_KINDS, MAX_FOOTNOTES };
});
