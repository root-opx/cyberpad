/*
 * Data model, validation and (de)serialization.
 * Everything read back from storage or imported from a file is treated as
 * untrusted: it is rebuilt field-by-field from validated values.
 */
(function (root, factory) {
  'use strict';
  const mod = factory();
  if (typeof module === 'object' && module.exports) module.exports = mod;
  else (root.NP = root.NP || {}).store = mod;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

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
    backupBytes: 50 * 1024 * 1024,
    folderName: 40,
    folders: 100,
    vaultChars: 64 * 1024 * 1024, // the stored text of a vault envelope (the desktop's own limit for notes.json)
    trash: 200,                             // notes in the bin
    trashMs: 30 * 24 * 60 * 60 * 1000,      // how long a note stays in the bin
    trashFutureMs: 24 * 60 * 60 * 1000,     // how far in the future a "deleted at" time may be (a clock set back)
  });

  // The whole stored state under a master passphrase is one envelope with this `app` value.
  const VAULT_APP = 'cyberpad-vault';
  const VAULT_KEYS = Object.freeze(['app', 'v', 'kdf', 'iter', 'salt', 'iv', 'data']);
  const VAULT_SALT_RE = /^[A-Za-z0-9+/]{22}==$/; // 16 bytes
  const VAULT_IV_RE = /^[A-Za-z0-9+/]{16}$/;     // 12 bytes
  const VAULT_DATA_MIN = 24;                     // the 16-byte AES-GCM tag alone
  const MASTER_MIN_PASSPHRASE = 12;

  // THEMES: the values a setting can hold, in picker order. SCREEN_THEMES: what data-theme can hold ('system' never).
  const THEMES = Object.freeze(['system', 'light', 'dark', 'neon', 'amber', 'terminal']);
  const SCREEN_THEMES = Object.freeze(['light', 'dark', 'neon', 'amber', 'terminal']);
  const THEME_ALIASES = Object.freeze({ phosphor: 'terminal' }); // renamed themes
  // The theme to show for a setting. Unknown values give the default.
  function resolveTheme(setting, prefersDark) {
    if (setting === 'system') return prefersDark === true ? 'dark' : 'light';
    return typeof setting === 'string' && SCREEN_THEMES.includes(setting) ? setting : 'neon';
  }
  const VIEWS = Object.freeze(['edit', 'split', 'preview']);
  // Script-mode languages (same ids, same order as js/core/codeedit.js; a test checks it). '' is an ordinary Markdown note.
  const LANGS = Object.freeze(['bash', 'c', 'cpp', 'csharp', 'css', 'go', 'html', 'java', 'javascript', 'json', 'powershell', 'python', 'rust', 'sql', 'typescript', 'yaml',
    'batch', 'ruby', 'php', 'lua', 'perl', 'xml', 'ini', 'plain']);
  const LINE_NUMBERS = Object.freeze(['script', 'all', 'off']);
  const AUTOLOCK = Object.freeze([1, 5, 10, 30, 60]);
  // The languages the fixed text of a pentest report can be written in (same ids as js/core/pentest.js).
  const REPORT_LANGUAGES = Object.freeze(['en', 'it']);

  const DEFAULT_SETTINGS = Object.freeze({
    theme: 'neon',
    crt: true,
    sound: false,
    view: 'split',
    boot: true,
    sidebar: true,
    autoLockMinutes: 10,
    lockOnHide: true,
    clearClipboard: true,
    arrows: true,
    lineNumbers: 'script',
    syntaxColors: true,
    selectionToolbar: true,
    reportLanguage: 'en',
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

  // eslint-disable-next-line no-control-regex
  const BAD_FOLDER_RE = /[\p{Cc}/\\]/u; // every control character, C0 and C1
  const BLANK_LOOKING_RE = /[ㅤᅟᅠﾠ⠀]/g; // draw nothing, but are letters or symbols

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

  /** A folder name: trimmed, inner whitespace collapsed to one space; '' when anything is wrong with it. */
  function cleanFolder(value) {
    if (typeof value !== 'string' || value.length > LIMITS.folderName * 8 || BAD_FOLDER_RE.test(value)) return '';
    const name = value.trim().replace(/\s+/g, ' ');
    if (name.length > LIMITS.folderName) return '';
    if (/\p{Cf}/u.test(name)) return ''; // zero-width and direction-control characters can disguise a name
    return /[\p{L}\p{N}\p{P}\p{S}]/u.test(name.replace(BLANK_LOOKING_RE, '')) ? name : ''; // a name of invisible characters is no name
  }

  /** A language id from LANGS, else ''. Allow-list lookup: '__proto__' and the like never match. */
  function cleanLang(v) {
    return typeof v === 'string' && LANGS.includes(v) ? v : '';
  }

  function validateNote(n, now = Date.now()) {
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
    return {
      id: n.id,
      body: cipher ? '' : body,           // never keep plaintext next to ciphertext
      cipher,
      pinned: n.pinned === true,
      created,
      updated,
      history: cipher ? [] : validateHistory(n.history),
      file: validateFile(n.file, cipher !== null),
      folder: cleanFolder(n.folder),
      lang: cleanLang(n.lang),
    };
  }

  function validateNotes(list, now) {
    if (!Array.isArray(list)) return [];
    const seen = new Set();
    const links = new Set();
    const folders = new Set();
    const out = [];
    for (const raw of list.slice(0, LIMITS.notes)) {
      const n = validateNote(raw, now);
      if (!n || seen.has(n.id)) continue;
      seen.add(n.id);
      // One file, one note: only the first note holding a link id keeps it.
      if (n.file) {
        if (links.has(n.file.linkId)) n.file = null;
        else links.add(n.file.linkId);
      }
      // At most LIMITS.folders distinct folder names; a note with a further name goes to the top level.
      if (n.folder && !folders.has(n.folder)) {
        if (folders.size >= LIMITS.folders) n.folder = '';
        else folders.add(n.folder);
      }
      out.push(n);
    }
    return out;
  }

  const hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

  /** True for a "deleted at" time the bin keeps at `now`: not older than 30 days, not more than a day ahead. */
  function trashTimeOk(at, now) {
    return isTime(at) && at <= now + LIMITS.trashFutureMs && now - at <= LIMITS.trashMs;
  }

  const oldestFirst = (trash) => [...trash].sort((a, b) => a.deletedAt - b.deletedAt);

  /**
   * The bin: a list of exactly { note, deletedAt }, oldest first. `note` passes validateNote like a stored note and
   * never carries a file link; `deletedAt` passes trashTimeOk. An entry with anything wrong is dropped, never
   * repaired; so is a second entry with the same note id. At most LIMITS.trash entries, the newest ones.
   */
  function validateTrash(list, now = Date.now()) {
    if (!Array.isArray(list)) return [];
    const seen = new Set();
    const out = [];
    for (const raw of list.slice(0, LIMITS.trash * 5)) {
      if (!isObj(raw) || !hasOwn(raw, 'note') || !hasOwn(raw, 'deletedAt')) continue;
      if (!trashTimeOk(raw.deletedAt, now)) continue;
      const note = validateNote(raw.note, now);
      if (!note || seen.has(note.id)) continue;
      seen.add(note.id);
      note.file = null; // the link to a file is dropped when a note goes to the bin
      out.push({ note, deletedAt: raw.deletedAt });
    }
    return oldestFirst(out).slice(-LIMITS.trash);
  }

  /** A note as it is stored. An encrypted note never carries plain text or history. */
  function storedNote(n) {
    return {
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
  }

  /**
   * The bin with `note` added as deleted at `now`: a new list, oldest first. The bin holds a copy of the note as it
   * is stored (an encrypted note: ciphertext only), without its file link. An entry with the same id is replaced.
   * When the bin is full the oldest entries go.
   */
  function addToTrash(trash, note, now = Date.now()) {
    const rest = (Array.isArray(trash) ? trash : []).filter((e) => e.note.id !== note.id);
    const copy = { ...storedNote(note), file: null };
    copy.history = copy.history.map((s) => ({ t: s.t, body: s.body }));
    return oldestFirst([...rest, { note: copy, deletedAt: now }]).slice(-LIMITS.trash);
  }

  /** The bin without the entries whose time is up at `now` (or is not a time the bin keeps): a new list, oldest first. */
  function purgeTrash(trash, now = Date.now()) {
    if (!Array.isArray(trash)) return [];
    return oldestFirst(trash.filter((e) => trashTimeOk(e.deletedAt, now)));
  }

  /** The characters one bin entry takes in the stored text (its JSON and a comma). */
  const trashEntryChars = (e) => JSON.stringify({ note: storedNote(e.note), deletedAt: e.deletedAt }).length + 1;

  /**
   * The saved state is `excessChars` too long: the bin without its oldest entries, as many as it takes to make up
   * for that (all of them when the bin is not large enough). A new list, oldest first.
   */
  function trimTrashToFit(trash, excessChars) {
    const list = oldestFirst(Array.isArray(trash) ? trash : []);
    if (!(excessChars > 0)) return list;
    let freed = 0;
    let drop = 0;
    while (drop < list.length && freed < excessChars) { freed += trashEntryChars(list[drop]); drop++; }
    return list.slice(drop);
  }

  /**
   * Storage is full: what to give up before one more try. While the bin holds anything, its oldest half (at least
   * one entry) goes and no history is touched. Only with an empty bin are older versions trimmed (`trimHistory`,
   * to HISTORY_WHEN_FULL per note: the caller does that on its own notes).
   */
  function makeRoom(trash) {
    const list = oldestFirst(Array.isArray(trash) ? trash : []);
    if (!list.length) return { trash: list, dropped: 0, trimHistory: true };
    const dropped = Math.ceil(list.length / 2);
    return { trash: list.slice(dropped), dropped, trimHistory: false };
  }
  const HISTORY_WHEN_FULL = 3;

  /** A fresh copy of the defaults: the collapsedFolders array is never shared between callers. */
  function defaultSettings() {
    return { ...DEFAULT_SETTINGS, flagPrefixes: [...DEFAULT_SETTINGS.flagPrefixes], collapsedFolders: [] };
  }

  function validateCollapsed(v) {
    if (!Array.isArray(v)) return [];
    const out = new Set();
    for (const x of v.slice(0, LIMITS.folders * 4)) {
      if (typeof x === 'string' && cleanFolder(x) === x) out.add(x);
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
    return {
      theme: THEMES.includes(theme) ? theme : d.theme,
      crt: bool(s.crt, d.crt),
      sound: bool(s.sound, d.sound),
      view: VIEWS.includes(s.view) ? s.view : d.view,
      boot: bool(s.boot, d.boot),
      sidebar: bool(s.sidebar, d.sidebar),
      autoLockMinutes: AUTOLOCK.includes(s.autoLockMinutes) ? s.autoLockMinutes : d.autoLockMinutes,
      lockOnHide: bool(s.lockOnHide, d.lockOnHide),
      clearClipboard: bool(s.clearClipboard, d.clearClipboard),
      arrows: bool(s.arrows, d.arrows),
      lineNumbers: LINE_NUMBERS.includes(s.lineNumbers) ? s.lineNumbers : d.lineNumbers,
      syntaxColors: bool(s.syntaxColors, d.syntaxColors),
      selectionToolbar: bool(s.selectionToolbar, d.selectionToolbar),
      reportLanguage: REPORT_LANGUAGES.includes(s.reportLanguage) ? s.reportLanguage : d.reportLanguage,
      flagPrefixes: validateFlagPrefixes(s.flagPrefixes),
      collapsedFolders: validateCollapsed(s.collapsedFolders),
    };
  }

  function emptyState() {
    return { notes: [], trash: [], trashStale: false, settings: defaultSettings(), activeId: null, error: null };
  }

  function validateState(raw, now = Date.now()) {
    // A vault envelope also carries v: 1. It is never read as (empty) notes.
    if (claimsVault(raw)) return { ...emptyState(), error: 'vault' };
    if (!isObj(raw) || raw.v !== SCHEMA) return { ...emptyState(), error: raw == null ? null : 'unsupported' };
    const hasTrash = hasOwn(raw, 'trash');
    const trash = hasTrash ? validateTrash(raw.trash, now) : [];
    return {
      notes: validateNotes(raw.notes, now),
      trash,
      // The stored list held something the bin does not keep (expired or not valid): the caller saves again to remove it.
      trashStale: hasTrash && (!Array.isArray(raw.trash) || raw.trash.length !== trash.length),
      settings: validateSettings(raw.settings),
      activeId: isId(raw.activeId) ? raw.activeId : null,
      error: null,
    };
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

  /** The text of a state. `trash` (the bin) is written only when it holds something, so a state without one is unchanged. */
  function serialize({ notes, settings, activeId, trash }) {
    const out = { v: SCHEMA, activeId, settings, notes: notes.map(storedNote) };
    if (Array.isArray(trash) && trash.length) {
      out.trash = trash.slice(-LIMITS.trash).map((e) => ({ note: { ...storedNote(e.note), file: null }, deletedAt: e.deletedAt }));
    }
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

  function makeBackup(notes, now = Date.now()) {
    return JSON.stringify({
      app: BACKUP_APP,
      v: SCHEMA,
      exported: now,
      notes: notes.map((n) => ({
        id: n.id, body: n.cipher ? '' : n.body, cipher: n.cipher, pinned: n.pinned,
        created: n.created, updated: n.updated, history: n.cipher ? [] : n.history,
        folder: n.folder || '',
        lang: cleanLang(n.lang),
        file: null, // a link to a file on this computer never travels in a backup
      })),
    }, null, 2);
  }

  function parseBackup(text, now = Date.now()) {
    let raw;
    try { raw = JSON.parse(text); } catch (err) {
      if (err instanceof SyntaxError) throw new StoreError('not-backup');
      throw err;
    }
    const appOk = raw && (raw.app === BACKUP_APP || LEGACY_BACKUP_APPS.includes(raw.app));
    if (!isObj(raw) || !appOk || raw.v !== SCHEMA || !Array.isArray(raw.notes)) {
      throw new StoreError('not-backup');
    }
    return validateNotes(raw.notes, now).map((n) => ({ ...n, file: null }));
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

  /** The folders in use with their note counts: sorted by name (case-insensitive), ties by plain order. */
  function folderList(notes) {
    const counts = new Map();
    for (const n of notes) {
      if (n && typeof n.folder === 'string' && n.folder) counts.set(n.folder, (counts.get(n.folder) || 0) + 1);
    }
    return [...counts].map(([name, count]) => ({ name, count }))
      .sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }) || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  }

  /** Merge imported notes, giving fresh ids to any that collide. */
  function mergeNotes(existing, incoming) {
    const ids = new Set(existing.map((n) => n.id));
    const room = Math.max(0, LIMITS.notes - existing.length);
    // Folders in use, existing notes first: an imported note may not bring the total past LIMITS.folders.
    const folders = new Set(existing.map((n) => n.folder).filter(Boolean));
    const added = incoming.slice(0, room).map((raw) => {
      const n = { ...raw, file: null }; // an imported note is never linked to a file
      if (n.folder && !folders.has(n.folder)) {
        if (folders.size >= LIMITS.folders) n.folder = '';
        else folders.add(n.folder);
      }
      if (!ids.has(n.id)) { ids.add(n.id); return n; }
      const copy = { ...n, id: newId() };
      ids.add(copy.id);
      return copy;
    });
    return { notes: [...existing, ...added], added: added.length, skipped: incoming.length - added.length };
  }

  /** Check a file name and size before reading it. Returns the extension. */
  function checkImportFile(name, size) {
    if (typeof name !== 'string' || name.length === 0 || name.length > 255) throw new StoreError('That file name is not supported.');
    const parts = name.toLowerCase().split('.');
    if (parts.length < 2) throw new StoreError('CyberPad cannot import that file type.');
    const ext = parts.pop();
    if (!IMPORT_EXTENSIONS.includes(ext)) throw new StoreError('CyberPad cannot import that file type.');
    if (parts.slice(1).some((p) => RISKY_INNER_EXTENSIONS.has(p))) throw new StoreError('That file has a suspicious double extension and was not imported.');
    const max = ext === 'json' ? LIMITS.backupBytes : LIMITS.importBytes;
    if (!Number.isSafeInteger(size) || size < 0 || size > max) {
      throw new StoreError(`That file is too large. The limit is ${Math.round(max / 1024 / 1024)} MB.`);
    }
    return ext;
  }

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
    STORAGE_KEY, LEGACY_STORAGE_KEYS, FILE_FORMATS, FILE_TYPES, IMPORT_EXTENSIONS, fileTypeOf, extensionsFor, defaultExtFor, SCHEMA, LIMITS, THEMES, SCREEN_THEMES, LANGS, LINE_NUMBERS, resolveTheme, VIEWS, AUTOLOCK, REPORT_LANGUAGES, DEFAULT_SETTINGS, StoreError,
    newId, cleanFolder, folderList, validateEnvelope, validateNote, validateNotes, validateSettings, validateState, parseStored, pickState, serialize, createNote, addSnapshot,
    VAULT_APP, MASTER_MIN_PASSPHRASE, sealedChars, fitsSealed, claimsVaultText, isVaultEnvelope, validateVaultEnvelope, parseVaultEnvelope, makeVaultEnvelope, pickStored,
    validateTrash, addToTrash, purgeTrash, trimTrashToFit, makeRoom, HISTORY_WHEN_FULL,
    makeBackup, parseBackup, makeEncryptedBackup, parseEncryptedBackup, mergeNotes, checkImportFile, decodeImportBytes,
  };
});
