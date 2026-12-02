'use strict';
// The hex view. js/core/hexview.js is pure and tested by behaviour: rows, signatures, patterns, search, strings,
// offsets, and that hostile arguments never throw. The dialog itself cannot be run without a page, so its rules
// are checked in the text of js/app.js: the size check before the read, where the bytes live and where they are
// dropped, that the dialog is sensitive, and that no element is ever given a file as a source.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const HX = require('../js/core/hexview.js');

const root = path.join(__dirname, '..');
const app = fs.readFileSync(path.join(root, 'js', 'app.js'), 'utf8');
// The version tag on script and stylesheet addresses (see tests/asset-version.test.js) is left out here.
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8').replace(/\?v=[0-9.]+"/g, '"');
const css = fs.readFileSync(path.join(root, 'css', 'style.css'), 'utf8');
const src = fs.readFileSync(path.join(root, 'js', 'core', 'hexview.js'), 'utf8');

function slice(text, from, to) {
  const a = text.indexOf(from);
  assert.ok(a >= 0, from);
  const b = text.indexOf(to, a + from.length);
  assert.ok(b > a, to);
  return text.slice(a, b);
}

const bytesOf = (...parts) => {
  const out = [];
  for (const p of parts) {
    if (typeof p === 'string') for (const ch of p) out.push(ch.charCodeAt(0) & 0xff);
    else if (typeof p === 'number') out.push(p);
    else out.push(...p);
  }
  return Uint8Array.from(out);
};
const pad = (bytes, length) => { const b = new Uint8Array(length); b.set(bytes); return b; };
const pattern = (text, mode) => { const r = HX.parsePattern(text, mode); assert.equal(r.ok, true, text); return r.value; };

const HOSTILE = [undefined, null, 0, -1, 1.5, NaN, Infinity, '', 'x', '\u0000', [], {}, () => {}, true, Symbol('s'), new ArrayBuffer(8), [1, 2, 3], { length: 5 }, new Uint16Array(4), 2 ** 53];

// ---- limits -----------------------------------------------------------------

test('the limits are the approved ones and cannot be changed', () => {
  assert.equal(HX.LIMITS.fileBytes, 16 * 1024 * 1024);
  assert.equal(HX.LIMITS.rowBytes, 16);
  assert.equal(HX.LIMITS.pageRows, 256);
  assert.equal(HX.LIMITS.pageBytes, 4096);
  assert.equal(HX.LIMITS.patternBytes, 64);
  assert.equal(HX.LIMITS.strings, 5000);
  assert.equal(HX.LIMITS.stringChars, 256);
  assert.deepEqual([HX.LIMITS.minLengthMin, HX.LIMITS.minLengthMax, HX.LIMITS.minLengthDefault], [4, 32, 4]);
  assert.ok(Object.isFrozen(HX.LIMITS));
  assert.throws(() => { 'use strict'; HX.LIMITS.fileBytes = 1; }, TypeError);
});

// ---- rows -------------------------------------------------------------------

test('formatRows: the start of a file, 16 bytes per row, offset, hex and printable ASCII', () => {
  const b = bytesOf('PK', 3, 4, 'hello world ', 0x7f, 0x80, 0xff, '~ ');
  const rows = HX.formatRows(b, 0, 256);
  assert.equal(rows.length, 2);
  assert.deepEqual(rows[0], { offset: 0, addr: '00000000', hex: ['50', '4b', '03', '04', '68', '65', '6c', '6c', '6f', '20', '77', '6f', '72', '6c', '64', '20'], ascii: 'PK..hello world ' });
  assert.deepEqual(rows[1], { offset: 16, addr: '00000010', hex: ['7f', '80', 'ff', '7e', '20'], ascii: '...~ ' });
});

test('formatRows: only 0x20 to 0x7E are shown as characters, every other byte is a dot', () => {
  const all = Uint8Array.from({ length: 256 }, (_, i) => i);
  const text = HX.formatRows(all, 0, 16).map((r) => r.ascii).join('');
  assert.equal(text.length, 256);
  for (let i = 0; i < 256; i++) assert.equal(text[i], i >= 0x20 && i <= 0x7e ? String.fromCharCode(i) : '.', `byte ${i}`);
  for (const row of HX.formatRows(all, 0, 16)) for (const cell of row.hex) assert.match(cell, /^[0-9a-f]{2}$/);
});

test('formatRows: the middle and the end of a file, a short last row, and never more than one page', () => {
  const b = Uint8Array.from({ length: 10005 }, (_, i) => i & 0xff);
  const mid = HX.formatRows(b, 4096, 256);
  assert.equal(mid.length, 256);
  assert.equal(mid[0].addr, '00001000');
  assert.equal(mid[255].offset, 4096 + 255 * 16);
  const end = HX.formatRows(b, 8192, 256);
  assert.equal(end.length, Math.ceil((10005 - 8192) / 16));
  assert.equal(end[end.length - 1].hex.length, 10005 % 16);
  assert.equal(end[end.length - 1].ascii.length, 10005 % 16);
  assert.equal(HX.formatRows(b, 0, 100000).length, 256, 'capped at one page');
  assert.equal(HX.formatRows(b, 0, 3).length, 3);
  assert.deepEqual(HX.formatRows(b, 10005, 256), [], 'at the end');
  assert.deepEqual(HX.formatRows(b, 10006, 256), []);
  assert.equal(HX.formatRows(new Uint8Array(16 * 1024 * 1024), 16 * 1024 * 1024 - 16, 1)[0].addr, '00fffff0');
});

test('formatRows: an empty file has no rows', () => {
  assert.deepEqual(HX.formatRows(new Uint8Array(0), 0, 256), []);
  assert.equal(HX.dumpText(HX.formatRows(new Uint8Array(0), 0, 256)), '');
});

test('rowParts: the hex text is always 48 characters, and a mark splits it without taking the gap before it', () => {
  const b = Uint8Array.from({ length: 21 }, (_, i) => 0x41 + i);
  const [full, short] = HX.formatRows(b, 0, 2);
  const plain = HX.rowParts(full);
  assert.equal(plain.hex.join(''), '41 42 43 44 45 46 47 48  49 4a 4b 4c 4d 4e 4f 50');
  assert.equal(plain.hex.join('').length, 48);
  assert.deepEqual(plain.ascii, ['ABCDEFGHIJKLMNOP', '', '']);
  const marked = HX.rowParts(full, 2, 10);
  assert.deepEqual(marked.hex, ['41 42 ', '43 44 45 46 47 48  49 4a', ' 4b 4c 4d 4e 4f 50']);
  assert.deepEqual(marked.ascii, ['AB', 'CDEFGHIJ', 'KLMNOP']);
  assert.equal(marked.hex.join(''), plain.hex.join(''), 'marking changes nothing but the split');
  const tail = HX.rowParts(short);
  assert.equal(tail.hex.join('').length, 48, 'a short row is padded with spaces');
  assert.equal(tail.hex.join('').trimEnd(), '51 52 53 54 55');
  // A mark that starts on an earlier row or ends on a later one covers only its part of this row.
  assert.deepEqual(HX.rowParts(short, 10, 18).ascii, ['', 'QR', 'STU']);
  assert.deepEqual(HX.rowParts(full, 14, 40).ascii, ['ABCDEFGHIJKLMN', 'OP', '']);
  assert.deepEqual(HX.rowParts(full, 40, 50).ascii, ['ABCDEFGHIJKLMNOP', '', ''], 'a mark elsewhere');
  assert.deepEqual(HX.rowParts(full, 5, 5).ascii, ['ABCDEFGHIJKLMNOP', '', ''], 'an empty mark');
  assert.deepEqual(HX.rowParts(full, 0, 1).hex.slice(0, 2), ['', '41']);
});

test('dumpText: the visible page as text, one line per row', () => {
  const b = bytesOf('PK', 3, 4, 'hello world flag{x} ', 0, 1, 'abcd');
  assert.equal(HX.dumpText(HX.formatRows(b, 0, 256)),
    '00000000  50 4b 03 04 68 65 6c 6c  6f 20 77 6f 72 6c 64 20  |PK..hello world |\n'
    + '00000010  66 6c 61 67 7b 78 7d 20  00 01 61 62 63 64        |flag{x} ..abcd|');
});

test('pageStart and lastPageStart', () => {
  assert.equal(HX.pageStart(0), 0);
  assert.equal(HX.pageStart(4095), 0);
  assert.equal(HX.pageStart(4096), 4096);
  assert.equal(HX.pageStart(10000), 8192);
  assert.equal(HX.lastPageStart(0), 0);
  assert.equal(HX.lastPageStart(1), 0);
  assert.equal(HX.lastPageStart(4096), 0);
  assert.equal(HX.lastPageStart(4097), 4096);
  assert.equal(HX.lastPageStart(16 * 1024 * 1024), 16 * 1024 * 1024 - 4096);
});

