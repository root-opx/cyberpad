// Start-up theme: runs in <head>, before the stylesheet paints, so the page starts in the colours of the theme
// that was last on screen. app.js stores the theme SETTING under 'cyberpad.theme'; this only reads it.
// It cannot use js/core/store.js (not loaded yet), so it keeps its own allow-list, which a test pins to store.THEMES.
// Anything unexpected, or storage being unavailable, leaves the default (data-theme="neon" in index.html).
// Without matchMedia, 'system' resolves to light, the same as the app's own "not dark".
// Custom: the nine colours are kept beside the name, under 'cyberpad.theme.custom', as the one line of text
// js/core/theme.js writes ("cyberpad-theme:1:" and nine "#rrggbb" with commas). They are checked again here, to the
// same exact shape (a test runs both checks on the same lines), and only then set as custom properties on the root.
// They are colours and nothing else. A line that does not pass leaves the default theme.
(function () {
  'use strict';
  try {
    var THEMES = Object.freeze(['system', 'light', 'dark', 'neon', 'amber', 'terminal', 'custom']);
    var value = localStorage.getItem('cyberpad.theme');
    if (typeof value !== 'string' || THEMES.indexOf(value) < 0) return;
    var root = document.documentElement;
    if (value === 'custom') {
      var PREFIX = 'cyberpad-theme:1:';
      var line = localStorage.getItem('cyberpad.theme.custom');
      if (typeof line !== 'string' || line.length !== 88 || line.slice(0, PREFIX.length) !== PREFIX) return;
      var rest = line.slice(PREFIX.length).toLowerCase();
      if (rest.length !== 71 || !/^#[0-9a-f]{6}(?:,#[0-9a-f]{6}){8}$/.test(rest)) return;
      var colours = rest.split(',');
      var names = ['void', 'panel', 'raise', 'line', 'ink', 'dim', 'hot', 'cool', 'warn'];
      if (colours.length !== names.length) return;
      // The background's WCAG relative luminance decides light or dark (scroll bars, form controls, the CRT variant).
      var channel = function (at) {
        var s = parseInt(colours[0].slice(at, at + 2), 16) / 255;
        return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
      };
      var luminance = 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
      for (var i = 0; i < names.length; i++) root.style.setProperty('--c-' + names[i], colours[i]);
      root.dataset.scheme = luminance > 0.179 ? 'light' : 'dark';
      root.dataset.theme = 'custom';
      return;
    }
    if (value === 'system') {
      var dark = false;
      try { dark = !!matchMedia('(prefers-color-scheme: dark)').matches; } catch (e) { dark = false; }
      value = dark ? 'dark' : 'light';
    }
    root.dataset.theme = value;
  } catch (e) { /* storage blocked or no DOM: keep the default theme */ }
})();
