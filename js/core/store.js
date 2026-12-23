/*
 * Data model, validation and (de)serialization.
 * Everything read back from storage or imported from a file is treated as
 * untrusted: it is rebuilt field-by-field from validated values.
 */
(function (root, factory) {
  'use strict';
  const deps = typeof module === 'object' && module.exports
    ? { images: require('./images.js'), templates: require('./templates.js'), theme: require('./theme.js'), folders: require('./folders.js') }
    : { images: root.NP.images, templates: root.NP.templates, theme: root.NP.theme, folders: root.NP.folders };
  const mod = factory(deps);
  if (typeof module === 'object' && module.exports) module.exports = mod;
  else (root.NP = root.NP || {}).store = mod;
})(typeof self !== 'undefined' ? self : this, function (deps) {
  'use strict';

  const { images, templates: tpl, theme: themeCore, folders } = deps;

  const STORAGE_KEY = 'cyberpad.v1';
  const LEGACY_STORAGE_KEYS = Object.freeze(['neonpad.v1']); // migrated on first load
  const SCHEMA = 1;
  const BACKUP_APP = 'cyberpad';
  const LEGACY_BACKUP_APPS = Object.freeze(['neonpad']);

  const LIMITS = Object.freeze({
    notes: 2000,
    body: 1000000,
    history: 20,
    historyIntervalMs: 60000,
    importBytes: 2 * 1024 * 1024,
    scanBytes: 20 * 1024 * 1024, // an .xml file, until its content shows whether it is an Nmap scan
    backupBytes: 50 * 1024 * 1024,
    folderName: folders.LIMITS.segment,
    folderDepth: folders.LIMITS.depth,
    folderPath: folders.LIMITS.path,
    folders: folders.LIMITS.folders,
    vaultChars: 64 * 1024 * 1024, // the stored text of a vault envelope (the desktop's own limit for notes.json)
    trash: 200,                             // notes in the bin
    trashMs: 30 * 24 * 60 * 60 * 1000,      // how long a note stays in the bin, at least
    trashFutureMs: 24 * 60 * 60 * 1000,     // a time further ahead than this means the clock is wrong: no purge
    trashWarmupMs: 10 * 60 * 1000,          // no purge before the app has run this long
  });

  // The whole stored state under a master passphrase is one envelope with this `app` value.
  const VAULT_APP = 'cyberpad-vault';
  const VAULT_KEYS = Object.freeze(['app', 'v', 'kdf', 'iter', 'salt', 'iv', 'data']);
  const VAULT_SALT_RE = /^[A-Za-z0-9+/]{22}==$/; // 16 bytes
  const VAULT_IV_RE = /^[A-Za-z0-9+/]{16}$/;     // 12 bytes
  const VAULT_DATA_MIN = 24;                     // the 16-byte AES-GCM tag alone
  const MASTER_MIN_PASSPHRASE = 12;

  // THEMES: the values a setting can hold, in picker order. SCREEN_THEMES: the built-in themes data-theme can hold
  // ('system' never), which are also the five names the desktop host knows. 'custom' is the user's own nine colours
  // (settings.customTheme): it is a setting only together with valid colours, and the host is told light or dark.
  const THEMES = Object.freeze(['system', 'light', 'dark', 'neon', 'amber', 'terminal', 'custom']);
  const SCREEN_THEMES = Object.freeze(['light', 'dark', 'neon', 'amber', 'terminal']);
  const CUSTOM_THEME = 'custom';
  /** The Custom theme's colours, validated: exactly nine "#rrggbb" (lower case), or null. Rejected, never repaired. */
  const validCustomTheme = (v) => themeCore.validateColours(v);
  const THEME_ALIASES = Object.freeze({ phosphor: 'terminal' }); // renamed themes
  // The theme to show for a setting. Unknown values give the default.
  function resolveTheme(setting, prefersDark) {
    if (setting === 'system') return prefersDark === true ? 'dark' : 'light';
    return typeof setting === 'string' && SCREEN_THEMES.includes(setting) ? setting : 'neon';
  }
  const VIEWS = Object.freeze(['edit', 'split', 'preview']);

  // A single installed font family, never a CSS expression, URL or list of fallbacks.
  function validPreviewFont(value) {
    if (typeof value !== 'string' || value.length > 80) return '';
    const name = value.trim();
    return /^[\p{L}\p{M}\p{N} ._'-]+(?: \([\p{L}\p{M}\p{N} ._'-]+\))?$/u.test(name) ? name : '';
  }
  // Script-mode languages (same ids, same order as js/core/codeedit.js; a test checks it). '' is an ordinary Markdown note.
  const LANGS = Object.freeze(['bash', 'c', 'cpp', 'csharp', 'css', 'go', 'html', 'java', 'javascript', 'json', 'powershell', 'python', 'rust', 'sql', 'typescript', 'yaml',
    'batch', 'ruby', 'php', 'lua', 'perl', 'xml', 'ini', 'plain']);
  const LINE_NUMBERS = Object.freeze(['script', 'all', 'off']);
  const AUTOLOCK = Object.freeze([1, 5, 10, 30, 60]);
  // The languages the fixed text of a pentest report can be written in (same ids as js/core/pentest.js).
  const REPORT_LANGUAGES = Object.freeze(['en', 'it']);
  // Text width: the editor's column in characters, a whole number in this range, or the one string 'full'.
  const TEXT_WIDTH_MIN = 60;
  const TEXT_WIDTH_MAX = 240;
  const TEXT_WIDTH_DEFAULT = 74;
  const TEXT_WIDTH_FULL = 'full';
  // The palette command steps through these, in this order.
  const TEXT_WIDTH_PRESETS = Object.freeze([
    Object.freeze({ value: TEXT_WIDTH_DEFAULT, name: 'Normal' }),
    Object.freeze({ value: 100, name: 'Wide' }),
    Object.freeze({ value: 130, name: 'Extra wide' }),
    Object.freeze({ value: TEXT_WIDTH_FULL, name: 'Full width' }),
  ]);

  /** The stored text width, validated: a whole number from 60 to 240 or 'full'. Anything else gives the default. */
  function validTextWidth(v) {
    if (v === TEXT_WIDTH_FULL) return TEXT_WIDTH_FULL;
    return Number.isInteger(v) && v >= TEXT_WIDTH_MIN && v <= TEXT_WIDTH_MAX ? v : TEXT_WIDTH_DEFAULT;
  }

  /** A number from a drag or a key press, rounded to a whole number inside the range. Not a number gives the default. */
  function clampTextWidth(n) {
    if (typeof n !== 'number' || Number.isNaN(n)) return TEXT_WIDTH_DEFAULT;
    return Math.min(TEXT_WIDTH_MAX, Math.max(TEXT_WIDTH_MIN, Math.round(n)));
  }

  /** The palette's next step: the preset after the current one; from a custom width, Normal. */
  function nextTextWidth(current) {
    const i = TEXT_WIDTH_PRESETS.findIndex((p) => p.value === validTextWidth(current));
    return i === -1 ? TEXT_WIDTH_DEFAULT : TEXT_WIDTH_PRESETS[(i + 1) % TEXT_WIDTH_PRESETS.length].value;
  }

  // Split layout: the share of the panes' width the editor gets, a whole percentage in this range.
  const SPLIT_RATIO_MIN = 20;
  const SPLIT_RATIO_MAX = 80;
  const SPLIT_RATIO_DEFAULT = 50;

  /** The stored split ratio, validated: a whole number from 20 to 80. Anything else gives the default. */
  function validSplitRatio(v) {
    return Number.isInteger(v) && v >= SPLIT_RATIO_MIN && v <= SPLIT_RATIO_MAX ? v : SPLIT_RATIO_DEFAULT;
  }

  /** A number from a drag, rounded to a whole percentage inside the range. Not a number gives the default. */
  function clampSplitRatio(n) {
    if (typeof n !== 'number' || Number.isNaN(n)) return SPLIT_RATIO_DEFAULT;
    return Math.min(SPLIT_RATIO_MAX, Math.max(SPLIT_RATIO_MIN, Math.round(n)));
  }

  /** The ratio one key press away from `current` (itself validated first), kept inside the range. A step that is not a finite number changes nothing. */
  function stepSplitRatio(current, delta) {
    const from = validSplitRatio(current);
    return Number.isFinite(delta) ? clampSplitRatio(from + delta) : from;
  }

  function textWidthLabel(value) {
    const v = validTextWidth(value);
    const preset = TEXT_WIDTH_PRESETS.find((p) => p.value === v);
    return preset ? preset.name : `Custom (${v} characters)`;
  }

  const DEFAULT_SETTINGS = Object.freeze({
    theme: 'neon',
    crt: false,
    sound: false,
    editorSize: 16,
    compactSidebar: false,
    keyboardHints: true,
    highlightLine: true,
    saveConfirmations: true,
    previewFont: '',
    largePreview: false,
    syncScroll: true,
    paletteSections: false,
    view: 'split',
    boot: true,
    sidebar: true,
    autoLockMinutes: 10,
    lockOnHide: true,
    clearClipboard: true,
    arrows: true,
    lineNumbers: 'script',
    syntaxColors: true,
    math: true,
    selectionToolbar: true,
    reportLanguage: 'en',
    textWidth: TEXT_WIDTH_DEFAULT,
    ruler: false,
    splitRatio: SPLIT_RATIO_DEFAULT,
    flagPrefixes: Object.freeze(['flag', 'ctf', 'HTB', 'picoCTF', 'THM', 'DUCTF']),
    collapsedFolders: Object.freeze([]),
  });

  const FLAG_PREFIX_RE = /^[A-Za-z0-9_]{1,20}$/;
  const MAX_FLAG_PREFIXES = 30;

  // The file types CyberPad opens and saves: lower-case extension, the language id it opens as ('' = Markdown
  // note or encrypted note) and its group. Order matters: the first extension of a language is its default.
  const typeRows = (group, lang, exts) => exts.map((ext) => Object.freeze({ ext, lang, group }));
  const FILE_TYPES = Object.freeze([
    ...typeRows('Notes', '', ['txt']),
    ...typeRows('Notes', '', ['md', 'markdown']),
    ...typeRows('Encrypted', '', ['cpnote']),
    ...typeRows('Python', 'python', ['py', 'pyw']),
    ...typeRows('JavaScript', 'javascript', ['js', 'mjs', 'cjs', 'jsx']),
    ...typeRows('TypeScript', 'typescript', ['ts', 'tsx']),
    ...typeRows('Shell', 'bash', ['sh', 'bash', 'zsh']),
    ...typeRows('PowerShell', 'powershell', ['ps1', 'psm1', 'psd1']),
    ...typeRows('Batch', 'batch', ['bat', 'cmd']),
    ...typeRows('C', 'c', ['c', 'h']),
    ...typeRows('C++', 'cpp', ['cpp', 'cc', 'cxx', 'hpp']),
    ...typeRows('C#', 'csharp', ['cs']),
    ...typeRows('Java', 'java', ['java']),
    ...typeRows('Go', 'go', ['go']),
    ...typeRows('Rust', 'rust', ['rs']),
    ...typeRows('Ruby', 'ruby', ['rb']),
    ...typeRows('PHP', 'php', ['php']),
    ...typeRows('Lua', 'lua', ['lua']),
    ...typeRows('Perl', 'perl', ['pl']),
    ...typeRows('SQL', 'sql', ['sql']),
    ...typeRows('HTML', 'html', ['html', 'htm']),
    ...typeRows('XML', 'xml', ['xml', 'xsd', 'xsl', 'svg']),
    ...typeRows('CSS', 'css', ['css', 'scss']),
    ...typeRows('JSON', 'json', ['json', 'jsonl']),
    ...typeRows('YAML', 'yaml', ['yaml', 'yml']),
    ...typeRows('TOML and INI', 'ini', ['toml', 'ini', 'cfg', 'conf', 'properties', 'env']),
    ...typeRows('Plain text', 'plain', ['log', 'csv', 'tsv', 'diff', 'patch', 'nfo', 'lst', 'rules', 'yar', 'yara', 'nse', 'asm', 's', 'tex', 'rst', 'gitignore']),
  ]);
  const FILE_FORMATS = Object.freeze(FILE_TYPES.map((t) => t.ext));
  const IMPORT_EXTENSIONS = Object.freeze(FILE_FORMATS.filter((e) => e !== 'cpnote'));

  /** The FILE_TYPES entry for an extension (exact, lower-case), else null. */
  function fileTypeOf(ext) {
    if (typeof ext !== 'string') return null;
    for (const t of FILE_TYPES) if (t.ext === ext) return t;
    return null;
  }

  /** The extensions that open as a language id, in table order. */
  function extensionsFor(lang) {
    if (typeof lang !== 'string') return [];
    return FILE_TYPES.filter((t) => t.lang === lang).map((t) => t.ext);
  }

  /** The extension "Save as file" offers first: cpnote for an encrypted note, else the language's first. */
  function defaultExtFor(note) {
    if (!note || typeof note !== 'object') return 'txt';
    if (note.cipher) return 'cpnote';
    if (note.lang === 'plain') return 'txt';
    if (typeof note.lang === 'string' && note.lang !== '') {
      const t = FILE_TYPES.find((x) => x.lang === note.lang);
      if (t) return t.ext;
    }
    return 'md';
  }
  const RISKY_INNER_EXTENSIONS = new Set(['exe', 'dll', 'bat', 'cmd', 'com', 'ps1', 'sh', 'js', 'mjs', 'html', 'htm', 'svg', 'php', 'phtml', 'jar', 'msi', 'scr', 'vbs', 'hta']);

  const LINK_ID_RE = /^[0-9a-f]{32}$/;
  // eslint-disable-next-line no-control-regex
  const BAD_FILE_NAME_RE = /[\u0000-\u001f\u007f/\\]/;

  class StoreError extends Error {}

  const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
  const isId = (v) => typeof v === 'string' && /^[A-Za-z0-9-]{8,64}$/.test(v);
  const isTime = (v) => Number.isSafeInteger(v) && v >= 0 && v < 8.64e15;
  const isB64 = (v, max) => typeof v === 'string' && v.length > 0 && v.length <= max && v.length % 4 === 0 && /^[A-Za-z0-9+/]+={0,2}$/.test(v);

  function newId() {
    return globalThis.crypto.randomUUID();
  }

  const NOTE_CIPHER_MAX = Math.ceil(LIMITS.body * 4 * 4 / 3) + 64;

  function validateEnvelope(e, maxData = NOTE_CIPHER_MAX) {
    if (!isObj(e)) return null;
    if (e.v !== 1 || e.kdf !== 'PBKDF2-SHA256') return null;
    if (!Number.isSafeInteger(e.iter) || e.iter < 100000 || e.iter > 5000000) return null;
    if (!isB64(e.salt, 64) || !isB64(e.iv, 32)) return null;
    if (!isB64(e.data, maxData)) return null;
    return { v: 1, kdf: e.kdf, iter: e.iter, salt: e.salt, iv: e.iv, data: e.data };
  }

  function validateHistory(h) {
    if (!Array.isArray(h)) return [];
    return h.slice(-LIMITS.history)
      .filter((s) => isObj(s) && isTime(s.t) && typeof s.body === 'string' && s.body.length <= LIMITS.body)
      .map((s) => ({ t: s.t, body: s.body }));
  }

  /**
   * A link to a file on disk: exactly { linkId, name, format } or null. The format must match the note's
   * encryption state: cpnote if and only if the note is encrypted; any other extension of FILE_TYPES (txt, md, py,
   * js, and so on) for a plain note. Anything else is dropped, never repaired.
   */
  function validateFile(f, encrypted) {
    if (!isObj(f)) return null;
    if (typeof f.linkId !== 'string' || !LINK_ID_RE.test(f.linkId)) return null;
    if (typeof f.name !== 'string' || f.name.length < 1 || f.name.length > 255 || BAD_FILE_NAME_RE.test(f.name)) return null;
    if (typeof f.format !== 'string' || !FILE_FORMATS.includes(f.format)) return null;
    if ((f.format === 'cpnote') !== encrypted) return null;
    return { linkId: f.linkId, name: f.name, format: f.format };
  }

  /** A folder path (1 to 5 segments joined by '/'): each segment trimmed and tidied; '' when anything is wrong. */
  function cleanFolder(value) {
    return folders.cleanPath(value);
  }

  /** A language id from LANGS, else ''. Allow-list lookup: '__proto__' and the like never match. */
  function cleanLang(v) {
    return typeof v === 'string' && LANGS.includes(v) ? v : '';
  }

  /**
   * An image of an encrypted note as it is stored: exactly { id, cipher }, the cipher an envelope with exactly its
   * six fields and a ciphertext no longer than the largest image gives. Null otherwise; nothing is repaired.
   */
  function validateSealedImage(raw) {
    if (!isObj(raw) || Object.keys(raw).length !== 2 || !hasOwn(raw, 'id') || !hasOwn(raw, 'cipher')) return null;
    if (!images.isId(raw.id) || !isObj(raw.cipher) || Object.keys(raw.cipher).length !== ENVELOPE_FIELDS) return null;
    const cipher = validateEnvelope(raw.cipher, images.CIPHER_DATA_MAX);
    return cipher ? { id: raw.id, cipher } : null;
  }

  /**
   * The images of a note: a new list of the valid entries, at most images.LIMITS.perNote. A plain note holds
   * { id, mime, w, h, data } (images.validateEntry), an encrypted one { id, cipher }: an entry of the other kind
   * is dropped, so plain image data never sits next to ciphertext. A bad entry, or a second one with the same id,
   * is dropped and the note stays; nothing is repaired. `stats`, when given, counts what was dropped
   * (`stats.dropped`), so the page can say once that pictures could not be kept.
   */
  function validateImages(list, encrypted, stats) {
    if (!Array.isArray(list)) return [];
    const seen = new Set();
    const out = [];
    for (const raw of list.slice(0, images.LIMITS.perNote * 5)) {
      if (out.length >= images.LIMITS.perNote) break;
      const e = encrypted ? validateSealedImage(raw) : images.validateEntry(raw);
      if (!e || seen.has(e.id)) continue;
      seen.add(e.id);
      out.push(e);
    }
    if (isObj(stats) && list.length > out.length) stats.dropped = (Number.isSafeInteger(stats.dropped) ? stats.dropped : 0) + (list.length - out.length);
    return out;
  }

  /**
   * The total limit for images over the notes and the bin: the notes changed last keep theirs first, then the
   * bin, newest first. Images past the total are dropped from the notes given (see images.capTotal). Returns how
   * many were dropped.
   */
  function capImages(notes, trash) {
    const order = [
      ...notes.filter((n) => n.images).sort((a, b) => b.updated - a.updated),
      ...trash.filter((e) => e.note.images).sort((a, b) => b.deletedAt - a.deletedAt).map((e) => e.note),
    ];
    if (!order.length) return 0;
    const capped = images.capTotal(order.map((n) => n.images));
    if (!capped.dropped) return 0;
    order.forEach((n, i) => {
      if (capped.lists[i].length) n.images = capped.lists[i];
      else delete n.images;
    });
    return capped.dropped;
  }

  const isHash = (v) => typeof v === 'string' && /^[0-9a-f]{64}$/.test(v);

  function validateNote(n, now = Date.now(), stats = null) {
    if (!isObj(n) || !isId(n.id)) return null;
    let cipher = null;
    if (n.cipher != null) {
      cipher = validateEnvelope(n.cipher);
      if (!cipher) return null;
    }
    const body = typeof n.body === 'string' ? n.body : '';
    if (body.length > LIMITS.body) return null;
    const created = isTime(n.created) ? n.created : now;
    const updated = isTime(n.updated) ? n.updated : created;
    const imgs = validateImages(n.images, cipher !== null, stats);
    const note = {
      id: n.id,
      body: cipher ? '' : body,           // never keep plaintext next to ciphertext
      cipher,
      pinned: n.pinned === true,
      created,
      updated,
      history: cipher ? [] : validateHistory(n.history),
      file: validateFile(n.file, cipher !== null),
      folder: folders.isValidPath(n.folder) ? n.folder : '',
      lang: cleanLang(n.lang),
    };
    if (imgs.length) note.images = imgs; // a note without images has no such field, as before images existed
    // The images of an encrypted note that came from a backup have not been re-encoded yet (that needs the note's
    // key): exactly `true`, and only on an encrypted note that has images. Anything else is no flag.
    if (imgs.length && cipher !== null && n.imagesPending === true) note.imagesPending = true;
    if (cipher === null && isHash(n.diskHash)) note.diskHash = n.diskHash;
    return note;
  }

  function validateNotes(list, now, stats = null) {
    if (!Array.isArray(list)) return [];
    const seen = new Set();
    const links = new Set();
    const folderSet = new Set();
    const out = [];
    for (const raw of list.slice(0, LIMITS.notes)) {
      const n = validateNote(raw, now, stats);
      if (!n || seen.has(n.id)) continue;
      seen.add(n.id);
      // One file, one note: only the first note holding a link id keeps it.
      if (n.file) {
        if (links.has(n.file.linkId)) n.file = null;
        else links.add(n.file.linkId);
      }
      // At most LIMITS.folders distinct folders counting every level; a note that would push past the limit goes to the top level.
      if (n.folder) {
        const added = folders.ancestors(n.folder).filter((p) => !folderSet.has(p));
        if (folderSet.size + added.length > LIMITS.folders) n.folder = '';
        else for (const p of added) folderSet.add(p);
      }
      out.push(n);
    }
    return out;
  }

  const hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

  const oldestFirst = (trash) => [...trash].sort((a, b) => a.deletedAt - b.deletedAt);

  const NOTE_FIELDS = Object.freeze(['id', 'body', 'cipher', 'pinned', 'created', 'updated', 'history', 'file', 'folder', 'lang']);
  const ENVELOPE_FIELDS = 6; // v, kdf, iter, salt, iv, data

  /**
   * A note of the bin, or null. Stricter than validateNote, which fills in or cleans some fields of a stored note:
   * here the note must already be exactly what CyberPad writes. Every field is present as an own field and of the
   * right type, nothing has to be cut, cleaned or defaulted, there is no file link, and an encrypted note carries no
   * text and no history. A note that would need any repair is refused.
   */
  function validateTrashNote(raw, now) {
    if (!isObj(raw)) return null;
    for (const k of NOTE_FIELDS) if (!hasOwn(raw, k)) return null;
    const n = validateNote(raw, now);
    if (!n) return null;
    if (raw.cipher !== null && (n.cipher === null || Object.keys(raw.cipher).length !== ENVELOPE_FIELDS)) return null;
    if (typeof raw.body !== 'string' || raw.body !== n.body) return null;
    if (typeof raw.pinned !== 'boolean') return null;
    if (!isTime(raw.created) || !isTime(raw.updated)) return null;
    if (!Array.isArray(raw.history) || raw.history.length !== n.history.length) return null;
    if (raw.file !== null) return null;
    if (raw.folder !== n.folder || raw.lang !== n.lang) return null;
    // Images: the field is absent, or a list of at least one entry of which every one is valid as it is.
    if (hasOwn(raw, 'images')) {
      if (!Array.isArray(raw.images) || !raw.images.length || !n.images || n.images.length !== raw.images.length) return null;
    }
    // The mark of images not yet re-encoded: absent, or exactly `true` on an encrypted note with images.
    if (hasOwn(raw, 'imagesPending') && (raw.imagesPending !== true || n.imagesPending !== true)) return null;
    return n;
  }

  /**
   * The bin: a list of exactly { note, deletedAt }, oldest first. `note` passes validateTrashNote and `deletedAt` is
   * a time. An entry with anything wrong is dropped, never repaired; so is a second entry with the same note id.
   * At most LIMITS.trash entries, the newest ones. No entry is dropped here for its age or for a time in the
   * future: the clock of this computer may be wrong, and age is decided by purgeStep while the app runs.
   */
  function validateTrash(list, now = Date.now()) {
    if (!Array.isArray(list)) return [];
    const seen = new Set();
    const out = [];
    for (const raw of list.slice(0, LIMITS.trash * 5)) {
      if (!isObj(raw) || !hasOwn(raw, 'note') || !hasOwn(raw, 'deletedAt')) continue;
      if (!isTime(raw.deletedAt)) continue;
      const note = validateTrashNote(raw.note, now);
      if (!note || seen.has(note.id)) continue;
      seen.add(note.id);
      out.push({ note, deletedAt: raw.deletedAt });
    }
    return capTrash(out);
  }

  /**
   * The images of a note as they are stored, always rebuilt here. An encrypted note writes { id, cipher } and
   * nothing else, whatever its entries hold in memory; a plain note writes { id, mime, w, h, data }. An entry of
   * the wrong kind is left out, so plain image data is never written for an encrypted note.
   */
  function storedImages(n) {
    const list = Array.isArray(n.images) ? n.images : [];
    if (n.cipher) return list.filter((e) => isObj(e) && isObj(e.cipher) && !hasOwn(e, 'data')).map((e) => ({ id: e.id, cipher: e.cipher }));
    return list.filter((e) => isObj(e) && typeof e.data === 'string' && !hasOwn(e, 'cipher'))
      .map((e) => ({ id: e.id, mime: e.mime, w: e.w, h: e.h, data: e.data }));
  }

  /**
   * A note as it is stored. An encrypted note never carries plain text, history or plain image data. `images` is
   * written only when the note has some, so a note without images is stored exactly as before images existed.
   */
  function storedNote(n) {
    const imgs = storedImages(n);
    const out = {
      id: n.id,
      body: n.cipher ? '' : n.body,
      cipher: n.cipher,
      pinned: n.pinned,
      created: n.created,
      updated: n.updated,
      history: n.cipher ? [] : n.history,
      file: n.file || null,
      folder: n.folder || '',
      lang: cleanLang(n.lang),
    };
    if (imgs.length) out.images = imgs;
    // The SHA-256 of the workspace file this note was last read from or written to (browser), to know the note again
    // when the file is opened after a reload. Never for an encrypted note: it would tell something about its text.
    if (!n.cipher && isHash(n.diskHash)) out.diskHash = n.diskHash;
    if (imgs.length && n.cipher && n.imagesPending === true) out.imagesPending = true;
    return out;
  }

  /** A bin entry as it is stored: the note as stored, never with a file link. */
  const storedTrashEntry = (e) => ({ note: { ...storedNote(e.note), file: null }, deletedAt: e.deletedAt });

  /**
   * The bin with `note` added as deleted at `now`: a new list, oldest first. The bin holds a copy of the note as it
   * is stored (an encrypted note: ciphertext only), without its file link. An entry with the same id is replaced.
   * The list is not cut to LIMITS.trash here: the delete can still be undone, so the oldest entry goes only when it
   * is final (capTrash). What is written never holds more than the limit (serialize).
   */
  function addToTrash(trash, note, now = Date.now()) {
    const rest = (Array.isArray(trash) ? trash : []).filter((e) => e.note.id !== note.id);
    const copy = { ...storedNote(note), file: null };
    copy.history = copy.history.map((s) => ({ t: s.t, body: s.body }));
    return oldestFirst([...rest, { note: copy, deletedAt: now }]);
  }

  /** The newest LIMITS.trash entries of the bin, oldest first: a new list. */
  function capTrash(trash) {
    return oldestFirst(Array.isArray(trash) ? trash : []).slice(-LIMITS.trash);
  }

  /** The whole days a bin entry has left at `now`, for display: 0 to 30. A time in the future counts as just deleted. */
  function trashDaysLeft(deletedAt, now) {
    const age = Math.max(0, now - deletedAt);
    const days = Math.ceil((LIMITS.trashMs - age) / (24 * 60 * 60 * 1000));
    return Number.isFinite(days) ? Math.max(0, days) : 0;
  }

  /** True when a note or a bin entry carries a time more than a day ahead of `now`: the clock was set back, or is wrong. */
  function clockLooksWrong(notes, trash, now) {
    if (!isTime(now)) return true;
    const limit = now + LIMITS.trashFutureMs;
    for (const e of Array.isArray(trash) ? trash : []) if (e.deletedAt > limit) return true;
    for (const n of Array.isArray(notes) ? notes : []) if (n.created > limit || n.updated > limit) return true;
    return false;
  }

  /**
   * One check of the bin for notes whose time is up, made once an hour while the app runs. Careful with the clock,
   * because a wrong one must not empty the bin:
   *   - nothing is removed before the app has run for LIMITS.trashWarmupMs (`runningMs`, from a clock that cannot jump);
   *   - nothing is removed while the clock looks wrong (clockLooksWrong);
   *   - an entry goes only when this check and the one before it both found it older than LIMITS.trashMs. `seen` is
   *     the set of entries the previous check found expired (the caller keeps it in memory between checks).
   * Returns { trash, removed, seen }: the list (the same one when nothing was removed) and the set for the next check.
   */
  function purgeStep({ notes, trash, now, runningMs, seen }) {
    const list = Array.isArray(trash) ? trash : [];
    if (!(runningMs >= LIMITS.trashWarmupMs) || clockLooksWrong(notes, list, now)) return { trash: list, removed: 0, seen: new Set() };
    const before = seen instanceof Set ? seen : new Set();
    const next = new Set();
    const kept = [];
    for (const e of list) {
      if (now - e.deletedAt > LIMITS.trashMs) {
        if (before.has(e)) continue; // expired twice in a row: it goes
        next.add(e);
      }
      kept.push(e);
    }
    const removed = list.length - kept.length;
    return { trash: removed ? kept : list, removed, seen: next };
  }

  const utf8Length = (s) => new TextEncoder().encode(s).length;

  /**
   * The state's text is too long to be stored: the bin without its oldest entries, as few as it takes to fit.
   * `maxChars` is the limit of the stored text. Plain, that is the text itself, counted in characters. `sealed`,
   * it is the envelope, whose length follows from the UTF-8 bytes of the text, so everything is counted in bytes.
   * The bin is left as it is when the text fits, and also when removing all of it would still not be enough.
   * Returns { trash, dropped }; `trash` is the list given when nothing is dropped.
   */
  function fitTrash(text, trash, { sealed = false, maxChars } = {}) {
    const list = Array.isArray(trash) ? trash : [];
    const same = { trash: list, dropped: 0 };
    if (typeof text !== 'string' || !list.length || !Number.isFinite(maxChars)) return same;
    const room = sealed ? maxSealedBytes(maxChars) : maxChars;
    if (text.length * (sealed ? 3 : 1) <= room) return same; // a character is at most three bytes
    const size = sealed ? utf8Length : (s) => s.length;
    const excess = size(text) - room;
    if (excess <= 0) return same;
    const sorted = oldestFirst(list);
    const sizes = sorted.map((e) => size(JSON.stringify(storedTrashEntry(e))) + 1); // with its comma
    if (sizes.reduce((a, b) => a + b, 0) < excess) return same;
    let freed = 0;
    let dropped = 0;
    while (dropped < sorted.length && freed < excess) { freed += sizes[dropped]; dropped++; }
    return { trash: sorted.slice(dropped), dropped };
  }

  const HISTORY_WHEN_FULL = 3;

  /**
   * Storage is full: what one more try of the save leaves out. While the bin holds anything, its oldest half (at
   * least one entry) and no history. Only with an empty bin, the older versions of each note beyond
   * HISTORY_WHEN_FULL. Null when there is nothing to leave out. Nothing given is changed: the plan holds the lists
   * to write (`notes`, `trash`) and the bin entries left out (`dropped`). See settleRoom.
   */
  function planRoom(notes, trash) {
    const all = Array.isArray(notes) ? notes : [];
    const list = oldestFirst(Array.isArray(trash) ? trash : []);
    if (list.length) {
      const n = Math.ceil(list.length / 2);
      return { kind: 'bin', notes: all, trash: list.slice(n), dropped: list.slice(0, n) };
    }
    if (!all.some((n) => n.history.length > HISTORY_WHEN_FULL)) return null;
    return { kind: 'history', notes: all.map((n) => (n.history.length > HISTORY_WHEN_FULL ? { ...n, history: n.history.slice(-HISTORY_WHEN_FULL) } : n)), trash: list, dropped: [] };
  }

  /**
   * After the try that planRoom planned: what the page's own state becomes. Only a save that was written (`ok`)
   * changes anything; when it failed too, the bin and the history stay as they are. `trash` is the bin as it is
   * now (it may have changed while the save ran): the entries the plan left out are taken from it.
   * Returns { trash, removed, trimHistory }.
   */
  function settleRoom(plan, ok, trash) {
    const list = Array.isArray(trash) ? trash : [];
    if (!plan || ok !== true) return { trash: list, removed: 0, trimHistory: false };
    if (plan.kind === 'history') return { trash: list, removed: 0, trimHistory: true };
    const gone = new Set(plan.dropped);
    const kept = list.filter((e) => !gone.has(e));
    return { trash: kept, removed: list.length - kept.length, trimHistory: false };
  }

  /** A fresh copy of the defaults: the collapsedFolders array is never shared between callers. */
  function defaultSettings() {
    return { ...DEFAULT_SETTINGS, flagPrefixes: [...DEFAULT_SETTINGS.flagPrefixes], collapsedFolders: [] };
  }

  function validateCollapsed(v) {
    if (!Array.isArray(v)) return [];
    const out = new Set();
    for (const x of v.slice(0, LIMITS.folders * 4)) {
      if (typeof x === 'string' && folders.isValidPath(x)) out.add(x);
      if (out.size >= LIMITS.folders) break;
    }
    return [...out];
  }

  /** Flag prefixes: strings of 1-20 letters, digits or underscores, unique ignoring case, at most 30; else the defaults. */
  function validateFlagPrefixes(v) {
    if (Array.isArray(v)) {
      const seen = new Set();
      const out = [];
      for (const x of v.slice(0, 1000)) {
        if (typeof x !== 'string' || !FLAG_PREFIX_RE.test(x)) continue;
        const key = x.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        out.push(x);
        if (out.length >= MAX_FLAG_PREFIXES) break;
      }
      if (out.length) return out;
    }
    return [...DEFAULT_SETTINGS.flagPrefixes];
  }

  function validateSettings(s) {
    const d = DEFAULT_SETTINGS;
    if (!isObj(s)) return defaultSettings();
    const bool = (v, def) => (typeof v === 'boolean' ? v : def);
    const theme = Object.prototype.hasOwnProperty.call(THEME_ALIASES, s.theme) ? THEME_ALIASES[s.theme] : s.theme;
    // The Custom theme's colours are kept only when all nine are valid, and written only then: settings without
    // them are exactly what they were. Custom without valid colours is not a theme: the default applies.
    const customTheme = Object.prototype.hasOwnProperty.call(s, 'customTheme') ? validCustomTheme(s.customTheme) : null;
    const themeOk = THEMES.includes(theme) && (theme !== CUSTOM_THEME || customTheme !== null);
    return {
      theme: themeOk ? theme : d.theme,
      crt: bool(s.crt, d.crt),
      sound: bool(s.sound, d.sound),
      editorSize: Number.isInteger(s.editorSize) && s.editorSize >= 13 && s.editorSize <= 21 ? s.editorSize : d.editorSize,
      compactSidebar: bool(s.compactSidebar, d.compactSidebar),
      keyboardHints: bool(s.keyboardHints, d.keyboardHints),
      highlightLine: bool(s.highlightLine, d.highlightLine),
      saveConfirmations: bool(s.saveConfirmations, d.saveConfirmations),
      previewFont: validPreviewFont(s.previewFont),
      largePreview: bool(s.largePreview, d.largePreview),
      syncScroll: bool(s.syncScroll, d.syncScroll),
      paletteSections: bool(s.paletteSections, d.paletteSections),
      view: VIEWS.includes(s.view) ? s.view : d.view,
      boot: bool(s.boot, d.boot),
      sidebar: bool(s.sidebar, d.sidebar),
      autoLockMinutes: AUTOLOCK.includes(s.autoLockMinutes) ? s.autoLockMinutes : d.autoLockMinutes,
      lockOnHide: bool(s.lockOnHide, d.lockOnHide),
      clearClipboard: bool(s.clearClipboard, d.clearClipboard),
      arrows: bool(s.arrows, d.arrows),
      lineNumbers: LINE_NUMBERS.includes(s.lineNumbers) ? s.lineNumbers : d.lineNumbers,
      syntaxColors: bool(s.syntaxColors, d.syntaxColors),
      math: bool(s.math, d.math),
      selectionToolbar: bool(s.selectionToolbar, d.selectionToolbar),
      reportLanguage: REPORT_LANGUAGES.includes(s.reportLanguage) ? s.reportLanguage : d.reportLanguage,
      textWidth: validTextWidth(s.textWidth),
      ruler: bool(s.ruler, d.ruler),
      splitRatio: validSplitRatio(s.splitRatio),
      flagPrefixes: validateFlagPrefixes(s.flagPrefixes),
      collapsedFolders: validateCollapsed(s.collapsedFolders),
      ...(customTheme ? { customTheme } : {}),
    };
  }

  function emptyState() {
    return { notes: [], trash: [], settings: defaultSettings(), activeId: null, error: null };
  }

  function validateState(raw, now = Date.now()) {
    // A vault envelope also carries v: 1. It is never read as (empty) notes.
    if (claimsVault(raw)) return { ...emptyState(), error: 'vault' };
    if (!isObj(raw) || raw.v !== SCHEMA) return { ...emptyState(), error: raw == null ? null : 'unsupported' };
    const stats = { dropped: 0 };
    const notes = validateNotes(raw.notes, now, stats);
    const trash = hasOwn(raw, 'trash') ? validateTrash(raw.trash, now) : [];
    const dropped = stats.dropped + capImages(notes, trash);
    const state = {
      notes,
      trash,
      settings: validateSettings(raw.settings),
      activeId: isId(raw.activeId) ? raw.activeId : null,
      error: null,
    };
    // How many images of the notes could not be kept (not valid, over 200 in a note, past the total): a number
    // only, and only when there is something to say, so a state that loses nothing reads exactly as before.
    if (dropped > 0) state.imagesDropped = dropped;
    // The user's templates: each validated on its own (js/core/templates.js). Only when there are some, so a state
    // without templates reads exactly as before.
    const templates = hasOwn(raw, 'templates') ? tpl.validateTemplates(raw.templates) : [];
    if (templates.length) state.templates = templates;
    return state;
  }

  function parseStored(text, now = Date.now()) {
    if (typeof text !== 'string' || text === '') return emptyState();
    try {
      return validateState(JSON.parse(text), now);
    } catch (err) {
      if (err instanceof SyntaxError) return { ...emptyState(), error: 'corrupt' };
      throw err;
    }
  }

  const ENVELOPE_ONLY_KEYS = Object.freeze(['kdf', 'salt', 'iv', 'data']);

  /**
   * True for a parsed value that says it is a vault envelope: it carries the app marker, or it has one of the
   * fields only an envelope has and no notes list (a damaged or altered envelope, for example with another
   * spelling of the marker). Whether it is a valid one is validateVaultEnvelope's job. Such a value is never notes.
   */
  function claimsVault(raw) {
    if (!isObj(raw)) return false;
    if (hasOwn(raw, 'app') && raw.app === VAULT_APP) return true;
    return !Array.isArray(raw.notes) && ENVELOPE_ONLY_KEYS.some((k) => hasOwn(raw, k));
  }

  /**
   * The envelope of a state stored under a master passphrase, as { v, kdf, iter, salt, iv, data } for vault.unlock,
   * or null. Strict: exactly the seven own fields, each of the right type, length and range. Nothing is repaired.
   */
  function validateVaultEnvelope(raw, maxChars = LIMITS.vaultChars) {
    if (!isObj(raw)) return null;
    const proto = Object.getPrototypeOf(raw);
    if (proto !== Object.prototype && proto !== null) return null;
    if (Reflect.ownKeys(raw).length !== VAULT_KEYS.length) return null;
    for (const k of VAULT_KEYS) if (!hasOwn(raw, k)) return null;
    if (raw.app !== VAULT_APP || raw.v !== 1 || raw.kdf !== 'PBKDF2-SHA256') return null;
    if (!Number.isSafeInteger(raw.iter) || raw.iter < 100000 || raw.iter > 5000000) return null;
    if (typeof raw.salt !== 'string' || !VAULT_SALT_RE.test(raw.salt)) return null;
    if (typeof raw.iv !== 'string' || !VAULT_IV_RE.test(raw.iv)) return null;
    if (!isB64(raw.data, maxChars) || raw.data.length < VAULT_DATA_MIN) return null;
    return { v: 1, kdf: raw.kdf, iter: raw.iter, salt: raw.salt, iv: raw.iv, data: raw.data };
  }

  const VAULT_HEAD_CHARS = 256;
  const VAULT_HEAD_RE = /^\{\s{0,32}"app"\s{0,32}:\s{0,32}"cyberpad-vault"/;

  /**
   * True when a text starts the way an envelope does: `{"app":"cyberpad-vault"`, after an optional byte-order mark
   * and white space. Only the first 256 characters are looked at. This is how a text that no longer parses (cut
   * short, with something appended, with a byte-order mark) is still known to have been an envelope. A plain
   * state starts with `{"v":`, so a note that merely holds the word can never match.
   */
  function startsLikeVault(text) {
    if (typeof text !== 'string') return false;
    const head = text.slice(0, VAULT_HEAD_CHARS);
    let i = 0;
    while (i < head.length && (head[i] === '\uFEFF' || head[i] === ' ' || head[i] === '\t' || head[i] === '\n' || head[i] === '\r')) i++;
    return VAULT_HEAD_RE.test(head.slice(i, i + 96));
  }

  /**
   * The one answer to "does this stored text claim to be a vault": it starts like an envelope (whether or not it
   * still parses), or it parses to an object that claims it (the marker anywhere among its own fields, or envelope
   * fields without a notes list). Such a text is never notes, is never replaced unasked, and marks a tab as out of
   * step. Whether it is a valid envelope that can be unlocked is parseVaultEnvelope's job.
   */
  function claimsVaultText(text) {
    if (typeof text !== 'string') return false;
    if (startsLikeVault(text)) return true;
    // A serialized plain state has its notes list and, unless a note holds the word, not the marker: not parsed again.
    if (text.includes('"notes"') && !text.includes(VAULT_APP)) return false;
    return isVaultEnvelope(text);
  }

  /** True when the stored text parses to something that says it is a vault envelope (valid or not). See claimsVaultText for texts that do not parse. */
  function isVaultEnvelope(text) {
    if (typeof text !== 'string') return false;
    try { return claimsVault(JSON.parse(text)); } catch (err) {
      if (err instanceof SyntaxError) return false;
      throw err;
    }
  }

  /** The validated envelope in a stored text, or null when the text is anything else, damaged or too large. */
  function parseVaultEnvelope(text) {
    const copy = readCopy(text);
    return copy.kind === 'vault' ? copy.envelope : null;
  }

  const TOO_LARGE_TO_SEAL = 'Your notes are too large to store encrypted.';

  function tooLargeToSeal() {
    const err = new StoreError(TOO_LARGE_TO_SEAL);
    err.reason = 'too-large';
    return err;
  }

  /**
   * The text to store for a state sealed by vault.seal(key, text, 'state'). Throws StoreError when the envelope is
   * not valid, and one with reason 'too-large' when the whole text would be over the limit: a text that could be
   * written but never read back is not produced.
   */
  function makeVaultEnvelope(envelope, maxChars = LIMITS.vaultChars) {
    if (isObj(envelope) && typeof envelope.data === 'string' && envelope.data.length > maxChars) throw tooLargeToSeal();
    const e = isObj(envelope) ? validateVaultEnvelope({ ...envelope, app: VAULT_APP }, maxChars) : null;
    if (!e) throw new StoreError('The notes could not be encrypted.');
    const text = JSON.stringify({ app: VAULT_APP, v: e.v, kdf: e.kdf, iter: e.iter, salt: e.salt, iv: e.iv, data: e.data });
    if (text.length > maxChars) throw tooLargeToSeal();
    return text;
  }

  // Everything of an envelope's text except `data`, with the longest iteration count.
  const VAULT_OVERHEAD = JSON.stringify({ app: VAULT_APP, v: 1, kdf: 'PBKDF2-SHA256', iter: 5000000, salt: 'A'.repeat(24), iv: 'A'.repeat(16), data: '' }).length;

  /** The most characters the stored text of a sealed state can have, for a state of `utf8Bytes` bytes (AES-GCM adds a 16-byte tag, Base64 a third). */
  function sealedChars(utf8Bytes) {
    if (!Number.isSafeInteger(utf8Bytes) || utf8Bytes < 0) return Infinity;
    return VAULT_OVERHEAD + 4 * Math.ceil((utf8Bytes + 16) / 3);
  }

  /** The most UTF-8 bytes a state can have and still be stored sealed within `maxChars`. */
  function maxSealedBytes(maxChars = LIMITS.vaultChars) {
    if (!Number.isFinite(maxChars)) return Infinity;
    return Math.max(0, 3 * Math.floor((maxChars - VAULT_OVERHEAD) / 4) - 16);
  }

  /** True when a state of that many UTF-8 bytes can be stored sealed within the limit. */
  function fitsSealed(utf8Bytes, maxChars = LIMITS.vaultChars) {
    return sealedChars(utf8Bytes) <= maxChars;
  }

  /**
   * What one stored copy is: { kind: 'state', state }, { kind: 'vault', envelope }, { kind: 'unreadable' } (damaged,
   * '' or 'null', or a text that claims to be a vault and fails validation) or { kind: 'none' } (not a string).
   */
  function readCopy(text, now) {
    if (typeof text !== 'string') return { kind: 'none' };
    let raw;
    // A text that starts like an envelope but does not parse (cut short, something appended, a byte-order mark)
    // still claims to be one: the caller must not let a plain copy take its place unasked.
    const damaged = () => (startsLikeVault(text) ? { kind: 'unreadable', claimsVault: true } : { kind: 'unreadable' });
    try { raw = JSON.parse(text); } catch (err) {
      if (err instanceof SyntaxError) return damaged();
      throw err;
    }
    if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return damaged();
    if (claimsVault(raw)) {
      const envelope = text.length <= LIMITS.vaultChars ? validateVaultEnvelope(raw) : null;
      return envelope ? { kind: 'vault', envelope } : { kind: 'unreadable', claimsVault: true };
    }
    const state = validateState(raw, now);
    return state.error ? { kind: 'unreadable' } : { kind: 'state', state };
  }

  /** Parses one stored copy as notes; null when it is missing, damaged or a vault envelope. '' and 'null' count as damaged. */
  function usableCopy(text, now) {
    const copy = readCopy(text, now);
    return copy.kind === 'state' ? copy.state : null;
  }

  /**
   * Chooses between the main and the backup copy when either may be a vault envelope.
   *   { kind: 'vault', main, backup, unreadable }: `main` and `backup` are validated envelopes or null. Nothing is
   *     decrypted here; the caller tries main first, then backup. A plain backup next to an encrypted main copy is
   *     ignored: it is never opened in place of a copy that asks for a passphrase.
   *   { kind: 'state', state, source, unreadable, downgraded }: as pickState. `downgraded` is true when the main
   *     copy says it is a vault envelope but is not a valid one, so the copy chosen instead (a plain backup, or
   *     nothing) would open without the passphrase. The caller must ask before it saves or sets anything aside.
   * `unreadable` is true when a copy that exists is neither notes nor a valid envelope.
   */
  function pickStored(main, backup, now = Date.now()) {
    const m = readCopy(main, now);
    const b = readCopy(backup, now);
    const bad = (copy, text) => text !== null && copy.kind !== 'state' && copy.kind !== 'vault';
    if (m.kind === 'vault') {
      return { kind: 'vault', main: m.envelope, backup: b.kind === 'vault' ? b.envelope : null, unreadable: bad(b, backup) };
    }
    if (m.kind === 'state') return { kind: 'state', state: m.state, source: 'main', unreadable: bad(b, backup), downgraded: false };
    if (b.kind === 'vault') return { kind: 'vault', main: null, backup: b.envelope, unreadable: main !== null };
    const downgraded = m.claimsVault === true;
    if (b.kind === 'state') return { kind: 'state', state: b.state, source: 'backup', unreadable: main !== null, downgraded };
    return { kind: 'state', state: emptyState(), source: 'none', unreadable: main !== null || backup !== null, downgraded };
  }

  /** Chooses the main copy, else the backup, else an empty state. A vault envelope counts as unreadable here: see pickStored. */
  function pickState(main, backup, now = Date.now()) {
    const fromMain = usableCopy(main, now);
    const fromBackup = fromMain ? null : usableCopy(backup, now);
    const unreadable = (main !== null && !fromMain) || (backup !== null && !usableCopy(backup, now));
    if (fromMain) return { state: fromMain, source: 'main', unreadable };
    if (fromBackup) return { state: fromBackup, source: 'backup', unreadable };
    return { state: emptyState(), source: 'none', unreadable };
  }

  /**
   * The text of a state. `trash` (the bin) and `templates` are written only when they hold something, so a state
   * without them is unchanged.
   */
  function serialize({ notes, settings, activeId, trash, templates }) {
    const out = { v: SCHEMA, activeId, settings, notes: notes.map(storedNote) };
    if (Array.isArray(trash) && trash.length) {
      out.trash = capTrash(trash).map(storedTrashEntry); // never more than the limit, whatever the caller holds
    }
    const kept = tpl.validateTemplates(templates); // only valid ones, never more than the limit
    if (kept.length) out.templates = kept;
    return JSON.stringify(out);
  }

  function createNote(body = '', now = Date.now(), id = newId()) {
    return { id, body, cipher: null, pinned: false, created: now, updated: now, history: [], file: null, folder: '', lang: '' };
  }

  /**
   * Record `prevBody` as a snapshot if it differs from the last one and the
   * interval has passed (or `force`). Returns a new bounded array.
   */
  function addSnapshot(history, prevBody, now, force = false) {
    if (typeof prevBody !== 'string' || !prevBody.trim()) return history;
    const last = history[history.length - 1];
    if (last && last.body === prevBody) return history;
    if (!force && last && now - last.t < LIMITS.historyIntervalMs) return history;
    return [...history, { t: now, body: prevBody }].slice(-LIMITS.history);
  }

  /** `templates` (the user's templates) join the backup only when there are some: a backup without them is unchanged. */
  function makeBackup(notes, now = Date.now(), templates = null) {
    const kept = tpl.validateTemplates(templates);
    return JSON.stringify({
      app: BACKUP_APP,
      v: SCHEMA,
      exported: now,
      notes: notes.map((n) => {
        const imgs = storedImages(n);
        const out = {
          id: n.id, body: n.cipher ? '' : n.body, cipher: n.cipher, pinned: n.pinned,
          created: n.created, updated: n.updated, history: n.cipher ? [] : n.history,
          folder: n.folder || '',
          lang: cleanLang(n.lang),
          file: null, // a link to a file on this computer never travels in a backup
        };
        if (imgs.length) out.images = imgs; // as in the stored state: an encrypted note's images are ciphertext
        if (imgs.length && n.cipher && n.imagesPending === true) out.imagesPending = true;
        return out;
      }),
      ...(kept.length ? { templates: kept } : {}),
    }, null, 2);
  }

  /**
   * `stats`, when given, gets `dropped`: how many images of the backup's notes were not valid or over the limits,
   * and `templates`: the backup's templates, validated (an empty list when it has none).
   */
  function parseBackup(text, now = Date.now(), stats = null) {
    let raw;
    try { raw = JSON.parse(text); } catch (err) {
      if (err instanceof SyntaxError) throw new StoreError('not-backup');
      throw err;
    }
    const appOk = raw && (raw.app === BACKUP_APP || LEGACY_BACKUP_APPS.includes(raw.app));
    if (!isObj(raw) || !appOk || raw.v !== SCHEMA || !Array.isArray(raw.notes)) {
      throw new StoreError('not-backup');
    }
    const count = { dropped: 0 };
    const notes = validateNotes(raw.notes, now, count).map((n) => ({ ...n, file: null }));
    count.dropped += capImages(notes, []); // a backup on its own never holds more images than the total limit
    if (isObj(stats)) {
      stats.dropped = count.dropped;
      stats.templates = hasOwn(raw, 'templates') ? tpl.validateTemplates(raw.templates) : [];
    }
    return notes;
  }

  const ENCRYPTED_BACKUP_KIND = 'encrypted-backup';

  /** Wraps a vault envelope (sealed with purpose 'backup') as a backup file. */
  function makeEncryptedBackup(envelope, now = Date.now()) {
    const cipher = validateEnvelope(envelope, LIMITS.backupBytes);
    if (!cipher) throw new StoreError('The encrypted backup could not be created.');
    return JSON.stringify({ app: BACKUP_APP, kind: ENCRYPTED_BACKUP_KIND, v: SCHEMA, exported: now, cipher }, null, 2);
  }

  /**
   * Returns the validated envelope of an encrypted backup file, or throws
   * StoreError('not-encrypted-backup') when the text is something else.
   */
  function parseEncryptedBackup(text) {
    let raw;
    try { raw = JSON.parse(text); } catch (err) {
      if (err instanceof SyntaxError) throw new StoreError('not-encrypted-backup');
      throw err;
    }
    if (!isObj(raw) || raw.app !== BACKUP_APP || raw.kind !== ENCRYPTED_BACKUP_KIND) throw new StoreError('not-encrypted-backup');
    const cipher = raw.v === SCHEMA ? validateEnvelope(raw.cipher, LIMITS.backupBytes) : null;
    if (!cipher) throw new StoreError('This encrypted backup is damaged or uses an unsupported format.');
    return cipher;
  }

  /** The folders in use (all levels) with note counts including subfolders: sorted segment-by-segment, ignoring case. */
  function folderList(notes) {
    return folders.folderList(notes);
  }

  /** Merge imported notes, giving fresh ids to any that collide. */
  function mergeNotes(existing, incoming) {
    const ids = new Set(existing.map((n) => n.id));
    const room = Math.max(0, LIMITS.notes - existing.length);
    // Folders in use (counting every level), existing notes first: an imported note may not bring the total past LIMITS.folders.
    const folderSet = folders.allFolderPaths(existing);
    const added = incoming.slice(0, room).map((raw) => {
      const n = { ...raw, file: null }; // an imported note is never linked to a file
      if (n.folder) {
        if (!folders.isValidPath(n.folder)) {
          n.folder = '';
        } else {
          const extra = folders.ancestors(n.folder).filter((p) => !folderSet.has(p));
          if (folderSet.size + extra.length > LIMITS.folders) n.folder = '';
          else for (const p of extra) folderSet.add(p);
        }
      }
      if (!ids.has(n.id)) { ids.add(n.id); return n; }
      const copy = { ...n, id: newId() };
      ids.add(copy.id);
      return copy;
    });
    return { notes: [...existing, ...added], added: added.length, skipped: incoming.length - added.length };
  }

  /**
   * The notes of a backup that are not here yet, and how many are: { fresh, known }. A note is known when one that is
   * here has its id or its creation time and holds everything it holds: the same text (or the same ciphertext), its
   * earlier versions and its pictures, by id. Folder, pin and script language are not compared: they are how the user
   * arranges a note now. Only the notes that were here before count, so two equal notes of one backup both come in.
   */
  function splitKnown(existing, incoming) {
    const textOf = (n) => (n.cipher ? n.cipher.data : n.body);
    const byText = new Map();
    for (const n of existing) {
      const list = byText.get(textOf(n));
      if (list) list.push(n); else byText.set(textOf(n), [n]);
    }
    const holds = (held, n) => {
      if (held.id !== n.id && held.created !== n.created) return false;
      if (Boolean(held.cipher) !== Boolean(n.cipher)) return false;
      if (n.cipher && ['iter', 'salt', 'iv', 'data'].some((k) => held.cipher[k] !== n.cipher[k])) return false;
      const bodies = new Set(held.history.map((v) => v.body).concat(held.body));
      if (!n.history.every((v) => bodies.has(v.body))) return false;
      const pictures = new Set((held.images || []).map((e) => e.id));
      return (n.images || []).every((e) => pictures.has(e.id));
    };
    const fresh = incoming.filter((n) => !(byText.get(textOf(n)) || []).some((held) => holds(held, n)));
    return { fresh, known: incoming.length - fresh.length };
  }

  /** Check a file name and size before reading it. Returns the extension. */
  function checkImportFile(name, size) {
    if (typeof name !== 'string' || name.length === 0 || name.length > 255) throw new StoreError('That file name is not supported.');
    const parts = name.toLowerCase().split('.');
    if (parts.length < 2) throw new StoreError('CyberPad cannot import that file type.');
    const ext = parts.pop();
    if (!IMPORT_EXTENSIONS.includes(ext)) throw new StoreError('CyberPad cannot import that file type.');
    if (parts.slice(1).some((p) => RISKY_INNER_EXTENSIONS.has(p))) throw new StoreError('That file has a suspicious double extension and was not imported.');
    checkSize(size, ext === 'json' ? LIMITS.backupBytes : ext === 'xml' ? LIMITS.scanBytes : LIMITS.importBytes);
    return ext;
  }

  function checkSize(size, max) {
    if (!Number.isSafeInteger(size) || size < 0 || size > max) {
      throw new StoreError(`That file is too large. The limit is ${Math.round(max / 1024 / 1024)} MB.`);
    }
  }

  /** The limit of a file that becomes a note as it is: for an .xml file that turned out not to be an Nmap scan. */
  function checkTextSize(size) { checkSize(size, LIMITS.importBytes); }

  /** Decode file bytes as strict UTF-8 text; reject binary content. */
  function decodeImportBytes(buffer) {
    let text;
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(buffer);
    } catch (err) {
      if (err instanceof TypeError) throw new StoreError('That file is not UTF-8 text.');
      throw err;
    }
    if (text.includes('\u0000')) throw new StoreError('That file looks binary, not text.');
    return text.replace(/^﻿/, '').replace(/\r\n?/g, '\n');
  }

  return {
    STORAGE_KEY, LEGACY_STORAGE_KEYS, FILE_FORMATS, FILE_TYPES, IMPORT_EXTENSIONS, fileTypeOf, extensionsFor, defaultExtFor, SCHEMA, LIMITS, THEMES, SCREEN_THEMES, LANGS, LINE_NUMBERS, resolveTheme, CUSTOM_THEME, validCustomTheme, VIEWS, AUTOLOCK, REPORT_LANGUAGES, DEFAULT_SETTINGS, StoreError,
    validPreviewFont,
    newId, cleanFolder, folderList, validateEnvelope, validateImages, validateNote, validateNotes, validateSettings, validateState, parseStored, pickState, serialize, createNote, addSnapshot,
    VAULT_APP, MASTER_MIN_PASSPHRASE, sealedChars, fitsSealed, claimsVaultText, isVaultEnvelope, validateVaultEnvelope, parseVaultEnvelope, makeVaultEnvelope, pickStored,
    validateTrash, addToTrash, capTrash, trashDaysLeft, clockLooksWrong, purgeStep, fitTrash, maxSealedBytes, planRoom, settleRoom, HISTORY_WHEN_FULL,
    TEXT_WIDTH_MIN, TEXT_WIDTH_MAX, TEXT_WIDTH_DEFAULT, TEXT_WIDTH_FULL, TEXT_WIDTH_PRESETS, validTextWidth, clampTextWidth, nextTextWidth, textWidthLabel,
    SPLIT_RATIO_MIN, SPLIT_RATIO_MAX, SPLIT_RATIO_DEFAULT, validSplitRatio, clampSplitRatio, stepSplitRatio,
    makeBackup, parseBackup, makeEncryptedBackup, parseEncryptedBackup, splitKnown, mergeNotes, checkImportFile, checkTextSize, decodeImportBytes,
  };
});