// ---- file type ----------------------------------------------------------------

const SAMPLES = [
  ['png', bytesOf(0x89, 'PNG', 0x0d, 0x0a, 0x1a, 0x0a, [0, 0, 0, 13], 'IHDR')],
  ['jpeg', bytesOf(0xff, 0xd8, 0xff, 0xe0, [0, 16], 'JFIF', 0)],
  ['gif', bytesOf('GIF89a', [1, 0, 1, 0])],
  ['gif', bytesOf('GIF87a', [1, 0, 1, 0])],
  ['bmp', pad(bytesOf('BM', [0x46, 0, 0, 0], [0, 0, 0, 0], [0x36, 0, 0, 0], [40, 0, 0, 0]), 64)],
  ['pdf', bytesOf('%PDF-1.7\n')],
  ['zip', bytesOf('PK', 3, 4, [20, 0, 0, 0])],
  ['zip', bytesOf('PK', 5, 6, new Array(18).fill(0))],
  ['gzip', bytesOf(0x1f, 0x8b, 0x08, [0, 0, 0, 0, 0])],
  ['bzip2', bytesOf('BZh9', [0x31, 0x41, 0x59, 0x26])],
  ['xz', bytesOf(0xfd, '7zXZ', 0, [0, 4])],
  ['7z', bytesOf('7z', 0xbc, 0xaf, 0x27, 0x1c, [0, 4])],
  ['rar', bytesOf('Rar!', 0x1a, 0x07, 0x00, [0xcf])],
  ['rar', bytesOf('Rar!', 0x1a, 0x07, 0x01, 0x00)],
  ['tar', (() => { const b = pad(bytesOf('notes.txt'), 512); b.set(bytesOf('ustar', 0, '00'), 257); return b; })()],
  ['elf', bytesOf(0x7f, 'ELF', [2, 1, 1, 0])],
  ['mz', pad(bytesOf('MZ', [0x90, 0, 3, 0]), 64)],
  ['macho', bytesOf(0xcf, 0xfa, 0xed, 0xfe, [7, 0, 0, 1])],
  ['macho', bytesOf(0xfe, 0xed, 0xfa, 0xce, [0, 0, 0, 7])],
  ['macho', bytesOf(0xca, 0xfe, 0xba, 0xbe, [0, 0, 0, 2])],
  ['class', bytesOf(0xca, 0xfe, 0xba, 0xbe, [0, 0, 0, 52])],
  ['sqlite', bytesOf('SQLite format 3', 0, [0x10, 0])],
  ['pcap', bytesOf(0xd4, 0xc3, 0xb2, 0xa1, [2, 0, 4, 0])],
  ['pcap', bytesOf(0xa1, 0xb2, 0xc3, 0xd4, [0, 2, 0, 4])],
  ['pcapng', bytesOf(0x0a, 0x0d, 0x0d, 0x0a, [0x1c, 0, 0, 0], [0x4d, 0x3c, 0x2b, 0x1a])],
  ['wav', bytesOf('RIFF', [36, 0, 0, 0], 'WAVEfmt ')],
  ['avi', bytesOf('RIFF', [36, 0, 0, 0], 'AVI LIST')],
  ['webp', bytesOf('RIFF', [36, 0, 0, 0], 'WEBPVP8 ')],
  ['riff', bytesOf('RIFF', [36, 0, 0, 0], 'ACONanih')],
  ['ogg', bytesOf('OggS', [0, 2, 0, 0])],
  ['mp3', bytesOf('ID3', [4, 0, 0, 0, 0, 0, 0x21])],
  ['text', bytesOf('#!/bin/sh\necho hello\n')],
];

test('detectType: every signature in the table is recognised from the first bytes', () => {
  for (const [id, sample] of SAMPLES) assert.equal(HX.detectType(sample).id, id, `${id}: ${Buffer.from(sample.subarray(0, 12)).toString('hex')}`);
  const wanted = ['png', 'jpeg', 'gif', 'bmp', 'pdf', 'zip', 'gzip', 'bzip2', 'xz', '7z', 'rar', 'tar', 'elf', 'mz', 'macho', 'class', 'sqlite', 'pcap', 'pcapng', 'wav', 'avi', 'webp', 'riff', 'ogg', 'mp3'];
  const inTable = new Set(HX.SIGNATURES.map((s) => s.id));
  for (const id of wanted) {
    assert.ok(inTable.has(id), `${id} is in the table`);
    assert.ok(SAMPLES.some(([sid]) => sid === id), `${id} has a sample`);
  }
  assert.equal(inTable.size, wanted.length, 'nothing else is in the table');
  for (const s of HX.SIGNATURES) assert.match(s.name, /^[\x20-\x7e]+$/, 'a type name is plain text');
  assert.equal(HX.detectType(SAMPLES[6][1]).name, 'ZIP archive (also Office documents, APK and JAR)');
  assert.equal(HX.detectType(bytesOf('#!/bin/sh\n')).name, 'text (UTF-8)');
});

test('detectType: near misses are not taken for the real thing', () => {
  const unknown = (b, why) => assert.equal(HX.detectType(b).id, 'unknown', why);
  unknown(bytesOf(0x89, 'PNG', 0x0d, 0x0a, 0x1a, 0x0b), 'PNG with a wrong last byte');
  unknown(bytesOf(0x89, 'PNG', 0x0d, 0x0a, 0x1a), 'PNG cut short');
  unknown(bytesOf(0xff, 0xd8, 0x00, 0xe0), 'JPEG without its third byte');
  unknown(bytesOf(0x1f, 0x8b, 0x07, 0), 'gzip with an unknown method');
  unknown(bytesOf(0x7f, 'ELG', 0), 'almost ELF');
  unknown(bytesOf(0xfd, '7zXZ', 1), 'xz with a wrong sixth byte');
  unknown(bytesOf('7z', 0xbc, 0xaf, 0x27, 0x1d), 'almost 7z');
  unknown(bytesOf('Rar!', 0x1a, 0x08, 0x00), 'almost RAR');
  unknown(bytesOf(0xca, 0xfe, 0xba, 0xbe), 'CA FE BA BE alone decides nothing');
  unknown(bytesOf(0xca, 0xfe, 0xba, 0xbe, [0, 0, 0, 0]), 'neither a class version nor an architecture count');
  unknown(bytesOf(0x0a, 0x0d, 0x0d, 0x0a, [0x1c, 0, 0, 0], [0, 0, 0, 0]), 'pcapng without its byte-order magic');
  unknown(bytesOf('SQLite format 3', 1), 'SQLite without the closing zero');
  unknown(bytesOf('OggT', [0, 2, 0, 0]), 'almost Ogg');
  unknown(bytesOf(0xd4, 0xc3, 0xb2, 0xa2), 'almost pcap');
  unknown(pad(bytesOf('BM', [0x46, 0, 0, 0], [0, 0, 0, 0], [0x36, 0, 0, 0], [41, 0, 0, 0]), 64), 'BM with an impossible header size');
  unknown(pad(bytesOf('BM', [0x46, 0, 0, 0], [1, 0, 0, 0], [0x36, 0, 0, 0], [40, 0, 0, 0]), 64), 'BM with its reserved bytes set');
  unknown(pad(bytesOf('RIFF', [1, 0, 0, 0]), 9), 'RIFF cut short, with a zero byte');
  unknown(bytesOf('ID3', [0xff, 0, 0, 0, 0, 0, 0]), 'ID3 with an impossible version');
  // Two letters that only look like a signature: these are text, and the type says so.
  assert.equal(HX.detectType(bytesOf('MZ is a signature')).id, 'text');
  assert.equal(HX.detectType(bytesOf('BM is a signature, too, in a longer line of text')).id, 'text');
  assert.equal(HX.detectType(bytesOf('GIF88a')).id, 'text');
  assert.equal(HX.detectType(bytesOf('%PDF')).id, 'text');
  assert.equal(HX.detectType(bytesOf('BZh0')).id, 'text');
  assert.equal(HX.detectType(bytesOf('PK and nothing else')).id, 'text');
  const tar = pad(bytesOf('notes.txt'), 512);
  tar.set(bytesOf('ustar'), 256);
  unknown(tar, 'ustar one byte early');
});

test('detectType: the extension is never asked for, and an empty file is "empty"', () => {
  assert.deepEqual(HX.detectType(new Uint8Array(0)), { id: 'empty', name: 'empty file' });
  assert.equal(HX.detectType.length, 1, 'bytes only: no name, no extension');
  assert.doesNotMatch(slice(src, 'function detectType(bytes) {', '// ---- patterns'), /name\b.*\.(split|endsWith|lastIndexOf)|extension/);
});

