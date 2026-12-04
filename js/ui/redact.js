/*
 * Interactive screenshot redaction UI component.
 * Builds every node strictly through NP.dom.h() and text nodes, with zero innerHTML and zero inline style.
 * Keeps base pixels in memory only while the dialog is open; dispose() clears the canvas, zeroes pixel buffers,
 * drops all references, and removes every listener.
 */
(function (root, factory) {
  'use strict';
  const mod = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = mod;
  else (root.NP = root.NP || {}).redactui = mod;
})(typeof self !== 'undefined' ? self : this, function (root) {
  'use strict';

  function bitmapDimensions(bitmap) {
    if (!bitmap || typeof bitmap !== 'object') return null;
    const w = Number.isSafeInteger(bitmap.width) && bitmap.width > 0 ? bitmap.width : bitmap.naturalWidth;
    const h = Number.isSafeInteger(bitmap.height) && bitmap.height > 0 ? bitmap.height : bitmap.naturalHeight;
    if (!Number.isSafeInteger(w) || !Number.isSafeInteger(h) || w < 1 || h < 1) return null;
    return { w, h };
  }

  function buildRedactor(bitmap, opts = {}) {
    const o = opts && typeof opts === 'object' ? opts : {};
    const h = typeof o.h === 'function'
      ? o.h
      : (root && root.NP && root.NP.dom && root.NP.dom.h);
    const redact = o.redact || (root && root.NP && root.NP.redact);
    if (typeof h !== 'function') throw new Error('NP.dom.h is required');
    if (!redact || typeof redact.applyBoxes !== 'function') throw new Error('NP.redact is required');

    const dims = bitmapDimensions(bitmap);
    if (!dims) throw new Error('Valid image bitmap is required');
    const w = dims.w;
    const height = dims.h;
    const maxBoxes = redact.LIMITS && Number.isSafeInteger(redact.LIMITS.maxBoxes) ? redact.LIMITS.maxBoxes : 200;

    let sourceBitmap = bitmap;
    let mode = o.mode === 'pixelate' ? 'pixelate' : 'black';
    const boxes = [];
    let dragging = null;
    let disposed = false;

    const canvas = h('canvas', {
      class: 'redact-canvas',
      role: 'img',
      'aria-label': 'Image redaction canvas',
    });
    canvas.width = w;
    canvas.height = height;

    const ctx = canvas.getContext('2d');
    if (!ctx) {
      canvas.width = 0;
      canvas.height = 0;
      throw new Error('2D canvas context is unavailable');
    }

    let basePixels = null;
    let committedImageData = null;
    try {
      ctx.drawImage(sourceBitmap, 0, 0, w, height);
      const initial = ctx.getImageData(0, 0, w, height);
      try {
        basePixels = new Uint8ClampedArray(initial.data);
        committedImageData = ctx.createImageData(w, height);
        committedImageData.data.set(basePixels);
      } finally {
        initial.data.fill(0);
      }
    } catch (err) {
      if (basePixels) { basePixels.fill(0); basePixels = null; }
      if (committedImageData && committedImageData.data) { committedImageData.data.fill(0); committedImageData = null; }
      canvas.width = 0;
      canvas.height = 0;
      throw err;
    }

    const btnBlack = h('button', {
      type: 'button',
      class: 'chip redact-mode',
      'aria-pressed': String(mode === 'black'),
    }, 'Blackout');

    const btnPixel = h('button', {
      type: 'button',
      class: 'chip redact-mode',
      'aria-pressed': String(mode === 'pixelate'),
    }, 'Pixelate');

    const btnUndo = h('button', {
      type: 'button',
      class: 'chip redact-undo',
      disabled: true,
      title: 'Undo last box (Ctrl+Z)',
    }, 'Undo box');

    const btnClear = h('button', {
      type: 'button',
      class: 'chip redact-clear',
      disabled: true,
    }, 'Clear all');

    const countEl = h('span', { class: 'redact-count', 'aria-live': 'polite' }, '0 redactions');

    const modeGroup = h('div', {
      class: 'redact-group',
      role: 'group',
      'aria-label': 'Redaction mode',
    }, btnBlack, btnPixel);

    const actionGroup = h('div', { class: 'redact-group' }, btnUndo, btnClear, countEl);
    const toolbar = h('div', { class: 'redact-toolbar' }, modeGroup, actionGroup);
    const hint = h('p', { class: 'redact-hint' }, 'Drag across the image to permanently blackout or pixelate sensitive areas.');
    const stage = h('div', { class: 'redact-stage' }, canvas);
    const el = h('div', { class: 'redact-view', role: 'region', 'aria-label': 'Image redaction' }, toolbar, hint, stage);

    function updateControls() {
      btnBlack.setAttribute('aria-pressed', String(mode === 'black'));
      btnPixel.setAttribute('aria-pressed', String(mode === 'pixelate'));
      const n = boxes.length;
      const activeEl = typeof o.getActiveElement === 'function'
        ? o.getActiveElement()
        : (typeof document !== 'undefined' ? document.activeElement : null);
      const shiftFocus = n === 0 && (activeEl === btnUndo || activeEl === btnClear);
      btnUndo.disabled = n === 0;
      btnClear.disabled = n === 0;
      if (shiftFocus) {
        const target = mode === 'black' ? btnBlack : btnPixel;
        if (typeof target.focus === 'function') target.focus();
      }
      const baseLabel = n === 1 ? '1 redaction' : `${n} redactions`;
      countEl.textContent = n >= maxBoxes ? `${baseLabel} (limit)` : baseLabel;
    }

    function renderCommitted() {
      if (disposed || !basePixels || !committedImageData) return;
      committedImageData.data.set(basePixels);
      if (boxes.length) redact.applyBoxes(committedImageData.data, w, height, boxes);
      ctx.putImageData(committedImageData, 0, 0);
    }

    function drawDragPreview() {
      if (disposed || !committedImageData) return;
      ctx.putImageData(committedImageData, 0, 0);
      if (!dragging) return;
      const x = Math.min(dragging.x1, dragging.x2);
      const y = Math.min(dragging.y1, dragging.y2);
      const rw = Math.abs(dragging.x2 - dragging.x1);
      const rh = Math.abs(dragging.y2 - dragging.y1);
      if (rw < 1 || rh < 1) return;
      const scale = dragging.scale || 1;
      const lw = Math.max(2, Math.round(2 * scale));
      const dash = Math.max(6, Math.round(6 * scale));
      ctx.save();
      ctx.lineWidth = lw;
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.85)';
      ctx.setLineDash([]);
      ctx.strokeRect(x, y, rw, rh);
      ctx.strokeStyle = '#3ff2e8';
      ctx.setLineDash([dash, Math.max(4, Math.round(4 * scale))]);
      ctx.strokeRect(x, y, rw, rh);
      ctx.restore();
    }

    function toCanvasPoint(e) {
      const rect = canvas.getBoundingClientRect();
      if (!rect || rect.width <= 0 || rect.height <= 0) return null;
      const scaleX = canvas.width / rect.width;
      const scaleY = canvas.height / rect.height;
      const x = (e.clientX - rect.left) * scaleX;
      const y = (e.clientY - rect.top) * scaleY;
      return {
        x: Math.max(0, Math.min(w, x)),
        y: Math.max(0, Math.min(height, y)),
        scale: Math.max(1, scaleX, scaleY),
      };
    }

    function setMode(next) {
      if (disposed || (next !== 'black' && next !== 'pixelate')) return;
      mode = next;
      updateControls();
    }

    function undo() {
      if (disposed || boxes.length === 0) return false;
      boxes.pop();
      dragging = null;
      renderCommitted();
      updateControls();
      return true;
    }

    function clear() {
      if (disposed || boxes.length === 0) return false;
      boxes.length = 0;
      dragging = null;
      renderCommitted();
      updateControls();
      return true;
    }

    const onBlackClick = () => setMode('black');
    const onPixelClick = () => setMode('pixelate');
    const onUndoClick = () => undo();
    const onClearClick = () => clear();

    const onPointerDown = (e) => {
      if (disposed || dragging || e.button !== 0) return;
      if (boxes.length >= maxBoxes) return;
      const pt = toCanvasPoint(e);
      if (!pt) return;
      e.preventDefault();
      try {
        if (typeof canvas.setPointerCapture === 'function') canvas.setPointerCapture(e.pointerId);
      } catch (err) { /* ignore synthetic events without active pointer */ }
      dragging = { pointerId: e.pointerId, x1: pt.x, y1: pt.y, x2: pt.x, y2: pt.y, scale: pt.scale };
    };

    const onPointerMove = (e) => {
      if (disposed || !dragging || e.pointerId !== dragging.pointerId) return;
      const pt = toCanvasPoint(e);
      if (!pt) return;
      dragging.x2 = pt.x;
      dragging.y2 = pt.y;
      dragging.scale = pt.scale;
      drawDragPreview();
    };

    const releaseCapture = (pointerId) => {
      try {
        if (typeof canvas.releasePointerCapture === 'function' && typeof canvas.hasPointerCapture === 'function' && canvas.hasPointerCapture(pointerId)) {
          canvas.releasePointerCapture(pointerId);
        }
      } catch (err) { /* best effort */ }
    };

    const onPointerUp = (e) => {
      if (disposed || !dragging || e.pointerId !== dragging.pointerId) return;
      const cur = dragging;
      dragging = null;
      const pt = toCanvasPoint(e);
      if (pt) {
        cur.x2 = pt.x;
        cur.y2 = pt.y;
      }
      releaseCapture(cur.pointerId);
      const box = redact.normalizeBox({
        x1: cur.x1,
        y1: cur.y1,
        x2: cur.x2,
        y2: cur.y2,
        mode,
      }, w, height);
      if (box && boxes.length < maxBoxes) {
        boxes.push(box);
        renderCommitted();
        updateControls();
      } else {
        drawDragPreview();
      }
    };

    const onPointerCancel = (e) => {
      if (disposed || !dragging || e.pointerId !== dragging.pointerId) return;
      const cur = dragging;
      dragging = null;
      releaseCapture(cur.pointerId);
      drawDragPreview();
    };

    const onLostPointerCapture = (e) => {
      if (disposed || !dragging || e.pointerId !== dragging.pointerId) return;
      dragging = null;
      drawDragPreview();
    };

    btnBlack.addEventListener('click', onBlackClick);
    btnPixel.addEventListener('click', onPixelClick);
    btnUndo.addEventListener('click', onUndoClick);
    btnClear.addEventListener('click', onClearClick);
    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('pointercancel', onPointerCancel);
    canvas.addEventListener('lostpointercapture', onLostPointerCapture);

    function renderFinalCanvas() {
      if (disposed || !sourceBitmap) return null;
      const out = h('canvas');
      out.width = w;
      out.height = height;
      const octx = out.getContext('2d');
      if (!octx) {
        out.width = 0;
        out.height = 0;
        return null;
      }
      octx.drawImage(sourceBitmap, 0, 0, w, height);
      const imgData = octx.getImageData(0, 0, w, height);
      const applied = redact.applyBoxes(imgData.data, w, height, boxes);
      if (!applied.ok) {
        imgData.data.fill(0);
        out.width = 0;
        out.height = 0;
        return null;
      }
      octx.putImageData(imgData, 0, 0);
      imgData.data.fill(0);
      return out;
    }

    function dispose() {
      if (disposed) return;
      disposed = true;
      if (dragging) {
        const cur = dragging;
        dragging = null;
        releaseCapture(cur.pointerId);
      }
      btnBlack.removeEventListener('click', onBlackClick);
      btnPixel.removeEventListener('click', onPixelClick);
      btnUndo.removeEventListener('click', onUndoClick);
      btnClear.removeEventListener('click', onClearClick);
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('pointercancel', onPointerCancel);
      canvas.removeEventListener('lostpointercapture', onLostPointerCapture);
      boxes.length = 0;
      sourceBitmap = null;
      if (basePixels) {
        basePixels.fill(0);
        basePixels = null;
      }
      if (committedImageData) {
        if (committedImageData.data) committedImageData.data.fill(0);
        committedImageData = null;
      }
      canvas.width = 0;
      canvas.height = 0;
    }

    updateControls();

    return {
      el,
      count: () => boxes.length,
      hasChanges: () => boxes.length > 0,
      undo,
      clear,
      renderFinalCanvas,
      dispose,
    };
  }

  return { buildRedactor };
});
