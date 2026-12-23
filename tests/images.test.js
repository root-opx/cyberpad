'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const images = require('../js/core/images.js');
const markdown = require('../js/core/markdown.js');
const vault = require('../js/core/vault.js');
const { png, jpeg, entry, b64, hexId } = require('./fixtures/make-images.js');

const root = path.join(__dirname, '..');
const read = (...p) => fs.readFileSync(path.join(root, ...p), 'utf8');
const core = read('js', 'core', 'images.js');

const MB = 1024 * 1024;
const A = hexId(0xa1);
const B = hexId(0xb2);
const C = hexId(0xc3);
const bytesOf = (...list) => new Uint8Array(list);
const ms = (fn) => { const t0 = process.hrtime.bigint(); fn(); return Number(process.hrtime.bigint() - t0) / 1e6; };

// ------------------------------------------------------------------ limits

test('the limits are the approved ones and cannot be changed', () => {
  assert.deepEqual({ ...images.LIMITS }, {
    fileBytes: 10 * MB, side: 8192, pixels: 40000000, scaleSide: 2560, imageBytes: 2 * MB,
    perNote: 200, totalBytes: 20 * MB, alt: 200, importImages: 2000, jpegQuality: 0.85,
  });
  assert.ok(Object.isFrozen(images.LIMITS));
  assert.deepEqual([...images.MIMES], ['image/png', 'image/jpeg']);
  assert.ok(Object.isFrozen(images.MIMES));
  assert.equal(images.SCHEME, 'cyberpad-image:');
});

// -------------------------------------------------------------- signatures

test('the test images are real: the PNG has valid chunks and pixels, the JPEG a complete baseline structure', () => {
  const p = png();
  assert.equal(Buffer.from(p.subarray(12, 16)).toString('latin1'), 'IHDR');
  const idat = Buffer.from(p).indexOf('IDAT');
  const len = Buffer.from(p).readUInt32BE(idat - 4);
  assert.deepEqual([...zlib.inflateSync(Buffer.from(p.subarray(idat + 4, idat + 4 + len)))], [0, 0x12, 0x34, 0x56, 0xff]);
  const j = jpeg();
  assert.deepEqual([...j.subarray(0, 4)], [0xff, 0xd8, 0xff, 0xe0]);
  assert.deepEqual([...j.subarray(-2)], [0xff, 0xd9]);
});

test('sniff: PNG and JPEG by their first bytes, and nothing else', () => {
  assert.equal(images.sniff(png()), 'image/png');
  assert.equal(images.sniff(jpeg()), 'image/jpeg');
  const others = {
    gif: 'GIF89a\x01\x00\x01\x00',
    webp: 'RIFF\x24\x00\x00\x00WEBPVP8 ',
    bmp: 'BM\x46\x00\x00\x00\x00\x00',
    ico: '\x00\x00\x01\x00\x01\x00\x10\x10',
    svg: '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
    svgXml: '<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg"/>',
    html: '<!doctype html><img src=x onerror=alert(1)>',
    tiff: 'II*\x00\x08\x00\x00\x00',
    avif: '\x00\x00\x00\x20ftypavif',
    pdf: '%PDF-1.7',
    empty: '',
  };
  for (const [name, text] of Object.entries(others)) assert.equal(images.sniff(Uint8Array.from(Buffer.from(text, 'latin1'))), null, name);
});

test('sniff: near misses of the two signatures are not images', () => {
  const p = png();
  for (let i = 0; i < 8; i++) {
    const bad = p.slice();
    bad[i] ^= 0x01;
    assert.equal(images.sniff(bad), null, `PNG signature byte ${i}`);
  }
  assert.equal(images.sniff(p.subarray(0, 7)), null, 'a cut PNG signature');
  assert.equal(images.sniff(bytesOf(0xff, 0xd8)), null, 'two bytes of a JPEG');
  assert.equal(images.sniff(bytesOf(0xff, 0xd8, 0x00)), null);
  assert.equal(images.sniff(bytesOf(0xff, 0xd9, 0xff)), null);
  assert.equal(images.sniff(bytesOf(0xd8, 0xff, 0xff)), null);
  // What is not a Uint8Array is not looked at: a string, an array, a buffer of another kind, nothing.
  for (const v of [null, undefined, 'x', [0x89, 0x50], {}, 7, new ArrayBuffer(8), new Uint16Array(8)]) assert.equal(images.sniff(v), null);
});

