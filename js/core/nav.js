/*
 * Pure navigation helpers: [[wiki-link]] autocomplete trigger detection,
 * candidate ranking, safe replacement calculation, and bounded session-only
 * Back/Forward note history. Zero DOM, zero storage.
 */
(function (root, factory) {
  'use strict';
  const deps = typeof module === 'object' && module.exports
    ? { text: require('./texttools.js') }
    : { text: root.NP && root.NP.text };
  const mod = factory(deps);
  if (typeof module === 'object' && module.exports) module.exports = mod;
  else (root.NP = root.NP || {}).nav = mod;
})(typeof self !== 'undefined' ? self : this, function (deps) {
  'use strict';

  const T = deps && deps.text ? deps.text : null;

  const LIMITS = Object.freeze({
    query: 80,
    title: 200,
    limit: 50,
    defaultLimit: 8,
    historyMax: 500,
    defaultHistoryMax: 100,
  });

  // Forbidden characters inside a [[wiki-link]] target (matches markdown.js INLINE.wiki plus control/line chars).
  const BAD_TITLE_CH = /[\[\]|\n\r\u2028\u2029\u0000-\u001f\u007f]/;

  function fallbackFuzzyScore(query, text) {
    const q = query.toLowerCase().trim();
    if (!q) return 0;
    const t = text.toLowerCase().slice(0, 300);
    const idx = t.indexOf(q);
    if (idx >= 0) return 1000 - idx * 2 + (idx === 0 ? 200 : 0) - (t.length - q.length) * 0.1;
    let score = 0;
    let ti = 0;
    let streak = 0;
    for (const ch of q) {
      if (ch === ' ') continue;
      const found = t.indexOf(ch, ti);
      if (found < 0) return -1;
      streak = found === ti ? streak + 1 : 0;
      score += 10 + streak * 5 - Math.min(found - ti, 10);
      if (found === 0 || /[\s\-_/]/.test(t[found - 1])) score += 8;
      ti = found + 1;
    }
    return score;
  }

  const scoreText = (q, text) => (T && typeof T.fuzzyScore === 'function'
    ? T.fuzzyScore(q, text)
    : fallbackFuzzyScore(q, text));

  /** True when `title` can form a valid `[[title]]` link in markdown.js. */
  function isValidWikiTitle(title) {
    if (typeof title !== 'string') return false;
    if (BAD_TITLE_CH.test(title)) return false;
    const trimmed = title.trim();
    return trimmed.length > 0 && trimmed.length <= LIMITS.title;
  }

  /**
   * Detects an active `[[query` trigger immediately before `caret` on the same line.
   * `opts` may be a boolean (`mathEnabled`) or `{ math, inCode, inMath }`.
   * Returns `{ start, end, query, hasClosing }` or `null`.
   */
  function wikiTrigger(text, caret, opts) {
    if (typeof text !== 'string' || !Number.isSafeInteger(caret) || caret < 2 || caret > text.length) return null;

    let math = true;
    let inCodeOpt = null;
    let inMathOpt = null;
    if (typeof opts === 'boolean') {
      math = opts;
    } else if (opts && typeof opts === 'object') {
      if (typeof opts.inCode === 'boolean') inCodeOpt = opts.inCode;
      if (typeof opts.inMath === 'boolean') inMathOpt = opts.inMath;
      if (opts.math === false) math = false;
    }

    const floor = Math.max(0, caret - LIMITS.query - 2);
    for (let i = caret - 1; i >= floor; i -= 1) {
      const ch = text[i];
      if (ch === '\n' || ch === '\r' || ch === '\u2028' || ch === '\u2029' || ch === ']' || ch === '|') return null;
      if (ch === '[') {
        if (i === 0 || text[i - 1] !== '[') return null;
        const start = i - 1;
        const queryLen = caret - (start + 2);
        if (queryLen > LIMITS.query) return null;
        if (start > 0 && text[start - 1] === '[') return null; // ignore [[[
        let slashes = 0;
        while (start - 1 - slashes >= 0 && text[start - 1 - slashes] === '\\') slashes += 1;
        if (slashes % 2 === 1) return null; // escaped \[[

        const inCode = inCodeOpt !== null
          ? inCodeOpt
          : (T && typeof T.inCodeAt === 'function' ? T.inCodeAt(text, caret) || T.inCodeAt(text, start) : false);
        if (inCode) return null;

        const inMath = inMathOpt !== null
          ? inMathOpt
          : (math && T && typeof T.inMathAt === 'function' ? T.inMathAt(text, caret) || T.inMathAt(text, start) : false);
        if (inMath) return null;

        const hasClosing = text.slice(caret, caret + 2) === ']]';
        return {
          start,
          end: hasClosing ? caret + 2 : caret,
          query: text.slice(start + 2, caret),
          hasClosing,
        };
      }
    }
    return null;
  }

  /**
   * Filters and ranks readable notes for `[[query` autocomplete.
   * Always skips locked notes, the active note, and titles that cannot form a valid wiki-link.
   */
  function rankWikiCandidates(entries, query, activeId, limit = LIMITS.defaultLimit) {
    if (!Array.isArray(entries)) return [];
    const q = typeof query === 'string' ? query.trim() : '';
    const skipId = typeof activeId === 'string' && activeId.length > 0 ? activeId : null;
    const max = Number.isInteger(limit) && limit > 0
      ? Math.min(limit, LIMITS.limit)
      : LIMITS.defaultLimit;

    const valid = [];
    for (let i = 0; i < entries.length; i += 1) {
      const e = entries[i];
      if (!e || typeof e !== 'object') continue;
      if (e.locked === true) continue;
      if (typeof e.id !== 'string' || !e.id) continue;
      if (skipId !== null && e.id === skipId) continue;
      if (!isValidWikiTitle(e.title)) continue;
      const title = e.title.trim();
      const folder = typeof e.folder === 'string' ? e.folder : '';
      if (!q) {
        valid.push({ id: e.id, title, folder });
        if (valid.length >= max) break;
      } else {
        const score = scoreText(q, title);
        if (score >= 0) valid.push({ id: e.id, title, folder, score });
      }
    }

    if (!q) return valid;
    valid.sort((a, b) => b.score - a.score);
    return valid.slice(0, max).map(({ id, title, folder }) => ({ id, title, folder }));
  }

  /**
   * Builds the editor replacement for accepting `title` at `trigger`.
   * Absorbs trailing `]]` when `trigger.hasClosing` is true (already reflected in `trigger.end`).
   * Returns `{ start, end, text, caret }` or `null`.
   */
  function wikiReplacement(trigger, title) {
    if (!trigger || typeof trigger !== 'object') return null;
    const { start, end } = trigger;
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || end < start) return null;
    if (!isValidWikiTitle(title)) return null;
    const clean = title.trim();
    const text = `[[${clean}]]`;
    return {
      start,
      end,
      text,
      caret: start + text.length,
    };
  }

  /**
   * Bounded session-only Back/Forward note navigation stack.
   * Never persisted; callers clear it on lock and wipe.
   */
  function createHistory(max = LIMITS.defaultHistoryMax) {
    const cap = Number.isInteger(max) && max > 0
      ? Math.min(max, LIMITS.historyMax)
      : LIMITS.defaultHistoryMax;
    let stack = [];
    let idx = -1;

    const validId = (id) => typeof id === 'string' && id.length > 0;
    const exists = (fn, id) => (typeof fn === 'function' ? fn(id) === true : true);

    function current() {
      return idx >= 0 && idx < stack.length ? stack[idx] : null;
    }

    function push(id) {
      if (!validId(id)) return false;
      if (idx >= 0 && stack[idx] === id) return false;
      stack = stack.slice(0, idx + 1);
      stack.push(id);
      if (stack.length > cap) stack = stack.slice(stack.length - cap);
      idx = stack.length - 1;
      return true;
    }

    function canBack(existsFn) {
      for (let i = idx - 1; i >= 0; i -= 1) {
        if (exists(existsFn, stack[i])) return true;
      }
      return false;
    }

    function canForward(existsFn) {
      for (let i = idx + 1; i < stack.length; i += 1) {
        if (exists(existsFn, stack[i])) return true;
      }
      return false;
    }

    function back(existsFn) {
      for (let i = idx - 1; i >= 0; i -= 1) {
        if (exists(existsFn, stack[i])) {
          idx = i;
          return stack[idx];
        }
      }
      return null;
    }

    function forward(existsFn) {
      for (let i = idx + 1; i < stack.length; i += 1) {
        if (exists(existsFn, stack[i])) {
          idx = i;
          return stack[idx];
        }
      }
      return null;
    }

    function remove(id) {
      if (!validId(id) || stack.length === 0) return;
      const next = [];
      let nextIdx = -1;
      for (let i = 0; i < stack.length; i += 1) {
        const item = stack[i];
        if (item === id) continue;
        if (next.length === 0 || next[next.length - 1] !== item) next.push(item);
        if (i <= idx) nextIdx = next.length - 1;
      }
      if (next.length > 0 && nextIdx < 0) nextIdx = 0;
      stack = next;
      idx = nextIdx;
    }

    function clear() {
      stack = [];
      idx = -1;
    }

    return { push, back, forward, canBack, canForward, remove, clear, current };
  }

  return {
    LIMITS,
    isValidWikiTitle,
    wikiTrigger,
    rankWikiCandidates,
    wikiReplacement,
    createHistory,
  };
});
