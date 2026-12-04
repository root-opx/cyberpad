'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const redact = require('../js/core/redact.js');
const redactui = require('../js/ui/redact.js');

const root = path.join(__dirname, '..');
const read = (...p) => fs.readFileSync(path.join(root, ...p), 'utf8');

const pkgVersion = JSON.parse(read('package.json')).version;
const htmlRaw = read('index.html');
const html = htmlRaw.replace(/\?v=[0-9.]+"/g, '"');
const coreSrc = read('js', 'core', 'redact.js');
const uiSrc = read('js', 'ui', 'redact.js');
const appSrc = read('js', 'app.js');
const domSrc = read('js', 'ui', 'dom.js');
const cssSrc = read('css', 'style.css');

const SAFE_ATTR = /^(class|id|type|role|title|href|target|rel|download|start|tabindex|for|name|value|placeholder|autocomplete|maxlength|hidden|checked|disabled|aria-[a-z-]+|data-[a-z0-9-]+)$/;

function makeBuffer(width, height, fillFn) {
  const buf = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [r, g, b, a] = fillFn(x, y);
      const i = (y * width + x) * 4;
      buf[i] = r;
      buf[i + 1] = g;
      buf[i + 2] = b;
      buf[i + 3] = a;
    }
  }
  return buf;
}

function pixelAt(buf, width, x, y) {
  const i = (y * width + x) * 4;
  return [buf[i], buf[i + 1], buf[i + 2], buf[i + 3]];
}

// --------------------------------------------------------- limits & blockSize

test('LIMITS and MODES are frozen with the approved bounds', () => {
  assert.ok(Object.isFrozen(redact.LIMITS));
  assert.deepEqual({ ...redact.LIMITS }, { maxBoxes: 200, minBlock: 8, maxBlock: 64 });
  assert.ok(Object.isFrozen(redact.MODES));
  assert.deepEqual([...redact.MODES], ['black', 'pixelate']);
});

test('blockSize is deterministic and clamped to [minBlock, maxBlock]', () => {
  assert.equal(redact.blockSize(1, 1), 8);
  assert.equal(redact.blockSize(100, 200), 8);
  assert.equal(redact.blockSize(320, 400), 8);
  assert.equal(redact.blockSize(800, 600), 15);
  assert.equal(redact.blockSize(1920, 1080), 27);
  assert.equal(redact.blockSize(2560, 2560), 64);
  assert.equal(redact.blockSize(8192, 4882), 64);
  // Invalid dimensions fall back safely without throwing.
  for (const [w, h] of [[0, 100], [-5, 100], [NaN, 100], [Infinity, 100], [10.5, 100], ['100', 100], [null, undefined]]) {
    assert.equal(redact.blockSize(w, h), 8, `${w}x${h}`);
  }
});

// --------------------------------------------------------------- normalizeBox

test('normalizeBox: normalizes xywh, x1y1x2y2, negative drags, fractions and clamping', () => {
  // Standard xywh
  assert.deepEqual(redact.normalizeBox({ x: 10, y: 20, w: 30, h: 40, mode: 'black' }, 200, 100), {
    x: 10, y: 20, w: 30, h: 40, mode: 'black',
  });
  // Standard x1y1x2y2 with pixelate
  assert.deepEqual(redact.normalizeBox({ x1: 10, y1: 20, x2: 40, y2: 60, mode: 'pixelate' }, 200, 100), {
    x: 10, y: 20, w: 30, h: 40, mode: 'pixelate',
  });
  // Omitted mode defaults to 'black'
  assert.deepEqual(redact.normalizeBox({ x: 5, y: 5, w: 10, h: 10 }, 100, 100), {
    x: 5, y: 5, w: 10, h: 10, mode: 'black',
  });
  // Dragged right-to-left and bottom-to-top (negative w/h)
  assert.deepEqual(redact.normalizeBox({ x: 50, y: 60, w: -20, h: -30, mode: 'black' }, 100, 100), {
    x: 30, y: 30, w: 20, h: 30, mode: 'black',
  });
  // Reversed corners (x2 < x1, y2 < y1)
  assert.deepEqual(redact.normalizeBox({ x1: 80, y1: 90, x2: 20, y2: 10, mode: 'pixelate' }, 100, 100), {
    x: 20, y: 10, w: 60, h: 80, mode: 'pixelate',
  });
  // Fractional coordinates: floor start, ceil end
  assert.deepEqual(redact.normalizeBox({ x: 10.7, y: 20.3, w: 5.1, h: 3.2, mode: 'black' }, 100, 100), {
    x: 10, y: 20, w: 6, h: 4, mode: 'black',
  });
  // Clamping to image boundaries
  assert.deepEqual(redact.normalizeBox({ x: -15, y: -20, w: 35, h: 45, mode: 'black' }, 100, 100), {
    x: 0, y: 0, w: 20, h: 25, mode: 'black',
  });
  assert.deepEqual(redact.normalizeBox({ x: 80, y: 90, w: 50, h: 50, mode: 'pixelate' }, 100, 100), {
    x: 80, y: 90, w: 20, h: 10, mode: 'pixelate',
  });
});