test('the type never comes from a name or a reported type: the module takes bytes only', () => {
  // A GIF "renamed to .png" is still a GIF to inspect(), and an SVG is refused whatever it is called.
  const gif = Uint8Array.from(Buffer.from('GIF89a\x01\x00\x01\x00\x00\x00\x00;', 'latin1'));
  assert.deepEqual(images.inspect(gif), { ok: false, reason: 'type' });
  const svg = Uint8Array.from(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>'));
  assert.deepEqual(images.inspect(svg), { ok: false, reason: 'type' });
  assert.doesNotMatch(core, /\.name\b|\.type\b|endsWith\('\.(png|jpe?g)'\)/, 'no file name or reported type is read in the module');
});

// ---------------------------------------------------------- header parsing

test('readSize: width and height from a PNG header and a JPEG frame header', () => {
  assert.deepEqual(images.readSize(png()), { mime: 'image/png', w: 1, h: 1 });
  assert.deepEqual(images.readSize(png({ w: 1920, h: 1080 })), { mime: 'image/png', w: 1920, h: 1080 });
  assert.deepEqual(images.readSize(jpeg()), { mime: 'image/jpeg', w: 8, h: 8 });
  assert.deepEqual(images.readSize(jpeg({ w: 4032, h: 3024 })), { mime: 'image/jpeg', w: 4032, h: 3024 });
  // Extended and progressive frames are read too; a JPEG with three or four components as well.
  assert.deepEqual(images.readSize(jpeg({ sof: 0xc1, w: 10, h: 20 })), { mime: 'image/jpeg', w: 10, h: 20 });
  assert.deepEqual(images.readSize(jpeg({ sof: 0xc2, w: 10, h: 20, components: 3 })), { mime: 'image/jpeg', w: 10, h: 20 });
  assert.deepEqual(images.readSize(jpeg({ components: 4 })), { mime: 'image/jpeg', w: 8, h: 8 });
  // Metadata before the frame header (EXIF, a comment, several large blocks) is stepped over.
  const exif = [0xe1, [...Buffer.from('Exif\0\0'), ...new Array(60000).fill(0x41)]];
  assert.deepEqual(images.readSize(jpeg({ w: 640, h: 480, before: [exif, exif, [0xfe, [...Buffer.from('a comment')]]] })), { mime: 'image/jpeg', w: 640, h: 480 });
  // Fill bytes before a marker are allowed by the format.
  const j = jpeg();
  const filled = new Uint8Array([...j.subarray(0, 2), 0xff, 0xff, 0xff, ...j.subarray(2)]);
  assert.deepEqual(images.readSize(filled), { mime: 'image/jpeg', w: 8, h: 8 });
});

test('readSize: a truncated file gives null at every length', () => {
  for (const whole of [png(), jpeg()]) {
    const full = images.readSize(whole);
    assert.ok(full);
    let nulls = 0;
    for (let n = 0; n < whole.length; n++) {
      const r = images.readSize(whole.subarray(0, n));
      if (r === null) nulls++;
      else assert.deepEqual(r, full, `cut at ${n}: a size is only ever the header's own`);
    }
    assert.ok(nulls >= 29, 'the first bytes alone are never enough');
  }
  // A JPEG cut anywhere before its scan has no size at all.
  const j = jpeg();
  const scan = Buffer.from(j).indexOf(Buffer.from([0xff, 0xda]));
  for (let n = 0; n < scan + 4; n++) assert.equal(images.readSize(j.subarray(0, n)), null, `cut at ${n}`);
});

test('readSize: zero, negative-looking and impossible sizes', () => {
  assert.equal(images.readSize(png({ w: 0, h: 10 })), null);
  assert.equal(images.readSize(png({ w: 10, h: 0 })), null);
  assert.equal(images.readSize(png({ w: 0x80000000, h: 1 })), null, 'over the format\'s own limit');
  assert.equal(images.readSize(png({ w: 0xffffffff, h: 0xffffffff })), null);
  assert.equal(images.readSize(jpeg({ w: 0, h: 8 })), null);
  assert.equal(images.readSize(jpeg({ w: 8, h: 0 })), null, 'a height given later by another marker is not accepted');
});

test('readSize: a PNG whose header is not what the format allows', () => {
  assert.equal(images.readSize(png({ depth: 3 })), null);
  assert.equal(images.readSize(png({ color: 5 })), null);
  assert.equal(images.readSize(png({ color: 2, depth: 4 })), null);
  assert.equal(images.readSize(png({ compression: 1 })), null);
  assert.equal(images.readSize(png({ filter: 1 })), null);
  assert.equal(images.readSize(png({ interlace: 2 })), null);
  assert.deepEqual(images.readSize(png({ interlace: 1 })), { mime: 'image/png', w: 1, h: 1 });
  const p = png();
  const notFirst = p.slice();
  notFirst[12] = 0x74; // the first chunk is not IHDR
  assert.equal(images.readSize(notFirst), null);
  const badLen = p.slice();
  badLen[11] = 14; // IHDR is always 13 bytes
  assert.equal(images.readSize(badLen), null);
});

test('readSize: a JPEG that could show a decoder another size than the one read is refused', () => {
  // Two frame headers: which one a decoder uses is not something to guess.
  assert.equal(images.readSize(jpeg({ w: 8, h: 8, secondFrame: { w: 30000, h: 30000 } })), null);
  // Frame kinds browsers do not decode (lossless, arithmetic, hierarchical), 12-bit samples, odd component counts.
  for (const sof of [0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]) assert.equal(images.readSize(jpeg({ sof })), null, sof.toString(16));
  assert.equal(images.readSize(jpeg({ precision: 12 })), null);
  assert.equal(images.readSize(jpeg({ components: 2 })), null);
  assert.equal(images.readSize(jpeg({ components: 5 })), null);
  // Structure: a segment longer than the file, a length under two, stray bytes, a second start, an end before the scan.
  const j = jpeg();
  const at = Buffer.from(j).indexOf(Buffer.from([0xff, 0xdb]));
  const long = j.slice(); long[at + 2] = 0xff; long[at + 3] = 0xff;
  assert.equal(images.readSize(long), null);
  const short = j.slice(); short[at + 2] = 0; short[at + 3] = 1;
  assert.equal(images.readSize(short), null);
  const stray = new Uint8Array([...j.subarray(0, at), 0x00, ...j.subarray(at)]);
  assert.equal(images.readSize(stray), null);
  for (const marker of [0xd8, 0xd9, 0xd0, 0xd7, 0x01, 0x00]) {
    assert.equal(images.readSize(new Uint8Array([...j.subarray(0, at), 0xff, marker, ...j.subarray(at)])), null, marker.toString(16));
  }
  // No frame header before the scan, or no scan at all.
  const sofAt = Buffer.from(j).indexOf(Buffer.from([0xff, 0xc0]));
  const dhtAt = Buffer.from(j).indexOf(Buffer.from([0xff, 0xc4]));
  assert.equal(images.readSize(new Uint8Array([...j.subarray(0, sofAt), ...j.subarray(dhtAt)])), null);
  const sosAt = Buffer.from(j).indexOf(Buffer.from([0xff, 0xda]));
  assert.equal(images.readSize(j.subarray(0, sosAt)), null);
});

test('inspect: size limit, type, header and dimensions, in that order, before anything is decoded', () => {
  assert.deepEqual(images.inspect(png({ w: 800, h: 600 })), { ok: true, mime: 'image/png', w: 800, h: 600 });
  assert.deepEqual(images.inspect(jpeg({ w: 800, h: 600 })), { ok: true, mime: 'image/jpeg', w: 800, h: 600 });
  // The largest allowed: 8,192 on a side, 40 megapixels in all.
  assert.equal(images.inspect(png({ w: 8192, h: 4882 })).ok, true);
  assert.deepEqual(images.inspect(png({ w: 8192, h: 4883 })), { ok: false, reason: 'dimensions' }, 'over 40 megapixels');
  assert.deepEqual(images.inspect(png({ w: 8193, h: 1 })), { ok: false, reason: 'dimensions' });
  assert.deepEqual(images.inspect(png({ w: 1, h: 8193 })), { ok: false, reason: 'dimensions' });
  assert.deepEqual(images.inspect(png({ w: 10000, h: 100 })), { ok: false, reason: 'dimensions' }, 'the 10,000-pixel-wide PNG of the manual checks');
  assert.deepEqual(images.inspect(jpeg({ w: 65535, h: 65535 })), { ok: false, reason: 'dimensions' }, 'a decompression bomb by its header');
  assert.deepEqual(images.inspect(png({ w: 0x7fffffff, h: 0x7fffffff })), { ok: false, reason: 'dimensions' });
  // A lying or broken header.
  assert.deepEqual(images.inspect(png({ w: 0, h: 0 })), { ok: false, reason: 'header' });
  assert.deepEqual(images.inspect(png().subarray(0, 20)), { ok: false, reason: 'header' });
  assert.deepEqual(images.inspect(jpeg().subarray(0, 40)), { ok: false, reason: 'header' });
  // Not an image, empty, not bytes.
  assert.deepEqual(images.inspect(new Uint8Array(0)), { ok: false, reason: 'type' });
  assert.deepEqual(images.inspect(new Uint8Array(64)), { ok: false, reason: 'type' });
  for (const v of [null, undefined, 'PNG', {}, [1, 2, 3]]) assert.deepEqual(images.inspect(v), { ok: false, reason: 'type' });
  // The file size limit: 10 MB, checked first (a 12 MB PNG is refused for its size).
  const big = new Uint8Array(12 * MB);
  big.set(png());
  assert.deepEqual(images.inspect(big), { ok: false, reason: 'too-large' });
  const edge = new Uint8Array(10 * MB);
  edge.set(png());
  assert.equal(images.inspect(edge).ok, true);
  assert.equal(images.fileSizeOk(10 * MB), true);
  assert.equal(images.fileSizeOk(10 * MB + 1), false);
  for (const v of [0, -1, 1.5, NaN, Infinity, '10', null, undefined]) assert.equal(images.fileSizeOk(v), false, String(v));
});

test('hostile 10 MB buffers are answered within a time bound, and nothing throws', () => {
  const size = 10 * MB;
  const make = (fill, head) => { const b = new Uint8Array(size); if (fill) b.fill(fill); b.set(head); return b; };
  const j = jpeg();
  const sofAt = Buffer.from(j).indexOf(Buffer.from([0xff, 0xc0]));
  const tiny = new Uint8Array(size); // 2.5 million empty segments, no frame header
  tiny.set([0xff, 0xd8]);
  for (let i = 2; i + 4 <= size; i += 4) { tiny[i] = 0xff; tiny[i + 1] = 0xfe; tiny[i + 2] = 0; tiny[i + 3] = 2; }
  const cases = {
    'all zero': new Uint8Array(size),
    'all 0xFF after a JPEG start (fill bytes to the end)': make(0xff, [0xff, 0xd8]),
    'a JPEG start, then zeros': make(0, [0xff, 0xd8, 0xff]),
    'the JPEG header up to its frame, then 0xFF': make(0xff, j.subarray(0, sofAt)),
    'millions of empty segments': tiny,
    'a PNG signature, then 0xFF': make(0xff, png().subarray(0, 8)),
    'a PNG, then 10 MB of anything': make(0x41, png()),
    random: (() => { const b = new Uint8Array(size); for (let i = 0; i < size; i += 65536) globalThis.crypto.getRandomValues(b.subarray(i, i + 65536)); return b; })(),
  };
  for (const [name, bytes] of Object.entries(cases)) {
    let out;
    const t = ms(() => { out = [images.sniff(bytes), images.readSize(bytes), images.inspect(bytes)]; });
    // Typically a few ms; the limit is wide so a busy machine does not fail it, and a quadratic pass still does.
    assert.ok(t < 2000, `${name} took ${t} ms`);
    assert.equal(typeof out[2].ok, 'boolean', name);
  }
  assert.equal(images.inspect(cases['a PNG, then 10 MB of anything']).ok, true, 'only the header is read: appended bytes do not matter here, and are gone after re-encoding');
});

test('random bytes after each signature never throw and never give a size outside the header\'s range', () => {
  const heads = [png().subarray(0, 8), bytesOf(0xff, 0xd8, 0xff)];
  for (let i = 0; i < 4000; i++) {
    const body = globalThis.crypto.getRandomValues(new Uint8Array(1 + (i % 300)));
    const bytes = new Uint8Array([...heads[i % 2], ...body]);
    const size = images.readSize(bytes);
    if (size) {
      assert.ok(Number.isSafeInteger(size.w) && Number.isSafeInteger(size.h) && size.w >= 1 && size.h >= 1);
      assert.ok(size.w <= 0x7fffffff && size.h <= 0x7fffffff);
    }
    const res = images.inspect(bytes);
    if (res.ok) assert.ok(res.w <= 8192 && res.h <= 8192 && res.w * res.h <= 40000000);
  }
});

// ------------------------------------------------- re-encoding decisions

test('targetSize: the longer side is at most 2,560 pixels and the shape is kept', () => {
  assert.deepEqual(images.targetSize(800, 600), { w: 800, h: 600 });
  assert.deepEqual(images.targetSize(2560, 2560), { w: 2560, h: 2560 });
  assert.deepEqual(images.targetSize(5120, 2880), { w: 2560, h: 1440 });
  assert.deepEqual(images.targetSize(2880, 5120), { w: 1440, h: 2560 });
  assert.deepEqual(images.targetSize(8192, 1), { w: 2560, h: 1 }, 'never a zero side');
  assert.deepEqual(images.targetSize(1, 8192), { w: 1, h: 2560 });
  for (const [w, h] of [[0, 1], [1, 0], [8193, 1], [8192, 8192], [-1, 5], [1.5, 2], [NaN, 1], ['8', 8]]) assert.equal(images.targetSize(w, h), null, `${w}x${h}`);
  for (let i = 0; i < 500; i++) {
    const w = 1 + Math.floor(Math.random() * 8192);
    const h = Math.max(1, Math.floor(Math.random() * Math.min(8192, Math.floor(40000000 / w))));
    const t = images.targetSize(w, h);
    assert.ok(t && t.w >= 1 && t.h >= 1 && t.w <= 2560 && t.h <= 2560 && Number.isInteger(t.w) && Number.isInteger(t.h), `${w}x${h}`);
  }
});

test('decodedMatches: the decoded size must be the header\'s (a JPEG may be turned)', () => {
  assert.equal(images.decodedMatches({ w: 640, h: 480 }, 640, 480), true);
  assert.equal(images.decodedMatches({ w: 640, h: 480 }, 480, 640), true);
  assert.equal(images.decodedMatches({ w: 640, h: 480 }, 641, 480), false);
  assert.equal(images.decodedMatches({ w: 640, h: 480 }, 30000, 30000), false);
  assert.equal(images.decodedMatches(null, 1, 1), false);
});

test('checkEncoded: the re-encoded bytes must be the wanted type, within 2 MB, and of exactly the wanted size', () => {
  assert.deepEqual(images.checkEncoded('image/png', png({ w: 300, h: 200 }), 300, 200), { ok: true });
  assert.deepEqual(images.checkEncoded('image/jpeg', jpeg({ w: 300, h: 200 }), 300, 200), { ok: true });
  // A canvas that fell back to another type, or produced another size, is refused.
  assert.deepEqual(images.checkEncoded('image/jpeg', png({ w: 300, h: 200 }), 300, 200), { ok: false, reason: 'encode' });
  assert.deepEqual(images.checkEncoded('image/png', jpeg({ w: 300, h: 200 }), 300, 200), { ok: false, reason: 'encode' });
  assert.deepEqual(images.checkEncoded('image/png', png({ w: 301, h: 200 }), 300, 200), { ok: false, reason: 'encode' });
  assert.deepEqual(images.checkEncoded('image/png', png({ w: 2561, h: 1 }), 2561, 1), { ok: false, reason: 'encode' }, 'never larger than the stored limit');
  assert.deepEqual(images.checkEncoded('image/png', new Uint8Array(0), 1, 1), { ok: false, reason: 'encode' });
  assert.deepEqual(images.checkEncoded('image/svg+xml', png(), 1, 1), { ok: false, reason: 'encode' });
  assert.deepEqual(images.checkEncoded('image/gif', png(), 1, 1), { ok: false, reason: 'encode' });
  assert.deepEqual(images.checkEncoded('image/png', 'not bytes', 1, 1), { ok: false, reason: 'encode' });
  // Size: exactly 2 MB passes, one byte more does not.
  const at = png({ size: 2 * MB });
  assert.equal(at.length, 2 * MB);
  assert.deepEqual(images.checkEncoded('image/png', at, 1, 1), { ok: true });
  assert.deepEqual(images.checkEncoded('image/png', png({ size: 2 * MB + 1 }), 1, 1), { ok: false, reason: 'too-big' });
  // What a canvas gives is one whole picture; anything else is refused before it is stored.
  assert.deepEqual(images.checkEncoded('image/png', png({ w: 300, h: 200, extra: [0] }), 300, 200), { ok: false, reason: 'encode' });
  assert.deepEqual(images.checkEncoded('image/jpeg', jpeg({ w: 300, h: 200, extra: [0] }), 300, 200), { ok: false, reason: 'encode' });
  assert.deepEqual(images.checkEncoded('image/jpeg', jpeg({ w: 300, h: 200, end: false }), 300, 200), { ok: false, reason: 'encode' });
});

test('every reason has a fixed sentence, and an unknown one gets a generic sentence', () => {
  for (const r of ['too-large', 'type', 'header', 'dimensions', 'decode', 'mismatch', 'encode', 'too-big', 'per-note', 'total', 'unsupported', 'seal']) {
    assert.ok(images.reasonText(r).length > 20, r);
  }
  assert.match(images.reasonText('too-big'), /Crop it or save it smaller/, 'the hint the design asks for');
  assert.match(images.reasonText('dimensions'), /8192 pixels on a side and 40 megapixels/);
  assert.equal(images.reasonText('__proto__'), images.reasonText('decode'));
  assert.equal(images.reasonText('constructor'), images.reasonText('decode'));
  assert.equal(images.reasonText(null), images.reasonText('decode'));
});

// --------------------------------------------------------------------- ids

test('ids are 32 lower-case hex characters from the system\'s random source', () => {
  const seen = new Set();
  for (let i = 0; i < 500; i++) {
    const id = images.newId();
    assert.match(id, /^[0-9a-f]{32}$/);
    seen.add(id);
  }
  assert.equal(seen.size, 500);
  assert.match(core, /globalThis\.crypto\.getRandomValues\(new Uint8Array\(16\)\)/);
  assert.doesNotMatch(core, /Math\.random/);
  for (const bad of ['', 'A'.repeat(32), '0'.repeat(31), '0'.repeat(33), `${'0'.repeat(31)}g`, ` ${'0'.repeat(31)}`, `${'0'.repeat(32)}\n`, null, 5, ['0'.repeat(32)]]) {
    assert.equal(images.isId(bad), false, JSON.stringify(bad));
  }
});

// ----------------------------------------------------------------- entries

test('validateEntry: a stored image is rebuilt field by field', () => {
  const e = entry(A);
  const out = images.validateEntry({ ...e });
  assert.deepEqual(out, e);
  assert.notEqual(out, e);
  assert.deepEqual(images.validateEntry(entry(B, jpeg())), entry(B, jpeg()));
  assert.deepEqual(Object.keys(out), ['id', 'mime', 'w', 'h', 'data']);
});

test('validateEntry: every wrong field refuses the entry; nothing is repaired', () => {
  const good = entry(A);
  const bad = (over, why) => assert.equal(images.validateEntry({ ...good, ...over }), null, why);
  // id
  for (const id of ['', A.toUpperCase(), A.slice(1), `${A}0`, 7, null, undefined, [A], { toString: () => A }]) bad({ id }, `id ${JSON.stringify(id)}`);
  // type: an allow-list of two
  for (const mime of ['image/svg+xml', 'image/gif', 'image/webp', 'image/bmp', 'image/x-icon', 'text/html', 'IMAGE/PNG', 'image/png ', 'image/png;x=1', '', null, 5, ['image/png'], '__proto__', 'constructor']) bad({ mime }, `mime ${JSON.stringify(mime)}`);
  // width and height: integers within the stored limits
  for (const v of [0, -1, 2561, 1.5, NaN, Infinity, '1', null, undefined, [1], true]) { bad({ w: v }, `w ${String(v)}`); bad({ h: v }, `h ${String(v)}`); }
  // data: canonical Base64 only
  for (const data of ['', 'AAA', 'AAAAA', '****', 'AA=A', 'A===', `${good.data}\n`, ` ${good.data}`, good.data.replace(/.$/, '-'), `data:image/png;base64,${good.data}`, null, 5, [good.data], {}]) bad({ data }, `data ${JSON.stringify(data).slice(0, 30)}`);
  // the bytes must start with the signature of the stated type
  bad({ mime: 'image/jpeg' }, 'PNG bytes called JPEG');
  assert.equal(images.validateEntry(entry(A, jpeg(), { mime: 'image/png', w: 8, h: 8 })), null, 'JPEG bytes called PNG');
  bad({ data: b64(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>')) }, 'SVG bytes called PNG');
  bad({ data: b64(Buffer.from('GIF89a' + 'x'.repeat(60), 'latin1')) }, 'GIF bytes called PNG');
  bad({ data: b64(new Uint8Array(64)) }, 'zeros');
  // a PNG's own header must give the stated width and height
  bad({ w: 2, h: 1 }, 'a PNG that is another size than stated');
  assert.equal(images.validateEntry(entry(A, png({ w: 100, h: 50 }))), null);
  assert.ok(images.validateEntry(entry(A, png({ w: 100, h: 50 }), { w: 100, h: 50 })));
  // missing and extra fields, and things that are not plain entries
  for (const k of ['id', 'mime', 'w', 'h', 'data']) { const o = { ...good }; delete o[k]; assert.equal(images.validateEntry(o), null, `without ${k}`); }
  bad({ extra: 1 }, 'an extra field');
  bad({ cipher: {} }, 'a plain entry never carries a cipher');
  for (const v of [null, undefined, 'x', 5, [], [good], true]) assert.equal(images.validateEntry(v), null);
  // inherited fields do not count
  assert.equal(images.validateEntry(Object.create(good)), null);
});

test('validateEntry: over the size limit is refused, by length and by decoded size', () => {
  const max = png({ extra: new Array(2 * MB - png().length).fill(0) });
  assert.ok(images.validateEntry(entry(A, max)), 'exactly 2 MB');
  assert.equal(images.validateEntry(entry(A, new Uint8Array([...max, 0]))), null, 'one byte over');
  const huge = entry(A);
  huge.data = `${huge.data.slice(0, 64)}${'A'.repeat(8 * MB)}`;
  let out;
  const t = ms(() => { out = images.validateEntry(huge); });
  assert.equal(out, null);
  assert.ok(t < 500, `a far too long text is refused by its length, not decoded (${t} ms)`);
});

test('validateEntry: prototype-polluting keys do nothing', () => {
  const polluted = JSON.parse(`{"id":"${A}","mime":"image/png","w":1,"h":1,"data":"${b64(png())}","__proto__":{"polluted":true}}`);
  assert.equal(images.validateEntry(polluted), null, 'an entry with a sixth own key is refused');
  assert.equal({}.polluted, undefined);
  const viaProto = JSON.parse(`{"__proto__":{"id":"${A}","mime":"image/png","w":1,"h":1,"data":"${b64(png())}"}}`);
  assert.equal(images.validateEntry(viaProto), null);
  const ctor = JSON.parse(`{"id":"${A}","mime":"image/png","w":1,"h":1,"data":"${b64(png())}","constructor":{"prototype":{"x":1}}}`);
  assert.equal(images.validateEntry(ctor), null);
  assert.equal(Object.prototype.x, undefined);
  const ok = images.validateEntry(JSON.parse(JSON.stringify(entry(A))));
  assert.equal(Object.getPrototypeOf(ok), Object.prototype);
});

test('entryBytes: the full check before an image is shown or exported', () => {
  assert.deepEqual([...images.entryBytes(entry(A))], [...png()]);
  assert.deepEqual([...images.entryBytes(entry(A, jpeg()))], [...jpeg()]);
  // A JPEG whose signature is right but whose header is not what the entry says is caught here.
  assert.ok(images.validateEntry(entry(A, jpeg({ w: 30000, h: 30000 }))), 'the load check reads a JPEG\'s first bytes only');
  assert.equal(images.entryBytes(entry(A, jpeg({ w: 30000, h: 30000 }))), null, 'the full check reads its frame header');
  assert.equal(images.entryBytes(entry(A, jpeg().subarray(0, 30))), null, 'a cut JPEG');
  assert.equal(images.entryBytes(entry(A, jpeg({ secondFrame: { w: 9, h: 9 } }))), null);
  assert.equal(images.entryBytes({ ...entry(A), mime: 'image/svg+xml' }), null);
  assert.equal(images.entryBytes(null), null);
});

test('Base64: only the canonical alphabet, with a length limit, and never a throw', () => {
  assert.deepEqual([...images.fromBase64(images.toBase64(png()))], [...png()]);
  assert.equal(images.toBase64(new Uint8Array(0)), '');
  assert.equal(images.toBase64('x'), '');
  for (const bad of ['', 'A', 'AA', 'AAA', 'AAAA=', '====', 'AA-_', 'AA\nAA', ' AAAA', null, undefined, 5, {}]) assert.equal(images.fromBase64(bad), null, JSON.stringify(bad));
  assert.equal(images.fromBase64('AAAA', 3), null, 'over the given limit');
  assert.equal(images.base64Bytes('AAAA'), 3);
  assert.equal(images.base64Bytes('AAA='), 2);
  assert.equal(images.base64Bytes('AA=='), 1);
  assert.equal(images.base64Bytes(''), 0);
  assert.equal(images.base64Bytes('AAA'), 0);
  const big = new Uint8Array(300000).map((_, i) => i % 251);
  assert.equal(images.toBase64(big), Buffer.from(big).toString('base64'));
});

// ------------------------------------------------------- sealed entries

test('an image of an encrypted note: the whole entry is sealed, and opens only under its own id', async () => {
  const k = await vault.createKey('correct horse battery', vault.MIN_ITERATIONS);
  const e = entry(A, png({ w: 640, h: 480 }), { w: 640, h: 480 });
  const text = images.sealedText(e);
  assert.deepEqual(JSON.parse(text), e);
  assert.equal(text.length, 96 + e.data.length + e.data.match(/=*$/)[0].length, 'padded with spaces to a length that depends on the data alone');
  assert.match(text, /^[{][^ ]*[}] *$/);
  const cipher = await vault.seal(k, text, 'image');
  // At rest: no type, no size, no bytes, no id inside the ciphertext's fields.
  const stored = JSON.stringify({ id: A, cipher });
  assert.ok(!stored.includes('image/png') && !stored.includes(e.data.slice(0, 16)) && !stored.includes('"w"') && !stored.includes('"mime"'));
  assert.deepEqual(images.openSealed(await vault.open(k, cipher, 'image'), A), e);
  assert.equal(images.openSealed(await vault.open(k, cipher, 'image'), B), null, 'a ciphertext moved to another id is refused');
  assert.equal(images.sealedText({ ...e, mime: 'image/gif' }), null, 'an entry that is not valid is not sealed');
  for (const t of ['', 'null', '[]', '{}', '{not json', JSON.stringify({ ...e, extra: 1 }), JSON.stringify({ ...e, mime: 'image/svg+xml' }), 'x'.repeat(images.SEALED_TEXT_MAX + 1)]) {
    assert.equal(images.openSealed(t, A), null, t.slice(0, 20));
  }
  assert.equal(images.openSealed(text, 'nope'), null);
  assert.equal(images.openSealed(null, A), null);
});

test('the size of a sealed image is known exactly from its ciphertext\'s length, without decrypting anything', async () => {
  const k = await vault.createKey('correct horse battery', vault.MIN_ITERATIONS);
  const padded = (n) => png({ extra: new Array(n).fill(7) });
  for (const [bytes, w, h] of [[png(), 1, 1], [jpeg(), 8, 8], [padded(1), 1, 1], [padded(2), 1, 1], [padded(3), 1, 1], [jpeg({ extra: [1] }), 8, 8], [jpeg({ extra: [1, 2] }), 8, 8],
    [png({ w: 2560, h: 1440, extra: new Array(70001).fill(7) }), 2560, 1440], [png({ w: 9, h: 2560 }), 9, 2560], [png({ extra: new Array(2 * MB - png().length).fill(0) }), 1, 1]]) {
    const e = images.validateEntry(entry(A, bytes, { w, h }));
    assert.ok(e);
    const cipher = await vault.seal(k, images.sealedText(e), 'image');
    const guess = images.entryBytesCount({ id: A, cipher });
    assert.equal(guess, bytes.length, `${bytes.length} bytes counted as ${guess}`);
    assert.ok(cipher.data.length <= images.CIPHER_DATA_MAX, 'the largest image fits the ciphertext limit');
    assert.equal(images.entryBytesCount(e), bytes.length, 'a plain entry counts its exact bytes');
  }
  for (const v of [null, {}, { cipher: null }, { cipher: { data: 5 } }, { cipher: { data: '' } }, { cipher: { data: 'AAAA' } }, { data: 5 }, 'x']) assert.equal(images.entryBytesCount(v), 0);
  // A ciphertext of a length sealedText cannot give is counted generously: never as less than it could hold.
  for (let chars = 152; chars < 400; chars += 4) {
    const guess = images.entryBytesCount({ cipher: { data: 'A'.repeat(chars) } });
    const most = Math.floor(((chars / 4) * 3 - 16 - 96) / 4) * 3;
    assert.ok(guess >= most - 2 && guess <= most + 3, `${chars}: ${guess}`);
  }
});

// ----------------------------------------------------------- accounting

test('usedBytes counts the notes and the bin', () => {
  const p = png().length;
  const j = jpeg().length;
  const notes = [{ images: [entry(A), entry(B, jpeg())] }, { body: 'no images' }, { images: 'not a list' }, null];
  const trash = [{ note: { images: [entry(C)] }, deletedAt: 1 }, { note: {} }, null, { deletedAt: 2 }];
  assert.equal(images.usedBytes(notes, []), p + j);
  assert.equal(images.usedBytes(notes, trash), 2 * p + j, 'an image in the bin counts');
  assert.equal(images.usedBytes(null, undefined), 0);
});

test('addProblem: per image, per note and in total, with the exact edges', () => {
  const ok = { count: 0, used: 0, size: 1000 };
  assert.equal(images.addProblem(ok), null);
  assert.equal(images.addProblem({ ...ok, size: 2 * MB }), null);
  assert.equal(images.addProblem({ ...ok, size: 2 * MB + 1 }), 'too-big');
  assert.equal(images.addProblem({ ...ok, size: 0 }), 'too-big');
  assert.equal(images.addProblem({ ...ok, count: 199 }), null);
  assert.equal(images.addProblem({ ...ok, count: 200 }), 'per-note');
  assert.equal(images.addProblem({ ...ok, used: 20 * MB - 1000 }), null);
  assert.equal(images.addProblem({ ...ok, used: 20 * MB - 999 }), 'total');
  for (const v of [NaN, -1, 1.5, '5', null, undefined, Infinity]) {
    assert.notEqual(images.addProblem({ ...ok, size: v }), null, `size ${v}`);
    assert.notEqual(images.addProblem({ ...ok, count: v }), null, `count ${v}`);
    assert.notEqual(images.addProblem({ ...ok, used: v }), null, `used ${v}`);
  }
});

test('fitCopies: copies are taken in order while the limits allow, and the rest is counted', () => {
  const big = (id) => entry(id, png({ extra: new Array(MB).fill(0) }));
  const list = [big(hexId(1)), big(hexId(2)), entry(hexId(3)), big(hexId(4))];
  const room = images.fitCopies(list, { count: 0, used: 20 * MB - MB - 200 });
  assert.deepEqual(room.kept.map((e) => e.id), [hexId(1), hexId(3)], 'the second large one does not fit, the small one after it does');
  assert.equal(room.left, 2);
  assert.deepEqual(images.fitCopies(list, { count: 199, used: 0 }), { kept: [list[0]], left: 3 }, 'the per-note limit');
  assert.deepEqual(images.fitCopies(list, { count: 0, used: 20 * MB }), { kept: [], left: 4 });
  // The same id twice is one image; bad entries are skipped; bad numbers mean no room.
  assert.deepEqual(images.fitCopies([entry(A), entry(A), null, { id: 'x' }], {}).kept.length, 1);
  assert.deepEqual(images.fitCopies([entry(A)], { taken: new Set([A]) }), { kept: [], left: 0 });
  assert.deepEqual(images.fitCopies([entry(A)], { count: NaN, used: 0 }), { kept: [], left: 1 });
  assert.deepEqual(images.fitCopies([entry(A)], { count: 0, used: -5 }), { kept: [], left: 1 });
  assert.deepEqual(images.fitCopies(null, {}), { kept: [], left: 0 });
});

test('capTotal: lists are kept in order until the total is reached; what passes it is dropped', () => {
  const big = (n) => entry(hexId(n), png({ extra: new Array(MB).fill(0) }));
  const size = big(1).data.length * 3 / 4 - 1;
  assert.ok(Math.abs(size - (MB + png().length)) < 3);
  const a = [big(1), big(2)];
  const b = [big(3), big(4), big(5)];
  const c = [entry(hexId(6))];
  const all = images.capTotal([a, b, c]);
  assert.equal(all.dropped, 0);
  assert.equal(all.lists[0], a, 'a list that loses nothing is the same array');
  const cut = images.capTotal([a, b, c], 3 * (MB + png().length) + 10);
  assert.deepEqual(cut.lists.map((l) => l.length), [2, 1, 0]);
  assert.equal(cut.dropped, 3, 'the image that passes the total and everything after it');
  assert.equal(cut.lists[0], a);
  assert.deepEqual(images.capTotal([a], 0), { lists: [[]], dropped: 2 });
  assert.deepEqual(images.capTotal(null), { lists: [], dropped: 0 });
  assert.deepEqual(images.capTotal([null, 'x', a]).lists.map((l) => l.length), [0, 0, 2]);
  // The default is the approved total: 20 MB.
  const many = Array.from({ length: 12 }, (_, i) => [entry(hexId(100 + i), png({ extra: new Array(2 * MB - png().length).fill(0) }))]);
  const capped = images.capTotal(many);
  assert.equal(capped.dropped, 2);
  assert.ok(images.usedBytes(capped.lists.map((l) => ({ images: l })), []) <= 20 * MB);
});

// ----------------------------------------------------------- references

test('refsIn and referencedIds: every id a text or an earlier version mentions', () => {
  const text = `![a](cyberpad-image:${A}) and again ![b](cyberpad-image:${A}), a bare cyberpad-image:${B} in a sentence`;
  assert.deepEqual([...images.refsIn(text)], [A, B]);
  assert.deepEqual([...images.refsIn(`\`![x](cyberpad-image:${C})\``)], [C], 'also inside code: wider than the preview, so nothing in use is lost');
  assert.deepEqual([...images.refsIn(`cyberpad-image:${A.toUpperCase()} cyberpad-image:${A.slice(1)} cyberpad-image:${A}0 CYBERPAD-IMAGE:${A}`)], [], 'only a whole lower-case id counts');
  for (const v of [null, undefined, 5, {}, '', 'no images here']) assert.equal(images.refsIn(v).size, 0);
  const ids = images.referencedIds(`![a](cyberpad-image:${A})`, [{ t: 1, body: `old ![b](cyberpad-image:${B})` }, null, { t: 2 }, 'x']);
  assert.deepEqual([...ids].sort(), [A, B].sort());
  assert.equal(images.referencedIds(null, null).size, 0);
});

test('refsIn is linear on a hostile megabyte', () => {
  for (const src of ['cyberpad-image:'.repeat(66000), `cyberpad-image:${'a'.repeat(31)} `.repeat(21000), `${'cyberpad-image:'}${'0'.repeat(999000)}`, `cyberpad-image:${A}`.repeat(21000)]) {
    let n;
    const t = ms(() => { n = images.refsIn(src).size; });
    assert.ok(t < 1000, `${src.slice(0, 24)}... took ${t} ms`);
    assert.ok(n <= 1);
  }
});

test('dropUnused: an image goes only when neither the text nor an earlier version mentions it', () => {
  const list = [entry(A), entry(B), entry(C)];
  const used = images.dropUnused(list, `![x](cyberpad-image:${A})`, [{ t: 1, body: `![y](cyberpad-image:${C})` }]);
  assert.deepEqual(used.kept.map((e) => e.id), [A, C]);
  assert.equal(used.removed, 1);
  const all = images.dropUnused(list, `${A} cyberpad-image:${A} cyberpad-image:${B} cyberpad-image:${C}`, []);
  assert.equal(all.kept, list, 'the same array when nothing goes');
  assert.equal(all.removed, 0);
  assert.deepEqual(images.dropUnused(list, '', []), { kept: [], removed: 3 });
  assert.deepEqual(images.dropUnused(undefined, 'x', []), { kept: [], removed: 0 });
  // Sealed entries are told apart by id just the same.
  const sealed = [{ id: A, cipher: {} }, { id: B, cipher: {} }];
  assert.deepEqual(images.dropUnused(sealed, `cyberpad-image:${B}`, null).kept, [sealed[1]]);
});

test('reference: what the editor gets parses back to exactly that image, whatever the description', () => {
  assert.equal(images.reference(A), `![image](cyberpad-image:${A})`);
  assert.equal(images.reference(A, 'Login page'), `![Login page](cyberpad-image:${A})`);
  assert.equal(images.reference('not-an-id'), '');
  assert.equal(images.reference(A.toUpperCase()), '');
  const hostile = ['', '   ', ']](javascript:alert(1))', '[x](https://evil.example/a.png)', 'a\nb\r\nc', 'back\\slash', '\u0000\u0007', 'x'.repeat(5000), null, 5, '![y](data:image/png;base64,AAAA)'];
  for (const alt of hostile) {
    const ref = images.reference(A, alt);
    const nodes = markdown.parseInline(ref);
    assert.equal(nodes.length, 1, JSON.stringify(alt));
    assert.equal(nodes[0].type, 'image');
    assert.equal(nodes[0].id, A);
    assert.ok(nodes[0].alt.length >= 1 && nodes[0].alt.length <= 200);
    assert.doesNotMatch(nodes[0].alt, /[[\]\\\n\r]/);
  }
  assert.equal(images.cleanAlt('  two   words  '), 'two words');
});

test('inlineData: an export writes PNG and JPEG data addresses for known ids only', () => {
  const store = new Map([[A, entry(A)], [B, entry(B, jpeg())]]);
  const text = `# T\n![one](cyberpad-image:${A})\ntext ![two](cyberpad-image:${B}) and ![gone](cyberpad-image:${C})\n`;
  const out = images.inlineData(text, (id) => store.get(id) || null);
  assert.equal(out.count, 2);
  assert.equal(out.text, `# T\n![one](data:image/png;base64,${b64(png())})\ntext ![two](data:image/jpeg;base64,${b64(jpeg())}) and ![gone](cyberpad-image:${C})\n`);
  // A lookup that answers with anything but the two types, or with bad data, changes nothing.
  for (const answer of [{ mime: 'image/svg+xml', data: 'AAAA' }, { mime: 'text/html', data: 'AAAA' }, { mime: 'image/png', data: '"><script>' }, { mime: 'image/png' }, 'x', 5, null]) {
    assert.deepEqual(images.inlineData(text, () => answer), { text, count: 0, added: 0 });
  }
  assert.deepEqual(images.inlineData('no images', () => entry(A)), { text: 'no images', count: 0, added: 0 });
  assert.deepEqual(images.inlineData(null, () => entry(A)), { text: '', count: 0, added: 0 });
  assert.deepEqual(images.inlineData(text, null), { text, count: 0, added: 0 });
  // The exported form is plain text to CyberPad itself: it never comes back as a picture.
  assert.ok(markdown.parseInline(`![one](data:image/png;base64,${b64(png())})`).every((n) => n.type !== 'image'));
});

test('the tools that read note text do not take an image id for a hash, and a title is never a raw reference', () => {
  const secops = require('../js/core/secops.js');
  const text = require('../js/core/texttools.js');
  const body = `![Login page](cyberpad-image:${A})\n\nseen d41d8cd98f00b204e9800998ecf8427e and ![](cyberpad-image:${B})`;
  assert.equal(images.withoutRefIds(body), '![Login page](cyberpad-image:)\n\nseen d41d8cd98f00b204e9800998ecf8427e and ![](cyberpad-image:)');
  assert.deepEqual(secops.extractIocs(images.withoutRefIds(body)).md5, ['d41d8cd98f00b204e9800998ecf8427e'], 'a real hash in the text is still found');
  assert.deepEqual(secops.scanSecrets(body), [], 'an image reference is not a secret');
  assert.equal(images.withoutRefIds('nothing'), 'nothing');
  assert.equal(images.withoutRefIds(null), '');
  // Titles: the description stands in for the reference; without one, the next line names the note.
  assert.equal(text.deriveTitle(images.titleSource(body)), 'Login page');
  assert.equal(text.deriveTitle(images.titleSource(`![](cyberpad-image:${A})\n\n# Real title`)), 'Real title');
  assert.equal(text.deriveTitle(images.titleSource(`![image](cyberpad-image:${A})`)), 'image');
  assert.equal(text.deriveTitle(images.titleSource('# Plain\ntext')), 'Plain');
  assert.equal(images.titleSource(`${'line\n'.repeat(60)}![x](cyberpad-image:${A})`).split('\n').length, 50, 'only the lines a title is read from');
  assert.equal(images.titleSource(undefined), '');
  // Tags and wiki links are read from the text as written: a description is not a place for them to appear twice.
  assert.deepEqual(text.extractTags(`![#notatag](cyberpad-image:${A}) #real`), text.extractTags(`![#notatag](x) #real`));
});

test('leftOutLine: the closing line of a report, in English and Italian', () => {
  assert.equal(images.leftOutLine(0), '');
  assert.equal(images.leftOutLine(-1), '');
  assert.equal(images.leftOutLine('3'), '');
  assert.equal(images.leftOutLine(1), 'Images left out: 1 did not fit within the limits for images.');
  assert.equal(images.leftOutLine(3, 'en'), 'Images left out: 3 did not fit within the limits for images.');
  assert.equal(images.leftOutLine(1, 'it'), 'Immagini escluse: 1 non rientra nei limiti per le immagini.');
  assert.equal(images.leftOutLine(4, 'it'), 'Immagini escluse: 4 non rientrano nei limiti per le immagini.');
  assert.equal(images.leftOutLine(2, '__proto__'), images.leftOutLine(2, 'en'));
});

// ------------------------------------------------- blob address registry

function fakeUrls() {
  const live = new Set();
  let n = 0;
  const made = [];
  const reg = images.createUrlRegistry({
    create: (key) => { const url = `blob:test/${++n}`; live.add(url); made.push(key); return url; },
    revoke: (url) => { assert.ok(live.has(url), 'released once'); live.delete(url); },
  });
  return { reg, live, made };
}

test('registry: an address is made once, reused while shown, and released when nothing shows it', () => {
  const { reg, live, made } = fakeUrls();
  reg.begin('preview');
  const u1 = reg.get('n1:a', 'preview');
  assert.equal(reg.get('n1:a', 'preview'), u1, 'reused');
  assert.equal(reg.get('n1:a', 'ref'), u1, 'one address for both places');
  assert.deepEqual(made, ['n1:a']);
  reg.sweep();
  assert.equal(reg.size(), 1);
  // The preview is drawn again without the image; the reference pane still shows it.
  reg.begin('preview');
  reg.sweep();
  assert.equal(reg.size(), 1);
  // The pane lets go too: now it is released.
  reg.begin('ref');
  reg.sweep();
  assert.equal(reg.size(), 0);
  assert.equal(live.size, 0);
  // Leaving the note: the next drawing asks for other images, and the old ones go.
  reg.begin('preview');
  reg.get('n1:a', 'preview');
  reg.get('n1:b', 'preview');
  reg.sweep();
  reg.begin('preview');
  reg.get('n2:a', 'preview');
  reg.sweep();
  assert.deepEqual(reg.keys(), ['n2:a']);
  assert.equal(live.size, 1);
  // A dialog holds its image until it ends.
  reg.get('n2:a', 'dialog:1');
  reg.begin('preview');
  reg.sweep();
  assert.equal(reg.size(), 1);
  reg.end('dialog:1');
  reg.sweep();
  assert.equal(reg.size(), 0);
});

test('registry: a lock releases everything, whatever shows it, and a deleted note releases its own', () => {
  const { reg, live } = fakeUrls();
  reg.begin('preview');
  reg.begin('ref');
  for (const k of ['n1:a', 'n1:b', 'n2:a']) reg.get(k, 'preview');
  reg.get('n3:a', 'ref');
  reg.get('n3:a', 'dialog:7');
  assert.equal(live.size, 4);
  reg.releaseNote('n1');
  assert.deepEqual(reg.keys().sort(), ['n2:a', 'n3:a']);
  reg.releaseNote('n'); // a prefix of an id is not that note
  reg.releaseNote('');
  reg.releaseNote(null);
  assert.equal(reg.size(), 2);
  reg.releaseAll();
  assert.equal(reg.size(), 0, 'nothing survives a lock');
  assert.equal(live.size, 0, 'every address was released');
  reg.sweep();
  reg.releaseAll();
  assert.equal(live.size, 0);
  // After the lock an address is made afresh, never the old one.
  reg.begin('preview');
  assert.match(reg.get('n2:a', 'preview'), /^blob:test\/5$/);
});

test('registry: only blob addresses are ever handed out, and a failing release does not keep an address', () => {
  for (const bad of ['https://evil.example/x.png', 'data:image/png;base64,AAAA', 'file:///c:/x.png', 'javascript:alert(1)', '', null, undefined, 5, {}]) {
    const reg = images.createUrlRegistry({ create: () => bad, revoke: () => { throw new Error('never made'); } });
    assert.equal(reg.get('n:a', 'preview'), null, String(bad));
    assert.equal(reg.size(), 0);
  }
  // A key that gave no address is not tried again on every drawing, until its note or everything is released.
  let tries = 0;
  let answer = null;
  const again = images.createUrlRegistry({ create: () => { tries++; return answer; }, revoke: () => {} });
  for (let i = 0; i < 50; i++) assert.equal(again.get('n1:bad', 'preview'), null);
  assert.equal(tries, 1);
  answer = 'blob:x/9';
  assert.equal(again.get('n1:bad', 'preview'), null, 'still remembered');
  again.releaseNote('n1');
  assert.equal(again.get('n1:bad', 'preview'), 'blob:x/9');
  answer = null;
  assert.equal(again.get('n2:bad', 'preview'), null);
  again.releaseAll();
  answer = 'blob:x/10';
  assert.equal(again.get('n2:bad', 'preview'), 'blob:x/10');
  const reg = images.createUrlRegistry({ create: () => 'blob:x/1', revoke: () => { throw new Error('boom'); } });
  assert.equal(reg.get('n:a', 'preview'), 'blob:x/1');
  assert.equal(reg.get(5, 'preview'), null);
  assert.equal(reg.get('n:a', null), null);
  reg.releaseAll();
  assert.equal(reg.size(), 0);
});

// ------------------------------------------------------------ the module

test('the module is pure: no DOM, no storage, no logging, no network, no decoding', () => {
  assert.doesNotMatch(core, /\bdocument\b|\bwindow\b|localStorage|sessionStorage|console\.|fetch\(|XMLHttpRequest|createObjectURL|createImageBitmap|\bImage\(|canvas\.|new RegExp|innerHTML/);
  assert.equal(typeof images.createUrlRegistry, 'function');
});

// ------------------------------------------- one whole still picture, nothing more

const ACTL = ['acTL', [0, 0, 0, 2, 0, 0, 0, 0]];
const FCTL = ['fcTL', new Array(26).fill(0)];
const SOF_AGAIN = [0xc0, [8, 0x75, 0x30, 0x75, 0x30, 1, 1, 0x11, 0]]; // a frame header that says 30000 x 30000
const SOS = [0xda, [1, 1, 0x00, 0, 63, 0]];

test('pngWhole: one still PNG from IHDR to IEND, and not a byte more', () => {
  assert.equal(images.pngWhole(png()), true);
  assert.equal(images.pngWhole(png({ w: 2560, h: 1440, pad: 5000 })), true);
  assert.equal(images.pngWhole(png({ chunks: [['tEXt', [...Buffer.from('Comment\0hi')]], ['pHYs', [0, 0, 0, 1, 0, 0, 0, 1, 0]]] })), true, 'ordinary extra chunks are fine');
  // Data after the end.
  assert.equal(images.pngWhole(png({ extra: [0] })), false);
  assert.equal(images.pngWhole(png({ extra: [...Buffer.from('PK\x03\x04 a zip behind the picture', 'latin1')] })), false);
  assert.equal(images.pngWhole(new Uint8Array([...png(), ...png()])), false, 'a second PNG behind the first');
  // Animated PNG: the control chunk before the pixel data, or frame chunks anywhere.
  assert.equal(images.pngWhole(png({ chunks: [ACTL] })), false);
  assert.equal(images.pngWhole(png({ chunks: [ACTL, FCTL] })), false);
  assert.equal(images.pngWhole(png({ after: [FCTL, ['fdAT', [0, 0, 0, 1, 1, 2, 3]]] })), false);
  assert.equal(images.pngWhole(png({ after: [ACTL] })), false);
  // Structure.
  const p = png();
  for (let n = 0; n < p.length; n++) assert.equal(images.pngWhole(p.subarray(0, n)), false, `cut at ${n}`);
  const idat = Buffer.from(p).indexOf('IDAT');
  const iend = Buffer.from(p).indexOf('IEND');
  assert.equal(images.pngWhole(new Uint8Array([...p.subarray(0, idat - 4), ...p.subarray(iend - 4)])), false, 'no pixel data');
  const longChunk = p.slice(); longChunk[idat - 1] = 0xff;
  assert.equal(images.pngWhole(longChunk), false, 'a chunk longer than the file');
  const hugeChunk = p.slice(); hugeChunk[idat - 4] = 0xff;
  assert.equal(images.pngWhole(hugeChunk), false);
  const badName = p.slice(); badName[idat] = 0x31;
  assert.equal(images.pngWhole(badName), false, 'a chunk name that is not four letters');
  assert.equal(images.pngWhole(png({ after: [['IHDR', [0, 0, 0, 9, 0, 0, 0, 9, 8, 6, 0, 0, 0]]] })), false, 'a second header');
  assert.equal(images.pngWhole(png({ after: [['IEND', [1]]] })), false, 'an end chunk with data');
  assert.equal(images.pngWhole(jpeg()), false);
  for (const v of [null, undefined, 'x', [], {}, new Uint8Array(0)]) assert.equal(images.pngWhole(v), false);
});

test('jpegWhole: one JPEG with one frame header in the whole file, ending at its end marker', () => {
  assert.equal(images.jpegWhole(jpeg()), true);
  assert.equal(images.jpegWhole(jpeg({ sof: 0xc2, components: 3, w: 640, h: 480 })), true);
  // A progressive picture has several scans; scan data holds stuffed zeros and restart markers.
  assert.equal(images.jpegWhole(jpeg({ afterScan: [SOS, [0xc4, [0x00, 1, ...new Array(15).fill(0), 0]], SOS] })), true);
  assert.equal(images.jpegWhole(jpeg({ scanData: [0x3f, 0xff, 0x00, 0x12, 0xff, 0xd0, 0x3f, 0xff, 0xd7, 0xff, 0x00] })), true);
  assert.equal(images.jpegWhole(jpeg({ scanData: [0x3f, 0xff, 0xff, 0xff] , afterScan: [SOS] })), true, 'fill bytes before a marker');
  // A second frame header after the first scan: the reported size would not be the only size.
  assert.ok(images.readSize(jpeg({ afterScan: [SOF_AGAIN] })), 'the header reader stops at the first scan and does not see it');
  assert.equal(images.jpegWhole(jpeg({ afterScan: [SOF_AGAIN] })), false);
  assert.equal(images.jpegWhole(jpeg({ afterScan: [SOS, SOF_AGAIN, SOS] })), false);
  assert.equal(images.jpegWhole(jpeg({ secondFrame: { w: 9, h: 9 } })), false);
  for (const marker of [0xc1, 0xc2, 0xc3, 0xc9, 0xcf]) assert.equal(images.jpegWhole(jpeg({ afterScan: [[marker, SOF_AGAIN[1]]] })), false, marker.toString(16));
  // Data after the end, no end, an end in the middle.
  assert.equal(images.jpegWhole(jpeg({ extra: [0] })), false);
  assert.equal(images.jpegWhole(jpeg({ extra: [0xff, 0xd9] })), false);
  assert.equal(images.jpegWhole(new Uint8Array([...jpeg(), ...jpeg()])), false, 'a second JPEG behind the first');
  assert.equal(images.jpegWhole(jpeg({ end: false })), false);
  assert.equal(images.jpegWhole(jpeg({ scanData: [0x3f, 0xff, 0xd9, 0x41, 0x42] })), false, 'bytes between an end marker and the real end');
  assert.equal(images.jpegWhole(jpeg({ scanData: [0x3f, 0xff, 0xd8] })), false, 'a second start inside the picture');
  assert.equal(images.jpegWhole(jpeg({ scanData: [0x3f, 0xff] , end: false })), false);
  const j = jpeg();
  for (let n = 0; n < j.length; n++) assert.equal(images.jpegWhole(j.subarray(0, n)), false, `cut at ${n}`);
  // No scan, a scan before any frame header, a segment longer than the file after the scan.
  const sosAt = Buffer.from(j).indexOf(Buffer.from([0xff, 0xda]));
  assert.equal(images.jpegWhole(new Uint8Array([...j.subarray(0, sosAt), 0xff, 0xd9])), false);
  const sofAt = Buffer.from(j).indexOf(Buffer.from([0xff, 0xc0]));
  const dhtAt = Buffer.from(j).indexOf(Buffer.from([0xff, 0xc4]));
  assert.equal(images.jpegWhole(new Uint8Array([...j.subarray(0, sofAt), ...j.subarray(dhtAt)])), false);
  assert.equal(images.jpegWhole(new Uint8Array([...j.subarray(0, j.length - 2), 0xff, 0xfe, 0xff, 0xff, 0xff, 0xd9])), false);
  assert.equal(images.jpegWhole(png()), false);
  for (const v of [null, undefined, 'x', [], {}, new Uint8Array(0)]) assert.equal(images.jpegWhole(v), false);
  assert.equal(images.isWhole('image/png', png()), true);
  assert.equal(images.isWhole('image/jpeg', jpeg()), true);
  assert.equal(images.isWhole('image/png', jpeg()), false);
  assert.equal(images.isWhole('image/gif', png()), false);
  assert.equal(images.isWhole('__proto__', png()), false);
});

test('the whole-file checks are one bounded pass over a hostile 10 MB buffer', () => {
  const size = 10 * MB;
  const j = jpeg();
  const sosEnd = Buffer.from(j).indexOf(Buffer.from([0xff, 0xda])) + 10;
  const scan = (fill) => { const b = new Uint8Array(size); b.fill(fill); b.set(j.subarray(0, sosEnd)); return b; };
  const stuffed = new Uint8Array(size);
  for (let i = 0; i + 1 < size; i += 2) { stuffed[i] = 0xff; stuffed[i + 1] = 0x00; }
  stuffed.set(j.subarray(0, sosEnd));
  const chunks = new Uint8Array(size); // 800,000 empty chunks, never an end
  chunks.set(png().subarray(0, 33));
  for (let i = 33; i + 12 <= size; i += 12) chunks.set([0, 0, 0, 0, 0x70, 0x72, 0x56, 0x74], i);
  const cases = {
    'scan data of zeros': scan(0), 'scan data of 0xFF': scan(0xff), 'scan data of stuffed zeros': stuffed,
    'a PNG of empty chunks': chunks, 'a PNG signature and zeros': (() => { const b = new Uint8Array(size); b.set(png().subarray(0, 8)); return b; })(),
  };
  for (const [name, bytes] of Object.entries(cases)) {
    let out;
    const t = ms(() => { out = [images.pngWhole(bytes), images.jpegWhole(bytes)]; });
    assert.deepEqual(out, [false, false], name);
    assert.ok(t < 2000, `${name} took ${t} ms`);
  }
});

test('entryBytes: an animated PNG, data behind a picture or a second JPEG frame is never shown or exported', () => {
  const stored = (bytes, over = {}) => entry(A, bytes, over);
  assert.ok(images.entryBytes(stored(png())));
  assert.ok(images.entryBytes(stored(jpeg())));
  assert.ok(images.entryBytes(stored(png({ size: 2 * MB }))), 'the largest whole picture');
  const hostile = [
    ['a PNG with data after IEND', stored(png({ extra: [...Buffer.from('secret appended to the file')] }))],
    ['an animated PNG', stored(png({ chunks: [ACTL, FCTL] }))],
    ['a JPEG with data after the end marker', stored(jpeg({ extra: [1, 2, 3] }))],
    ['a JPEG with a second frame header after the first scan', stored(jpeg({ afterScan: [SOF_AGAIN] }))],
    ['a JPEG without its end', stored(jpeg({ end: false }))],
  ];
  for (const [name, e] of hostile) {
    // The load check reads the first bytes only (it runs on every start, over every image) ...
    assert.ok(images.validateEntry(e), `${name}: passes the cheap check on load`);
    // ... and the full check, which runs before a blob address is made or a file is exported, refuses it.
    assert.equal(images.entryBytes(e), null, name);
    // An export never writes it either, since its lookup is built on the full check.
    const out = images.inlineData(`![x](cyberpad-image:${A})`, (id) => (id === A && images.entryBytes(e) ? e : null));
    assert.equal(out.count, 0, name);
  }
});

test('importedBytes: the bytes of an image from a backup, for the same inspection an added file gets', () => {
  assert.deepEqual([...images.importedBytes(entry(A))], [...png()]);
  const appended = png({ extra: [9, 9, 9] });
  assert.deepEqual(images.inspect(images.importedBytes(entry(A, appended))), { ok: true, mime: 'image/png', w: 1, h: 1 }, 'accepted for re-encoding, which drops what was appended');
  assert.deepEqual(images.inspect(images.importedBytes(entry(A, png({ w: 9000, h: 9000 })))), { ok: false, reason: 'dimensions' });
  for (const v of [null, undefined, {}, { data: 5 }, { data: '' }, { data: 'not base64' }, 'x']) assert.equal(images.importedBytes(v), null);
});

// ------------------------------------------------ unused images across notes

test('pruneUnused: an image goes only when no readable note mentions it, its own or another', () => {
  const ref = (id) => `![x](cyberpad-image:${id})`;
  const a = { images: [entry(A), entry(B), entry(C)], body: `kept ${ref(A)}`, history: [] };
  const b = { images: [], body: `moved here ${ref(B)}`, history: [] };
  const c = { images: [entry(hexId(9))], body: 'nothing', history: [{ t: 1, body: `an earlier version ${ref(C)}` }] };
  const out = images.pruneUnused([a, b, c]);
  assert.deepEqual(out[0].kept.map((e) => e.id), [A, B, C], 'A by its own text, B by another note\'s text, C by another note\'s earlier version');
  assert.equal(out[0].kept, a.images, 'the same array when nothing goes');
  assert.deepEqual(out[1], { kept: b.images, removed: 0 });
  assert.deepEqual(out[2], { kept: [], removed: 1 });
  // Without the other notes the two images would go.
  assert.deepEqual(images.pruneUnused([a])[0].kept.map((e) => e.id), [A]);
  assert.equal(images.pruneUnused([a])[0].removed, 2);
  // A locked note (no readable text) is left alone, and what it may mention is not known: it keeps nothing elsewhere.
  const locked = { images: [{ id: C, cipher: {} }, { id: hexId(7), cipher: {} }], body: null, history: [] };
  const withLocked = images.pruneUnused([{ ...a, body: '' }, locked]);
  assert.deepEqual(withLocked[0], { kept: [], removed: 3 });
  assert.deepEqual(withLocked[1], { kept: locked.images, removed: 0 });
  // The same id held by two notes: each keeps its own copy while either text mentions it.
  const two = images.pruneUnused([{ images: [entry(A)], body: ref(A), history: [] }, { images: [entry(A)], body: '', history: [] }]);
  assert.deepEqual(two.map((r) => r.removed), [0, 0]);
  assert.deepEqual(images.pruneUnused(null), []);
  assert.deepEqual(images.pruneUnused([null, 5, {}]), [{ kept: [], removed: 0 }, { kept: [], removed: 0 }, { kept: [], removed: 0 }]);
});

// ------------------------------------------------------ images of a report

test('resolveSources: each id is resolved from the note whose text mentions it', () => {
  const ref = (id) => `![x](cyberpad-image:${id})`;
  const one = entry(A);
  const other = entry(A, jpeg());
  // The first note holds A but does not mention it; the second mentions and holds another picture under A.
  const res = images.resolveSources([
    { body: 'no picture here', images: [one] },
    { body: `finding ${ref(A)}`, images: [other] },
  ]);
  assert.equal(res.lookup.get(A), other, 'not the first note that happens to hold the id');
  assert.deepEqual(res.bodies, ['no picture here', `finding ${ref(A)}`]);
  // The same picture under one id in two notes (a duplicate): one entry, no rewriting.
  const same = images.resolveSources([{ body: ref(A), images: [one] }, { body: ref(A), images: [{ ...one }] }]);
  assert.equal(same.lookup.size, 1);
  assert.deepEqual(same.bodies, [ref(A), ref(A)]);
  // A note that mentions an id it does not hold contributes no picture; the reference stays as written.
  const lacking = images.resolveSources([{ body: ref(B), images: [one] }]);
  assert.equal(lacking.lookup.size, 0);
  assert.deepEqual(lacking.bodies, [ref(B)]);
});

test('resolveSources: two notes with different pictures under one id get fresh ids in the report', () => {
  const ref = (id) => `![x](cyberpad-image:${id})`;
  const one = entry(A);
  const other = entry(A, jpeg());
  const third = entry(B);
  let n = 0;
  const res = images.resolveSources([
    { body: `first ${ref(A)} twice ${ref(A)} and ${ref(B)}`, images: [one, third] },
    { body: `second ${ref(A)}`, images: [other] },
  ], () => hexId(0x1000 + ++n));
  const f1 = hexId(0x1001);
  const f2 = hexId(0x1002);
  assert.deepEqual(res.bodies, [`first ${ref(f1)} twice ${ref(f1)} and ${ref(B)}`, `second ${ref(f2)}`]);
  assert.deepEqual(res.lookup.get(f1), { ...one, id: f1 });
  assert.deepEqual(res.lookup.get(f2), { ...other, id: f2 });
  assert.equal(res.lookup.get(B), third, 'an id without a clash keeps its id');
  assert.equal(res.lookup.has(A), false, 'the clashing id itself stands for nothing in the report');
  assert.ok(images.validateEntry(res.lookup.get(f1)) && images.validateEntry(res.lookup.get(f2)));
  // The default ids are random and never the clashing one.
  const random = images.resolveSources([{ body: ref(A), images: [one] }, { body: ref(A), images: [other] }]);
  assert.equal(random.lookup.size, 2);
  for (const id of random.lookup.keys()) { assert.match(id, /^[0-9a-f]{32}$/); assert.notEqual(id, A); }
  // An id maker that gives nothing usable: no picture, the reference stays (never a wrong picture).
  const broken = images.resolveSources([{ body: ref(A), images: [one] }, { body: ref(A), images: [other] }], () => 'nope');
  assert.equal(broken.lookup.size, 0);
  assert.deepEqual(broken.bodies, [ref(A), ref(A)]);
  // Hostile input.
  assert.deepEqual(images.resolveSources(null), { bodies: [], lookup: new Map() });
  assert.deepEqual(images.resolveSources([null, { body: 5 }, { body: ref(A), images: 'x' }]).bodies, ['', '', ref(A)]);
});

// ------------------------------------------------------------------ export

test('inlineData: only what the preview shows as a picture is rewritten, and `added` is what was written', () => {
  const lookup = (id) => (id === A ? entry(A) : null);
  const R = `![x](cyberpad-image:${A})`;
  const D = `![x](data:image/png;base64,${b64(png())})`;
  const cases = [
    [R, D],
    [`a ${R} b ${R}`, `a ${D} b ${D}`],
    [`\`${R}\``, `\`${R}\``, 'a code span'],
    [`\`code\` ${R} \`${R}\``, `\`code\` ${D} \`${R}\``],
    [`\`\`\`\n${R}\n\`\`\`\n${R}`, `\`\`\`\n${R}\n\`\`\`\n${D}`, 'a fenced block'],
    [`~~~md\n${R}\n~~~`, `~~~md\n${R}\n~~~`],
    [`\`\`\`\`\n${R}\n\`\`\`\n${R}\n\`\`\`\`\n${R}`, `\`\`\`\`\n${R}\n\`\`\`\n${R}\n\`\`\`\`\n${D}`, 'a longer fence is closed only by one as long'],
    [`\`\`\`\n${R}`, `\`\`\`\n${R}`, 'a fence left open runs to the end'],
    [`\`\`\`http request\n${R}\n\`\`\`\n${R}`, `\`\`\`http request\n${R}\n\`\`\`\n${D}`, 'a fence with several words after it'],
    [`~~~ a \`b\`\n${R}\n~~~\n${R}`, `~~~ a \`b\`\n${R}\n~~~\n${D}`, 'a tilde fence with backticks after it'],
    [`\`\`\`a\`\n${R}`, `\`\`\`a\`\n${D}`, 'a backtick after the backticks: not a fence'],
    [`> \`\`\`\n> ${R}\n> \`\`\`\n> ${R}`, `> \`\`\`\n> ${R}\n> \`\`\`\n> ${D}`, 'a fence inside a quote'],
    [`\\${R}`, `\\${R}`, 'an escaped !'],
    [`!\\[x](cyberpad-image:${A})`, `!\\[x](cyberpad-image:${A})`],
    [`\\\\${R}`, `\\\\${D}`, 'an escaped backslash, then a picture'],
    [`${'x'.repeat(5000)} ${R}`, `${'x'.repeat(5000)} ${R}`, 'a line too long to be parsed is text'],
    [`# ${R}\n- ${R}\n| ${R} |`, `# ${D}\n- ${D}\n| ${D} |`],
    [`![x](cyberpad-image:${B})`, `![x](cyberpad-image:${B})`, 'an id the note does not hold'],
  ];
  for (const [src, want, why] of cases) {
    const out = images.inlineData(src, lookup);
    assert.equal(out.text, want, why || src.slice(0, 30));
    assert.equal(out.added, want.length - src.length);
    // The same text through the parser: a picture exactly where the export wrote one.
    const shown = JSON.stringify(markdown.parse(src)).split(`"type":"image","id":"${A}"`).length - 1;
    assert.equal(out.count, shown, `${why || src.slice(0, 30)}: as many as the preview shows`);
  }
  const big = images.inlineData(`${R}\n\`${R}\``, lookup);
  assert.equal(big.count, 1);
  assert.equal(big.added, D.length - R.length, 'the size a dialog shows is the size of what is written');
});
