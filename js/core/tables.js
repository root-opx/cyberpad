/*
 * Pure Markdown pipe-table utilities and RFC 4180 CSV/TSV conversion.
 * Zero DOM dependencies, bounded inputs and linear-time line scanning.
 */
(function (root, factory) {
  'use strict';
  const mod = factory();
  if (typeof module === 'object' && module.exports) module.exports = mod;
  else (root.NP = root.NP || {}).tables = mod;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const LIMITS = Object.freeze({
    maxCols: 50,
    maxRows: 2000,
    maxInput: 500000,
    maxOutput: 1000000,
  });

  const isSpace = (c) => c === ' ' || c === '\t' || c === '\r';

  /** Count Unicode code points without allocating a character array. */
  function codePointLength(s) {
    let count = 0;
    for (let i = 0; i < s.length; i++) {
      const hi = s.charCodeAt(i);
      if (hi >= 0xD800 && hi <= 0xDBFF && i + 1 < s.length) {
        const lo = s.charCodeAt(i + 1);
        if (lo >= 0xDC00 && lo <= 0xDFFF) i++;
      }
      count++;
    }
    return count;
  }

  /**
   * Finds offsets of unescaped `|` characters outside inline backtick code spans in `line`.
   * Runs in O(n) time even on adversarial backtick sequences by pre-indexing backtick runs.
   */
  function findPipeOffsets(line) {
    const pipes = [];
    const n = line.length;
    if (!line.includes('`')) {
      for (let i = 0; i < n; i++) {
        const ch = line[i];
        if (ch === '\\' && i + 1 < n) { i++; continue; }
        if (ch === '|') pipes.push(i);
      }
      return pipes;
    }

    // Index all backtick runs once so matching any opener takes amortized O(1).
    const runs = [];
    const byLen = new Map();
    for (let i = 0; i < n;) {
      if (line[i] === '`') {
        const start = i;
        while (i < n && line[i] === '`') i++;
        const len = i - start;
        const idx = runs.length;
        runs.push({ start, len });
        let list = byLen.get(len);
        if (!list) { list = []; byLen.set(len, list); }
        list.push(idx);
      } else {
        i++;
      }
    }
    const ptr = new Map();

    let i = 0;
    while (i < n) {
      const ch = line[i];
      if (ch === '\\' && i + 1 < n) { i += 2; continue; }
      if (ch === '`') {
        const start = i;
        while (i < n && line[i] === '`') i++;
        const len = i - start;
        const list = byLen.get(len);
        if (!list) continue;
        let p = ptr.get(len) || 0;
        while (p < list.length && runs[list[p]].start <= start) p++;
        ptr.set(len, p);
        if (p < list.length) {
          const close = runs[list[p]];
          ptr.set(len, p + 1);
          i = close.start + close.len;
        }
        continue;
      }
      if (ch === '|') pipes.push(i);
      i++;
    }
    return pipes;
  }

  /**
   * Splits a Markdown pipe table row into trimmed cells, keeping pipes inside inline
   * backtick code spans and escaped `\|` intact. Strips outer leading/trailing `|`.
   */
  function splitRowCells(line) {
    if (typeof line !== 'string') return [];
    const s = line.trim();
    if (!s) return [];
    const pipes = findPipeOffsets(s);
    let start = 0;
    let end = s.length;
    let firstPipe = 0;
    let lastPipe = pipes.length;

    if (firstPipe < lastPipe && pipes[firstPipe] === 0) {
      start = 1;
      firstPipe++;
    }
    if (firstPipe < lastPipe && pipes[lastPipe - 1] === s.length - 1) {
      end = s.length - 1;
      lastPipe--;
    }

    const cells = [];
    let segStart = start;
    for (let k = firstPipe; k < lastPipe; k++) {
      cells.push(s.slice(segStart, pipes[k]).trim());
      segStart = pipes[k] + 1;
    }
    if (segStart <= end) cells.push(s.slice(segStart, end).trim());
    return cells;
  }

  /**
   * True when `line` is a valid Markdown table alignment separator row (matching markdown.js).
   * Strictly O(n) character scan with zero backtracking regular expressions.
   */
  function isSeparatorLine(line) {
    if (typeof line !== 'string') return false;
    const n = line.length;
    let s = 0;
    let e = n;
    while (s < e && isSpace(line[s])) s++;
    while (e > s && isSpace(line[e - 1])) e--;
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
      while (i < e && isSpace(line[i])) i++;
      if (i < e && line[i] === ':') i++;
      let d = 0;
      while (i < e && line[i] === '-') { d++; i++; }
      if (d < 1) return false;
      if (i < e && line[i] === ':') i++;
      while (i < e && isSpace(line[i])) i++;
      if (i === e) return true;
      if (line[i] !== '|') return false;
      i++;
      if (i === e) return false;
    }
  }

  /**
   * Tracks fenced code blocks in place on line [ls, le), matching fence char (` or ~) and length (>= 3).
   */
  function scanFence(text, ls, le, state) {
    let p = ls;
    let spaces = 0;
    while (p < le && spaces < 3 && text[p] === ' ') { p++; spaces++; }
    if (p + 3 > le) return;
    const ch = text[p];
    if (ch !== '`' && ch !== '~') return;
    let q = p;
    while (q < le && text[q] === ch) q++;
    const len = q - p;
    if (len < 3) return;
    if (state.ch === '') {
      // Opening fence: for backticks, CommonMark forbids backticks in the info string.
      if (ch === '`') {
        for (let k = q; k < le; k++) if (text[k] === '`') return;
      }
      state.ch = ch;
      state.len = len;
    } else if (ch === state.ch && len >= state.len) {
      while (q < le && isSpace(text[q])) q++;
      if (q === le) {
        state.ch = '';
        state.len = 0;
      }
    }
  }

  function isFenceLine(text, ls, le) {
    let p = ls;
    let spaces = 0;
    while (p < le && spaces < 3 && text[p] === ' ') { p++; spaces++; }
    if (p + 3 > le) return false;
    const ch = text[p];
    if (ch !== '`' && ch !== '~') return false;
    let q = p;
    while (q < le && text[q] === ch) q++;
    if (q - p < 3) return false;
    if (ch === '`') {
      for (let k = q; k < le; k++) if (text[k] === '`') return false;
    }
    return true;
  }

  function lineTextAt(text, ls, le) {
    const end = le > ls && text[le - 1] === '\r' ? le - 1 : le;
    return text.slice(ls, end);
  }

  /**
   * Computes the 0-based column index of `caret` on `lineText` (starting at `lineStart`).
   */
  function colIndexAt(lineText, lineStart, caret, colCount) {
    const offset = Math.max(0, Math.min(lineText.length, caret - lineStart));
    let firstNonWs = 0;
    while (firstNonWs < lineText.length && isSpace(lineText[firstNonWs])) firstNonWs++;
    let lastNonWs = lineText.length - 1;
    while (lastNonWs >= firstNonWs && isSpace(lineText[lastNonWs])) lastNonWs--;

    const pipes = findPipeOffsets(lineText);
    let from = 0;
    let to = pipes.length;
    if (from < to && pipes[from] === firstNonWs) from++;
    if (from < to && pipes[to - 1] === lastNonWs) to--;

    let col = 0;
    for (let k = from; k < to; k++) {
      if (pipes[k] < offset) col++;
      else break;
    }
    return Math.max(0, Math.min(col, Math.max(0, colCount - 1)));
  }

  /**
   * Locates the contiguous Markdown pipe table containing `caret` by scanning lines in place
   * (zero full-note `.split('\n')`, skipping fenced code blocks).
   * Returns `{ start, end, lines, rowIndex, colIndex }` or `null`.
   */
  function findTableAt(text, caret) {
    if (typeof text !== 'string' || !Number.isSafeInteger(caret) || caret < 0 || caret > text.length) return null;

    // 1. Scan forward to the caret's line to determine fenced-code state without splitting `text`.
    const caretLineStart = caret === 0 ? 0 : text.lastIndexOf('\n', caret - 1) + 1;
    const caretNl = text.indexOf('\n', caretLineStart);
    const caretLineEnd = caretNl === -1 ? text.length : caretNl;

    const fence = { ch: '', len: 0 };
    let lastFenceLineEnd = 0;
    let ls = 0;
    while (ls < caretLineStart) {
      const nl = text.indexOf('\n', ls);
      const le = nl === -1 ? text.length : nl;
      const wasOpen = fence.ch !== '';
      scanFence(text, ls, le, fence);
      if (wasOpen || fence.ch !== '') lastFenceLineEnd = le + 1;
      ls = le + 1;
    }
    // Inside a fenced block or on a fence line itself: not a table.
    if (fence.ch !== '') return null;
    if (isFenceLine(text, caretLineStart, caretLineEnd)) return null;

    const caretLineText = lineTextAt(text, caretLineStart, caretLineEnd);
    if (!caretLineText.trim() || (!caretLineText.includes('|') && !isSeparatorLine(caretLineText))) return null;

    const maxScan = LIMITS.maxRows + 4;

    // 2. Walk backwards across contiguous table-candidate lines, stopping before any fence or blank/non-table line.
    const above = [];
    let pos = caretLineStart;
    while (pos > lastFenceLineEnd && above.length < maxScan) {
      const prevEnd = pos - 1; // points to the '\n'
      const prevStart = prevEnd === 0 ? 0 : text.lastIndexOf('\n', prevEnd - 1) + 1;
      if (prevStart < lastFenceLineEnd) break;
      const t = lineTextAt(text, prevStart, prevEnd);
      if (!t.trim() || (!t.includes('|') && !isSeparatorLine(t))) break;
      above.push({ start: prevStart, end: prevEnd, text: t });
      pos = prevStart;
    }
    above.reverse();

    // 3. Walk forwards independently across contiguous table-candidate lines, stopping before any fence or blank/non-table line.
    const below = [];
    let belowHitCap = false;
    let nextPos = caretNl === -1 ? text.length + 1 : caretNl + 1;
    while (nextPos <= text.length) {
      const nl = text.indexOf('\n', nextPos);
      const le = nl === -1 ? text.length : nl;
      if (isFenceLine(text, nextPos, le)) break;
      const t = lineTextAt(text, nextPos, le);
      if (!t.trim() || (!t.includes('|') && !isSeparatorLine(t))) break;
      if (below.length >= maxScan) { belowHitCap = true; break; }
      below.push({ start: nextPos, end: le, text: t });
      if (nl === -1) break;
      nextPos = nl + 1;
    }

    const cand = above.concat([{ start: caretLineStart, end: caretLineEnd, text: caretLineText }], below);
    const curIdx = above.length;

    // 4. Find the header + separator pair for the table containing curIdx.
    // If an earlier table ends before curIdx (e.g. separated by a `---` rule), continue scanning forward.
    let tableStartIdx = -1;
    let tableEndIdx = -1;
    let k = 0;
    while (k <= curIdx && k + 1 < cand.length) {
      if (cand[k].text.includes('|') && isSeparatorLine(cand[k + 1].text)) {
        let endIdx = k + 1;
        while (endIdx + 1 < cand.length && cand[endIdx + 1].text.includes('|')) {
          endIdx++;
        }
        if (curIdx >= k && curIdx <= endIdx) {
          tableStartIdx = k;
          tableEndIdx = endIdx;
          break;
        }
        k = endIdx + 1;
        continue;
      }
      k++;
    }
    if (tableStartIdx === -1) return null;
    if (belowHitCap && tableEndIdx === cand.length - 1) return null;

    const slice = cand.slice(tableStartIdx, tableEndIdx + 1);
    // Data rows (header + body, excluding separator) must not exceed LIMITS.maxRows.
    if (slice.length - 1 > LIMITS.maxRows) return null;

    let maxCols = 0;
    for (let r = 0; r < slice.length; r++) {
      const cells = splitRowCells(slice[r].text);
      if (cells.length > LIMITS.maxCols) return null;
      if (cells.length > maxCols) maxCols = cells.length;
    }
    if (maxCols < 1) return null;

    const rowIndex = curIdx - tableStartIdx;
    const colIndex = colIndexAt(slice[rowIndex].text, slice[rowIndex].start, caret, maxCols);
    const start = slice[0].start;
    const rawEnd = slice[slice.length - 1].end;
    const end = rawEnd > start && text[rawEnd - 1] === '\r' ? rawEnd - 1 : rawEnd;

    return {
      start,
      end,
      lines: slice.map((item) => item.text),
      rowIndex,
      colIndex,
    };
  }

  function parseAlignment(cell) {
    const left = cell.startsWith(':');
    const right = cell.endsWith(':');
    if (left && right) return 'center';
    if (left) return 'left';
    if (right) return 'right';
    return 'none';
  }

  function minWidthForAlign(align) {
    if (align === 'center') return 5; // :---:
    if (align === 'left' || align === 'right') return 4; // :--- or ---:
    return 3; // ---
  }

  function formatSeparatorCell(align, width) {
    if (align === 'center') return `:${'-'.repeat(Math.max(3, width - 2))}:`;
    if (align === 'left') return `:${'-'.repeat(Math.max(3, width - 1))}`;
    if (align === 'right') return `${'-'.repeat(Math.max(3, width - 1))}:`;
    return '-'.repeat(Math.max(3, width));
  }

  /** Parses validated table lines into `{ header, aligns, body, colCount }`, or `null`. */
  function parseTableLines(lines) {
    if (!Array.isArray(lines) || lines.length < 2) return null;
    if (lines.length - 1 > LIMITS.maxRows) return null;
    if (!lines[0].includes('|') || !isSeparatorLine(lines[1])) return null;

    const rawHeader = splitRowCells(lines[0]);
    const rawSep = splitRowCells(lines[1]);
    if (!rawHeader.length || !rawSep.length) return null;

    const rawBody = [];
    let maxSeen = Math.max(rawHeader.length, rawSep.length);
    for (let i = 2; i < lines.length; i++) {
      if (!lines[i].trim() || !lines[i].includes('|')) return null;
      const cells = splitRowCells(lines[i]);
      if (cells.length > maxSeen) maxSeen = cells.length;
      rawBody.push(cells);
    }

    if (maxSeen < 1 || maxSeen > LIMITS.maxCols) return null;
    const colCount = maxSeen;

    const norm = (row) => {
      const out = row.slice(0, colCount);
      while (out.length < colCount) out.push('');
      return out;
    };

    const header = norm(rawHeader);
    const aligns = [];
    for (let c = 0; c < colCount; c++) {
      aligns.push(c < rawSep.length ? parseAlignment(rawSep[c]) : 'none');
    }
    const body = rawBody.map(norm);
    return { header, aligns, body, colCount };
  }

  /**
   * Renders a parsed table `{ header, aligns, body }` into formatted lines and padded cell rows.
   * Returns `null` before allocating padded strings if the output would exceed `LIMITS.maxOutput`.
   */
  function renderTableModel(model, eolLen = 1) {
    const { header, aligns, body } = model;
    const colCount = header.length;
    const widths = [];
    let sumWidths = 0;
    let extraSurrogates = 0;
    for (let c = 0; c < colCount; c++) {
      const hdrLen = codePointLength(header[c]);
      extraSurrogates += header[c].length - hdrLen;
      let w = Math.max(minWidthForAlign(aligns[c]), hdrLen);
      for (let r = 0; r < body.length; r++) {
        const cell = body[r][c];
        const len = codePointLength(cell);
        extraSurrogates += cell.length - len;
        if (len > w) w = len;
      }
      widths.push(w);
      sumWidths += w;
    }

    const totalLines = body.length + 2;
    const totalOutLen = totalLines * (sumWidths + 3 * colCount + 1) + extraSurrogates + (totalLines - 1) * eolLen;
    if (totalOutLen > LIMITS.maxOutput) return null;

    const padRow = (cells) => {
      const padded = [];
      for (let c = 0; c < colCount; c++) {
        const cell = cells[c];
        const pad = Math.max(0, widths[c] - codePointLength(cell));
        padded.push(cell + ' '.repeat(pad));
      }
      return padded;
    };

    const paddedRows = [];
    const lines = [];

    const hdrPadded = padRow(header);
    paddedRows.push(hdrPadded);
    lines.push(`| ${hdrPadded.join(' | ')} |`);

    const sepCells = aligns.map((a, c) => formatSeparatorCell(a, widths[c]));
    paddedRows.push(sepCells);
    lines.push(`| ${sepCells.join(' | ')} |`);

    for (let r = 0; r < body.length; r++) {
      const rowPadded = padRow(body[r]);
      paddedRows.push(rowPadded);
      lines.push(`| ${rowPadded.join(' | ')} |`);
    }

    return { lines, paddedRows };
  }

  /** Computes the exact UTF-16 caret offset at the start of `(rowIndex, colIndex)` in rendered output. */
  function caretForCell(tableStart, lines, paddedRows, eol, rowIndex, colIndex) {
    const r = Math.max(0, Math.min(rowIndex, lines.length - 1));
    const row = paddedRows[r];
    const c = Math.max(0, Math.min(colIndex, row.length - 1));
    let pos = tableStart;
    for (let i = 0; i < r; i++) pos += lines[i].length + eol.length;
    pos += 2; // leading "| "
    for (let j = 0; j < c; j++) pos += row[j].length + 3; // cell + " | "
    return pos;
  }

  /**
   * Formats a Markdown pipe table block, normalizing ragged rows up to `LIMITS.maxCols`,
   * preserving column alignments, and padding by Unicode code-point width.
   */
  function formatTable(tableText) {
    if (typeof tableText !== 'string' || tableText.length > LIMITS.maxInput) return null;
    const eol = tableText.includes('\r\n') ? '\r\n' : '\n';
    const rawLines = tableText.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
    while (rawLines.length && !rawLines[0].trim()) rawLines.shift();
    while (rawLines.length && !rawLines[rawLines.length - 1].trim()) rawLines.pop();
    const model = parseTableLines(rawLines);
    if (!model) return null;
    const rendered = renderTableModel(model, eol.length);
    if (!rendered) return null;
    return rendered.lines.join(eol);
  }

  function detectEol(text, start, end) {
    const nl = text.indexOf('\n', start);
    if (nl !== -1 && nl < end && nl > start && text[nl - 1] === '\r') return '\r\n';
    return '\n';
  }

  function editTable(text, caret, mutator) {
    const found = findTableAt(text, caret);
    if (!found) return null;
    const model = parseTableLines(found.lines);
    if (!model) return null;
    const nextPos = mutator(model, found);
    if (!nextPos) return null;
    const eol = detectEol(text, found.start, found.end);
    const rendered = renderTableModel(model, eol.length);
    if (!rendered) return null;
    const { lines, paddedRows } = rendered;
    const outText = lines.join(eol);
    const nextCaret = caretForCell(found.start, lines, paddedRows, eol, nextPos.rowIndex, nextPos.colIndex);
    return { start: found.start, end: found.end, text: outText, caret: nextCaret };
  }

  function formatAt(text, caret) {
    return editTable(text, caret, (_model, found) => ({ rowIndex: found.rowIndex, colIndex: found.colIndex }));
  }

  function addRowBelow(text, caret) {
    return editTable(text, caret, (model, found) => {
      if (model.body.length + 1 >= LIMITS.maxRows) return null; // header (1) + body rows <= maxRows
      const empty = Array.from({ length: model.header.length }, () => '');
      const insertBodyIdx = found.rowIndex <= 1 ? 0 : found.rowIndex - 1;
      model.body.splice(insertBodyIdx, 0, empty);
      return { rowIndex: insertBodyIdx + 2, colIndex: 0 };
    });
  }

  function deleteRow(text, caret) {
    return editTable(text, caret, (model, found) => {
      if (found.rowIndex <= 1) return null; // never delete header or separator
      const bodyIdx = found.rowIndex - 2;
      if (bodyIdx < 0 || bodyIdx >= model.body.length) return null;
      model.body.splice(bodyIdx, 1);
      const nextRow = model.body.length === 0 ? 0 : Math.min(found.rowIndex, model.body.length + 1);
      return { rowIndex: nextRow, colIndex: Math.min(found.colIndex, model.header.length - 1) };
    });
  }

  function addColumnRight(text, caret) {
    return editTable(text, caret, (model, found) => {
      if (model.header.length >= LIMITS.maxCols) return null;
      const ins = Math.min(found.colIndex + 1, model.header.length);
      model.header.splice(ins, 0, '');
      model.aligns.splice(ins, 0, 'none');
      for (let r = 0; r < model.body.length; r++) model.body[r].splice(ins, 0, '');
      return { rowIndex: found.rowIndex, colIndex: ins };
    });
  }

  function deleteColumn(text, caret) {
    return editTable(text, caret, (model, found) => {
      if (model.header.length <= 1) return null; // never delete the last remaining column
      const col = Math.min(found.colIndex, model.header.length - 1);
      model.header.splice(col, 1);
      model.aligns.splice(col, 1);
      for (let r = 0; r < model.body.length; r++) model.body[r].splice(col, 1);
      return { rowIndex: found.rowIndex, colIndex: Math.min(col, model.header.length - 1) };
    });
  }

  // ---- RFC 4180 CSV / TSV parser -----------------------------------------

  const DELIMITERS = ['\t', ',', ';']; // the first one wins a tie
  const DETECT_CHARS = 8192;
  const DETECT_RECORDS = 20;

  /**
   * Finds the delimiter from the first records, ignoring quoted ones: first the sign that every record has the same
   * number of times, then the one the first record has most. Where there are semicolons, a comma between two digits
   * is a decimal sign (Excel writes `Apple;1,50` where the comma is the decimal sign).
   */
  function detectDelimiter(raw) {
    const limit = Math.min(raw.length, DETECT_CHARS);
    const isDigit = (c) => c >= '0' && c <= '9';
    const records = [];
    let inQuotes = false;
    let fieldStarted = false;
    let rec = { '\t': 0, ',': 0, ';': 0, decimals: 0 };
    const endRecord = () => {
      if (rec['\t'] || rec[','] || rec[';']) records.push(rec); // lines without any delimiter say nothing
      rec = { '\t': 0, ',': 0, ';': 0, decimals: 0 };
      fieldStarted = false;
    };
    for (let i = 0; i < limit && records.length < DETECT_RECORDS; i++) {
      const ch = raw[i];
      if (inQuotes) {
        if (ch === '"') {
          if (i + 1 < limit && raw[i + 1] === '"') i++;
          else inQuotes = false;
        }
        continue;
      }
      if (!fieldStarted && ch === '"') {
        inQuotes = true;
        fieldStarted = true;
        continue;
      }
      if (ch === '\n' || ch === '\r') { endRecord(); continue; }
      if (ch === '\t' || ch === ',' || ch === ';') {
        rec[ch]++;
        if (ch === ',' && i > 0 && i + 1 < raw.length && isDigit(raw[i - 1]) && isDigit(raw[i + 1])) rec.decimals++;
        fieldStarted = false;
        continue;
      }
      fieldStarted = true;
    }
    // The last record counts when it is whole, or when it is the only one.
    if (limit === raw.length || !records.length) endRecord();

    for (const r of records) if (r[';']) r[','] -= r.decimals;
    let best = ',';
    let bestScore = 0;
    for (const d of DELIMITERS) {
      const count = records.length ? records[0][d] : 0;
      if (!count) continue;
      const score = count + (records.every((r) => r[d] === count) ? DETECT_CHARS : 0);
      if (score > bestScore) { best = d; bestScore = score; }
    }
    return best;
  }

  /**
   * Parses CSV or TSV text into a formatted Markdown pipe table.
   * Replaces embedded cell line breaks with a single space and escapes literal `|` as `\|`.
   */
  function fromDelimited(raw, opts = {}) {
    if (typeof raw !== 'string') return { ok: false, error: 'Input must be text.' };
    if (raw.length > LIMITS.maxInput) {
      return { ok: false, error: `Input is too large (maximum ${LIMITS.maxInput.toLocaleString('en-US')} characters).` };
    }
    const src = raw.charCodeAt(0) === 0xFEFF ? raw.slice(1) : raw;
    if (!src.trim()) return { ok: false, error: 'Nothing to convert.' };

    let delim;
    if (opts && Object.prototype.hasOwnProperty.call(opts, 'delimiter') && opts.delimiter !== undefined) {
      if (!DELIMITERS.includes(opts.delimiter)) {
        return { ok: false, error: 'Only comma or semicolon (CSV) and tab (TSV) delimiters are supported.' };
      }
      delim = opts.delimiter;
    } else {
      delim = detectDelimiter(src);
    }

    const rows = [];
    let row = [];
    let field = '';
    let inQuotes = false;
    let fieldStarted = false;
    let i = 0;
    const n = src.length;

    const pushField = () => {
      row.push(field);
      field = '';
      fieldStarted = false;
      if (row.length > LIMITS.maxCols) return false;
      return true;
    };

    const pushRow = () => {
      rows.push(row);
      row = [];
      if (rows.length > LIMITS.maxRows) return false;
      return true;
    };

    while (i < n) {
      const ch = src[i];
      if (inQuotes) {
        if (ch === '"') {
          if (i + 1 < n && src[i + 1] === '"') {
            field += '"';
            i += 2;
            continue;
          }
          inQuotes = false;
          i++;
          continue;
        }
        field += ch;
        i++;
        continue;
      }

      if (!fieldStarted && ch === '"') {
        inQuotes = true;
        fieldStarted = true;
        i++;
        continue;
      }

      if (ch === delim) {
        if (!pushField()) return { ok: false, error: `Too many columns (maximum ${LIMITS.maxCols}).` };
        i++;
        continue;
      }

      if (ch === '\r' || ch === '\n') {
        if (!pushField()) return { ok: false, error: `Too many columns (maximum ${LIMITS.maxCols}).` };
        if (!pushRow()) return { ok: false, error: `Too many rows (maximum ${LIMITS.maxRows.toLocaleString('en-US')}).` };
        if (ch === '\r' && i + 1 < n && src[i + 1] === '\n') i += 2;
        else i++;
        continue;
      }

      field += ch;
      fieldStarted = true;
      i++;
    }

    // Flush final row if there is trailing content or a trailing delimiter (e.g. "a,b,").
    if (fieldStarted || row.length > 0) {
      if (!pushField()) return { ok: false, error: `Too many columns (maximum ${LIMITS.maxCols}).` };
      if (!pushRow()) return { ok: false, error: `Too many rows (maximum ${LIMITS.maxRows.toLocaleString('en-US')}).` };
    }

    // Drop leading/trailing completely empty rows (e.g. blank lines around pasted CSV).
    while (rows.length && rows[0].length === 1 && rows[0][0].trim() === '') {
      rows.shift();
    }
    while (rows.length && rows[rows.length - 1].length === 1 && rows[rows.length - 1][0].trim() === '') {
      rows.pop();
    }
    if (!rows.length) return { ok: false, error: 'Nothing to convert.' };

    let colCount = 0;
    for (let r = 0; r < rows.length; r++) {
      if (rows[r].length > colCount) colCount = rows[r].length;
    }
    if (colCount < 1) return { ok: false, error: 'Nothing to convert.' };

    const sanitizeCell = (cell) => cell
      .replace(/\r\n|\r|\n|\u2028|\u2029/g, ' ')
      .trim()
      .replace(/(\\*)\|/g, '$1$1\\|');

    const norm = (r) => {
      const out = [];
      for (let c = 0; c < colCount; c++) out.push(c < r.length ? sanitizeCell(r[c]) : '');
      return out;
    };

    const header = norm(rows[0]);
    const body = rows.slice(1).map(norm);
    const aligns = Array.from({ length: colCount }, () => 'none');
    const rendered = renderTableModel({ header, aligns, body }, 1);
    if (!rendered) return { ok: false, error: 'Formatted table exceeds the maximum size.' };
    const text = rendered.lines.join('\n');

    return { ok: true, text, rows: rows.length, cols: colCount };
  }

  return {
    LIMITS,
    splitRowCells,
    findTableAt,
    formatTable,
    formatAt,
    addRowBelow,
    deleteRow,
    addColumnRight,
    deleteColumn,
    fromDelimited,
  };
});