test('normalizeBox: strictly rejects zero-area, out-of-bounds, unknown modes and bad inputs', () => {
  // Zero area (including fractional click)
  assert.equal(redact.normalizeBox({ x: 10, y: 10, w: 0, h: 20, mode: 'black' }, 100, 100), null);
  assert.equal(redact.normalizeBox({ x: 10, y: 10, w: 20, h: 0, mode: 'black' }, 100, 100), null);
  assert.equal(redact.normalizeBox({ x: 10.5, y: 10.5, w: 0, h: 0, mode: 'black' }, 100, 100), null);
  assert.equal(redact.normalizeBox({ x1: 10.5, y1: 10.5, x2: 10.5, y2: 20, mode: 'black' }, 100, 100), null);
  // Completely outside image
  assert.equal(redact.normalizeBox({ x: -20, y: 10, w: 15, h: 15, mode: 'black' }, 100, 100), null);
  assert.equal(redact.normalizeBox({ x: 100, y: 10, w: 20, h: 20, mode: 'black' }, 100, 100), null);
  assert.equal(redact.normalizeBox({ x: 10, y: 105, w: 20, h: 20, mode: 'black' }, 100, 100), null);
  // Unknown / invalid modes rejected strictly
  for (const mode of ['blur', 'white', 'BLACK', 'Pixelate', '', null, 0, true, [], {}, '__proto__', 'constructor']) {
    assert.equal(redact.normalizeBox({ x: 0, y: 0, w: 10, h: 10, mode }, 100, 100), null, `mode ${String(mode)}`);
  }
  // NaN / Infinity / non-number coordinates
  for (const bad of [NaN, Infinity, -Infinity, '10', null, undefined, true, {}]) {
    assert.equal(redact.normalizeBox({ x: bad, y: 0, w: 10, h: 10, mode: 'black' }, 100, 100), null);
    assert.equal(redact.normalizeBox({ x: 0, y: bad, w: 10, h: 10, mode: 'black' }, 100, 100), null);
    assert.equal(redact.normalizeBox({ x: 0, y: 0, w: bad, h: 10, mode: 'black' }, 100, 100), null);
    assert.equal(redact.normalizeBox({ x: 0, y: 0, w: 10, h: bad, mode: 'black' }, 100, 100), null);
    assert.equal(redact.normalizeBox({ x1: bad, y1: 0, x2: 10, y2: 10, mode: 'black' }, 100, 100), null);
  }
  // Overflowing x + w
  assert.equal(redact.normalizeBox({ x: 1e308, y: 0, w: 1e308, h: 10, mode: 'black' }, 100, 100), null);
  // Mixed xywh + x1y1x2y2 rejected
  assert.equal(redact.normalizeBox({ x: 0, y: 0, w: 10, h: 10, x1: 0, y1: 0, x2: 10, y2: 10, mode: 'black' }, 100, 100), null);
  // Inherited `mode` on prototype is ignored (prototype-pollution resistance): defaults to 'black'.
  const protoPixel = Object.create({ mode: 'pixelate' });
  Object.assign(protoPixel, { x: 1, y: 2, w: 3, h: 4 });
  assert.deepEqual(redact.normalizeBox(protoPixel, 100, 100), { x: 1, y: 2, w: 3, h: 4, mode: 'black' });
  const protoBad = Object.create({ mode: 'blur' });
  Object.assign(protoBad, { x: 1, y: 2, w: 3, h: 4 });
  assert.deepEqual(redact.normalizeBox(protoBad, 100, 100), { x: 1, y: 2, w: 3, h: 4, mode: 'black' });
  // Invalid raw / dimensions / inherited prototype properties
  for (const raw of [null, undefined, 'box', 42, [], {}, Object.create({ x: 0, y: 0, w: 10, h: 10, mode: 'black' })]) {
    assert.equal(redact.normalizeBox(raw, 100, 100), null);
  }
  for (const [w, h] of [[0, 10], [10, 0], [-10, 10], [10.5, 10], [NaN, 10], [Infinity, 10]]) {
    assert.equal(redact.normalizeBox({ x: 0, y: 0, w: 5, h: 5, mode: 'black' }, w, h), null);
  }
});

// ----------------------------------------------------------------- applyBoxes

