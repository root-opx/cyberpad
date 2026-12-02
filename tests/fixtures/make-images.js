'use strict';
/*
 * Test images built from bytes in code: no file, no photo. A real PNG (zlib-compressed pixels, correct CRCs) and a
 * real baseline JPEG (one grey 8x8 block: one-code Huffman tables, a two-bit scan), with the width and height
 * written into the header as asked, so the header readers can be given any size without megabytes of pixels.
 */
const zlib = require('node:zlib');

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(bytes) {
  let c = 0xffffffff;
  for (const b of bytes) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

const u32 = (n) => [(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff];
const u16 = (n) => [(n >>> 8) & 0xff, n & 0xff];
const ascii = (s) => [...s].map((c) => c.charCodeAt(0));

function chunk(type, data) {
  const body = [...ascii(type), ...data];
  return [...u32(data.length), ...body, ...u32(crc32(body))];
}

const PNG_SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/**
 * A PNG. With the default 1x1 size it is a complete, decodable picture (one RGBA pixel). `w` and `h` are written
 * to the header as given; `depth`, `color`, `interlace` too. `extra` is appended after the last chunk (data hidden
 * behind the picture). `pad` adds that many bytes inside it, in a private chunk, so the PNG is larger and still
 * whole; `size` pads it to exactly that many bytes. `chunks` ([type, bytes]) are put before the pixel data,
 * `after` behind it (before IEND).
 */
function png({ w = 1, h = 1, depth = 8, color = 6, compression = 0, filter = 0, interlace = 0, extra = [], pad = 0, size = 0, chunks = [], after = [] } = {}) {
  const ihdr = [...u32(w), ...u32(h), depth, color, compression, filter, interlace];
  const pixels = zlib.deflateSync(Buffer.from([0, 0x12, 0x34, 0x56, 0xff])); // filter byte + one RGBA pixel
  const parts = (padding) => [
    Uint8Array.from([...PNG_SIG, ...chunk('IHDR', ihdr)]),
    ...chunks.map(([type, data]) => Uint8Array.from(chunk(type, data))),
    ...(padding > 0 ? [padChunk(padding)] : []),
    Uint8Array.from(chunk('IDAT', [...pixels])),
    ...after.map(([type, data]) => Uint8Array.from(chunk(type, data))),
    Uint8Array.from(chunk('IEND', [])),
    Uint8Array.from(extra),
  ];
  const join = (list) => { const out = new Uint8Array(list.reduce((n, a) => n + a.length, 0)); let at = 0; for (const a of list) { out.set(a, at); at += a.length; } return out; };
  if (size > 0) {
    const bare = join(parts(0)).length;
    return join(parts(size - bare - 12));
  }
  return join(parts(pad));
}

/** A private ancillary chunk of `n` zero bytes (12 bytes more with its length, name and CRC). */
function padChunk(n) {
  const out = new Uint8Array(n + 12);
  out.set(u32(n), 0);
  out.set(ascii('prVt'), 4);
  let c = 0xffffffff;
  for (let i = 4; i < n + 8; i++) c = CRC_TABLE[(c ^ out[i]) & 0xff] ^ (c >>> 8);
  out.set(u32((c ^ 0xffffffff) >>> 0), n + 8);
  return out;
}

const segment = (marker, data) => [0xff, marker, ...u16(data.length + 2), ...data];

/**
 * A baseline JPEG: one grey component. With the default 8x8 size it is a complete, decodable picture. `w`, `h`,
 * the frame marker (`sof`), the sample precision and the number of components are written as given. `before` are
 * segments ([marker, bytes]) put before the frame header (an EXIF block, a comment); `extra` is appended after
 * the end of the image. `afterScan` are segments put after the first scan's data, before the end marker (a
 * second frame header there, a second scan); `scanData` replaces the scan's one byte; `end: false` leaves the end
 * marker out.
 */
function jpeg({ w = 8, h = 8, sof = 0xc0, precision = 8, components = 1, before = [], extra = [], secondFrame = null, afterScan = [], scanData = [0x3f], end = true } = {}) {
  const comps = [];
  for (let i = 1; i <= components; i++) comps.push(i, 0x11, 0);
  const frame = (fw, fh) => segment(sof, [precision, ...u16(fh), ...u16(fw), components, ...comps]);
  const oneCode = (cls) => segment(0xc4, [cls, 1, ...new Array(15).fill(0), 0]); // one code of length 1, for the symbol 0
  return new Uint8Array([
    0xff, 0xd8,
    ...segment(0xe0, [...ascii('JFIF'), 0, 1, 1, 0, 0, 1, 0, 1, 0, 0]),
    ...before.flatMap(([marker, data]) => segment(marker, data)),
    ...segment(0xdb, [0, ...new Array(64).fill(1)]),
    ...frame(w, h),
    ...(secondFrame ? frame(secondFrame.w, secondFrame.h) : []),
    ...oneCode(0x00),
    ...oneCode(0x10),
    ...segment(0xda, [1, 1, 0x00, 0, 63, 0]),
    ...scanData, // by default 0x3f: DC difference 0, end of block, padded with ones
    ...afterScan.flatMap(([marker, data]) => segment(marker, data)),
    ...(end ? [0xff, 0xd9] : []),
    ...extra,
  ]);
}

const b64 = (bytes) => Buffer.from(bytes).toString('base64');

/** A stored image entry for a plain note. */
function entry(id, bytes = png(), over = {}) {
  const isPng = bytes[0] === 0x89;
  return { id, mime: isPng ? 'image/png' : 'image/jpeg', w: isPng ? 1 : 8, h: isPng ? 1 : 8, data: b64(bytes), ...over };
}

const hexId = (n) => n.toString(16).padStart(32, '0');

module.exports = { png, jpeg, entry, b64, hexId, crc32, PNG_SIG };