test('text detection: strict UTF-8 over the first 4 KB, no control bytes', () => {
  const text = (b) => HX.detectType(b).id === 'text';
  assert.ok(text(bytesOf('plain ASCII\twith a tab\r\nand lines\n')));
  assert.ok(text(Uint8Array.from(Buffer.from('caffè, naïve, 日本語, 🙂', 'utf8'))));
  assert.ok(text(Uint8Array.from(Buffer.from('\ufeffwith a byte-order mark', 'utf8'))));
  assert.ok(!text(bytesOf('a zero', 0, 'byte')));
  assert.ok(!text(bytesOf('an escape', 0x1b, '[0m')));
  assert.ok(!text(bytesOf('a delete', 0x7f)));
  assert.ok(!text(bytesOf('latin-1 caff', 0xe8)), 'a lone high byte');
  assert.ok(!text(bytesOf('overlong', 0xc0, 0xaf)));
  assert.ok(!text(bytesOf('overlong', 0xe0, 0x80, 0xaf)));
  assert.ok(!text(bytesOf('surrogate', 0xed, 0xa0, 0x80)));
  assert.ok(!text(bytesOf('too high', 0xf4, 0x90, 0x80, 0x80)));
  assert.ok(!text(bytesOf('too high', 0xf5, 0x80, 0x80, 0x80)));
  assert.ok(!text(bytesOf('stray continuation', 0x80)));
  assert.ok(!text(bytesOf('C1 control', 0xc2, 0x85)));
  assert.ok(!text(bytesOf('cut off at the end', 0xe6, 0x97)), 'a character cut off by the end of the file');
  // Only the first 4 KB decide, and a character cut by that boundary is not an error.
  const long = new Uint8Array(5000).fill(0x61);
  long.set([0xe6, 0x97, 0xa5], 4095);
  assert.ok(text(long));
  const late = new Uint8Array(5000).fill(0x61);
  late[4500] = 0;
  assert.ok(text(late), 'bytes after the first 4 KB are not looked at');
  const early = new Uint8Array(5000).fill(0x61);
  early[4095] = 0;
  assert.ok(!text(early));
  const cutBad = new Uint8Array(5000).fill(0x61);
  cutBad.set([0xe6, 0x41], 4094);
  assert.ok(!text(cutBad), 'a broken character before the boundary is still an error');
});

// ---- patterns -----------------------------------------------------------------

test('parsePattern hex: pairs of digits, spaces optional, either case', () => {
  assert.deepEqual([...pattern('de ad be ef', 'hex')], [0xde, 0xad, 0xbe, 0xef]);
  assert.deepEqual([...pattern('deadbeef', 'hex')], [0xde, 0xad, 0xbe, 0xef]);
  assert.deepEqual([...pattern('DEAD beEF', 'hex')], [0xde, 0xad, 0xbe, 0xef]);
  assert.deepEqual([...pattern('  50 4b\t03 04  ', 'hex')], [0x50, 0x4b, 3, 4]);
  assert.deepEqual([...pattern('00', 'hex')], [0]);
  assert.equal(pattern('ab'.repeat(64), 'hex').length, 64, 'exactly 64 bytes');
  assert.equal(pattern(Array(64).fill('ab').join(' '), 'hex').length, 64);
});

test('parsePattern hex: an odd digit count, other characters, more than 64 bytes and nothing are refused, never repaired', () => {
  const refused = (text, re) => {
    const r = HX.parsePattern(text, 'hex');
    assert.equal(r.ok, false, JSON.stringify(text));
    assert.equal(r.value, undefined);
    assert.match(r.error, re, JSON.stringify(text));
  };
  refused('abc', /two digits each/);
  refused('de a', /two digits each/);
  refused('d e a d', /two digits each/);
  refused('dea dbe ef', /two digits each/);
  refused('f', /two digits each/);
  refused('zz', /hex digits only/);
  refused('0xde', /hex digits only/);
  refused('de,ad', /hex digits only/);
  refused('de\nad', /hex digits only/);
  refused('dé', /hex digits only/);
  refused('\\xde', /hex digits only/);
  refused('１２', /hex digits only/); // full-width digits are not hex digits
  refused('ab'.repeat(65), /longer than 64 bytes/);
  refused('ab '.repeat(65), /longer than 64 bytes/);
  refused('', /Type something/);
  refused('   ', /Type something/);
  refused('a'.repeat(401), /too long/);
});

test('parsePattern text: the characters as UTF-8, at most 64 bytes, broken characters refused', () => {
  assert.deepEqual([...pattern('flag{', 'text')], [0x66, 0x6c, 0x61, 0x67, 0x7b]);
  assert.deepEqual([...pattern('de ad', 'text')], [0x64, 0x65, 0x20, 0x61, 0x64], 'text mode does not read hex');
  assert.deepEqual([...pattern('è日🙂', 'text')], [...Buffer.from('è日🙂', 'utf8')]);
  assert.deepEqual([...pattern(' ', 'text')], [0x20], 'a space is something to find');
  assert.equal(pattern('a'.repeat(64), 'text').length, 64);
  assert.match(HX.parsePattern('a'.repeat(65), 'text').error, /longer than 64 bytes/);
  assert.match(HX.parsePattern('日'.repeat(22), 'text').error, /longer than 64 bytes/, '66 bytes of UTF-8');
  assert.match(HX.parsePattern('', 'text').error, /Type something/);
  assert.match(HX.parsePattern('\ud83d', 'text').error, /broken character/);
  assert.match(HX.parsePattern('a\udc00b', 'text').error, /broken character/);
  assert.match(HX.parsePattern('\ud83dx', 'text').error, /broken character/);
});

test('parsePattern: the mode is one of two words', () => {
  for (const mode of [undefined, null, '', 'HEX', 'regex', 'text ', 1, {}, []]) assert.deepEqual(HX.parsePattern('ab', mode), { ok: false, error: 'Choose text or hex bytes.' });
});

// ---- search -------------------------------------------------------------------

test('findBytes: forward and backward, from an offset', () => {
  const b = bytesOf('abcXabcYabc');
  const abc = pattern('abc', 'text');
  assert.equal(HX.findBytes(b, abc, 0, 1), 0);
  assert.equal(HX.findBytes(b, abc, 1, 1), 4);
  assert.equal(HX.findBytes(b, abc, 4, 1), 4, 'a match that starts at the offset counts');
  assert.equal(HX.findBytes(b, abc, 5, 1), 8);
  assert.equal(HX.findBytes(b, abc, 9, 1), -1);
  assert.equal(HX.findBytes(b, abc, 10, -1), 8);
  assert.equal(HX.findBytes(b, abc, 8, -1), 8, 'a match that starts at the offset counts');
  assert.equal(HX.findBytes(b, abc, 7, -1), 4);
  assert.equal(HX.findBytes(b, abc, 3, -1), 0);
  assert.equal(HX.findBytes(b, abc, 0, -1), 0);
  assert.equal(HX.findBytes(b, pattern('50 4b 03 04', 'hex'), 0, 1), -1);
  assert.equal(HX.findBytes(bytesOf('PK', 3, 4, 'rest'), pattern('50 4b 03 04', 'hex'), 0, 1), 0, 'the ZIP signature at offset 0');
});

test('findBytes: at the edges of the file', () => {
  const b = bytesOf('abcdef');
  assert.equal(HX.findBytes(b, pattern('ab', 'text'), 0, 1), 0);
  assert.equal(HX.findBytes(b, pattern('ef', 'text'), 0, 1), 4);
  assert.equal(HX.findBytes(b, pattern('ef', 'text'), 4, 1), 4);
  assert.equal(HX.findBytes(b, pattern('ef', 'text'), 5, 1), -1);
  assert.equal(HX.findBytes(b, pattern('f', 'text'), 5, 1), 5);
  assert.equal(HX.findBytes(b, pattern('f', 'text'), 6, 1), -1, 'from the end');
  assert.equal(HX.findBytes(b, pattern('f', 'text'), 600, 1), -1, 'from past the end');
  assert.equal(HX.findBytes(b, pattern('f', 'text'), -5, 1), 5, 'from before the start');
  assert.equal(HX.findBytes(b, pattern('a', 'text'), 600, -1), 0, 'backward from past the end');
  assert.equal(HX.findBytes(b, pattern('ef', 'text'), 600, -1), 4);
  assert.equal(HX.findBytes(b, pattern('ab', 'text'), 0, -1), 0);
  assert.equal(HX.findBytes(b, pattern('b', 'text'), 0, -1), -1);
  assert.equal(HX.findBytes(b, pattern('a', 'text'), -1, -1), -1, 'backward from before the start');
  assert.equal(HX.findBytes(b, pattern('abcdef', 'text'), 0, 1), 0, 'the whole file');
  assert.equal(HX.findBytes(b, pattern('abcdef', 'text'), 5, -1), 0);
  assert.equal(HX.findBytes(b, pattern('abcdefg', 'text'), 0, 1), -1, 'longer than the file');
  assert.equal(HX.findBytes(new Uint8Array(0), pattern('a', 'text'), 0, 1), -1);
  assert.equal(HX.findBytes(new Uint8Array(0), pattern('a', 'text'), 0, -1), -1);
});