test('applyBoxes (black): fills every pixel in box with opaque black (0,0,0,255) and leaves outside untouched', () => {
  const W = 20;
  const H = 16;
  const before = makeBuffer(W, H, (x, y) => [(x * 11) % 256, (y * 13) % 256, ((x + y) * 7) % 256, 128]);
  const rgba = new Uint8ClampedArray(before);

  const res = redact.applyBoxes(rgba, W, H, [{ x: 4, y: 3, w: 7, h: 5, mode: 'black' }]);
  assert.deepEqual(res, { ok: true, applied: 1 });

  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const inside = x >= 4 && x < 11 && y >= 3 && y < 8;
      if (inside) {
        assert.deepEqual(pixelAt(rgba, W, x, y), [0, 0, 0, 255], `inside (${x},${y})`);
      } else {
        assert.deepEqual(pixelAt(rgba, W, x, y), pixelAt(before, W, x, y), `outside (${x},${y})`);
      }
    }
  }
});

test('applyBoxes (pixelate): computes uniform per-tile mean, destroys fine detail, leaves outside untouched', () => {
  const W = 32;
  const H = 32;
  // High-contrast alternating checkerboard simulating sharp text/pixels (0 vs 200).
  const before = makeBuffer(W, H, (x, y) => {
    const bright = (x + y) % 2 === 0;
    return bright ? [200, 100, 40, 255] : [0, 20, 80, 200];
  });
  const rgba = new Uint8ClampedArray(before);
  // Box spans 12x10 starting at (5, 6); blockSize(32, 32) === 8, so tiles are 8x8, 4x8, 8x2, 4x2.
  const box = { x: 5, y: 6, w: 12, h: 10, mode: 'pixelate' };
  const res = redact.applyBoxes(rgba, W, H, [box]);
  assert.deepEqual(res, { ok: true, applied: 1 });

  const size = redact.blockSize(W, H);
  assert.equal(size, 8);

  // Every pixel outside box is completely untouched.
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const inside = x >= box.x && x < box.x + box.w && y >= box.y && y < box.y + box.h;
      if (!inside) {
        assert.deepEqual(pixelAt(rgba, W, x, y), pixelAt(before, W, x, y), `outside (${x},${y})`);
      }
    }
  }

  // Every tile inside box has identical alpha-weighted mean color across all pixels of that tile.
  for (let ty = box.y; ty < box.y + box.h; ty += size) {
    const yEnd = Math.min(ty + size, box.y + box.h);
    for (let tx = box.x; tx < box.x + box.w; tx += size) {
      const xEnd = Math.min(tx + size, box.x + box.w);
      let sr = 0; let sg = 0; let sb = 0; let sa = 0; let n = 0;
      for (let y = ty; y < yEnd; y++) {
        for (let x = tx; x < xEnd; x++) {
          const [r, g, b, a] = pixelAt(before, W, x, y);
          sr += r * a; sg += g * a; sb += b * a; sa += a; n++;
        }
      }
      const expected = [
        sa > 0 ? Math.round(sr / sa) : 0,
        sa > 0 ? Math.round(sg / sa) : 0,
        sa > 0 ? Math.round(sb / sa) : 0,
        Math.round(sa / n),
      ];
      for (let y = ty; y < yEnd; y++) {
        for (let x = tx; x < xEnd; x++) {
          assert.deepEqual(pixelAt(rgba, W, x, y), expected, `tile pixel (${x},${y})`);
        }
      }
      // On an even-dimension tile of our checkerboard, alpha-weighted mean is [112, 65, 58, 228]: fine detail gone.
      assert.deepEqual(expected, [112, 65, 58, 228]);
    }
  }
});

test('applyBoxes (pixelate): alpha-weighted averaging prevents dark fringes and hides a=0 secret RGB', () => {
  const W = 16;
  const H = 8;
  // Left 8x8 tile: half opaque bright (200, 100, 50, 255), half fully transparent with secret RGB (12, 34, 56, 0).
  // Right 8x8 tile: all fully transparent with hidden non-zero RGB (99, 88, 77, 0).
  const rgba = makeBuffer(W, H, (x, y) => {
    if (x < 8) return (x + y) % 2 === 0 ? [200, 100, 50, 255] : [12, 34, 56, 0];
    return [99, 88, 77, 0];
  });
  const res = redact.applyBoxes(rgba, W, H, [{ x: 0, y: 0, w: 16, h: 8, mode: 'pixelate' }]);
  assert.deepEqual(res, { ok: true, applied: 1 });
  // Left tile: RGB equals pure visible color (200, 100, 50), no dark fringe or a=0 RGB leak; alpha averaged to 128.
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      assert.deepEqual(pixelAt(rgba, W, x, y), [200, 100, 50, 128], `left (${x},${y})`);
    }
  }
  // Right tile: all transparent -> RGB zeroed to (0, 0, 0, 0), hidden RGB completely erased.
  for (let y = 0; y < 8; y++) {
    for (let x = 8; x < 16; x++) {
      assert.deepEqual(pixelAt(rgba, W, x, y), [0, 0, 0, 0], `right (${x},${y})`);
    }
  }
});

