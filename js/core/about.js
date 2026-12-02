/*
 * What CyberPad says about itself: its version (read from the `?v=` tag on its own script address, which a test
 * keeps equal to package.json) and the one web address it ever links to (the releases page, for "Check for
 * updates"). Nothing here makes a request: the address is only ever the href of a link the user clicks.
 */
(function (root, factory) {
  'use strict';
  const mod = factory();
  if (typeof module === 'object' && module.exports) module.exports = mod;
  else (root.NP = root.NP || {}).about = mod;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // A fixed constant. It is never built from input, and nothing but a link's href holds it.
  const RELEASES_URL = 'https://github.com/root-opx/cyberpad/releases/latest';

  const VERSION_RE = /^\d{1,4}\.\d{1,4}\.\d{1,4}$/;
  const MAX_SRC_CHARS = 300;
  const APP_SCRIPT = 'js/app.js';
  const TAG = '?v=';

  /** A version as three numbers of at most four digits each, or null. Nothing else is ever shown as a version. */
  function validVersion(v) {
    return typeof v === 'string' && v.length <= 14 && VERSION_RE.test(v) ? v : null;
  }

  /**
   * The version in a script address such as "js/app.js?v=1.2.0" (a full address ending the same way works too).
   * Anything else gives null: a missing or second tag, another file, extra text after the version.
   */
  function versionFromSrc(src) {
    if (typeof src !== 'string' || src.length > MAX_SRC_CHARS) return null;
    const at = src.indexOf(TAG);
    if (at < 0) return null;
    const file = src.slice(0, at);
    if (file !== APP_SCRIPT && !file.endsWith(`/${APP_SCRIPT}`)) return null;
    return validVersion(src.slice(at + TAG.length));
  }

  /** The status bar's text: "v1.2.0", or "version unknown". */
  function versionLabel(version) {
    const v = validVersion(version);
    return v ? `v${v}` : 'version unknown';
  }

  /**
   * The lines About shows. `host` is the desktop host's version (undefined or null in a browser). When the page and
   * the host differ (a mixed install) both are shown; a host version that is not three numbers counts as unknown.
   */
  function versionLines(page, host, isDesktop = false) {
    const p = validVersion(page) || 'unknown';
    if (!isDesktop) return [`CyberPad ${p === 'unknown' ? '(version unknown)' : p}`];
    const hv = validVersion(host) || 'unknown';
    if (p === hv && p !== 'unknown') return [`CyberPad ${p}`];
    return [
      `CyberPad ${p === 'unknown' ? '(version unknown)' : p}`,
      `Desktop app: ${hv}. Page inside it: ${p}.`,
      'The two versions differ or could not be read, which points to a mixed install. Installing CyberPad again brings them together.',
    ];
  }

  return { RELEASES_URL, validVersion, versionFromSrc, versionLabel, versionLines };
});