test('findBytes: overlapping matches are found one byte apart, both ways', () => {
  const b = bytesOf('aaaaa');
  const aa = pattern('aa', 'text');
  const forward = [];
  for (let at = HX.findBytes(b, aa, 0, 1); at >= 0; at = HX.findBytes(b, aa, at + 1, 1)) forward.push(at);
  assert.deepEqual(forward, [0, 1, 2, 3]);
  const backward = [];
  for (let at = HX.findBytes(b, aa, b.length, -1); at >= 0; at = HX.findBytes(b, aa, at - 1, -1)) backward.push(at);
  assert.deepEqual(backward, [3, 2, 1, 0]);
  const aba = bytesOf('abababa');
  assert.equal(HX.findBytes(aba, pattern('ababa', 'text'), 1, 1), 2, 'a partial match that restarts inside itself');
  assert.equal(HX.findBytes(aba, pattern('ababa', 'text'), 1, -1), 0);
  assert.equal(HX.findBytes(bytesOf('aabaabaaab'), pattern('aaab', 'text'), 0, 1), 6);
  assert.equal(HX.findBytes(bytesOf('baaabaabaa'), pattern('baaa', 'text'), 9, -1), 0);
});

test('findBytes: agrees with a plain search on random data, and is one pass on a hostile file', () => {
  let x = 12345;
  const rnd = () => { x = (x * 1103515245 + 12345) & 0x7fffffff; return x >> 16; };
  const b = Uint8Array.from({ length: 4000 }, () => rnd() & 3);
  const buf = Buffer.from(b);
  for (let round = 0; round < 300; round++) {
    const p = Uint8Array.from({ length: 1 + (rnd() % 6) }, () => rnd() & 3);
    const from = rnd() % 4100;
    assert.equal(HX.findBytes(b, p, from, 1), buf.indexOf(Buffer.from(p), from), `forward ${[...p]} from ${from}`);
    assert.equal(HX.findBytes(b, p, from, -1), buf.lastIndexOf(Buffer.from(p), from), `backward ${[...p]} from ${from}`);
  }
  // 16 MB of zeros and a 64-byte pattern of zeros ending in a one: no match, and no quadratic work.
  const zeros = new Uint8Array(HX.LIMITS.fileBytes);
  const p = new Uint8Array(64);
  p[63] = 1;
  const q = new Uint8Array(64);
  q[0] = 1;
  const t = process.hrtime.bigint();
  assert.equal(HX.findBytes(zeros, p, 0, 1), -1);
  assert.equal(HX.findBytes(zeros, q, zeros.length, -1), -1);
  const ms = Number(process.hrtime.bigint() - t) / 1e6;
  assert.ok(ms < 3000, `two passes over 16 MB took ${ms.toFixed(0)} ms`);
});

test('findBytes: a pattern that is empty, too long or not bytes, and a direction that is not 1 or -1, find nothing', () => {
  const b = bytesOf('abcdef');
  assert.equal(HX.findBytes(b, new Uint8Array(0), 0, 1), -1);
  assert.equal(HX.findBytes(new Uint8Array(200), new Uint8Array(65), 0, 1), -1, 'more than 64 bytes');
  assert.equal(HX.findBytes(b, [0x61], 0, 1), -1, 'an array is not a pattern');
  assert.equal(HX.findBytes(b, 'a', 0, 1), -1);
  for (const d of [0, 2, -2, '1', null, undefined, NaN, true]) assert.equal(HX.findBytes(b, pattern('a', 'text'), 0, d), -1);
  for (const from of ['0', null, undefined, NaN, 1.5, {}, Infinity]) assert.equal(HX.findBytes(b, pattern('a', 'text'), from, 1), -1);
});

// ---- strings ------------------------------------------------------------------

test('extractStrings: runs of printable ASCII of at least the minimum length, each with its offset', () => {
  const b = bytesOf(0, 'abc', 0, 'abcd', 1, 'hello world', 0xff, 'xyz', 0x7f, 'tail~');
  const r = HX.extractStrings(b);
  assert.deepEqual(r, {
    strings: [
      { offset: 5, text: 'abcd', kind: 'ascii', cut: false },
      { offset: 10, text: 'hello world', kind: 'ascii', cut: false },
      { offset: 26, text: 'tail~', kind: 'ascii', cut: false },
    ],
    total: 3,
    truncated: false,
  });
  for (const s of r.strings) assert.equal(Buffer.from(b.subarray(s.offset, s.offset + s.text.length)).toString('latin1'), s.text, 'the offset is where the string is');
  assert.deepEqual(HX.extractStrings(b, { minLength: 5 }).strings.map((s) => s.text), ['hello world', 'tail~']);
  assert.deepEqual(HX.extractStrings(b, { minLength: 12 }).strings, []);
  assert.deepEqual(HX.extractStrings(bytesOf('whole file')).strings, [{ offset: 0, text: 'whole file', kind: 'ascii', cut: false }]);
  assert.deepEqual(HX.extractStrings(new Uint8Array(0)), { strings: [], total: 0, truncated: false });
  // Tab and line feed are not printable here: they end a run.
  assert.deepEqual(HX.extractStrings(bytesOf('abcd\tefgh\nijkl')).strings.map((s) => s.text), ['abcd', 'efgh', 'ijkl']);
});

test('extractStrings: only 0x20 to 0x7E ever come out, whatever the bytes are', () => {
  let x = 99;
  const b = Uint8Array.from({ length: 200000 }, () => { x = (x * 1103515245 + 12345) & 0x7fffffff; return (x >> 16) & 0xff; });
  for (const utf16 of [false, true]) {
    const r = HX.extractStrings(b, { minLength: 4, utf16 });
    assert.ok(r.strings.length > 0);
    for (const s of r.strings) {
      assert.match(s.text, /^[\x20-\x7e]{4,256}$/);
      assert.ok(HX.isPrintable(s.text));
    }
  }
});

test('extractStrings: the minimum length is a whole number from 4 to 32, anything else lists nothing', () => {
  const b = bytesOf('abcdefgh', 0, 'ijkl');
  assert.equal(HX.extractStrings(b, { minLength: 4 }).strings.length, 2);
  assert.equal(HX.extractStrings(b, { minLength: 32 }).strings.length, 0);
  assert.equal(HX.extractStrings(b, { minLength: 32 }).invalid, undefined);
  for (const minLength of [3, 0, -4, 33, 1000, 4.5, '4', null, NaN, Infinity, {}, [4]]) {
    assert.deepEqual(HX.extractStrings(b, { minLength }), { strings: [], total: 0, truncated: false, invalid: true }, String(minLength));
  }
  for (const utf16 of [1, 'true', null, {}]) assert.equal(HX.extractStrings(b, { utf16 }).invalid, true);
});

test('extractStrings: at most 5,000 strings of at most 256 characters, and it says so', () => {
  const long = new Uint8Array(1000).fill(0x41);
  const one = HX.extractStrings(long);
  assert.equal(one.strings.length, 1);
  assert.equal(one.strings[0].text.length, 256);
  assert.equal(one.strings[0].cut, true);
  assert.equal(one.strings[0].offset, 0);
  assert.equal(HX.extractStrings(new Uint8Array(256).fill(0x41)).strings[0].cut, false, 'exactly 256 is not cut');
  const many = new Uint8Array(6000 * 5);
  for (let i = 0; i < 6000; i++) many.set([0x61, 0x62, 0x63, 0x64, 0], i * 5);
  const r = HX.extractStrings(many);
  assert.equal(r.strings.length, 5000);
  assert.equal(r.total, 6000);
  assert.equal(r.truncated, true);
  assert.equal(r.strings[4999].offset, 4999 * 5, 'the first 5,000, in file order');
  const exact = HX.extractStrings(many.subarray(0, 5000 * 5));
  assert.equal(exact.strings.length, 5000);
  assert.equal(exact.truncated, false);
});