test('applyBoxes: overlapping boxes apply in order, maxBoxes cap (200) is enforced, bad inputs never throw', () => {
  const W = 24;
  const H = 24;
  const rgba = makeBuffer(W, H, () => [120, 180, 240, 255]);
  // Pixelate (0..16, 0..16), then blackout (4..12, 4..12) on top.
  const res = redact.applyBoxes(rgba, W, H, [
    { x: 0, y: 0, w: 16, h: 16, mode: 'pixelate' },
    { x: 4, y: 4, w: 8, h: 8, mode: 'black' },
    { x: 0, y: 0, w: 0, h: 5, mode: 'black' }, // zero-area skipped
  ]);
  assert.deepEqual(res, { ok: true, applied: 2 });
  assert.deepEqual(pixelAt(rgba, W, 6, 6), [0, 0, 0, 255], 'later blackout wins over earlier pixelate');
  assert.deepEqual(pixelAt(rgba, W, 1, 1), [120, 180, 240, 255], 'earlier pixelate remains outside blackout');

  // Exactly 200 boxes succeeds.
  const buf200 = makeBuffer(10, 10, () => [50, 50, 50, 255]);
  const boxes200 = Array.from({ length: 200 }, () => ({ x: 0, y: 0, w: 2, h: 2, mode: 'black' }));
  assert.deepEqual(redact.applyBoxes(buf200, 10, 10, boxes200), { ok: true, applied: 200 });
  assert.deepEqual(pixelAt(buf200, 10, 0, 0), [0, 0, 0, 255]);

  // 201 boxes is rejected without mutating the buffer.
  const buf201 = makeBuffer(10, 10, () => [50, 60, 70, 255]);
  const boxes201 = Array.from({ length: 201 }, () => ({ x: 0, y: 0, w: 2, h: 2, mode: 'black' }));
  assert.deepEqual(redact.applyBoxes(buf201, 10, 10, boxes201), { ok: false, applied: 0, error: 'too-many-boxes' });
  assert.deepEqual(pixelAt(buf201, 10, 0, 0), [50, 60, 70, 255], 'buffer untouched when cap exceeded');

  // Empty list is a clean no-op.
  assert.deepEqual(redact.applyBoxes(buf201, 10, 10, []), { ok: true, applied: 0 });

  // Bad inputs return { ok: false } cleanly and never throw.
  assert.equal(redact.applyBoxes(null, 10, 10, []).ok, false);
  assert.equal(redact.applyBoxes(new Uint8Array(400), 10, 10, []).ok, false);
  assert.equal(redact.applyBoxes(new Uint8ClampedArray(100), 10, 10, []).ok, false);
  assert.equal(redact.applyBoxes(new Uint8ClampedArray(400), 0, 10, []).ok, false);
  assert.equal(redact.applyBoxes(new Uint8ClampedArray(400), 10, -1, []).ok, false);
  assert.equal(redact.applyBoxes(new Uint8ClampedArray(400), 10, 10, null).ok, false);
  assert.equal(redact.applyBoxes(new Uint8ClampedArray(400), 10, 10, 'nope').ok, false);
});

// ------------------------------------------------------ UI component in Node

function makeMockEnv(bitmapPixels, width, height) {
  const createdCanvases = [];
  let activeElement = null;

  function makeNode(tag, attrs, ...children) {
    const el = {
      tag: tag.toLowerCase(),
      attrs: {},
      children: [],
      listeners: new Map(),
      disabled: false,
      textContent: '',
      focus() { activeElement = this; },
      setAttribute(k, v) {
        if (!SAFE_ATTR.test(k)) throw new Error(`Attribute not allowed: ${k}`);
        this.attrs[k] = String(v);
      },
      getAttribute(k) { return this.attrs[k]; },
      addEventListener(type, fn) {
        if (!this.listeners.has(type)) this.listeners.set(type, new Set());
        this.listeners.get(type).add(fn);
      },
      removeEventListener(type, fn) {
        const set = this.listeners.get(type);
        if (set) set.delete(fn);
      },
      dispatch(type, evt = {}) {
        const set = this.listeners.get(type);
        if (!set) return;
        for (const fn of [...set]) fn(evt);
      },
    };
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (v == null || v === false) continue;
        if (!SAFE_ATTR.test(k)) throw new Error(`Attribute not allowed: ${k}`);
        el.attrs[k] = v === true ? '' : String(v);
        if (k === 'disabled') el.disabled = true;
      }
    }
    const push = (list) => {
      for (const c of list) {
        if (c == null || c === false) continue;
        if (Array.isArray(c)) push(c);
        else if (typeof c === 'object') el.children.push(c);
        else { el.children.push(String(c)); el.textContent += String(c); }
      }
    };
    push(children);

    if (el.tag === 'canvas') {
      el.width = 0;
      el.height = 0;
      let pixels = null;
      const captured = new Set();
      el._captured = captured;
      el.setPointerCapture = (id) => captured.add(id);
      el.hasPointerCapture = (id) => captured.has(id);
      el.releasePointerCapture = (id) => {
        if (captured.delete(id)) el.dispatch('lostpointercapture', { pointerId: id });
      };
      el.getBoundingClientRect = () => ({ left: 100, top: 50, width: width / 2, height: height / 2 });
      el._getPixels = () => pixels;
      el.getContext = (kind) => {
        if (kind !== '2d') return null;
        return {
          drawImage(src, dx, dy, dw, dh) {
            assert.equal(dw, width);
            assert.equal(dh, height);
            pixels = new Uint8ClampedArray(src._pixels || bitmapPixels);
          },
          getImageData(sx, sy, sw, sh) {
            assert.equal(sw, width);
            assert.equal(sh, height);
            return { width: sw, height: sh, data: new Uint8ClampedArray(pixels) };
          },
          createImageData(sw, sh) {
            return { width: sw, height: sh, data: new Uint8ClampedArray(sw * sh * 4) };
          },
          putImageData(imgData) {
            pixels = new Uint8ClampedArray(imgData.data);
          },
          save() {},
          restore() {},
          setLineDash() {},
          strokeRect() {},
        };
      };
      createdCanvases.push(el);
    }
    return el;
  }

  function findAll(node, pred, out = []) {
    if (!node || typeof node !== 'object') return out;
    if (pred(node)) out.push(node);
    for (const c of node.children || []) findAll(c, pred, out);
    return out;
  }

  return { h: makeNode, findAll, createdCanvases, getActiveElement: () => activeElement, setActiveElement: (n) => { activeElement = n; } };
}

