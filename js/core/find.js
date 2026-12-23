/*
 * Find and replace over the text of a note: patterns, matches and replacements. No DOM.
 * A match of a regular expression cannot be interrupted, so a pattern that could keep the page busy for ever is
 * refused before it runs (see isAmbiguous).
 */
(function (root, factory) {
  'use strict';
  const mod = factory();
  if (typeof module === 'object' && module.exports) module.exports = mod;
  else (root.NP = root.NP || {}).find = mod;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const MAX_MATCHES = 10000;
  const MESSAGES = {
    syntax: 'Invalid pattern',
    slow: 'Pattern too slow: a repeat inside a repeat, like (a+)+, could freeze the app',
    length: 'The result would be too long for one note.',
  };

  class FindError extends Error {
    constructor(code) { super(MESSAGES[code]); this.code = code; }
  }

  // ------------------------------------------------------------ slow patterns
  //
  // Matching takes exponential time when a repeated part can read the same text in more than one way: (a+)+, (a|a)*,
  // (\w+\s?)+. The pattern becomes an automaton with one state for each character it names. It is ambiguous when two
  // different paths leave a state, read the same characters and meet again. Counted repeats are written out while
  // that stays small and treated as endless otherwise. Patterns that are only slow in proportion to a power of the
  // line length (.*a.*b) are not refused.

  const MAX_PATTERN = 1000;
  const MAX_STATES = 1500;
  const MAX_STEPS = 400000;
  const MAX_OPTIONAL_COPIES = 8;
  const MAX_FIXED_COPIES = 128;

  class TooComplex extends Error {}

  /** The pattern as a tree. It has already been accepted by RegExp, so only its shape is read here. */
  function parsePattern(src) {
    const looks = []; // the bodies of lookaheads and lookbehinds: matched on their own
    let asserts = false; // something besides a character can make the match fail
    let i = 0;

    function alternatives() {
      const items = [sequence()];
      while (src[i] === '|') { i++; items.push(sequence()); }
      return items.length === 1 ? items[0] : { t: 'alt', items };
    }

    function sequence() {
      const items = [];
      while (i < src.length && src[i] !== '|' && src[i] !== ')') items.push(quantified(atom()));
      return { t: 'seq', items };
    }

    function quantified(node) {
      const m = /^(?:([*+?])|\{(\d+)(?:(,)(\d*))?\})\??/.exec(src.slice(i, i + 40));
      if (!m) return node;
      i += m[0].length;
      let min = m[1] === '+' ? 1 : 0;
      let max = m[1] === '?' ? 1 : Infinity;
      if (!m[1]) {
        min = Number(m[2]);
        max = m[3] ? (m[4] ? Number(m[4]) : Infinity) : min;
      }
      return { t: 'rep', node, min, max };
    }

    function atom() {
      const c = src[i];
      if (c === '(') {
        const m = /^\((?:\?(?:(<?[=!])|<[^>]*>|[a-z-]*:))?/.exec(src.slice(i));
        i += m[0].length;
        const body = alternatives();
        i++; // )
        if (!m[1]) return body;
        looks.push(body);
        asserts = true;
        return { t: 'seq', items: [] };
      }
      if (c === '^' || c === '$') { i++; asserts = true; return { t: 'seq', items: [] }; }
      const start = i++;
      if (c === '[') {
        while (i < src.length && src[i] !== ']') i += src[i] === '\\' ? 2 : 1;
        i++;
      } else if (c === '\\') {
        const m = /^(?:([bB])|([1-9]\d*|k<[^>]*>)|x[\da-f]{2}|u[\da-f]{4}|c[a-z]|[\s\S])/i.exec(src.slice(i));
        i += m[0].length;
        if (m[1] === 'b' || m[1] === 'B') { asserts = true; return { t: 'seq', items: [] }; }
        if (m[2]) { asserts = true; return { t: 'char', src: null }; } // a back reference: any text
      }
      return { t: 'char', src: src.slice(start, i) };
    }

    const tree = alternatives();
    return { trees: [tree, ...looks], asserts };
  }

  /** The number of characters a node always reads, or -1 when it varies. */
  function widthOf(node) {
    if (node.t === 'char') return node.src === null ? -1 : 1;
    if (node.t === 'rep') {
      const w = widthOf(node.node);
      return node.min === node.max && w >= 0 ? w * node.min : -1;
    }
    const widths = node.items.map(widthOf);
    if (widths.includes(-1)) return -1;
    if (node.t === 'seq') return widths.reduce((a, b) => a + b, 0);
    return widths.every((w) => w === widths[0]) ? widths[0] : -1;
  }

  /** Characters that stand for all others: two states can read the same text when one of these fits both. */
  function characterSets(src, flags) {
    const sample = new Set('\u00a0\u00e9\u017f\u0416\u2028\u4e2d\ud83d');
    for (let c = 0; c < 128; c++) sample.add(String.fromCharCode(c));
    for (const c of src.split('')) sample.add(c);
    const chars = [...sample];
    const all = (1n << BigInt(chars.length)) - 1n;
    const known = new Map([[null, all]]);
    return (atom) => {
      if (!known.has(atom)) {
        let set = all;
        try {
          const re = new RegExp(`^(?:${atom})$`, flags);
          set = BigInt(`0b${chars.map((c) => (re.test(c) ? '1' : '0')).join('')}`);
        } catch (err) {
          if (!(err instanceof SyntaxError)) throw err;
        }
        known.set(atom, set || all); // none of the samples: it may be any other character
      }
      return known.get(atom);
    };
  }

  /** States with their character set and the states that may follow, each with the number of ways to get there (1 or 2). */
  function buildAutomaton(tree, setOf) {
    const sets = [];
    const follow = [];
    const add = (map, key, n) => map.set(key, Math.min(2, (map.get(key) || 0) + n));
    const EMPTY = () => ({ empty: 1, first: new Map(), last: new Map() });

    function link(a, b) {
      if (a.last.size * b.first.size > MAX_STEPS) throw new TooComplex();
      for (const [p, n] of a.last) for (const [q, k] of b.first) add(follow[p], q, n * k);
    }
    function concat(a, b) {
      link(a, b);
      const first = new Map(a.first);
      const last = new Map(b.last);
      if (a.empty) for (const [q, k] of b.first) add(first, q, k * a.empty);
      if (b.empty) for (const [p, k] of a.last) add(last, p, k * b.empty);
      return { empty: Math.min(2, a.empty * b.empty), first, last };
    }
    const optional = (a) => ({ ...a, empty: 1 });

    function build(node, copies) {
      if (node.t === 'char') {
        if (sets.length >= MAX_STATES) throw new TooComplex();
        const p = sets.push(setOf(node.src)) - 1;
        follow.push(new Map());
        return { empty: 0, first: new Map([[p, 1]]), last: new Map([[p, 1]]) };
      }
      if (node.t === 'seq') return node.items.reduce((acc, n) => concat(acc, build(n, copies)), EMPTY());
      if (node.t === 'alt') {
        const out = { empty: 0, first: new Map(), last: new Map() };
        for (const n of node.items) {
          const a = build(n, copies);
          out.empty = Math.min(2, out.empty + a.empty);
          for (const [q, k] of a.first) add(out.first, q, k);
          for (const [q, k] of a.last) add(out.last, q, k);
        }
        return out;
      }
      const { min, max } = node;
      if (max === 0) return EMPTY();
      const fixed = min === max && widthOf(node.node) >= 0;
      if (copies * max <= (fixed ? MAX_FIXED_COPIES : MAX_OPTIONAL_COPIES)) {
        let out = EMPTY(); // from the last copy to the first: x(x(x)?)?
        for (let k = max; k >= 1; k--) {
          out = concat(build(node.node, copies * max), out);
          if (k > min) out = optional(out);
        }
        return out;
      }
      const a = build(node.node, copies);
      link(a, a);
      return min === 0 ? optional(a) : a;
    }

    const whole = build(tree, 1);
    return { sets, follow, accepts: whole.last };
  }

  /** The group of states each state can go round with (Tarjan). */
  function loopGroups(follow) {
    const n = follow.length;
    const index = new Array(n).fill(-1);
    const low = new Array(n).fill(0);
    const group = new Array(n).fill(-1);
    const stack = [];
    let next = 0;
    let groups = 0;
    const visit = (v) => {
      index[v] = low[v] = next++;
      stack.push(v);
      for (const w of follow[v].keys()) {
        if (index[w] === -1) { visit(w); low[v] = Math.min(low[v], low[w]); } else if (group[w] === -1) low[v] = Math.min(low[v], index[w]);
      }
      if (low[v] !== index[v]) return;
      let w;
      do { w = stack.pop(); group[w] = groups; } while (w !== v);
      groups++;
    };
    for (let v = 0; v < n; v++) if (index[v] === -1) visit(v);
    return Array.from({ length: groups }, (_, g) => group.flatMap((x, v) => (x === g ? [v] : [])));
  }

  /** True when two different paths inside the group read the same text and meet. */
  function groupIsAmbiguous(states, sets, follow, budget) {
    const inside = new Set(states);
    const next = new Map(states.map((p) => [p, [...follow[p]].filter(([q]) => inside.has(q))]));
    for (const list of next.values()) if (list.some(([, ways]) => ways > 1)) return true;
    const n = follow.length;
    const pair = (p, q) => (p < q ? p * n + q : q * n + p);
    const cameFrom = new Map(states.map((p) => [pair(p, p), []]));
    const queue = states.map((p) => [p, p]);
    for (let k = 0; k < queue.length; k++) {
      const [p, q] = queue[k];
      for (const [r] of next.get(p)) {
        for (const [s] of next.get(q)) {
          if (++budget.steps > MAX_STEPS) throw new TooComplex();
          if ((sets[r] & sets[s]) === 0n) continue;
          const key = pair(r, s);
          if (!cameFrom.has(key)) { cameFrom.set(key, []); queue.push([r, s]); }
          cameFrom.get(key).push(pair(p, q));
        }
      }
    }
    // Every pair listed was reached from a single state: is there one of two states that leads back to a single one?
    const seen = new Set(states.map((p) => pair(p, p)));
    const back = [...seen];
    while (back.length) {
      for (const key of cameFrom.get(back.pop())) {
        if (seen.has(key)) continue;
        return true; // all single states are in `seen` from the start, so this is a pair of two
      }
    }
    return false;
  }

  /** True when matching the pattern could take exponential time. Unsure counts as true. */
  function isAmbiguous(src, flags) {
    if (src.length > MAX_PATTERN) return true;
    if (!/[*+{]/.test(src)) return false;
    try {
      const { trees, asserts } = parsePattern(src);
      const setOf = characterSets(src, flags.replace(/[gym]/g, ''));
      const budget = { steps: 0 };
      return trees.some((tree) => {
        const { sets, follow, accepts } = buildAutomaton(tree, setOf);
        return loopGroups(follow).some((states) => {
          // Where the match may end at any point of the loop nothing can fail after it, so no other path is tried.
          if (!asserts && states.every((p) => accepts.has(p))) return false;
          return groupIsAmbiguous(states, sets, follow, budget);
        });
      });
    } catch (err) {
      if (err instanceof TooComplex) return true;
      throw err;
    }
  }

  // --------------------------------------------------------- find and replace

  /** The pattern for a search, or null for an empty one. Throws FindError ('syntax' or 'slow'). */
  function compile(query, { regex = false, matchCase = false } = {}) {
    if (!query) return null;
    const flags = `${matchCase ? '' : 'i'}${regex ? 'm' : ''}g`;
    if (!regex) return new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), flags);
    let re;
    try { re = new RegExp(query, flags); } catch (err) {
      if (err instanceof SyntaxError) throw new FindError('syntax');
      throw err;
    }
    if (isAmbiguous(query, flags)) throw new FindError('slow');
    return re;
  }

  const inPair = (text, i) => i > 0 && i < text.length && (text.charCodeAt(i) & 0xfc00) === 0xdc00 && (text.charCodeAt(i - 1) & 0xfc00) === 0xd800;

  /** Every match in order, also the empty ones (^ or a*), but none in the middle of a character. */
  function* eachMatch(text, re) {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(text)) !== null) {
      const at = re.lastIndex;
      if (m[0] !== '' || !inPair(text, m.index)) yield m;
      re.lastIndex = m[0] === '' ? at + 1 : at;
    }
  }

  function findMatches(text, re, limit = MAX_MATCHES) {
    const matches = [];
    for (const m of eachMatch(text, re)) {
      if (matches.length >= limit) return { matches, capped: true };
      matches.push([m.index, m.index + m[0].length]);
    }
    return { matches, capped: false };
  }

  /** The match to go to from the selection [start, end); `idx` is the match that is selected now, or -1. */
  function step(matches, idx, start, end, dir) {
    const n = matches.length;
    if (!n) return -1;
    if (idx >= 0) return (idx + dir + n) % n;
    if (dir > 0) return Math.max(0, matches.findIndex(([a]) => a >= end));
    for (let k = n - 1; k >= 0; k--) if (matches[k][1] <= start) return k;
    return n - 1;
  }

  /** The replacement for one match, with the $ patterns of String.replace. Stops with FindError over `max` characters. */
  function expand(template, m, text, max) {
    let out = '';
    let last = 0;
    const put = (s) => {
      out += s;
      if (out.length > max) throw new FindError('length');
    };
    for (const t of template.matchAll(/\$(?:([$&`'])|(\d\d?)|<([^>]*)>)/g)) {
      let value = t[0];
      if (t[1] === '$') value = '$';
      else if (t[1] === '&') value = m[0];
      else if (t[1] === '`') value = text.slice(0, m.index);
      else if (t[1] === "'") value = text.slice(m.index + m[0].length);
      else if (t[2]) {
        const two = Number(t[2]);
        const one = Number(t[2][0]);
        if (two >= 1 && two < m.length) value = m[two] ?? '';
        else if (t[2].length === 2 && one >= 1 && one < m.length) value = (m[one] ?? '') + t[2][1];
      } else if (m.groups) value = m.groups[t[3]] ?? '';
      put(template.slice(last, t.index));
      put(value);
      last = t.index + t[0].length;
    }
    put(template.slice(last));
    return out;
  }

  /** The replacement for the match that starts at `start`, or null when none does. The whole text counts: foo(?=bar). */
  function replaceAt(text, re, template, start, regex, max = Infinity) {
    const at = new RegExp(re.source, `${re.flags.replace('g', '')}y`);
    at.lastIndex = start;
    const m = at.exec(text);
    if (!m) return null;
    return regex ? expand(template, m, text, max) : template;
  }

  /** Replaces every match: { text, count }. Throws FindError('length') when the result is over `max` characters. */
  function replaceAll(text, re, template, regex, max) {
    const parts = [];
    let size = 0;
    let last = 0;
    let count = 0;
    for (const m of eachMatch(text, re)) {
      const kept = text.slice(last, m.index);
      const put = regex ? expand(template, m, text, max) : template;
      size += kept.length + put.length;
      if (size > max) throw new FindError('length');
      parts.push(kept, put);
      last = m.index + m[0].length;
      count++;
    }
    if (size + text.length - last > max) throw new FindError('length');
    parts.push(text.slice(last));
    return { text: parts.join(''), count };
  }

  return { compile, findMatches, step, replaceAt, replaceAll, FindError, MAX_MATCHES };
});