test('extractStrings: UTF-16LE runs only with the option, at either alignment, merged in file order', () => {
  const wide = (s) => { const out = []; for (const ch of s) out.push(ch.charCodeAt(0), 0); return out; };
  const b = bytesOf('head', 0xff, wide('wide text'), 0xff, 0xff, 'tail', 0xff, 0xee, wide('odd!'), 0xff);
  assert.deepEqual(HX.extractStrings(b).strings.map((s) => s.text), ['head', 'tail'], 'not listed without the option');
  const r = HX.extractStrings(b, { utf16: true });
  assert.deepEqual(r.strings.map((s) => [s.offset, s.kind, s.text]), [
    [0, 'ascii', 'head'],
    [5, 'utf16', 'wide text'],
    [25, 'ascii', 'tail'],
    [31, 'utf16', 'odd!'],
  ]);
  assert.equal(r.total, 4);
  assert.equal(b[5], 0x77);
  assert.equal(b[31], 0x6f, 'an odd offset');
  assert.deepEqual(HX.extractStrings(bytesOf(wide('abc')), { utf16: true }).strings, [], 'shorter than the minimum');
  assert.deepEqual(HX.extractStrings(bytesOf(wide('abcde')), { utf16: true, minLength: 5 }).strings.map((s) => s.text), ['abcde']);
  // A wide run is cut at 256 characters too, and the 5,000 cap covers both kinds together.
  const longWide = HX.extractStrings(Uint8Array.from(wide('x'.repeat(400))), { utf16: true });
  assert.deepEqual([longWide.strings[0].text.length, longWide.strings[0].cut], [256, true]);
  const both = new Uint8Array(4000 * 14);
  for (let i = 0; i < 4000; i++) both.set([0x61, 0x62, 0x63, 0x64, 0xff, ...wide('wxyz'), 0xff], i * 14);
  const capped = HX.extractStrings(both, { utf16: true });
  assert.equal(capped.total, 8000);
  assert.equal(capped.strings.length, 5000);
  assert.equal(capped.truncated, true);
  for (let i = 1; i < capped.strings.length; i++) assert.ok(capped.strings[i].offset > capped.strings[i - 1].offset);
});

test('extractStrings: a 16 MB buffer is listed within a time bound', () => {
  const b = new Uint8Array(HX.LIMITS.fileBytes);
  let x = 1;
  for (let i = 0; i < b.length; i++) { x = (x * 1103515245 + 12345) & 0x7fffffff; b[i] = x >> 16; }
  const t = process.hrtime.bigint();
  const r = HX.extractStrings(b, { minLength: 4, utf16: true });
  const ms = Number(process.hrtime.bigint() - t) / 1e6;
  assert.equal(r.strings.length, 5000);
  assert.ok(r.total > 5000 && r.truncated);
  assert.ok(ms < 5000, `took ${ms.toFixed(0)} ms`);
  // The worst case for the list: 16 MB of one printable character is one string of 256 characters.
  const t2 = process.hrtime.bigint();
  const solid = HX.extractStrings(new Uint8Array(HX.LIMITS.fileBytes).fill(0x41), { utf16: true });
  assert.ok(Number(process.hrtime.bigint() - t2) / 1e6 < 5000);
  assert.deepEqual([solid.strings.length, solid.strings[0].text.length, solid.total], [1, 256, 1]);
});