test('buildRedactor: interactive draw, mode toggle, undo, clear, renderFinalCanvas and dispose', () => {
  const W = 20;
  const H = 16;
  const base = makeBuffer(W, H, (x, y) => [200, 150, 100, 255]);
  const bitmap = { width: W, height: H, _pixels: base };
  const env = makeMockEnv(base, W, H);

  const ui = redactui.buildRedactor(bitmap, { h: env.h, redact });
  const canvas = env.findAll(ui.el, (n) => n.tag === 'canvas')[0];
  const buttons = env.findAll(ui.el, (n) => n.tag === 'button');
  const countEl = env.findAll(ui.el, (n) => n.attrs && n.attrs.class === 'redact-count')[0];
  const [btnBlack, btnPixel, btnUndo, btnClear] = buttons;

  assert.equal(canvas.width, W);
  assert.equal(canvas.height, H);
  assert.equal(canvas.attrs.style, undefined, 'no inline style on canvas');
  assert.equal(btnBlack.attrs['aria-pressed'], 'true');
  assert.equal(btnPixel.attrs['aria-pressed'], 'false');
  assert.equal(btnUndo.disabled, true);
  assert.equal(btnClear.disabled, true);
  assert.equal(countEl.textContent, '0 redactions');
  assert.equal(ui.count(), 0);
  assert.equal(ui.hasChanges(), false);

  // Drag reversed from (clientX 105, clientY 54) -> (clientX 102, clientY 51) on 0.5x scaled canvas (rect left=100, top=50)
  // Maps to canvas coords (10, 8) -> (4, 2), normalized to x=4, y=2, w=6, h=6.
  canvas.dispatch('pointerdown', { button: 0, pointerId: 1, clientX: 105, clientY: 54, preventDefault() {} });
  canvas.dispatch('pointermove', { pointerId: 1, clientX: 102, clientY: 51 });
  canvas.dispatch('pointerup', { pointerId: 1, clientX: 102, clientY: 51 });

  assert.equal(ui.count(), 1);
  assert.equal(ui.hasChanges(), true);
  assert.equal(countEl.textContent, '1 redaction');
  assert.equal(btnUndo.disabled, false);
  assert.equal(btnClear.disabled, false);
  assert.deepEqual(pixelAt(canvas._getPixels(), W, 5, 3), [0, 0, 0, 255]);
  assert.deepEqual(pixelAt(canvas._getPixels(), W, 0, 0), [200, 150, 100, 255]);

  // Switch to pixelate mode and add a second box.
  btnPixel.dispatch('click');
  assert.equal(btnBlack.attrs['aria-pressed'], 'false');
  assert.equal(btnPixel.attrs['aria-pressed'], 'true');
  canvas.dispatch('pointerdown', { button: 0, pointerId: 2, clientX: 100, clientY: 50, preventDefault() {} });
  canvas.dispatch('pointerup', { pointerId: 2, clientX: 102, clientY: 52 });
  assert.equal(ui.count(), 2);
  assert.equal(countEl.textContent, '2 redactions');

  // Render final canvas: fresh canvas with redaction applied.
  const finalCanvas = ui.renderFinalCanvas();
  assert.ok(finalCanvas);
  assert.notEqual(finalCanvas, canvas);
  assert.deepEqual(pixelAt(finalCanvas._getPixels(), W, 5, 3), [0, 0, 0, 255]);
  assert.deepEqual(pixelAt(finalCanvas._getPixels(), W, 19, 15), [200, 150, 100, 255]);

  // Undo and Clear all.
  assert.equal(ui.undo(), true);
  assert.equal(ui.count(), 1);
  assert.equal(countEl.textContent, '1 redaction');
  btnClear.dispatch('click');
  assert.equal(ui.count(), 0);
  assert.equal(btnUndo.disabled, true);
  assert.equal(btnClear.disabled, true);
  assert.deepEqual(pixelAt(canvas._getPixels(), W, 5, 3), [200, 150, 100, 255], 'clear restores preview pixels');

  // Dispose zeroes canvas, removes every listener, and disables renderFinalCanvas.
  ui.dispose();
  assert.equal(canvas.width, 0);
  assert.equal(canvas.height, 0);
  assert.equal(ui.renderFinalCanvas(), null);
  for (const set of canvas.listeners.values()) assert.equal(set.size, 0, 'all canvas listeners removed');
  for (const b of buttons) for (const set of b.listeners.values()) assert.equal(set.size, 0, 'all button listeners removed');
  // Calling dispose() a second time is idempotent and never throws.
  ui.dispose();
});

