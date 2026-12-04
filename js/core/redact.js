/*
 * Pure screenshot redaction engine: box validation/normalization and irreversible pixel redaction.
 * Zero DOM, zero canvas, zero storage, zero logging. Operates directly on RGBA Uint8ClampedArray buffers.
 *
 * Security invariant: pixels inside every redaction box are irreversibly overwritten (solid opaque black or
 * deterministic tile-average mosaic) before PNG/JPEG re-encoding. Original pixels and box coordinates are
 * never persisted. Nothing here throws on invalid inputs.
 */
(function (root, factory) {
  'use strict';
  const mod = factory();
  if (typeof module === 'object' && module.exports) module.exports = mod;
  else (root.NP = root.NP || {}).redact = mod;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const LIMITS = Object.freeze({
    maxBoxes: 200,
    minBlock: 8,
    maxBlock: 64,
  });

  const MODES = Object.freeze(['black', 'pixelate']);

  const hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
  const isDim = (v) => Number.isSafeInteger(v) && v >= 1;
  const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
  const isMode = (v) => typeof v === 'string' && MODES.includes(v);

  /**
   * Deterministic mosaic tile size for an image of `width` x `height` pixels.
   * Bounded to [LIMITS.minBlock, LIMITS.maxBlock].
   */
  function blockSize(width, height) {
    if (!isDim(width) || !isDim(height)) return LIMITS.minBlock;
    return Math.max(LIMITS.minBlock, Math.min(LIMITS.maxBlock, Math.round(Math.min(width, height) / 40)));
  }

  /**
   * Validates, normalizes, and clamps a redaction box to integer pixel coordinates within [0, width] x [0, height].
   * Accepts `{ x, y, w, h, mode }` or `{ x1, y1, x2, y2, mode }` (negative w/h or reversed corners are normalized).
   * `mode` defaults to `'black'` only when omitted (`undefined`); unknown modes are strictly rejected.
   * Returns `{ x, y, w, h, mode }` or `null` when invalid or zero-area.
   */
  function normalizeBox(raw, width, height) {
    if (!isObj(raw) || !isDim(width) || !isDim(height)) return null;
    const mode = hasOwn(raw, 'mode') && raw.mode !== undefined ? raw.mode : 'black';
    if (!isMode(mode)) return null;

    let ax;
    let ay;
    let bx;
    let by;
    const hasXYWH = hasOwn(raw, 'x') && hasOwn(raw, 'y') && hasOwn(raw, 'w') && hasOwn(raw, 'h');
    const hasCorners = hasOwn(raw, 'x1') && hasOwn(raw, 'y1') && hasOwn(raw, 'x2') && hasOwn(raw, 'y2');

    if (hasXYWH && !hasCorners) {
      if (!isNum(raw.x) || !isNum(raw.y) || !isNum(raw.w) || !isNum(raw.h)) return null;
      ax = raw.x;
      ay = raw.y;
      bx = raw.x + raw.w;
      by = raw.y + raw.h;
      if (!isNum(bx) || !isNum(by)) return null;
    } else if (hasCorners && !hasXYWH) {
      if (!isNum(raw.x1) || !isNum(raw.y1) || !isNum(raw.x2) || !isNum(raw.y2)) return null;
      ax = raw.x1;
      ay = raw.y1;
      bx = raw.x2;
      by = raw.y2;
    } else {
      return null;
    }

    const minX = Math.min(ax, bx);
    const maxX = Math.max(ax, bx);
    const minY = Math.min(ay, by);
    const maxY = Math.max(ay, by);
    if (maxX <= minX || maxY <= minY) return null;

    const x1 = Math.max(0, Math.min(width, Math.floor(minX)));
    const y1 = Math.max(0, Math.min(height, Math.floor(minY)));
    const x2 = Math.max(0, Math.min(width, Math.ceil(maxX)));
    const y2 = Math.max(0, Math.min(height, Math.ceil(maxY)));
    const w = x2 - x1;
    const h = y2 - y1;
    if (w < 1 || h < 1) return null;

    return { x: x1, y: y1, w, h, mode };
  }

  function fillBlack(rgba, width, box) {
    const xEnd = box.x + box.w;
    const yEnd = box.y + box.h;
    for (let y = box.y; y < yEnd; y++) {
      let idx = (y * width + box.x) * 4;
      for (let x = box.x; x < xEnd; x++) {
        rgba[idx] = 0;
        rgba[idx + 1] = 0;
        rgba[idx + 2] = 0;
        rgba[idx + 3] = 255;
        idx += 4;
      }
    }
  }

  function fillPixelate(rgba, width, height, box) {
    const size = blockSize(width, height);
    const boxXEnd = box.x + box.w;
    const boxYEnd = box.y + box.h;
    for (let ty = box.y; ty < boxYEnd; ty += size) {
      const yEnd = Math.min(ty + size, boxYEnd);
      for (let tx = box.x; tx < boxXEnd; tx += size) {
        const xEnd = Math.min(tx + size, boxXEnd);
        let r = 0;
        let g = 0;
        let b = 0;
        let aSum = 0;
        let count = 0;
        for (let y = ty; y < yEnd; y++) {
          let idx = (y * width + tx) * 4;
          for (let x = tx; x < xEnd; x++) {
            const a = rgba[idx + 3];
            r += rgba[idx] * a;
            g += rgba[idx + 1] * a;
            b += rgba[idx + 2] * a;
            aSum += a;
            idx += 4;
            count++;
          }
        }
        const mr = aSum > 0 ? Math.round(r / aSum) : 0;
        const mg = aSum > 0 ? Math.round(g / aSum) : 0;
        const mb = aSum > 0 ? Math.round(b / aSum) : 0;
        const ma = Math.round(aSum / count);
        for (let y = ty; y < yEnd; y++) {
          let idx = (y * width + tx) * 4;
          for (let x = tx; x < xEnd; x++) {
            rgba[idx] = mr;
            rgba[idx + 1] = mg;
            rgba[idx + 2] = mb;
            rgba[idx + 3] = ma;
            idx += 4;
          }
        }
      }
    }
  }

  /**
   * Irreversibly applies `boxes` in order onto `rgba` (a Uint8ClampedArray of length width * height * 4).
   * Returns `{ ok: true, applied }` or `{ ok: false, applied: 0, error }`. Never throws on invalid inputs.
   */
  function applyBoxes(rgba, width, height, boxes) {
    if (!(rgba instanceof Uint8ClampedArray)) return { ok: false, applied: 0, error: 'invalid-buffer' };
    if (!isDim(width) || !isDim(height)) return { ok: false, applied: 0, error: 'invalid-dimensions' };
    if (width * height * 4 !== rgba.length) return { ok: false, applied: 0, error: 'buffer-length' };
    if (!Array.isArray(boxes)) return { ok: false, applied: 0, error: 'invalid-boxes' };
    if (boxes.length > LIMITS.maxBoxes) return { ok: false, applied: 0, error: 'too-many-boxes' };

    const valid = [];
    for (let i = 0; i < boxes.length; i++) {
      const box = normalizeBox(boxes[i], width, height);
      if (box) valid.push(box);
    }

    for (let i = 0; i < valid.length; i++) {
      const box = valid[i];
      if (box.mode === 'black') fillBlack(rgba, width, box);
      else fillPixelate(rgba, width, height, box);
    }
    return { ok: true, applied: valid.length };
  }

  return { LIMITS, MODES, isMode, blockSize, normalizeBox, applyBoxes };
});
