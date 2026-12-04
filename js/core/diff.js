/*
 * Bounded line-based Myers diff with inline word-level highlighting and hunk grouping.
 * Pure logic, zero DOM, zero external dependencies, deterministic fallback on huge inputs.
 */
(function (root, factory) {
  'use strict';
  const mod = factory();
  if (typeof module === 'object' && module.exports) module.exports = mod;
  else (root.NP = root.NP || {}).diff = mod;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const LIMITS = Object.freeze({
    maxLines: 20000,
    maxD: 2500,
    inlineLine: 1000,
    context: 3,
    maxRenderRows: 5000,
  });

  const TRUNC_SLICE = 1000;
  const MAX_INLINE_PAIRS = 2000;
  const MAX_INLINE_CELLS = 40000;

  function splitLines(text) {
    if (typeof text !== 'string' || text.length === 0) return [];
    const normalized = text.indexOf('\r') === -1 ? text : text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    return normalized.split('\n');
  }

  /**
   * Myers O(ND) shortest edit script over arrays `a` (len N) and `b` (len M), bounded by `maxD`.
   * Returns an array of ops `{ kind: 'same'|'del'|'add', aIdx, bIdx }` or `null` if edit distance > `maxD`.
   */
  function myers(a, b, maxD) {
    const N = a.length;
    const M = b.length;
    const limit = Math.min(N + M, maxD);
    const offset = limit + 1;
    const v = new Int32Array(2 * limit + 3);
    const trace = [];

    for (let d = 0; d <= limit; d += 1) {
      for (let k = -d; k <= d; k += 2) {
        let x;
        if (k === -d || (k !== d && v[offset + k - 1] < v[offset + k + 1])) {
          x = v[offset + k + 1];
        } else {
          x = v[offset + k - 1] + 1;
        }
        let y = x - k;
        while (x < N && y < M && a[x] === b[y]) {
          x += 1;
          y += 1;
        }
        v[offset + k] = x;
        if (x >= N && y >= M) {
          trace.push(v.slice(offset - d, offset + d + 1));
          return backtrack(trace, N, M);
        }
      }
      trace.push(v.slice(offset - d, offset + d + 1));
    }
    return null;
  }

  function backtrack(trace, N, M) {
    const ops = [];
    let x = N;
    let y = M;

    for (let d = trace.length - 1; d >= 1; d -= 1) {
      const prev = trace[d - 1];
      const prevOffset = d - 1;
      const k = x - y;
      let prevK;
      if (k === -d || (k !== d && prev[k - 1 + prevOffset] < prev[k + 1 + prevOffset])) {
        prevK = k + 1;
      } else {
        prevK = k - 1;
      }
      const prevX = prev[prevK + prevOffset];
      const prevY = prevX - prevK;

      while (x > prevX && y > prevY) {
        ops.push({ kind: 'same', aIdx: x - 1, bIdx: y - 1 });
        x -= 1;
        y -= 1;
      }

      if (prevK === k + 1) {
        ops.push({ kind: 'add', aIdx: -1, bIdx: prevY });
      } else {
        ops.push({ kind: 'del', aIdx: prevX, bIdx: -1 });
      }
      x = prevX;
      y = prevY;
    }

    while (x > 0 && y > 0) {
      ops.push({ kind: 'same', aIdx: x - 1, bIdx: y - 1 });
      x -= 1;
      y -= 1;
    }

    ops.reverse();
    return ops;
  }

  function isWordCode(code) {
    return (code >= 48 && code <= 57) // 0-9
      || (code >= 65 && code <= 90)   // A-Z
      || (code >= 97 && code <= 122)  // a-z
      || code === 95                  // _
      || code >= 0x80;
  }

  /** Linear O(L) tokenizer: word runs, whitespace runs, single punctuation characters. Zero regex. */
  function tokenizeInline(line) {
    const tokens = [];
    const len = line.length;
    let i = 0;
    while (i < len) {
      const code = line.charCodeAt(i);
      if (code === 32 || code === 9) {
        const start = i;
        while (i < len && (line.charCodeAt(i) === 32 || line.charCodeAt(i) === 9)) i += 1;
        tokens.push(line.slice(start, i));
      } else if (isWordCode(code)) {
        const start = i;
        while (i < len && isWordCode(line.charCodeAt(i))) i += 1;
        tokens.push(line.slice(start, i));
      } else {
        tokens.push(line[i]);
        i += 1;
      }
    }
    return tokens;
  }

  function mergeParts(tokens, changedFlags) {
    const parts = [];
    for (let i = 0; i < tokens.length; i += 1) {
      const text = tokens[i];
      if (!text) continue;
      const changed = !!changedFlags[i];
      const last = parts[parts.length - 1];
      if (last && last.changed === changed) last.text += text;
      else parts.push({ text, changed });
    }
    return parts;
  }

  /** Computes inline `{ text, changed }` segments for a paired `del` and `add` line. */
  function diffInline(oldLine, newLine) {
    const aTok = tokenizeInline(oldLine);
    const bTok = tokenizeInline(newLine);
    const aLen = aTok.length;
    const bLen = bTok.length;

    let prefix = 0;
    while (prefix < aLen && prefix < bLen && aTok[prefix] === bTok[prefix]) prefix += 1;

    let suffix = 0;
    const remA = aLen - prefix;
    const remB = bLen - prefix;
    while (suffix < remA && suffix < remB && aTok[aLen - 1 - suffix] === bTok[bLen - 1 - suffix]) suffix += 1;

    const aChanged = new Uint8Array(aLen);
    const bChanged = new Uint8Array(bLen);

    const midAStart = prefix;
    const midALen = aLen - prefix - suffix;
    const midBStart = prefix;
    const midBLen = bLen - prefix - suffix;

    if (midALen > 0 && midBLen > 0 && midALen * midBLen <= MAX_INLINE_CELLS) {
      // Standard bottom-up LCS DP on the trimmed middle tokens.
      const cols = midBLen + 1;
      const dp = new Uint16Array((midALen + 1) * cols);
      for (let i = midALen - 1; i >= 0; i -= 1) {
        const tokA = aTok[midAStart + i];
        const rowOff = i * cols;
        const nextOff = (i + 1) * cols;
        for (let j = midBLen - 1; j >= 0; j -= 1) {
          if (tokA === bTok[midBStart + j]) {
            dp[rowOff + j] = dp[nextOff + j + 1] + 1;
          } else {
            const down = dp[nextOff + j];
            const right = dp[rowOff + j + 1];
            dp[rowOff + j] = down >= right ? down : right;
          }
        }
      }
      let i = 0;
      let j = 0;
      while (i < midALen && j < midBLen) {
        if (aTok[midAStart + i] === bTok[midBStart + j]) {
          i += 1;
          j += 1;
        } else if (dp[(i + 1) * cols + j] >= dp[i * cols + j + 1]) {
          aChanged[midAStart + i] = 1;
          i += 1;
        } else {
          bChanged[midBStart + j] = 1;
          j += 1;
        }
      }
      while (i < midALen) { aChanged[midAStart + i] = 1; i += 1; }
      while (j < midBLen) { bChanged[midBStart + j] = 1; j += 1; }
    } else {
      for (let i = 0; i < midALen; i += 1) aChanged[midAStart + i] = 1;
      for (let j = 0; j < midBLen; j += 1) bChanged[midBStart + j] = 1;
    }

    return {
      delParts: mergeParts(aTok, aChanged),
      addParts: mergeParts(bTok, bChanged),
    };
  }

  function applyInlineHighlights(rows, inlineLine) {
    if (inlineLine <= 0) return;
    let totalPairs = 0;
    let i = 0;
    while (i < rows.length && totalPairs < MAX_INLINE_PAIRS) {
      if (rows[i].kind !== 'del') { i += 1; continue; }
      const dStart = i;
      while (i < rows.length && rows[i].kind === 'del') i += 1;
      const dEnd = i;
      const aStart = i;
      while (i < rows.length && rows[i].kind === 'add') i += 1;
      const aEnd = i;

      const pairs = Math.min(dEnd - dStart, aEnd - aStart);
      for (let k = 0; k < pairs && totalPairs < MAX_INLINE_PAIRS; k += 1) {
        const delRow = rows[dStart + k];
        const addRow = rows[aStart + k];
        if (!delRow.text || !addRow.text) continue;
        if (delRow.text.length > inlineLine || addRow.text.length > inlineLine) continue;
        const { delParts, addParts } = diffInline(delRow.text, addRow.text);
        delRow.parts = delParts;
        addRow.parts = addParts;
        totalPairs += 1;
      }
    }
  }

  function buildHunks(rows, context, preSkipped = 0, sufSkipped = 0) {
    const ranges = [];
    for (let i = 0; i < rows.length; i += 1) {
      if (rows[i].kind === 'same') continue;
      const start = Math.max(0, i - context);
      const end = Math.min(rows.length - 1, i + context);
      const last = ranges[ranges.length - 1];
      if (last && start <= last.end + 1) {
        if (end > last.end) last.end = end;
      } else {
        ranges.push({ start, end });
      }
    }
    if (ranges.length === 0) return [];

    const hunks = [];
    let cursor = 0;
    for (let idx = 0; idx < ranges.length; idx += 1) {
      const r = ranges[idx];
      const gap = (idx === 0 ? preSkipped : 0) + (r.start - cursor);
      if (gap > 0) hunks.push({ kind: 'skip', count: gap });
      for (let i = r.start; i <= r.end; i += 1) hunks.push(rows[i]);
      cursor = r.end + 1;
    }
    const tailGap = (rows.length - cursor) + sufSkipped;
    if (tailGap > 0) hunks.push({ kind: 'skip', count: tailGap });
    return hunks;
  }

  function diffLines(oldText, newText, opts = {}) {
    const o = opts !== null && typeof opts === 'object' ? opts : {};
    const context = Number.isInteger(o.context) && o.context >= 0 ? Math.min(o.context, 100) : LIMITS.context;
    const maxLines = Number.isInteger(o.maxLines) && o.maxLines > 0 ? Math.min(o.maxLines, LIMITS.maxLines) : LIMITS.maxLines;
    const maxD = Number.isInteger(o.maxD) && o.maxD > 0 ? Math.min(o.maxD, LIMITS.maxD) : LIMITS.maxD;
    const inlineLine = Number.isInteger(o.inlineLine) && o.inlineLine >= 0 ? Math.min(o.inlineLine, LIMITS.inlineLine) : LIMITS.inlineLine;

    const a = splitLines(oldText);
    const b = splitLines(newText);

    // O(N) fast path: trim common prefix and common suffix first.
    let prefix = 0;
    while (prefix < a.length && prefix < b.length && a[prefix] === b[prefix]) prefix += 1;

    let suffix = 0;
    const remA = a.length - prefix;
    const remB = b.length - prefix;
    while (suffix < remA && suffix < remB && a[a.length - 1 - suffix] === b[b.length - 1 - suffix]) suffix += 1;

    const midAStart = prefix;
    const midALen = a.length - prefix - suffix;
    const midBStart = prefix;
    const midBLen = b.length - prefix - suffix;

    // Identical fast path.
    if (midALen === 0 && midBLen === 0) {
      const cap = a.length > maxLines;
      const rowCount = cap ? Math.min(a.length, LIMITS.maxRenderRows) : a.length;
      const rows = new Array(rowCount);
      for (let i = 0; i < rowCount; i += 1) {
        rows[i] = { kind: 'same', oldLine: i + 1, newLine: i + 1, text: a[i], parts: null };
      }
      return {
        rows,
        hunks: [],
        stats: {
          added: 0,
          removed: 0,
          unchanged: a.length,
          identical: true,
          truncated: false,
        },
      };
    }

    let midOps = null;
    let truncated = false;

    if (midALen === 0 && midBLen <= maxLines) {
      midOps = new Array(midBLen);
      for (let j = 0; j < midBLen; j += 1) midOps[j] = { kind: 'add', aIdx: -1, bIdx: j };
    } else if (midBLen === 0 && midALen <= maxLines) {
      midOps = new Array(midALen);
      for (let i = 0; i < midALen; i += 1) midOps[i] = { kind: 'del', aIdx: i, bIdx: -1 };
    } else if (midALen + midBLen <= maxLines) {
      const midA = a.slice(midAStart, midAStart + midALen);
      const midB = b.slice(midBStart, midBStart + midBLen);
      midOps = myers(midA, midB, maxD);
      if (midOps === null) truncated = true;
    } else {
      truncated = true;
    }

    const rows = [];
    let added = 0;
    let removed = 0;
    let unchanged = prefix + suffix;
    const preStart = prefix > maxLines ? Math.max(0, prefix - context) : 0;
    const sufCount = suffix > maxLines ? Math.min(suffix, context) : suffix;
    const outerTrimmed = preStart > 0 || sufCount < suffix;

    if (!truncated) {
      for (let i = preStart; i < prefix; i += 1) {
        rows.push({ kind: 'same', oldLine: i + 1, newLine: i + 1, text: a[i], parts: null });
      }
      for (let k = 0; k < midOps.length; k += 1) {
        const op = midOps[k];
        if (op.kind === 'same') {
          unchanged += 1;
          rows.push({
            kind: 'same',
            oldLine: midAStart + op.aIdx + 1,
            newLine: midBStart + op.bIdx + 1,
            text: a[midAStart + op.aIdx],
            parts: null,
          });
        } else if (op.kind === 'del') {
          removed += 1;
          rows.push({
            kind: 'del',
            oldLine: midAStart + op.aIdx + 1,
            newLine: null,
            text: a[midAStart + op.aIdx],
            parts: null,
          });
        } else {
          added += 1;
          rows.push({
            kind: 'add',
            oldLine: null,
            newLine: midBStart + op.bIdx + 1,
            text: b[midBStart + op.bIdx],
            parts: null,
          });
        }
      }
      for (let j = 0; j < sufCount; j += 1) {
        const aIdx = a.length - suffix + j;
        const bIdx = b.length - suffix + j;
        rows.push({ kind: 'same', oldLine: aIdx + 1, newLine: bIdx + 1, text: a[aIdx], parts: null });
      }
      applyInlineHighlights(rows, inlineLine);
    } else {
      // Deterministic bounded fallback: common prefix + bounded del/add slice + common suffix.
      added = midBLen;
      removed = midALen;
      for (let i = preStart; i < prefix; i += 1) {
        rows.push({ kind: 'same', oldLine: i + 1, newLine: i + 1, text: a[i], parts: null });
      }
      const delCap = Math.min(midALen, TRUNC_SLICE);
      for (let i = 0; i < delCap; i += 1) {
        rows.push({ kind: 'del', oldLine: midAStart + i + 1, newLine: null, text: a[midAStart + i], parts: null });
      }
      const addCap = Math.min(midBLen, TRUNC_SLICE);
      for (let j = 0; j < addCap; j += 1) {
        rows.push({ kind: 'add', oldLine: null, newLine: midBStart + j + 1, text: b[midBStart + j], parts: null });
      }
      for (let j = 0; j < sufCount; j += 1) {
        const aIdx = a.length - suffix + j;
        const bIdx = b.length - suffix + j;
        rows.push({ kind: 'same', oldLine: aIdx + 1, newLine: bIdx + 1, text: a[aIdx], parts: null });
      }
    }

    const hunks = buildHunks(rows, context, preStart, suffix - sufCount);

    return {
      rows,
      hunks,
      stats: {
        added,
        removed,
        unchanged,
        identical: false,
        truncated: truncated || outerTrimmed,
      },
    };
  }

  return { LIMITS, diffLines };
});