test('buildRedactor edge cases: focus shift on disable, lostpointercapture, pointercancel, zero rect, right-click, maxBoxes cap, dispose mid-drag', () => {
  const W = 20;
  const H = 16;
  const base = makeBuffer(W, H, () => [180, 120, 60, 255]);
  const bitmap = { width: W, height: H, _pixels: base };
  const env = makeMockEnv(base, W, H);
  const ui = redactui.buildRedactor(bitmap, { h: env.h, redact, getActiveElement: env.getActiveElement });
  const canvas = env.findAll(ui.el, (n) => n.tag === 'canvas')[0];
  const [btnBlack, btnPixel, btnUndo, btnClear] = env.findAll(ui.el, (n) => n.tag === 'button');
  const countEl = env.findAll(ui.el, (n) => n.attrs && n.attrs.class === 'redact-count')[0];

  // Non-left mouse button is ignored.
  canvas.dispatch('pointerdown', { button: 2, pointerId: 10, clientX: 100, clientY: 50, preventDefault() {} });
  canvas.dispatch('pointerup', { pointerId: 10, clientX: 105, clientY: 55 });
  assert.equal(ui.count(), 0);

  // Zero-size bounding rect is safely ignored.
  const origRect = canvas.getBoundingClientRect;
  canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 0, height: 0 });
  canvas.dispatch('pointerdown', { button: 0, pointerId: 11, clientX: 10, clientY: 10, preventDefault() {} });
  canvas.dispatch('pointerup', { pointerId: 11, clientX: 20, clientY: 20 });
  assert.equal(ui.count(), 0);
  canvas.getBoundingClientRect = origRect;

  // pointercancel aborts drag cleanly without committing a box.
  canvas.dispatch('pointerdown', { button: 0, pointerId: 12, clientX: 100, clientY: 50, preventDefault() {} });
  canvas.dispatch('pointermove', { pointerId: 12, clientX: 105, clientY: 55 });
  canvas.dispatch('pointercancel', { pointerId: 12 });
  canvas.dispatch('pointerup', { pointerId: 12, clientX: 105, clientY: 55 });
  assert.equal(ui.count(), 0);

  // lostpointercapture aborts drag cleanly without committing a box.
  canvas.dispatch('pointerdown', { button: 0, pointerId: 13, clientX: 100, clientY: 50, preventDefault() {} });
  canvas.dispatch('pointermove', { pointerId: 13, clientX: 105, clientY: 55 });
  canvas.dispatch('lostpointercapture', { pointerId: 13 });
  canvas.dispatch('pointerup', { pointerId: 13, clientX: 105, clientY: 55 });
  assert.equal(ui.count(), 0);

  // Disabling focused Undo button shifts focus to active mode button (Pixelate when active).
  btnPixel.dispatch('click');
  canvas.dispatch('pointerdown', { button: 0, pointerId: 14, clientX: 100, clientY: 50, preventDefault() {} });
  canvas.dispatch('pointerup', { pointerId: 14, clientX: 104, clientY: 54 });
  assert.equal(ui.count(), 1);
  env.setActiveElement(btnUndo);
  btnUndo.dispatch('click');
  assert.equal(ui.count(), 0);
  assert.equal(btnUndo.disabled, true);
  assert.equal(env.getActiveElement(), btnPixel, 'focus shifts to active mode button when Undo disables');

  // Disabling focused Clear button shifts focus to active mode button (Blackout when active).
  btnBlack.dispatch('click');
  canvas.dispatch('pointerdown', { button: 0, pointerId: 15, clientX: 100, clientY: 50, preventDefault() {} });
  canvas.dispatch('pointerup', { pointerId: 15, clientX: 104, clientY: 54 });
  env.setActiveElement(btnClear);
  btnClear.dispatch('click');
  assert.equal(ui.count(), 0);
  assert.equal(env.getActiveElement(), btnBlack, 'focus shifts to active mode button when Clear disables');

  // Hitting maxBoxes (200) caps further boxes and updates label with (limit).
  for (let i = 0; i < 205; i++) {
    canvas.dispatch('pointerdown', { button: 0, pointerId: 100 + i, clientX: 100, clientY: 50, preventDefault() {} });
    canvas.dispatch('pointerup', { pointerId: 100 + i, clientX: 102, clientY: 52 });
  }
  assert.equal(ui.count(), 200);
  assert.equal(countEl.textContent, '200 redactions (limit)');

  // Dispose mid-drag releases active pointer capture cleanly and is idempotent.
  ui.clear();
  canvas.dispatch('pointerdown', { button: 0, pointerId: 999, clientX: 100, clientY: 50, preventDefault() {} });
  assert.equal(canvas._captured.has(999), true);
  ui.dispose();
  assert.equal(canvas._captured.has(999), false, 'active pointer capture released on dispose');
  ui.dispose();
});

