/*
 * Images in notes: every decision about a picture, kept out of the page code so it can be tested directly.
 * Pure functions: no DOM, no canvas, no storage, no logging.
 *
 * An image file is hostile input. Its type is decided by its first bytes only (PNG and JPEG; never the name or
 * the type a browser reports), its size is checked before it is read, and its width and height are read from the
 * header by the small parsers here before anything decodes it. The page then re-encodes it on a canvas and
 * stores only the re-encoded bytes; those are checked here again (signature, size, dimensions).
 * Everything is bounded by LIMITS and nothing here throws on bad bytes or bad entries: the answer is null,
 * false or a reason. No regular expression is ever built from input.
 */
(function (root, factory) {
  'use strict';
  const mod = factory();
  if (typeof module === 'object' && module.exports) module.exports = mod;
  else (root.NP = root.NP || {}).images = mod;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const MB = 1024 * 1024;
  const LIMITS = Object.freeze({
    fileBytes: 10 * MB,      // a file offered as an image, checked before it is read
    side: 8192,              // pixels on a side of an offered image, read from its header before decoding
    pixels: 40000000,        // pixels in all of an offered image
    scaleSide: 2560,         // the longer side of a stored image
    imageBytes: 2 * MB,      // one stored (re-encoded) image
    perNote: 200,            // images in one note
    totalBytes: 20 * MB,     // stored images in all notes and the bin
    alt: 200,                // characters of a description
    importImages: 2000,      // images of one imported backup that are re-encoded; any beyond that are left out
    jpegQuality: 0.85,
  });

  const MIMES = Object.freeze(['image/png', 'image/jpeg']); // the only types ever stored or shown
  const SCHEME = 'cyberpad-image:';
  const ID_RE = /^[0-9a-f]{32}$/;
  const B64_RE = /^[A-Za-z0-9+/]+={0,2}$/;
  const ENTRY_KEYS = Object.freeze(['id', 'mime', 'w', 'h', 'data']);
  const PNG_SIG = Object.freeze([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

  // Base64 characters of the largest stored image, of its sealed text ({ id, mime, w, h, data } as JSON, all
  // ASCII) and of that text's ciphertext (AES-GCM adds a 16-byte tag).
  const DATA_MAX = 4 * Math.ceil(LIMITS.imageBytes / 3);
  const SEALED_HEAD = 96; // what the sealed text of an image is longer than its data, before the padding count (see sealedText)
  const SEALED_TEXT_MAX = DATA_MAX + SEALED_HEAD + 2;
  const CIPHER_DATA_MAX = 4 * Math.ceil((SEALED_TEXT_MAX + 16) / 3);

  const hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
  const isBytes = (v) => v instanceof Uint8Array;
  const isId = (v) => typeof v === 'string' && ID_RE.test(v);
  const isMime = (v) => typeof v === 'string' && MIMES.includes(v);

  // ------------------------------------------------------------ signatures

  /** The type of a file by its first bytes: 'image/png', 'image/jpeg' or null. Nothing else is an image here. */
  function sniff(bytes) {
    if (!isBytes(bytes)) return null;
    if (bytes.length >= 8 && PNG_SIG.every((b, i) => bytes[i] === b)) return 'image/png';
    if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
    return null;
  }

  const be16 = (b, i) => (b[i] << 8) | b[i + 1];
  const be32 = (b, i) => ((b[i] * 0x1000000) + (b[i + 1] << 16) + (b[i + 2] << 8) + b[i + 3]);

  const PNG_DEPTHS = Object.freeze({ 0: [1, 2, 4, 8, 16], 2: [8, 16], 3: [1, 2, 4, 8], 4: [8, 16], 6: [8, 16] });

  /**
   * Width and height of a PNG from its IHDR chunk, which must be the first chunk: { w, h } or null. The other
   * IHDR fields must be ones the format allows. The first 29 bytes are enough.
   */
  function readPngSize(bytes) {
    if (!isBytes(bytes) || bytes.length < 29 || sniff(bytes) !== 'image/png') return null;
    if (be32(bytes, 8) !== 13) return null;
    if (bytes[12] !== 0x49 || bytes[13] !== 0x48 || bytes[14] !== 0x44 || bytes[15] !== 0x52) return null; // IHDR
    const w = be32(bytes, 16);
    const h = be32(bytes, 20);
    if (w < 1 || h < 1 || w > 0x7fffffff || h > 0x7fffffff) return null;
    const depths = hasOwn(PNG_DEPTHS, bytes[25]) ? PNG_DEPTHS[bytes[25]] : null;
    if (!depths || !depths.includes(bytes[24])) return null;
    if (bytes[26] !== 0 || bytes[27] !== 0 || bytes[28] > 1) return null; // compression, filter, interlace
    return { w, h };
  }

  /**
   * Width and height of a JPEG from its frame header: { w, h } or null. One pass over the segments before the
   * first scan, every length checked against the buffer. Strict on purpose: only baseline, extended and
   * progressive frames (the ones browsers decode) with 8-bit samples and 1, 3 or 4 components; exactly one frame
   * header, so a decoder cannot be shown another size than the one checked here; no stray bytes between segments.
   */
  function readJpegSize(bytes) {
    if (!isBytes(bytes) || sniff(bytes) !== 'image/jpeg') return null;
    const n = bytes.length;
    let i = 2;
    let frame = null;
    while (i < n) {
      if (bytes[i] !== 0xff) return null;
      while (i < n && bytes[i] === 0xff) i++; // fill bytes before a marker
      if (i >= n) return null;
      const marker = bytes[i++];
      // Markers without a length, a stuffed zero, a second start and the end of the image have no place before the scan.
      if (marker === 0x00 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd9)) return null;
      if (i + 2 > n) return null;
      const len = be16(bytes, i);
      if (len < 2 || i + len > n) return null;
      if (marker === 0xda) return frame; // start of scan: the header is over
      if (isFrameMarker(marker)) {
        if (frame || marker > 0xc2 || len < 8) return null;
        const comps = bytes[i + 7];
        if (bytes[i + 2] !== 8 || (comps !== 1 && comps !== 3 && comps !== 4) || len !== 8 + 3 * comps) return null;
        const h = be16(bytes, i + 3);
        const w = be16(bytes, i + 5);
        if (w < 1 || h < 1) return null;
        frame = { w, h };
      }
      i += len;
    }
    return null; // no scan: not a picture
  }

  const isFrameMarker = (m) => m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc;

  /**
   * True for a PNG that is one still picture and nothing more: chunk after chunk from IHDR to IEND, every length
   * within the buffer, pixel data present, no animation chunk (`acTL`, `fcTL`, `fdAT`: an APNG), a second IHDR
   * nowhere, and not one byte after IEND. One bounded pass; chunk contents are not read.
   */
  function pngWhole(bytes) {
    if (!isBytes(bytes) || sniff(bytes) !== 'image/png') return false;
    const n = bytes.length;
    let i = 8;
    let pixels = false;
    while (i + 12 <= n) {
      const len = be32(bytes, i);
      const end = i + 12 + len;
      if (len > 0x7fffffff || end > n) return false;
      let name = '';
      for (let k = 4; k < 8; k++) {
        const c = bytes[i + k];
        if (!((c >= 0x41 && c <= 0x5a) || (c >= 0x61 && c <= 0x7a))) return false;
        name += String.fromCharCode(c);
      }
      if ((name === 'IHDR') !== (i === 8)) return false; // the first chunk, and only the first
      if (name === 'acTL' || name === 'fcTL' || name === 'fdAT') return false;
      if (name === 'IDAT') pixels = true;
      if (name === 'IEND') return len === 0 && pixels && end === n;
      i = end;
    }
    return false;
  }

  /**
   * True for a JPEG that is one picture and nothing more: every marker of the whole file is walked (segments by
   * their lengths, scan data up to the next marker), there is exactly one frame header in all of it (so no second
   * size after the first scan), at least one scan, and the end-of-image marker is the last two bytes. One bounded
   * pass; nothing is decoded.
   */
  function jpegWhole(bytes) {
    if (!isBytes(bytes) || sniff(bytes) !== 'image/jpeg') return false;
    const n = bytes.length;
    let i = 2;
    let frames = 0;
    let scans = 0;
    while (i < n) {
      if (bytes[i] !== 0xff) return false;
      while (i < n && bytes[i] === 0xff) i++;
      if (i >= n) return false;
      const marker = bytes[i++];
      if (marker === 0xd9) return frames === 1 && scans > 0 && i === n;
      if (marker === 0x00 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) return false;
      if (i + 2 > n) return false;
      const len = be16(bytes, i);
      if (len < 2 || i + len > n) return false;
      if (isFrameMarker(marker) && ++frames > 1) return false;
      i += len;
      if (marker !== 0xda) continue;
      if (frames !== 1) return false;
      scans++;
      // Scan data: up to the next marker that is not a stuffed zero or a restart marker.
      while (i < n) {
        if (bytes[i] !== 0xff) { i++; continue; }
        if (i + 1 >= n) return false;
        const next = bytes[i + 1];
        if (next === 0x00 || (next >= 0xd0 && next <= 0xd7)) { i += 2; continue; }
        if (next === 0xff) { i++; continue; }
        break;
      }
    }
    return false;
  }

  /** True when the bytes are one whole still picture of that type, with nothing animated in it and nothing after its end. */
  function isWhole(mime, bytes) {
    if (mime === 'image/png') return pngWhole(bytes);
    if (mime === 'image/jpeg') return jpegWhole(bytes);
    return false;
  }

  /** { mime, w, h } of a PNG or JPEG by its own bytes, or null. */
  function readSize(bytes) {
    const mime = sniff(bytes);
    if (!mime) return null;
    const size = mime === 'image/png' ? readPngSize(bytes) : readJpegSize(bytes);
    return size ? { mime, w: size.w, h: size.h } : null;
  }

  // ------------------------------------------------------- an offered file

  const REASONS = Object.freeze({
    'too-large': `That file is over ${LIMITS.fileBytes / MB} MB, so it was not added.`,
    type: 'Only PNG and JPEG images can be added. The type is read from the file itself, not from its name.',
    header: 'That image is damaged or of a kind CyberPad does not read, so it was not added.',
    dimensions: `That image is too large: at most ${LIMITS.side} pixels on a side and ${LIMITS.pixels / 1000000} megapixels.`,
    decode: 'That image could not be read, so it was not added.',
    mismatch: 'That image does not match its own header, so it was not added.',
    encode: 'That image could not be prepared, so it was not added.',
    'too-big': `That image is still over ${LIMITS.imageBytes / MB} MB after it was scaled down. Crop it or save it smaller, then add it again.`,
    'per-note': `A note holds at most ${LIMITS.perNote} images.`,
    total: `Your notes already hold ${LIMITS.totalBytes / MB} MB of images, counting the bin. Remove some images or empty the bin first.`,
    unsupported: 'Images cannot be prepared in this browser.',
    seal: 'The image could not be encrypted, so it was not added.',
  });

  /** The fixed sentence for a reason. It never holds anything of the file. */
  function reasonText(reason) {
    return typeof reason === 'string' && hasOwn(REASONS, reason) ? REASONS[reason] : REASONS.decode;
  }

  /** True when a file of that many bytes may be read at all. Checked before reading. */
  function fileSizeOk(size) {
    return Number.isSafeInteger(size) && size > 0 && size <= LIMITS.fileBytes;
  }

  /** True for a width and height an offered image may have. */
  function dimensionsOk(w, h) {
    return Number.isSafeInteger(w) && Number.isSafeInteger(h) && w >= 1 && h >= 1
      && w <= LIMITS.side && h <= LIMITS.side && w * h <= LIMITS.pixels;
  }

  /**
   * The bytes of an offered file, before anything decodes them: { ok: true, mime, w, h } or { ok: false, reason }
   * with reason 'too-large', 'type', 'header' or 'dimensions'.
   */
  function inspect(bytes) {
    if (!isBytes(bytes)) return { ok: false, reason: 'type' };
    if (!fileSizeOk(bytes.length)) return { ok: false, reason: bytes.length ? 'too-large' : 'type' };
    const mime = sniff(bytes);
    if (!mime) return { ok: false, reason: 'type' };
    const size = readSize(bytes);
    if (!size) return { ok: false, reason: 'header' };
    if (!dimensionsOk(size.w, size.h)) return { ok: false, reason: 'dimensions' };
    return { ok: true, mime, w: size.w, h: size.h };
  }

  /** The size an image is stored at: the same shape, its longer side at most LIMITS.scaleSide. Null for bad input. */
  function targetSize(w, h) {
    if (!dimensionsOk(w, h)) return null;
    const longer = Math.max(w, h);
    if (longer <= LIMITS.scaleSide) return { w, h };
    const k = LIMITS.scaleSide / longer;
    return { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)) };
  }

  /** True when a decoded image has the size its header gave (a JPEG may be turned by its orientation tag). */
  function decodedMatches(header, w, h) {
    if (!isObj(header)) return false;
    return (w === header.w && h === header.h) || (w === header.h && h === header.w);
  }

  /**
   * The re-encoded bytes, before they are stored: the signature of the wanted type, within the size limit, and a
   * header that gives exactly the wanted width and height. { ok: true } or { ok: false, reason }.
   */
  function checkEncoded(mime, bytes, w, h) {
    if (!isMime(mime) || !isBytes(bytes) || bytes.length === 0) return { ok: false, reason: 'encode' };
    if (bytes.length > LIMITS.imageBytes) return { ok: false, reason: 'too-big' };
    const size = readSize(bytes);
    if (!size || size.mime !== mime || size.w !== w || size.h !== h) return { ok: false, reason: 'encode' };
    if (!storedSizeOk(w, h) || !isWhole(mime, bytes)) return { ok: false, reason: 'encode' };
    return { ok: true };
  }

  const storedSizeOk = (w, h) => Number.isSafeInteger(w) && Number.isSafeInteger(h) && w >= 1 && h >= 1
    && w <= LIMITS.scaleSide && h <= LIMITS.scaleSide;

  // ------------------------------------------------------------------- ids

  function newId() {
    const bytes = globalThis.crypto.getRandomValues(new Uint8Array(16));
    let out = '';
    for (const b of bytes) out += b.toString(16).padStart(2, '0');
    return out;
  }

  // ---------------------------------------------------------------- Base64

  function toBase64(bytes) {
    if (!isBytes(bytes)) return '';
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(bin);
  }

  /** True for canonical Base64 of at least one byte and at most `maxChars` characters. */
  function isBase64(s, maxChars) {
    return typeof s === 'string' && s.length > 0 && s.length <= maxChars && s.length % 4 === 0 && B64_RE.test(s);
  }

  /** The bytes of a Base64 text, or null when it is not canonical Base64 within `maxChars`. */
  function fromBase64(s, maxChars = DATA_MAX) {
    if (!isBase64(s, maxChars)) return null;
    let bin;
    try { bin = atob(s); } catch (err) { return null; } // not reachable after the check above; if it ever is, the answer is still "not Base64"
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  /** How many bytes a canonical Base64 text of that shape holds, from its length and padding alone. */
  function base64Bytes(s) {
    if (typeof s !== 'string' || s.length < 4 || s.length % 4 !== 0) return 0;
    const pad = s.endsWith('==') ? 2 : (s.endsWith('=') ? 1 : 0);
    return (s.length / 4) * 3 - pad;
  }

  // --------------------------------------------------------------- entries

  /**
   * A stored image of a plain note, exactly { id, mime, w, h, data }, or null. Field by field: the id pattern, the
   * type allow-list, width and height as integers within the stored limits, canonical Base64 within the size
   * limit, and the first bytes being the signature of the stated type (for a PNG also the same width and height
   * in its header). Nothing is repaired; an entry with a missing or extra field is refused.
   */
  function validateEntry(raw) {
    if (!isObj(raw)) return null;
    const keys = Object.keys(raw);
    if (keys.length !== ENTRY_KEYS.length) return null;
    for (const k of ENTRY_KEYS) if (!hasOwn(raw, k)) return null;
    if (!isId(raw.id) || !isMime(raw.mime)) return null;
    if (!storedSizeOk(raw.w, raw.h)) return null;
    if (!isBase64(raw.data, DATA_MAX)) return null;
    if (base64Bytes(raw.data) > LIMITS.imageBytes) return null;
    const head = fromBase64(raw.data.length > 64 ? raw.data.slice(0, 64) : raw.data, 64);
    if (!head || sniff(head) !== raw.mime) return null;
    if (raw.mime === 'image/png') {
      const size = readPngSize(head);
      if (!size || size.w !== raw.w || size.h !== raw.h) return null;
    }
    return { id: raw.id, mime: raw.mime, w: raw.w, h: raw.h, data: raw.data };
  }

  /**
   * The bytes of a stored image, checked in full right before they are shown or exported: a valid entry whose
   * bytes parse as the stated type with the stated width and height, and are one whole still picture (isWhole):
   * no animated PNG, no second JPEG frame header anywhere, nothing after the end marker. So a state edited on
   * disk cannot make CyberPad show or export an animation or bytes hidden behind a picture. Null otherwise.
   */
  function entryBytes(entry) {
    const e = validateEntry(entry);
    if (!e) return null;
    const bytes = fromBase64(e.data);
    if (!bytes || bytes.length > LIMITS.imageBytes) return null;
    const size = readSize(bytes);
    if (!size || size.mime !== e.mime || size.w !== e.w || size.h !== e.h) return null;
    return isWhole(e.mime, bytes) ? bytes : null;
  }

  /**
   * The bytes of an image that arrived from outside (a backup) and has to be re-encoded before it is kept: only
   * the Base64 is checked here, the rest is inspect()'s job, as for an added file. Null when it is not Base64.
   */
  function importedBytes(entry) {
    return isObj(entry) && typeof entry.data === 'string' ? fromBase64(entry.data) : null;
  }

  /**
   * The text that is sealed for an image of an encrypted note: the whole entry as JSON, so its type and size are
   * ciphertext too, followed by spaces up to a fixed length: SEALED_HEAD characters more than the data, plus one
   * for each `=` the data ends in. So the number of image bytes can be worked out from the length of the
   * ciphertext alone (sealedBytes), exactly, without the type or the size being readable: the total limit is
   * counted the same way for a locked note as for an open one.
   */
  function sealedText(entry) {
    const e = validateEntry(entry);
    if (!e) return null;
    const json = JSON.stringify({ id: e.id, mime: e.mime, w: e.w, h: e.h, data: e.data });
    const pad = e.data.endsWith('==') ? 2 : (e.data.endsWith('=') ? 1 : 0);
    const length = SEALED_HEAD + e.data.length + pad;
    return json.length <= length ? json + ' '.repeat(length - json.length) : null;
  }

  /**
   * The entry inside an opened image ciphertext, or null. It must be a valid entry and carry the id it is stored
   * under, so a ciphertext moved to another id of the same note is refused.
   */
  function openSealed(text, id) {
    if (typeof text !== 'string' || text.length > SEALED_TEXT_MAX || !isId(id)) return null;
    let raw;
    try { raw = JSON.parse(text); } catch (err) {
      if (err instanceof SyntaxError) return null;
      throw err;
    }
    const e = validateEntry(raw);
    return e && e.id === id ? e : null;
  }

  /**
   * How many image bytes a ciphertext (its Base64 text) holds, from its length alone: exact for a ciphertext of
   * sealedText (AES-GCM adds a 16-byte tag). Nothing is decrypted. A length sealedText cannot give is counted
   * generously, never as less than it could hold.
   */
  function sealedBytes(cipherData) {
    const over = base64Bytes(cipherData) - 16 - SEALED_HEAD; // the data's characters plus its padding count
    if (!(over >= 4)) return 0;
    const pad = over % 4;
    if (pad === 3) return Math.ceil(over / 4) * 3;
    return ((over - pad) / 4) * 3 - pad;
  }

  /** The bytes an image entry counts for: a plain one by its data, a sealed one ({ id, cipher }) by its ciphertext's length. */
  function entryBytesCount(e) {
    if (!isObj(e)) return 0;
    if (typeof e.data === 'string') return base64Bytes(e.data);
    if (isObj(e.cipher) && typeof e.cipher.data === 'string') return sealedBytes(e.cipher.data);
    return 0;
  }

  const listOf = (note) => (isObj(note) && Array.isArray(note.images) ? note.images : []);

  /** The bytes of all images of a list of notes and of the bin ({ note, deletedAt } entries). */
  function usedBytes(notes, trash) {
    let sum = 0;
    for (const n of Array.isArray(notes) ? notes : []) for (const e of listOf(n)) sum += entryBytesCount(e);
    for (const t of Array.isArray(trash) ? trash : []) for (const e of listOf(isObj(t) ? t.note : null)) sum += entryBytesCount(e);
    return sum;
  }

  /**
   * May one more image of `size` bytes join a note that holds `count` images, when `used` bytes of images are
   * stored in all? null when it may, else the reason: 'too-big', 'per-note' or 'total'.
   */
  function addProblem({ count, used, size }) {
    if (!Number.isSafeInteger(size) || size < 1 || size > LIMITS.imageBytes) return 'too-big';
    if (!Number.isSafeInteger(count) || count < 0 || count >= LIMITS.perNote) return 'per-note';
    if (!Number.isSafeInteger(used) || used < 0 || used + size > LIMITS.totalBytes) return 'total';
    return null;
  }

  /**
   * Which of `entries` can be copied into a note that holds `count` images, with `used` bytes stored in all:
   * in order, each one that fits the limits. { kept, left }: the entries taken and how many were left out.
   * Entries with an id already taken (or in `taken`) are skipped without counting as left out.
   */
  function fitCopies(entries, { count = 0, used = 0, taken = null } = {}) {
    const kept = [];
    let left = 0;
    const seen = new Set(taken instanceof Set ? taken : []);
    let c = Number.isSafeInteger(count) && count >= 0 ? count : LIMITS.perNote;
    let u = Number.isSafeInteger(used) && used >= 0 ? used : LIMITS.totalBytes;
    for (const e of Array.isArray(entries) ? entries : []) {
      if (!isObj(e) || !isId(e.id) || seen.has(e.id)) continue;
      const size = entryBytesCount(e);
      if (addProblem({ count: c, used: u, size })) { left++; continue; }
      seen.add(e.id);
      kept.push(e);
      c++;
      u += size;
    }
    return { kept, left };
  }

  /**
   * The total limit applied to image lists given in order of importance (the notes changed last first, then the
   * bin): lists are kept whole until the total is reached; the image that passes it and every image after it is
   * dropped. Returns { lists, dropped }: a list that loses nothing is the same array.
   */
  function capTotal(lists, max = LIMITS.totalBytes) {
    const out = [];
    let used = 0;
    let dropped = 0;
    let full = false;
    for (const list of Array.isArray(lists) ? lists : []) {
      const all = Array.isArray(list) ? list : [];
      if (full) { dropped += all.length; out.push(all.length ? [] : all); continue; }
      let keep = all.length;
      for (let i = 0; i < all.length; i++) {
        const size = entryBytesCount(all[i]);
        if (used + size > max) { keep = i; full = true; break; }
        used += size;
      }
      dropped += all.length - keep;
      out.push(keep === all.length ? all : all.slice(0, keep));
    }
    return { lists: out, dropped };
  }

  // ------------------------------------------------------------ references

  const REF_SCAN_RE = /cyberpad-image:([0-9a-f]{32})(?![0-9a-f])/g;
  const MAX_REFS = 100000;

  /** The image ids a text mentions, anywhere in it (wider than what the preview shows, so nothing in use is lost). */
  function refsIn(text, into = new Set()) {
    if (typeof text !== 'string' || !text.includes(SCHEME)) return into;
    REF_SCAN_RE.lastIndex = 0;
    let m;
    let n = 0;
    while (n++ < MAX_REFS && (m = REF_SCAN_RE.exec(text))) into.add(m[1]);
    return into;
  }

  /** The ids mentioned by a note's text (`body`: for an encrypted note, its decrypted text) or by any of its earlier versions. */
  function referencedIds(body, history) {
    const ids = refsIn(body);
    for (const s of Array.isArray(history) ? history : []) if (isObj(s)) refsIn(s.body, ids);
    return ids;
  }

  /** `images` without the entries that neither the text nor an earlier version mentions: { kept, removed }. The same array when nothing goes. */
  function dropUnused(images, body, history) {
    const all = Array.isArray(images) ? images : [];
    if (!all.length) return { kept: all, removed: 0 };
    const ids = referencedIds(body, history);
    const kept = all.filter((e) => isObj(e) && ids.has(e.id));
    return kept.length === all.length ? { kept: all, removed: 0 } : { kept, removed: all.length - kept.length };
  }

  /**
   * Unused images over a set of notes. `notes` is a list of { images, body, history }; `body` is the text that can
   * be read (for an encrypted note its decrypted text) or null for a locked note, which is left alone. An image
   * goes only when neither its own note's text or earlier versions mention its id, nor the text or earlier
   * versions of any other note that can be read (a reference moved to another note keeps the picture where it
   * is). Returns one { kept, removed } per note, `kept` being the same array when nothing goes.
   */
  function pruneUnused(notes) {
    const list = Array.isArray(notes) ? notes : [];
    const refs = list.map((n) => (isObj(n) && typeof n.body === 'string' ? referencedIds(n.body, n.history) : null));
    return list.map((n, i) => {
      const all = isObj(n) && Array.isArray(n.images) ? n.images : [];
      if (!all.length || refs[i] === null) return { kept: all, removed: 0 };
      const kept = all.filter((e) => {
        if (!isObj(e)) return false;
        if (refs[i].has(e.id)) return true;
        for (let k = 0; k < refs.length; k++) if (k !== i && refs[k] !== null && refs[k].has(e.id)) return true;
        return false;
      });
      return kept.length === all.length ? { kept: all, removed: 0 } : { kept, removed: all.length - kept.length };
    });
  }

  /**
   * Before a report is built from several notes: which picture each image id in their texts stands for. `sources`
   * is a list of { body, images } (`images`: the readable entries of that note). An id is resolved from the note
   * whose own text mentions it and which holds it. When two such notes hold different pictures under one id, each
   * of them gets a fresh id for it, written into its text here, so in the report every reference still shows the
   * picture it showed in its note. Returns { bodies, lookup }: the texts to build the report from, in order, and a
   * Map from id to entry (with the fresh id where one was given).
   */
  function resolveSources(sources, makeId = newId) {
    const list = Array.isArray(sources) ? sources : [];
    const held = list.map((src) => {
      const map = new Map();
      if (!isObj(src) || typeof src.body !== 'string') return map;
      const ids = refsIn(src.body);
      for (const e of Array.isArray(src.images) ? src.images : []) {
        if (isObj(e) && isId(e.id) && typeof e.data === 'string' && ids.has(e.id) && !map.has(e.id)) map.set(e.id, e);
      }
      return map;
    });
    const first = new Map();   // id -> the first entry seen under it
    const clash = new Set();   // ids under which the notes hold different pictures
    for (const map of held) {
      for (const [id, e] of map) {
        const seen = first.get(id);
        if (!seen) first.set(id, e);
        else if (seen.data !== e.data || seen.mime !== e.mime || seen.w !== e.w || seen.h !== e.h) clash.add(id);
      }
    }
    const lookup = new Map();
    for (const [id, e] of first) if (!clash.has(id)) lookup.set(id, e);
    const bodies = list.map((src, i) => {
      const body = isObj(src) && typeof src.body === 'string' ? src.body : '';
      const swap = new Map();
      for (const [id, e] of held[i]) {
        if (!clash.has(id)) continue;
        const fresh = makeId();
        if (!isId(fresh) || lookup.has(fresh) || first.has(fresh)) continue; // no usable id: the reference stays, without a picture
        swap.set(id, fresh);
        lookup.set(fresh, { id: fresh, mime: e.mime, w: e.w, h: e.h, data: e.data });
      }
      return swap.size ? body.replace(REF_SCAN_RE, (whole, id) => (swap.has(id) ? SCHEME + swap.get(id) : whole)) : body;
    });
    return { bodies, lookup };
  }

  // eslint-disable-next-line no-control-regex
  const ALT_BAD_RE = /[\u0000-\u001f\u007f[\]\\]/g;

  /** A description that is safe inside the brackets: no brackets, backslashes or control characters, at most LIMITS.alt. */
  function cleanAlt(alt) {
    if (typeof alt !== 'string') return 'image';
    const s = alt.slice(0, LIMITS.alt * 4).replace(ALT_BAD_RE, ' ').replace(/\s+/g, ' ').trim().slice(0, LIMITS.alt);
    return s || 'image';
  }

  /** The Markdown that shows an image: `![description](cyberpad-image:<id>)`, or '' for a bad id. */
  function reference(id, alt = 'image') {
    return isId(id) ? `![${cleanAlt(alt)}](${SCHEME}${id})` : '';
  }

  const REF_FORM_RE = /!\[([^[\]\n]{0,200})\]\(cyberpad-image:([0-9a-f]{32})\)/g;

  const EXPORT_LINE_MAX = 5000; // a longer line is plain text in the preview, so nothing in it is a picture
  const FENCE_OPEN_RE = /^\s{0,3}(`{3,}|~{3,})\s*([\w+#.-]{0,30})\s*$/; // as the Markdown parser's
  const QUOTE_MARKS_RE = /^(?:\s{0,3}>\s?){1,8}/;
  // In order: an escaped character, a code span, the image form. Only the last is ever rewritten.
  const EXPORT_RE = /\\[^\n]|`[^`\n]+`|!\[([^[\]\n]{0,200})\]\(cyberpad-image:([0-9a-f]{32})\)/g;

  /**
   * For an exported Markdown file: every image reference the preview shows as a picture, and whose id
   * `lookup(id)` knows (it returns { mime, data } of a checked entry, or null), becomes a `data:` address, so the
   * file is complete on its own. A reference inside a code span or a fenced code block, after a backslash, or on
   * a line too long to be parsed is text in the preview and stays text here; so does one with an unknown id.
   * { text, count, added }: the new text, how many references were rewritten and how many characters that added
   * (what a dialog may say before the export, from the same pass). Only the two stored types are ever written.
   */
  function inlineData(text, lookup) {
    const same = { text: typeof text === 'string' ? text : '', count: 0, added: 0 };
    if (typeof text !== 'string' || typeof lookup !== 'function' || !text.includes(SCHEME)) return same;
    let count = 0;
    let fence = null; // inside a fenced block: { ch, len }
    const lines = text.split('\n');
    for (let k = 0; k < lines.length; k++) {
      const line = lines[k];
      const bare = line.replace(QUOTE_MARKS_RE, ''); // a fence inside a quote is a fence too
      if (fence) {
        const t = bare.trim();
        if (t.length >= fence.len && t[0] === fence.ch && t === fence.ch.repeat(t.length)) fence = null;
        continue;
      }
      const open = FENCE_OPEN_RE.exec(bare);
      if (open) { fence = { ch: open[1][0], len: open[1].length }; continue; }
      if (line.length > EXPORT_LINE_MAX || !line.includes(SCHEME)) continue;
      lines[k] = line.replace(EXPORT_RE, (whole, alt, id) => {
        if (id === undefined) return whole;
        const e = lookup(id);
        if (!isObj(e) || !isMime(e.mime) || !isBase64(e.data, DATA_MAX)) return whole;
        count++;
        return `![${alt}](data:${e.mime};base64,${e.data})`;
      });
    }
    if (!count) return same;
    const out = lines.join('\n');
    return { text: out, count, added: out.length - text.length };
  }

  /**
   * A text without the ids of its image references (`cyberpad-image:` stays), for tools that look for hashes: an
   * image id is 32 hex characters and would otherwise be listed as an MD5 value.
   */
  function withoutRefIds(text) {
    if (typeof text !== 'string' || !text.includes(SCHEME)) return typeof text === 'string' ? text : '';
    return text.replace(REF_SCAN_RE, SCHEME);
  }

  const TITLE_LINES = 50;

  /**
   * The first lines of a note as its title is read from them: an image reference counts as its description, so a
   * note that starts with a picture is named by the description, or by the next line when there is none.
   */
  function titleSource(body) {
    if (typeof body !== 'string') return '';
    const head = body.split('\n', TITLE_LINES).join('\n');
    return head.includes(SCHEME) ? head.replace(REF_FORM_RE, (whole, alt) => alt.trim()) : head;
  }

  const LEFT_OUT = Object.freeze({
    en: (n) => `Images left out: ${n} did not fit within the limits for images.`,
    it: (n) => (n === 1 ? 'Immagini escluse: 1 non rientra nei limiti per le immagini.' : `Immagini escluse: ${n} non rientrano nei limiti per le immagini.`),
  });

  /** The closing line of a report that could not take every image, in English or Italian; '' when none was left out. */
  function leftOutLine(n, lang = 'en') {
    if (!Number.isSafeInteger(n) || n < 1) return '';
    return (hasOwn(LEFT_OUT, lang) ? LEFT_OUT[lang] : LEFT_OUT.en)(n);
  }

  // -------------------------------------------------------- blob addresses

  /**
   * The registry of the `blob:` addresses made for images, so that none outlives a lock. `create(key)` makes an
   * address (or returns null) and `revoke(address)` releases one; both are given by the page.
   *   get(key, slot)   the address for a key (`<note id>:<image id>`), made once and reused; it is marked as in
   *                    use by `slot` (the preview, the reference pane, the larger view). A key no address could
   *                    be made for gives null without another try, until its note or everything is released
   *   begin(slot)      a slot is about to be drawn again: it uses nothing until get says so
   *   end(slot)        a slot is gone (a dialog closed): it uses nothing any more
   *   sweep()          releases every address no slot uses
   *   releaseNote(id)  releases every address of one note, in use or not
   *   releaseAll()     releases everything: after it, size() is 0
   */
  function createUrlRegistry({ create, revoke }) {
    const urls = new Map();   // key -> address
    const slots = new Map();  // slot -> Set of keys
    const failed = new Set(); // keys no address could be made for: not tried again on every drawing
    const MAX_FAILED = 1000;
    const drop = (key) => {
      const url = urls.get(key);
      urls.delete(key);
      for (const set of slots.values()) set.delete(key);
      if (url !== undefined) { try { revoke(url); } catch (err) { /* releasing is best effort; the address is forgotten either way */ } }
    };
    return {
      get(key, slot) {
        if (typeof key !== 'string' || typeof slot !== 'string') return null;
        if (failed.has(key)) return null;
        let url = urls.get(key);
        if (url === undefined) {
          url = create(key);
          if (typeof url !== 'string' || !url.startsWith('blob:')) { // anything but a blob address is never handed out
            if (failed.size >= MAX_FAILED) failed.clear();
            failed.add(key);
            return null;
          }
          urls.set(key, url);
        }
        if (!slots.has(slot)) slots.set(slot, new Set());
        slots.get(slot).add(key);
        return url;
      },
      begin(slot) { slots.set(slot, new Set()); },
      end(slot) { slots.delete(slot); },
      sweep() {
        const used = new Set();
        for (const set of slots.values()) for (const k of set) used.add(k);
        for (const key of [...urls.keys()]) if (!used.has(key)) drop(key);
      },
      releaseNote(noteId) {
        if (typeof noteId !== 'string' || !noteId) return;
        for (const key of [...urls.keys()]) if (key.startsWith(`${noteId}:`)) drop(key);
        for (const key of [...failed]) if (key.startsWith(`${noteId}:`)) failed.delete(key);
      },
      releaseAll() {
        for (const key of [...urls.keys()]) drop(key);
        slots.clear();
        failed.clear();
      },
      size: () => urls.size,
      keys: () => [...urls.keys()],
    };
  }

  return {
    LIMITS, MIMES, SCHEME, DATA_MAX, SEALED_TEXT_MAX, CIPHER_DATA_MAX,
    isId, isMime, newId, sniff, readPngSize, readJpegSize, readSize,
    fileSizeOk, dimensionsOk, inspect, targetSize, decodedMatches, checkEncoded, reasonText,
    toBase64, fromBase64, isBase64, base64Bytes,
    validateEntry, entryBytes, sealedText, openSealed, sealedBytes, entryBytesCount,
    pngWhole, jpegWhole, isWhole, importedBytes,
    usedBytes, addProblem, fitCopies, capTotal,
    refsIn, referencedIds, dropUnused, pruneUnused, resolveSources, cleanAlt, reference, inlineData, leftOutLine, withoutRefIds, titleSource,
    createUrlRegistry,
  };
});
