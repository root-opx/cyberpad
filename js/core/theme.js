/*
 * The Custom theme: nine colours, the one line of text that shares them, and the contrast check.
 * A colour is "#" and six hex digits. Upper-case digits are accepted and written in lower case, everywhere the same
 * way (the pickers, a pasted line, the stored state, the start-up copy); anything else is refused, never repaired.
 * Colours are only ever values of CSS custom properties set through the CSSOM: nothing here builds markup or CSS text.
 */
(function (root, factory) {
  'use strict';
  const mod = factory();
  if (typeof module === 'object' && module.exports) module.exports = mod;
  else (root.NP = root.NP || {}).theme = mod;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // The nine colours CyberPad is built on, in the order they are stored and shared.
  const TOKENS = Object.freeze(['void', 'panel', 'raise', 'line', 'ink', 'dim', 'hot', 'cool', 'warn']);
  const LABELS = Object.freeze(['Background', 'Panel', 'Raised surface', 'Lines', 'Text', 'Dim text', 'Accent 1 (active, danger)', 'Accent 2 (links, focus)', 'Accent 3 (warnings)']);
  const COUNT = TOKENS.length;

  // The built-in themes' own nine colours, for "Start from". A test keeps them equal to css/style.css.
  const BUILT_IN_NAMES = Object.freeze(['neon', 'amber', 'terminal', 'light', 'dark']);
  const BUILT_IN_COLOURS = Object.freeze([
    Object.freeze(['#140f2e', '#191338', '#231a4f', '#362a72', '#ece6ff', '#8f84c6', '#ff3ea5', '#3ff2e8', '#ffd23f']),
    Object.freeze(['#1a1106', '#1f1508', '#2c1e0c', '#4f3615', '#ffcc75', '#a37b3e', '#ff7b1c', '#ffe0a3', '#ff5b3a']),
    Object.freeze(['#010801', '#031203', '#062006', '#0d3d10', '#33ff66', '#1c9a3d', '#c8ffd4', '#66ff8f', '#e0ff66']),
    Object.freeze(['#fafaf7', '#f0f0ea', '#e4e4dc', '#bfbfb4', '#1b1b1f', '#5d5d66', '#b3005e', '#00635f', '#8a5a00']),
    Object.freeze(['#16181d', '#1c1f26', '#272b34', '#3a404c', '#e3e6ec', '#9aa3b2', '#ff8f5a', '#6cb6ff', '#f2cc60']),
  ]);

  const COLOUR_RE = /^#[0-9a-f]{6}$/;
  const LINE_PREFIX = 'cyberpad-theme:1:';
  const LINE_LENGTH = LINE_PREFIX.length + COUNT * 7 + (COUNT - 1); // 88: the prefix, nine colours, eight commas
  const REST_RE = /^#[0-9a-f]{6}(?:,#[0-9a-f]{6}){8}$/;

  // WCAG 2: the smallest contrast for body text, and for large text and the parts of controls.
  const MIN_TEXT = 4.5;
  const MIN_OTHER = 3;
  // A background at or below this relative luminance is dark (white text contrasts with it more than black does).
  const DARK_MAX = 0.179;

  /** A colour in lower case, or null. Only a string of exactly "#" and six hex digits passes. */
  function parseColour(v) {
    if (typeof v !== 'string' || v.length !== 7) return null;
    const lower = v.toLowerCase();
    return COLOUR_RE.test(lower) ? lower : null;
  }

  /** Exactly nine colours as a new array in lower case, or null. */
  function validateColours(list) {
    if (!Array.isArray(list) || list.length !== COUNT) return null;
    const out = [];
    for (let i = 0; i < COUNT; i++) {
      const c = parseColour(list[i]);
      if (c === null) return null;
      out.push(c);
    }
    return out;
  }

  /** The nine colours of a built-in theme (a new array), or null for any other name. */
  function builtIn(name) {
    const i = typeof name === 'string' ? BUILT_IN_NAMES.indexOf(name) : -1;
    return i < 0 ? null : [...BUILT_IN_COLOURS[i]];
  }

  /** The theme as one line of text, "cyberpad-theme:1:" and the nine colours with commas, or null. */
  function formatLine(colours) {
    const c = validateColours(colours);
    return c ? LINE_PREFIX + c.join(',') : null;
  }

  /**
   * The nine colours of such a line, or null. The shape is exact: 88 characters, that prefix as written, nine
   * colours, eight commas, nothing before or after (no spaces, no line end). Upper-case hex digits are accepted.
   */
  function parseLine(text) {
    if (typeof text !== 'string' || text.length !== LINE_LENGTH) return null;
    if (text.slice(0, LINE_PREFIX.length) !== LINE_PREFIX) return null;
    const rest = text.slice(LINE_PREFIX.length).toLowerCase();
    if (rest.length !== LINE_LENGTH - LINE_PREFIX.length || !REST_RE.test(rest)) return null;
    return validateColours(rest.split(','));
  }

  /** WCAG relative luminance of a colour, from 0 (black) to 1 (white), or null. */
  function luminance(colour) {
    const c = parseColour(colour);
    if (c === null) return null;
    const channel = (at) => {
      const s = parseInt(c.slice(at, at + 2), 16) / 255;
      return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
  }

  /** WCAG contrast ratio of two colours, from 1 to 21, or null. */
  function contrast(a, b) {
    const la = luminance(a);
    const lb = luminance(b);
    if (la === null || lb === null) return null;
    return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
  }

  /** 'dark' or 'light' for a background colour (or the nine colours, whose first is the background). Anything else: 'dark'. */
  function scheme(background) {
    const l = luminance(Array.isArray(background) ? background[0] : background);
    return l !== null && l > DARK_MAX ? 'light' : 'dark';
  }

  /**
   * What the contrast check has to say about nine colours: text on the background below 4.5:1, dim text or an
   * accent on the background below 3:1. Each entry is { token, label, ratio, min }. Colours that are not valid
   * give an empty list (they cannot be used anyway).
   */
  function contrastWarnings(colours) {
    const c = validateColours(colours);
    if (!c) return [];
    const out = [];
    for (let i = 4; i < COUNT; i++) {
      const min = TOKENS[i] === 'ink' ? MIN_TEXT : MIN_OTHER;
      const ratio = contrast(c[i], c[0]);
      if (ratio < min) out.push({ token: TOKENS[i], label: LABELS[i], ratio, min });
    }
    return out;
  }

  return {
    TOKENS, LABELS, COUNT, BUILT_IN_NAMES, LINE_PREFIX, LINE_LENGTH, MIN_TEXT, MIN_OTHER, DARK_MAX,
    parseColour, validateColours, builtIn, formatLine, parseLine, luminance, contrast, scheme, contrastWarnings,
  };
});