// ------------------------------------------------ static & security invariants

test('security invariants: zero innerHTML, zero inline style, zero DOM in core, SAFE_ATTR unchanged', () => {
  for (const [name, src] of [['js/core/redact.js', coreSrc], ['js/ui/redact.js', uiSrc]]) {
    assert.doesNotMatch(src, /\.innerHTML|\.outerHTML|insertAdjacentHTML\(|document\.write\(|DOMParser|eval\(|new Function/, name);
    assert.doesNotMatch(src, /setAttribute\(\s*['"]style['"]|style\s*:/, `${name}: no inline style`);
    assert.doesNotMatch(src, /fetch\(|XMLHttpRequest|sendBeacon|WebSocket|EventSource|window\.open/, `${name}: zero network`);
  }
  // Pure core module has zero DOM references.
  assert.doesNotMatch(coreSrc, /\bdocument\b|\bwindow\b|HTMLCanvasElement|ImageBitmap/);
  // SAFE_ATTR in dom.js is untouched.
  assert.ok(domSrc.includes('const SAFE_ATTR = /^(class|id|type|role|title|href|target|rel|download|start|tabindex|for|name|value|placeholder|autocomplete|maxlength|hidden|checked|disabled|aria-[a-z-]+|data-[a-z0-9-]+)$/;'));
});

test('index.html loads core/redact.js and ui/redact.js once in the right order with matching ?v=', () => {
  assert.equal(htmlRaw.split(`<script src="js/core/redact.js?v=${pkgVersion}"></script>`).length - 1, 1);
  assert.equal(htmlRaw.split(`<script src="js/ui/redact.js?v=${pkgVersion}"></script>`).length - 1, 1);
  const iImages = html.indexOf('<script src="js/core/images.js"></script>');
  const iCore = html.indexOf('<script src="js/core/redact.js"></script>');
  const iDom = html.indexOf('<script src="js/ui/dom.js"></script>');
  const iDiff = html.indexOf('<script src="js/ui/diffview.js"></script>');
  const iUi = html.indexOf('<script src="js/ui/redact.js"></script>');
  const iApp = html.indexOf('<script src="js/app.js"></script>');
  assert.ok(iImages > 0 && iCore > iImages && iCore < iApp);
  assert.ok(iDom > 0 && iDiff > iDom && iUi > iDiff && iUi < iApp);
});

test('app.js integration: sensitive modal, dispose in finally, document Ctrl+Z, backdrop guard, safe cleanup, arrow-wrapped palette command, ref pane read-only', () => {
  // reencodeImage clears bitmap alongside decoded before transform and guards canvas cleanup + zeroes bytes.
  const reStart = appSrc.indexOf('async function reencodeImage(bytes, info) {');
  const reEnd = appSrc.indexOf('async function reencodeEntry(entry) {');
  assert.ok(reStart > 0 && reEnd > reStart);
  const re = appSrc.slice(reStart, reEnd);
  assert.match(re, /decoded = null;\n\s+bitmap = null;/);
  assert.match(re, /if \(bitmap && bitmap !== decoded && typeof bitmap\.getContext === 'function'\) \{ bitmap\.width = 0; bitmap\.height = 0; \}/);
  assert.match(re, /if \(bytes instanceof Uint8Array\) bytes\.fill\(0\);/);
  const enc = re.slice(re.indexOf('async function encodeBitmap('));
  assert.match(enc, /finally \{\n\s+canvas\.width = 0;[^\n]*\n\s+canvas\.height = 0;\n\s+\}/);

  const dlgStart = appSrc.indexOf('async function redactImageDialog(');
  const dlgEnd = appSrc.indexOf('async function redactExistingImage(');
  assert.ok(dlgStart > 0 && dlgEnd > dlgStart);
  const dlg = appSrc.slice(dlgStart, dlgEnd);
  assert.match(dlg, /className: 'wide redact-modal'/);
  assert.match(dlg, /sensitive: true,/);
  assert.match(dlg, /document\.addEventListener\('keydown', onKeyDown\);/);
  assert.match(dlg, /finally \{\s*document\.removeEventListener\('keydown', onKeyDown\);\s*ui\.dispose\(\);\s*\}/);
  assert.match(dlg, /ui\.undo\(\)/);
  assert.match(dlg, /return canvas \? \{ canvas, appliedCount \} : null;/);

  // Backdrop click does not discard an open redaction modal.
  assert.match(appSrc, /els\.modal\.addEventListener\('click', \(e\) => \{\s*if \(e\.target === els\.modal && !els\.modal\.classList\.contains\('redact-modal'\)\) els\.modal\.close\(\);\s*\}\);/);

  // Insert redacted image with 0 boxes drawn gives accurate toast + keeps Redact… action.
  const addStart = appSrc.indexOf('async function addImageFile(file, alt');
  const addEnd = appSrc.indexOf('const sizeText =', addStart);
  const add = appSrc.slice(addStart, addEnd);
  assert.match(add, /no redactions drawn/);
  assert.match(add, /const wasRedacted = redact && redactedCount > 0;/);

  const existingStart = dlgEnd;
  const existingEnd = appSrc.indexOf('const DROP_MAX = 20;');
  assert.ok(existingEnd > existingStart);
  const existing = appSrc.slice(existingStart, existingEnd);
  assert.match(existing, /const gen = M\.gen;\n\s+const lgen = lockGen;/);
  assert.match(existing, /sealImages\(key, \[fresh\]\)/);
  assert.match(existing, /imageUrls\.releaseNote\(note\.id\);/);
  assert.match(existing, /toast\(made\.asJpeg \? 'Image redacted \(saved as JPEG\)\.' : 'Image redacted\.'\);/);

  // showImageDialog only enables Redact… from the preview of the active editable Markdown note, never from the ref pane.
  const imgDlgStart = appSrc.indexOf('async function showImageDialog(');
  const imgDlgEnd = appSrc.indexOf('function pruneImages(');
  const imgDlg = appSrc.slice(imgDlgStart, imgDlgEnd);
  assert.match(imgDlg, /const fromPreview = Boolean\(from && els\.preview && els\.preview\.contains\(from\)\);/);
  assert.match(imgDlg, /const canRedact = fromPreview && note === active\(\) && isEditable\(note\) && !isScript\(note\) && !appLocked\(\);/);
  assert.match(imgDlg, /label: 'Redact…', value: 'redact'/);

  // Command palette registration: Insert section, arrow-wrapped, markdownEditable.
  const cmdsStart = appSrc.indexOf('function commandList() {');
  const cmdsEnd = appSrc.indexOf('].filter((c) => c.when);', cmdsStart);
  const cmds = appSrc.slice(cmdsStart, cmdsEnd);
  assert.ok(cmds.includes("C('Insert', 'Insert redacted image…', () => insertRedactedImageCommand(), null, markdownEditable),"));
  for (const fn of ['insertRedactedImageCommand', 'redactImageDialog', 'redactExistingImage']) {
    assert.doesNotMatch(appSrc, new RegExp(`[,(] ?${fn}\\)`), `${fn} is never passed bare`);
  }
});

test('css/style.css defines responsive redaction styles without @import or url()', () => {
  const start = cssSrc.indexOf('/* ---------- screenshot redaction (js/ui/redact.js) ---------- */');
  assert.ok(start > 0);
  const section = cssSrc.slice(start, cssSrc.indexOf('/* ---------- formulas', start));
  assert.match(section, /\.modal\.redact-modal\b/);
  assert.match(section, /\.redact-stage\b[\s\S]*background:\s*var\(--void\)/);
  assert.match(section, /\.redact-toolbar \.chip:disabled\b/);
  assert.match(section, /\.redact-canvas\b[\s\S]*margin:\s*auto/);
  assert.match(section, /\.redact-canvas\b[\s\S]*max-width:\s*100%/);
  assert.match(section, /\.redact-canvas\b[\s\S]*max-height:\s*62vh/);
  assert.match(section, /\.redact-canvas\b[\s\S]*width:\s*auto/);
  assert.match(section, /\.redact-canvas\b[\s\S]*height:\s*auto/);
  assert.match(section, /\.redact-canvas\b[\s\S]*outline:\s*1px solid var\(--line\)/);
  assert.doesNotMatch(section, /\.redact-canvas\b[^}]*border:/);
  assert.match(section, /touch-action:\s*none/);
  assert.doesNotMatch(section, /@import|url\(/);
});
