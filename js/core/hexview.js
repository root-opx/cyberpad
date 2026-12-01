/*
 * Read-only hex view: rows, file type from the first bytes, byte search, strings and offsets.
 * Pure functions over a Uint8Array. Nothing here interprets the bytes: they leave only as hex digits and as
 * printable ASCII (0x20 to 0x7E). Every loop is bounded by the buffer length or by a limit in LIMITS, no regular
 * expression is built from input, and no function throws on a hostile argument: parsers answer
 * { ok: false, error } and the others answer an empty result.
 */
(function (root, factory) {
  'use strict';
  const mod = factory();
  if (typeof module === 'object' && module.exports) module.exports = mod;
  else (root.NP = root.NP || {}).hexview = mod;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const LIMITS = Object.freeze({
    fileBytes: 16 * 1024 * 1024, // the largest file that is read
    rowBytes: 16,
    pageRows: 256,
    pageBytes: 4096,
    patternBytes: 64,
    patternChars: 400,           // the longest pattern text that is looked at
    offsetChars: 20,
    strings: 5000,
    stringChars: 256,
    minLengthMin: 4,
    minLengthMax: 32,
    minLengthDefault: 4,
    filterChars: 100,
    sniffBytes: 4096,            // how much of the start decides "text (UTF-8)"
    nameChars: 200,
  });

  const HEX = '0123456789abcdef';
  const isBytes = (b) => b instanceof Uint8Array;
  const isIndex = (n) => typeof n === 'number' && Number.isInteger(n) && n >= 0;
  const printable = (c) => c >= 0x20 && c <= 0x7e;
  const ok = (value) => ({ ok: true, value });
  const bad = (error) => ({ ok: false, error });
  const isPad = (ch) => ch === ' ' || ch === '\t';

  /** Without the spaces and tabs around it. Nothing else is taken away: a line break or another kind of space stays, and is refused. */
  function unpad(text) {
    let a = 0;
    let b = text.length;
    while (a < b && isPad(text[a])) a++;
    while (b > a && isPad(text[b - 1])) b--;
    return text.slice(a, b);
  }

  function hex2(b) { return HEX[(b >> 4) & 15] + HEX[b & 15]; }

  function hexAddr(n) {
    let s = '';
    for (let shift = 28; shift >= 0; shift -= 4) s += HEX[(n >>> shift) & 15];
    return s;
  }

  // ---- rows ---------------------------------------------------------------

  /** The first byte of the page that holds `offset`. */
  function pageStart(offset) {
    if (!isIndex(offset)) return 0;
    return offset - (offset % LIMITS.pageBytes);
  }

  /** The first byte of the last page of a file of `size` bytes. */
  function lastPageStart(size) {
    if (!isIndex(size) || size === 0) return 0;
    return pageStart(size - 1);
  }

  /**
   * Up to `rows` rows (at most one page) of 16 bytes from `offset`:
   * [{ offset, addr (8 hex digits), hex: ['de', 'ad', ...], ascii }]. Bytes outside 0x20..0x7E are '.' in `ascii`.
   */
  function formatRows(bytes, offset, rows) {
    const out = [];
    if (!isBytes(bytes) || !isIndex(offset) || !isIndex(rows) || offset >= bytes.length) return out;
    const count = Math.min(rows, LIMITS.pageRows);
    for (let r = 0; r < count; r++) {
      const start = offset + r * LIMITS.rowBytes;
      if (start >= bytes.length) break;
      const end = Math.min(bytes.length, start + LIMITS.rowBytes);
      const hex = [];
      let ascii = '';
      for (let i = start; i < end; i++) {
        const b = bytes[i];
        hex.push(hex2(b));
        ascii += printable(b) ? String.fromCharCode(b) : '.';
      }
      out.push({ offset: start, addr: hexAddr(start), hex, ascii });
    }
    return out;
  }

  const HEX_WIDTH = LIMITS.rowBytes * 3; // 16 bytes, one space between them and one more in the middle

  /**
   * One row as text in three parts each, so the bytes from `markFrom` up to `markTo` (file offsets) can be marked:
   * { hex: [before, marked, after], ascii: [before, marked, after] }. The hex parts together are always 48
   * characters (a short last row is padded with spaces), so the columns line up in a monospace font.
   */
  function rowParts(row, markFrom, markTo) {
    const empty = { hex: ['', '', ''], ascii: ['', '', ''] };
    if (row === null || typeof row !== 'object' || !Array.isArray(row.hex) || typeof row.ascii !== 'string' || !isIndex(row.offset)) return empty;
    const n = Math.min(row.hex.length, LIMITS.rowBytes, row.ascii.length);
    let s = n;
    let e = n;
    if (isIndex(markFrom) && isIndex(markTo) && markTo > markFrom) {
      s = Math.min(n, Math.max(0, markFrom - row.offset));
      e = Math.min(n, Math.max(0, markTo - row.offset));
      if (e <= s) { s = n; e = n; }
    }
    const hex = ['', '', ''];
    for (let i = 0; i < n; i++) {
      const cell = String(row.hex[i]);
      const sep = i === 0 ? '' : (i === 8 ? '  ' : ' ');
      if (i < s) hex[0] += sep + cell;
      else if (i === s) { hex[0] += sep; hex[1] += cell; } // the gap before a mark is not part of it
      else if (i < e) hex[1] += sep + cell;
      else hex[2] += sep + cell;
    }
    const used = hex[0].length + hex[1].length + hex[2].length;
    hex[2] += ' '.repeat(Math.max(0, HEX_WIDTH - used));
    return { hex, ascii: [row.ascii.slice(0, s), row.ascii.slice(s, e), row.ascii.slice(e, n)] };
  }

  /** Rows as plain text, one line each: "00000000  de ad ...  |ascii|". For copying the visible page. */
  function dumpText(rows) {
    if (!Array.isArray(rows)) return '';
    const lines = [];
    for (const row of rows.slice(0, LIMITS.pageRows)) {
      const p = rowParts(row);
      if (!p.hex[0]) continue;
      lines.push(`${row.addr}  ${p.hex[0]}${p.hex[2]}  |${p.ascii[0]}|`);
    }
    return lines.join('\n');
  }

  // ---- file type ----------------------------------------------------------

  function startsWith(bytes, sig, at) {
    const from = at || 0;
    if (bytes.length < from + sig.length) return false;
    for (let i = 0; i < sig.length; i++) if (bytes[from + i] !== sig[i]) return false;
    return true;
  }

  const ascii = (s) => Array.from(s, (ch) => ch.charCodeAt(0));
  const be32 = (b, at) => ((b[at] << 24) | (b[at + 1] << 16) | (b[at + 2] << 8) | b[at + 3]) >>> 0;
  const le32 = (b, at) => ((b[at + 3] << 24) | (b[at + 2] << 16) | (b[at + 1] << 8) | b[at]) >>> 0;
  const BMP_HEADERS = [12, 40, 52, 56, 64, 108, 124];

  // A fixed table, checked in order. The extension of the file is never looked at.
  const SIGNATURES = Object.freeze([
    { id: 'png', name: 'PNG image', test: (b) => startsWith(b, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]) },
    { id: 'jpeg', name: 'JPEG image', test: (b) => startsWith(b, [0xff, 0xd8, 0xff]) },
    { id: 'gif', name: 'GIF image', test: (b) => startsWith(b, ascii('GIF87a')) || startsWith(b, ascii('GIF89a')) },
    { id: 'pdf', name: 'PDF document', test: (b) => startsWith(b, ascii('%PDF-')) },
    {
      id: 'zip',
      name: 'ZIP archive (also Office documents, APK and JAR)',
      test: (b) => startsWith(b, [0x50, 0x4b, 0x03, 0x04]) || startsWith(b, [0x50, 0x4b, 0x05, 0x06]) || startsWith(b, [0x50, 0x4b, 0x07, 0x08]),
    },
    { id: 'gzip', name: 'gzip compressed data', test: (b) => startsWith(b, [0x1f, 0x8b, 0x08]) },
    { id: 'bzip2', name: 'bzip2 compressed data', test: (b) => startsWith(b, ascii('BZh')) && b[3] >= 0x31 && b[3] <= 0x39 },
    { id: 'xz', name: 'xz compressed data', test: (b) => startsWith(b, [0xfd, 0x37, 0x7a, 0x58, 0x5a, 0x00]) },
    { id: '7z', name: '7z archive', test: (b) => startsWith(b, [0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c]) },
    { id: 'rar', name: 'RAR archive', test: (b) => startsWith(b, [0x52, 0x61, 0x72, 0x21, 0x1a, 0x07, 0x00]) || startsWith(b, [0x52, 0x61, 0x72, 0x21, 0x1a, 0x07, 0x01, 0x00]) },
    { id: 'elf', name: 'ELF executable', test: (b) => startsWith(b, [0x7f, 0x45, 0x4c, 0x46]) },
    {
      id: 'macho',
      name: 'Mach-O executable',
      test: (b) => startsWith(b, [0xfe, 0xed, 0xfa, 0xce]) || startsWith(b, [0xfe, 0xed, 0xfa, 0xcf])
        || startsWith(b, [0xce, 0xfa, 0xed, 0xfe]) || startsWith(b, [0xcf, 0xfa, 0xed, 0xfe]),
    },
    // CA FE BA BE starts both a universal Mach-O (then: a small count of architectures) and a Java class (then: minor and major version, major 45 or more).
    { id: 'macho', name: 'Mach-O universal binary', test: (b) => b.length >= 8 && startsWith(b, [0xca, 0xfe, 0xba, 0xbe]) && be32(b, 4) >= 1 && be32(b, 4) <= 30 },
    { id: 'class', name: 'Java class', test: (b) => b.length >= 8 && startsWith(b, [0xca, 0xfe, 0xba, 0xbe]) && ((b[6] << 8) | b[7]) >= 45 },
    { id: 'sqlite', name: 'SQLite database', test: (b) => startsWith(b, ascii('SQLite format 3').concat([0])) },
    {
      id: 'pcap',
      name: 'pcap capture',
      test: (b) => startsWith(b, [0xd4, 0xc3, 0xb2, 0xa1]) || startsWith(b, [0xa1, 0xb2, 0xc3, 0xd4])
        || startsWith(b, [0x4d, 0x3c, 0xb2, 0xa1]) || startsWith(b, [0xa1, 0xb2, 0x3c, 0x4d]),
    },
    // A pcapng file starts with a section header block: its type, a length, then the byte-order magic.
    { id: 'pcapng', name: 'pcapng capture', test: (b) => b.length >= 12 && startsWith(b, [0x0a, 0x0d, 0x0d, 0x0a]) && (be32(b, 8) === 0x1a2b3c4d || le32(b, 8) === 0x1a2b3c4d) },
    { id: 'wav', name: 'RIFF (WAV audio)', test: (b) => startsWith(b, ascii('RIFF')) && startsWith(b, ascii('WAVE'), 8) },
    { id: 'avi', name: 'RIFF (AVI video)', test: (b) => startsWith(b, ascii('RIFF')) && startsWith(b, ascii('AVI '), 8) },
    { id: 'webp', name: 'RIFF (WebP image)', test: (b) => startsWith(b, ascii('RIFF')) && startsWith(b, ascii('WEBP'), 8) },
    { id: 'riff', name: 'RIFF container', test: (b) => b.length >= 12 && startsWith(b, ascii('RIFF')) },
    { id: 'ogg', name: 'Ogg media', test: (b) => startsWith(b, ascii('OggS')) },
    { id: 'mp3', name: 'MP3 audio (ID3 tag)', test: (b) => b.length >= 10 && startsWith(b, ascii('ID3')) && b[3] < 0xff && b[4] < 0xff },
    { id: 'tar', name: 'tar archive', test: (b) => startsWith(b, ascii('ustar'), 257) },
    // Two-byte signatures last, each with a second condition where the format has one.
    { id: 'mz', name: 'Windows executable (MZ)', test: (b) => b.length >= 64 && startsWith(b, [0x4d, 0x5a]) },
    { id: 'bmp', name: 'BMP image', test: (b) => b.length >= 26 && startsWith(b, [0x42, 0x4d]) && le32(b, 6) === 0 && BMP_HEADERS.includes(le32(b, 14)) },
  ]);

  /**
   * Whether the bytes are UTF-8 text: well-formed sequences (no overlong forms, no surrogates, nothing above
   * U+10FFFF) and no control characters but tab, line feed, form feed and carriage return. `more` says the file
   * goes on after these bytes, so a character cut off at the very end is not an error.
   */
  function isUtf8Text(bytes, more) {
    const n = bytes.length;
    let i = 0;
    while (i < n) {
      const b = bytes[i];
      if (b < 0x80) {
        if (b < 0x20 && b !== 0x09 && b !== 0x0a && b !== 0x0c && b !== 0x0d) return false;
        if (b === 0x7f) return false;
        i++;
        continue;
      }
      let need;
      let min;
      let cp;
      if (b >= 0xc2 && b <= 0xdf) { need = 1; min = 0x80; cp = b & 0x1f; }
      else if (b >= 0xe0 && b <= 0xef) { need = 2; min = 0x800; cp = b & 0x0f; }
      else if (b >= 0xf0 && b <= 0xf4) { need = 3; min = 0x10000; cp = b & 0x07; }
      else return false;
      if (i + need >= n) {
        if (!more) return false;
        for (let k = i + 1; k < n; k++) if ((bytes[k] & 0xc0) !== 0x80) return false;
        return true; // cut off by the end of the sample
      }
      for (let k = 1; k <= need; k++) {
        const c = bytes[i + k];
        if ((c & 0xc0) !== 0x80) return false;
        cp = (cp << 6) | (c & 0x3f);
      }
      if (cp < min || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) return false;
      if (cp >= 0x80 && cp <= 0x9f) return false; // C1 control characters
      i += need + 1;
    }
    return true;
  }

  /** The type from the first bytes: { id, name }. 'empty' for no bytes, 'unknown' when nothing in the table fits. */
  function detectType(bytes) {
    if (!isBytes(bytes)) return { id: 'unknown', name: 'unknown' };
    if (bytes.length === 0) return { id: 'empty', name: 'empty file' };
    for (const sig of SIGNATURES) if (sig.test(bytes)) return { id: sig.id, name: sig.name };
    const sample = bytes.length > LIMITS.sniffBytes ? bytes.subarray(0, LIMITS.sniffBytes) : bytes;
    if (isUtf8Text(sample, bytes.length > sample.length)) return { id: 'text', name: 'text (UTF-8)' };
    return { id: 'unknown', name: 'unknown' };
  }

  // ---- patterns, offsets, lengths -------------------------------------------

  /**
   * A search pattern as bytes. mode 'text': the characters as UTF-8. mode 'hex': pairs of hex digits, with spaces
   * between bytes or groups of bytes optional ("de ad be ef", "deadbeef", "dead beef"). 1 to 64 bytes.
   * Answers { ok: true, value: Uint8Array } or { ok: false, error }.
   */
  function parsePattern(text, mode) {
    if (mode !== 'text' && mode !== 'hex') return bad('Choose text or hex bytes.');
    if (typeof text !== 'string' || text === '') return bad('Type something to find.');
    if (text.length > LIMITS.patternChars) return bad(`That pattern is too long. The limit is ${LIMITS.patternBytes} bytes.`);
    const out = [];
    if (mode === 'text') {
      for (let i = 0; i < text.length; i++) {
        let cp = text.charCodeAt(i);
        if (cp >= 0xd800 && cp <= 0xdbff) {
          const lo = i + 1 < text.length ? text.charCodeAt(i + 1) : 0;
          if (lo < 0xdc00 || lo > 0xdfff) return bad('That text has a broken character in it.');
          cp = 0x10000 + ((cp - 0xd800) << 10) + (lo - 0xdc00);
          i++;
        } else if (cp >= 0xdc00 && cp <= 0xdfff) {
          return bad('That text has a broken character in it.');
        }
        if (cp < 0x80) out.push(cp);
        else if (cp < 0x800) out.push(0xc0 | (cp >> 6), 0x80 | (cp & 0x3f));
        else if (cp < 0x10000) out.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
        else out.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3f), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
        if (out.length > LIMITS.patternBytes) return bad(`That text is longer than ${LIMITS.patternBytes} bytes.`);
      }
      return ok(Uint8Array.from(out));
    }
    let group = 0; // hex digits in the group being read
    let high = -1;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (ch === ' ' || ch === '\t') {
        if (group % 2 === 1) return bad('Hex bytes are two digits each, for example de ad be ef.');
        group = 0;
        continue;
      }
      const v = HEX.indexOf(ch.toLowerCase());
      if (v < 0 || ch.length !== 1) return bad('Use hex digits only (0 to 9 and a to f), for example de ad be ef.');
      if (high < 0) high = v;
      else { out.push((high << 4) | v); high = -1; }
      group++;
      if (out.length > LIMITS.patternBytes) return bad(`That pattern is longer than ${LIMITS.patternBytes} bytes.`);
    }
    if (high >= 0 || group % 2 === 1) return bad('Hex bytes are two digits each, for example de ad be ef.');
    if (!out.length) return bad('Type something to find.');
    return ok(Uint8Array.from(out));
  }

  /**
   * An offset into a file of `size` bytes, written in decimal ("4096") or in hex with 0x ("0x1000"). Spaces around
   * it are not part of it. Answers { ok: true, value } or { ok: false, error }.
   */
  function parseOffset(text, size) {
    if (!isIndex(size)) return bad('No file is open.');
    if (typeof text !== 'string') return bad('Type an offset, for example 4096 or 0x1000.');
    if (text.length > LIMITS.offsetChars * 4) return bad('That is not an offset.');
    const t = unpad(text);
    if (t === '') return bad('Type an offset, for example 4096 or 0x1000.');
    if (t.length > LIMITS.offsetChars) return bad('That is not an offset.');
    let value = 0;
    const isHex = t.length > 2 && t[0] === '0' && (t[1] === 'x' || t[1] === 'X');
    const digits = isHex ? t.slice(2) : t;
    const base = isHex ? 16 : 10;
    for (let i = 0; i < digits.length; i++) {
      const v = HEX.indexOf(digits[i].toLowerCase());
      if (v < 0 || v >= base) return bad(isHex ? 'That is not a hex offset. Use 0x and hex digits, for example 0x1000.' : 'That is not an offset. Use a number such as 4096, or hex such as 0x1000.');
      value = value * base + v;
      if (value > Number.MAX_SAFE_INTEGER) return bad('That offset is past the end of the file.');
    }
    if (size === 0) return bad('The file is empty.');
    if (value >= size) return bad(`That offset is past the end of the file. The last byte is at ${size - 1} (0x${(size - 1).toString(16)}).`);
    return ok(value);
  }

  /** The shortest string to list, as typed: a whole number from 4 to 32. */
  function parseMinLength(text) {
    const msg = `Use a whole number from ${LIMITS.minLengthMin} to ${LIMITS.minLengthMax}.`;
    if (typeof text !== 'string') return bad(msg);
    const t = unpad(text);
    if (t.length < 1 || t.length > 2) return bad(msg);
    if (t[0] === '0') return bad(msg); // no leading zero: "04" and "004" are both refused, like "0"
    let value = 0;
    for (let i = 0; i < t.length; i++) {
      const c = t.charCodeAt(i);
      if (c < 48 || c > 57) return bad(msg);
      value = value * 10 + (c - 48);
    }
    if (value < LIMITS.minLengthMin || value > LIMITS.minLengthMax) return bad(msg);
    return ok(value);
  }

  // ---- search ---------------------------------------------------------------

  /**
   * The offset of `pattern` in `bytes`. direction 1: the first match that starts at or after `from`; direction -1:
   * the last match that starts at or before `from`. -1 when there is none. One pass over the bytes, whatever the
   * pattern (Knuth-Morris-Pratt), so a repetitive file cannot make it slow.
   */
  function findBytes(bytes, pattern, from, direction) {
    if (!isBytes(bytes) || !isBytes(pattern)) return -1;
    const n = bytes.length;
    const m = pattern.length;
    if (m === 0 || m > LIMITS.patternBytes || m > n) return -1;
    if (direction !== 1 && direction !== -1) return -1;
    if (typeof from !== 'number' || !Number.isInteger(from)) return -1;
    const back = direction === -1;
    // Searching backwards is searching forwards for the reversed pattern in the reversed bytes.
    const pat = (k) => (back ? pattern[m - 1 - k] : pattern[k]);
    const fail = new Int32Array(m);
    for (let i = 1, k = 0; i < m; i++) {
      while (k > 0 && pat(i) !== pat(k)) k = fail[k - 1];
      if (pat(i) === pat(k)) k++;
      fail[i] = k;
    }
    if (!back) {
      let k = 0;
      for (let i = Math.max(0, from); i < n; i++) {
        const b = bytes[i];
        while (k > 0 && b !== pattern[k]) k = fail[k - 1];
        if (b === pattern[k]) k++;
        if (k === m) return i - m + 1;
      }
      return -1;
    }
    if (from < 0) return -1;
    let k = 0;
    for (let i = Math.min(n - 1, from + m - 1); i >= 0; i--) {
      const b = bytes[i];
      while (k > 0 && b !== pat(k)) k = fail[k - 1];
      if (b === pat(k)) k++;
      if (k === m) return i;
    }
    return -1;
  }

  // ---- strings ----------------------------------------------------------------

  function textOf(bytes, start, count, step) {
    let s = '';
    for (let i = 0; i < count; i++) s += String.fromCharCode(bytes[start + i * step]);
    return s;
  }

  /**
   * Runs of printable ASCII of at least opts.minLength characters (4 to 32, default 4) and, with opts.utf16, runs
   * of printable ASCII characters stored as UTF-16LE. At most 5,000 strings, in file order, each cut to 256
   * characters (`cut` says so). Answers { strings: [{ offset, text, kind: 'ascii' | 'utf16', cut }], total, truncated };
   * `total` counts every run found, also those past the limit. A wrong option gives { ..., invalid: true } and no strings.
   */
  function extractStrings(bytes, opts) {
    const none = { strings: [], total: 0, truncated: false };
    if (!isBytes(bytes)) return { ...none, invalid: true };
    const o = opts !== null && typeof opts === 'object' ? opts : {};
    const min = o.minLength === undefined ? LIMITS.minLengthDefault : o.minLength;
    if (!isIndex(min) || min < LIMITS.minLengthMin || min > LIMITS.minLengthMax) return { ...none, invalid: true };
    if (o.utf16 !== undefined && typeof o.utf16 !== 'boolean') return { ...none, invalid: true };
    const n = bytes.length;
    const cap = LIMITS.strings;
    const found = [];
    let total = 0;
    let start = -1;
    for (let i = 0; i <= n; i++) {
      if (i < n && printable(bytes[i])) {
        if (start < 0) start = i;
        continue;
      }
      if (start >= 0) {
        const len = i - start;
        if (len >= min) {
          total++;
          if (found.length < cap) found.push({ offset: start, text: textOf(bytes, start, Math.min(len, LIMITS.stringChars), 1), kind: 'ascii', cut: len > LIMITS.stringChars });
        }
        start = -1;
      }
    }
    if (o.utf16 !== true) return { strings: found, total, truncated: total > found.length };
    const wide = [];
    let i = 0;
    while (i + 1 < n) {
      if (!(printable(bytes[i]) && bytes[i + 1] === 0)) { i++; continue; }
      const from = i;
      while (i + 1 < n && printable(bytes[i]) && bytes[i + 1] === 0) i += 2;
      const len = (i - from) / 2;
      if (len >= min) {
        total++;
        if (wide.length < cap) wide.push({ offset: from, text: textOf(bytes, from, Math.min(len, LIMITS.stringChars), 2), kind: 'utf16', cut: len > LIMITS.stringChars });
      }
    }
    // Both lists are in file order: merge them, and keep the first 5,000.
    const merged = [];
    let a = 0;
    let w = 0;
    while (merged.length < cap && (a < found.length || w < wide.length)) {
      if (w >= wide.length || (a < found.length && found[a].offset <= wide[w].offset)) merged.push(found[a++]);
      else merged.push(wide[w++]);
    }
    return { strings: merged, total, truncated: total > merged.length };
  }

  /** Whether every character is printable ASCII (0x20 to 0x7E): the only text that may be shown from a file. */
  function isPrintable(text) {
    if (typeof text !== 'string') return false;
    for (let i = 0; i < text.length; i++) if (!printable(text.charCodeAt(i))) return false;
    return true;
  }

  /** A filter as typed: at most 100 printable ASCII characters ('' is no filter). */
  function parseFilter(text) {
    if (typeof text !== 'string') return bad('That filter cannot be used.');
    if (text.length > LIMITS.filterChars) return bad(`A filter can be at most ${LIMITS.filterChars} characters.`);
    if (!isPrintable(text)) return bad('A filter can only hold plain letters, digits and punctuation: the strings are plain ASCII.');
    return ok(text.toLowerCase());
  }

  /** The strings that contain `filter` (already lower case, from parseFilter), ignoring case. A plain substring test. */
  function filterStrings(strings, filter) {
    if (!Array.isArray(strings)) return [];
    const list = strings.slice(0, LIMITS.strings).filter((s) => s !== null && typeof s === 'object' && typeof s.text === 'string' && isIndex(s.offset));
    if (typeof filter !== 'string' || filter === '') return list;
    if (filter.length > LIMITS.filterChars) return [];
    return list.filter((s) => s.text.toLowerCase().includes(filter));
  }

  /**
   * The strings as the text of a note, one per line: "0x00001a2b  text". Stops before `maxChars`.
   * Answers { text, included, omitted }.
   */
  function stringsToText(strings, maxChars, header) {
    const list = filterStrings(strings, '');
    const max = isIndex(maxChars) ? maxChars : 0;
    const lines = [];
    let chars = 0;
    if (typeof header === 'string' && header !== '' && header.length <= max) { lines.push(header); chars = header.length; }
    let included = 0;
    for (const s of list) {
      if (!isPrintable(s.text)) continue;
      const line = `0x${hexAddr(s.offset)}  ${s.text.slice(0, LIMITS.stringChars)}`;
      const cost = line.length + (lines.length ? 1 : 0);
      if (chars + cost > max) break;
      lines.push(line);
      chars += cost;
      included++;
    }
    return { text: lines.join('\n'), included, omitted: list.length - included };
  }

  /**
   * A file's name as it may be shown. A name of printable ASCII (0x20 to 0x7E) is shown as it is. In any other name
   * every code point outside that range is written as \uXXXX (or \u{XXXXX} above U+FFFF), and a backslash as
   * \, so a direction override, a zero-width character or a look-alike letter cannot disguise the name. Only
   * the first 200 characters are shown, and the result says how long the name is. The result is printable ASCII.
   */
  function displayName(name) {
    if (typeof name !== 'string') return '';
    const cut = name.length > LIMITS.nameChars;
    const part = cut ? name.slice(0, LIMITS.nameChars) : name;
    let out = part;
    if (!isPrintable(part)) {
      out = '';
      for (let i = 0; i < part.length; i++) {
        let cp = part.charCodeAt(i);
        if (cp >= 0xd800 && cp <= 0xdbff && i + 1 < part.length) {
          const lo = part.charCodeAt(i + 1);
          if (lo >= 0xdc00 && lo <= 0xdfff) { cp = 0x10000 + ((cp - 0xd800) << 10) + (lo - 0xdc00); i++; }
        }
        if (printable(cp) && cp !== 0x5c) out += String.fromCharCode(cp);
        else if (cp > 0xffff) out += `\\u{${cp.toString(16)}}`;
        else out += `\\u${cp.toString(16).padStart(4, '0')}`; // a lone surrogate too: as its own code unit
      }
    }
    return cut ? `${out}... (the first ${LIMITS.nameChars} of ${name.length} characters)` : out;
  }

  /** A size for people: "1,234 bytes (1.2 KB)". */
  function formatSize(n) {
    if (!isIndex(n)) return '';
    const exact = `${n.toLocaleString('en-US')} byte${n === 1 ? '' : 's'}`;
    if (n < 1024) return exact;
    if (n < 1024 * 1024) return `${exact} (${(n / 1024).toFixed(1)} KB)`;
    return `${exact} (${(n / (1024 * 1024)).toFixed(1)} MB)`;
  }

  return {
    LIMITS, SIGNATURES,
    formatRows, rowParts, dumpText, pageStart, lastPageStart,
    detectType, isUtf8Text,
    parsePattern, parseOffset, parseMinLength, parseFilter,
    findBytes, extractStrings, filterStrings, stringsToText, isPrintable, displayName, formatSize, hexAddr,
  };
});