test('filters: a plain substring test, no pattern language, at most 100 plain characters', () => {
  const strings = HX.extractStrings(bytesOf('Hello.World', 0, 'a.c+', 0, 'abcd', 0, 'flag{x}', 0, '(?:x)[a-z]*')).strings;
  const f = (text) => { const r = HX.parseFilter(text); assert.equal(r.ok, true); return HX.filterStrings(strings, r.value).map((s) => s.text); };
  assert.deepEqual(f(''), ['Hello.World', 'a.c+', 'abcd', 'flag{x}', '(?:x)[a-z]*']);
  assert.deepEqual(f('WORLD'), ['Hello.World'], 'case does not matter');
  assert.deepEqual(f('a.c'), ['a.c+'], 'a dot is a dot');
  assert.deepEqual(f('.*'), []);
  assert.deepEqual(f('[a-z]*'), ['(?:x)[a-z]*']);
  assert.deepEqual(f('(?:'), ['(?:x)[a-z]*'], 'an unfinished group is just text');
  assert.deepEqual(f('{x}'), ['flag{x}']);
  assert.equal(HX.parseFilter('a'.repeat(100)).ok, true);
  assert.match(HX.parseFilter('a'.repeat(101)).error, /at most 100/);
  assert.match(HX.parseFilter('caffè').error, /plain/);
  assert.match(HX.parseFilter('a\nb').error, /plain/);
  for (const bad of HOSTILE.filter((v) => typeof v !== 'string')) assert.equal(HX.parseFilter(bad).ok, false);
  assert.doesNotMatch(src, /new RegExp|RegExp\(/, 'no regular expression is built from input');
  assert.deepEqual(HX.filterStrings(strings, 'x'.repeat(101)), []);
});

test('stringsToText: one line per string with its offset, within the note size, and a count of what was left out', () => {
  const strings = HX.extractStrings(bytesOf(0, 'first', 0, 'second one', 0, 'third')).strings;
  assert.deepEqual(HX.stringsToText(strings, 1000), { text: '0x00000001  first\n0x00000007  second one\n0x00000012  third', included: 3, omitted: 0 });
  assert.deepEqual(HX.stringsToText(strings, 1000, 'Strings from a file\n'), { text: 'Strings from a file\n\n0x00000001  first\n0x00000007  second one\n0x00000012  third', included: 3, omitted: 0 });
  const two = HX.stringsToText(strings, 41);
  assert.deepEqual([two.included, two.omitted], [2, 1]);
  assert.ok(two.text.length <= 41);
  assert.deepEqual(HX.stringsToText(strings, 5), { text: '', included: 0, omitted: 3 });
  assert.deepEqual(HX.stringsToText(strings, 0), { text: '', included: 0, omitted: 3 });
  // 5,000 strings of 256 characters do not fit in a 1,000,000-character note: the rest is counted.
  const many = Array.from({ length: 5000 }, (_, i) => ({ offset: i * 300, text: 'x'.repeat(256), kind: 'ascii', cut: false }));
  const big = HX.stringsToText(many, 1000000, 'head\n');
  assert.ok(big.text.length <= 1000000);
  assert.equal(big.included + big.omitted, 5000);
  assert.ok(big.omitted > 0 && big.included > 3000);
  // Text that is not plain ASCII never reaches a note through here.
  assert.equal(HX.stringsToText([{ offset: 0, text: 'ok\u0000no' }, { offset: 9, text: 'fine' }], 1000).text, '0x00000009  fine');
});

// ---- offsets ------------------------------------------------------------------

test('parseOffset: decimal or 0x hex, inside the file', () => {
  assert.deepEqual(HX.parseOffset('0', 10), { ok: true, value: 0 });
  assert.deepEqual(HX.parseOffset('9', 10), { ok: true, value: 9 });
  assert.deepEqual(HX.parseOffset('4096', 5000), { ok: true, value: 4096 });
  assert.deepEqual(HX.parseOffset('0x1000', 5000), { ok: true, value: 4096 });
  assert.deepEqual(HX.parseOffset('0X1f', 5000), { ok: true, value: 31 });
  assert.deepEqual(HX.parseOffset('0xFFFFFF', 16 * 1024 * 1024), { ok: true, value: 0xffffff });
  assert.deepEqual(HX.parseOffset('  12  ', 100), { ok: true, value: 12 }, 'spaces around it are not part of it');
  assert.deepEqual(HX.parseOffset('0010', 100), { ok: true, value: 10 }, 'decimal, never octal');
  assert.deepEqual(HX.parseOffset('0x0', 1), { ok: true, value: 0 });
});

test('parseOffset: negative, past the end, junk and an empty file are refused with a message', () => {
  const refused = (text, size, re) => {
    const r = HX.parseOffset(text, size);
    assert.equal(r.ok, false, JSON.stringify(text));
    assert.equal(r.value, undefined);
    assert.match(r.error, re, JSON.stringify(text));
  };
  refused('-1', 10, /not an offset/);
  refused('-0x10', 10, /not an offset/);
  refused('10', 10, /past the end.*last byte is at 9 \(0x9\)/);
  refused('0xa', 10, /past the end/);
  refused('99999999999999999999', 10, /past the end/);
  refused('0xffffffffffffffffff', 10, /past the end/);
  refused('0', 0, /file is empty/);
  refused('', 10, /Type an offset/);
  refused('   ', 10, /Type an offset/);
  for (const junk of ['abc', '12abc', '1 2', '1e3', '1.5', '0x', '0xg', '0x1 0', '+5', '１２', '0b11', '0o7', '12\n', 'NaN', 'Infinity', '1,000', '0x-1', 'x10', '12\r', ' 12', '12 ']) {
    refused(junk, 1000000, junk.startsWith('0x') && junk.length > 2 ? /not a hex offset/ : /not an offset/);
  }
  refused('1'.repeat(21), 10, /not an offset/);
  refused('1'.repeat(500), 10, /not an offset/);
  for (const bad of HOSTILE.filter((v) => typeof v !== 'string')) assert.equal(HX.parseOffset(bad, 10).ok, false);
  for (const size of [-1, 1.5, NaN, '10', null, undefined, Infinity]) assert.deepEqual(HX.parseOffset('0', size), { ok: false, error: 'No file is open.' });
});

test('parseMinLength: a whole number from 4 to 32 as typed', () => {
  for (const [text, value] of [['4', 4], ['32', 32], ['10', 10], [' 8 ', 8], ['\t20', 20]]) assert.deepEqual(HX.parseMinLength(text), { ok: true, value });
  // A leading zero is refused whatever the length: "04" and "004" get the same answer.
  for (const text of ['04', '004', '08', '010', '00', '0004']) assert.deepEqual(HX.parseMinLength(text), { ok: false, error: 'Use a whole number from 4 to 32.' }, text);
  for (const text of ['3', '33', '0', '', ' ', '-4', '4.0', '1e1', 'four', '4 4', '100', '0x8', '４', '8\n', ' 8']) {
    assert.deepEqual(HX.parseMinLength(text), { ok: false, error: 'Use a whole number from 4 to 32.' }, text);
  }
  for (const bad of HOSTILE.filter((v) => typeof v !== 'string')) assert.equal(HX.parseMinLength(bad).ok, false);
});

// ---- hostile arguments --------------------------------------------------------

test('hostile arguments never throw', () => {
  const good = bytesOf('some bytes to look at');
  const fns = [
    (a, b, c) => HX.formatRows(a, b, c),
    (a, b, c) => HX.rowParts(a, b, c),
    (a) => HX.dumpText(a),
    (a) => HX.pageStart(a),
    (a) => HX.lastPageStart(a),
    (a) => HX.detectType(a),
    (a, b) => HX.parsePattern(a, b),
    (a, b) => HX.parseOffset(a, b),
    (a) => HX.parseMinLength(a),
    (a) => HX.parseFilter(a),
    (a, b, c, d) => HX.findBytes(a, b, c, d),
    (a, b) => HX.extractStrings(a, b),
    (a, b) => HX.filterStrings(a, b),
    (a, b, c) => HX.stringsToText(a, b, c),
    (a) => HX.isPrintable(a),
    (a) => HX.formatSize(a),
  ];
  const values = [...HOSTILE, good];
  for (const fn of fns) {
    for (const a of values) {
      for (const b of values) {
        assert.doesNotThrow(() => fn(a, b, 0, 1), `${fn} with ${String(a)}, ${String(b)}`);
        assert.doesNotThrow(() => fn(good, good, a, b));
        assert.doesNotThrow(() => fn(a, { minLength: b, utf16: a }, b, a));
      }
    }
  }
  assert.deepEqual(HX.formatRows('abc', 0, 1), [], 'a string is not bytes');
  assert.deepEqual(HX.formatRows([1, 2, 3], 0, 1), [], 'an array is not bytes');
  assert.deepEqual(HX.detectType('PK\u0003\u0004'), { id: 'unknown', name: 'unknown' });
  assert.deepEqual(HX.extractStrings('abcdefgh'), { strings: [], total: 0, truncated: false, invalid: true });
  assert.deepEqual(HX.rowParts({ offset: 0, hex: ['<b>', '41'], ascii: 'xy' }).ascii, ['xy', '', '']);
  assert.deepEqual(HX.filterStrings([null, 5, { text: 5 }, { text: 'ok', offset: -1 }, { text: 'kept', offset: 0 }], ''), [{ text: 'kept', offset: 0 }]);
  assert.equal(HX.formatSize(0), '0 bytes');
  assert.equal(HX.formatSize(1), '1 byte');
  assert.equal(HX.formatSize(2048), '2,048 bytes (2.0 KB)');
  assert.equal(HX.formatSize(16 * 1024 * 1024), '16,777,216 bytes (16.0 MB)');
  assert.equal(HX.formatSize(-1), '');
});

test('the module is pure: no page, no storage, no log, no timers, no network', () => {
  assert.doesNotMatch(src, /\bdocument\.|\bwindow\.|console\.|localStorage|sessionStorage|setTimeout|fetch\(|XMLHttpRequest|eval\(|Function\(|import\(|require\(/);
});

// ---- the page code ------------------------------------------------------------

const dialog = slice(app, '// ------------------------------------------------------------- hex view', '  // JWT ---');

test('the dialog is sensitive, so any lock closes and empties it, and nothing opens on a locked page', () => {
  assert.match(dialog, /async function hexViewDialog\(\) \{\n\s+if \(appLocked\(\)\) return;/);
  assert.equal(dialog.split('showDialog({').length - 1, 1, 'one dialog');
  assert.match(dialog, /showDialog\(\{\n\s+title: 'View a file as hex',\n\s+className: 'wide hex',\n\s+sensitive: true,/);
  // A lock of the encrypted notes and a lock of the whole app both close a sensitive dialog.
  assert.match(slice(app, 'async function lockAll(reason) {', 'S.keys.clear();'), /if \(finishCurrentDialog && \(dialogSensitive \|\|/);
  assert.match(slice(app, 'async function lockApp() {', 'async function lockInPage() {'), /if \(finishCurrentDialog\) finishCurrentDialog\(null\);/);
  assert.match(slice(app, 'function wipePage() {', 'function blockWindow(mode) {'), /if \(finishCurrentDialog\) finishCurrentDialog\(null\);/);
});

test('the size is checked before the file is read, and again on what was read', () => {
  const load = slice(dialog, 'async function load(file, said = \'\') {', '/** A page button');
  const check = load.indexOf('if (typeof file.size !== \'number\' || !(file.size <= HX.LIMITS.fileBytes)) {');
  const read = load.indexOf('await file.arrayBuffer()');
  assert.ok(check > 0 && read > check, 'the check comes first');
  assert.equal(load.split('file.arrayBuffer()').length - 1, 1, 'one read');
  assert.equal(dialog.split('.arrayBuffer()').length - 1, 1);
  assert.match(load.slice(check, read), /status\.textContent = `That file is larger than \$\{HEX_LIMIT_TEXT\}, the limit for the hex view, so it was not read\.`;\n\s+return;/);
  assert.match(load.slice(read), /if \(buf\.byteLength > HX\.LIMITS\.fileBytes\) \{/);
  assert.ok(dialog.includes('const HEX_LIMIT_TEXT = `${HX.LIMITS.fileBytes / (1024 * 1024)} MB`;'), 'the message names the limit');
  assert.doesNotMatch(dialog, /\.text\(\)|\.stream\(\)|FileReader|readAs/);
});

test('the bytes live in one place and are dropped on close, on a lock and when another file is chosen', () => {
  assert.equal((dialog.match(/st\.bytes = /g) || []).length, 2, 'set once after a read, cleared once in drop()');
  const drop = slice(dialog, 'function drop() {', 'function showTab(which) {');
  for (const field of ['bytes = null', "name = ''", "sha = ''", 'rows = []', 'mark = null', 'strings = []', 'listed = []', 'selected = null']) assert.ok(drop.includes(`st.${field};`), field);
  assert.match(drop, /noteText = null;/);
  assert.match(drop, /for \(const el of \[grid, list, flagsBox\]\) el\.replaceChildren\(\);/);
  assert.match(drop, /for \(const el of \[nameEl, sizeEl, typeEl, shaEl, pos, selLabel, hexErr, strErr, strStatus\]\) el\.textContent = '';/);
  // Another file: the previous bytes go before the new file is even measured.
  assert.match(slice(dialog, 'async function load(file, said = \'\') {', '/** A page button'), /const seq = \+\+loadSeq;\n\s+drop\(\);[^\n]*\n[^\n]*\n\s+if \(typeof file\.size/);
  // A read that finishes after the dialog closed, after a lock, or after another file was chosen keeps nothing.
  assert.match(dialog, /if \(closed \|\| seq !== loadSeq \|\| gen !== M\.gen \|\| appLocked\(\)\) return;\n\s+st\.bytes = bytes;/);
  // Close (by hand or by a lock, both resolve the dialog): everything goes, and the drop target with it.
  const end = dialog.slice(dialog.indexOf('} finally {\n      closed = true;'));
  assert.match(end, /^\} finally \{\n\s+closed = true;\n\s+if \(hexDrop === takeDrop\) hexDrop = null;\n\s+\}\n\s+const note = res === 'note' \? noteText : null;\n\s+drop\(\);/);
  assert.match(end, /if \(!note \|\| gen !== M\.gen \|\| appLocked\(\)\) return;/, 'no note is made on a locked or cleared page');
  // Nothing of the file is kept outside the dialog's own object.
  assert.doesNotMatch(dialog, /\bS\.[a-zA-Z]+ = |localStorage|sessionStorage|persistNow|schedulePersist|platform\./);
});

test('no element receives a blob or data URL, and the file reaches the page only as text nodes', () => {
  assert.doesNotMatch(dialog, /createObjectURL|URL\.|blob:|data:|new Blob|\.src\b|\.href\b|srcdoc|\.data\b/);
  assert.doesNotMatch(dialog, /h\('(img|a|iframe|object|embed|video|audio|source|canvas|svg|link|script|style)'/);
  assert.doesNotMatch(dialog, /innerHTML|insertAdjacentHTML|outerHTML|document\.write|\.style\b|setAttribute\('style'|new RegExp|eval\(/);
  const made = [...dialog.matchAll(/\bh\('([a-z0-9]+)'/g)].map((m) => m[1]);
  assert.deepEqual([...new Set(made)].sort(), ['button', 'code', 'dd', 'div', 'dl', 'dt', 'input', 'label', 'mark', 'option', 'p', 'select', 'span']);
  // The name is set as text, and what the grid and the list show comes from the module's rows and strings.
  assert.match(dialog, /nameEl\.textContent = st\.name;/);
  assert.match(dialog, /st\.name = HX\.displayName\(typeof file\.name === 'string' \? file\.name : ''\);/);
  assert.equal((dialog.match(/file\.name/g) || []).length, 2, 'the name is read in that one line and goes nowhere else');
  assert.match(dialog, /st\.rows = HX\.formatRows\(st\.bytes, st\.page, HX\.LIMITS\.pageRows\);/, 'one page of rows at a time');
  assert.match(dialog, /if \(!s \|\| !HX\.isPrintable\(f\.flag\)\) \{ hidden\+\+; continue; \}/, 'a decoded flag that is not plain ASCII is not shown');
  // Only the kind of an error is logged: never the file's name or its bytes.
  const logs = [...dialog.matchAll(/console\.[a-z]+\(([^\n]*)\);/g)].map((m) => m[1].replace(/\);.*$/, ''));
  assert.deepEqual(logs, ["'hex view read failed', errName(err)", "'hex view hash failed', errName(err)"]);
});

test('every input is validated by the module and a refusal is shown, not repaired', () => {
  assert.match(dialog, /const r = HX\.parseOffset\(offInput\.value, size\(\)\);\n\s+if \(!r\.ok\) \{ hexErr\.textContent = r\.error; return; \}/);
  assert.match(dialog, /const mode = modeSel\.value === 'hex' \? 'hex' : 'text';[^\n]*\n\s+const r = HX\.parsePattern\(patInput\.value, mode\);\n\s+if \(!r\.ok\) \{ hexErr\.textContent = r\.error; return; \}/);
  assert.match(dialog, /const min = HX\.parseMinLength\(minInput\.value\);\n\s+if \(!min\.ok\) \{ strErr\.textContent = min\.error; return; \}/);
  assert.match(dialog, /const f = HX\.parseFilter\(filterInput\.value\);\n\s+if \(!f\.ok\) \{ strErr\.textContent = f\.error; return; \}/);
  assert.match(dialog, /HX\.findBytes\(st\.bytes, r\.value, from, direction\)/);
  assert.ok(dialog.includes('const HEX_STRING_ROWS = 200;'), 'the list is drawn 200 rows at a time');
  assert.match(dialog, /const stop = Math\.min\(st\.listed\.length, st\.shown \+ HEX_STRING_ROWS\);/);
  assert.match(dialog, /sha = \(await secops\.hashBytes\(bytes\)\)\['SHA-256'\] \|\| '';/, 'the hashing of "Hash a file"');
  assert.match(dialog, /ctf\.findFlags\(st\.strings\.map\(\(s\) => s\.text\)\.join\('\\n'\), S\.settings\.flagPrefixes\)/);
  assert.match(dialog, /HX\.stringsToText\(st\.listed, store\.LIMITS\.body, noteHeader\(\)\)/, 'within the note size limit');
});

test('the command is registered in Tools and in CTF, wrapped in an arrow function', () => {
  const cmds = slice(app, 'function commandList() {', '].filter((c) => c.when);');
  assert.ok(cmds.includes("C('Tools', 'View a file as hex…', () => hexViewDialog()),"));
  assert.ok(cmds.includes("C('CTF', 'View a file as hex…', () => hexViewDialog()),"));
  assert.doesNotMatch(app, /[,(] ?hexViewDialog\)/, 'never handed over as a listener or callback');
  assert.doesNotMatch(dialog, /addEventListener\('[a-z]+', (load|showPage|find|goTo|listStrings|applyFilter|drawStrings|jumpTo|showFlags|openAsNote|drop)\)/, 'no function with parameters is a bare listener');
});

test('a file dropped while the hex view is open goes to it and is never imported as a note', () => {
  const wire = slice(app, 'let dragDepth = 0;', "document.addEventListener('keydown', onGlobalKeydown);");
  const drop = slice(wire, "window.addEventListener('drop', (e) => {", '    });');
  const toHex = drop.indexOf('if (hexDrop) {');
  assert.match(drop.slice(toHex, drop.indexOf('const dropped')), /hexDrop\(\[\.\.\.e\.dataTransfer\.files\], !!\(entry && entry\.isDirectory === true\)\);\n\s+return;\n\s+\}/);
  const toImport = drop.indexOf('importFiles(dropped);');
  assert.ok(toHex > 0 && toImport > toHex, 'the hex view is asked first, and its branch returns');
  assert.ok(drop.indexOf('if (appLocked()) return;') < toHex, 'a locked page takes no drop at all');
  assert.match(wire, /if \(hasFiles\(e\) && !appLocked\(\)\) \{ e\.preventDefault\(\); if \(hexDrop\) return; dragDepth\+\+; els\.dropzone\.hidden = false; \}/, 'no import hint over the hex view');
  assert.equal(app.split('importFiles(').length - 1, 4, 'the function, the file chooser, the window drop and the files of an editor drop that are not pictures: the hex view never calls it');
  assert.ok(drop.indexOf('dropOnEditor(dropped)') > toHex, 'a drop on the editor is routed only after the hex view was asked');
  assert.doesNotMatch(dialog, /importFiles|els\.fileInput|els\.hashFileInput/);
  assert.match(dialog, /hexDrop = takeDrop;/);
});

test('hexview.js is loaded once, before app.js, and the grid is styled with classes and tokens only', () => {
  assert.equal(html.split('<script src="js/core/hexview.js"></script>').length - 1, 1);
  assert.ok(html.indexOf('js/core/ctf.js') < html.indexOf('js/core/hexview.js'));
  assert.ok(html.indexOf('js/core/hexview.js') < html.indexOf('js/app.js'));
  assert.equal(html.split('type="file"').length - 1, 2, 'the page has no third static file chooser: the hex view makes its own inside the dialog');
  const rules = slice(css, '/* ---------- hex view', '@media (max-width: 760px) {');
  assert.match(rules, /\.hex-row \{ display: flex; gap: 2ch; width: max-content; white-space: pre; \}/);
  assert.match(rules, /\.hex-grid \{[^}]*font-family: var\(--mono\);/);
  assert.doesNotMatch(rules, /#[0-9a-fA-F]{3,8}\b|rgb\(|url\(/, 'tokens only, and nothing is fetched');
  assert.match(rules, /\.modal\.hex \[hidden\] \{ display: none; \}/);
});

// ---- review findings ----------------------------------------------------------

test('displayName: a plain name as it is, anything else with every other code point written out', () => {
  assert.equal(HX.displayName('report (final) v2.docx'), 'report (final) v2.docx');
  assert.equal(HX.displayName('a\\b.txt'), 'a\\b.txt', 'a backslash in a plain name stays');
  assert.equal(HX.displayName(''), '');
  // A right-to-left override that would show "evilexe.png": the name is shown in the order it is stored.
  assert.equal(HX.displayName('evil‮gnp.exe'), 'evil\\u202egnp.exe');
  assert.equal(HX.displayName('pay‍load.txt'), 'pay\\u200dload.txt', 'a zero-width joiner');
  assert.equal(HX.displayName('a​⁠﻿b'), 'a\\u200b\\u2060\\ufeffb');
  assert.equal(HX.displayName('x\ud800y'), 'x\\ud800y', 'a lone high surrogate');
  assert.equal(HX.displayName('x\udc00'), 'x\\udc00', 'a lone low surrogate');
  assert.equal(HX.displayName('\ud83d'), '\\ud83d');
  assert.equal(HX.displayName('😀.png'), '\\u{1f600}.png');
  assert.equal(HX.displayName('caffè.txt'), 'caff\\u00e8.txt');
  assert.equal(HX.displayName('pаypal.exe'), 'p\\u0430ypal.exe', 'a Cyrillic look-alike');
  assert.equal(HX.displayName('a\nb\tc\u0000d\u007f'), 'a\\u000ab\\u0009c\\u0000d\\u007f');
  // Once anything is written out, a real backslash is too, so the result can be read only one way.
  assert.equal(HX.displayName('a\\u202eb‮'), 'a\\u005cu202eb\\u202e');
  assert.notEqual(HX.displayName('a\\u202eb‮'), HX.displayName('a‮b‮'));
});

test('displayName: at most 200 characters of the name, and the result says so; always printable ASCII', () => {
  const long = HX.displayName('n'.repeat(300));
  assert.equal(long, `${'n'.repeat(200)}... (the first 200 of 300 characters)`);
  assert.equal(HX.displayName('n'.repeat(200)), 'n'.repeat(200), 'exactly 200 is not cut');
  const wide = HX.displayName('‮'.repeat(300));
  assert.equal(wide, `${'\\u202e'.repeat(200)}... (the first 200 of 300 characters)`);
  assert.ok(wide.length < 1300, 'bounded');
  // A pair cut in half by the limit is written as the half that is left.
  assert.ok(HX.displayName(`${'a'.repeat(199)}😀`).startsWith(`${'a'.repeat(199)}\\ud83d... (`));
  let x = 7;
  for (let round = 0; round < 300; round++) {
    let name = '';
    const n = 1 + (x % 40);
    for (let i = 0; i < n; i++) { x = (x * 1103515245 + 12345) & 0x7fffffff; name += String.fromCharCode((x >> 8) & 0xffff); }
    assert.match(HX.displayName(name), /^[\x20-\x7e]*$/);
    assert.ok(HX.isPrintable(HX.displayName(name)));
  }
  for (const bad of HOSTILE.filter((v) => typeof v !== 'string')) assert.equal(HX.displayName(bad), '');
});

test('a match that crosses a page boundary is marked on both pages', () => {
  const b = new Uint8Array(3 * 4096);
  b.set(bytesOf('crossing'), 4096 - 3);
  const at = HX.findBytes(b, pattern('crossing', 'text'), 0, 1);
  assert.equal(at, 4093);
  const mark = { from: at, to: at + 8 };
  const parts = (page) => HX.formatRows(b, page, 256).map((row) => HX.rowParts(row, mark.from, mark.to).ascii[1]).join('');
  assert.equal(parts(0), 'cro', 'the start, at the end of the first page');
  assert.equal(parts(4096), 'ssing', 'the rest, at the top of the next page');
  assert.equal(parts(8192), '', 'and nowhere else');
  assert.equal(HX.formatRows(b, 0, 256).map((row) => HX.rowParts(row, mark.from, mark.to).hex[1]).join(''), '63 72 6f');
  // The dialog keeps the mark while the pages are turned, and starts the next search from the page on screen.
  assert.match(dialog, /function showPage\(offset, mark = st\.mark\) \{/);
  assert.match(dialog, /function turnTo\(offset\) \{\n\s+st\.findAt = null;\n\s+st\.anchor = null;\n\s+showPage\(offset\);\n\s+\}/);
  for (const name of ['First', 'Previous', 'Next', 'Last']) assert.match(dialog, new RegExp(`btn\\('${name}', \\(\\) => turnTo\\(`));
  assert.match(dialog, /const p = mark \? HX\.rowParts\(row, mark\.from, mark\.to\) : HX\.rowParts\(row\);/);
  assert.match(dialog, /if \(at \+ r\.value\.length > st\.page \+ HX\.LIMITS\.pageBytes\) hexErr\.textContent = 'This match goes on at the top of the next page, where it is marked too\.';/);
  assert.match(slice(dialog, 'function drop() {', 'function showTab(which) {'), /st\.mark = null;\n\s+st\.findAt = null;\n\s+st\.anchor = null;/, 'another file starts without a mark');
});

test('Open strings as a note: what would stop the note is checked before the dialog closes, and said in the dialog', () => {
  const fn = slice(dialog, 'function openAsNote() {', "input.addEventListener('change'");
  const close = fn.indexOf("if (finishCurrentDialog) finishCurrentDialog('note');");
  assert.ok(close > 0);
  const before = fn.slice(0, close);
  assert.match(before, /if \(appLocked\(\) \|\| gen !== M\.gen\) return;/);
  assert.match(before, /if \(S\.notes\.length >= store\.LIMITS\.notes\) \{\n\s+strErr\.textContent = `You have reached \$\{store\.LIMITS\.notes\} notes, so no note was made\. The strings are still here: delete a note, then try again\.`;\n\s+return;\n\s+\}/);
  assert.match(before, /if \(!S\.storageOk && !noteWarned\) \{\n\s+noteWarned = true;\n\s+strErr\.textContent = 'Notes are not being saved in this session:[^']*';\n\s+return;\n\s+\}/);
  assert.equal(fn.split('finishCurrentDialog(').length - 1, 1, 'one way out, after every check');
  // The same limit is what addNote itself refuses on, so the check here is the real one.
  assert.match(slice(app, 'function addNote(body, caretPos, ','const n = store.createNote(body);'), /if \(S\.notes\.length >= store\.LIMITS\.notes\) \{/);
});

test('hexDrop is given back in a finally, so no failure can leave it set and swallow later drops', () => {
  const tail = dialog.slice(dialog.indexOf('let res = null;'));
  assert.match(tail, /^let res = null;\n\s+try \{\n(\s+\/\/[^\n]*\n)*\s+hexDrop = takeDrop;\n\s+res = await showDialog\(\{/);
  assert.match(tail, /\}\);\n\s+\} finally \{\n\s+closed = true;\n\s+if \(hexDrop === takeDrop\) hexDrop = null;\n\s+\}/);
  assert.equal((app.match(/hexDrop = /g) || []).length, 3, 'declared null, set inside the try, cleared in the finally');
  assert.ok(tail.indexOf('hexDrop = takeDrop;') > tail.indexOf('try {') && tail.indexOf('hexDrop = takeDrop;') < tail.indexOf('} finally {'));
});

test('several files dropped on the hex view: the first is shown and the dialog says so; a folder gets a clear message', () => {
  const take = slice(dialog, 'const takeDrop = (files, folder) => {', 'let res = null;');
  assert.match(take, /if \(folder === true\) \{\n\s+\+\+loadSeq;[^\n]*\n\s+drop\(\);\n\s+status\.textContent = 'That is a folder\. Drop one file, or use Choose a file\.';\n\s+return;\n\s+\}/);
  assert.match(take, /if \(!list\.length\) \{ status\.textContent = 'Nothing that can be read was dropped\.[^']*'; return; \}/);
  assert.match(take, /load\(list\[0\], list\.length > 1 \? `\$\{list\.length\} files were dropped: this is the first one\. The others were not read\.` : ''\);/);
  assert.equal(take.split('load(').length - 1, 1, 'one file is read, whatever was dropped');
  const load = slice(dialog, 'async function load(file, said = \'\') {', '/** A page button');
  assert.match(load, /status\.textContent = said;/, 'said once the file is on screen');
  assert.match(load, /status\.textContent = 'That could not be read\. If it is a folder, drop one file instead\.';/, 'a folder the browser did not name as one');
  // Whether it is a folder is asked while the drop is handled, from the browser's own entry, never from the name.
  const wire = slice(app, "window.addEventListener('drop', (e) => {", 'const dropped = [...e.dataTransfer.files];');
  assert.match(wire, /const item = e\.dataTransfer\.items && e\.dataTransfer\.items\[0\];\n\s+const entry = item && typeof item\.webkitGetAsEntry === 'function' \? item\.webkitGetAsEntry\(\) : null;/);
});

test('copies from the hex view are text of a file: they never say "Copied from an encrypted note"', () => {
  const copies = [...dialog.matchAll(/copyText\(([^\n]*?)\)[;)]/g)].map((m) => m[1]);
  assert.equal(copies.length, 4);
  for (const c of copies) assert.match(c, /, NOT_FROM_NOTE$/, c);
});
