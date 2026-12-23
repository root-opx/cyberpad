/* CyberPad application controller. */
(function () {
  'use strict';

  const { calc, markdown, text: T, codeedit, vault, store, secops, cvss, netcalc, dom, caret, sound, renderMarkdown } = window.NP;
  const { h } = dom;
  const { workspace, workspaceUI, directory, directoryUI, printUI } = window.NP;
  const highlight = window.NP.highlight;
  const ctf = window.NP.ctf;
  const pentest = window.NP.pentest;
  const master = window.NP.master;
  const about = window.NP.about;
  const templates = window.NP.templates;
  const themeCore = window.NP.theme;
  const folders = window.NP.folders;
  const nav = window.NP.nav;
  const tables = window.NP.tables;
  const finder = window.NP.find;
  const diff = window.NP.diff;
  const diffview = window.NP.diffview;
  const { PlatformError } = window.NP.platformFactory;
  const platform = window.NP.platformFactory.createPlatform(window);
  const $ = (id) => document.getElementById(id);

  const els = {
    app: $('app'), sidebar: $('sidebar'), scrim: $('scrim'), workspace: $('workspace'),
    editor: $('editor'), editorPane: document.querySelector('.pane-editor'), preview: $('preview'), previewPane: document.querySelector('.pane-preview'), backlinks: $('backlinks'),
    lockscreen: $('lockscreen'), unlockForm: $('unlock-form'), unlockPass: $('unlock-pass'), unlockError: $('unlock-error'), unlockBtn: $('unlock-btn'),
    search: $('search'), noteList: $('note-list'), tagList: $('tag-list'), filterRow: $('filter-row'), filterLabel: $('filter-label'),
    btnClearFilter: $('btn-clear-filter'), btnNew: $('btn-new'), btnSidebar: $('btn-sidebar'),
    btnPalette: $('btn-palette'),
    findbar: $('findbar'), findInput: $('find-input'), replaceInput: $('replace-input'), findCase: $('find-case'),
    findRegex: $('find-regex'), findCount: $('find-count'),
    stSave: $('st-save'), stSaveText: $('st-save-text'), stPos: $('st-pos'), stWords: $('st-words'), stLang: $('st-lang'), stSel: $('st-sel'),
    stLock: $('st-lock'), stTimer: $('st-timer'), stClock: $('st-clock'),
    slash: $('slash'), wikiMenu: $('wiki-menu'), seltools: $('seltools'), statusbar: $('statusbar'), palette: $('palette'), paletteInput: $('palette-input'), paletteList: $('palette-list'),
    paletteSections: $('palette-sections'), paletteStatus: $('palette-status'), paletteFoot: $('palette-foot'),
    modal: $('modal'), toasts: $('toasts'), boot: $('boot'), bootLog: $('boot-log'), dropzone: $('dropzone'),
    fileInput: $('file-input'), hashFileInput: $('hash-file-input'), wordmark: document.querySelector('.wordmark-text'),
    secretAlert: $('secret-alert'), secretAlertText: $('secret-alert-text'),
    gutter: $('gutter'), gutterMirror: $('gutter-mirror'), hl: $('hl'),
    ruler: $('ruler'), rulerHandle: $('ruler-handle'), rulerProbe: $('ruler-probe'),
    divider: $('divider'), panes: document.querySelector('.panes'),
    stVault: $('st-vault'), stVersion: $('st-version'), masterVersion: $('master-version'),
    masterLock: $('master-lock'), masterForm: $('master-form'), masterPass: $('master-pass'), masterField: $('master-field'),
    masterIntro: $('master-intro'), masterNotice: $('master-notice'), masterError: $('master-error'),
    masterUnlock: $('master-unlock'), masterRetry: $('master-retry'), masterHint: $('master-hint'),
    refPane: $('ref-pane'), refTitle: $('ref-title'), refScroll: $('ref-scroll'), refBody: $('ref-body'),
    refSource: $('ref-source'), refSwap: $('ref-swap'), refChange: $('ref-change'), refClose: $('ref-close'),
  };

  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const narrow = window.matchMedia('(max-width: 760px)');
  // Absent in some environments: System then behaves as Light.
  const darkScheme = typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  const IS_MAC = /\bMac\b/i.test(navigator.platform || navigator.userAgent || '');

  // This page's version, from the `?v=` tag on its own script address (three numbers, or null: shown as unknown).
  // It is not part of the state: it shows on the unlock screen too.
  const APP_VERSION = about.versionFromSrc(document.currentScript ? document.currentScript.getAttribute('src') : null);

  const THEME_NAMES = { system: 'System', light: 'Light', dark: 'Dark', neon: 'Neon', amber: 'Amber', terminal: 'Terminal green', custom: 'Custom' };

  const WELCOME = [
    '# Welcome to CyberPad',
    '',
    'A notepad that lives in this browser. Everything saves automatically, on this device only.',
    '',
    '## Try these',
    '- [ ] Type / at the start of a word for quick inserts, like /date or /table',
    '- [ ] Put the cursor after a sum ending in = and press Tab: 1280 * 0.15 =',
    '- [ ] Press Ctrl+Enter on any line to turn it into a task, then tick it in the preview',
    '- [ ] Open the command palette with Ctrl+K and type "sort" or "json"',
    '- [ ] Select some numbers and look at the status bar: 12.5 7 30',
    '- [ ] Link notes with double brackets: [[Ideas]]',
    '- [ ] Tag notes with hashtags, then filter by tag in the sidebar',
    '',
    '## Keep secrets secret',
    'Open the palette and run **Encrypt note**. The note is sealed with AES-256-GCM using a key derived from your passphrase, and only the encrypted copy is ever saved.',
    '',
    '## Shortcuts',
    '| Keys | Does |',
    '| --- | --- |',
    '| Ctrl+K | Command palette |',
    '| Alt+N | New note |',
    '| Alt+T | Today\'s log |',
    '| Ctrl+E | Switch Write / Split / Read |',
    '| Ctrl+F | Find and replace |',
    '| Ctrl+B | Show or hide the note list |',
    '| Alt+Z | Zen mode |',
    '| Alt+L | Lock encrypted notes |',
    '| F1 | All shortcuts |',
    '',
    '#welcome',
  ].join('\n');

  const MIGRATION_LINE = 'Moving from the browser version? Export a backup there (Command palette → Export backup of all notes), then import it here.';
  const welcomeText = () => (platform.isDesktop
    ? WELCOME
      .replace('A notepad that lives in this browser.', 'A notepad that lives on this computer.')
      .replace(/\n#welcome$/, `\n${MIGRATION_LINE}\n\n#welcome`)
    : WELCOME);
  const where = () => (platform.isDesktop ? 'on this computer' : 'in this browser');

  const S = {
    notes: [],
    settings: store.validateSettings(null), // fresh defaults, with their own collapsedFolders array
    activeId: null,
    hostTheme: null,
    query: '',
    tag: null,
    keys: new Map(),        // note id -> { key: non-extractable CryptoKey, salt, iterations }
    plain: new Map(),       // note id -> decrypted text, memory only, never persisted
    imgPlain: new Map(),    // note id -> Map(image id -> decrypted { id, mime, w, h, data }), memory only; dropped wherever `plain` is
    meta: new Map(),        // note id -> cached derived data
    sealTimers: new Map(),
    sealing: new Map(),
    saveTimer: 0,
    changeSeq: 0,           // bumped on every change that needs saving
    savedSeq: 0,            // changeSeq covered by the last successful save
    sealFailed: new Set(),  // note ids whose latest edits could not be encrypted, so they are not in any save
    lastStateChars: 0,
    legacyKey: null,
    host: { version: null, dataDir: null },
    storageOk: true,
    timer: null,
    lastActive: Date.now(),
    unlockFails: 0,
    unlockBlockedUntil: 0,
    unlockBusy: false,
    pendingDelete: null,    // the latest deleted note, kept for undo: { note, index, link, blankId, binned, timer, toastEl }
    trash: [],              // the bin: { note, deletedAt }, oldest first (store.validateTrash). Part of the saved state.
    templates: [],          // the user's templates: { name, desc, text } (templates.validateTemplates). Part of the saved state.
    secretIgnored: new Map(), // note id -> signature of findings the user chose to ignore (memory only)
    secretFindings: [],
    tabEscape: false,
    find: { case: false, regex: false, matches: [], idx: -1, capped: false },
    slash: { open: false, items: [], idx: 0, start: 0, query: '' },
    wiki: { open: false, items: [], idx: 0, trigger: null },
    pal: { items: [], idx: 0 },
  };

  // Session-only Back/Forward note history (never persisted; cleared on lock and wipe).
  const navHistory = nav.createHistory(100);

  // The master passphrase (the whole stored state as one encrypted envelope). `keyInfo` is the one place the master
  // key lives: a non-extractable CryptoKey with its salt and iterations, null while no master passphrase is set and
  // while the page is locked. The passphrase itself is never kept.
  const M = {
    keyInfo: null,
    written: null,     // the key of the last copy written to storage (null: plain text), to tell whether a change took effect
    locking: false,    // the lock path is running: the unlock screen already covers the page
    locked: false,     // the page is locked without a reload: state and screen are cleared, only `blob` is kept
    held: false,       // the lock could not seal the state: it is still in memory, and the page stays covered
    blocked: false,    // this window must not save or show anything any more (another tab, or "change nothing" at start)
    conflict: false,   // another tab changed the stored notes while `blob` was waiting: it is never written over them
    blob: null,        // the sealed envelope (the object from vault.seal) of the latest state, kept only until a save succeeds or it is unlocked
    blobSaved: false,  // `blob` has been written to storage
    changing: null,    // a promise of the outcome while the master passphrase is being set, changed or removed
    changeNote: null,  // { action, outcome }: a set, change or remove ended as 'failed' or 'unknown' while a lock was waiting; said once, after the unlock
    uncertain: false,  // a write during such a change was reported as failed but may have landed (a timeout)
    settler: null,     // after an 'unknown' outcome: { action, count } until two saves in the previous form are written (master.createSettler)
    ever: false,       // a master key is or was in use in this window, or a change of it was tried
    storedMark: 'none', // browser: a mark of the stored text this tab last read or wrote (master.storedMark)
    start: null,       // while the start-up unlock screen is shown: { copies: [{ envelope, source }], resolve }
    mode: null,        // the mode of the covering screen while it shows
    gen: 0,            // bumped whenever the page is cleared: a flow that waited across it must stop
    busy: false,
    backoff: master.createBackoff(),
    skipBoot: false,   // this page load follows a lock: no boot animation
  };
  const masterOn = () => M.keyInfo !== null;
  /** The covering screen is up (locking, locked without a reload, or held): nothing of the state is rendered, titled or announced. */
  const appLocked = () => M.locked || M.locking || M.held;

  // ---------------------------------------------------------------- notes

  const noteById = (id) => S.notes.find((n) => n.id === id) || null;
  const active = () => noteById(S.activeId);
  const isLocked = (n) => !!(n && n.cipher && !S.keys.has(n.id));
  const bodyOf = (n) => (n.cipher ? (S.plain.has(n.id) ? S.plain.get(n.id) : null) : n.body);
  const isEditable = (n) => !!n && !isLocked(n);
  /** The last arrow typed, so one Backspace can give back the characters that made it. */
  let arrowMemo = null;

  /** A script note is one with a language; its text is code, never Markdown. */
  const isScript = (n) => !!(n && n.lang);
  const langName = (n) => { const l = isScript(n) ? codeedit.language(n.lang) : null; return l ? l.name : ''; };

  /** The title of a script note: its first non-empty line as written, capped like other titles. */
  function scriptTitle(body) {
    for (const raw of body.split('\n', 50)) {
      const t = raw.trim();
      if (t) return t.length > 80 ? `${t.slice(0, 79)}…` : t;
    }
    return 'Untitled';
  }

  function metaOf(n) {
    const body = bodyOf(n);
    const cached = S.meta.get(n.id);
    if (cached && cached.body === body && cached.script === isScript(n)) return cached;
    let m;
    if (body == null) m = { body, title: 'Encrypted note', tags: [], links: [] };
    else if (isScript(n)) m = { body, title: scriptTitle(body), tags: [], links: [] };
    else m = { body, title: T.deriveTitle(IM.titleSource(body)), tags: T.extractTags(body), links: T.extractWikiLinks(body).map((l) => l.toLowerCase()) };
    m.script = isScript(n);
    S.meta.set(n.id, m);
    return m;
  }

  const browserLinks = new Map(); // session only, never part of a saved note or backup
  const titleOf = (n) => (!n.cipher && !n.body && (n.file?.name || browserLinks.get(n.id)?.file.name)) || metaOf(n).title;

  /** The title of an editable note from a given body text (e.g. without a typed /name trigger). */
  function titleFromBody(note, body) {
    return isScript(note) ? scriptTitle(body) : T.deriveTitle(IM.titleSource(body));
  }

  function sortedNotes() {
    return [...S.notes].sort((a, b) => (b.pinned - a.pinned) || (b.updated - a.updated));
  }

  function visibleNotes() {
    const q = S.query.trim().toLowerCase();
    return sortedNotes().filter((n) => {
      const body = bodyOf(n);
      if (S.tag && !metaOf(n).tags.includes(S.tag)) return false;
      if (!q) return true;
      if (body == null) return 'encrypted note'.includes(q);
      return body.toLowerCase().includes(q);
    });
  }

  function findNoteByTitle(title) {
    const t = title.trim().toLowerCase();
    return S.notes.find((n) => !isLocked(n) && titleOf(n).toLowerCase() === t) || null;
  }

  // -------------------------------------------------------------- storage

  const SAVE_REASON = { timeout: 'the save timed out', host: 'the app could not write the file' };

  function setSaveState(state, label) {
    els.stSave.dataset.state = state;
    els.stSaveText.textContent = label || { saved: 'Saved', writing: 'Saving…', error: 'Not saved' }[state];
  }

  /** Something is still on its way to storage: a scheduled save, a note being sealed, or a save in flight (with a master passphrase: being encrypted). */
  function pendingWrites() {
    return queuedWrites() || saveQueue.busy();
  }

  /** The same, without the save in flight: what the save queue itself asks when one of its rounds ends. */
  function queuedWrites() {
    return S.saveTimer !== 0 || S.sealTimers.size > 0 || S.sealing.size > 0;
  }

  function failSave(err) {
    const reason = err instanceof PlatformError ? err.reason : null;
    if (reason === 'too-large') {
      setSaveState('error', 'Not saved');
      toast('Your notes are over 64 MB, so they can’t be saved. Export a backup, then remove large notes.', 'error');
    } else if (err instanceof PlatformError && err.userFacing) {
      // The host's reason is a short, safe sentence (never note content), shown as text.
      setSaveState('error', 'Save failed');
      toast(`Not saved: ${err.message} Export a backup from the command palette to keep your notes safe.`, 'error');
    } else {
      setSaveState('error', 'Save failed');
      toast(`Saving failed (${SAVE_REASON[reason] || 'unexpected error'}). Export a backup from the command palette to keep your notes safe.`, 'error');
    }
    console.error('save failed', reason || (err && err.name));
    return false;
  }

  /** The state's text. `lists` replaces the notes or the bin for this one text (the retry of a save on full storage). */
  const serializeState = (lists) => store.serialize({ notes: S.notes, settings: S.settings, activeId: S.activeId, trash: S.trash, templates: S.templates, ...lists });

  let roomPlan = null;        // what the retry of a save on full storage leaves out (store.planRoom), until that save is over
  let lastSnapChars = 0;      // the length of the state's text at the last save that was tried (at start: of the stored copy)

  /**
   * Before a save under `key` (null: plain text): when the state's text is too long to be stored at all, the oldest
   * notes of the bin go, as few as it takes (store.fitTrash). Nothing else is removed here, and the bin is left
   * alone when emptying it would not be enough. `text` is the state's text as this save built it: it is measured
   * here, never built a second time (with images it can be tens of megabytes). Returns true when the bin changed,
   * so the caller builds the text once more without what went.
   */
  function fitBinForSave(key, text) {
    if (!S.trash.length) return false;
    const max = key ? Math.min(platform.maxStateChars, store.LIMITS.vaultChars) : platform.maxStateChars;
    if (!Number.isFinite(max) || text.length < max / 8) return false;
    const fit = store.fitTrash(text, store.capTrash(S.trash), { sealed: !!key, maxChars: max });
    if (!fit.dropped) return false;
    S.trash = fit.trash;
    const gone = fit.dropped;
    setTimeout(() => toast(`Your notes were too large to store, so the ${gone === 1 ? 'oldest note' : `${gone} oldest notes`} in the bin ${gone === 1 ? 'was' : 'were'} removed.`, 'error'), 0);
    return true;
  }

  /**
   * The retried save on full storage is over. Only when it was written does the page give up what that save left
   * out; when it failed too, the bin and the history are as they were (store.settleRoom).
   */
  function settleRoomPlan(ok) {
    const plan = roomPlan;
    roomPlan = null;
    const out = store.settleRoom(plan, ok, S.trash);
    if (out.trimHistory) for (const n of S.notes) n.history = n.history.slice(-store.HISTORY_WHEN_FULL);
    if (out.removed) S.trash = out.trash;
    return out;
  }

  const VAULT_PREFIX = `{"app":"${store.VAULT_APP}",`; // how every text from store.makeVaultEnvelope starts

  /** The text stored for a state under the master key: a vault envelope. The key is only ever used through vault.js. */
  async function sealState(keyInfo, text) {
    return store.makeVaultEnvelope(await vault.seal(keyInfo, text, 'state'));
  }

  // One save at a time (js/core/savequeue.js). Each round takes the state as it is when the round starts, together
  // with the master key in use at that moment, so a change during a save gets a round of its own. Without a master
  // key the state is written as it is, in the same turn; with one, only the sealed envelope ever reaches storage.
  const saveQueue = window.NP.savequeue.createSaveQueue({
    snapshot() {
      // Fail closed: a cleared page has no state, and saving it would replace the stored notes.
      if (M.locked) throw new Error('locked');
      let text = serializeState();
      if (fitBinForSave(M.keyInfo, text)) text = serializeState(); // the bin lost its oldest notes: the text without them
      return { seq: S.changeSeq, text, key: M.keyInfo };
    },
    seal: (snap) => (snap.key ? sealState(snap.key, snap.text) : snap.text),
    write(stored, snap) {
      // Last check before storage: under a master key only a vault envelope is ever written.
      if (snap.key && !stored.startsWith(VAULT_PREFIX)) throw refusedWrite();
      // Saving was switched off while this round waited its turn (another tab, or nothing may be changed): it stays off.
      if (!S.storageOk || M.blocked) throw refusedWrite();
      guardWrite(); // browser: another tab may have changed what is stored
      return platform.saveState(stored);
    },
    // Storage full: try once more, under the same key, with a text that leaves something out. The oldest notes of
    // the bin first; older versions only when the bin is empty (store.planRoom). The page's own state is not
    // touched here: it changes in afterSave, and only when this second try was written.
    retry(err, snap) {
      roomPlan = null;
      if (M.locked || !(err instanceof PlatformError) || err.reason !== 'quota') return null;
      const plan = store.planRoom(S.notes, S.trash);
      if (!plan) return null;
      roomPlan = plan;
      return { seq: S.changeSeq, text: serializeState({ notes: plan.notes, trash: plan.trash }), key: snap.key };
    },
    settled: afterSave,
  });

  function refusedWrite() {
    const err = new Error('refused');
    err.reason = 'refused';
    return err;
  }

  /** Told about every round of the save queue, in order. "Saved" is shown only after the stored copy is written. */
  function afterSave(res) {
    if (res.snap) lastSnapChars = res.snap.text.length;
    const room = res.retried ? settleRoomPlan(res.ok === true) : null;
    if (!res.ok) {
      if (res.stage === 'snapshot') return; // the page is locked: nothing was sealed or written
      // A timeout says nothing about the file: the write may have landed. A change of the master passphrase must know.
      if (master.mayHaveLanded(res.stage, reasonOf(res.error))) M.uncertain = true;
      if (reasonOf(res.error) === 'refused') { setSaveState('error', 'Not saving'); return; } // this window is being blocked
      if (res.stage === 'seal' && res.error instanceof store.StoreError && res.error.reason === 'too-large') {
        setSaveState('error', 'Too large');
        toast('Your notes are too large to store encrypted (the stored file can hold about 48 MB of text), so they were not saved. Export a backup, then delete large notes or old versions.', 'error');
        return;
      }
      if (res.stage === 'seal') {
        setSaveState('error', 'Encrypt failed');
        toast('Your notes could not be encrypted, so they were not saved. Press Ctrl+S to retry.', 'error');
        console.error('state seal failed', res.error && res.error.name); // the name only
        return;
      }
      if (res.error instanceof PlatformError && res.error.reason === 'quota') {
        setSaveState('error', 'Storage full');
        toast('Storage is full. Export a backup, then delete large notes.', 'error');
        return;
      }
      failSave(res.error);
      return;
    }
    S.lastStateChars = res.stored.length;
    S.savedSeq = res.snap.seq;
    M.written = res.snap.key;
    if (M.settler && !M.changing) {
      // After a change that could not be confirmed: two written saves in the previous form settle it, and that is said.
      const { action, count } = M.settler;
      if (count.saved(res.snap.key)) { M.settler = null; toast(master.settledText(action), 'info'); }
    }
    if (!platform.isDesktop) M.storedMark = master.storedMark(res.stored);
    if (room && room.removed) {
      toast(`Storage was full, so the ${room.removed === 1 ? 'oldest note in the bin was' : `${room.removed} oldest notes in the bin were`} removed to make room.`, 'error');
    } else if (room && room.trimHistory) {
      toast('Storage was full, so older versions were removed to make room.', 'error');
    }
    syncLinkedFiles();
    if (S.legacyKey) {
      // The data now lives under the new key, so the old copy can go.
      platform.removeLegacy(S.legacyKey);
      S.legacyKey = null;
    }
    if (!queuedWrites() && !saveQueue.waiting()) setSaveState('saved');
  }

  /** Records a change that needs saving; it stays unsaved until a save that started after it succeeds. */
  function markChanged() {
    S.changeSeq += 1;
  }

  /** True while a change has not reached a successful save, or is still waiting to be encrypted or saved. */
  function hasUnsavedChanges() {
    if (M.locked) return M.blob !== null && !M.blobSaved; // only the sealed copy of the latest state is left
    return S.changeSeq !== S.savedSeq || pendingWrites() || [...S.sealFailed].some((id) => noteById(id));
  }

  /** The state changed: save it now. */
  function persistNow() {
    markChanged();
    if (S.storageOk && !M.locked) setSaveState('writing'); // "Saved" comes back only when the copy is written
    return saveNow();
  }

  const NOT_SAVED = Object.freeze({ ok: false, snap: null, stored: null, stage: 'blocked', error: null, retried: false });

  /**
   * Saves now without recording a change, and resolves with the save queue's result for the last round: at most one
   * save is in flight, and a call during a save is covered by one more round. Never rejects.
   */
  function saveRound() {
    clearTimeout(S.saveTimer);
    S.saveTimer = 0;
    if (M.locked) return Promise.resolve(NOT_SAVED);
    if (!S.storageOk) { setSaveState('error', 'Not saving'); return Promise.resolve(NOT_SAVED); }
    return saveQueue.request();
  }

  /** Saves now; resolves with whether the last save succeeded. */
  function saveNow() {
    return saveRound().then((r) => r.ok === true);
  }

  function schedulePersist() {
    markChanged();
    setSaveState('writing');
    clearTimeout(S.saveTimer);
    S.saveTimer = setTimeout(saveNow, 400);
  }

  async function load() {
    let loaded = null;
    try {
      loaded = await platform.loadState();
    } catch (err) {
      // Fail closed: saving an empty state over notes that exist but could not be read would lose them.
      S.storageOk = false;
      console.error('load failed', err instanceof PlatformError ? err.reason : (err && err.name));
      setTimeout(() => toast('Your notes could not be loaded, so nothing will be saved in this session. Close CyberPad and open it again.', 'error'), 0);
      loaded = { main: null, backup: null, legacyKey: null, storageOk: true, version: null, dataDir: null };
    }
    if (!loaded.storageOk) S.storageOk = false;
    S.legacyKey = loaded.legacyKey;
    S.host = { version: loaded.version, dataDir: loaded.dataDir };
    // Browser: what is stored now, as this tab read it. A write is refused later if that changed behind its back.
    if (!platform.isDesktop) M.storedMark = loaded.legacyKey ? 'none' : master.storedMark(loaded.main);
    const picked = store.pickStored(loaded.main, loaded.backup);
    let { unreadable } = picked;
    let state;
    let source;
    let ask = null; // the copy that opened is not the one a master passphrase protected: ask before saving or setting aside
    if (picked.kind === 'vault') {
      // A master passphrase is set. Until it opens one of the copies nothing is read as notes, shown, set aside or saved.
      const opened = await unlockAtStart(picked);
      ({ state, source } = opened);
      M.keyInfo = opened.keyInfo;
      M.written = opened.keyInfo;
      M.ever = true;
      // The main copy exists but only the backup opened: it is kept aside below, like any unreadable copy. When it
      // is a well-formed envelope it may just be newer and under another passphrase, so the user is asked first.
      if (source === 'backup' && loaded.main !== null) unreadable = true;
      if (opened.older) ask = 'older';
    } else {
      ({ state, source } = picked);
      if (picked.downgraded) { ask = source === 'backup' ? 'downgraded' : 'downgraded-empty'; M.ever = true; }
    }
    S.lastStateChars = source === 'main' ? loaded.main.length : (source === 'backup' ? loaded.backup.length : 0);
    lastSnapChars = S.lastStateChars; // so the first save already knows how large the state is
    if (source === 'backup' && !ask) {
      setTimeout(() => toast('Your last save could not be read, so the previous save was restored.', 'error'), 0);
    }
    S.notes = state.notes;
    S.trash = state.trash;
    S.templates = state.templates || [];
    S.settings = state.settings;
    S.activeId = state.activeId;
    saidImagesDropped(state.imagesDropped);
    const empty = S.notes.length === 0;
    if (!S.notes.length) S.notes.push(store.createNote(welcomeText()));
    if (!active()) S.activeId = sortedNotes()[0].id;
    if (S.activeId) navHistory.push(S.activeId);
    if (!loaded.storageOk) setTimeout(() => toast('This browser is blocking storage, so notes will be lost when you close the tab.', 'error'), 0);

    /** Sets unreadable copies aside and says so. Resolves { firstRun, resave }: what the first save has to do. */
    const settle = async (asked = false) => {
      let resave = false;
      if (unreadable && S.storageOk) {
        // The browser keeps the raw string; the desktop host renames whichever files exist.
        const canKeep = platform.isDesktop || typeof loaded.main === 'string';
        let kept = false;
        if (canKeep) {
          // Always the raw stored text (with a master passphrase: ciphertext). Decrypted text is never set aside.
          try { await platform.quarantine(loaded.main); kept = true; } catch (err) {
            console.error('quarantine failed', err instanceof PlatformError ? err.reason : (err && err.name));
          }
          // The notes in memory are valid whether or not the files were set aside: write them back as notes.json.
          resave = platform.isDesktop && source !== 'none';
        }
        // The unreadable legacy copy could not be kept, so it is the only raw copy: the first save must not remove it.
        if (!kept) S.legacyKey = null;
        // The copy could not be kept aside. After the start-up question the user was told it would be, so nothing
        // is resaved (on the desktop a save would also rotate it out of the backup file). In the browser a copy
        // that claims to be a vault, even a damaged one, is still the only copy: nothing may be saved over it.
        if (!kept && (asked || (!platform.isDesktop && store.claimsVaultText(loaded.main)))) {
          blockWindow('nokeep');
          return { firstRun: false, resave: false };
        }
        const place = platform.isDesktop ? 'in the data folder' : 'in browser storage';
        setTimeout(() => toast(kept
          ? (source === 'main'
            ? `The backup copy could not be read. It was kept ${place}.`
            : `Saved notes could not be read. The unreadable copy was kept ${place}.`)
          : 'Saved notes could not be read, and the unreadable copy could not be kept.', 'error'), 0);
      }
      return { firstRun: (empty && !unreadable) || !!S.legacyKey, resave };
    };
    if (ask) {
      // Nothing is saved, set aside or written to a linked file until the user has answered (see init).
      const storageOk = S.storageOk;
      S.storageOk = false;
      return { source, ask, settle: () => { S.storageOk = storageOk; return settle(true); } };
    }
    return { source, ask: null, ...(await settle()) };
  }

  // ------------------------------------------------------------ encryption

  function queueSeal(note) {
    markChanged();
    clearTimeout(S.sealTimers.get(note.id));
    S.sealTimers.set(note.id, setTimeout(() => sealNow(note.id), 500));
    setSaveState('writing', 'Encrypting…');
  }

  function sealNow(id) {
    clearTimeout(S.sealTimers.get(id));
    S.sealTimers.delete(id);
    const prev = S.sealing.get(id) || Promise.resolve();
    const next = prev.then(async () => {
      const note = noteById(id);
      const keyInfo = S.keys.get(id);
      const text = S.plain.get(id);
      if (!note || !keyInfo || text == null) return;
      note.cipher = await vault.seal(keyInfo, text);
      S.sealFailed.delete(id);
      persistNow();
    }).catch((err) => {
      S.sealFailed.add(id);
      setSaveState('error', 'Encrypt failed');
      toast('The latest changes could not be encrypted, so they were not saved. Press Ctrl+S to retry.', 'error');
      console.error('note seal failed', errName(err));
    });
    S.sealing.set(id, next);
    next.then(() => {
      if (S.sealing.get(id) === next) S.sealing.delete(id);
      if (!pendingWrites() && els.stSave.dataset.state !== 'error') setSaveState('saved');
    });
    return next;
  }

  async function flushSeals() {
    for (const id of [...S.sealTimers.keys()]) sealNow(id);
    await Promise.all([...S.sealing.values()]);
  }

  let lockGen = 0; // incremented on every lockAll so loops behind sensitive dialogs stop instead of reopening

  async function lockAll(reason) {
    if (!S.keys.size) {
      if (!reason) toast('No encrypted notes are unlocked.');
      return;
    }
    await flushSeals();
    const n = active();
    // A dialog opened on an unlocked encrypted note may show its plaintext, and
    // its follow-up action must not run against a locked note: cancel it.
    // A dialog that lists text from encrypted notes (flags found in all notes) is marked sensitive and closes on any lock.
    // A sensitive dialog closes on any lock. Any other closes when the active note (the one now locking) is encrypted.
    lockGen += 1;
    if (finishCurrentDialog && (dialogSensitive || (n && n.cipher && S.keys.has(n.id)))) finishCurrentDialog(null);
    if (els.palette.open) closePalette();
    closeWiki();
    navHistory.clear();
    S.keys.clear();
    S.plain.clear();
    S.imgPlain.clear(); // the decrypted images go with the text they belong to
    imageUrls.releaseAll(); // and every blob address: none made before a lock is valid after it
    S.meta.clear();
    emptyRef(); // the reference pane may show an encrypted note: its text goes at once, like the editor's
    closeSlash();
    hideSeltools();
    renderAll();
    if (clip.pending) clearClipboardNow();
    toast(reason || 'Encrypted notes locked.');
  }

  /** New-passphrase and repeat fields with a strength meter. */
  function newPassphraseFields(idPrefix, minLength = vault.MIN_PASSPHRASE, labelText = 'Passphrase') {
    const pass1 = h('input', { type: 'password', autocomplete: 'new-password', maxlength: 1024, id: `${idPrefix}-pass` });
    const pass2 = h('input', { type: 'password', autocomplete: 'new-password', maxlength: 1024, id: `${idPrefix}-pass2` });
    const bar = h('i');
    const tooShort = `At least ${minLength} characters`;
    const label = h('span', null, tooShort);
    const meter = h('div', { class: 'strength', 'data-level': 0 }, h('div', { class: 'strength-bar' }, bar), label);
    pass1.addEventListener('input', () => {
      const st = vault.strength(pass1.value);
      meter.dataset.level = String(st.level);
      bar.style.width = `${(st.level / 3) * 100}%`;
      label.textContent = pass1.value.length < minLength ? tooShort : st.label;
    });
    return {
      pass1,
      pass2,
      nodes: [
        h('label', { class: 'field' }, h('span', null, labelText), pass1),
        meter,
        h('label', { class: 'field' }, h('span', null, `Repeat ${labelText.toLowerCase()}`), pass2),
      ],
      problem() {
        if (pass1.value.length < minLength) return `Use at least ${minLength} characters.`;
        if (pass1.value.length > 1024) return 'That passphrase is too long.';
        if (pass1.value !== pass2.value) return 'The passphrases do not match.';
        return null;
      },
      clear() { pass1.value = ''; pass2.value = ''; },
    };
  }

  /**
   * The passphrase dialog shared by Encrypt note and the credentials note. It
   * derives a key, runs `prepare()` (return false to stop and seal nothing),
   * then seals `plain()` and hands the result to `commit(keyInfo, cipher, plain)`
   * inside the same step. Resolves with the dialog result (true after a seal).
   * Nothing is stored here; the caller decides what to do with the result.
   * `plain()` may return null to stop: nothing is sealed and the dialog closes
   * with null. `sensitive` makes any lock close the dialog (see showDialog).
   * `extra(keyInfo)`, when given, runs after the text is sealed and before anything is committed (it seals the
   * note's images under the same key); what it resolves to is the fourth argument of `commit`. If it throws,
   * nothing is committed: text and images are sealed together or not at all.
   */
  async function sealWithNewPassphrase({ title, intro, submitLabel, failureText, idPrefix, plain, prepare, commit, onError, extra, sensitive = false }) {
    const fields = newPassphraseFields(idPrefix);
    const { pass1, pass2 } = fields;
    const err = h('p', { class: 'form-error', role: 'alert' });
    return showDialog({
      title,
      sensitive,
      initialFocus: `#${idPrefix}-pass`,
      body: [
        h('p', null, intro),
        ...fields.nodes,
        err,
      ],
      actions: [
        { label: 'Cancel', value: null },
        { label: submitLabel, submit: true, className: 'btn-primary' },
      ],
      onSubmit: async (form) => {
        const problem = fields.problem();
        if (problem) { err.textContent = problem; return undefined; }
        const btn = form.querySelector('button[type="submit"]');
        btn.disabled = true;
        btn.textContent = 'Encrypting…';
        const gen = M.gen; // the page may be cleared (a lock) while a key is derived: then nothing is committed
        try {
          const keyInfo = await vault.createKey(pass1.value);
          if (gen !== M.gen) return null;
          if (prepare && (await prepare()) === false) return null;
          if (gen !== M.gen) return null;
          const text = plain();
          if (text === null) return null;
          const cipher = await vault.seal(keyInfo, text);
          if (gen !== M.gen) return null;
          const more = extra ? await extra(keyInfo) : undefined;
          if (gen !== M.gen) return null;
          commit(keyInfo, cipher, text, more);
          return true;
        } catch (e) {
          if (e instanceof vault.VaultError) err.textContent = e.message;
          else { console.error('seal failed', errName(e)); err.textContent = failureText; } // the name only: never the text being sealed
          if (onError) onError();
          btn.disabled = false;
          btn.textContent = submitLabel;
          return undefined;
        } finally {
          pass1.value = '';
          pass2.value = '';
        }
      },
    });
  }

  async function encryptActive() {
    const note = active();
    if (!isEditable(note)) return;
    if (note.cipher) { toast('This note is already encrypted.'); return; }

    let plainFile = null; // the text file this note was linked to, unlinked before any ciphertext exists
    let unlinkFailed = false;

    const ok = await sealWithNewPassphrase({
      title: 'Encrypt this note',
      intro: 'Only an encrypted copy will be saved, and its version history is deleted. If you forget the passphrase, nobody can recover the note.',
      submitLabel: 'Encrypt note',
      failureText: 'Encryption failed in this browser. The note was not changed.',
      idPrefix: 'enc',
      plain: () => note.body,
      prepare: async () => {
        if (!(platform.isDesktop && note.file)) return true;
        // A .txt/.md link must be gone before the first ciphertext exists; if it can't be removed, seal nothing.
        const link = note.file;
        try {
          await platform.unlinkFile(link.linkId);
        } catch (e) {
          // A link the host does not know is already gone there: that counts as unlinked.
          if (!FL.isUnknownLink(e)) {
            console.error('unlink failed', errName(e));
            unlinkFailed = true;
            return false;
          }
        }
        dropLink(note);
        plainFile = link;
        return true;
      },
      // Every image is sealed under the new key before anything changes. One that fails stops the whole step.
      extra: async (keyInfo) => {
        const from = note.images;
        return { from, sealed: await sealImages(keyInfo, imagesOf(note)) };
      },
      commit: (keyInfo, cipher, plain, pics) => {
        // The text or the images changed while they were being sealed (a linked file was read in): nothing is committed.
        if (note.body !== plain || note.images !== pics.from) throw new Error('changed');
        const open = new Map(imagesOf(note).map((e) => [e.id, e]));
        note.cipher = cipher;
        note.body = '';
        note.history = [];
        if (pics.sealed.length) note.images = pics.sealed; // from here on only { id, cipher } is stored for them
        S.keys.set(note.id, keyInfo);
        S.plain.set(note.id, plain);
        if (open.size) S.imgPlain.set(note.id, open);
      },
      onError: () => {
        if (plainFile) { persistNow(); renderList(); updateStatus(); } // the link is already gone: keep that on disk
      },
    });
    if (unlinkFailed) {
      toast('The link to the file could not be removed, so the note was not encrypted. Try again, or unlink it first.', 'error');
      return;
    }
    if (ok) {
      persistNow();
      renderAll();
      delete note.diskHash;
      if (browserLinks.delete(note.id)) {
        renderBrowserFile();
        toast('Note encrypted. The original file still contains plain text.');
      } else if (plainFile) noticePlainFileLeft(note, plainFile);
      else toast('Note encrypted. Only the encrypted copy is saved.');
    }
  }

  /**
   * A new encrypted note holding the credentials template. The body lives only
   * in a local variable until it is sealed; the note record is created after
   * the seal, with the cipher set and an empty stored body. Cancel or failure
   * adds and saves nothing.
   */
  async function newCredentialsNote() {
    if (S.notes.length >= store.LIMITS.notes) {
      toast(`You have reached ${store.LIMITS.notes} notes. Delete some to make room.`, 'error');
      return;
    }
    let sealed = null;
    const ok = await sealWithNewPassphrase({
      title: 'New encrypted credentials note',
      intro: 'This creates a new note that is encrypted before it is saved. A forgotten passphrase cannot be recovered.',
      submitLabel: 'Create note',
      failureText: 'The note was not created.',
      idPrefix: 'cred',
      plain: () => T.credentialsTemplate(new Date()),
      commit: (keyInfo, cipher, plain) => { sealed = { keyInfo, cipher, plain }; },
    });
    if (!ok || !sealed) return;
    const current = active();
    if (addSealedNote(sealed, current ? current.folder : '')) toast('Credentials note created. Only the encrypted copy is saved.');
  }

  /**
   * Adds a note that was sealed before it existed: the record is created with the cipher set and an empty stored
   * body, and its text is kept only as the unlocked copy in memory. Returns the note, or null at the note limit.
   */
  function addSealedNote(sealed, folder) {
    if (S.notes.length >= store.LIMITS.notes) { // the list may have grown while the dialog was open
      toast(`You have reached ${store.LIMITS.notes} notes. Delete some to make room.`, 'error');
      return null;
    }
    const n = store.createNote('');
    n.cipher = sealed.cipher;
    const clean = store.cleanFolder(folder);
    n.folder = clean && folders.canAddFolder(S.notes, clean).ok ? clean : '';
    S.notes.push(n);
    S.keys.set(n.id, sealed.keyInfo);
    S.plain.set(n.id, sealed.plain);
    if (Array.isArray(sealed.images) && sealed.images.length) {
      // Images sealed under the same key before the note existed: stored as ciphertext, open in memory only.
      n.images = sealed.images;
      S.imgPlain.set(n.id, new Map((sealed.imagePlain || []).map((e) => [e.id, e])));
    }
    S.query = '';
    S.tag = null; // the new note has no tag, so a tag filter would hide it
    els.search.value = '';
    openNote(n.id);
    renderTags();
    persistNow();
    renderAll();
    return n;
  }

  async function decryptActive() {
    const note = active();
    if (!note || !note.cipher) { toast('This note is not encrypted.'); return; }
    if (isLocked(note)) { toast('Unlock the note first.'); return; }
    const ok = await confirmDialog('Remove encryption?', `The note will be saved as plain text ${where()} from now on.`, 'Remove encryption', true);
    if (!ok) return;
    // The note may have auto-locked while the dialog was open: never replace it with an empty body.
    if (isLocked(note) || !S.plain.has(note.id)) { toast('The note was locked. Unlock it and try again.', 'error'); return; }
    const gen = M.gen;
    await flushSeals();
    if (gen !== M.gen || noteById(note.id) !== note || !S.plain.has(note.id)) return; // cleared or locked meanwhile
    // All or nothing: the note becomes plain only when every one of its images is open in memory (and none is
    // still waiting to be re-encoded after an import).
    if (note.imagesPending === true) { toast('The pictures of this imported note have not been checked yet. Lock the note and unlock it again, then try again.', 'error'); return; }
    const open = S.imgPlain.get(note.id) || new Map();
    const pics = imagesOf(note).map((e) => open.get(e.id) || null);
    if (pics.includes(null)) {
      toast('An image of this note could not be opened, so the encryption was not removed. Delete its line from the note, run "Remove unused images", then try again.', 'error');
      return;
    }
    note.body = S.plain.get(note.id) || '';
    note.cipher = null;
    note.history = [];
    if (pics.length) note.images = pics;
    else delete note.images;
    S.keys.delete(note.id);
    S.plain.delete(note.id);
    S.imgPlain.delete(note.id); // the images now live in the note itself
    // Drop a .cpnote link in the same step, so plain text can never be written into it.
    const cpFile = platform.isDesktop && note.file ? note.file : null;
    if (cpFile) dropLink(note);
    persistNow();
    renderAll();
    if (!cpFile) { toast('Encryption removed.'); return; }
    forgetHostLink(cpFile.linkId); // best effort: a failure is left for the next prune
    toast(`Encryption removed. ${cpFile.name} keeps the last encrypted copy and is no longer linked to this note.`, 'info',
      [{ label: 'Save as file…', fn: () => saveAsFileFor(note) }]);
  }

  async function onUnlockSubmit(e) {
    e.preventDefault();
    const note = active();
    if (!note || !isLocked(note) || S.unlockBusy) return;
    const wait = S.unlockBlockedUntil - Date.now();
    if (wait > 0) {
      els.unlockError.textContent = `Too many attempts. Try again in ${Math.ceil(wait / 1000)} seconds.`;
      return;
    }
    S.unlockBusy = true;
    els.unlockBtn.disabled = true;
    els.unlockBtn.textContent = 'Unlocking…';
    const gen = M.gen;
    try {
      const { keyInfo, text } = await vault.unlock(els.unlockPass.value, note.cipher);
      const pics = await openImages(note, keyInfo); // never throws: an image that does not open is left out
      // Images that came in with a backup are re-encoded now, the first time their note is open (see recheckImages).
      const checked = note.imagesPending === true ? await recheckImages(note, keyInfo, pics.open) : null;
      // The page was cleared, or the note went or changed, while the key was derived: nothing is kept.
      if (gen !== M.gen || appLocked() || noteById(note.id) !== note) { els.unlockPass.value = ''; return; }
      S.keys.set(note.id, keyInfo);
      S.plain.set(note.id, text);
      if (checked && note.images === checked.from) {
        // Only the re-encoded, re-sealed images are kept; the mark goes, and the note is saved in that form.
        if (checked.sealed.length) note.images = checked.sealed;
        else delete note.images;
        delete note.imagesPending;
        if (checked.open.size) S.imgPlain.set(note.id, checked.open);
        persistNow();
        if (checked.dropped) setTimeout(() => toast(`${plural(checked.dropped, 'picture')} of this imported note could not be checked and re-encoded, so ${checked.dropped === 1 ? 'it was' : 'they were'} removed.`, 'error'), 0);
      } else if (note.imagesPending === true) {
        // Not re-encoded (images cannot be prepared here): the note stays marked and its images stay hidden.
        setTimeout(() => toast('The pictures of this imported note have not been checked yet, so they are not shown. Unlock the note again in the desktop app.', 'error'), 0);
      } else {
        if (pics.open.size) S.imgPlain.set(note.id, pics.open);
        if (pics.failed) setTimeout(() => toast(`${plural(pics.failed, 'picture')} of this note could not be opened with this passphrase, so ${pics.failed === 1 ? 'it is' : 'they are'} not shown (this happens when the note was read in from a .cpnote file sealed with another passphrase). Delete ${pics.failed === 1 ? 'its line' : 'their lines'} and run "Remove unused images", then add the ${pics.failed === 1 ? 'picture' : 'pictures'} again.`, 'error'), 0);
      }
      S.unlockFails = 0;
      els.unlockError.textContent = '';
      els.unlockPass.value = '';
      S.lastActive = Date.now();
      renderAll();
      els.editor.focus();
    } catch (err) {
      S.unlockFails++;
      if (S.unlockFails >= 5) S.unlockBlockedUntil = Date.now() + Math.min(60000, 2000 * 2 ** (S.unlockFails - 5));
      if (err instanceof vault.VaultError) els.unlockError.textContent = err.message;
      else { console.error('note unlock failed', errName(err)); els.unlockError.textContent = 'Unlocking failed in this browser.'; }
      els.unlockPass.select();
    } finally {
      S.unlockBusy = false;
      els.unlockBtn.disabled = false;
      els.unlockBtn.textContent = 'Unlock note';
    }
  }

  // ------------------------------------------------------ master passphrase
  //
  // With a master passphrase the stored text is one vault envelope (store.makeVaultEnvelope) of the usual state,
  // sealed by vault.js under the purpose 'state'. The screen below is static markup in index.html; this code only
  // sets text, never markup. While it shows, nothing of the state is on the page, in the title, in a toast or in a log.
  // The decisions (which copy opens, the wait after wrong attempts, another tab, the lock flag) are in js/core/master.js.

  const MASTER_WRONG = 'Wrong passphrase, or the saved notes are damaged.';
  const MASTER_UNSUPPORTED = 'The passphrase is right, but this copy cannot be read by this version of CyberPad. Nothing was changed.';
  const MASTER_INTRO = 'Enter the master passphrase to open your notes. Nothing is decrypted until you do.';
  const TOO_LARGE_SEALED = 'Your notes are too large to store encrypted (the stored file can hold about 48 MB of text). Unlock, export a backup, then delete large notes or old versions.';
  const OTHER_TAB = 'Your notes were changed in another tab. Reload this tab.';
  // Modes that show a notice. `unlock`: the passphrase field is offered. `button`: the second button's label.
  const MASTER_MODES = {
    start: { unlock: true },
    locking: {},
    unsaved: { unlock: true, button: 'Try again', notice: 'Your latest changes are not saved yet. Try again, or unlock to keep working.' },
    partial: { unlock: true, button: 'Try again', notice: 'Your latest changes are not saved yet. Some of them could not be encrypted and were not kept.' },
    held: { unlock: true, button: 'Try again', notice: 'Your notes could not be encrypted, so they could not be locked away: they are still in memory, hidden behind this screen. Try again, or unlock to keep working.' },
    conflict: { button: 'Reload', notice: OTHER_TAB },
    closed: { button: 'Start again', notice: 'Nothing was changed, and nothing is saved from this window. You can close it now.' },
    nokeep: { button: 'Start again', notice: 'The unreadable copy could not be kept aside, so nothing is saved from this window and what is stored is as it was. Make room on the disk or in storage, then start again.' },
    stuck: { unlock: true, button: 'Try again', notice: 'Encryption is not working in this window, so your notes can be neither locked away nor shown again. They are still in memory, hidden behind this screen. Try again may work. If it does not, closing the window is the only way out, and changes made since the last successful save would be lost; the desktop app asks before it closes.' },
  };
  const LOCK_FLAG = 'cyberpad.skipBoot';

  /** Set just before a lock reloads the page: one of the constants of master.FLAG_VALUES, never anything of the state. */
  function markLockReload() {
    try {
      sessionStorage.setItem(LOCK_FLAG, master.encodeLockFlag({ clip: clip.pending, change: M.changeNote ? M.changeNote.outcome : null }));
    } catch (e) {
      // Storage is unavailable: the boot animation simply plays after the reload.
    }
  }

  /** Read once at start and removed. Anything but the known constants reads as no flag. */
  function takeLockFlag() {
    try {
      const v = sessionStorage.getItem(LOCK_FLAG);
      if (v !== null) sessionStorage.removeItem(LOCK_FLAG);
      return master.decodeLockFlag(v);
    } catch (e) {
      return master.decodeLockFlag(null);
    }
  }

  /** The page starts again from nothing: the one way to be sure no note text, key or screen content is left in it. */
  function reloadLocked() {
    markLockReload();
    location.reload();
  }

  function showMasterScreen(mode) {
    const m = MASTER_MODES[mode] || {};
    const locking = mode === 'locking';
    const canUnlock = m.unlock === true;
    M.mode = mode;
    els.app.hidden = true;
    els.app.inert = true;
    els.masterLock.dataset.mode = mode;
    els.masterIntro.textContent = locking ? 'Locking…' : (canUnlock ? MASTER_INTRO : '');
    els.masterIntro.hidden = !locking && !canUnlock;
    els.masterNotice.textContent = m.notice || '';
    els.masterNotice.hidden = !m.notice;
    els.masterField.hidden = !canUnlock;
    els.masterUnlock.hidden = !canUnlock;
    els.masterUnlock.disabled = false;
    els.masterUnlock.textContent = 'Unlock';
    els.masterRetry.hidden = !m.button;
    els.masterRetry.disabled = false;
    els.masterRetry.textContent = m.button || '';
    els.masterHint.hidden = !canUnlock;
    els.masterError.textContent = '';
    els.masterPass.value = '';
    els.masterLock.hidden = false;
    document.title = 'CyberPad';
    if (canUnlock) els.masterPass.focus();
    else if (m.button) els.masterRetry.focus();
    // Desktop: the title bar follows the theme already on screen (the start-up hint), since the settings are still encrypted.
    // A Custom theme is light or dark to the host (the start-up script worked that out from the background colour).
    const shown = document.documentElement.dataset.theme;
    const theme = shown === store.CUSTOM_THEME ? (document.documentElement.dataset.scheme === 'light' ? 'light' : 'dark') : shown;
    if (mode === 'start' && platform.isDesktop && store.SCREEN_THEMES.includes(theme) && S.hostTheme !== theme) {
      S.hostTheme = theme;
      platform.setHostTheme(theme).catch((err) => {
        console.error('theme sync failed', errName(err));
        if (S.hostTheme === theme) S.hostTheme = null;
      });
    }
  }

  function hideMasterScreen() {
    M.mode = null;
    els.masterLock.hidden = true;
    els.masterPass.value = '';
    els.masterError.textContent = '';
    els.masterNotice.textContent = '';
    els.app.hidden = false;
    els.app.inert = false;
  }

  /** Shows the unlock screen at start-up and resolves, once a copy opens, with { state, source, keyInfo, older }. */
  function unlockAtStart(picked) {
    const copies = [];
    if (picked.main) copies.push({ envelope: picked.main, source: 'main' });
    if (picked.backup) copies.push({ envelope: picked.backup, source: 'backup' });
    return new Promise((resolve) => {
      M.start = { copies, resolve };
      showMasterScreen('start');
    });
  }

  /** The wait message while attempts are blocked, else null. The counting is master.createBackoff, shared with the dialogs. */
  function masterBlocked() {
    const wait = M.backoff.wait();
    return wait > 0 ? `Too many attempts. Try again in ${Math.ceil(wait / 1000)} seconds.` : null;
  }

  /** After a wrong attempt the field keeps focus with its text selected, so typing replaces it. */
  function refocusPass(input) {
    input.focus();
    input.select();
  }

  async function onMasterSubmit(e) {
    e.preventDefault();
    if (M.busy || M.locking || M.blocked) return;
    const fromBlob = M.locked && M.blob !== null;
    if (!M.start && !fromBlob && !M.held) return;
    const blocked = masterBlocked();
    if (blocked) { els.masterError.textContent = blocked; refocusPass(els.masterPass); return; }
    const pass = els.masterPass.value; // read once; the field is emptied as soon as a copy opens
    if (!pass) { els.masterError.textContent = 'Enter the master passphrase.'; els.masterPass.focus(); return; }
    M.busy = true;
    els.masterUnlock.disabled = true;
    els.masterRetry.disabled = true;
    els.masterUnlock.textContent = 'Unlocking…';
    let opened = null;   // { state, keyInfo, source } of a stored or kept copy
    let right = false;   // held: the passphrase is the current one
    let older = false;
    let unsupported = false;
    let broken = false;
    let stuck = false;   // held, and the passphrase cannot even be checked: encryption is not working
    try {
      if (M.held) {
        right = await isMasterPassphrase(pass);
      } else if (fromBlob) {
        // The kept envelope is the object vault.seal returned: it opens whatever its size, so it is never stuck.
        const res = await master.openEnvelope(pass, M.blob);
        if (res.state) opened = { state: res.state, keyInfo: res.keyInfo, source: 'main' };
        unsupported = res.unsupported;
      } else {
        ({ opened, unsupported, older } = await master.openCopies(pass, M.start.copies));
      }
    } catch (err) {
      broken = true;
      stuck = M.held && !!err && err.name === 'ProbeError';
      console.error('master unlock failed', errName(err)); // the name only: never the passphrase or the text
    } finally {
      M.busy = false;
      els.masterUnlock.disabled = false;
      els.masterRetry.disabled = false;
      els.masterUnlock.textContent = 'Unlock';
    }
    if (M.blocked) return; // another tab changed the notes meanwhile: the screen now says so
    if (!opened && !right) {
      // Only a refused passphrase counts as a wrong attempt, never a copy that cannot be read or a failure of the browser.
      if (stuck) { showMasterScreen('stuck'); return; }
      if (broken) els.masterError.textContent = 'Unlocking failed in this browser.';
      else if (unsupported) els.masterError.textContent = MASTER_UNSUPPORTED;
      else { M.backoff.fail(); els.masterError.textContent = MASTER_WRONG; }
      refocusPass(els.masterPass);
      return;
    }
    M.backoff.reset();
    els.masterPass.value = '';
    if (M.held) { releaseHeld(); return; }
    if (fromBlob) { restoreFromBlob(opened); return; }
    const { resolve } = M.start;
    M.start = null;
    hideMasterScreen();
    resolve({ ...opened, older });
  }

  function wireMasterScreen() {
    els.masterForm.addEventListener('submit', onMasterSubmit);
    els.masterRetry.addEventListener('click', () => { retryLockedSave(); });
  }

  /** Alt+L, the palette, the idle timer and a hidden window: the whole app when a master passphrase is set, else the encrypted notes. */
  function lockNow(reason) {
    if (appLocked()) return undefined;
    if (masterOn()) return lockApp();
    return lockAll(reason);
  }

  /** Takes the text in the editor into the state, in case an input event has not done it yet. */
  function commitEditor() {
    const note = active();
    if (!isEditable(note) || els.editor.hidden) return;
    const value = els.editor.value;
    if (value.length > store.LIMITS.body || value === bodyOf(note)) return;
    note.updated = Date.now();
    if (note.cipher) {
      S.plain.set(note.id, value);
      queueSeal(note);
    } else {
      note.history = store.addSnapshot(note.history, note.body, note.updated);
      note.body = value;
      markChanged();
    }
  }

  /** Resolves when the linked-file writes are done, or after `ms` at the latest: a lock does not wait for a stuck file. */
  function linkedFilesIdle(ms) {
    if (!platform.isDesktop) return Promise.resolve();
    return Promise.race([files.queue.idle(), new Promise((resolve) => { setTimeout(resolve, ms); })]);
  }

  /**
   * Locks the whole app. In order: the editor's text goes into the state, the state is sealed and saved, then the
   * page reloads and lands on the unlock screen. If the save fails the page is not reloaded (that would lose the
   * changes): see lockInPage.
   */
  async function lockApp() {
    if (!masterOn() || appLocked()) return;
    M.locking = true;
    showMasterScreen('locking'); // covers the page at once; from here on it takes no input
    let clean = false;
    try {
      emptyRef(); // the reference pane's text goes first, and nothing is drawn into it while locking
      imageUrls.releaseAll(); // no blob address outlives the lock, whichever way it ends (reload, cleared page, held)
      clearWorkspace();
      clearPaletteResults();
      if (finishCurrentDialog) finishCurrentDialog(null);
      if (els.modal.open) els.modal.close();
      if (els.palette.open) { S.paletteSel = null; els.palette.close(); }
      closeSlash();
      hideSeltools();
      closeWiki();
      navHistory.clear();
      if (clip.pending) await clearClipboardNow();
      // A change of the master passphrase that is under way finishes first: its saves decide which key is in use.
      // If it did not go through, the user is told after the unlock (the dialog that would say so is closed).
      if (M.changing) {
        const { action, outcome } = await M.changing;
        if (outcome === 'failed' || outcome === 'unknown') M.changeNote = { action, outcome };
      }
      if (M.blocked) return;
      if (!masterOn()) {
        // No master passphrase after all (it was removed meanwhile, or setting it did not go through): there is
        // nothing to lock the app with. The page is uncovered, and a change that failed is said right away.
        M.locking = false;
        hideMasterScreen();
        renderAll();
        noteAfterUnlock();
        return;
      }
      commitEditor();
      finalizePendingDelete();
      for (let i = 0; i < 3 && !clean; i++) {
        for (const id of [...S.sealFailed]) if (noteById(id) && S.keys.has(id) && S.plain.has(id)) sealNow(id);
        await flushSeals();
        const res = await saveRound();
        if (!res.ok || res.snap.key === null) break;
        if (hasUnsavedChanges()) continue;
        await linkedFilesIdle(5000); // the saved text also reaches its linked files before the page goes
        clean = !hasUnsavedChanges();
      }
    } catch (err) {
      console.error('lock failed', errName(err));
      clean = false;
    }
    if (M.blocked) return;
    if (clean) { reloadLocked(); return; }
    await lockInPage();
  }

  /**
   * The lock could not save. The page stays, covered by the unlock screen: the notes, the keys and everything on
   * screen are cleared, and only the sealed envelope of the latest state is kept in memory, until a save succeeds
   * (Try again, then the reload) or the passphrase opens it again. The envelope is kept as the object vault.seal
   * returned, so it can always be opened again, also when it is too large to be stored.
   * If the state cannot be sealed at all, nothing is cleared (that would lose it): see holdCovered.
   */
  async function lockInPage() {
    const key = M.keyInfo;
    const partial = [...S.sealFailed].some((id) => noteById(id));
    let blob = null;
    try {
      await saveQueue.idle();
      for (let i = 0; i < 5; i++) {
        const seq = S.changeSeq;
        blob = await vault.seal(key, serializeState(), 'state');
        if (S.changeSeq === seq) break;
      }
      if (!store.validateEnvelope(blob, Infinity)) blob = null;
    } catch (err) {
      console.error('lock seal failed', errName(err));
      blob = null;
    }
    if (M.blocked) return;
    if (blob === null) { holdCovered(); return; }
    M.locked = true; // from here on nothing is rendered, shown in a toast or saved from the page's state
    M.keyInfo = null;
    M.blob = blob;
    M.blobSaved = false;
    try {
      wipePage();
    } catch (err) {
      console.error('lock clear failed', errName(err));
    }
    M.locking = false;
    showMasterScreen(partial ? 'partial' : 'unsaved');
  }

  /**
   * The state could not be sealed, so there is no encrypted copy to keep. Clearing the page would lose the notes,
   * so they stay in memory, with the key, and the page stays covered: hidden, inert, no shortcuts, no messages.
   * The passphrase (checked against the key in memory) uncovers it; Try again runs the lock once more.
   */
  function holdCovered() {
    M.held = true;
    M.locking = false;
    showMasterScreen('held');
  }

  function releaseHeld() {
    M.held = false;
    S.lastActive = Date.now();
    hideMasterScreen();
    renderAll();
    noteAfterUnlock();
    drainOpens(); // files handed over while the page was covered
    if (isEditable(active())) els.editor.focus();
  }

  /** Clears the state, every cache of note text and everything on screen. The page keeps running, locked. */
  function wipePage() {
    M.gen += 1; // every flow that was waiting on something now finds that its page is gone
    M.settler = null;
    for (const t of S.sealTimers.values()) clearTimeout(t);
    S.sealTimers.clear();
    for (const t of [S.saveTimer, previewTimer, statusTimer, listTimer, findTimer, secretTimer, selTimer]) clearTimeout(t);
    S.saveTimer = 0;
    if (S.pendingDelete) { clearTimeout(S.pendingDelete.timer); S.pendingDelete = null; }
    for (const n of S.notes) forgetFileState(n.id);
    files.status.clear();
    files.outcome.clear();
    files.lastInput.clear();
    files.manual.clear();
    files.adopt.clear();
    files.ready = false;
    files.started = false;
    S.notes = [];
    S.trash = []; // the bin goes with the rest of the state: it is in the sealed copy
    S.templates = []; // and the templates: their text is the user's, and it is in the sealed copy too
    binSeenExpired = new Set();
    S.activeId = null;
    // The theme stays, with the Custom theme's colours: they are on screen and stored outside the vault anyway.
    S.settings = store.validateSettings({ theme: S.settings.theme, customTheme: S.settings.customTheme });
    themeDraft = null; // colours being tried in the Custom theme dialog (colours only, no note text): the dialog is closed below
    S.keys.clear();
    S.plain.clear();
    S.imgPlain.clear();
    imageUrls.releaseAll(); // every blob address made for an image is released: none is left on a cleared page
    S.meta.clear();
    S.sealFailed.clear();
    S.secretIgnored.clear();
    S.secretFindings = [];
    S.query = '';
    S.tag = null;
    S.find.matches = [];
    S.find.idx = -1;
    S.slash.items = [];
    S.slash.open = false;
    S.wiki.items = [];
    S.wiki.open = false;
    S.wiki.idx = 0;
    S.wiki.trigger = null;
    if (wikiPosRaf) { cancelAnimationFrame(wikiPosRaf); wikiPosRaf = 0; }
    navHistory.clear();
    S.pal.items = [];
    clearWorkspace();
    S.paletteSel = null;
    S.lastStateChars = 0;
    arrowMemo = null;
    langByHand.clear();
    dropRef(); // the reference pane is not part of the state: it is closed and emptied, and does not come back
    S.pal.pick = null;
    treeFocusKey = null;
    treeRows = [];
    dragId = null;
    els.noteList.removeAttribute('role');
    els.noteList.removeAttribute('aria-label');
    if (finishCurrentDialog) finishCurrentDialog(null);
    if (els.modal.open) els.modal.close();
    if (els.palette.open) els.palette.close();
    // The screen. The editor first: its text, the colouring layer and the line-measuring copy.
    els.editor.value = '';
    clearHl();
    clearMirror();
    clearRows();
    hideSeltools();
    for (const el of [els.preview, els.refBody, els.backlinks, els.noteList, els.tagList, els.toasts, els.modal, els.paletteList,
      els.paletteSections, els.slash, els.wikiMenu, els.bootLog]) el.replaceChildren();
    for (const el of [els.search, els.findInput, els.replaceInput, els.paletteInput, els.unlockPass]) el.value = '';
    for (const el of [els.findCount, els.secretAlertText, els.filterLabel, els.stPos, els.stWords, els.stSel, els.stLang,
      els.stLock, els.unlockError, els.paletteStatus, els.refTitle]) el.textContent = '';
    els.slash.hidden = true;
    els.wikiMenu.hidden = true;
    els.editor.removeAttribute('aria-activedescendant');
    els.secretAlert.hidden = true;
    els.filterRow.hidden = true;
    els.findbar.hidden = true;
    els.dropzone.hidden = true;
    els.stVault.hidden = true;
    if (fileUi.status) {
      fileUi.name.textContent = '';
      fileUi.state.textContent = '';
      fileUi.text.textContent = '';
      fileUi.actions.replaceChildren();
      fileUi.status.hidden = true;
      fileUi.bar.hidden = true;
      fileUi.key = null;
    }
    document.title = 'CyberPad';
  }

  /**
   * This window must not save any more and must not show what it holds: another tab changed the stored notes
   * ('conflict'), the user chose to change nothing at start ('closed'), or the only copy could not be kept aside
   * ('nokeep'). Saving goes off first, then the state and the screen are cleared and the screen says why.
   * One case keeps its content: a page already locked with unsaved changes kept as an envelope. It stays as it is,
   * but that envelope is never written over the other tab's copy (see writeLockedBlob and restoreFromBlob).
   */
  function blockWindow(mode) {
    S.storageOk = false;
    if (M.blocked) return;
    if (M.locked && M.blob !== null && mode === 'conflict') {
      M.conflict = true;
      els.masterError.textContent = 'Your notes were also changed in another tab, so this copy will not be saved over them. Unlock, export a backup, then reload.';
      return;
    }
    M.blocked = true;
    M.changeNote = null;
    M.start = null;
    M.locked = true;
    M.held = false;
    M.keyInfo = null;
    M.blob = null;
    M.blobSaved = false;
    try {
      wipePage();
    } catch (err) {
      console.error('lock clear failed', errName(err));
    }
    M.locking = false;
    showMasterScreen(mode);
  }

  /** A `storage` event: another tab wrote, removed or cleared the stored notes. */
  function onStorageEvent(e) {
    if (M.blocked) return;
    const involved = masterOn() || M.ever || M.start !== null;
    if (e.key === null) { if (involved) blockWindow('conflict'); return; } // the whole storage was cleared
    if (e.key !== store.STORAGE_KEY) return;
    const verdict = master.tabChange({ newValue: e.newValue, masterOn: masterOn(), masterEver: M.ever, starting: M.start !== null });
    if (verdict === 'block') { blockWindow('conflict'); return; }
    toast('Your notes were changed in another tab. Reload this page before editing here, or one tab will overwrite the other.', 'error');
  }

  /**
   * Browser, right before a write: is what is stored now still what this tab last read or wrote? A `storage` event
   * can be missed, so the write itself checks. If another tab turned the stored copy into an envelope, back into
   * plain text, or into another envelope, the write is refused (throws) and this tab is blocked.
   */
  function guardWrite() {
    if (platform.isDesktop) return;
    const current = platform.peekState();
    if (current === undefined) return; // storage cannot be read: the write itself will fail
    if (master.writeAllowed(M.storedMark, master.storedMark(current))) return;
    S.storageOk = false;
    setTimeout(() => blockWindow('conflict'), 0); // not from inside the save queue's round
    const err = new Error('refused');
    err.reason = 'refused';
    throw err;
  }

  /** Try again / Reload / Start again on the covering screen. */
  async function retryLockedSave() {
    if (M.busy) return;
    if (M.held) { M.held = false; lockApp(); return; } // seal and save once more
    if (!M.locked) return;
    if (M.blocked || M.blob === null || M.blobSaved) { reloadLocked(); return; } // nothing left to save here
    M.busy = true;
    els.masterRetry.disabled = true;
    els.masterUnlock.disabled = true;
    els.masterRetry.textContent = 'Saving…';
    els.masterError.textContent = '';
    const result = await writeLockedBlob();
    M.busy = false;
    els.masterRetry.disabled = false;
    els.masterUnlock.disabled = false;
    els.masterRetry.textContent = 'Try again';
    if (result === 'saved') { reloadLocked(); return; }
    if (M.blocked) return;
    els.masterError.textContent = {
      'too-large': TOO_LARGE_SEALED,
      conflict: 'Your notes were also changed in another tab, so this copy will not be saved over them. Unlock, export a backup, then reload.',
    }[result] || 'Still not saved. Make room on the disk or in storage, then try again.';
  }

  /**
   * Stores the envelope kept by a failed lock: 'saved', 'too-large', 'conflict' or 'failed'. It is ciphertext: no
   * plain state is ever written from a locked page.
   */
  async function writeLockedBlob() {
    if (M.blob === null) return 'failed';
    if (M.blobSaved) return 'saved';
    if (M.conflict || !S.storageOk) return 'conflict';
    try {
      const text = store.makeVaultEnvelope(M.blob);
      await saveQueue.idle(); // a save that started before the lock must not land after this one
      guardWrite();
      await platform.saveState(text);
      M.storedMark = master.storedMark(text);
      M.blobSaved = true;
      return 'saved';
    } catch (err) {
      console.error('save failed', errName(err));
      if (err instanceof store.StoreError && err.reason === 'too-large') return 'too-large';
      if (err instanceof PlatformError && err.reason === 'too-large') return 'too-large';
      return err && err.reason === 'refused' ? 'conflict' : 'failed';
    }
  }

  /** The passphrase opened the envelope kept by a failed lock: the state goes back into the page, and is saved again. */
  function restoreFromBlob(opened) {
    S.notes = opened.state.notes;
    S.trash = opened.state.trash;
    S.templates = opened.state.templates || [];
    S.settings = opened.state.settings;
    S.activeId = opened.state.activeId;
    saidImagesDropped(opened.state.imagesDropped);
    if (!S.notes.length) S.notes.push(store.createNote(''));
    if (!active()) S.activeId = sortedNotes()[0].id;
    navHistory.clear();
    if (S.activeId) navHistory.push(S.activeId);
    M.keyInfo = opened.keyInfo;
    M.ever = true;
    M.blob = null;
    M.blobSaved = false;
    M.locked = false;
    S.lastActive = Date.now();
    hideMasterScreen();
    renderAll();
    persistNow();
    noteAfterUnlock();
    if (M.conflict) {
      toast('Your notes were changed in another tab while these changes were not saved. Nothing is saved from this tab: export a backup of what you see here, then reload.', 'error');
    }
    files.started = true;
    startLinkedFiles('main');
    drainOpens();
    if (isEditable(active())) els.editor.focus();
    else els.unlockPass.focus();
  }

  // Across a reload only the outcome is known (the lock flag holds constants), so these two say it for any action.
  const CHANGE_NOTE = {
    failed: 'The change of the master passphrase did not go through before CyberPad locked: nothing changed, the passphrase is the one you just used.',
    unknown: 'The change of the master passphrase could not be confirmed before CyberPad locked. Your notes may be stored in either form: keep both passphrases until the saving works again.',
  };

  /**
   * Says, once, what a set, change or remove ended as while a lock was waiting for it. `note` is { action, outcome }
   * from this page, or the outcome alone when it comes from the lock flag. The pending note is always cleared here,
   * so it can never be shown again for a later, unrelated lock.
   */
  function noteAfterUnlock(note = M.changeNote) {
    M.changeNote = null;
    if (note === null || note === undefined) return;
    if (typeof note === 'string') {
      if (Object.prototype.hasOwnProperty.call(CHANGE_NOTE, note)) toast(CHANGE_NOTE[note], 'error');
      return;
    }
    if (note.outcome !== 'failed' && note.outcome !== 'unknown') return;
    toast(`While CyberPad was locking: ${master.switchResult(note.action, note.outcome).text}`, 'error');
  }

  /**
   * True when `pass` is the current master passphrase. The key cannot be read back, so a probe (the empty text,
   * sealed under the current key and never stored) is opened with a key derived from `pass` and the same salt.
   */
  async function isMasterPassphrase(pass) {
    const key = M.keyInfo;
    if (!key) return false;
    let probe = null;
    try {
      probe = await vault.seal(key, '', 'state');
    } catch (err) {
      // Not an answer about the passphrase: encryption itself is not working.
      const broken = new Error('probe');
      broken.name = 'ProbeError';
      throw broken;
    }
    try {
      await vault.unlock(pass, probe, 'state');
      return true;
    } catch (err) {
      if (err instanceof vault.VaultError) return false;
      throw err;
    }
  }

  const reasonOf = (err) => (err instanceof PlatformError ? err.reason : (err && err.reason === 'refused' ? 'refused' : null));

  /** What is stored now, as far as this tab can read it: 'next' when it is in the form of `next`, 'other' when not. */
  function readBackForm(next) {
    if (platform.isDesktop) return undefined; // the host has no read-back message
    const current = platform.peekState();
    if (typeof current !== 'string') return undefined;
    const envelope = store.parseVaultEnvelope(current);
    if (next) return envelope && envelope.salt === next.salt ? 'next' : 'other';
    return store.claimsVaultText(current) ? 'other' : 'next';
  }

  /**
   * Puts the stored copy under `next`: a new master key, or null for plain text. The order and the rules are
   * savequeue.switchKey's (all or nothing; a write that may have landed without being confirmed is settled before
   * anything is reported). Resolves 'done', 'backup-pending', 'failed' or 'unknown'.
   */
  async function switchMasterKey(next, action) {
    if (M.changing || appLocked() || !S.storageOk) return 'failed';
    let release;
    M.changing = new Promise((resolve) => { release = resolve; });
    let outcome = 'failed';
    const prev = M.keyInfo;
    const gen = M.gen;
    // Once the page is cleared or blocked the switch may still be finishing: it must not put a key back into memory.
    const live = () => gen === M.gen && !M.blocked;
    try {
      await flushSeals();
      M.ever = true; // from here on a key is, or may be, involved in what this tab stores
      M.uncertain = false;
      M.settler = null;
      outcome = await window.NP.savequeue.switchKey({
        getKey: () => M.keyInfo,
        setKey: (key) => { if (live()) M.keyInfo = key; },
        getWritten: () => M.written,
        setWritten: (key) => { if (live()) M.written = key; },
        idle: () => saveQueue.idle(),
        save: () => saveNow(),
        saveAgain: () => persistNow(),
        uncertain: () => M.uncertain,
        readBack: () => readBackForm(next),
        wait: (ms) => new Promise((resolve) => { setTimeout(resolve, ms); }),
      }, next);
    } catch (err) {
      console.error('master change failed', errName(err));
      outcome = M.keyInfo === next && M.written === next ? 'backup-pending' : (M.uncertain ? 'unknown' : 'failed');
    } finally {
      // Not confirmed: the previous form stays in use, and two written saves in it will settle the question (afterSave).
      if (outcome === 'unknown' && live()) M.settler = { action, count: master.createSettler(prev) };
      M.changing = null;
      release({ action, outcome });
      updateStatus();
    }
    return outcome;
  }

  /** The current-passphrase field of the change and remove dialogs. */
  function currentMasterField(id) {
    const input = h('input', { type: 'password', autocomplete: 'current-password', maxlength: 1024, id });
    return { input, node: h('label', { class: 'field' }, h('span', null, 'Current master passphrase'), input) };
  }

  /** Checks the current-passphrase field. Resolves null when it is right, else the message to show. */
  async function checkCurrentMaster(input) {
    const blocked = masterBlocked();
    if (blocked) return blocked;
    if (await isMasterPassphrase(input.value)) { M.backoff.reset(); return null; }
    M.backoff.fail();
    return 'That is not the current master passphrase.';
  }

  /** What the set dialog says about copies made earlier, with the checkbox that deletes the ones the browser version can see. */
  function masterLeftovers() {
    if (platform.isDesktop) {
      return { box: null, text: `Copies CyberPad made earlier are not rewritten: files named notes.unreadable-… in ${S.host.dataDir || 'the data folder'}, exported backups and PDFs. Delete the ones you no longer need.` };
    }
    const count = platform.quarantinedKeys().length;
    const box = count ? h('input', { type: 'checkbox', id: 'master-wipe', checked: true }) : null;
    return {
      box,
      text: `Copies CyberPad made earlier are not rewritten: unreadable copies kept in browser storage (${count} now), exported backups and PDFs.`,
    };
  }

  /**
   * The submit step shared by the three dialogs: runs `work` (which resolves a switch outcome, or a message to
   * show when the input was refused), then tells the user per master.switchResult. Only 'failed' keeps the dialog.
   */
  async function runMasterChange(action, form, label, busyLabel, err, work, after) {
    const btn = form.querySelector('button[type="submit"]');
    btn.disabled = true;
    btn.textContent = busyLabel;
    try {
      const got = await work();
      if (got && typeof got.refused === 'string') { err.textContent = got.refused; if (got.focus) refocusPass(got.focus); return undefined; }
      const result = master.switchResult(action, got);
      if (result.keepOpen) { err.textContent = result.text; return undefined; }
      const extra = result.inEffect && after ? after() : '';
      toast(`${result.text}${extra}`, result.error ? 'error' : 'info');
      return true;
    } catch (e) {
      if (e instanceof vault.VaultError) err.textContent = e.message;
      else { console.error('master change failed', errName(e)); err.textContent = 'That failed in this browser. Nothing changed.'; }
      return undefined;
    } finally {
      btn.disabled = false;
      btn.textContent = label;
    }
  }

  async function setMasterPassphrase() {
    if (masterOn() || appLocked()) return;
    if (!S.storageOk) { toast('Notes are not being saved in this session, so a master passphrase cannot be set.', 'error'); return; }
    // Refused up front when the notes would not fit once sealed: every later save would fail.
    if (!store.fitsSealed(new TextEncoder().encode(serializeState()).length, Math.min(platform.maxStateChars, store.LIMITS.vaultChars))) {
      toast('Your notes are too large to store encrypted (about 48 MB of text at most). Export a backup, delete large notes or old versions, then set the master passphrase.', 'error');
      return;
    }
    const fields = newPassphraseFields('mp', store.MASTER_MIN_PASSPHRASE);
    const err = h('p', { class: 'form-error', role: 'alert' });
    const left = masterLeftovers();
    const label = 'Set master passphrase';
    const res = await showDialog({
      title: 'Set a master passphrase',
      initialFocus: '#mp-pass',
      body: [
        h('p', null, `Everything CyberPad stores ${where()} becomes one encrypted file, and CyberPad asks for this passphrase before it shows anything. Notes with their own passphrase keep it.`),
        h('ul', { class: 'master-points' },
          h('li', null, 'A forgotten master passphrase cannot be recovered, and every note is lost with it.'),
          h('li', null, 'Export an encrypted backup first, and keep it somewhere safe.'),
          h('li', null, 'Linked files stay plain files on disk.'),
          h('li', null, left.text),
          h('li', null, 'The plain copy stored until now may still be recoverable from the disk with forensic tools. Disk encryption (BitLocker) is the protection for that.'),
          platform.isDesktop ? null : h('li', null, 'Close other tabs that have CyberPad open: a tab opened before this change must be reloaded, and will say so.')),
        left.box ? h('label', { class: 'check' }, left.box, h('span', null, 'Delete the unreadable copies kept in browser storage')) : null,
        ...fields.nodes,
        err,
      ],
      actions: [
        { label: 'Cancel', value: null },
        { label: 'Export encrypted backup first…', value: 'backup' },
        { label, submit: true, className: 'btn-primary' },
      ],
      onSubmit: async (form) => {
        if (masterOn()) return null;
        const problem = fields.problem();
        if (problem) { err.textContent = problem; return undefined; }
        try {
          return await runMasterChange('set', form, label, 'Encrypting…', err, async () => {
            const keyInfo = await master.createMasterKey(fields.pass1.value);
            fields.clear();
            return switchMasterKey(keyInfo, 'set');
          }, () => {
            const removed = left.box && left.box.checked ? platform.removeQuarantined() : 0;
            return removed ? ` ${removed} unreadable ${removed === 1 ? 'copy' : 'copies'} deleted from browser storage.` : '';
          });
        } finally {
          fields.clear();
        }
      },
    });
    if (res === 'backup') {
      await exportEncryptedBackup();
      if (!masterOn() && !appLocked()) await setMasterPassphrase();
    }
  }

  async function changeMasterPassphrase() {
    if (!masterOn() || appLocked()) return;
    const current = currentMasterField('master-current');
    const fields = newPassphraseFields('mp', store.MASTER_MIN_PASSPHRASE, 'New passphrase');
    const err = h('p', { class: 'form-error', role: 'alert' });
    const label = 'Change master passphrase';
    await showDialog({
      title: 'Change the master passphrase',
      initialFocus: '#master-current',
      body: [
        h('p', null, 'Your notes are encrypted again under the new passphrase. Backups you exported keep the passphrase they were exported with.'),
        current.node,
        ...fields.nodes,
        err,
      ],
      actions: [
        { label: 'Cancel', value: null },
        { label, submit: true, className: 'btn-primary' },
      ],
      onSubmit: async (form) => {
        if (!masterOn()) return null;
        const problem = fields.problem();
        if (problem) { err.textContent = problem; return undefined; }
        let checked = false;
        try {
          return await runMasterChange('change', form, label, 'Encrypting…', err, async () => {
            const wrong = await checkCurrentMaster(current.input);
            if (wrong) return { refused: wrong, focus: current.input };
            checked = true;
            const keyInfo = await master.createMasterKey(fields.pass1.value);
            fields.clear();
            current.input.value = '';
            return switchMasterKey(keyInfo, 'change');
          });
        } finally {
          if (checked) fields.clear(); // a wrong current passphrase keeps the new one typed
        }
      },
    });
  }

  async function removeMasterPassphrase() {
    if (!masterOn() || appLocked()) return;
    const current = currentMasterField('master-current');
    const sure = h('input', { type: 'checkbox', id: 'master-plain' });
    const err = h('p', { class: 'form-error', role: 'alert' });
    const label = 'Remove master passphrase';
    await showDialog({
      title: 'Remove the master passphrase?',
      className: 'danger',
      initialFocus: '#master-current',
      body: [
        h('p', null, `Your notes will be stored as plain text ${where()} again, and CyberPad will open without asking. Notes with their own passphrase stay encrypted.`),
        current.node,
        h('label', { class: 'check' }, sure, h('span', null, 'Store my notes in plain text again')),
        err,
      ],
      actions: [
        { label: 'Cancel', value: null },
        { label, submit: true, className: 'btn-danger' },
      ],
      onSubmit: async (form) => {
        if (!masterOn()) return null;
        if (!sure.checked) { err.textContent = 'Tick the box to confirm that your notes will be stored in plain text.'; return undefined; }
        return runMasterChange('remove', form, label, 'Saving…', err, async () => {
          const wrong = await checkCurrentMaster(current.input);
          if (wrong) return { refused: wrong, focus: current.input };
          current.input.value = '';
          return switchMasterKey(null, 'remove');
        });
      },
    });
  }

  /**
   * At start, before anything is saved or set aside: the copy that opened is not the one a master passphrase was
   * protecting. Resolves true to go on with it, false to change nothing (Esc and a closed dialog count as that).
   *   'downgraded'        the encrypted main copy is unreadable and the plain backup opened without a passphrase
   *   'downgraded-empty'  the encrypted main copy is unreadable and there is no other copy
   *   'older'             the backup opened with the typed passphrase; the main copy is a well-formed envelope that did not
   */
  async function askAtStart(ask) {
    const place = platform.isDesktop ? 'in the data folder' : 'in browser storage';
    const texts = {
      downgraded: {
        title: 'The encrypted notes could not be read',
        what: 'The encrypted copy of your notes is unreadable (damaged, or changed by something else). CyberPad opened the previous copy instead, which is plain text, without asking for the master passphrase. The master passphrase is no longer set.',
        then: `If you continue, the unreadable copy is kept aside ${place}, your notes are saved as plain text from now on, and you can set a master passphrase again from the command palette.`,
        go: 'Continue without a master passphrase',
      },
      'downgraded-empty': {
        title: 'The encrypted notes could not be read',
        what: 'The encrypted copy of your notes is unreadable (damaged, or changed by something else), and there is no other copy. CyberPad started empty, and the master passphrase is not set.',
        then: `If you continue, the unreadable copy is kept aside ${place} and new notes are saved as plain text. You can set a master passphrase again from the command palette.`,
        go: 'Continue without a master passphrase',
      },
      older: {
        title: 'Opened the older copy',
        what: 'Opened the older copy; it may use the previous passphrase. The newer copy did not open with the passphrase you typed: it may use a newer passphrase, from a change that did not finish, or it may be damaged.',
        then: `If you keep the older copy, the newer one is set aside ${place} and your notes are saved under the passphrase you typed. To open the newer copy instead, change nothing, start CyberPad again and type the newer passphrase.`,
        go: 'Keep the older copy',
      },
    };
    const t = Object.prototype.hasOwnProperty.call(texts, ask) ? texts[ask] : texts.downgraded;
    const res = await showDialog({
      title: t.title,
      className: 'danger',
      body: [h('p', null, t.what), h('p', null, t.then)],
      actions: [
        { label: 'Close without changing anything', value: 'close', className: 'btn-primary' },
        { label: t.go, value: 'go', className: 'btn-danger' },
      ],
    });
    return res === 'go';
  }

  // ------------------------------------------------------------- rendering

  function renderAll() {
    if (appLocked()) return; // a locked page shows nothing of the state
    applySettings();
    renderEditor();
    renderList();
    renderTags();
    renderPreview();
    updateStatus();
    runSecretScan();
  }

  // Desktop: the Windows title bar follows the theme. Sent once per change, not on every settings save.
  // A failure is not shown: the bar keeps its previous colour, and forgetting the sent value retries next time.
  // The theme on screen: the setting, or for System the operating system's current choice.
  // For Custom that is 'custom' (only with nine valid colours; otherwise the default theme).
  function screenTheme() {
    if (themeDraft !== null || S.settings.theme === store.CUSTOM_THEME) return customColours() ? store.CUSTOM_THEME : store.DEFAULT_SETTINGS.theme;
    return store.resolveTheme(S.settings.theme, !!(darkScheme && darkScheme.matches));
  }

  // The Custom theme's colours on screen: the ones being tried in its dialog, else the saved ones. Validated on every read.
  let themeDraft = null;
  function customColours() { return store.validCustomTheme(themeDraft !== null ? themeDraft : S.settings.customTheme); }

  // The host knows five theme names and gets no new one: a Custom theme is 'light' or 'dark' to it, by the
  // luminance of its background, as System already is by the operating system's choice.
  function hostThemeName() {
    const theme = screenTheme();
    return theme === store.CUSTOM_THEME ? themeCore.scheme(customColours()) : theme;
  }

  /**
   * The one place that sets data-theme, data-scheme and the Custom theme's nine custom properties (--c-void to
   * --c-warn) on the root element. The properties are set through the CSSOM, only from colours that just passed the
   * store's validator, and taken away again when the theme is not Custom. The stylesheet maps them to its tokens.
   */
  const CUSTOM_PROPS = Object.freeze(['--c-void', '--c-panel', '--c-raise', '--c-line', '--c-ink', '--c-dim', '--c-hot', '--c-cool', '--c-warn']);
  let shownCustom = null; // the colours on the root now, as one line; '' for none; null: not known yet (the start-up script may have set some)
  function applyTheme() {
    const root = document.documentElement;
    const theme = screenTheme();
    const colours = theme === store.CUSTOM_THEME ? store.validCustomTheme(customColours()) : null;
    root.dataset.theme = theme;
    if (colours) root.dataset.scheme = themeCore.scheme(colours);
    else delete root.dataset.scheme;
    const line = colours ? themeCore.formatLine(colours) : '';
    if (line === shownCustom) return;
    shownCustom = line;
    const st = root.style;
    if (!colours) {
      for (const p of CUSTOM_PROPS) st.removeProperty(p);
      return;
    }
    // In the order of themeCore.TOKENS (a test keeps the two lists together). Each value is "#" and six hex digits.
    st.setProperty('--c-void', colours[0]);
    st.setProperty('--c-panel', colours[1]);
    st.setProperty('--c-raise', colours[2]);
    st.setProperty('--c-line', colours[3]);
    st.setProperty('--c-ink', colours[4]);
    st.setProperty('--c-dim', colours[5]);
    st.setProperty('--c-hot', colours[6]);
    st.setProperty('--c-cool', colours[7]);
    st.setProperty('--c-warn', colours[8]);
  }

  function syncHostTheme() {
    const theme = hostThemeName();
    if (!platform.isDesktop || S.hostTheme === theme) return;
    S.hostTheme = theme;
    platform.setHostTheme(theme).catch((err) => {
      console.error('theme sync failed', err instanceof PlatformError ? err.reason : (err && err.name));
      if (S.hostTheme === theme) S.hostTheme = null;
    });
  }

  // The theme SETTING (one of the seven names, nothing else) is kept as a start-up hint for js/early-theme.js, and
  // beside it the saved Custom theme's nine colours as one line (colours only, validated here and again there).
  // Never the colours being tried in the dialog, and nothing else of the state.
  let storedThemeHint = null;
  function rememberTheme(setting) {
    const colours = store.validCustomTheme(S.settings.customTheme);
    const line = colours ? themeCore.formatLine(colours) : '';
    const hint = `${setting}|${line}`;
    if (storedThemeHint === hint) return;
    storedThemeHint = hint;
    try {
      localStorage.setItem('cyberpad.theme', setting);
      if (line) localStorage.setItem('cyberpad.theme.custom', line);
      else localStorage.removeItem('cyberpad.theme.custom');
    } catch (e) {
      // Storage may be unavailable (blocked, full); the value is only a start-up hint, so it is dropped silently.
    }
  }

  function applyPreviewFont(value) {
    const family = store.validPreviewFont(value);
    if (family) document.documentElement.style.setProperty('--preview-font', '"' + family + '", var(--ui)');
    else document.documentElement.style.removeProperty('--preview-font');
  }

  function applySettings() {
    const s = S.settings;
    applyTheme();
    rememberTheme(s.theme);
    document.body.classList.toggle('crt', s.crt);
    els.app.classList.toggle('no-sidebar', !s.sidebar);
    // While the reference pane shows, the editor is beside it whatever the saved layout is; the saved layout is not touched.
    const lay = paneLayout();
    els.workspace.dataset.view = lay.view;
    if (lay.ref === 'none') delete els.workspace.dataset.ref;
    else els.workspace.dataset.ref = lay.ref;
    els.refPane.hidden = lay.ref === 'none';
    document.querySelectorAll('.segmented [data-view]').forEach((b) => {
      b.setAttribute('aria-pressed', String(b.dataset.view === s.view));
      // Not the disabled attribute: a disabled button shows no tooltip in some browsers and cannot be reached to read why.
      b.setAttribute('aria-disabled', String(lay.viewLocked));
      b.title = lay.viewLocked ? VIEW_LOCKED_TIP : VIEW_TIPS[b.dataset.view] || '';
    });
    document.documentElement.style.setProperty('--fs-editor', s.editorSize + 'px');
    els.app.classList.toggle('compact-notes', s.compactSidebar);
    document.body.classList.toggle('no-hints', !s.keyboardHints);
    els.editorPane.classList.toggle('highlight-line', s.highlightLine);
    applyPreviewFont(s.previewFont);
    document.body.classList.toggle('large-preview', s.largePreview);
    $('btn-sync').hidden = !lay.preview || lay.view !== 'split';
    $('btn-sync').setAttribute('aria-pressed', String(s.syncScroll));
    $('btn-outline').setAttribute('aria-expanded', String(!$('outline').hidden));
    els.btnSidebar.setAttribute('aria-expanded', String(narrow.matches ? els.app.classList.contains('sidebar-open') : s.sidebar));
    syncHostTheme();
    const rulerChanged = syncRuler();
    const widthChanged = !rul.drag && applyTextWidth(s.textWidth); // a drag in progress keeps its own width until it ends
    const dividerChanged = syncDivider();
    const splitChanged = !spl.drag && applySplitRatio(s.splitRatio);
    if (rulerChanged || widthChanged || dividerChanged || splitChanged) refreshEditorLayout();
  }

  // -------------------------------------------------- text width and ruler
  //
  // The text column's width is one custom property on the root element, --text-w. The stylesheet derives the editor's
  // side padding, the preview's and the reference pane's width and the ruler handle's place from it, so script only
  // sets that one value and then refreshes what caches the editor's geometry (refreshEditorLayout). The ruler is
  // static markup: a strip of ticks drawn by the stylesheet and one handle, a slider. A drag reads the pointer's
  // position on every event (constant work), lays out at most once per animation frame, and saves once at its end.
  const TEXT_W_FULL_CSS = '9999ch'; // Full width: wider than any pane, so the column takes the whole pane
  const RULER_STEP = 2;       // characters per arrow key and per drag step
  const RULER_PAGE = 10;      // characters per Page Up or Page Down
  const RULER_SLOP = 3;       // pixels the pointer must travel before a press counts as a drag
  const RULER_EDGE_REM = 1.5; // the editor's smallest side padding (the stylesheet's 1.5rem)
  const rul = { shown: store.TEXT_WIDTH_DEFAULT, drag: null, raf: 0 }; // shown: the width on screen (the stylesheet starts at the default)

  /**
   * The one place that sets --text-w. Whatever comes in goes through the store's validator first, so the value written
   * is always "<whole number from 60 to 240>ch" or the fixed Full width value. Returns true when the width changed.
   */
  function applyTextWidth(value) {
    const v = store.validTextWidth(value);
    if (v === rul.shown) return false;
    rul.shown = v;
    const full = v === store.TEXT_WIDTH_FULL;
    document.documentElement.style.setProperty('--text-w', full ? TEXT_W_FULL_CSS : `${v}ch`);
    els.rulerHandle.setAttribute('aria-valuenow', String(full ? store.TEXT_WIDTH_MAX : v));
    els.rulerHandle.setAttribute('aria-valuetext', full ? 'Full width' : `${v} characters`);
    return true;
  }

  /** Shows the ruler when the setting is on and there is an editor to measure. Returns true when that changed. */
  function syncRuler() {
    const show = S.settings.ruler === true && !appLocked() && !els.editor.hidden;
    if (!show) cancelRulerDrag();
    // The markup starts hidden, so a page whose stylesheet or script is an older cached copy never shows a bare ruler.
    els.ruler.hidden = !show;
    if (els.editorPane.classList.contains('has-ruler') === show) return false;
    els.editorPane.classList.toggle('has-ruler', show);
    return true;
  }

  /** The editor's padding or height changed: everything that remembers where its text is looks again. */
  function refreshEditorLayout() {
    if (appLocked()) return;
    hideSeltools();
    if (S.slash.open) renderSlash();
    if (S.wiki.open) positionWiki();
    if (g.on) drawGutter(); // re-measures the wrapped lines when the editor's width or padding changed (gutterKey)
    hlRefresh();
    scheduleBracket();
  }

  /** Sets and saves the text width (a palette command, a key press, the end of a drag). */
  function commitTextWidth(value) {
    const v = store.validTextWidth(value);
    if (v !== S.settings.textWidth) {
      S.settings.textWidth = v;
      saveSettings();
    } else if (applyTextWidth(v)) {
      refreshEditorLayout();
    }
  }

  function cycleTextWidth() {
    commitTextWidth(store.nextTextWidth(S.settings.textWidth));
    const split = paneLayout().view === 'split'; // also while a reference note is beside the editor
    toast(`Text width: ${store.textWidthLabel(S.settings.textWidth)}.${split ? ' It applies in the Write and Read layouts. In Split, the divider between the panes sets the widths.' : ''}`);
  }

  function toggleRuler() {
    S.settings.ruler = !S.settings.ruler;
    saveSettings();
    const unseen = S.settings.ruler && (narrow.matches || els.app.classList.contains('zen') || paneLayout().view === 'preview');
    toast(!S.settings.ruler ? 'Ruler off.' : unseen ? 'Ruler on. It shows above the editor, outside Zen mode, on a window wider than a phone.' : 'Ruler on.');
  }

  /**
   * Where the text column is and how wide a character is, read once when a drag or a key press starts.
   * `fit` is how many characters the pane can show at most. A centred column grows on both sides of `mid`;
   * otherwise it grows from `left`.
   */
  function rulerGeometry() {
    const r = els.ruler.getBoundingClientRect();
    const ch = els.rulerProbe.getBoundingClientRect().width / 100;
    if (!(r.width > 0) || !(ch > 0)) return null; // the ruler is not on screen
    const cs = getComputedStyle(els.ruler);
    const centred = cs.getPropertyValue('--ed-centred').trim() === '1';
    const edge = RULER_EDGE_REM * (parseFloat(getComputedStyle(document.documentElement).fontSize) || 16);
    const padL = centred ? edge : parseFloat(cs.paddingLeft) || 0;
    const padR = centred ? edge : parseFloat(cs.paddingRight) || 0;
    return { ch, centred, mid: r.left + r.width / 2, left: r.left + padL, fit: (r.width - padL - padR) / ch };
  }

  /** The text width for the handle at x: a step inside the range, or Full width at the pane's edge and beyond. */
  function rulerWidthAt(geo, x) {
    const chars = geo.centred ? (2 * (x - geo.mid)) / geo.ch : (x - geo.left) / geo.ch;
    if (chars >= geo.fit) return store.TEXT_WIDTH_FULL;
    return store.clampTextWidth(Math.round(chars / RULER_STEP) * RULER_STEP);
  }

  /** The width one key press away. Past what the pane can show, the next step up is Full width. */
  function rulerKeyStep(current, delta) {
    const geo = rulerGeometry();
    const fit = geo ? geo.fit : Infinity;
    if (current === store.TEXT_WIDTH_FULL) {
      if (delta > 0) return current;
      return store.clampTextWidth(Math.floor(Math.min(fit, store.TEXT_WIDTH_MAX) / RULER_STEP) * RULER_STEP);
    }
    if (delta > 0 && current + delta > fit) return store.TEXT_WIDTH_FULL;
    // A width wider than the pane steps down from the pane's own width, so the first press already shows.
    const base = current > fit ? Math.ceil(fit / RULER_STEP) * RULER_STEP : current;
    return store.clampTextWidth(base + delta);
  }

  function onRulerPointerDown(e) {
    if (appLocked() || rul.drag || e.button !== 0 || e.isPrimary === false) return;
    const geo = rulerGeometry();
    if (!geo) return;
    const hd = els.rulerHandle;
    const box = hd.getBoundingClientRect();
    hd.setPointerCapture(e.pointerId);
    // grab: how far from the handle's middle the press landed, so the handle does not jump under the pointer.
    rul.drag = { id: e.pointerId, geo, grab: e.clientX - (box.left + box.width / 2), x0: e.clientX, x: e.clientX, moved: false };
    hd.classList.add('dragging');
  }

  function onRulerPointerMove(e) {
    const d = rul.drag;
    if (!d || e.pointerId !== d.id) return;
    if (appLocked()) { cancelRulerDrag(); return; }
    d.x = e.clientX;
    if (!d.moved && Math.abs(d.x - d.x0) < RULER_SLOP) return;
    d.moved = true;
    if (!rul.raf) rul.raf = requestAnimationFrame(rulerFrame);
  }

  /** At most once per frame while dragging: the newest pointer position becomes the width on screen. Nothing is saved. */
  function rulerFrame() {
    rul.raf = 0;
    const d = rul.drag;
    if (!d) return;
    if (appLocked()) { cancelRulerDrag(); return; }
    if (applyTextWidth(rulerWidthAt(d.geo, d.x - d.grab))) refreshEditorLayout();
  }

  function onRulerPointerUp(e) {
    const d = rul.drag;
    if (!d || e.pointerId !== d.id) return;
    if (appLocked()) { cancelRulerDrag(); return; }
    const moved = d.moved || Math.abs(e.clientX - d.x0) >= RULER_SLOP;
    const v = moved ? rulerWidthAt(d.geo, e.clientX - d.grab) : S.settings.textWidth;
    endRulerDrag();
    commitTextWidth(v); // the one save of the drag
  }

  /** Forgets the drag and lets go of the pointer. The width on screen stays as it is. */
  function endRulerDrag() {
    const d = rul.drag;
    if (!d) return;
    rul.drag = null;
    cancelAnimationFrame(rul.raf);
    rul.raf = 0;
    const hd = els.rulerHandle;
    hd.classList.remove('dragging');
    if (hd.hasPointerCapture(d.id)) hd.releasePointerCapture(d.id);
  }

  /** Ends a drag without saving and puts back the saved width (Escape, a cancelled pointer, lost focus, a lock). */
  function cancelRulerDrag() {
    if (!rul.drag) return;
    endRulerDrag();
    if (applyTextWidth(S.settings.textWidth)) refreshEditorLayout();
  }

  function onRulerKeydown(e) {
    if (appLocked() || rul.drag || e.ctrlKey || e.metaKey || e.altKey) return;
    const cur = S.settings.textWidth;
    let next;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') next = rulerKeyStep(cur, -RULER_STEP);
    else if (e.key === 'ArrowRight' || e.key === 'ArrowUp') next = rulerKeyStep(cur, RULER_STEP);
    else if (e.key === 'PageDown') next = rulerKeyStep(cur, -RULER_PAGE);
    else if (e.key === 'PageUp') next = rulerKeyStep(cur, RULER_PAGE);
    else if (e.key === 'Home') next = store.TEXT_WIDTH_MIN;
    else if (e.key === 'End') next = store.TEXT_WIDTH_FULL;
    else return;
    e.preventDefault();
    commitTextWidth(next);
  }

  // ------------------------------------------------------- split divider
  //
  // In Split layout a divider between the editor and the right-hand pane (the preview, or the reference note) sets
  // how the width is shared. The setting is one whole percentage for the editor, 20 to 80. The stylesheet takes the
  // two columns and the divider's place from three custom properties on the root element, all written in
  // applySplitRatio from the validated number. At 50 they are taken away, so the stylesheet's own equal halves apply.
  // The divider is shown, and its keys and pointer answer, only in Split layout on a wide window outside Zen mode.
  const SPLIT_STEP = 2;  // per arrow key
  const SPLIT_PAGE = 10; // per Page Up or Page Down
  const SPLIT_SLOP = 3;  // pixels the pointer must travel before a press counts as a drag
  const SPLIT_PROPS = Object.freeze(['--split-l', '--split-r', '--split-x']);
  const spl = { shown: store.SPLIT_RATIO_DEFAULT, drag: null, raf: 0 }; // shown: the ratio on screen

  /**
   * The one place that sets the split properties. Whatever comes in goes through the store's validator first, so
   * the values written are always "<20 to 80>fr", "<80 to 20>fr" and "<20 to 80>%". Returns true when the ratio changed.
   */
  function applySplitRatio(value) {
    const v = store.validSplitRatio(value);
    if (v === spl.shown) return false;
    spl.shown = v;
    const st = document.documentElement.style;
    if (v === store.SPLIT_RATIO_DEFAULT) {
      for (const p of SPLIT_PROPS) st.removeProperty(p);
    } else {
      st.setProperty('--split-l', `${v}fr`);
      st.setProperty('--split-r', `${100 - v}fr`);
      st.setProperty('--split-x', `${v}%`);
    }
    els.divider.setAttribute('aria-valuenow', String(v));
    els.divider.setAttribute('aria-valuetext', `Editor ${v}%, preview ${100 - v}%`);
    return true;
  }

  /** Shows the divider only where there are two panes side by side. Returns true when that changed. */
  function syncDivider() {
    const show = !appLocked() && paneLayout().view === 'split' && !narrow.matches && !els.app.classList.contains('zen');
    if (!show) cancelSplitDrag();
    if (els.divider.hidden === !show) return false;
    els.divider.hidden = !show;
    return true;
  }

  /** Sets and saves the ratio (a key press, the end of a drag, the reset command). */
  function commitSplitRatio(value) {
    const v = store.validSplitRatio(value);
    if (v !== S.settings.splitRatio) {
      S.settings.splitRatio = v;
      saveSettings();
    } else if (applySplitRatio(v)) {
      refreshEditorLayout();
    }
  }

  function resetSplitRatio() {
    commitSplitRatio(store.SPLIT_RATIO_DEFAULT);
    toast('The two panes are equal halves again.');
  }

  /** The ratio for the line between the panes at x. `box` is the panes' place, read once when the drag starts. */
  function splitRatioAt(box, x) {
    return store.clampSplitRatio(((x - box.left) / box.width) * 100);
  }

  function onSplitPointerDown(e) {
    if (appLocked() || spl.drag || els.divider.hidden || e.button !== 0 || e.isPrimary === false) return;
    const r = els.panes.getBoundingClientRect();
    if (!(r.width > 0)) return;
    els.divider.setPointerCapture(e.pointerId);
    // grab: how far from the line the press landed, so the line does not jump under the pointer.
    const line = r.left + (r.width * spl.shown) / 100;
    spl.drag = { id: e.pointerId, box: { left: r.left, width: r.width }, grab: e.clientX - line, x0: e.clientX, x: e.clientX, moved: false };
    els.divider.classList.add('dragging');
  }

  function onSplitPointerMove(e) {
    const d = spl.drag;
    if (!d || e.pointerId !== d.id) return;
    if (appLocked()) { cancelSplitDrag(); return; }
    d.x = e.clientX;
    if (!d.moved && Math.abs(d.x - d.x0) < SPLIT_SLOP) return;
    d.moved = true;
    if (!spl.raf) spl.raf = requestAnimationFrame(splitFrame);
  }

  /** At most once per frame while dragging: the newest pointer position becomes the ratio on screen. Nothing is saved. */
  function splitFrame() {
    spl.raf = 0;
    const d = spl.drag;
    if (!d) return;
    if (appLocked()) { cancelSplitDrag(); return; }
    if (applySplitRatio(splitRatioAt(d.box, d.x - d.grab))) refreshEditorLayout();
  }

  function onSplitPointerUp(e) {
    const d = spl.drag;
    if (!d || e.pointerId !== d.id) return;
    if (appLocked()) { cancelSplitDrag(); return; }
    const moved = d.moved || Math.abs(e.clientX - d.x0) >= SPLIT_SLOP;
    const v = moved ? splitRatioAt(d.box, e.clientX - d.grab) : S.settings.splitRatio;
    endSplitDrag();
    commitSplitRatio(v); // the one save of the drag
  }

  /** Forgets the drag and lets go of the pointer. The ratio on screen stays as it is. */
  function endSplitDrag() {
    const d = spl.drag;
    if (!d) return;
    spl.drag = null;
    cancelAnimationFrame(spl.raf);
    spl.raf = 0;
    els.divider.classList.remove('dragging');
    if (els.divider.hasPointerCapture(d.id)) els.divider.releasePointerCapture(d.id);
  }

  /** Ends a drag without saving and puts back the saved ratio (Escape, a cancelled pointer, lost focus, a lock). */
  function cancelSplitDrag() {
    if (!spl.drag) return;
    endSplitDrag();
    if (applySplitRatio(S.settings.splitRatio)) refreshEditorLayout();
  }

  function onSplitKeydown(e) {
    if (appLocked() || spl.drag || els.divider.hidden || e.ctrlKey || e.metaKey || e.altKey) return;
    const cur = S.settings.splitRatio;
    let next;
    if (e.key === 'ArrowLeft') next = store.stepSplitRatio(cur, -SPLIT_STEP);
    else if (e.key === 'ArrowRight') next = store.stepSplitRatio(cur, SPLIT_STEP);
    else if (e.key === 'PageDown') next = store.stepSplitRatio(cur, -SPLIT_PAGE);
    else if (e.key === 'PageUp') next = store.stepSplitRatio(cur, SPLIT_PAGE);
    else if (e.key === 'Home') next = store.SPLIT_RATIO_MIN;
    else if (e.key === 'End') next = store.SPLIT_RATIO_MAX;
    else return;
    e.preventDefault();
    commitSplitRatio(next);
  }

  function wireDivider() {
    const dv = els.divider;
    dv.addEventListener('pointerdown', onSplitPointerDown);
    dv.addEventListener('pointermove', onSplitPointerMove);
    dv.addEventListener('pointerup', onSplitPointerUp);
    dv.addEventListener('pointercancel', () => cancelSplitDrag());
    dv.addEventListener('lostpointercapture', () => cancelSplitDrag()); // after a normal end the drag is already forgotten
    dv.addEventListener('keydown', onSplitKeydown);
    dv.addEventListener('dblclick', () => { if (!appLocked() && !dv.hidden) { cancelSplitDrag(); commitSplitRatio(store.SPLIT_RATIO_DEFAULT); } });
    window.addEventListener('blur', () => cancelSplitDrag());
    window.addEventListener('resize', () => cancelSplitDrag()); // the measurements of the drag no longer hold
    // Escape during a drag puts the old ratio back, wherever the focus is, and does nothing else.
    document.addEventListener('keydown', (e) => {
      if (!spl.drag || e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      cancelSplitDrag();
    }, true);
  }

  function wireRuler() {
    const hd = els.rulerHandle;
    hd.addEventListener('pointerdown', onRulerPointerDown);
    hd.addEventListener('pointermove', onRulerPointerMove);
    hd.addEventListener('pointerup', onRulerPointerUp);
    hd.addEventListener('pointercancel', () => cancelRulerDrag());
    hd.addEventListener('lostpointercapture', () => cancelRulerDrag()); // after a normal end the drag is already forgotten
    hd.addEventListener('keydown', onRulerKeydown);
    hd.addEventListener('dblclick', () => { if (!appLocked()) { cancelRulerDrag(); commitTextWidth(store.TEXT_WIDTH_DEFAULT); } });
    window.addEventListener('blur', () => cancelRulerDrag());
    window.addEventListener('resize', () => cancelRulerDrag()); // the measurements of the drag no longer hold
    // Escape during a drag puts the old width back, wherever the focus is, and does nothing else.
    document.addEventListener('keydown', (e) => {
      if (!rul.drag || e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      cancelRulerDrag();
    }, true);
  }

  const EDITOR_PLACEHOLDER = els.editor.placeholder;

  function renderEditor() {
    if (appLocked()) return;
    hideSeltools();
    const note = active();
    const locked = !note || isLocked(note);
    els.lockscreen.hidden = !locked;
    els.editor.hidden = locked;
    if (locked) {
      clearHl(); // before anything else: a locked note's text must not stay in the layer
      closeWiki();
      els.editor.value = '';
      els.unlockError.textContent = '';
    } else {
      const body = bodyOf(note);
      if (els.editor.value !== body) {
        els.editor.value = body;
        els.editor.setSelectionRange(0, 0);
        els.editor.scrollTop = 0;
      }
    }
    els.editor.maxLength = store.LIMITS.body;
    els.editorPane.classList.toggle('is-script', isScript(note));
    els.editor.placeholder = isScript(note) ? 'Start typing.' : EDITOR_PLACEHOLDER;
    document.title = note ? `${titleOf(note)} | CyberPad` : 'CyberPad';
    g.hold = false;
    syncRuler(); // before the two below: the ruler's strip changes the editor's height
    updateGutter();
    updateHl();
  }

  // ------------------------------------------------------ line-number gutter
  //
  // The gutter is a static element beside the textarea. Script notes never wrap, so row k is line k and the visible
  // rows follow from scrollTop, line height and top padding. Wrapped notes (setting "every note") need to know where
  // each line starts: an off-screen mirror with the editor's content width holds one block per line, and the block
  // tops are read from it. The mirror holds note text, so it is emptied (clearMirror) whenever the note locks or
  // changes, the gutter turns off or hides, the editor is not on screen, and before printing. It is bounded by the
  // 3,000-line cap, reuses its per-line blocks (only changed lines are rewritten) and is remeasured at most ~5 times a second.
  const GUTTER_OVERSCAN = 6;
  const GUTTER_WRAP_MAX = 3000;
  const GUTTER_WRAP_CHARS = 200000; // a wrapped note longer than this is not measured either
  const GUTTER_MEASURE_GAP = 200; // ms between two measurements while typing
  const g = { on: false, wrapped: false, tooLong: '', hold: false, noteId: null, lines: 1, digits: 0, caret: 1, tops: null, key: '', raf: 0, timer: 0, last: 0, blocks: [], text: [], pool: [], rowN: [] };

  function countLines(v) {
    let n = 1;
    for (let i = v.indexOf('\n'); i !== -1; i = v.indexOf('\n', i + 1)) n++;
    return n;
  }

  /** 1-based line number of a character offset. */
  function lineAt(v, pos) {
    let n = 1;
    for (let i = v.indexOf('\n'); i !== -1 && i < pos; i = v.indexOf('\n', i + 1)) n++;
    return n;
  }

  function gutterWanted(note) {
    if (!isEditable(note)) return false;
    const m = S.settings.lineNumbers;
    return m === 'all' || (m === 'script' && isScript(note));
  }

  function clearMirror() {
    clearTimeout(g.timer);
    g.timer = 0;
    els.gutterMirror.replaceChildren();
    g.blocks = [];
    g.text = [];
    g.tops = null;
    g.key = '';
    clearHl(); // the colouring layer holds note text too: the two are always emptied together
  }

  function clearRows() {
    els.gutter.replaceChildren();
    els.editor.style.removeProperty('--line-top');
    els.editor.style.removeProperty('--line-height');
    g.pool = [];
    g.rowN = [];
  }

  function gutterKey(cs, w) {
    return [w, cs.fontSize, cs.fontFamily, cs.fontWeight, cs.letterSpacing, cs.wordSpacing, cs.tabSize, cs.lineHeight, cs.paddingLeft, cs.paddingRight].join('|');
  }

  /** Re-reads the note and the setting: decides whether the gutter shows, its width and what the mirror holds. */
  function updateGutter() {
    const note = active();
    const id = note ? note.id : null;
    if (id !== g.noteId) { clearMirror(); g.noteId = id; }
    const want = gutterWanted(note);
    g.wrapped = want && !isScript(note);
    g.tooLong = '';
    let on = want;
    if (want) {
      g.lines = countLines(els.editor.value);
      if (g.wrapped && g.lines > GUTTER_WRAP_MAX) g.tooLong = 'lines';
      else if (g.wrapped && els.editor.value.length > GUTTER_WRAP_CHARS) g.tooLong = 'chars';
      if (g.tooLong) on = false;
    }
    g.on = on;
    if (on) {
      const digits = Math.max(2, String(g.lines).length);
      if (digits !== g.digits) {
        g.digits = digits;
        els.editorPane.style.setProperty('--gutter-w', `calc(${digits}ch + 1.5rem)`);
      }
      g.caret = lineAt(els.editor.value, els.editor.selectionStart);
      if (!g.wrapped) clearMirror();
    } else {
      clearMirror();
      clearRows();
      els.editorPane.style.removeProperty('--gutter-w');
      g.digits = 0;
    }
    els.editorPane.classList.toggle('has-gutter', on);
    if (on) drawGutter();
  }

  /** Wrapped notes: one block per line in the mirror, then each block's top. */
  function measureGutter() {
    clearTimeout(g.timer);
    g.timer = 0;
    g.last = performance.now();
    const ed = els.editor;
    const mirror = els.gutterMirror;
    if (g.hold || !g.on || !g.wrapped || !ed.clientWidth) { clearMirror(); return; }
    const cs = getComputedStyle(ed);
    const w = ed.clientWidth - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0);
    const st = mirror.style;
    for (const p of ['fontFamily', 'fontSize', 'fontStyle', 'fontWeight', 'fontVariant', 'fontStretch', 'letterSpacing', 'wordSpacing', 'tabSize', 'textIndent', 'textTransform', 'lineHeight', 'direction', 'whiteSpace', 'overflowWrap', 'wordBreak']) st[p] = cs[p];
    st.width = `${Math.max(0, w)}px`;
    st.setProperty('--mlh', cs.lineHeight);
    const lines = ed.value.split('\n');
    while (g.blocks.length > lines.length) g.blocks.pop().remove();
    const fresh = [];
    for (let i = 0; i < lines.length; i++) {
      if (i >= g.blocks.length) {
        const b = h('div');
        b.textContent = lines[i]; // text only, never markup
        g.blocks.push(b);
        fresh.push(b);
      } else if (g.text[i] !== lines[i]) {
        g.blocks[i].textContent = lines[i];
      }
    }
    if (fresh.length) mirror.append(...fresh);
    g.text = lines;
    const base = mirror.getBoundingClientRect().top;
    const tops = new Float64Array(lines.length);
    for (let i = 0; i < tops.length; i++) tops[i] = g.blocks[i].getBoundingClientRect().top - base;
    g.tops = tops;
    g.key = gutterKey(cs, ed.clientWidth);
  }

  /** At most about 5 measurements a second: the first one at once, the rest after the gap. */
  function scheduleMeasure() {
    if (!g.on || !g.wrapped || g.timer) return;
    const wait = GUTTER_MEASURE_GAP - (performance.now() - g.last);
    if (wait <= 0) { measureGutter(); return; }
    g.timer = setTimeout(() => { g.timer = 0; measureGutter(); scheduleGutterDraw(); }, wait);
  }

  function scheduleGutterDraw() {
    if (g.raf || !g.on) return;
    g.raf = requestAnimationFrame(drawGutter);
  }

  /**
   * The real distance between two lines of an unwrapped (script) note. The engine lays lines out on a 1/64 px grid,
   * so it can differ from the computed line height by a few thousandths of a pixel: over 20,000 lines that is a
   * whole row. When the text is taller than the box, the pitch is taken from the textarea's own height instead.
   * The gutter and the colouring layer both use this one measurement.
   */
  function scriptPitch(ed, cs, lh, padTop, lines) {
    const sh = ed.scrollHeight;
    if (sh > ed.clientHeight && lines > 1) {
      const p = (sh - padTop - (parseFloat(cs.paddingBottom) || 0)) / lines;
      if (p > lh * 0.95 && p < lh * 1.05) return p;
    }
    return lh;
  }

  /** Draws the numbers that can be seen, plus a little overscan. */
  function drawGutter() {
    g.raf = 0;
    if (!g.on || g.hold) return;
    const ed = els.editor;
    if (!ed.clientHeight || !ed.clientWidth) { clearRows(); clearMirror(); return; } // editor not on screen
    const cs = getComputedStyle(ed);
    let lh = parseFloat(cs.lineHeight);
    if (!(lh > 0)) lh = parseFloat(cs.fontSize) * 1.7;
    const padTop = parseFloat(cs.paddingTop) || 0;
    if (g.wrapped && (!g.tops || g.key !== gutterKey(cs, ed.clientWidth))) measureGutter();
    const st = ed.scrollTop;
    const view = ed.clientHeight;
    const gut = els.gutter;
    let currentTop = null;
    let used = 0;
    const put = (n, y) => {
      let row = g.pool[used];
      if (!row) {
        row = h('div', { class: 'ln' });
        g.pool.push(row);
        g.rowN.push(0);
        gut.appendChild(row);
      }
      if (g.rowN[used] !== n) { row.textContent = String(n); g.rowN[used] = n; }
      row.classList.toggle('cur', n === g.caret);
      if (n === g.caret) currentTop = y;
      row.style.top = `${y}px`;
      used++;
    };
    if (!g.wrapped) {
      const pitch = scriptPitch(ed, cs, lh, padTop, g.lines);
      const first = Math.max(0, Math.floor((st - padTop) / pitch) - GUTTER_OVERSCAN);
      const last = Math.min(g.lines - 1, Math.ceil((st + view - padTop) / pitch) + GUTTER_OVERSCAN);
      for (let k = first; k <= last; k++) put(k + 1, padTop + k * pitch - st);
    } else if (g.tops) {
      const tops = g.tops;
      const n = Math.min(g.lines, tops.length);
      const v0 = st - padTop;
      let lo = 0;
      let hi = n;
      while (lo < hi) { const mid = (lo + hi) >> 1; if (tops[mid] > v0 - lh) hi = mid; else lo = mid + 1; }
      for (let k = Math.max(0, lo - GUTTER_OVERSCAN); k < n && tops[k] <= v0 + view + lh * GUTTER_OVERSCAN; k++) put(k + 1, padTop + tops[k] - st);
    }
    while (g.pool.length > used) { g.pool.pop().remove(); g.rowN.pop(); }
    // Position the highlight from the same measurements as the gutter, including wrapped Markdown.
    if (currentTop === null) ed.style.removeProperty('--line-top');
    else {
      const height = g.wrapped && g.tops && g.caret < g.tops.length ? g.tops[g.caret] - g.tops[g.caret - 1] : lh;
      ed.style.setProperty('--line-top', currentTop + 'px');
      ed.style.setProperty('--line-height', height + 'px');
    }
  }

  function onGutterInput() {
    g.hold = false;
    const note = active();
    if (!gutterWanted(note)) return;
    const v = els.editor.value;
    const lines = countLines(v);
    const tooLong = isScript(note) ? '' : lines > GUTTER_WRAP_MAX ? 'lines' : v.length > GUTTER_WRAP_CHARS ? 'chars' : '';
    if (tooLong !== g.tooLong || (g.on && Math.max(2, String(lines).length) !== g.digits)) { updateGutter(); updateHl(); return; }
    g.lines = lines;
    g.caret = lineAt(v, els.editor.selectionStart);
    scheduleMeasure();
    scheduleGutterDraw();
  }

  function onGutterCaret() {
    if (!g.on) return;
    const c = lineAt(els.editor.value, els.editor.selectionStart);
    if (c === g.caret) return;
    g.caret = c;
    scheduleGutterDraw();
  }

  // ------------------------------------------------------ syntax colouring layer
  //
  // A static <pre> behind the editor draws the note's text in colour at the same place as the editor's own text, which
  // is transparent while the layer shows. Script notes do not wrap, so each line is one row, and only the rows on
  // screen (plus a little overscan) exist. Everything the layer knows lives in `hl`; clearHl() empties it all, and
  // clearMirror() calls it, so the layer is emptied on every path the gutter's measuring copy is: lock, note switch,
  // delete, language change, setting off, printing, editor off screen.
  //
  // Tokenizer states are remembered for every 200th line (`sts`) next to those lines' offsets (`offs`). To draw from
  // line L the nearest remembered line at or before L is tokenized forward (at most 200 lines, a "chunk"). Chunks keep
  // offsets and tokens only, never the text, which is sliced from the editor's own value when needed. An edit forgets
  // everything from its first changed line (found from the beforeinput caret; unknown edits forget from line 0).
  // Catching up to a viewport far past the remembered lines happens in slices of HL_SLICE_CHUNKS chunks (5,000 lines)
  // per timer tick (about a millisecond of work each); until then those rows are drawn uncoloured.
  const HL_STEP = 200;
  const HL_MAX_LINES = 200000;
  const HL_SLICE_CHUNKS = 25;
  const HL_SYNC_CHUNKS = 6; // a gap this small is filled before drawing; a bigger one is caught up in slices
  const HL_OVERSCAN = 3;
  const HL_CHUNK_CACHE = 48;
  const HL_TOKEN_TYPES = new Set(['comment', 'string', 'keyword', 'number', 'constant', 'tag', 'attr', 'section', 'variable']);
  const HL_SIMPLE_EDITS = new Set(['insertText', 'insertLineBreak', 'insertParagraph', 'insertFromPaste', 'insertCompositionText', 'deleteContentBackward', 'deleteContentForward', 'deleteByCut']);
  const hl = {
    on: false, lang: '', noteId: null, lines: 1, len: 0,
    offs: [0], sts: [highlight.initialState()], chunks: new Map(), rows: new Map(),
    box: null, rowFirst: -1, rowLast: -1, dirtyFrom: Infinity, dirtyLines: new Set(), pending: null,
    want: 0, buildTimer: 0, matchRaf: 0, match: null, marks: new Map(), key: '', pitch: '', sbw: -1, sbh: -1,
  };

  /** Clears the layer after a failure and logs the error's name only, never note text. */
  function hlFailed(err) {
    clearHl();
    console.error('highlight failed', err && err.name);
  }

  /** The class shows the layer and makes the editor's own text transparent, so it is added only once a row is drawn. */
  function showHl() {
    if (hl.on && hl.box && hl.box.firstChild) els.editorPane.classList.add('hl-on');
  }

  /** Empties the layer and forgets everything about the text. Safe to call at any time; it never throws. */
  function clearHl() {
    try { els.editorPane.classList.remove('hl-on'); } catch (e) { /* nothing more can be done */ }
    hl.on = false;
    try { clearTimeout(hl.buildTimer); cancelAnimationFrame(hl.matchRaf); } catch (e) { /* ignore */ }
    hl.buildTimer = 0;
    hl.matchRaf = 0;
    try { els.hl.replaceChildren(); } catch (e) { /* ignore */ }
    hl.box = null;
    hl.rows = new Map();
    hl.chunks = new Map();
    hl.offs = [0];
    hl.sts = [highlight.initialState()];
    hl.marks = new Map();
    hl.match = null;
    hl.dirtyLines = new Set();
    hl.dirtyFrom = Infinity;
    hl.pending = null;
    hl.rowFirst = -1;
    hl.rowLast = -1;
    hl.noteId = null;
    hl.lang = '';
    hl.key = '';
    hl.pitch = '';
    hl.sbw = -1;
    hl.sbh = -1;
    hl.len = 0;
    hl.lines = 1;
  }

  function hlWanted(note) {
    return !!note && isEditable(note) && isScript(note) && note.lang !== 'plain' && S.settings.syntaxColors
      && !g.hold && highlight.LANGUAGE_IDS.includes(note.lang) && !els.editor.hidden
      && !(window.matchMedia && window.matchMedia('(forced-colors: active)').matches); // CSS hides the layer there
  }

  /** Forget everything from `line` on (its start offset and state, and so everything before it, stay valid). */
  function hlInvalidate(line) {
    const c = Math.floor(line / HL_STEP);
    if (hl.offs.length > c + 1) hl.offs.length = c + 1;
    if (hl.sts.length > c + 1) hl.sts.length = c + 1;
    for (const k of [...hl.chunks.keys()]) if (k >= c) hl.chunks.delete(k);
    if (line < hl.dirtyFrom) hl.dirtyFrom = line;
  }

  /** Remembers the offsets of every 200th line up to chunk c. False when the text has fewer lines. */
  function hlExtendOffs(v, c) {
    while (hl.offs.length <= c) {
      let pos = hl.offs[hl.offs.length - 1];
      for (let i = 0; i < HL_STEP; i++) {
        const e = v.indexOf('\n', pos);
        if (e < 0) return false;
        pos = e + 1;
      }
      hl.offs.push(pos);
    }
    return true;
  }

  /** Tokenizes chunk c (its offset and state must be remembered). A full chunk also remembers where the next one starts. */
  function hlCompute(v, c) {
    const starts = [];
    const ends = [];
    const toks = [];
    const ins = [];
    let pos = hl.offs[c];
    let st = hl.sts[c];
    let full = true;
    for (let i = 0; i < HL_STEP; i++) {
      let e = v.indexOf('\n', pos);
      const lastLine = e < 0;
      if (lastLine) e = v.length;
      const r = highlight.tokenizeLine(hl.lang, v.slice(pos, e), st);
      starts.push(pos);
      ends.push(e);
      toks.push(r.tokens);
      ins.push(st);
      st = r.state;
      if (lastLine) { full = false; break; }
      pos = e + 1;
    }
    if (full) {
      if (hl.offs.length === c + 1) hl.offs.push(pos);
      if (hl.sts.length === c + 1) hl.sts.push(st);
    }
    return { starts, ends, toks, ins };
  }

  /** Makes sure the state at the start of chunk c is known, tokenizing at most maxChunks chunks to get there. */
  function hlEnsureStates(v, c, maxChunks) {
    if (hl.sts.length > c) return true;
    if (c - (hl.sts.length - 1) > maxChunks) return false;
    while (hl.sts.length <= c) {
      const k = hl.sts.length - 1;
      if (!hlExtendOffs(v, k)) return false;
      const before = hl.sts.length;
      hlCompute(v, k);
      if (hl.sts.length === before) return false; // the text ended
    }
    return true;
  }

  /** Chunk c with tokens, or null when its state is not known yet (the caller draws it uncoloured). */
  function hlChunk(v, c) {
    let ch = hl.chunks.get(c);
    if (ch) return ch;
    if (!hlExtendOffs(v, c) || !hlEnsureStates(v, c, HL_SYNC_CHUNKS)) return null;
    ch = hlCompute(v, c);
    if (hl.chunks.size >= HL_CHUNK_CACHE) hl.chunks.clear();
    hl.chunks.set(c, ch);
    return ch;
  }

  /** Where the lines of chunk c start and end, without tokens. Null when the text has no such chunk. */
  function hlPlainChunk(v, c) {
    if (!hlExtendOffs(v, c)) return null;
    const starts = [];
    const ends = [];
    let pos = hl.offs[c];
    for (let i = 0; i < HL_STEP; i++) {
      let e = v.indexOf('\n', pos);
      const lastLine = e < 0;
      if (lastLine) e = v.length;
      starts.push(pos);
      ends.push(e);
      if (lastLine) break;
      pos = e + 1;
    }
    return { starts, ends, toks: null, ins: null };
  }

  /** A lower bound for the line holding offset pos, from the remembered offsets (at most 200 newlines are counted). */
  function hlLineBound(v, pos) {
    const offs = hl.offs;
    let lo = 0;
    let hi = offs.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (offs[mid] <= pos) lo = mid; else hi = mid - 1;
    }
    let line = lo * HL_STEP;
    let p = offs[lo];
    for (let i = 0; i < HL_STEP; i++) {
      const e = v.indexOf('\n', p);
      if (e < 0 || e >= pos) break;
      line++;
      p = e + 1;
    }
    return line;
  }

  /** One row: the line's text as text nodes and <span class="tok-…"> elements, never markup. */
  function hlRow(text, toks, marks) {
    const row = h('div', { class: 'hl-row' });
    const piece = (s, e, type, mark) => {
      if (e <= s) return;
      const str = text.slice(s, e);
      if (!type && !mark) row.appendChild(document.createTextNode(str));
      else row.appendChild(h('span', { class: [type ? `tok-${type}` : '', mark ? 'hl-match' : ''].filter(Boolean).join(' ') }, str));
    };
    const push = (s, e, type) => {
      let a = s;
      if (marks) {
        for (const m of marks) {
          if (m >= a && m < e) { piece(a, m, type, false); piece(m, m + 1, type, true); a = m + 1; }
        }
      }
      piece(a, e, type, false);
    };
    let pos = 0;
    if (toks) {
      for (const t of toks) {
        push(pos, t.start, '');
        push(t.start, t.end, HL_TOKEN_TYPES.has(t.type) ? t.type : '');
        pos = t.end;
      }
    }
    push(pos, text.length, '');
    return row;
  }

  /** Copies the editor's text metrics to the layer when they change, and keeps it clear of the editor's scrollbars. */
  function hlSyncStyle(ed, cs, pitch) {
    const key = [cs.fontFamily, cs.fontSize, cs.fontWeight, cs.fontStyle, cs.letterSpacing, cs.wordSpacing, cs.tabSize, cs.lineHeight].join('|');
    if (key !== hl.key) {
      hl.key = key;
      const st = els.hl.style;
      for (const p of ['fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'letterSpacing', 'wordSpacing', 'tabSize', 'lineHeight']) st[p] = cs[p];
    }
    const p = `${pitch}px`;
    if (p !== hl.pitch) { hl.pitch = p; els.hl.style.setProperty('--hl-pitch', p); }
    const sbw = ed.offsetWidth - ed.clientWidth;
    const sbh = ed.offsetHeight - ed.clientHeight;
    if (sbw !== hl.sbw) { hl.sbw = sbw; els.hl.style.right = `${sbw}px`; }
    if (sbh !== hl.sbh) { hl.sbh = sbh; els.hl.style.bottom = `${sbh}px`; }
  }

  /** Draws the visible rows. Rows below dirtyFrom (and the dirty ones) are rebuilt; the others are only moved. */
  function drawHl() {
    try {
      drawHlRows();
      showHl();
    } catch (err) { hlFailed(err); }
  }

  function drawHlRows() {
    if (!hl.on) return;
    const ed = els.editor;
    if (!ed.clientHeight || !ed.clientWidth) { clearHl(); return; } // editor not on screen
    const cs = getComputedStyle(ed);
    let lh = parseFloat(cs.lineHeight);
    if (!(lh > 0)) lh = parseFloat(cs.fontSize) * 1.7;
    const padTop = parseFloat(cs.paddingTop) || 0;
    const padLeft = parseFloat(cs.paddingLeft) || 0;
    const pitch = scriptPitch(ed, cs, lh, padTop, hl.lines);
    hlSyncStyle(ed, cs, pitch);
    const st = ed.scrollTop;
    const first = Math.max(0, Math.floor((st - padTop) / pitch) - HL_OVERSCAN);
    const last = Math.min(hl.lines - 1, Math.ceil((st + ed.clientHeight - padTop) / pitch) + HL_OVERSCAN);
    if (!hl.box) { hl.box = h('div', { class: 'hl-rows' }); els.hl.appendChild(hl.box); }
    hl.box.style.top = `${padTop + first * pitch - st}px`;
    hl.box.style.left = `${padLeft - ed.scrollLeft}px`;
    const rebuildAll = hl.dirtyFrom !== Infinity || hl.dirtyLines.size > 0;
    if (!rebuildAll && first === hl.rowFirst && last === hl.rowLast) return; // only moved
    let v = null;
    const rows = [];
    const fresh = new Map();
    let plain = false;
    let needChunk = -1;
    for (let k = first; k <= last; k++) {
      const old = hl.rows.get(k);
      if (old && k < hl.dirtyFrom && !hl.dirtyLines.has(k)) { rows.push(old); fresh.set(k, old); continue; }
      if (v === null) v = ed.value;
      const c = Math.floor(k / HL_STEP);
      let ch = hlChunk(v, c);
      if (!ch) {
        ch = hlPlainChunk(v, c);
        if (ch) { plain = true; needChunk = Math.max(needChunk, c); }
      }
      const j = k - c * HL_STEP;
      if (!ch || j >= ch.starts.length) break; // past the end of the text
      const row = hlRow(v.slice(ch.starts[j], ch.ends[j]), ch.toks ? ch.toks[j] : null, hl.marks.get(k) || null);
      rows.push(row);
      fresh.set(k, row);
    }
    hl.rows = fresh;
    hl.box.replaceChildren(...rows);
    hl.rowFirst = first;
    hl.rowLast = last;
    hl.dirtyFrom = Infinity;
    hl.dirtyLines.clear();
    if (plain) {
      hl.want = needChunk;
      if (!hl.buildTimer) hl.buildTimer = setTimeout(hlBuildStep, 0);
    }
  }

  /** One slice of catching up: tokenizes up to 5,000 lines towards the viewport, then redraws or schedules the next slice (a timer, so catching up does not wait for frames). */
  function hlBuildStep() {
    hl.buildTimer = 0;
    try { hlBuildSlice(); } catch (err) { hlFailed(err); }
  }

  function hlBuildSlice() {
    if (!hl.on) return;
    const v = els.editor.value;
    if (v.length !== hl.len) return; // an edit is about to rebuild everything anyway
    let n = 0;
    while (hl.sts.length <= hl.want && n < HL_SLICE_CHUNKS) {
      const k = hl.sts.length - 1;
      if (!hlExtendOffs(v, k)) break;
      const before = hl.sts.length;
      hlCompute(v, k);
      if (hl.sts.length === before) break;
      n++;
    }
    if (hl.sts.length > hl.want) {
      hl.dirtyFrom = 0; // the rows drawn uncoloured are redrawn
      drawHl();
    } else if (n === HL_SLICE_CHUNKS) {
      hl.buildTimer = setTimeout(hlBuildStep, 0);
    }
  }

  /** Decides whether the layer shows for the open note, and (re)builds it from scratch when it does. */
  function updateHl() {
    try { updateHlNow(); } catch (err) { hlFailed(err); }
  }

  function updateHlNow() {
    const note = active();
    const ed = els.editor;
    if (!hlWanted(note) || !ed.clientHeight || !ed.clientWidth) { if (hl.on || hl.noteId) clearHl(); return; }
    const v = ed.value;
    const lines = g.on && !g.wrapped && g.noteId === note.id ? g.lines : countLines(v);
    if (lines > HL_MAX_LINES) { if (hl.on || hl.noteId) clearHl(); return; }
    if (!hl.on || hl.noteId !== note.id || hl.lang !== note.lang) clearHl();
    hl.noteId = note.id;
    hl.lang = note.lang;
    hl.lines = lines;
    hl.len = v.length;
    hlInvalidate(0);
    hl.on = true;
    drawHl();
    scheduleBracket();
  }

  /** The line the edit about to happen starts on is remembered, so its input event forgets only from there. */
  function onHlBeforeInput(e) {
    if (!hl.on) return;
    if (!HL_SIMPLE_EDITS.has(e.inputType)) { hl.pending = 0; return; } // any other (unknown) input type forgets from line 0
    hl.pending = hlLineBound(els.editor.value, Math.max(0, els.editor.selectionStart - 1));
  }

  function onHlInput() {
    try { onHlInputNow(); } catch (err) { hlFailed(err); }
  }

  function onHlInputNow() {
    const note = active();
    if (!hlWanted(note)) { if (hl.on || hl.noteId) clearHl(); return; }
    if (!hl.on) { updateHl(); return; }
    const v = els.editor.value;
    const lines = g.on && !g.wrapped ? g.lines : countLines(v);
    if (lines > HL_MAX_LINES) { clearHl(); return; }
    hl.lines = lines;
    hl.len = v.length;
    hlInvalidate(hl.pending === null ? 0 : hl.pending);
    hl.pending = null;
    drawHl();
    scheduleBracket();
  }

  function onHlScroll() {
    if (hl.on) drawHl();
  }

  /** The editor was resized or shown again: redraw, or build the layer if it should show and does not. */
  function hlRefresh() {
    if (hl.on) drawHl();
    else if (hlWanted(active())) updateHl();
  }

  // Matching bracket: the two brackets get an outline in the layer. One search per animation frame.
  function scheduleBracket() {
    if (!hl.on || hl.matchRaf) return;
    hl.matchRaf = requestAnimationFrame(updateBracket);
  }

  /** The line and column of offset pos, and the chunk its line is in. */
  function hlLocate(v, pos) {
    for (;;) {
      const next = hl.offs.length;
      if (!hlExtendOffs(v, next) || hl.offs[next] > pos) break;
    }
    const line = hlLineBound(v, pos);
    const c = Math.floor(line / HL_STEP);
    let start = hl.offs[c];
    for (let i = c * HL_STEP; i < line; i++) start = v.indexOf('\n', start) + 1;
    return { line, column: pos - start, c };
  }

  function hlFindMatch(v, pos) {
    const bracket = (ch) => ch === '(' || ch === ')' || ch === '[' || ch === ']' || ch === '{' || ch === '}';
    if (!bracket(v[pos - 1]) && !bracket(v[pos])) return null;
    const at = hlLocate(v, pos);
    if (!hlEnsureStates(v, at.c, HL_SYNC_CHUNKS)) return null;
    const chunkOf = (i) => (i >= 0 && i < hl.lines ? hlChunk(v, Math.floor(i / HL_STEP)) : null);
    const getLine = (i) => {
      const ch = chunkOf(i);
      const j = i - Math.floor(i / HL_STEP) * HL_STEP;
      return ch && j < ch.starts.length ? v.slice(ch.starts[j], ch.ends[j]) : null;
    };
    const stateAt = (i) => {
      const ch = chunkOf(i);
      const j = i - Math.floor(i / HL_STEP) * HL_STEP;
      return ch && j < ch.ins.length ? ch.ins[j] : undefined;
    };
    return highlight.matchBracket(getLine, hl.lines, at.line, at.column, hl.lang, stateAt);
  }

  function updateBracket() {
    hl.matchRaf = 0;
    try { updateBracketNow(); } catch (err) { hlFailed(err); }
  }

  function updateBracketNow() {
    if (!hl.on) return;
    const ed = els.editor;
    let next = null;
    if (ed.selectionStart === ed.selectionEnd) next = hlFindMatch(ed.value, ed.selectionStart);
    const old = hl.match;
    const same = (a, b) => (a === null && b === null) || (a !== null && b !== null
      && a.open.line === b.open.line && a.open.column === b.open.column && a.close.line === b.close.line && a.close.column === b.close.column);
    if (same(old, next)) return;
    for (const m of [old, next]) if (m) { hl.dirtyLines.add(m.open.line); hl.dirtyLines.add(m.close.line); }
    hl.match = next;
    hl.marks = new Map();
    if (next) {
      for (const p of [next.open, next.close]) {
        const cols = hl.marks.get(p.line) || [];
        cols.push(p.column);
        cols.sort((a, b) => a - b);
        hl.marks.set(p.line, cols);
      }
    }
    drawHl();
  }

  function toggleSyntaxColors() {
    S.settings.syntaxColors = !S.settings.syntaxColors;
    saveSettings();
    updateHl();
    toast(S.settings.syntaxColors ? 'Syntax colouring on.' : 'Syntax colouring off.');
  }

  function lineNumbersTitle() {
    const m = S.settings.lineNumbers;
    const name = m === 'all' ? 'every note' : m === 'off' ? 'off' : 'script notes only';
    const hidden = g.tooLong === 'chars' ? ' (hidden in this note: too long to measure)' : g.tooLong ? ' (hidden in this note: more than 3,000 lines)' : '';
    return `Line numbers: ${name}${hidden} (change)`;
  }

  function cycleLineNumbers() {
    const a = store.LINE_NUMBERS;
    S.settings.lineNumbers = a[(a.indexOf(S.settings.lineNumbers) + 1) % a.length];
    saveSettings();
    updateGutter();
    updateHl(); // updateGutter empties the layer of a script note
    const m = S.settings.lineNumbers;
    toast(`Line numbers: ${m === 'all' ? 'every note' : m === 'off' ? 'off' : 'script notes only'}.`);
  }

  const LIST_CAP = 500;
  const LOOSE_RESERVE = 50; // rows kept for the newest notes without a folder, so open folders cannot use up the cap
  const isFlatList = () => !!(S.query.trim() || S.tag);
  let treeRows = [];
  let treeFocusKey = null; // { kind: 'folder', path } | { kind: 'note', id }

  const keyMatchesRow = (key, row) => !!key && row.kind === key.kind && (row.kind === 'folder' ? row.path === key.path : row.id === key.id);

  /** One sidebar note row. In tree mode (`treeMeta` set) the `<li>` is a focusable WAI-ARIA `treeitem` and draggable. */
  function noteRow(n, q, grouped, treeMeta = null) {
    const m = metaOf(n);
    const mark = workspaceUI.icon(n.pinned ? 'pin' : n.cipher ? 'lock' : isScript(n) ? 'code' : 'note');
    const scriptMark = isScript(n) && (n.pinned || n.cipher); // the pin or lock takes the mark column; the title then carries the script sign
    const extra = [];
    if (q && m.body != null) {
      const idx = m.body.toLowerCase().indexOf(q.toLowerCase());
      if (idx >= 0) {
        const from = Math.max(0, idx - 12);
        extra.push(h('span', { class: 'snippet' },
          (from > 0 ? '…' : '') + m.body.slice(from, idx).replace(/\s+/g, ' '),
          h('mark', null, m.body.slice(idx, idx + q.length)),
          m.body.slice(idx + q.length, idx + q.length + 40).replace(/\s+/g, ' ')));
      }
    } else if (m.tags.length) {
      extra.push(h('span', { class: 'snippet' }, m.tags.slice(0, 3).map((t) => `#${t}`).join(' ')));
    }
    const linked = platform.isDesktop && !!n.file;
    const states = [grouped && n.folder && `in ${n.folder}`, n.pinned && 'pinned', n.cipher && (isLocked(n) ? 'encrypted, locked' : 'encrypted, unlocked'), isScript(n) && `script, ${langName(n)}`, linked && 'linked to a file'].filter(Boolean).join(', ');
    // In the flat (search or tag) list there are no headers, so the row names its full folder path.
    const folderTag = !grouped && n.folder ? h('span', { class: 'note-folder' }, n.folder) : null;
    const content = [
      h('span', { class: 'note-mark', 'aria-hidden': 'true' }, mark),
      h('span', { class: 'note-title' }, scriptMark ? h('span', { class: 'note-file', 'aria-hidden': 'true' }, '›') : null, linked ? h('span', { class: 'note-file', 'aria-hidden': 'true' }, '⇄') : null, m.title,
        !treeMeta && states ? h('span', { class: 'sr-only' }, ` (${states})`) : null),
      h('span', { class: 'note-meta' }, h('span', null, T.relativeTime(n.updated)), folderTag, extra),
    ];
    let li;
    if (treeMeta) {
      const active = n.id === S.activeId;
      li = h('li', {
        class: n.folder ? 'note-row in-folder' : 'note-row',
        role: 'treeitem',
        'aria-level': String(treeMeta.level),
        'aria-posinset': String(treeMeta.posInSet),
        'aria-setsize': String(treeMeta.setSize),
        'aria-selected': String(active),
        'aria-label': states ? `${m.title}, ${states}` : m.title,
        tabindex: '-1',
        'data-id': n.id,
        'data-group': n.folder,
      },
      h('div', { class: 'note-item', 'data-id': n.id }, content),
      h('button', { type: 'button', class: 'note-del', tabindex: '-1', 'aria-hidden': 'true', 'data-id': n.id, title: `Delete ${m.title}` }, '×'));
    } else {
      li = h('li', { class: 'note-row', 'data-id': n.id },
        h('button', {
          type: 'button',
          class: 'note-item',
          'data-id': n.id,
          'aria-current': String(n.id === S.activeId),
        }, content),
        h('button', { type: 'button', class: 'note-del', 'data-id': n.id, 'aria-label': `Delete ${m.title}` }, '×'));
    }
    // draggable is not in the h() allow-list and the allow-list is deliberately not widened: it is set as a property, and the value is a fixed boolean, never data.
    if (grouped) li.draggable = true;
    return li;
  }

  // A tab is just a shortcut to a live note. Closing it never deletes or unlinks the note.
  let tabIds = [];

  function clearWorkspace() {
    disk.reset();
    browserLinks.clear();
    renderBrowserFile();
    applyPreviewFont('');
    tabIds = [];
    $('open-notes').replaceChildren();
    $('outline').replaceChildren();
    delete $('outline').dataset.id;
    $('outline').hidden = true;
  }

  function renderTabs() {
    renderBrowserFile();
    $('btn-pdf').disabled = !isEditable(active());
    tabIds = workspace.openTabs(tabIds, S.activeId, noteExists);
    $('btn-history').disabled = !isEditable(active());
    const tabs = $('open-notes');
    const old = new Map(Array.from(tabs.children, (node) => [node.dataset.tab, node]));
    for (const id of tabIds) {
      const n = noteById(id);
      const title = titleOf(n);
      const symbol = n.cipher ? 'lock' : isScript(n) ? 'code' : 'note';
      const current = id === S.activeId;
      const closable = tabIds.length > 1;
      const node = old.get(id);
      old.delete(id);
      if (node && node.firstChild.title === title && node.querySelector('use').getAttribute('href') === '#icon-' + symbol &&
          node.firstChild.hasAttribute('aria-current') === current && (node.childElementCount > 1) === closable) continue;
      const next = workspaceUI.tab({ id, title, symbol, current, closable });
      if (node) node.replaceWith(next); else tabs.append(next);
      if (current) next.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
    for (const node of old.values()) node.remove();
  }

  function changeTab(e) {
    const tab = e.target.closest('[data-tab]');
    if (!tab || appLocked()) return;
    if (!e.target.closest('.tab-close')) { openNote(tab.dataset.tab); return; }
    const next = workspace.closeTab(tabIds, S.activeId, tab.dataset.tab);
    tabIds = next.ids;
    if (next.active !== S.activeId) openNote(next.active);
    else {
      renderTabs();
      $('open-notes').querySelector('[aria-current]')?.focus();
    }
  }

  function toggleOutline() {
    const el = $('outline');
    el.hidden = !el.hidden;
    $('btn-outline').setAttribute('aria-expanded', String(!el.hidden));
    renderPreview();
    refreshEditorLayout();
    if (el.hidden) $('btn-outline').focus();
    else el.querySelector('button')?.focus();
  }

  function jumpToHeading(line) {
    if (refCoversEditor()) closeRef({ focus: false });
    if (paneLayout().view === 'preview') setView('edit');
    if (!$('outline').hidden && narrow.matches) toggleOutline();
    gotoLine(line);
  }

  function renderOutline(note, blocks) {
    const el = $('outline');
    if (el.hidden || els.app.classList.contains('zen')) { el.replaceChildren(); return; }
    if (!isEditable(note) || isScript(note)) {
      el.replaceChildren(h('button', { type: 'button', class: 'outline-dismiss' }, 'Close outline'),
        h('p', null, isScript(note) && isEditable(note) ? 'Outline is available for Markdown notes.' : 'Open an unlocked note to see its outline.'));
      el.firstChild.addEventListener('click', toggleOutline);
      return;
    }
    const body = bodyOf(note);
    const links = Array.from(new Set(metaOf(note).links)).slice(0, 40).map(findNoteByTitle)
      .filter(Boolean).map((n) => ({ id: n.id, title: titleOf(n) }));
    const currentTask = el.contains(document.activeElement) && document.activeElement.dataset.task;
    const top = el.scrollTop;
    const sameNote = el.dataset.id === note.id;
    el.dataset.id = note.id;
    el.replaceChildren(...workspaceUI.outline({
      headings: T.headings(body), tasks: workspace.outlineTasks(blocks, body), links,
      jump: jumpToHeading, toggle: toggleTaskLine, close: toggleOutline,
      open: (id) => { if (narrow.matches) toggleOutline(); openNote(id); },
    }));
    el.scrollTop = sameNote ? top : 0;
    if (sameNote && currentTask) el.querySelector('[data-task="' + currentTask + '"]')?.focus({ preventScroll: true });
  }

  function renderList() {
    if (appLocked()) return;
    renderRef(); // the reference pane follows its note: every change to a note comes through here or through renderPreview
    renderTabs();
    dragId = null; // a drag cannot outlive the rows it started from
    const list = visibleNotes();
    const q = S.query.trim();
    const flat = isFlatList();
    const hadFocus = !flat && els.noteList.contains(document.activeElement);
    const frag = document.createDocumentFragment();
    treeRows = [];
    let focusTarget = null;
    if (!list.length) {
      els.noteList.removeAttribute('role');
      els.noteList.removeAttribute('aria-label');
      frag.append(h('li', { class: 'empty-list' }, S.query || S.tag ? 'No notes match. Clear the filter, or press Alt+N to start one.' : 'No notes yet. Press Alt+N to start one.'));
      els.noteList.replaceChildren(frag);
      els.filterRow.hidden = !S.tag;
      els.filterLabel.textContent = S.tag ? `Tagged #${S.tag}` : '';
      return;
    }
    let rows = 0;
    let omitted = 0;
    if (flat) {
      els.noteList.removeAttribute('role');
      els.noteList.removeAttribute('aria-label');
      for (const n of list) {
        if (rows < LIST_CAP) { frag.append(noteRow(n, q, false)); rows += 1; } else omitted += 1;
      }
    } else {
      els.noteList.setAttribute('role', 'tree');
      els.noteList.setAttribute('aria-label', 'Notes');
      const tree = folders.buildTree(list, S.settings.collapsedFolders);
      const folderLimit = LIST_CAP - Math.min(LOOSE_RESERVE, tree.loose.length);
      const looseShown = tree.loose.slice(0, Math.max(0, LIST_CAP - Math.min(folderLimit, list.length - tree.loose.length)));
      const topSize = tree.folders.length + looseShown.length;

      const renderFolder = (node, level, posInSet, setSize, parentIndex) => {
        const open = !node.collapsed;
        const myIndex = treeRows.length;
        const entry = {
          kind: 'folder',
          path: node.path,
          name: node.name,
          level,
          posInSet,
          setSize,
          expanded: open,
          hasChildren: false,
          parentIndex,
          el: null,
        };
        treeRows.push(entry);
        let groupEl = null;
        if (open) {
          const shownNotes = [];
          for (const n of node.notes) {
            if (rows < folderLimit) { shownNotes.push(n); rows += 1; } else omitted += 1;
          }
          const childCount = node.children.length + shownNotes.length;
          entry.hasChildren = childCount > 0;
          if (childCount > 0) {
            groupEl = h('ul', { class: 'folder-group', role: 'group' });
            for (let i = 0; i < node.children.length; i++) {
              groupEl.append(renderFolder(node.children[i], level + 1, i + 1, childCount, myIndex));
            }
            for (let i = 0; i < shownNotes.length; i++) {
              const n = shownNotes[i];
              const meta = { level: level + 1, posInSet: node.children.length + i + 1, setSize: childCount };
              const noteEl = noteRow(n, q, true, meta);
              treeRows.push({
                kind: 'note',
                id: n.id,
                folder: n.folder,
                level: meta.level,
                posInSet: meta.posInSet,
                setSize: meta.setSize,
                parentIndex: myIndex,
                el: noteEl,
              });
              groupEl.append(noteEl);
            }
          }
        }
        const li = h('li', {
          class: 'folder-li',
          role: 'treeitem',
          'aria-expanded': String(open),
          'aria-level': String(level),
          'aria-posinset': String(posInSet),
          'aria-setsize': String(setSize),
          'aria-label': `${node.name}, ${plural(node.count, 'note')}`,
          tabindex: '-1',
          'data-folder': node.path,
          'data-group': node.path,
          'data-depth': String(level),
        },
        h('div', { class: 'folder-head', 'data-folder': node.path },
          h('span', { class: 'folder-caret', 'aria-hidden': 'true' }, open ? '▾' : '▸'),
          h('span', { class: 'folder-name' }, node.name),
          h('span', { class: 'count' }, node.count)),
        groupEl);
        entry.el = li;
        return li;
      };

      for (let i = 0; i < tree.folders.length; i++) {
        frag.append(renderFolder(tree.folders[i], 1, i + 1, topSize, -1));
      }
      let looseRendered = 0;
      for (let i = 0; i < tree.loose.length; i++) {
        const n = tree.loose[i];
        if (rows < LIST_CAP) {
          rows += 1;
          looseRendered += 1;
          const meta = { level: 1, posInSet: tree.folders.length + looseRendered, setSize: topSize };
          const noteEl = noteRow(n, q, true, meta);
          treeRows.push({
            kind: 'note',
            id: n.id,
            folder: '',
            level: 1,
            posInSet: meta.posInSet,
            setSize: topSize,
            parentIndex: -1,
            el: noteEl,
          });
          frag.append(noteEl);
        } else {
          omitted += 1;
        }
      }
      // Adjust top-level setsize if fewer loose notes fit than originally estimated.
      const actualTopSize = tree.folders.length + looseRendered;
      if (actualTopSize !== topSize) {
        for (const r of treeRows) {
          if (r.level === 1 && r.el) {
            r.setSize = actualTopSize;
            r.el.setAttribute('aria-setsize', String(actualTopSize));
          }
        }
      }
      // Roving tabindex: exactly one treeitem is in the tab order.
      if (treeRows.length) {
        let pick = treeFocusKey ? treeRows.find((r) => keyMatchesRow(treeFocusKey, r)) : null;
        if (!pick && S.activeId) pick = treeRows.find((r) => r.kind === 'note' && r.id === S.activeId);
        if (!pick) pick = treeRows[0];
        if (pick && pick.el) {
          pick.el.setAttribute('tabindex', '0');
          treeFocusKey = pick.kind === 'folder' ? { kind: 'folder', path: pick.path } : { kind: 'note', id: pick.id };
          focusTarget = pick.el;
        }
      }
    }
    if (omitted) {
      frag.append(h('li', { class: 'empty-list', role: flat ? null : 'none' }, omitted === 1
        ? '1 more note not shown. Search to find it.'
        : `${omitted} more notes not shown. Search to find them.`));
    }
    els.noteList.replaceChildren(frag);
    if (hadFocus && !appLocked() && focusTarget) focusTarget.focus({ preventScroll: true });
    els.filterRow.hidden = !S.tag;
    els.filterLabel.textContent = S.tag ? `Tagged #${S.tag}` : '';
  }

  // ---------------------------------------------------------------- folders

  function setRovingFocus(row, { focus = true } = {}) {
    if (!row || !row.el) return;
    for (const r of treeRows) {
      if (r.el) r.el.setAttribute('tabindex', r === row ? '0' : '-1');
    }
    treeFocusKey = row.kind === 'folder' ? { kind: 'folder', path: row.path } : { kind: 'note', id: row.id };
    if (focus) {
      row.el.focus();
      if (typeof row.el.scrollIntoView === 'function') row.el.scrollIntoView({ block: 'nearest' });
    }
  }

  function focusTreeKey(key) {
    const row = treeRows.find((r) => keyMatchesRow(key, r));
    if (row) setRovingFocus(row, { focus: true });
    return !!row;
  }

  /** Forget closed-state for folders that no longer exist. Always a new array: the settings object never shares one. */
  function pruneCollapsed() {
    const live = folders.allFolderPaths(S.notes);
    S.settings.collapsedFolders = S.settings.collapsedFolders.filter((path) => live.has(path));
  }

  function setFolderOpen(path, open, { focus = false } = {}) {
    if (!folders.allFolderPaths(S.notes).has(path)) return;
    const closed = S.settings.collapsedFolders;
    const isClosed = closed.includes(path);
    if (open && isClosed) S.settings.collapsedFolders = closed.filter((x) => x !== path);
    else if (!open && !isClosed) S.settings.collapsedFolders = [...closed, path];
    else {
      if (focus) focusTreeKey({ kind: 'folder', path });
      return;
    }
    treeFocusKey = { kind: 'folder', path };
    pruneCollapsed();
    saveSettings();
    renderList();
    if (focus) focusTreeKey({ kind: 'folder', path });
  }

  function toggleFolder(path, { focus = true } = {}) {
    if (!folders.allFolderPaths(S.notes).has(path)) return;
    const open = S.settings.collapsedFolders.includes(path);
    setFolderOpen(path, open, { focus });
  }

  function expandFolder(path) {
    if (!path) return;
    const anc = new Set(folders.ancestors(path));
    if (!anc.size) return;
    if (S.settings.collapsedFolders.some((x) => anc.has(x))) {
      S.settings.collapsedFolders = S.settings.collapsedFolders.filter((x) => !anc.has(x));
    }
  }

  /** Puts a note in a folder ('' for none). Returns whether anything changed. `path` is already cleaned. */
  function setNoteFolder(note, path) {
    if (note.folder === path) return false;
    note.folder = path;
    if (note.id === S.activeId) expandFolder(path);
    pruneCollapsed();
    persistNow();
    renderList();
    return true;
  }

  const FOLDER_SEG_MSG = `Folder names are 1 to ${store.LIMITS.folderName} characters, without / or \\, line breaks or invisible characters.`;
  const FOLDER_PATH_MSG = `Enter 1 to ${store.LIMITS.folderDepth} folder names separated by / (each 1 to ${store.LIMITS.folderName} characters, ${store.LIMITS.folderPath} total, without \\, line breaks or invisible characters).`;
  const FOLDER_LIMIT_MSG = `That would exceed the limit of ${store.LIMITS.folders} folders across all levels.`;

  function folderReasonMsg(reason) {
    switch (reason) {
      case 'depth': return `Folders can be nested at most ${store.LIMITS.folderDepth} levels deep.`;
      case 'length': return `A folder path can be at most ${store.LIMITS.folderPath} characters long.`;
      case 'limit': return FOLDER_LIMIT_MSG;
      case 'descendant': return 'A folder cannot be moved into itself or one of its own subfolders.';
      case 'missing': return 'That folder no longer exists.';
      default: return FOLDER_PATH_MSG;
    }
  }

  function folderChips(list, onPick) {
    if (!list.length) return null;
    return h('div', { class: 'folder-choices', role: 'group', 'aria-label': 'Existing folders' }, list.map((f) => {
      const b = h('button', { type: 'button', class: 'chip' }, f.name);
      b.addEventListener('click', () => onPick(f.name));
      return b;
    }));
  }

  /** Dialog with a path box and existing folders as buttons. Resolves to the cleaned path, or null when cancelled. */
  function folderPathDialog({ title, label, initial, submit, noteId }) {
    const list = folders.folderList(S.notes);
    const input = h('input', {
      type: 'text', id: 'folder-name', maxlength: store.LIMITS.folderPath,
      autocomplete: 'off', placeholder: 'e.g. Acme/Web/Findings', value: initial,
    });
    const err = h('p', { class: 'form-error', role: 'alert' });
    const choices = folderChips(list, (path) => { input.value = path; err.textContent = ''; input.focus(); });
    input.addEventListener('focus', () => input.select(), { once: true });
    return showDialog({
      title,
      sensitive: true,
      initialFocus: '#folder-name',
      body: [
        h('label', { class: 'field' }, h('span', null, label), input),
        h('p', { class: 'muted' }, `Separate levels with / (up to ${store.LIMITS.folderDepth} levels, ${store.LIMITS.folderPath} characters total). A new path is created when you use it.`),
        choices,
        err,
      ],
      actions: [{ label: 'Cancel', value: null }, { label: submit, submit: true, className: 'btn-primary' }],
      onSubmit: () => {
        const path = folders.cleanPath(input.value);
        if (!path) { err.textContent = FOLDER_PATH_MSG; input.focus(); return undefined; }
        const after = S.notes.map((n) => (n.id === noteId ? { folder: path } : n));
        if (folders.countFolders(after) > store.LIMITS.folders) {
          err.textContent = FOLDER_LIMIT_MSG;
          input.focus();
          return undefined;
        }
        return path;
      },
    });
  }

  // Notes whose language the user picked (language dialog or "Back to a Markdown note"). Saving such a note under another
  // file type keeps that choice. Kept for this session only, never saved.
  const langByHand = new Set();

  /** Re-renders everything a language change touches. */
  function refreshAfterLang(note) {
    if (note.id !== S.activeId) return;
    renderEditor();
    renderList();
    renderTags();
    renderPreview();
    updateStatus();
  }

  /** Switches a note between Markdown (`''`) and a script language. The text, its history and its date are not touched. */
  function setNoteLang(note, id, byHand = false) {
    if (!note || !isEditable(note) || (id !== '' && !codeedit.language(id))) return;
    closeSlash();
    closeWiki();
    arrowMemo = null;
    note.lang = id;
    if (byHand) langByHand.add(note.id);
    persistNow();
    refreshAfterLang(note);
    toast(id ? `Script mode: ${codeedit.language(id).name}.` : 'Back to a Markdown note.');
  }

  async function chooseLanguage() {
    const note = active();
    if (!isEditable(note)) return;
    const choice = (id, label) => {
      const on = note.lang === id;
      const b = h('button', { type: 'button', class: 'chip lang-choice', 'data-lang': id, 'aria-pressed': String(on) },
        on ? h('span', { 'aria-hidden': 'true' }, '●') : null, label);
      b.addEventListener('click', () => { if (finishCurrentDialog) finishCurrentDialog({ id }); });
      return b;
    };
    const picked = await showDialog({
      title: 'Script mode',
      initialFocus: '.lang-choice[aria-pressed="true"]',
      body: [
        h('p', null, 'Pick the language this note is written in. Tab, Enter and Backspace then indent the way it expects. The text does not change.'),
        h('div', { class: 'lang-choices', role: 'group', 'aria-label': 'Language' },
          choice('', 'Markdown note (no script mode)'),
          codeedit.LANGUAGES.map((l) => choice(l.id, l.name))),
      ],
      actions: [{ label: 'Cancel', value: null }],
    });
    if (!picked || active() !== note) return;
    setNoteLang(note, picked.id, true);
  }

  async function moveToFolder() {
    const note = active();
    if (!note) return;
    const path = await folderPathDialog({ title: 'Move to folder', label: 'Folder path', initial: note.folder, submit: 'Move', noteId: note.id });
    if (!path || appLocked() || !noteById(note.id)) return;
    const after = S.notes.map((n) => (n.id === note.id ? { folder: path } : n));
    if (folders.countFolders(after) > store.LIMITS.folders) { toast(FOLDER_LIMIT_MSG, 'error'); return; }
    if (setNoteFolder(note, path)) toast(`Moved to ${path}.`);
  }

  async function newSubfolderHere() {
    const note = active();
    if (!note || !note.folder) return;
    const parent = note.folder;
    if (folders.depthOf(parent) >= store.LIMITS.folderDepth) {
      toast(`Folders can be nested at most ${store.LIMITS.folderDepth} levels deep.`, 'error');
      return;
    }
    const input = h('input', { type: 'text', id: 'subfolder-name', maxlength: store.LIMITS.folderName, autocomplete: 'off' });
    const err = h('p', { class: 'form-error', role: 'alert' });
    const path = await showDialog({
      title: 'New subfolder',
      sensitive: true,
      initialFocus: '#subfolder-name',
      body: [
        h('p', { class: 'muted' }, `Creates a new note inside "${parent}/…" so the subfolder appears in the tree.`),
        h('label', { class: 'field' }, h('span', null, 'Subfolder name'), input),
        err,
      ],
      actions: [{ label: 'Cancel', value: null }, { label: 'Create subfolder', submit: true, className: 'btn-primary' }],
      onSubmit: () => {
        const joined = folders.joinPath(parent, input.value);
        if (!joined.ok) {
          err.textContent = joined.reason === 'invalid' ? FOLDER_SEG_MSG : folderReasonMsg(joined.reason);
          input.focus();
          return undefined;
        }
        const cap = folders.canAddFolder(S.notes, joined.path);
        if (!cap.ok) {
          err.textContent = folderReasonMsg(cap.reason);
          input.focus();
          return undefined;
        }
        return joined.path;
      },
    });
    if (!path || appLocked()) return;
    if (!folders.canAddFolder(S.notes, path).ok) { toast(FOLDER_LIMIT_MSG, 'error'); return; }
    S.tag = null; // clear any active tag filter so the new subfolder appears in the tree
    if (addNote('', 0, path)) toast(`Created note in ${path}.`);
  }

  function removeFromFolder() {
    const note = active();
    if (!note || !note.folder) return;
    const old = note.folder;
    if (setNoteFolder(note, '')) toast(`Removed from ${old}.`);
  }

  function applyFolderPlan(plan) {
    const byId = new Map(plan.updates.map((u) => [u.id, u.folder]));
    for (const n of S.notes) {
      if (byId.has(n.id)) n.folder = byId.get(n.id);
    }
    S.settings.collapsedFolders = plan.collapsed;
    const open = active();
    if (open && byId.has(open.id)) expandFolder(open.folder);
    pruneCollapsed();
    persistNow();
    renderList();
  }

  async function renameFolder() {
    const list = folders.folderList(S.notes);
    if (!list.length) return;
    const note = active();
    const initialFolder = note && note.folder && list.some((f) => f.name === note.folder) ? note.folder : list[0].name;
    const picker = h('select', { id: 'folder-rename-pick' }, list.map((f) => h('option', { value: f.name }, f.name)));
    picker.value = initialFolder;
    const input = h('input', {
      type: 'text', id: 'folder-rename-name', maxlength: store.LIMITS.folderName,
      autocomplete: 'off', value: folders.leafName(initialFolder),
    });
    const err = h('p', { class: 'form-error', role: 'alert' });
    picker.addEventListener('change', () => {
      input.value = folders.leafName(picker.value);
      err.textContent = '';
    });
    input.addEventListener('focus', () => input.select(), { once: true });
    const picked = await showDialog({
      title: 'Rename folder',
      sensitive: true,
      initialFocus: '#folder-rename-name',
      body: [
        h('label', { class: 'field' }, h('span', null, 'Folder'), picker),
        h('label', { class: 'field' }, h('span', null, 'New name'), input),
        h('p', { class: 'muted' }, 'Subfolders and notes inside this folder follow it.'),
        err,
      ],
      actions: [{ label: 'Cancel', value: null }, { label: 'Rename', submit: true, className: 'btn-primary' }],
      onSubmit: () => {
        const plan = folders.planRename(S.notes, S.settings.collapsedFolders, picker.value, input.value);
        if (!plan.ok) {
          err.textContent = plan.reason === 'invalid' ? FOLDER_SEG_MSG : folderReasonMsg(plan.reason);
          input.focus();
          return undefined;
        }
        return { fromPath: picker.value, newName: folders.cleanSegment(input.value) };
      },
    });
    if (!picked || appLocked()) return;
    let plan = folders.planRename(S.notes, S.settings.collapsedFolders, picked.fromPath, picked.newName);
    if (!plan.ok || plan.unchanged) {
      if (!plan.ok) toast(plan.reason === 'invalid' ? FOLDER_SEG_MSG : folderReasonMsg(plan.reason), 'error');
      return;
    }
    if (plan.merging) {
      const ok = await confirmDialog(
        `Merge into "${plan.targetPath}"?`,
        `Every note and subfolder in "${plan.fromPath}" moves into "${plan.targetPath}".`,
        'Merge folders',
        false,
        { sensitive: true },
      );
      if (!ok || appLocked()) return;
      plan = folders.planRename(S.notes, S.settings.collapsedFolders, picked.fromPath, picked.newName);
      if (!plan.ok || plan.unchanged) return;
    }
    applyFolderPlan(plan);
    toast(plan.merging ? `Merged into ${plan.targetPath}.` : `Renamed to ${plan.targetPath}.`);
  }

  async function moveFolder() {
    const list = folders.folderList(S.notes);
    if (!list.length) return;
    const note = active();
    const initialFolder = note && note.folder && list.some((f) => f.name === note.folder) ? note.folder : list[0].name;
    const picker = h('select', { id: 'folder-move-pick' }, list.map((f) => h('option', { value: f.name }, f.name)));
    picker.value = initialFolder;
    const dest = h('input', {
      type: 'text', id: 'folder-move-dest', maxlength: store.LIMITS.folderPath,
      autocomplete: 'off', placeholder: 'Leave empty for top level', value: folders.parentOf(initialFolder),
    });
    const choicesBox = h('div', { class: 'folder-choices', role: 'group', 'aria-label': 'Destination folders' });
    const err = h('p', { class: 'form-error', role: 'alert' });

    const refreshChoices = () => {
      const src = picker.value;
      const topBtn = h('button', { type: 'button', class: 'chip' }, 'Top level');
      topBtn.addEventListener('click', () => { dest.value = ''; err.textContent = ''; dest.focus(); });
      const items = [topBtn];
      for (const f of list) {
        if (folders.isUnder(f.name, src)) continue;
        const b = h('button', { type: 'button', class: 'chip' }, f.name);
        b.addEventListener('click', () => { dest.value = f.name; err.textContent = ''; dest.focus(); });
        items.push(b);
      }
      choicesBox.replaceChildren(...items);
    };
    refreshChoices();
    picker.addEventListener('change', () => {
      dest.value = folders.parentOf(picker.value);
      err.textContent = '';
      refreshChoices();
    });
    dest.addEventListener('focus', () => dest.select(), { once: true });

    const picked = await showDialog({
      title: 'Move folder',
      sensitive: true,
      initialFocus: '#folder-move-dest',
      body: [
        h('label', { class: 'field' }, h('span', null, 'Folder to move'), picker),
        h('label', { class: 'field' }, h('span', null, 'Move into (empty for top level)'), dest),
        choicesBox,
        err,
      ],
      actions: [{ label: 'Cancel', value: null }, { label: 'Move folder', submit: true, className: 'btn-primary' }],
      onSubmit: () => {
        const plan = folders.planMove(S.notes, S.settings.collapsedFolders, picker.value, dest.value);
        if (!plan.ok) {
          err.textContent = folderReasonMsg(plan.reason);
          dest.focus();
          return undefined;
        }
        return { fromPath: picker.value, dest: dest.value };
      },
    });
    if (!picked || appLocked()) return;
    let plan = folders.planMove(S.notes, S.settings.collapsedFolders, picked.fromPath, picked.dest);
    if (!plan.ok || plan.unchanged) {
      if (!plan.ok) toast(folderReasonMsg(plan.reason), 'error');
      return;
    }
    if (plan.merging) {
      const ok = await confirmDialog(
        `Merge into "${plan.targetPath}"?`,
        `Every note and subfolder in "${plan.fromPath}" moves into "${plan.targetPath}".`,
        'Merge folders',
        false,
        { sensitive: true },
      );
      if (!ok || appLocked()) return;
      plan = folders.planMove(S.notes, S.settings.collapsedFolders, picked.fromPath, picked.dest);
      if (!plan.ok || plan.unchanged) return;
    }
    applyFolderPlan(plan);
    toast(plan.merging ? `Merged into ${plan.targetPath}.` : `Moved to ${plan.targetPath}.`);
  }

  // Drag a note row onto a folder row (or below the tree) to move it. Folders themselves are not dragged.
  // The id lives here, never in dataTransfer text.
  let dragId = null;

  function clearDropMarks() {
    els.noteList.classList.remove('drop-loose');
    for (const el of els.noteList.querySelectorAll('.drop-target')) el.classList.remove('drop-target');
  }

  function dropTarget(e) {
    const t = e.target instanceof Element ? e.target : (e.target instanceof Node ? e.target.parentElement : null);
    if (!t || !els.noteList.contains(t)) return { group: '', markEl: null };
    const head = t.closest('.folder-head');
    if (head && els.noteList.contains(head)) return { group: head.dataset.folder || '', markEl: head };
    const row = t.closest('.note-row');
    if (row && els.noteList.contains(row)) {
      const g = row.dataset.group || '';
      return { group: g, markEl: g ? row : null };
    }
    const fli = t.closest('.folder-li');
    if (fli && els.noteList.contains(fli)) {
      const hEl = fli.querySelector(':scope > .folder-head');
      return { group: fli.dataset.folder || '', markEl: hEl || null };
    }
    return { group: '', markEl: null };
  }

  function wireFolderDrag() {
    const list = els.noteList;
    list.addEventListener('dragstart', (e) => {
      const row = e.target instanceof Element ? e.target.closest('.note-row') : null;
      if (!row || !list.contains(row) || isFlatList() || !e.dataTransfer) { dragId = null; return; }
      dragId = row.dataset.id;
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('application/x-cyberpad-note', '1'); // a marker only (some browsers need data to start a drag)
    });
    list.addEventListener('dragover', (e) => {
      if (!dragId || isFlatList()) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
      clearDropMarks();
      const target = dropTarget(e);
      if (target.group && target.markEl) target.markEl.classList.add('drop-target');
      else list.classList.add('drop-loose');
    });
    list.addEventListener('dragleave', (e) => { if (!e.relatedTarget || !list.contains(e.relatedTarget)) clearDropMarks(); });
    list.addEventListener('drop', (e) => {
      if (!dragId) return;
      e.preventDefault();
      const id = dragId;
      dragId = null;
      clearDropMarks();
      if (isFlatList()) return;
      const { group } = dropTarget(e);
      const note = noteById(id);
      if (!note) return;
      // Only an existing folder (any level) or top level is a target, so no path is created here.
      if (group && !folders.allFolderPaths(S.notes).has(group)) return;
      const old = note.folder;
      if (setNoteFolder(note, group)) toast(group ? `Moved to ${group}.` : `Removed from ${old}.`);
    });
    list.addEventListener('dragend', () => { dragId = null; clearDropMarks(); });
    // Whatever happens to a drag elsewhere, the id does not stay behind (after the list's own drop handler has run).
    document.addEventListener('dragend', () => { dragId = null; clearDropMarks(); }, true);
    document.addEventListener('drop', () => setTimeout(() => { dragId = null; clearDropMarks(); }, 0), true);
  }

  function renderTags() {
    if (appLocked()) return;
    const counts = new Map();
    for (const n of S.notes) for (const t of metaOf(n).tags) counts.set(t, (counts.get(t) || 0) + 1);
    const tags = [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 60);
    els.tagList.replaceChildren(...(tags.length
      ? tags.map(([t, c]) => h('button', { type: 'button', class: 'tag-btn', 'data-tag': t, 'aria-pressed': String(S.tag === t) }, `#${t}`, h('span', { class: 'count' }, c)))
      : [h('span', { class: 'muted' }, 'Add #tags to a note to see them here.')]));
  }

  let previewTimer = 0;
  function schedulePreview() {
    clearTimeout(previewTimer);
    previewTimer = setTimeout(renderPreview, 120);
  }

  /** A script note as the preview shows it: one code block. The text is a text node, never parsed. */
  function scriptBlock(note, body) {
    return h('pre', { 'data-lang': langName(note) },
      h('button', { type: 'button', class: 'copy-btn', 'data-copy': '' }, 'Copy'),
      h('code', null, body));
  }

  /** Scrolls to a footnote or back-link inside its own surface without changing the URL fragment. */
  function jumpFootnote(container, targetId) {
    if (!container || typeof targetId !== 'string' || !/^fn(?:ref)?-(?:preview|ref)-\d+(?:-\d+)?$/.test(targetId)) return;
    const el = document.getElementById(targetId);
    if (!el || !container.contains(el)) return;
    el.scrollIntoView({ behavior: reducedMotion.matches ? 'auto' : 'smooth', block: 'nearest' });
    if (targetId.startsWith('fnref-')) {
      const link = el.querySelector('a');
      if (link) link.focus({ preventScroll: true });
    } else {
      el.tabIndex = -1;
      el.focus({ preventScroll: true });
    }
  }

  /**
   * The renderer's context: which [[links]] exist (locked notes have no title to match), whether task boxes can be
   * ticked, and the pictures of the note being drawn (`slot` names the place that shows them, for the registry of
   * blob addresses). At most twice a note's image limit are drawn in one go; the rest show as not available.
   */
  function renderCtx(readOnly, note = null, slot = '') {
    let titles = null;
    let drawn = 0;
    return {
      readOnly,
      surface: slot === 'ref' ? 'ref' : 'preview',
      image: (id) => (note && slot && drawn++ < 2 * IM.LIMITS.perNote ? imageSource(note, id, slot) : null),
      noteExists: (target) => {
        if (!titles) titles = new Set(S.notes.filter((n) => !isLocked(n)).map((n) => titleOf(n).toLowerCase()));
        return titles.has(target.trim().toLowerCase());
      },
    };
  }

  function renderPreview(force = false) {
    clearTimeout(previewTimer);
    if (appLocked()) return;
    renderRef();
    imageUrls.begin('preview'); // the preview uses no picture until this drawing asks for it
    try {
      drawPreview(force);
    } finally {
      imageUrls.sweep(); // a picture nothing shows any more (the note was left, or the image is gone from it) is released
    }
  }

  function drawPreview(force) {
    const note = active();
    // Parse once, even when both the outline and the preview use the same Markdown.
    const preview = paneLayout().preview || force;
    const outline = !$('outline').hidden && !els.app.classList.contains('zen');
    const body = (preview || outline) && isEditable(note) ? bodyOf(note) : '';
    const blocks = body && !isScript(note) ? markdown.parse(body, { math: S.settings.math }) : [];
    renderOutline(note, blocks);
    // Write layout, or the reference pane in the preview's place: the preview holds nothing (printing forces it).
    if (!preview || !note) {
      els.preview.replaceChildren();
      els.backlinks.replaceChildren();
      return;
    }
    if (isLocked(note)) {
      els.preview.replaceChildren(h('p', { class: 'preview-empty' }, 'Unlock this note to preview it.'));
      els.backlinks.replaceChildren();
      return;
    }
    if (isScript(note)) {
      // One code block, and a script note has no backlinks.
      els.preview.replaceChildren(body.trim()
        ? scriptBlock(note, body)
        : h('p', { class: 'preview-empty' }, 'Nothing here yet. The preview fills in as you write.'));
      els.backlinks.replaceChildren();
      return;
    }
    const frag = body.trim()
      ? renderMarkdown(blocks, renderCtx(false, note, 'preview'))
      : h('p', { class: 'preview-empty' }, 'Nothing here yet. The preview fills in as you write.');
    els.preview.replaceChildren(frag);
    renderBacklinks(note);
  }

  // -------------------------------------------------------- reference pane
  // A second note, read-only, beside the editor. The pane is memory only: `ref` is never saved. Its text is handled
  // like the preview's: built by the same renderer from text nodes, removed on every lock (the encrypted
  // notes, the whole app, the cleared page, a .cpnote reloaded from its file), never kept while the pane is hidden (Zen mode) and never logged.
  // A locked note is shown as a fixed sentence under the title "Encrypted note": its text is not read.

  const RP = window.NP.refpane;
  const ref = {
    id: null,       // the note in the pane, or null: the pane is closed
    source: false,  // plain text instead of the rendered note
    shown: null,    // what is on screen now ({ id, body, source, lang, active }), so an unchanged note is not rendered again
  };
  const VIEW_TIPS = { edit: 'Editor only', split: 'Editor and preview', preview: 'Preview only' };
  const VIEW_LOCKED_TIP = 'Close the reference note to change the layout.';
  const REF_LOCKED_TEXT = 'This note is locked. Open it to unlock.';

  const refOpen = () => ref.id !== null;
  const paneLayout = () => RP.layout({ view: S.settings.view, refOpen: refOpen(), narrow: narrow.matches, zen: els.app.classList.contains('zen') });

  /** Removes the pane's text and title from the page. The pane stays open: the next renderRef fills it again. */
  function emptyRef() {
    ref.shown = null;
    imageUrls.begin('ref'); // the pane shows no picture any more
    imageUrls.sweep();
    els.refBody.replaceChildren();
    els.refTitle.textContent = '';
    els.refPane.setAttribute('aria-label', 'Reference note');
  }

  /** Forgets the pane's note and empties and hides the pane, and renders nothing: safe while the page is being cleared. */
  function dropRef() {
    ref.id = null;
    ref.source = false;
    emptyRef();
    els.refPane.hidden = true;
    delete els.workspace.dataset.ref;
  }

  function closeRef({ focus = false } = {}) {
    const was = refOpen();
    dropRef();
    if (!was || appLocked()) return; // locked or locking: nothing else is rendered
    applySettings();
    renderPreview(); // the preview is back in its place
    if (focus && isEditable(active()) && !els.editor.hidden) els.editor.focus();
  }

  /** Draws the pane for the note it holds. Called after every change to a note (renderPreview, renderList). */
  function renderRef() {
    if (appLocked()) return; // locked or locking: nothing renders into the pane
    if (!refOpen()) return;
    const note = noteById(ref.id);
    if (!note) { closeRef(); return; } // the note is gone (deleted, or the notes were replaced)
    if (paneLayout().ref === 'none') { emptyRef(); return; } // Zen mode: a hidden pane holds no text
    const locked = isLocked(note);
    const body = locked ? null : bodyOf(note); // a locked note's text is never read
    const s = ref.shown;
    if (s && s.id === note.id && s.body === body && s.source === ref.source && s.lang === note.lang && s.active === S.activeId) return;
    const sameNote = !!s && s.id === note.id;
    const title = locked || typeof body !== 'string' ? 'Encrypted note' : titleOf(note);
    els.refTitle.textContent = title;
    els.refPane.setAttribute('aria-label', `Reference note: ${title}`);
    els.refSource.disabled = locked;
    els.refSource.setAttribute('aria-pressed', String(ref.source && !locked));
    els.refSwap.disabled = note.id === S.activeId;
    ref.shown = { id: note.id, body, source: ref.source, lang: note.lang, active: S.activeId };
    let content;
    imageUrls.begin('ref');
    if (locked || typeof body !== 'string') content = h('p', { class: 'preview-empty' }, REF_LOCKED_TEXT);
    else if (ref.source) content = h('pre', { class: 'ref-source' }, body);
    else if (!body.trim()) content = h('p', { class: 'preview-empty' }, 'This note is empty.');
    else if (isScript(note)) content = scriptBlock(note, body);
    else content = renderMarkdown(markdown.parse(body, { math: S.settings.math }), renderCtx(true, note, 'ref')); // the preview's renderer, with task boxes off
    els.refBody.replaceChildren(content);
    imageUrls.sweep();
    if (!sameNote) els.refScroll.scrollTop = 0;
  }

  /** Shows a note in the pane (opening the pane when it is closed). */
  function openRef(id) {
    if (appLocked() || !noteById(id)) return;
    ref.id = id;
    ref.source = false;
    ref.shown = null;
    els.app.classList.remove('zen'); // the pane does not show in Zen mode, so choosing a note for it ends Zen mode
    applySettings();
    renderPreview(); // empties the preview and draws the pane
    if (narrow.matches) els.refScroll.focus(); // on a narrow screen the pane covers the editor
  }

  /** Asks which note, with the palette's own list and matching. The open note is left out. */
  function openRefPicker() {
    if (appLocked()) return;
    if (!RP.pickable(S.notes.map((n) => n.id), S.activeId).length) { toast('There is no other note to open beside this one.'); return; }
    // After the palette that ran this command has closed (see "Go to heading").
    setTimeout(() => {
      if (appLocked()) return;
      openPalette('', { placeholder: 'Open which note beside the editor?', run: (id) => openRef(id) });
    }, 0);
  }

  function swapRef() {
    const next = RP.afterSwap(S.activeId, ref.id);
    if (!next || !noteById(next.activeId) || !noteById(next.refId)) return;
    ref.id = next.refId;
    ref.source = false;
    ref.shown = null;
    // The normal open path: it draws the editor, the list and (through renderPreview) the pane.
    openNote(next.activeId, { focus: !narrow.matches });
    if (narrow.matches && !isLocked(active())) els.refScroll.focus();
  }

  function toggleRefSource() {
    const note = noteById(ref.id);
    if (!note || isLocked(note)) return;
    ref.source = !ref.source;
    renderRef();
  }

  /** The pane is over the editor (narrow screens): the editor cannot be seen, so it must never get focus. */
  const refCoversEditor = () => paneLayout().ref === 'over';

  /**
   * F6: between the editor and the pane. Returns whether there was a pane to move to. While the pane covers the
   * editor there is nowhere else to go: focus stays in (or comes back to) the pane.
   */
  function cycleRefFocus() {
    if (paneLayout().ref === 'none') return false;
    if (refCoversEditor()) { els.refScroll.focus(); return true; }
    if (els.refPane.contains(document.activeElement)) {
      if (isEditable(active()) && !els.editor.hidden) els.editor.focus();
      else if (isLocked(active())) els.unlockPass.focus();
    } else {
      els.refScroll.focus();
    }
    return true;
  }

  /** Where text copied from the pane comes from (see copyText): true for an unlocked encrypted note, else NOT_FROM_NOTE. */
  function refCopySource() {
    const note = noteById(ref.id);
    return note && note.cipher && !isLocked(note) ? true : NOT_FROM_NOTE; // a locked note shows no text of its own
  }

  /**
   * Where a copy made with the keyboard or the menu comes from: true when the selection is in the pane and its
   * note is encrypted; NOT_FROM_NOTE when it is in the pane of a plain note or in the hex view (text of a file),
   * whatever note is in the editor; false for everything else (then the note in the editor decides).
   */
  function selectionCopySource() {
    const sel = typeof window.getSelection === 'function' ? window.getSelection() : null;
    const node = sel && sel.rangeCount ? sel.anchorNode : null;
    if (!node) return false;
    if (refOpen() && els.refPane.contains(node)) return refCopySource();
    if (els.modal.open && els.modal.classList.contains('hex') && els.modal.contains(node)) return NOT_FROM_NOTE;
    return false;
  }

  function wireRef() {
    els.refSource.addEventListener('click', () => toggleRefSource());
    els.refSwap.addEventListener('click', () => swapRef());
    els.refChange.addEventListener('click', () => openRefPicker());
    els.refClose.addEventListener('click', () => closeRef({ focus: true }));
    els.refPane.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape' || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
      e.preventDefault();
      // Beside the editor Esc goes back to it. Over the editor (narrow screens) the pane is in the way, so Esc closes it.
      if (paneLayout().ref === 'over') closeRef({ focus: true });
      else if (isEditable(active()) && !els.editor.hidden) els.editor.focus();
      else if (isLocked(active())) els.unlockPass.focus();
    });
    els.refBody.addEventListener('click', (e) => {
      const t = e.target instanceof Element ? e.target : null;
      if (!t) return;
      const wiki = t.closest('a[data-wiki]');
      if (wiki) {
        e.preventDefault();
        // The link opens in the pane. A missing note is not created from here.
        const target = findNoteByTitle(wiki.dataset.wiki);
        if (target) openRef(target.id);
        else toast('That note does not exist yet. Follow the link in the preview of the note you are editing to create it.');
        return;
      }
      const tag = t.closest('a[data-tag]');
      if (tag) { e.preventDefault(); setTag(tag.dataset.tag); return; }
      const fn = t.closest('a[data-fn-target]');
      if (fn) { e.preventDefault(); jumpFootnote(els.refBody, fn.dataset.fnTarget); return; }
      const copy = t.closest('button[data-copy]');
      if (copy) {
        const note = noteById(ref.id);
        // From an encrypted note the clipboard is cleared afterwards, whichever note is open in the editor; from
        // a plain note it is not, and nothing says "encrypted", also while an encrypted note is in the editor.
        if (note) copyText(copy.parentElement.querySelector('code').textContent, refCopySource());
        return;
      }
      const sev = t.closest('button[data-cvss]');
      // Read-only: from the pane the calculator can only be looked at and copied from. It never writes into the
      // note in the editor, which is another note. (In showImageDialog, Redact… is only enabled from the preview, never from the pane.)
      if (sev) { cvssDialog(sev.dataset.cvss, { readOnly: true, copyFrom: refCopySource() }); return; }
      const pic = t.closest('button[data-image]');
      if (pic) showImageDialog(noteById(ref.id), pic.dataset.image, pic);
    });
    // A last guard for the narrow layout, where the pane covers the editor: whatever asks for focus in the editor
    // pane (opening a note from the list, a dialog closing), focus goes to the pane, so nothing is typed unseen.
    els.editorPane.addEventListener('focusin', () => { if (refCoversEditor()) els.refScroll.focus(); });
  }

  function renderBacklinks(note) {
    const title = titleOf(note).toLowerCase();
    const from = S.notes.filter((n) => n.id !== note.id && metaOf(n).links.includes(title));
    if (!from.length) { els.backlinks.replaceChildren(); return; }
    els.backlinks.replaceChildren(
      h('h2', null, `Linked from ${from.length} note${from.length === 1 ? '' : 's'}`),
      h('ul', null, from.map((n) => h('li', null, h('button', { type: 'button', class: 'chip', 'data-open': n.id }, titleOf(n))))),
    );
  }

  let statusTimer = 0;
  function scheduleStatus() {
    clearTimeout(statusTimer);
    statusTimer = setTimeout(updateStatus, 60);
  }

  function updateStatus() {
    if (appLocked()) return;
    const note = active();
    const ed = els.editor;
    if (!isEditable(note)) {
      els.stPos.textContent = '';
      els.stWords.textContent = '';
      els.stSel.textContent = '';
    } else {
      const v = ed.value;
      const p = T.position(v, ed.selectionStart);
      els.stPos.textContent = `Ln ${p.line}, Col ${p.col}`;
      const st = T.stats(v);
      els.stWords.textContent = `${st.words} word${st.words === 1 ? '' : 's'}, ${st.readingMinutes} min read`;
      if (ed.selectionEnd > ed.selectionStart) {
        const sel = v.slice(ed.selectionStart, ed.selectionEnd);
        const ss = T.stats(sel);
        const ns = T.numberStats(sel);
        els.stSel.textContent = `${ss.words} selected${ns && ns.count > 1 ? `, sum ${calc.format(ns.sum)}, avg ${calc.format(ns.avg)}` : ''}`;
      } else {
        els.stSel.textContent = '';
      }
    }
    const lang = isEditable(note) ? langName(note) : '';
    els.stLang.hidden = !lang;
    if (els.stLang.textContent !== lang) {
      els.stLang.textContent = lang;
      els.stLang.setAttribute('aria-label', `${lang}. Change script language.`);
    }
    const unlocked = S.keys.size;
    els.stLock.hidden = !unlocked && !(note && note.cipher);
    els.stLock.textContent = note && note.cipher
      ? (isLocked(note) ? 'Encrypted, locked' : `Encrypted, auto-locks after ${S.settings.autoLockMinutes} min idle`)
      : `${unlocked} encrypted note${unlocked === 1 ? '' : 's'} unlocked`;
    els.stVault.hidden = !masterOn();
    els.stClock.textContent = T.hm(new Date());
    renderFileUi();
  }

  // ---------------------------------------------------------------- images
  // Pictures stored with a note. Every decision is in js/core/images.js (tested); here is only what needs a
  // browser: reading a file, decoding and re-encoding it on a canvas, and the blob addresses the preview shows.
  //
  // Where image data lives:
  //   - a plain note: note.images = [{ id, mime, w, h, data }] (`data` is Base64 of the re-encoded bytes), in the saved state;
  //   - an encrypted note: note.images = [{ id, cipher }], sealed with the note's key under the 'image' purpose.
  //     The decrypted entries are in S.imgPlain only, next to S.plain, and are dropped wherever S.plain is;
  //   - on screen: a blob address per image, made by `imageUrls` from checked bytes of type PNG or JPEG, and
  //     released when nothing shows the image any more and on every lock. No other address ever reaches an <img>.
  // Nothing here is logged but error names: no image data, no id, no note text.

  const IM = window.NP.images;
  const imageElement = window.NP.imageElement;

  const imagesOf = (n) => (n && Array.isArray(n.images) ? n.images : []);
  const copyImageEntry = (e) => ({ id: e.id, mime: e.mime, w: e.w, h: e.h, data: e.data });

  /** The readable entry behind a stored one: itself in a plain note, the decrypted copy in an unlocked encrypted note, else null. */
  function openEntry(note, stored) {
    if (!note || !stored) return null;
    if (!note.cipher) return typeof stored.data === 'string' ? stored : null;
    if (isLocked(note)) return null;
    if (note.imagesPending === true) return null; // from a backup and not re-encoded yet: not shown, exported or copied
    const open = S.imgPlain.get(note.id);
    return (open && open.get(stored.id)) || null;
  }

  /** The readable entry { id, mime, w, h, data } of an image of a note, or null: an unknown id, or the note is locked. */
  function imageEntry(note, id) {
    if (!note || !IM.isId(id)) return null;
    return openEntry(note, imagesOf(note).find((e) => e.id === id));
  }

  /** The same, after the full check of its bytes: what may be shown or exported. */
  function checkedImageEntry(note, id) {
    const entry = imageEntry(note, id);
    return entry && IM.entryBytes(entry) ? entry : null;
  }

  /**
   * The one place a blob address is made for an image, and the only blob addresses the page makes for anything it
   * shows: from the bytes of a stored entry that pass the full check (signature, size and header against the entry),
   * with a type from the two-entry allow-list. `key` is `<note id>:<image id>`.
   */
  function makeImageUrl(key) {
    const at = key.indexOf(':');
    const note = at > 0 ? noteById(key.slice(0, at)) : null;
    const entry = imageEntry(note, key.slice(at + 1));
    const bytes = entry ? IM.entryBytes(entry) : null;
    if (!bytes || !IM.isMime(entry.mime)) return null;
    return URL.createObjectURL(new Blob([bytes], { type: entry.mime }));
  }

  // The registry of those addresses (images.createUrlRegistry): made on demand, reused while something shows the
  // image, released by sweep() when nothing does, by releaseNote() when a note goes and by releaseAll() on every lock.
  const imageUrls = IM.createUrlRegistry({
    create: (key) => makeImageUrl(key),
    revoke: (url) => URL.revokeObjectURL(url),
  });

  /** For the renderer: { src, w, h } of an image of the note being drawn, or null ("[image not available]"). */
  function imageSource(note, id, slot) {
    if (appLocked()) return null;
    const entry = imageEntry(note, id);
    if (!entry) return null;
    const src = imageUrls.get(`${note.id}:${id}`, slot);
    return src ? { src, w: entry.w, h: entry.h } : null;
  }

  /** The bytes of images held in all: the notes, the bin, and a note deleted for good that Undo can still bring back. */
  function imageBytesUsed() {
    const p = S.pendingDelete;
    return IM.usedBytes(S.notes, S.trash) + (p && !p.binned ? IM.usedBytes([p.note], []) : 0);
  }

  /**
   * Seals image entries under a note's key with the 'image' purpose: [{ id, cipher }] in the same order. Throws
   * when any of them cannot be sealed or the result is not what is stored for an image, so the caller changes nothing.
   */
  async function sealImages(keyInfo, entries) {
    const out = [];
    for (const e of entries) {
      const text = IM.sealedText(e);
      if (text === null) throw new Error('image');
      const sealed = { id: e.id, cipher: await vault.seal(keyInfo, text, 'image') };
      if (store.validateImages([sealed], true).length !== 1) throw new Error('image');
      out.push(sealed);
    }
    return out;
  }

  /**
   * Opens the images of an encrypted note with its key: { open: Map(id -> entry), failed }. An image that does not
   * open (damaged, another key, or not the entry its id says) is left out and counted. Never throws.
   */
  async function openImages(note, keyInfo) {
    const open = new Map();
    let failed = 0;
    for (const e of imagesOf(note)) {
      let entry = null;
      try {
        if (e && e.cipher) entry = IM.openSealed(await vault.open(keyInfo, e.cipher, 'image'), e.id);
      } catch (err) {
        console.error('image open failed', errName(err)); // the name only
      }
      if (entry) open.set(e.id, entry);
      else failed++;
    }
    return { open, failed };
  }

  /**
   * After a load: says once how many images of the stored notes could not be kept (not valid, more than a note may
   * hold, or past the total). A number only: no note is named, so nothing of an encrypted note is said.
   */
  function saidImagesDropped(n) {
    if (!Number.isSafeInteger(n) || n < 1) return;
    setTimeout(() => toast(`${plural(n, 'picture')} in your saved notes could not be kept (damaged, or over the limits for images) and ${n === 1 ? 'was' : 'were'} left out.`, 'error'), 0);
  }

  /** Why no image can be added to this note now, as a sentence, or null. */
  function imageTargetProblem(note) {
    if (!note || !isEditable(note)) return 'Open a note, or unlock this one, to add an image.';
    if (isScript(note)) return 'Images are for Markdown notes. This is a script note.';
    return null;
  }

  /**
   * Decodes an offered image and encodes it again on a canvas: the only place image bytes from outside are decoded
   * (an added file, an image of an imported backup), and it runs only after images.inspect accepted them (type by
   * signature, size, and width and height from the header). The decoded size must be the one the header gave. The
   * picture is drawn at its stored size (longer side at most 2,560 pixels) and encoded as the type it came as;
   * nothing of the original bytes is kept, so metadata, further frames and anything appended are gone. A PNG that
   * comes out over the size limit is encoded once more as JPEG (on white, quality 0.85), under the same limits.
   * Every result is checked again by images.checkEncoded.
   * Resolves { ok: true, mime, w, h, bytes, asJpeg } or { ok: false, reason }.
   */
  async function reencodeImage(bytes, info) {
    if (typeof createImageBitmap !== 'function') return { ok: false, reason: 'unsupported' };
    let decoded = null;
    let bitmap = null;
    try {
      try {
        decoded = await createImageBitmap(new Blob([bytes], { type: info.mime }));
      } catch (err) {
        console.error('image decode failed', errName(err));
        return { ok: false, reason: 'decode' };
      } finally {
        if (bytes instanceof Uint8Array) bytes.fill(0);
      }
      bitmap = decoded;
      if (!IM.decodedMatches(info, bitmap.width, bitmap.height)) return { ok: false, reason: 'mismatch' };
      const size = IM.targetSize(bitmap.width, bitmap.height);
      if (!size) return { ok: false, reason: 'dimensions' };
      if (typeof info.transform === 'function') {
        const scaled = scaleToCanvas(decoded, size);
        if (typeof decoded.close === 'function') decoded.close();
        decoded = null;
        bitmap = null;
        if (!scaled) return { ok: false, reason: 'unsupported' };
        try {
          bitmap = await info.transform(scaled);
        } finally {
          scaled.width = 0;
          scaled.height = 0;
        }
        if (!bitmap) return { ok: false, reason: 'cancelled' };
      }
      const first = await encodeBitmap(bitmap, size, info.mime);
      if (first.ok || first.reason !== 'too-big' || info.mime !== 'image/png') return first;
      const second = await encodeBitmap(bitmap, size, 'image/jpeg');
      return second.ok ? { ...second, asJpeg: true } : second;
    } catch (err) {
      console.error('image prepare failed', errName(err));
      return { ok: false, reason: 'encode' };
    } finally {
      if (bitmap && bitmap !== decoded && typeof bitmap.getContext === 'function') { bitmap.width = 0; bitmap.height = 0; }
      if (decoded && typeof decoded.close === 'function') decoded.close();
    }
  }

  function scaleToCanvas(bitmap, size) {
    const canvas = h('canvas');
    canvas.width = size.w;
    canvas.height = size.h;
    const pen = canvas.getContext('2d');
    if (!pen) { canvas.width = 0; canvas.height = 0; return null; }
    pen.drawImage(bitmap, 0, 0, size.w, size.h);
    return canvas;
  }

  /** One encoding of a decoded picture at `size` as `mime` (from the allow-list), checked: see reencodeImage. */
  async function encodeBitmap(bitmap, size, mime) {
    if (!IM.isMime(mime)) return { ok: false, reason: 'encode' };
    const canvas = h('canvas');
    let blob = null;
    try {
      canvas.width = size.w;
      canvas.height = size.h;
      const pen = canvas.getContext('2d');
      if (!pen) return { ok: false, reason: 'unsupported' };
      if (mime === 'image/jpeg') { // JPEG has no transparency: what was see-through becomes white, not black
        pen.fillStyle = '#ffffff';
        pen.fillRect(0, 0, size.w, size.h);
      }
      pen.drawImage(bitmap, 0, 0, size.w, size.h);
      blob = await new Promise((resolve) => { canvas.toBlob(resolve, mime, IM.LIMITS.jpegQuality); });
    } finally {
      canvas.width = 0; // lets go of the pixels
      canvas.height = 0;
    }
    if (!blob) return { ok: false, reason: 'encode' };
    if (blob.size > IM.LIMITS.imageBytes) return { ok: false, reason: 'too-big' };
    const out = new Uint8Array(await blob.arrayBuffer());
    const check = IM.checkEncoded(mime, out, size.w, size.h);
    return check.ok ? { ok: true, mime, w: size.w, h: size.h, bytes: out, asJpeg: false } : check;
  }

  /**
   * An image that came from outside CyberPad's own re-encoding (a backup): the same path as an added file. Its
   * bytes are inspected, decoded, encoded again and validated; the new entry keeps the id, so the note's text still
   * refers to it. Resolves the new entry, or null when any step refuses it. Never throws.
   */
  async function reencodeEntry(entry) {
    try {
      const bytes = IM.importedBytes(entry);
      const info = bytes ? IM.inspect(bytes) : { ok: false };
      if (!info.ok) return null;
      const made = await reencodeImage(bytes, info);
      if (!made.ok) return null;
      const fresh = IM.validateEntry({ id: entry.id, mime: made.mime, w: made.w, h: made.h, data: IM.toBase64(made.bytes) });
      return fresh && IM.entryBytes(fresh) ? fresh : null;
    } catch (err) {
      console.error('image check failed', errName(err));
      return null;
    }
  }

  /**
   * The notes of an imported backup, with their images made safe to keep. Every image of a plain note is
   * re-encoded here, one after the other (reencodeEntry); one that fails is left out and counted, and the note
   * comes in without it. At most images.LIMITS.importImages are re-encoded for one backup; any beyond that are
   * left out and counted too. The images of an encrypted note cannot be read here: the note is marked
   * (`imagesPending`), nothing of them is shown, exported or copied, and they are re-encoded when the note is
   * first unlocked (recheckImages). `gone()` is asked after every wait.
   * Resolves { notes, kept, failed, pending }, or null when the page was locked or cleared meanwhile.
   */
  async function reencodeImported(notes, gone) {
    let budget = IM.LIMITS.importImages;
    let kept = 0;
    let failed = 0;
    let pending = 0;
    const out = [];
    for (const n of notes) {
      const list = imagesOf(n);
      if (!list.length) { out.push(n); continue; }
      if (n.cipher) {
        pending += list.length;
        out.push({ ...n, imagesPending: true });
        continue;
      }
      const fresh = [];
      for (const e of list) {
        if (budget <= 0) { failed++; continue; }
        budget--;
        const made = await reencodeEntry(e);
        if (gone()) return null;
        if (made) { fresh.push(made); kept++; } else failed++;
      }
      const copy = { ...n };
      if (fresh.length) copy.images = fresh;
      else delete copy.images;
      out.push(copy);
    }
    return { notes: out, kept, failed, pending };
  }

  /**
   * The first unlock of an encrypted note whose images came from a backup: each opened image is re-encoded and
   * sealed again under the note's key. One at a time and all or nothing per image: an image that did not open,
   * cannot be re-encoded or cannot be sealed is dropped and counted, and the unlock goes on. Nothing of the note is
   * changed here: resolves { from, sealed, open, dropped } for the caller to commit, or null when images cannot be
   * prepared in this browser at all (then the note stays marked and its images stay hidden).
   */
  async function recheckImages(note, keyInfo, opened) {
    if (typeof createImageBitmap !== 'function') return null;
    const from = note.images;
    const sealed = [];
    const open = new Map();
    let dropped = 0;
    // A re-encoded picture can be larger than the one that came in: the limits are checked again, image by image.
    let used = Math.max(0, imageBytesUsed() - IM.usedBytes([note], []));
    for (const stored of imagesOf(note)) {
      const plain = stored ? opened.get(stored.id) : null;
      const made = plain ? await reencodeEntry(plain) : null;
      let done = null;
      const size = made ? IM.entryBytesCount(made) : 0;
      if (made && !IM.addProblem({ count: sealed.length, used, size })) {
        used += size;
        try {
          [done] = await sealImages(keyInfo, [made]);
        } catch (err) {
          console.error('image seal failed', errName(err));
        }
      }
      if (done) { sealed.push(done); open.set(made.id, made); } else dropped++;
    }
    return { from, sealed, open, dropped };
  }

  /** The reference of a new image, on a line of its own at the cursor: what to insert and whether it fits in the note. */
  function imageReferenceAt(id, alt) {
    const ed = els.editor;
    const v = ed.value;
    const start = ed.selectionStart;
    const end = ed.selectionEnd;
    const before = start > 0 && v[start - 1] !== '\n' ? '\n' : '';
    const after = end < v.length && v[end] === '\n' ? '' : '\n';
    const text = `${before}${IM.reference(id, alt)}${after}`;
    return { start, end, text, fits: v.length - (end - start) + text.length <= store.LIMITS.body };
  }

  let imageBusy = false; // one image at a time: decoding one can take a large amount of memory

  /**
   * Adds one offered file (from a paste event, a drop or the page's own file chooser) to the open Markdown note as
   * an image. In order: the note must take images; the file's size is checked before it is read; its bytes are
   * inspected (images.inspect) before they are decoded; it is re-encoded; the result is validated as a stored
   * entry and against the limits (per image, per note, in total with the bin); for an encrypted note it is sealed
   * with the note's key; only then are the entry and its reference added, in one step. A refusal says why and
   * changes nothing. Resolves whether the image was added.
   */
  async function addImageFile(file, alt = 'image', opts = null) {
    const redact = Boolean(opts && opts.redact);
    const refuse = (reason) => { toast(IM.reasonText(reason), 'error'); return false; };
    if (appLocked()) return false;
    const note = active();
    const problem = imageTargetProblem(note);
    if (problem) { toast(problem, 'error'); return false; }
    if (imageBusy) { toast('Another image is still being added. Try again in a moment.'); return false; }
    if (!file || typeof file.size !== 'number' || typeof file.arrayBuffer !== 'function') return refuse('type');
    if (!IM.fileSizeOk(file.size)) return refuse(file.size > 0 ? 'too-large' : 'type');
    // Is there room at all? Asked before the file is read, and again with the real size before it is stored.
    const early = IM.addProblem({ count: imagesOf(note).length, used: imageBytesUsed(), size: 1 });
    if (early) return refuse(early);
    const gen = M.gen;
    const lgen = lockGen;
    const key = note.cipher ? S.keys.get(note.id) : null;
    // The page was cleared, or the note was left, locked, re-keyed or turned into a script while this waited: nothing is added.
    const stale = () => gen !== M.gen || lgen !== lockGen || appLocked() || active() !== note || !isEditable(note) || isScript(note)
      || (note.cipher ? S.keys.get(note.id) : null) !== key;
    let bytes = null;
    let redactedCount = 0;
    imageBusy = true;
    try {
      bytes = new Uint8Array(await file.arrayBuffer());
      if (stale()) return false;
      const info = IM.inspect(bytes);
      if (!info.ok) return refuse(info.reason);
      if (redact) {
        info.transform = async (scaled) => {
          const out = await redactImageDialog(scaled, 'Redact image', { allowEmpty: true });
          if (!out) return null;
          redactedCount = out.appliedCount;
          return out.canvas;
        };
      }
      const made = await reencodeImage(bytes, info);
      if (stale()) return false;
      if (!made.ok) return made.reason === 'cancelled' ? false : refuse(made.reason);
      // The same validation a stored image gets on load, and the full check of its bytes.
      const entry = IM.validateEntry({ id: IM.newId(), mime: made.mime, w: made.w, h: made.h, data: IM.toBase64(made.bytes) });
      if (!entry || !IM.entryBytes(entry)) return refuse('encode');
      let sealed = null;
      if (key) {
        try {
          [sealed] = await sealImages(key, [entry]);
        } catch (err) {
          console.error('image seal failed', errName(err));
          return refuse('seal');
        }
        if (stale()) return false;
      }
      // From here on nothing waits: the limits are checked against the state as it is now, then the image and its
      // reference are added together.
      const full = IM.addProblem({ count: imagesOf(note).length, used: imageBytesUsed(), size: made.bytes.length });
      if (full) return refuse(full);
      const place = imageReferenceAt(entry.id, alt);
      if (!place.fits) { toast('This note has reached the size limit, so the image was not added.', 'error'); return false; }
      const first = imagesOf(note).length === 0;
      if (sealed) {
        note.images = [...imagesOf(note), sealed]; // stored as ciphertext only
        if (!S.imgPlain.has(note.id)) S.imgPlain.set(note.id, new Map());
        S.imgPlain.get(note.id).set(entry.id, entry);
      } else {
        note.images = [...imagesOf(note), entry];
      }
      markChanged();
      replaceRange(place.start, place.end, place.text); // its input event saves (or seals) and redraws, as typing does
      const addedId = entry.id;
      const wasRedacted = redact && redactedCount > 0;
      const redactAction = wasRedacted ? null : [{ label: 'Redact…', fn: () => { redactExistingImage(note, addedId); } }];
      if (first && platform.isDesktop && note.file) {
        if (redactAction) {
          toast('Image added. This note is linked to a file: the file gets the text only, the pictures stay in CyberPad.', 'info', redactAction);
        } else {
          toast('Image added. This note is linked to a file: the file gets the text only, the pictures stay in CyberPad.');
        }
      } else if (first && browserLinks.has(note.id)) {
        toast('Images stay in CyberPad. Saving to the workspace writes the text only.', 'info', redactAction);
      } else if (wasRedacted) {
        toast(made.asJpeg
          ? `Redacted image added as JPEG (${made.w} × ${made.h}, ${sizeText(made.bytes.length)}): as PNG it was over ${IM.LIMITS.imageBytes / 1048576} MB.`
          : `Redacted image added (${made.w} × ${made.h}, ${sizeText(made.bytes.length)}).`);
      } else if (redact) {
        toast(made.asJpeg
          ? `Image added as JPEG (no redactions drawn, ${made.w} × ${made.h}, ${sizeText(made.bytes.length)}): as PNG it was over ${IM.LIMITS.imageBytes / 1048576} MB.`
          : `Image added (no redactions drawn, ${made.w} × ${made.h}, ${sizeText(made.bytes.length)}).`, 'info', redactAction);
      } else {
        toast(made.asJpeg
          ? `Image added as JPEG (${made.w} × ${made.h}, ${sizeText(made.bytes.length)}): as PNG it was over ${IM.LIMITS.imageBytes / 1048576} MB.`
          : `Image added (${made.w} × ${made.h}, ${sizeText(made.bytes.length)}).`, 'info', redactAction);
      }
      return true;
    } catch (err) {
      console.error('image add failed', errName(err));
      return refuse('decode');
    } finally {
      if (bytes instanceof Uint8Array) bytes.fill(0);
      imageBusy = false;
    }
  }

  const sizeText = (bytes) => (bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);

  /** Insert image…: the page's own file chooser. What it suggests is a convenience; the type is decided by the file's bytes. */
  function insertImageCommand() {
    if (appLocked()) return;
    const problem = imageTargetProblem(active());
    if (problem) { toast(problem, 'error'); return; }
    const input = h('input', { type: 'file', hidden: true });
    input.accept = 'image/png,image/jpeg';
    input.addEventListener('change', () => {
      const file = input.files && input.files[0];
      if (file) addImageFile(file);
    }, { once: true });
    input.click();
  }

  /** Insert redacted image…: picks a file and opens the redaction modal before anything is added to the note. */
  function insertRedactedImageCommand() {
    if (appLocked()) return;
    const problem = imageTargetProblem(active());
    if (problem) { toast(problem, 'error'); return; }
    const input = h('input', { type: 'file', hidden: true });
    input.accept = 'image/png,image/jpeg';
    input.addEventListener('change', () => {
      const file = input.files && input.files[0];
      if (file) addImageFile(file, 'image', { redact: true });
    }, { once: true });
    input.click();
  }

  /**
   * Interactive redaction modal (`sensitive: true`): lets the user draw blackout or pixelate boxes on `bitmap`,
   * supports Ctrl+Z inside the modal, and always disposes all canvas/pixel buffers in `finally`.
   * Resolves `{ canvas, appliedCount }` on Apply, or `null` on Cancel, Esc, lock, or no changes when required.
   */
  async function redactImageDialog(bitmap, title = 'Redact image', opts = {}) {
    if (appLocked() || !bitmap || !window.NP || !window.NP.redactui) return null;
    const gen = M.gen;
    const lgen = lockGen;
    const allowEmpty = Boolean(opts && opts.allowEmpty);
    let ui = null;
    try {
      ui = window.NP.redactui.buildRedactor(bitmap);
    } catch (err) {
      console.error('image redact init failed', errName(err));
      return null;
    }
    const onKeyDown = (e) => {
      if (appLocked() || !els.modal.open) return;
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        e.stopPropagation();
        ui.undo();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    try {
      const res = await showDialog({
        title,
        className: 'wide redact-modal',
        sensitive: true,
        body: [ui.el],
        actions: [
          { label: 'Cancel', value: null },
          { label: 'Apply redaction', value: 'apply', className: 'btn-primary' },
        ],
        initialFocus: '.redact-mode',
      });
      if (res !== 'apply' || appLocked() || gen !== M.gen || lgen !== lockGen) return null;
      const appliedCount = ui.count();
      if (!allowEmpty && appliedCount === 0) {
        toast('No redactions were drawn.');
        return null;
      }
      const canvas = ui.renderFinalCanvas();
      return canvas ? { canvas, appliedCount } : null;
    } finally {
      document.removeEventListener('keydown', onKeyDown);
      ui.dispose();
    }
  }

  /**
   * Redacts an existing stored image of an editable Markdown note in place: decodes via the standard verified path,
   * opens the sensitive redaction modal, re-encodes under the 2 MB / 20 MB limits (accounting for replacing the old
   * entry), re-seals under the note's key when encrypted, revokes stale blob URLs, redraws, and persists.
   */
  async function redactExistingImage(note, id) {
    const refuse = (reason) => { toast(IM.reasonText(reason), 'error'); return false; };
    if (appLocked()) return false;
    if (!note || noteById(note.id) !== note || active() !== note || !isEditable(note) || isScript(note)) return false;
    if (imageBusy) { toast('Another image is still being added. Try again in a moment.'); return false; }
    const entry = imageEntry(note, id);
    const bytes = entry ? IM.entryBytes(entry) : null;
    if (!entry || !bytes) { toast('That image is not available to redact.', 'error'); return false; }
    const info = IM.inspect(bytes);
    if (!info.ok) { bytes.fill(0); return refuse(info.reason); }
    const gen = M.gen;
    const lgen = lockGen;
    const key = note.cipher ? S.keys.get(note.id) : null;
    const stale = () => gen !== M.gen || lgen !== lockGen || appLocked() || noteById(note.id) !== note
      || active() !== note || !isEditable(note) || isScript(note)
      || (note.cipher ? S.keys.get(note.id) : null) !== key
      || !imagesOf(note).some((e) => e && e.id === id);
    imageBusy = true;
    try {
      const req = {
        ...info,
        transform: async (scaled) => {
          const out = await redactImageDialog(scaled, 'Redact image', { allowEmpty: false });
          return out ? out.canvas : null;
        },
      };
      const made = await reencodeImage(bytes, req);
      if (stale()) return false;
      if (!made.ok) return made.reason === 'cancelled' ? false : refuse(made.reason);
      const fresh = IM.validateEntry({ id, mime: made.mime, w: made.w, h: made.h, data: IM.toBase64(made.bytes) });
      if (!fresh || !IM.entryBytes(fresh)) return refuse('encode');
      const checkBudget = () => {
        const list = imagesOf(note);
        const idx = list.findIndex((e) => e && e.id === id);
        if (idx < 0) return { idx: -1, problem: 'decode' };
        const oldSize = IM.entryBytesCount(list[idx]);
        const usedWithout = Math.max(0, imageBytesUsed() - oldSize);
        return {
          idx,
          list,
          problem: IM.addProblem({ count: Math.max(0, list.length - 1), used: usedWithout, size: made.bytes.length }),
        };
      };
      const pre = checkBudget();
      if (pre.idx < 0) return false;
      if (pre.problem) return refuse(pre.problem);
      let sealed = null;
      if (key) {
        try {
          [sealed] = await sealImages(key, [fresh]);
        } catch (err) {
          console.error('image seal failed', errName(err));
          return refuse('seal');
        }
        if (stale()) return false;
      }
      const post = checkBudget();
      if (post.idx < 0) return false;
      if (post.problem) return refuse(post.problem);
      const next = [...post.list];
      if (sealed) {
        next[post.idx] = sealed;
        const open = S.imgPlain.get(note.id);
        if (open) open.set(id, fresh);
      } else {
        next[post.idx] = fresh;
      }
      note.images = next;
      note.updated = Date.now();
      imageUrls.releaseNote(note.id);
      if (ref.id === note.id) ref.shown = null;
      renderPreview();
      persistNow();
      toast(made.asJpeg ? 'Image redacted (saved as JPEG).' : 'Image redacted.');
      return true;
    } catch (err) {
      console.error('image redact failed', errName(err));
      return refuse('encode');
    } finally {
      bytes.fill(0);
      imageBusy = false;
    }
  }

  const DROP_MAX = 20; // files taken from one drop, as for an import
  const IMAGE_NAME_RE = /\.(png|jpe?g|gif|webp|bmp|ico|tiff?|avif|heic)$/i;

  /**
   * Files dropped on the editor. A file that starts like a PNG or JPEG, or that is named or typed like a picture
   * and is not a file CyberPad imports as text, takes the image path, where its bytes decide and a refusal says
   * why. Everything else is imported as before.
   */
  async function dropOnEditor(dropped) {
    const gen = M.gen;
    const gone = () => gen !== M.gen || appLocked();
    const pictures = [];
    const others = [];
    if (dropped.length > DROP_MAX) toast(`Only the first ${DROP_MAX} of the ${dropped.length} dropped files were taken; the rest were ignored.`, 'error');
    for (const file of dropped.slice(0, DROP_MAX)) {
      let head = null;
      try {
        head = new Uint8Array(await file.slice(0, 16).arrayBuffer());
      } catch (err) {
        console.error('drop read failed', errName(err));
      }
      if (gone()) return;
      const name = typeof file.name === 'string' ? file.name : '';
      const ext = name.includes('.') ? name.split('.').pop().toLowerCase() : '';
      const hinted = !store.IMPORT_EXTENSIONS.includes(ext) && (IMAGE_NAME_RE.test(name) || /^image\//.test(String(file.type)));
      if ((head && IM.sniff(head)) || hinted) pictures.push(file);
      else others.push(file);
    }
    for (const file of pictures) {
      await addImageFile(file);
      if (gone()) return;
    }
    if (others.length) importFiles(others);
  }

  /**
   * An image larger, in a dialog: the same blob address, fitted to the window, with its description. Any lock
   * closes it (it may show a picture of an encrypted note), and its use of the address ends with it.
   */
  let imageDialogSeq = 0;
  async function showImageDialog(note, id, from) {
    if (!note || appLocked()) return;
    const gen = M.gen;
    const lgen = lockGen;
    const slot = `dialog:${++imageDialogSeq}`;
    const shown = from && typeof from.querySelector === 'function' ? from.querySelector('img') : null;
    const alt = shown && typeof shown.alt === 'string' ? shown.alt.slice(0, IM.LIMITS.alt) : '';
    const src = imageSource(note, id, slot);
    const img = src ? imageElement(src.src, alt, src.w, src.h) : null;
    if (!img) { imageUrls.end(slot); return; }
    const fromPreview = Boolean(from && els.preview && els.preview.contains(from));
    const canRedact = fromPreview && note === active() && isEditable(note) && !isScript(note) && !appLocked();
    const res = await showDialog({
      title: 'Image',
      className: 'wide image-view',
      sensitive: true,
      body: [
        h('div', { class: 'image-frame' }, img),
        h('p', { class: 'image-alt' }, alt ? `${alt} (${src.w} × ${src.h})` : `No description (${src.w} × ${src.h})`),
      ],
      actions: [
        ...(canRedact ? [{ label: 'Redact…', value: 'redact' }] : []),
        ...(alt ? [{ label: 'Copy description', value: 'copy' }] : []),
        { label: 'Close', value: null, className: 'btn-primary' },
      ],
      initialFocus: '.modal-actions .btn-primary',
    });
    imageUrls.end(slot);
    imageUrls.sweep();
    if (res === 'redact' && canRedact && !appLocked() && gen === M.gen && lgen === lockGen && active() === note && isEditable(note) && !isScript(note)) {
      await redactExistingImage(note, id);
      return;
    }
    // From an encrypted note the clipboard is cleared afterwards; from a plain one (also in the reference pane, with an encrypted note in the editor) it is not.
    if (res === 'copy' && !appLocked()) copyText(alt, note.cipher ? true : NOT_FROM_NOTE);
  }

  /**
   * Lets go of unused images (images.pruneUnused): an image goes only when neither its own note's text or earlier
   * versions mention it, nor those of any other note that can be read, so a reference moved to another note never
   * costs the picture. `readable(note)` gives the text of a note, or null to leave the note alone (a locked note:
   * its text cannot be read, so it neither loses images nor keeps another note's). Returns how many went.
   */
  function pruneImages(readable) {
    const notes = S.notes;
    const result = IM.pruneUnused(notes.map((n) => ({ images: imagesOf(n), body: readable(n), history: n.history })));
    let removed = 0;
    notes.forEach((n, i) => {
      const out = result[i];
      if (!out.removed) return;
      removed += out.removed;
      if (out.kept.length) n.images = out.kept;
      else { delete n.images; delete n.imagesPending; }
      const open = S.imgPlain.get(n.id);
      if (open) {
        const keep = new Set(out.kept.map((e) => e.id));
        for (const id of [...open.keys()]) if (!keep.has(id)) open.delete(id);
        if (!open.size) S.imgPlain.delete(n.id);
      }
    });
    return removed;
  }

  /** Remove unused images: every note whose text can be read; a locked note is left alone. Says how many went. */
  function removeUnusedImages() {
    if (appLocked()) return;
    const locked = S.notes.filter((n) => imagesOf(n).length && isLocked(n)).length;
    const removed = pruneImages((n) => { const body = isLocked(n) ? null : bodyOf(n); return typeof body === 'string' ? body : null; });
    if (removed) {
      persistNow();
      renderPreview(); // also releases the blob address of anything that went
    }
    toast((removed ? `${plural(removed, 'unused image')} removed.` : 'No unused images.')
      + (locked ? ` ${plural(locked, 'locked note')} ${locked === 1 ? 'was' : 'were'} not looked at.` : ''));
  }

  /**
   * At start only, never while editing (so that an undo can bring a reference back): unused images of plain notes
   * are let go. Encrypted notes are locked at start, so theirs stay until "Remove unused images" is run with the
   * note unlocked. Says how many went, and saves the state without them.
   */
  function pruneImagesAtStart() {
    const removed = pruneImages((n) => (n.cipher ? null : n.body));
    if (!removed) return;
    persistNow();
    toast(`${plural(removed, 'unused image')} removed at start: no note mentions ${removed === 1 ? 'it' : 'them'} any more.`);
  }

  /**
   * Before a report is built from `notes` (the ones whose images may be read: the caller decides): which picture
   * each image id in their texts stands for (images.resolveSources). An id is resolved from the note whose own text
   * mentions it; when two notes hold different pictures under one id, their texts get fresh ids for the report.
   * Returns { body(note), lookup }: the text to build the report from, and the entries by id.
   */
  function reportPlan(notes) {
    const texts = notes.map((n) => (isLocked(n) ? null : bodyOf(n)));
    const plan = IM.resolveSources(notes.map((n, i) => {
      if (typeof texts[i] !== 'string' || !imagesOf(n).length) return { body: typeof texts[i] === 'string' ? texts[i] : '', images: [] };
      const ids = IM.refsIn(texts[i]);
      const readable = imagesOf(n).filter((st) => st && ids.has(st.id)).map((st) => openEntry(n, st)).filter((e) => e && IM.entryBytes(e));
      return { body: texts[i], images: readable };
    }));
    const bodies = new Map();
    notes.forEach((n, i) => { if (typeof texts[i] === 'string') bodies.set(n, plan.bodies[i]); });
    return { body: (n) => (bodies.has(n) ? bodies.get(n) : bodyOf(n)), lookup: plan.lookup };
  }

  /**
   * The images a report's text shows, by the plan made before it was built, as far as the limits allow:
   * { kept, left }. `kept` are readable entries in the order the text mentions them; `left` counts the ones that
   * did not fit.
   */
  function reportImages(body, plan) {
    const found = [...IM.refsIn(body)].map((id) => plan.lookup.get(id)).filter(Boolean);
    return IM.fitCopies(found, { count: 0, used: imageBytesUsed() });
  }

  /** A report's text with a closing line that counts the images left out, when there are any and the line still fits. */
  function withImagesLeftOut(body, left, lang) {
    const line = IM.leftOutLine(left, lang);
    if (!line || body.length + line.length + 3 > store.LIMITS.body) return body;
    return `${body}${body.endsWith('\n') ? '' : '\n'}\n${line}\n`;
  }

  /**
   * A Markdown note's text as it is exported: each picture the preview shows becomes a `data:` address in the file
   * (images.inlineData; a reference in a code span or a code block stays text). { text, count, added }: what is
   * written, how many pictures are in it and how many characters they add. The dialog's numbers come from here,
   * so they are the numbers of what is written. Only text in a file: no element ever gets a `data:` address.
   */
  function exportWithImages(note, text) {
    return IM.inlineData(text, (id) => checkedImageEntry(note, id));
  }

  const exportImageNotice = (plan) => `This note shows ${plural(plan.count, 'image')}. ${plan.count === 1 ? 'It is' : 'They are'} written into the file itself, so the file is complete on its own and ${sizeText(plan.added)} larger.`;

  /**
   * Text pasted into a Markdown note may refer to pictures of another note (a reference cut from one note and
   * pasted here). For every id the pasted text mentions that this note lacks and another readable note holds, the
   * picture is copied here, within the limits, so the reference keeps showing it. For an encrypted target the
   * copies are sealed with its key first. A picture of an encrypted note is never copied into a plain note: that
   * is refused and said, as the safer of the two choices. A toast says how many were copied and how many were not.
   */
  function adoptPastedImages(note, text) {
    if (!isEditable(note) || isScript(note) || typeof text !== 'string' || !text.includes(IM.SCHEME)) return;
    const have = new Set(imagesOf(note).map((e) => e.id));
    const wanted = new Set([...IM.refsIn(text)].filter((id) => !have.has(id)).slice(0, IM.LIMITS.perNote));
    if (!wanted.size) return;
    const found = new Map();
    const refused = new Set();
    for (const n of S.notes) {
      if (n === note) continue;
      for (const stored of imagesOf(n)) {
        if (!stored || !wanted.has(stored.id) || found.has(stored.id)) continue;
        const entry = openEntry(n, stored);
        if (!entry || !IM.entryBytes(entry)) continue;
        if (n.cipher && !note.cipher) { refused.add(stored.id); continue; } // nothing of an encrypted note goes into a plain one unasked
        found.set(stored.id, entry);
      }
    }
    for (const id of found.keys()) refused.delete(id);
    const fit = IM.fitCopies([...wanted].map((id) => found.get(id)).filter(Boolean), { count: imagesOf(note).length, used: imageBytesUsed(), taken: have });
    const said = (copied) => {
      const parts = [];
      if (copied) parts.push(`${plural(copied, 'picture')} copied from ${copied === 1 ? 'its' : 'their'} note into this one.`);
      if (fit.left) parts.push(`${plural(fit.left, 'picture')} could not be copied: the limits for images are reached.`);
      if (refused.size) parts.push(`${plural(refused.size, 'picture')} of an encrypted note ${refused.size === 1 ? 'was' : 'were'} not copied into this plain note. Encrypt this note first, or add ${refused.size === 1 ? 'it' : 'them'} again.`);
      if (parts.length) toast(parts.join(' '), fit.left || refused.size ? 'error' : 'info');
    };
    if (!fit.kept.length) { said(0); return; }
    const copies = fit.kept.map(copyImageEntry);
    if (!note.cipher) {
      note.images = [...imagesOf(note), ...copies];
      markChanged(); // the paste's own input event saves and redraws
      said(copies.length);
      return;
    }
    const key = S.keys.get(note.id);
    const gen = M.gen;
    sealImages(key, copies).then((sealed) => {
      // Locked, cleared, deleted or re-keyed meanwhile: nothing is added.
      if (gen !== M.gen || appLocked() || noteById(note.id) !== note || !note.cipher || S.keys.get(note.id) !== key) return;
      const now = new Set(imagesOf(note).map((e) => e.id));
      const add = sealed.filter((e) => !now.has(e.id));
      if (!add.length || imagesOf(note).length + add.length > IM.LIMITS.perNote) return;
      note.images = [...imagesOf(note), ...add];
      if (!S.imgPlain.has(note.id)) S.imgPlain.set(note.id, new Map());
      for (const e of copies) if (add.some((x) => x.id === e.id)) S.imgPlain.get(note.id).set(e.id, e);
      persistNow();
      renderPreview();
      said(add.length);
    }, (err) => {
      console.error('image seal failed', errName(err));
      toast(IM.reasonText('seal'), 'error');
    });
  }

  /** What an imported backup's notes keep of their images next to the ones already held: { notes, dropped }. */
  function fitImportedImages(incoming) {
    const lists = incoming.map((n) => imagesOf(n));
    const capped = IM.capTotal(lists, Math.max(0, IM.LIMITS.totalBytes - imageBytesUsed()));
    if (!capped.dropped) return { notes: incoming, dropped: 0 };
    const notes = incoming.map((n, i) => {
      if (capped.lists[i] === lists[i]) return n;
      const copy = { ...n };
      if (capped.lists[i].length) copy.images = capped.lists[i];
      else delete copy.images;
      return copy;
    });
    return { notes, dropped: capped.dropped };
  }

  /** Resolves when the pictures in the preview are decoded, and after two seconds at the latest: printing does not wait for a stuck one. */
  function previewImagesReady() {
    const pics = [...els.preview.querySelectorAll('img.note-img')];
    if (!pics.length) return Promise.resolve();
    // A picture that fails to decode is printed as the browser shows it; that is not a reason to stop the print.
    const all = Promise.all(pics.map((img) => (typeof img.decode === 'function' ? img.decode().catch(() => undefined) : undefined)));
    return Promise.race([all, new Promise((resolve) => { setTimeout(resolve, 2000); })]);
  }

  // ---------------------------------------------------------- note actions

  const noteExists = (id) => Boolean(noteById(id));

  function goBack() {
    if (appLocked()) return false;
    const id = navHistory.back(noteExists);
    if (!id) return false;
    openNote(id, { recordHistory: false });
    return true;
  }

  function goForward() {
    if (appLocked()) return false;
    const id = navHistory.forward(noteExists);
    if (!id) return false;
    openNote(id, { recordHistory: false });
    return true;
  }

  function openNote(id, { focus = true, recordHistory = true } = {}) {
    if (!noteById(id)) return;
    closeSlash();
    closeWiki();
    hideSeltools();
    arrowMemo = null;
    if (recordHistory !== false) {
      if (S.activeId && noteById(S.activeId) && navHistory.current() !== S.activeId) navHistory.push(S.activeId);
      navHistory.push(id);
    }
    S.activeId = id;
    expandFolder(noteById(id).folder); // opening a note shows the folder it is in
    schedulePersist();
    renderEditor();
    renderList();
    renderPreview();
    updateStatus();
    checkBrowserLink();
    if (!els.findbar.hidden) computeMatches();
    runSecretScan();
    if (narrow.matches) setDrawer(false);
    if (focus && isEditable(active()) && paneLayout().view !== 'preview') els.editor.focus();
    else if (focus && isLocked(active())) els.unlockPass.focus();
  }

  /** `pics`: image entries ({ id, mime, w, h, data }) the new plain note starts with; the caller has checked the limits. */
  function addNote(body, caretPos, folder = '', lang = '', pics = null) {
    if (S.notes.length >= store.LIMITS.notes) {
      toast(`You have reached ${store.LIMITS.notes} notes. Delete some to make room.`, 'error');
      return null;
    }
    const n = store.createNote(body);
    const clean = store.cleanFolder(folder);
    n.folder = clean && folders.canAddFolder(S.notes, clean).ok ? clean : '';
    n.lang = codeedit.language(lang) ? lang : '';
    if (Array.isArray(pics) && pics.length) n.images = pics;
    S.notes.push(n);
    S.query = '';
    els.search.value = '';
    openNote(n.id);
    renderTags();
    if (typeof caretPos === 'number') els.editor.setSelectionRange(caretPos, caretPos);
    persistNow();
    return n;
  }

  function newNote() {
    if (disk.active) return disk.createChild(true);
    const note = active();
    const folder = note ? note.folder : ''; // a new note joins the folder of the note that was open
    if (S.tag) addNote(`\n\n#${S.tag}`, 0, folder);
    else addNote('', 0, folder);
  }

  function openDaily() {
    const title = `Log ${T.ymd(new Date())}`;
    const existing = findNoteByTitle(title);
    if (existing) { openNote(existing.id); return; }
    const body = `# ${title}\n\n- `;
    addNote(body, body.length);
  }

  function openOrCreateByTitle(raw) {
    const title = String(raw).replace(/[\r\n]+/g, ' ').trim().slice(0, 200);
    if (!title) return;
    const existing = findNoteByTitle(title);
    if (existing) { openNote(existing.id); return; }
    const body = `# ${title}\n\n`;
    const open = active();
    if (addNote(body, body.length, open ? open.folder : '')) toast(`Created "${title}".`);
  }

  function togglePin() {
    const note = active();
    if (!note) return;
    note.pinned = !note.pinned;
    persistNow();
    renderList();
    toast(note.pinned ? 'Pinned to the top of the list.' : 'Unpinned.');
  }

  function duplicateNote() {
    const note = active();
    if (!isEditable(note) || note.cipher) return;
    // The copy gets its own copies of the images, as far as the limits allow.
    const fit = IM.fitCopies(imagesOf(note), { count: 0, used: imageBytesUsed() });
    if (!addNote(note.body, undefined, note.folder, note.lang, fit.kept.map(copyImageEntry))) return;
    if (fit.left) toast(`${plural(fit.left, 'image')} could not be copied: ${IM.reasonText('total')}`, 'error');
  }

  const UNDO_MS = 10000;

  /** A note nobody has used: no text, language, encryption, pin, folder, file or history, and never changed. */
  const isUnusedBlank = (n) => !n.body && !n.lang && !n.cipher && !n.pinned && !n.folder && !n.file && !browserLinks.has(n.id) && !n.history.length && n.updated === n.created;

  /**
   * Makes the pending delete final. Only now is the host told to forget a linked file, and only when no note on the
   * page holds that link (another note may have taken it over during the undo window). Best effort: a failure is left for the next prune.
   */
  function finalizePendingDelete() {
    const p = S.pendingDelete;
    if (!p) return;
    S.pendingDelete = null;
    clearTimeout(p.timer);
    if (p.toastEl) p.toastEl.remove();
    // A full bin lets go of its oldest note only now that the delete cannot be undone any more. What was saved in
    // the meantime already left it out (store.serialize writes the newest 200), so nothing has to be saved here.
    if (S.trash.length > store.LIMITS.trash) S.trash = store.capTrash(S.trash);
    if (platform.isDesktop) forgetFileState(p.note.id);
    if (p.link && !noteByLink(p.link.linkId)) forgetHostLink(p.link.linkId);
  }

  /**
   * Puts the pending delete back. Returns whether the note is back. A refusal (the id exists, the note limit) ends the
   * pending delete with a plain reason: nothing the user can do within the window would make a retry work.
   */
  function undoDelete(p = S.pendingDelete, { fromList = false } = {}) {
    if (!p || S.pendingDelete !== p) return false; // already final
    if (noteById(p.note.id)) { finalizePendingDelete(); toast('That note is already back.'); return false; }
    if (S.notes.length >= store.LIMITS.notes) {
      finalizePendingDelete();
      toast(p.binned
        ? 'You have the maximum number of notes. Delete one, then restore this note from the bin.'
        : 'You have the maximum number of notes. Delete one and import your backup to get this note back.', 'error');
      return false;
    }
    S.pendingDelete = null;
    clearTimeout(p.timer);
    if (p.toastEl) p.toastEl.remove();
    const note = p.note;
    if (p.binned) S.trash = S.trash.filter((e) => e.note.id !== note.id); // the note itself returns, so its copy leaves the bin
    const notes = [];
    // Another note took this note's file link during the window: the note returns unlinked, so one file keeps one note.
    if (note.file && noteByLink(note.file.linkId)) {
      note.file = null;
      if (platform.isDesktop) forgetFileState(note.id);
      notes.push('Its file is now linked to another note.');
    }
    // Past LIMITS.folders (counting every level) is not allowed: the note returns with no folder.
    if (note.folder && !folders.canAddFolder(S.notes, note.folder).ok) {
      note.folder = '';
      notes.push(`It is back without its folder, because you already have ${store.LIMITS.folders} folders.`);
    }
    // The blank note made when the last note was deleted goes, unless the user has started using it.
    const blank = p.blankId ? noteById(p.blankId) : null;
    if (blank && isUnusedBlank(blank)) {
      S.notes = S.notes.filter((n) => n.id !== blank.id);
      S.meta.delete(blank.id);
      navHistory.remove(blank.id);
    }
    S.notes.splice(Math.min(p.index, S.notes.length), 0, note); // an encrypted note has no key in S.keys, so it returns locked
    S.query = '';
    els.search.value = '';
    openNote(note.id, { focus: !fromList }); // renders the list, editor and preview; from the list, focus stays in the list
    renderTags();
    persistNow();
    if (fromList) {
      if (!isFlatList()) focusTreeKey({ kind: 'note', id: note.id });
      else {
        const row = [...els.noteList.querySelectorAll('.note-item')].find((b) => b.dataset.id === note.id);
        if (row) row.focus();
      }
    }
    if (notes.length) toast(`Note restored. ${notes.join(' ')}`);
    return true;
  }

  /**
   * A file link held only by the pending delete: the host still has it, so the page must not treat it as free.
   * The note is restored (one link per file), and its holder is returned; null when the link is not the pending note's.
   */
  function restorePendingHolding(linkId) {
    const p = S.pendingDelete;
    if (!p || !p.link || p.link.linkId !== linkId) return null;
    // Whether or not the note can come back, this delete must not drop the link: the file is being opened or linked again.
    p.link = null;
    return undoDelete(p) ? noteByLink(linkId) : null;
  }

  async function deleteNote(note = active()) {
    if (!note) return;
    const fromList = els.noteList.contains(document.activeElement);
    const link = platform.isDesktop && note.file ? note.file : null;
    const choice = await showDialog({
      title: `Delete "${titleOf(note)}"?`,
      className: 'danger',
      sensitive: true, // may show the title of an unlocked encrypted note (even when inactive): any lock closes and empties it
      body: [
        h('p', null, `Move to bin keeps the note in the bin for about ${BIN_DAYS} days: restore it from the command palette (Open the bin…). You can also undo this for ${UNDO_MS / 1000} seconds.${link ? ' The file stays where it is; a note restored from the bin comes back without its link to it.' : ''}`),
        h('p', null, binStorageText(note)),
      ],
      actions: [
        { label: 'Cancel', value: null },
        { label: 'Delete forever', value: 'forever', className: 'btn-danger' },
        { label: 'Move to bin', submit: true, className: 'btn-primary' }, // the default: Enter and the first focus
      ],
    });
    if ((choice !== true && choice !== 'forever') || appLocked() || !noteById(note.id)) return;
    const binned = choice === true;
    // Pending edits of an unlocked encrypted note are sealed first, so Undo brings back its latest text.
    if (note.cipher) { await flushSeals(); if (!noteById(note.id)) return; }
    finalizePendingDelete(); // only the latest delete can be undone
    const wasOpen = S.activeId === note.id;
    const rowIds = [...els.noteList.querySelectorAll('.note-item')].map((b) => b.dataset.id);
    const at = rowIds.indexOf(note.id);
    clearTimeout(S.sealTimers.get(note.id));
    S.sealTimers.delete(note.id);
    const index = S.notes.findIndex((n) => n.id === note.id);
    browserLinks.delete(note.id);
    S.notes = S.notes.filter((n) => n.id !== note.id);
    navHistory.remove(note.id);
    S.keys.delete(note.id);
    S.plain.delete(note.id);
    S.imgPlain.delete(note.id);
    imageUrls.releaseNote(note.id); // a deleted note shows no picture any more
    S.meta.delete(note.id);
    // The bin gets a copy as the note is stored: an encrypted note as ciphertext only (its key and text were dropped
    // just above), and never the link to a file. It is saved with the delete, so it survives a crash or a lock.
    if (binned) S.trash = store.addToTrash(S.trash, note, Date.now());
    if (refOpen() && RP.afterDelete(ref.id, note.id) === null) closeRef(); // the reference note was deleted: the pane closes
    let blankId = null;
    if (!S.notes.length) { const blank = store.createNote(''); blankId = blank.id; S.notes.push(blank); }
    pruneCollapsed();
    persistNow();
    if (wasOpen || !noteById(S.activeId)) {
      openNote(sortedNotes()[0].id, { focus: !fromList }); // the normal open path; the list keeps focus when the delete came from it
      renderAll();
    } else { // another note was deleted: the open note's editor is left alone
      renderList();
      renderTags();
      if (!$('outline').hidden) renderPreview();
      updateStatus();
    }
    const p = { note, index, link, blankId, binned, timer: 0, toastEl: null };
    S.pendingDelete = p;
    p.toastEl = toast(`${binned ? 'Note moved to the bin' : 'Note deleted'}. Press Ctrl+Z in the list or choose Undo.`, 'info', [{ label: 'Undo', fn: () => undoDelete(p) }]);
    p.timer = setTimeout(finalizePendingDelete, UNDO_MS);
    if (!binned) warnNotWritten();
    if (fromList) { // focus moves to the neighbouring row: the next one, else the previous one, else New note
      if (!isFlatList()) {
        const nextId = [rowIds[at + 1], rowIds[at - 1]].find((id) => id && id !== note.id && treeRows.some((r) => r.kind === 'note' && r.id === id));
        if (nextId) focusTreeKey({ kind: 'note', id: nextId });
        else if (note.folder && focusTreeKey({ kind: 'folder', path: note.folder })) { /* parent kept focus */ }
        else if (treeRows.length) setRovingFocus(treeRows[0], { focus: true });
        else els.btnNew.focus();
      } else {
        const rows = [...els.noteList.querySelectorAll('.note-item')];
        const pick = [rowIds[at + 1], rowIds[at - 1]].filter((id) => id && id !== note.id)
          .map((id) => rows.find((b) => b.dataset.id === id)).find(Boolean);
        (pick || els.btnNew).focus();
      }
    }
  }

  // ------------------------------------------------------------------ bin
  // Deleted notes, kept for about 30 days in the saved state (S.trash). Nothing here reads S.keys or S.plain: a note
  // in the bin is never decrypted, and an encrypted one is only ever called "Encrypted note".

  const BIN_DAYS = Math.round(store.LIMITS.trashMs / 86400000);
  const BIN_ROUNDS = 2 * store.LIMITS.trash + 50; // how often the bin dialog reopens at most: after each row action
  const binStartedAt = performance.now();         // a clock that cannot be set: how long the page has been running
  let binSeenExpired = new Set();                 // the entries the last hourly check found expired (store.purgeStep)

  /** Where a deleted note's text is until the bin lets go of it: said in the delete dialog and in the bin. */
  function binStorageText(note) {
    const said = [];
    if (masterOn()) said.push('The bin is encrypted with the rest of your notes.');
    else if (note && note.cipher) said.push('An encrypted note stays encrypted in the bin.');
    else said.push('Until then the text of a note in the bin stays readable in the saved notes on this computer (an encrypted note stays encrypted).');
    if (!S.storageOk) said.push('Notes are not being saved in this session, so Delete forever removes a note from this window only: nothing is removed from storage.');
    else if (platform.isDesktop) said.push('Delete forever removes a note from the saved notes at once; the previous save (notes.json.bak) still holds it until the next save.');
    else said.push('Delete forever removes a note from storage at once.');
    return said.join(' ');
  }

  /** After a note was removed for good: says so when saving is off, because then nothing was written. Returns whether it said it. */
  function warnNotWritten() {
    if (S.storageOk) return false;
    toast('Notes are not being saved in this session, so nothing was removed from storage.', 'error');
    return true;
  }

  /** The title a note has in the bin. An encrypted note has no title there, whatever is unlocked on the page. */
  function binTitle(n) {
    if (n.cipher) return 'Encrypted note';
    return n.lang ? scriptTitle(n.body) : T.deriveTitle(IM.titleSource(n.body));
  }

  /**
   * The hourly check for notes whose time in the bin is up. store.purgeStep decides: nothing goes in the first ten
   * minutes, while the clock looks wrong, or the first time a note is found expired. Nothing happens on a locked
   * or blocked page, or while saving is off.
   */
  function purgeBin() {
    if (appLocked() || M.blocked || !S.storageOk) { binSeenExpired = new Set(); return; }
    const step = store.purgeStep({ notes: S.notes, trash: S.trash, now: Date.now(), runningMs: performance.now() - binStartedAt, seen: binSeenExpired });
    binSeenExpired = step.seen;
    if (!step.removed) return;
    S.trash = step.trash;
    persistNow();
  }

  /** A pending delete whose note was removed from the bin for good ends now: its Undo must not bring the note back. */
  function endPendingFor(ids) {
    const p = S.pendingDelete;
    if (p && p.binned && ids.has(p.note.id)) finalizePendingDelete();
  }

  /** Puts a note of the bin back in the list and opens it. Returns whether it is back. */
  function restoreFromBin(id) {
    if (appLocked()) return false;
    const p = S.pendingDelete;
    if (p && p.binned && p.note.id === id) return undoDelete(p); // still in its undo window: the note itself returns
    const entry = S.trash.find((e) => e.note.id === id);
    if (!entry) { toast('That note is no longer in the bin.'); return false; }
    // The blank note made when the last note was deleted goes, as with Undo, unless it has been used.
    const blank = S.notes.length === 1 && isUnusedBlank(S.notes[0]) ? S.notes[0] : null;
    if (!blank && S.notes.length >= store.LIMITS.notes) {
      toast(`You have reached ${store.LIMITS.notes} notes. Delete some to make room.`, 'error');
      return false;
    }
    const note = { ...entry.note, history: entry.note.history.map((v) => ({ t: v.t, body: v.body })), file: null };
    if (blank) {
      S.notes = [];
      S.meta.delete(blank.id);
      navHistory.remove(blank.id);
    }
    if (noteById(note.id)) note.id = store.newId(); // a note with this id came in meanwhile (an import)
    const said = [];
    // Past LIMITS.folders (counting every level) is not allowed: the note returns with no folder.
    if (note.folder && !folders.canAddFolder(S.notes, note.folder).ok) {
      note.folder = '';
      said.push(`It is back without its folder, because you already have ${store.LIMITS.folders} folders.`);
    }
    S.trash = S.trash.filter((e) => e !== entry);
    // An encrypted note comes back locked: nothing of it is in memory.
    S.keys.delete(note.id);
    S.plain.delete(note.id);
    S.imgPlain.delete(note.id);
    imageUrls.releaseNote(note.id);
    S.meta.delete(note.id);
    S.notes.push(note);
    S.query = '';
    S.tag = null; // a tag filter could hide the restored note
    els.search.value = '';
    openNote(note.id); // renders the list, editor and preview, and opens the note's folder
    renderTags();
    persistNow();
    toast(['Note restored.', ...said].join(' '));
    return true;
  }

  /** Removes one note of the bin for good. Returns false when it is not in the bin any more. */
  function deleteFromBin(id) {
    if (appLocked()) return false;
    endPendingFor(new Set([id]));
    const before = S.trash.length;
    S.trash = S.trash.filter((e) => e.note.id !== id);
    if (S.trash.length === before) return false;
    persistNow();
    warnNotWritten();
    return true;
  }

  function emptyBin() {
    if (appLocked() || !S.trash.length) return;
    endPendingFor(new Set(S.trash.map((e) => e.note.id)));
    S.trash = [];
    persistNow();
    if (!warnNotWritten()) toast('The bin is empty.');
  }

  const binCount = (n) => `${n} deleted note${n === 1 ? '' : 's'}`;

  /**
   * The bin: every deleted note, newest first, with Restore and Delete forever. It shows note titles, so any lock
   * closes it. A row's button closes the dialog; after its question the bin opens again with fresh rows.
   */
  async function openBin() {
    if (!S.trash.length) { toast('The recycle bin is empty.'); return; }
    let focus = null; // { id, remove }: the row button to focus when the bin opens again
    for (let round = 0; round < BIN_ROUNDS; round++) {
      if (appLocked() || !S.trash.length) return;
      const now = Date.now();
      let picked = null; // { op, id }
      const pick = (op, id) => {
        if (appLocked()) return;
        picked = { op, id };
        if (finishCurrentDialog) finishCurrentDialog('row');
      };
      const list = h('ul', { class: 'bin-list' });
      const buttons = new Map();
      const entries = [...S.trash].sort((a, b) => b.deletedAt - a.deletedAt).slice(0, store.LIMITS.trash + 1);
      const order = entries.map((e) => e.note.id);
      for (const entry of entries) {
        const id = entry.note.id;
        const left = store.trashDaysLeft(entry.deletedAt, now);
        const where = entry.note.folder ? `In ${entry.note.folder}. ` : '';
        const due = left > 0 ? `${left} day${left === 1 ? '' : 's'} left` : 'due to be removed';
        const restore = h('button', { type: 'button', class: 'btn bin-restore' }, 'Restore');
        const remove = h('button', { type: 'button', class: 'btn-danger bin-remove' }, 'Delete forever');
        restore.addEventListener('click', () => pick('restore', id));
        remove.addEventListener('click', () => pick('remove', id));
        buttons.set(id, { restore, remove });
        list.append(h('li', { class: 'bin-row' },
          h('span', { class: 'bin-title' }, binTitle(entry.note)),
          // A time in the future (the clock was set back) is shown as now, and never as more than the full time left.
          h('span', { class: 'bin-meta' }, `${where}Deleted ${T.relativeTime(Math.min(entry.deletedAt, now), now)}, ${due}.`),
          restore, remove));
      }
      const shown = showDialog({
        title: 'Bin',
        className: 'wide bin',
        sensitive: true, // it shows the titles of deleted notes: any lock closes and empties it
        body: [
          h('p', null, `A deleted note stays here for about ${BIN_DAYS} days, then it is removed while CyberPad is running. The bin holds at most ${store.LIMITS.trash} notes; backups do not include it. ${binStorageText(null)}`),
          h('p', { class: 'bin-count' }, `${binCount(entries.length)}, newest first.`),
          list,
        ],
        actions: [
          { label: 'Empty the bin', value: 'empty', className: 'btn-danger' },
          { label: 'Close', value: null, className: 'btn-primary' },
        ],
        initialFocus: '.modal-actions .btn-primary',
      });
      const back = focus ? buttons.get(focus.id) : null;
      if (back) (focus.remove ? back.remove : back.restore).focus();
      focus = null;
      const res = await shown;
      if (appLocked()) return;
      if (res === 'row' && picked && picked.op === 'restore') { restoreFromBin(picked.id); return; }
      if (res === 'row' && picked && picked.op === 'remove') {
        const id = picked.id;
        const entry = S.trash.find((e) => e.note.id === id);
        if (!entry) { toast('That note is no longer in the bin.'); continue; } // the hourly check took it: fresh rows
        const at = order.indexOf(id);
        const answer = await showDialog({
          title: `Delete "${binTitle(entry.note)}" forever?`,
          className: 'danger',
          sensitive: true,
          body: [h('p', null, 'It will be removed from the bin for good. This cannot be undone.')],
          actions: [
            { label: 'Delete forever', value: 'forever', className: 'btn-danger' },
            { label: 'Cancel', submit: true, className: 'btn-primary' }, // the default: Enter and the first focus
          ],
        });
        if (appLocked()) return;
        if (answer !== 'forever') { focus = { id, remove: true }; continue; }
        if (!deleteFromBin(id)) toast('That note is no longer in the bin.');
        const near = order[at + 1] || order[at - 1] || null; // the row that took its place, else the one before
        focus = near ? { id: near, remove: false } : null;
        continue;
      }
      if (res !== 'empty' || !S.trash.length) return;
      const n = S.trash.length;
      const ok = await confirmDialog('Empty the bin?', `${binCount(n)} will be removed from storage for good. This cannot be undone.`, 'Empty the bin', true);
      if (appLocked()) return;
      if (ok) { emptyBin(); return; }
    }
  }

  function setTag(tag) {
    S.tag = S.tag === tag ? null : tag;
    renderList();
    renderTags();
    if (narrow.matches && S.tag) setDrawer(true);
  }

  // ----------------------------------------------------------- the editor

  function lineBounds(value, pos) {
    const start = value.lastIndexOf('\n', pos - 1) + 1;
    let end = value.indexOf('\n', pos);
    if (end < 0) end = value.length;
    return { start, end };
  }

  /** Replace a range in the editor while keeping the browser's undo stack. */
  let programmaticInsert = false; // set while replaceRange runs, so its input event never counts as typing
  function replaceRange(start, end, text, caretStart = start + text.length, caretEnd = caretStart) {
    programmaticInsert = true;
    try {
      replaceRangeNow(start, end, text, caretStart, caretEnd);
    } finally {
      programmaticInsert = false;
    }
    followSeltools();
  }

  function replaceRangeNow(start, end, text, caretStart, caretEnd) {
    const ed = els.editor;
    ed.focus();
    setSel(start, end);
    const before = ed.value;
    let ok = false;
    // execCommand acts on whatever has focus, so only use it when the editor really does.
    if (document.activeElement === ed) {
      if (text === '' && start !== end) ok = document.execCommand('delete', false);
      else if (text !== '') ok = document.execCommand('insertText', false, text);
    }
    const expected = before.slice(0, start) + text + before.slice(end);
    if (!ok || ed.value !== expected) {
      ed.value = expected;
      ed.dispatchEvent(new Event('input', { bubbles: true }));
    }
    setSel(caretStart, caretEnd);
  }

  function continueList() {
    const ed = els.editor;
    const { selectionStart: s, selectionEnd: e, value } = ed;
    if (s !== e) return false;
    const { start } = lineBounds(value, s);
    const cont = T.listContinuation(value.slice(start, s));
    if (!cont) return false;
    if (cont.empty) {
      replaceRange(start, s, '');
      return true;
    }
    replaceRange(s, s, `\n${cont.prefix}`);
    return true;
  }

  function trySolveLine() {
    const ed = els.editor;
    const { selectionStart: s, selectionEnd: e, value } = ed;
    if (s !== e) return false;
    const { start, end } = lineBounds(value, s);
    if (s !== end) return false;
    const line = value.slice(start, end);
    const res = calc.solveLine(line);
    if (!res) return false;
    replaceRange(end, end, (/\s$/.test(line) ? '' : ' ') + res.text);
    return true;
  }

  function shiftLines(dir) {
    const ed = els.editor;
    const { selectionStart: s, selectionEnd: e, value } = ed;
    const start = value.lastIndexOf('\n', s - 1) + 1;
    let end = value.indexOf('\n', e > s ? e - 1 : e);
    if (end < 0) end = value.length;
    const block = value.slice(start, end);
    const out = block.split('\n').map((l) => (dir > 0 ? `  ${l}` : l.replace(/^( {1,2}|\t)/, ''))).join('\n');
    if (out === block) return;
    if (s === e) {
      const delta = out.length - block.length;
      const caretPos = Math.max(start, s + delta);
      replaceRange(start, end, out, caretPos);
    } else {
      replaceRange(start, end, out, start, start + out.length);
    }
  }

  function toggleTaskAtCaret() {
    const ed = els.editor;
    const { selectionStart: s, value } = ed;
    const { start, end } = lineBounds(value, s);
    const line = value.slice(start, end);
    const next = T.toggleTask(line);
    replaceRange(start, end, next, Math.min(start + next.length, s + (next.length - line.length)));
  }

  /** Toggle a task box from the preview without stealing focus. */
  function toggleTaskLine(lineIdx) {
    const note = active();
    if (!isEditable(note)) return;
    const ed = els.editor;
    const value = ed.value;
    let start = 0;
    for (let i = 0; i < lineIdx; i++) {
      start = value.indexOf('\n', start) + 1;
      if (start === 0) return;
    }
    let end = value.indexOf('\n', start);
    if (end < 0) end = value.length;
    const line = value.slice(start, end);
    if (!T.isTask(line)) return;
    ed.setRangeText(T.toggleTask(line), start, end, 'preserve');
    ed.dispatchEvent(new Event('input', { bubbles: true }));
  }

  function scrollToOffset(pos) {
    const c = caret.coords(els.editor, pos);
    const ed = els.editor;
    if (c.top < 0 || c.top > ed.clientHeight - c.height * 2) ed.scrollTop += c.top - ed.clientHeight * 0.3;
  }

  function selectRange(start, end, { keepFocusOn } = {}) {
    const ed = els.editor;
    ed.focus();
    setSel(start, end);
    scrollToOffset(start);
    if (keepFocusOn) keepFocusOn.focus();
    scheduleStatus();
  }

  function gotoLine(lineIdx) {
    const value = els.editor.value;
    let pos = 0;
    for (let i = 0; i < lineIdx && pos !== -1; i++) pos = value.indexOf('\n', pos) + 1 || -1;
    if (pos < 0) pos = value.length;
    selectRange(pos, pos);
  }

  function insertText(text) {
    const ed = els.editor;
    replaceRange(ed.selectionStart, ed.selectionEnd, text);
  }

  function onEditorInput(e) {
    const note = active();
    if (!isEditable(note)) return;
    arrowMemo = null;
    const value = els.editor.value;
    if (value.length > store.LIMITS.body) {
      toast('This note has reached the size limit.', 'error');
      return;
    }
    // "->" becomes an arrow as it is typed. The replacement raises its own input event, which does the rest once.
    if (S.settings.arrows && !isScript(note) && !programmaticInsert && e && e.inputType === 'insertText' && !e.isComposing
      && typeof e.data === 'string' && e.data.length === 1
      && els.editor.selectionStart === els.editor.selectionEnd) {
      const r = T.arrowReplacement(value, els.editor.selectionStart, e.data, S.settings.math);
      if (r) {
        const original = value.slice(r.start, r.end);
        replaceRange(r.start, r.end, r.insert);
        arrowMemo = { pos: r.start, original, insert: r.insert };
        return;
      }
    }
    note.updated = Date.now();
    if (note.cipher) {
      S.plain.set(note.id, value);
      queueSeal(note);
    } else {
      note.history = store.addSnapshot(note.history, note.body, note.updated);
      note.body = value;
      schedulePersist();
    }
    S.lastActive = Date.now();
    if (platform.isDesktop && !files.applying) files.lastInput.set(note.id, S.lastActive);
    schedulePreview();
    scheduleStatus();
    scheduleListRefresh();
    scheduleSecretScan();
    updateSlash();
    updateWiki();
    renderBrowserFile();
    if (!els.findbar.hidden) scheduleFind();
  }

  let listTimer = 0;
  function scheduleListRefresh() {
    clearTimeout(listTimer);
    listTimer = setTimeout(() => {
      if (appLocked() || !active()) return;
      renderList();
      renderTags();
      document.title = `${titleOf(active())} | CyberPad`;
    }, 300);
  }

  function onEditorKeydown(e) {
    const sl = S.slash;
    if (sl.open) {
      const n = sl.items.length;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        sl.idx = (sl.idx + (e.key === 'ArrowDown' ? 1 : -1) + n) % n;
        renderSlash();
        return;
      }
      if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); acceptSlash(sl.idx); return; }
      if (e.key === 'Escape') { e.preventDefault(); closeSlash(); return; }
    }

    const wk = S.wiki;
    if (wk.open && !e.isComposing && e.keyCode !== 229 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const n = wk.items.length;
      if (!e.shiftKey && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
        e.preventDefault();
        wk.idx = (wk.idx + (e.key === 'ArrowDown' ? 1 : -1) + n) % n;
        updateWikiSelection();
        return;
      }
      if (!e.shiftKey && (e.key === 'Enter' || e.key === 'Tab')) { e.preventDefault(); acceptWiki(wk.idx); return; }
      if (e.key === 'Escape') { e.preventDefault(); closeWiki(); return; }
    }

    if (S.settings.sound && !e.ctrlKey && !e.metaKey && !e.altKey && !e.repeat
      && (e.key.length === 1 || e.key === 'Enter' || e.key === 'Backspace')) {
      sound.key(e.key === 'Enter' ? 'enter' : e.key === ' ' ? 'space' : 'key');
    }

    // Backspace right after an automatic arrow gives back the typed characters; any other key forgets it.
    const memo = arrowMemo;
    if (!['Shift', 'Control', 'Alt', 'Meta', 'CapsLock'].includes(e.key)) arrowMemo = null;
    if (memo && e.key === 'Backspace' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey && !e.isComposing) {
      const ed = els.editor;
      if (ed.selectionStart === memo.pos + 1 && ed.selectionEnd === memo.pos + 1
        && ed.value.slice(memo.pos, memo.pos + 1) === memo.insert) {
        e.preventDefault();
        replaceRange(memo.pos, memo.pos + 1, memo.original);
        arrowMemo = null;
        return;
      }
    }

    if (e.key === 'Escape') { hideSeltools(); S.tabEscape = true; return; }
    if (selKeyDown(e)) hideSeltools();
    const escaped = S.tabEscape;
    S.tabEscape = false;

    const note = active();
    if (lineEditKeydown(e, note)) return;
    if (isScript(note)) { scriptKeydown(e, note, escaped); return; }

    if (e.key === 'Tab' && !e.ctrlKey && !e.altKey && !e.metaKey) {
      if (escaped) return; // Esc then Tab moves focus out of the editor.
      e.preventDefault();
      const ed = els.editor;
      if (e.shiftKey) shiftLines(-1);
      else if (trySolveLine()) { /* inserted the result */ }
      else if (ed.value.slice(ed.selectionStart, ed.selectionEnd).includes('\n')) shiftLines(1);
      else replaceRange(ed.selectionStart, ed.selectionEnd, '  ');
      return;
    }
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey) {
      e.preventDefault();
      toggleTaskAtCaret();
      return;
    }
    if (e.key === 'Enter' && !e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey && !e.isComposing) {
      if (continueList()) e.preventDefault();
    }
  }

  // ------------------------------------------------------ line editing (comment, duplicate, move, go to line)

  /**
   * Runs a codeedit line command on the editor's selection as one undo step. Script notes pass their language; Markdown
   * notes pass '' (duplicate and move only). Returns false when the command does not apply.
   */
  function applyLineEdit(kind, dir = 0) {
    const note = active();
    const ed = els.editor;
    if (!isEditable(note) || ed.hidden) return false;
    const { selectionStart: s, selectionEnd: t, value } = ed;
    const id = isScript(note) ? note.lang : '';
    let r = null;
    if (kind === 'comment') r = id ? codeedit.toggleComment(value, s, t, id) : null;
    else if (kind === 'duplicate') r = codeedit.duplicateLines(value, s, t, id);
    else if (kind === 'move') r = codeedit.moveLines(value, s, t, id, dir);
    if (!r) return false;
    // A result that leaves the text as it is only moves the selection: nothing is edited, nothing is dispatched.
    if (value.slice(r.start, r.end) === r.insert) { setSel(r.selStart, r.selEnd); followSeltools(); return true; }
    if (value.length - (r.end - r.start) + r.insert.length > store.LIMITS.body) { toast('The result would be too long for one note.', 'error'); return true; }
    replaceRange(r.start, r.end, r.insert, r.selStart, r.selEnd);
    return true;
  }

  /**
   * Ctrl+/, Ctrl+Shift+D, Alt+Up, Alt+Down and Ctrl+G in the editor. Returns true when the key was used. Ctrl+G stays
   * "Find next" while the find bar is open.
   */
  function lineEditKeydown(e, note) {
    if (e.isComposing || e.keyCode === 229 || !isEditable(note)) return false;
    const mod = e.ctrlKey || e.metaKey;
    let done = false;
    if (mod && !e.altKey && (e.key === '/' || e.code === 'Slash' || e.code === 'NumpadDivide')) {
      if (!isScript(note)) return false;
      applyLineEdit('comment');
      done = true;
    } else if (mod && !e.altKey && e.shiftKey && e.key.toLowerCase() === 'd') {
      applyLineEdit('duplicate');
      done = true;
    } else if (e.altKey && !mod && !e.shiftKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      applyLineEdit('move', e.key === 'ArrowUp' ? -1 : 1);
      done = true;
    } else if (mod && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'g' && els.findbar.hidden) {
      gotoLineDialog();
      done = true;
    }
    if (done) { e.preventDefault(); e.stopPropagation(); }
    return done;
  }

  /** Go to line…: a number from 1 to the note's line count. */
  async function gotoLineDialog() {
    const note = active();
    if (!isEditable(note)) return;
    const total = countLines(els.editor.value);
    const input = h('input', { type: 'number', id: 'goto-line', autocomplete: 'off' });
    // Fixed values and a line count (an integer), set as properties: SAFE_ATTR does not list min, max or inputmode.
    input.min = '1';
    input.max = String(total);
    input.inputMode = 'numeric';
    const err = h('p', { class: 'form-error', role: 'alert' });
    const pending = showDialog({
      title: 'Go to line',
      initialFocus: '#goto-line',
      body: [h('label', { class: 'field' }, h('span', null, 'Line number'), input), err],
      actions: [{ label: 'Cancel', value: null }, { label: 'Go', submit: true, className: 'btn-primary' }],
      onSubmit: () => {
        const raw = input.value.trim();
        const n = /^\d{1,9}$/.test(raw) ? Number(raw) : NaN;
        if (!(n >= 1 && n <= total)) {
          err.textContent = `Enter a line number from 1 to ${total}.`;
          input.focus();
          return undefined;
        }
        return n;
      },
    });
    // The page checks the number itself and shows its own message; the browser's built-in bubble would replace it.
    if (input.form) input.form.noValidate = true;
    const n = await pending;
    if (typeof n !== 'number' || active() !== note || !isEditable(note)) return;
    gotoLine(n - 1);
  }

  /**
   * Indentation keys in a script note: the language rules decide, the browser's undo stack keeps each result as
   * one step. Nothing else (lists, tasks, calculator) runs in a script note.
   */
  function scriptKeydown(e, note, escaped) {
    if (e.isComposing || e.keyCode === 229) return;
    // AltGr arrives as Ctrl+Alt on Windows and types the brace on many keyboard layouts.
    // That exception covers the closer characters only, never Tab, Enter or Backspace.
    const isCloser = e.key === '}' || e.key === ')' || e.key === ']';
    const altGr = isCloser && typeof e.getModifierState === 'function' && e.getModifierState('AltGraph');
    if (!altGr && (e.ctrlKey || e.altKey || e.metaKey)) return;
    const ed = els.editor;
    const { selectionStart: s, selectionEnd: t, value } = ed;
    let r = null;
    if (e.key === 'Tab') {
      if (escaped) return; // Esc then Tab moves focus out of the editor.
      e.preventDefault(); // Tab never leaves the editor, even when there is nothing to indent or remove.
      r = codeedit.tab(value, s, t, note.lang, e.shiftKey);
    } else if (e.key === 'Enter') r = codeedit.enter(value, s, t, note.lang);
    else if (e.key === 'Backspace') r = codeedit.backspace(value, s, t, note.lang);
    else if (isCloser) r = codeedit.closer(value, s, t, note.lang, e.key);
    if (!r) return;
    e.preventDefault();
    // A result that leaves the text as it is only moves the selection: nothing is edited, nothing is dispatched.
    if (value.slice(r.start, r.end) === r.insert) { setSel(r.selStart, r.selEnd); return; }
    replaceRange(r.start, r.end, r.insert, r.selStart, r.selEnd);
  }

  /**
   * The picture of a paste that carries no text (a screenshot, a copied image): its file, else null. Only the
   * paste event's own data is looked at; the clipboard is never read through the Clipboard API.
   */
  function pastedImageFile(e) {
    const data = e.clipboardData;
    if (!data || !data.files || !data.files.length) return null;
    if (data.getData('text/plain')) return null; // text is pasted as text, also when a picture of it comes along
    return data.files[0];
  }

  /** Pasting a picture adds it to the note; pasting a URL over selected text turns it into a Markdown link. */
  function onEditorPaste(e) {
    const pic = pastedImageFile(e);
    if (pic) {
      e.preventDefault();
      addImageFile(pic);
      return;
    }
    // References to pictures of another note bring the pictures along (the paste itself goes on as usual).
    if (e.clipboardData) adoptPastedImages(active(), e.clipboardData.getData('text/plain'));
    if (isScript(active())) return; // code stays as pasted
    const ed = els.editor;
    if (ed.selectionStart === ed.selectionEnd || !e.clipboardData) return;
    const pasted = e.clipboardData.getData('text/plain').trim();
    const href = markdown.safeUrl(pasted);
    if (!href || pasted.length > 2000) return;
    const sel = ed.value.slice(ed.selectionStart, ed.selectionEnd);
    if (sel.includes('\n') || sel.length > 300) return;
    e.preventDefault();
    replaceRange(ed.selectionStart, ed.selectionEnd, `[${sel}](${href})`);
  }

  // ------------------------------------------------------------ selection toolbar
  //
  // A row of buttons above a finished selection. It holds labels only, never note text: it is built when it shows
  // and emptied when it hides. It never takes focus by itself (mousedown on it is cancelled); Alt+F10 moves focus in.

  const SEL_KEYS = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown'];
  let selMouseDown = false;  // the mouse button went down in the editor and is not up yet
  let selKeyHeld = '';       // a selection key (Shift+arrow, Ctrl+A) is down: show the toolbar when it comes up
  let selSnapshot = null;    // the editor selection, kept while focus is inside the toolbar
  let selQuietUntil = 0;     // our own edits can scroll the editor: its scroll events do not hide the toolbar until then
  let selProgAt = 0;         // when code last set the selection, so the `select` event it causes is not the user's
  let selInput = { type: '', at: 0 }; // the last beforeinput or input type: undo and redo must not open the toolbar
  let selTimer = 0;
  let selBuiltFor = '';

  /** setSelectionRange for code: its `select` event must not pop the toolbar up. */
  function setSel(start, end, dir) {
    selProgAt = performance.now();
    els.editor.setSelectionRange(start, end, dir);
  }

  /** After code changed the text or selection: put the toolbar over the new selection, or drop it when nothing is selected. */
  function followSeltools() {
    if (els.seltools.hidden) return;
    selQuietUntil = performance.now() + 300;
    if (els.editor.selectionStart === els.editor.selectionEnd) hideSeltools();
    else showSeltools();
  }

  function selKeyDown(e) {
    const mod = e.ctrlKey || e.metaKey;
    return (e.shiftKey && !e.altKey && SEL_KEYS.includes(e.key)) || (mod && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'a');
  }

  function toggleSelectionToolbar() {
    S.settings.selectionToolbar = !S.settings.selectionToolbar;
    saveSettings();
    if (!S.settings.selectionToolbar) hideSeltools();
    toast(S.settings.selectionToolbar ? 'Selection toolbar on.' : 'Selection toolbar off.');
  }

  /** What each formatting action does to the editor text: a texttools or codeedit result, or null. */
  function formatResult(kind, note, value, s, t) {
    switch (kind) {
      case 'bold': return T.toggleWrap(value, s, t, '**');
      case 'italic': return T.toggleWrap(value, s, t, '*');
      case 'strike': return T.toggleWrap(value, s, t, '~~');
      case 'mark': return T.toggleWrap(value, s, t, '==');
      case 'code': return T.toggleWrap(value, s, t, '`');
      case 'link': return T.makeLink(value, s, t);
      case 'quote': return T.toggleLinePrefix(value, s, t, '> ');
      case 'list': return T.toggleLinePrefix(value, s, t, '- ');
      case 'comment': return codeedit.toggleComment(value, s, t, note.lang);
      case 'indent': return codeedit.tab(value, s, t, note.lang, false);
      case 'outdent': return codeedit.tab(value, s, t, note.lang, true);
      default: return null;
    }
  }

  const SCRIPT_FORMATS = ['comment', 'indent', 'outdent'];

  /**
   * Applies a formatting action to the editor's current text and selection as one undo step. The Format palette
   * section and the selection toolbar share it. With an empty selection toggleWrap inserts an empty pair of markers.
   */
  function formatAction(kind) {
    const note = active();
    const ed = els.editor;
    if (!isEditable(note) || ed.hidden || isScript(note) !== SCRIPT_FORMATS.includes(kind)) return false;
    const { selectionStart: s, selectionEnd: t, value } = ed;
    const r = formatResult(kind, note, value, s, t);
    if (!r) return false;
    // A result that leaves the text as it is only moves the selection: nothing is edited, nothing is dispatched.
    if (value.slice(r.start, r.end) === r.insert) { setSel(r.selStart, r.selEnd); followSeltools(); return true; }
    if (value.length - (r.end - r.start) + r.insert.length > store.LIMITS.body) { toast('The result would be too long for one note.', 'error'); return true; }
    replaceRange(r.start, r.end, r.insert, r.selStart, r.selEnd);
    return true;
  }

  /** The buttons for a note: [id, visible label, accessible name, extra class]. */
  function seltoolSpecs(note) {
    if (!isScript(note)) {
      return [['bold', 'B', 'Bold', 'seltool-bold'], ['italic', 'I', 'Italic', 'seltool-italic'], ['strike', 'S', 'Strikethrough', 'seltool-strike'],
        ['mark', 'Mark', 'Highlight', ''], ['code', 'Code', 'Code', ''], ['link', 'Link', 'Link', ''], ['quote', 'Quote', 'Quote', ''],
        ['list', 'List', 'Bulleted list', ''], ['decode', 'Decode…', 'Decode or encode', '']];
    }
    const lang = codeedit.language(note.lang);
    const specs = [];
    if (lang && (lang.lineComment || lang.blockComment)) specs.push(['comment', 'Comment', 'Comment or uncomment', '']);
    specs.push(['indent', 'Indent', 'Indent', ''], ['outdent', 'Outdent', 'Outdent', ''], ['decode', 'Decode…', 'Decode or encode', '']);
    return specs;
  }

  function seltoolsWanted(inToolbarOk) {
    const ed = els.editor;
    const focused = document.activeElement === ed || (inToolbarOk && els.seltools.contains(document.activeElement));
    return S.settings.selectionToolbar && isEditable(active()) && !ed.hidden && !selMouseDown && focused
      && ed.selectionStart !== ed.selectionEnd && !els.modal.open && !els.palette.open && !S.slash.open && !S.wiki.open;
  }

  function hideSeltools() {
    clearTimeout(selTimer);
    const box = els.seltools;
    if (!box || (box.hidden && !box.firstChild)) return;
    box.hidden = true;
    box.replaceChildren();
    selBuiltFor = '';
    selSnapshot = null;
  }

  function scheduleSeltools(delay = 0) {
    clearTimeout(selTimer);
    selTimer = setTimeout(showSeltools, delay);
  }

  function showSeltools() {
    clearTimeout(selTimer);
    if (!seltoolsWanted(true)) { hideSeltools(); return; }
    const box = els.seltools;
    const note = active();
    const specs = seltoolSpecs(note);
    const built = specs.map((x) => x[0]).join();
    if (selBuiltFor !== built) {
      box.replaceChildren(...specs.map(([act, label, name, cls], i) => h('button', {
        type: 'button', class: `seltool ${cls}`.trim(), tabindex: i === 0 ? '0' : '-1', title: name, 'aria-label': name, 'data-act': act,
      }, label)));
      selBuiltFor = built;
    }
    box.hidden = false;
    placeSeltools();
  }

  function placeSeltools() {
    const box = els.seltools;
    if (narrow.matches) { // phones: a full-width row just above the status bar
      box.style.left = '';
      box.style.top = '';
      box.style.bottom = `${Math.max(0, Math.ceil(window.innerHeight - els.statusbar.getBoundingClientRect().top))}px`;
      return;
    }
    box.style.bottom = '';
    const ed = els.editor;
    const r = ed.getBoundingClientRect();
    const w = box.offsetWidth;
    const hgt = box.offsetHeight;
    const a = caret.coords(ed, ed.selectionStart);
    let top = r.top + a.top - hgt - 6;
    if (top < Math.max(8, r.top)) { // no room above the selection's start: go below its end
      const b = caret.coords(ed, ed.selectionEnd);
      top = r.top + b.top + b.height + 6;
    }
    top = Math.max(8, Math.min(top, window.innerHeight - hgt - 8));
    const left = Math.max(8, Math.min(r.left + a.left, window.innerWidth - w - 8));
    box.style.top = `${Math.floor(top)}px`;
    box.style.left = `${Math.floor(left)}px`;
  }

  function focusSeltoolButton(btns, i) {
    btns.forEach((b, k) => b.setAttribute('tabindex', k === i ? '0' : '-1'));
    btns[i].focus();
  }

  /** Alt+F10: focus moves to the first button. Returns false when the toolbar is not showing. */
  function focusSeltools() {
    const btns = [...els.seltools.querySelectorAll('button')];
    if (els.seltools.hidden || !btns.length) return false;
    selSnapshot = saveEditorSelection();
    focusSeltoolButton(btns, 0);
    return true;
  }

  /** Esc or Tab inside the toolbar: focus returns to the editor with its selection intact. */
  function leaveSeltools() {
    const sel = selSnapshot || saveEditorSelection();
    els.editor.focus();
    restoreEditorSelection(sel);
    selQuietUntil = performance.now() + 300;
    showSeltools();
  }

  function runSeltool(act, btn) {
    const ed = els.editor;
    const inToolbar = els.seltools.contains(document.activeElement);
    if (act === 'decode') {
      const text = ed.value.slice(ed.selectionStart, ed.selectionEnd);
      if (inToolbar) { const sel = saveEditorSelection(); ed.focus(); restoreEditorSelection(sel); } // a dialog gives focus back to the editor
      hideSeltools();
      openDecodeDialog(text);
      return;
    }
    formatAction(act);
    selQuietUntil = performance.now() + 300;
    if (inToolbar && btn.isConnected) btn.focus({ preventScroll: true });
    selSnapshot = saveEditorSelection();
    showSeltools(); // follow the new selection; the toolbar stays for the next button
  }

  function wireSeltools() {
    const ed = els.editor;
    const box = els.seltools;
    ed.addEventListener('mousedown', () => { selMouseDown = true; hideSeltools(); });
    // A drag can end outside the window or be cancelled: the flag is cleared on every way the button can come up.
    const endMouse = (show) => {
      if (!selMouseDown) return;
      selMouseDown = false;
      if (show) scheduleSeltools();
    };
    window.addEventListener('mouseup', () => endMouse(true));
    window.addEventListener('pointercancel', () => endMouse(true));
    window.addEventListener('blur', () => { selKeyHeld = ''; endMouse(false); }); // a key-up can be lost with the focus
    const noteInput = (e) => { selInput = { type: e.inputType || '', at: performance.now() }; };
    ed.addEventListener('beforeinput', noteInput);
    ed.addEventListener('input', noteInput);
    ed.addEventListener('keydown', (e) => { if (selKeyDown(e)) selKeyHeld = e.key.toLowerCase(); });
    ed.addEventListener('keyup', (e) => {
      if (selKeyHeld && e.key.toLowerCase() === selKeyHeld) { selKeyHeld = ''; scheduleSeltools(); return; }
      if (ed.selectionStart === ed.selectionEnd) hideSeltools();
    });
    ed.addEventListener('select', () => {
      if (selMouseDown || selKeyHeld || performance.now() - selProgAt < 300) return;
      if (selInput.type.startsWith('history') && performance.now() - selInput.at < 300) return; // undo and redo move the selection too
      scheduleSeltools(120);
    });
    ed.addEventListener('input', () => { if (!programmaticInsert) hideSeltools(); });
    ed.addEventListener('blur', (e) => {
      if (e.relatedTarget && box.contains(e.relatedTarget)) return;
      hideSeltools();
    });
    document.addEventListener('selectionchange', () => {
      if (!box.hidden && document.activeElement === ed && ed.selectionStart === ed.selectionEnd) hideSeltools();
    });
    window.addEventListener('resize', hideSeltools);

    box.addEventListener('mousedown', (e) => e.preventDefault()); // the editor keeps focus and its selection
    box.addEventListener('click', (e) => {
      const b = e.target instanceof Element ? e.target.closest('button[data-act]') : null;
      if (b) runSeltool(b.dataset.act, b);
    });
    box.addEventListener('focusout', (e) => {
      if (e.relatedTarget && (box.contains(e.relatedTarget) || e.relatedTarget === ed)) return;
      hideSeltools();
    });
    box.addEventListener('keydown', (e) => {
      const btns = [...box.querySelectorAll('button')];
      const i = btns.indexOf(document.activeElement);
      if (i < 0) return;
      const n = btns.length;
      let to = -1;
      if (e.key === 'ArrowRight') to = (i + 1) % n;
      else if (e.key === 'ArrowLeft') to = (i - 1 + n) % n;
      else if (e.key === 'Home') to = 0;
      else if (e.key === 'End') to = n - 1;
      if (to >= 0) { e.preventDefault(); focusSeltoolButton(btns, to); return; }
      if (e.key === 'Escape' || e.key === 'Tab') { e.preventDefault(); e.stopPropagation(); leaveSeltools(); }
    });
  }

  // ------------------------------------------------ wiki-link autocomplete

  let wikiPosRaf = 0;

  function positionWiki() {
    if (appLocked() || !S.wiki.open || !S.wiki.trigger) return;
    const ed = els.editor;
    const c = caret.coords(ed, S.wiki.trigger.start);
    if (c.top + c.height < 0 || c.top > ed.clientHeight) { closeWiki(); return; }
    const r = ed.getBoundingClientRect();
    const box = els.wikiMenu.getBoundingClientRect();
    let top = r.top + c.top + c.height + 4;
    if (top + box.height > window.innerHeight - 8) top = Math.max(8, r.top + c.top - box.height - 4);
    top = Math.max(8, top);
    const left = Math.max(8, Math.min(r.left + c.left, window.innerWidth - box.width - 8));
    els.wikiMenu.style.top = `${top}px`;
    els.wikiMenu.style.left = `${left}px`;
  }

  function scheduleWikiPosition() {
    if (wikiPosRaf) return;
    wikiPosRaf = requestAnimationFrame(() => {
      wikiPosRaf = 0;
      if (S.wiki.open) positionWiki();
    });
  }

  function updateWikiSelection() {
    if (appLocked() || !S.wiki.open || !S.wiki.items.length) { closeWiki(); return; }
    const wk = S.wiki;
    const rows = els.wikiMenu.children;
    for (let i = 0; i < rows.length; i += 1) {
      rows[i].setAttribute('aria-selected', String(i === wk.idx));
    }
    els.editor.setAttribute('aria-activedescendant', `wiki-opt-${wk.idx}`);
    const sel = rows[wk.idx];
    if (sel) sel.scrollIntoView({ block: 'nearest' });
  }

  function updateWiki() {
    if (appLocked() || S.slash.open) { closeWiki(); return; }
    const note = active();
    if (!isEditable(note) || isScript(note) || paneLayout().view === 'preview') { closeWiki(); return; }
    const ed = els.editor;
    const s = ed.selectionStart;
    if (ed.hidden || s !== ed.selectionEnd || document.activeElement !== ed) { closeWiki(); return; }
    const trigger = nav.wikiTrigger(ed.value, s, S.settings.math);
    if (!trigger) { closeWiki(); return; }
    // Locked encrypted notes are passed as bare { locked: true } markers; their titles are never read or listed.
    const entries = sortedNotes().map((n) => (isLocked(n)
      ? { id: n.id, locked: true }
      : { id: n.id, title: titleOf(n), folder: n.folder || '', locked: false }));
    const items = nav.rankWikiCandidates(entries, trigger.query, note.id, 8);
    if (!items.length) { closeWiki(); return; }
    const wk = S.wiki;
    if (!wk.open || !wk.trigger || wk.trigger.query !== trigger.query) wk.idx = 0;
    else if (wk.idx >= items.length) wk.idx = 0;
    Object.assign(wk, { open: true, items, trigger });
    renderWiki();
  }

  function renderWiki() {
    if (appLocked() || !S.wiki.open || !S.wiki.items.length) { closeWiki(); return; }
    const wk = S.wiki;
    els.wikiMenu.replaceChildren(...wk.items.map((c, i) => h('div', {
      class: 'slash-item', role: 'option', 'data-idx': i, 'aria-selected': String(i === wk.idx), id: `wiki-opt-${i}`,
    }, h('span', { class: 'name' }, c.title), c.folder ? h('span', { class: 'folder' }, c.folder) : null)));
    closeSlash();
    hideSeltools();
    els.wikiMenu.hidden = false;
    els.editor.setAttribute('aria-activedescendant', `wiki-opt-${wk.idx}`);
    positionWiki();
    if (!S.wiki.open) return;
    const sel = els.wikiMenu.children[wk.idx];
    if (sel) sel.scrollIntoView({ block: 'nearest' });
  }

  function closeWiki() {
    const was = S.wiki.open;
    if (wikiPosRaf) { cancelAnimationFrame(wikiPosRaf); wikiPosRaf = 0; }
    S.wiki.open = false;
    S.wiki.items = [];
    S.wiki.idx = 0;
    S.wiki.trigger = null;
    els.wikiMenu.hidden = true;
    els.wikiMenu.replaceChildren();
    if (was) els.editor.removeAttribute('aria-activedescendant');
  }

  function acceptWiki(i) {
    if (appLocked()) { closeWiki(); return; }
    const wk = S.wiki;
    const item = wk.items[i];
    const trigger = wk.trigger;
    closeWiki();
    if (!item || !trigger) return;
    const note = active();
    if (!isEditable(note) || isScript(note)) return;
    const rep = nav.wikiReplacement(trigger, item.title);
    if (!rep) return;
    const v = els.editor.value;
    if (rep.end > v.length || v.slice(rep.start, rep.start + 2) !== '[[') return;
    if (v.length - (rep.end - rep.start) + rep.text.length > store.LIMITS.body) {
      toast('The result would be too long for one note.', 'error');
      return;
    }
    replaceRange(rep.start, rep.end, rep.text, rep.caret);
    closeWiki();
  }

  // ------------------------------------------------------------ slash menu

  function updateSlash() {
    if (isScript(active())) { closeSlash(); return; }
    const ed = els.editor;
    const s = ed.selectionStart;
    if (s !== ed.selectionEnd || document.activeElement !== ed) { closeSlash(); return; }
    const v = ed.value;
    const from = Math.max(0, s - 22); // "/" and a name: a template's name has up to 20 characters and may hold hyphens
    const m = /\/([a-z0-9-]{0,20})$/i.exec(v.slice(from, s));
    if (!m) { closeSlash(); return; }
    const at = from + m.index;
    if (at > 0 && !/\s/.test(v[at - 1])) { closeSlash(); return; }
    const q = m[1].toLowerCase();
    // The built-in quick inserts first, then the user's templates ("yours"). A template whose name a built-in
    // has is not listed: the built-in wins, and the Templates dialog says so.
    const items = [
      ...T.SLASH.filter((c) => c.name.startsWith(q)),
      ...S.templates.filter((t) => t.name.startsWith(q) && !SLASH_NAMES.includes(t.name)).map((t) => ({ name: t.name, desc: t.desc || 'Template', mine: true })),
    ];
    if (!items.length) { closeSlash(); return; }
    const sl = S.slash;
    if (!sl.open || sl.query !== q) sl.idx = 0;
    Object.assign(sl, { open: true, items, start: at, query: q });
    renderSlash();
  }

  function renderSlash() {
    const sl = S.slash;
    els.slash.replaceChildren(...sl.items.map((c, i) => h('div', {
      class: 'slash-item', role: 'option', 'data-idx': i, 'aria-selected': String(i === sl.idx), id: `slash-${c.name}`,
    }, h('span', { class: 'name' }, `/${c.name}`), h('span', { class: 'desc' }, c.desc), c.mine ? h('span', { class: 'yours' }, 'yours') : null)));
    closeWiki();
    hideSeltools();
    els.slash.hidden = false;
    els.editor.setAttribute('aria-activedescendant', `slash-${sl.items[sl.idx].name}`);
    const c = caret.coords(els.editor, sl.start);
    const r = els.editor.getBoundingClientRect();
    const box = els.slash.getBoundingClientRect();
    let top = r.top + c.top + c.height + 4;
    if (top + box.height > window.innerHeight - 8) top = Math.max(8, r.top + c.top - box.height - 4);
    const left = Math.min(Math.max(8, r.left + c.left), window.innerWidth - box.width - 8);
    els.slash.style.top = `${top}px`;
    els.slash.style.left = `${left}px`;
    const sel = els.slash.querySelector('[aria-selected="true"]');
    if (sel) sel.scrollIntoView({ block: 'nearest' });
  }

  function closeSlash() {
    if (!S.slash.open) return;
    S.slash.open = false;
    els.slash.hidden = true;
    els.editor.removeAttribute('aria-activedescendant');
  }

  const slashCtx = () => ({ now: new Date(), uuid: () => crypto.randomUUID() });
  const SLASH_NAMES = Object.freeze(T.SLASH.map((c) => c.name)); // the built-in quick inserts: no template takes one of these names

  /** Inserts a slash expansion. Block templates always start on a line of their own. */
  function insertExpansion(ex, start, end) {
    const p = templates.place(els.editor.value, ex, start, end);
    replaceRange(p.start, p.end, p.text, p.caret);
  }

  /** texttools expands every quick insert except the two CTF templates, which need ctf.js (loaded after it). */
  function expandSlashHere(name, ctx) {
    if (name === 'ctf') {
      const text = ctf.challengeTemplate({ name: 'Challenge name', event: '', category: 'misc', points: 0 });
      return { text, caret: text.indexOf('\n'), block: true }; // the caret ends the title line
    }
    if (name === 'writeup') {
      const text = ctf.writeupTemplate({ event: '', team: '', date: ctx.now });
      return { text, caret: text.indexOf('\n'), block: true };
    }
    return T.expandSlash(name, ctx);
  }

  function insertSlash(name) {
    const ex = expandSlashHere(name, slashCtx());
    if (ex) insertExpansion(ex, els.editor.selectionStart, els.editor.selectionEnd);
  }

  function acceptSlash(i) {
    const sl = S.slash;
    const cmd = sl.items[i];
    if (!cmd) return;
    if (cmd.mine === true) {
      const from = sl.start;
      const to = els.editor.selectionStart;
      closeSlash();
      insertTemplate(cmd.name, from, to, { fromSlash: true });
      return;
    }
    const ex = expandSlashHere(cmd.name, slashCtx());
    if (!ex) { closeSlash(); return; }
    const start = sl.start;
    const end = els.editor.selectionStart;
    closeSlash();
    const note = active();
    if (cmd.name === 'credentials' && note && !note.cipher) {
      // In a plain note the template is never inserted: drop the typed text and make the encrypted note.
      replaceRange(start, end, '');
      newCredentialsNote();
      return;
    }
    insertExpansion(ex, start, end);
    closeSlash();
    if (cmd.name === 'wiki') updateWiki();
  }

  // ------------------------------------------------------------- templates
  //
  // The user's own quick inserts (js/core/templates.js). They are part of the saved state, so a master passphrase
  // covers them, and they are nowhere else: not in localStorage on their own, not in a log, not in a toast beyond
  // their name. wipePage empties them, and every dialog that shows their text is `sensitive` (any lock closes it).

  /**
   * Inserts the template `name` over the range (by default the selection). The placeholders are plain replacement;
   * the note's title is read only when the template asks for it, and never from a note that is not open for editing.
   * Returns false when there is nothing to insert into or no such template.
   */
  function insertTemplate(name, start = els.editor.selectionStart, end = els.editor.selectionEnd, { fromSlash = false } = {}) {
    const note = active();
    const tpl = templates.find(S.templates, name);
    if (appLocked() || !isEditable(note) || els.editor.hidden || !tpl) return false;
    if (paneLayout().view === 'preview') {
      toast('Switch to Write or Split layout to insert a template.');
      return false;
    }
    const v = els.editor.value;
    const now = new Date();
    const ex = templates.expand(tpl.text, {
      date: T.ymd(now), time: T.hm(now), utc: T.utcStamp(now),
      title: templates.uses(tpl.text, 'title') ? titleFromBody(note, fromSlash ? v.slice(0, start) + v.slice(end) : v) : '',
    });
    const p = templates.place(v, { text: ex.text, caret: ex.caret, block: templates.isBlock(tpl) }, start, end);
    if (p.length > store.LIMITS.body) {
      toast('The result would be too long for one note.', 'error');
      return true;
    }
    replaceRange(p.start, p.end, p.text, p.caret);
    return true;
  }

  /** The text "Save this note as a template" takes: the selection if there is one, else the whole note. Null when no note is open for editing. */
  function templateSourceText() {
    const ed = els.editor;
    if (!isEditable(active()) || ed.hidden) return null;
    return ed.selectionStart !== ed.selectionEnd ? ed.value.slice(ed.selectionStart, ed.selectionEnd) : ed.value;
  }

  /**
   * The form for a new template or a change to one. `orig` is the template being changed (null for a new one);
   * `seed` is the text a new one starts with. Resolves true when it was saved.
   */
  async function editTemplateDialog(orig, seed = '', fromEncrypted = false) {
    const gen = M.gen;
    const name = h('input', { type: 'text', id: 'tpl-name', maxlength: templates.LIMITS.nameMax, autocomplete: 'off' });
    const desc = h('input', { type: 'text', id: 'tpl-desc', maxlength: templates.LIMITS.desc, autocomplete: 'off' });
    const text = h('textarea', { id: 'tpl-text', class: 'tpl-text', maxlength: templates.LIMITS.text });
    for (const el of [name, desc, text]) el.spellcheck = false;
    name.value = orig ? orig.name : '';
    desc.value = orig ? orig.desc : '';
    text.value = orig ? orig.text : seed;
    const err = h('p', { class: 'form-error', role: 'alert' });
    const saved = await showDialog({
      title: orig ? `Edit the template /${orig.name}` : 'New template',
      className: 'wide templates',
      sensitive: true, // it holds text of the user's, possibly taken from an encrypted note: any lock closes and empties it
      initialFocus: '#tpl-name',
      body: [
        fromEncrypted ? h('p', { class: 'tpl-warn' }, masterOn()
          ? 'This text comes from an encrypted note. A template is not under that note’s passphrase: it is stored with your notes, under the master passphrase only.'
          : `This text comes from an encrypted note. A template is not encrypted: it is stored with your notes as plain text ${where()}, unless you set a master passphrase.`) : null,
        h('label', { class: 'field' }, h('span', null, `Name (${templates.LIMITS.nameMin} to ${templates.LIMITS.nameMax} characters: lower-case letters, digits and hyphens, starting with a letter). You type it after a slash.`), name),
        h('label', { class: 'field' }, h('span', null, `Description (optional, up to ${templates.LIMITS.desc} characters)`), desc),
        h('label', { class: 'field' }, h('span', null, `Text (up to ${templates.LIMITS.text.toLocaleString('en-US')} characters)`), text),
        h('p', null, 'Replaced when the template is inserted: {{date}}, {{time}}, {{utc}}, {{title}} (the note’s title) and {{cursor}} (where the cursor lands; the first one counts). Anything else in double braces stays as written.'),
        err,
      ],
      actions: [
        { label: 'Cancel', value: null },
        { label: orig ? 'Save changes' : 'Save template', submit: true, className: 'btn-primary' },
      ],
      onSubmit: () => {
        // A textarea hands its text over with plain line ends; nothing else about it is changed before it is checked.
        const candidate = { name: name.value, desc: desc.value, text: text.value };
        const others = S.templates.filter((t) => t !== orig).map((t) => t.name);
        const why = templates.problem(candidate, { reserved: SLASH_NAMES, taken: others, keep: orig ? orig.name : null, full: !orig && S.templates.length >= templates.LIMITS.count });
        if (why) { err.textContent = why; return undefined; }
        return templates.validateTemplate(candidate) || undefined;
      },
    });
    if (!saved || gen !== M.gen || appLocked()) return false;
    const at = orig ? S.templates.indexOf(orig) : -1;
    if (orig && at < 0) return false; // it was removed meanwhile
    if (!orig && S.templates.length >= templates.LIMITS.count) return false;
    if (S.templates.some((t, i) => i !== at && t.name === saved.name)) return false;
    S.templates = at >= 0 ? S.templates.map((t, i) => (i === at ? saved : t)) : [...S.templates, saved];
    persistNow();
    toast(orig ? `Template /${saved.name} saved.` : `Template /${saved.name} added. Type /${saved.name} in a Markdown note to insert it.`);
    return true;
  }

  const TEMPLATE_ROUNDS = 200; // the dialog opens again after each change; bounded, like every loop here

  /** Templates…: the list, each with Insert, Edit and Delete, plus New template and Save this note as a template. */
  async function templatesDialog() {
    for (let round = 0; round < TEMPLATE_ROUNDS; round++) {
      if (appLocked()) return;
      const gen = M.gen;
      const lgen = lockGen;
      let picked = null; // { op, name }
      const pick = (op, name = null) => {
        if (appLocked()) return;
        picked = { op, name };
        if (finishCurrentDialog) finishCurrentDialog('row');
      };
      const button = (label, cls, op, name) => {
        const b = h('button', { type: 'button', class: cls }, label);
        b.addEventListener('click', () => pick(op, name));
        return b;
      };
      const canSave = isEditable(active()) && !els.editor.hidden;
      const canInsert = canSave && paneLayout().view !== 'preview';
      const full = S.templates.length >= templates.LIMITS.count;
      const list = h('ul', { class: 'tpl-list' });
      for (const t of S.templates) {
        const shadowed = SLASH_NAMES.includes(t.name);
        const insert = button('Insert', 'btn tpl-insert', 'insert', t.name);
        insert.disabled = !canInsert;
        list.append(h('li', { class: 'tpl-row' },
          h('span', { class: 'tpl-name' }, `/${t.name}`),
          h('span', { class: 'tpl-meta' }, `${t.desc ? `${t.desc}. ` : ''}${plural(t.text.length, 'character')}.${shadowed ? ' A built-in quick insert has this name now: rename the template to type it after a slash.' : ''}`),
          insert, button('Edit', 'btn tpl-edit', 'edit', t.name), button('Delete', 'btn-danger tpl-delete', 'delete', t.name)));
      }
      const add = button('New template', 'btn', 'new');
      const fromNote = button('Save this note as a template', 'btn', 'from-note');
      add.disabled = full;
      fromNote.disabled = full || !canSave;
      const res = await showDialog({
        title: 'Templates',
        className: 'wide templates',
        sensitive: true, // the names and descriptions are the user's: any lock closes and empties it
        initialFocus: '.modal-actions .btn-primary',
        body: [
          h('p', null, `Your own quick inserts: type /name at the start of a word in a Markdown note, or run "Template: name" from the command palette. They are stored with your notes and go into backups. ${S.templates.length} of ${templates.LIMITS.count} used.`),
          S.templates.length ? list : h('p', { class: 'tpl-empty' }, 'No templates yet.'),
          h('div', { class: 'tpl-new' }, add, fromNote),
          h('p', { class: 'muted' }, '"Save this note as a template" takes the selection if there is one, else the whole note.'),
        ],
        actions: [{ label: 'Close', value: null, className: 'btn-primary' }],
      });
      if (res !== 'row' || !picked || gen !== M.gen || lgen !== lockGen || appLocked()) return;
      const { op, name } = picked;
      const tpl = name === null ? null : templates.find(S.templates, name);
      if (op === 'insert') { insertTemplate(name); return; }
      if (op === 'new') {
        await editTemplateDialog(null);
        if (gen !== M.gen || lgen !== lockGen || appLocked()) return;
        continue;
      }
      if (op === 'from-note') {
        const note = active();
        const source = templateSourceText();
        if (source === null) continue;
        if (!source) { toast('There is no text to make a template from.', 'error'); continue; }
        if (source.length > templates.LIMITS.text) {
          toast(`That text is ${source.length.toLocaleString('en-US')} characters long. A template holds up to ${templates.LIMITS.text.toLocaleString('en-US')}: select a shorter part.`, 'error');
          continue;
        }
        await editTemplateDialog(null, source, !!(note && note.cipher));
        if (gen !== M.gen || lgen !== lockGen || appLocked()) return;
        continue;
      }
      if (!tpl) continue;
      if (op === 'edit') {
        await editTemplateDialog(tpl);
        if (gen !== M.gen || lgen !== lockGen || appLocked()) return;
        continue;
      }
      if (op === 'delete') {
        const ok = await confirmDialog(`Delete the template /${tpl.name}?`, 'Its text is removed from CyberPad. Notes it was inserted into keep their text. This cannot be undone.', 'Delete template', true, { sensitive: true });
        if (gen !== M.gen || lgen !== lockGen || appLocked()) return;
        if (ok && S.templates.includes(tpl)) {
          S.templates = S.templates.filter((t) => t !== tpl);
          persistNow();
          toast(`Template /${tpl.name} deleted.`);
        }
      }
    }
  }

  // ---------------------------------------------------------- find/replace

  /** The pattern in the find bar, or null: the reason is then in the bar. */
  function findPattern() {
    try {
      const re = finder.compile(els.findInput.value, { regex: S.find.regex, matchCase: S.find.case });
      els.findCount.textContent = '';
      return re;
    } catch (err) {
      if (!(err instanceof finder.FindError)) throw err;
      els.findCount.textContent = err.message;
      return null;
    }
  }

  function computeMatches() {
    const f = S.find;
    f.matches = [];
    f.idx = -1;
    f.capped = false;
    const re = findPattern();
    if (!re) return;
    Object.assign(f, finder.findMatches(els.editor.value, re));
    const s = els.editor.selectionStart;
    const e = els.editor.selectionEnd;
    f.idx = f.matches.findIndex(([a, b]) => a === s && b === e);
    updateFindCount();
  }

  let findTimer = 0;
  function scheduleFind() {
    clearTimeout(findTimer);
    findTimer = setTimeout(computeMatches, 150);
  }

  function updateFindCount() {
    const f = S.find;
    if (!els.findInput.value) els.findCount.textContent = '';
    else if (!f.matches.length) els.findCount.textContent = 'No matches';
    else els.findCount.textContent = `${f.idx >= 0 ? f.idx + 1 : '-'} of ${f.matches.length}${f.capped ? '+' : ''}`;
  }

  function openFind(focusReplace = false) {
    const note = active();
    if (!isEditable(note)) return;
    els.findbar.hidden = false;
    const ed = els.editor;
    const sel = ed.value.slice(ed.selectionStart, ed.selectionEnd);
    if (sel && !sel.includes('\n') && sel.length <= 200) els.findInput.value = sel;
    const target = focusReplace ? els.replaceInput : els.findInput;
    target.focus();
    target.select();
    computeMatches();
  }

  function closeFind() {
    els.findbar.hidden = true;
    els.editor.focus();
  }

  function findStep(dir, keepFocusOn) {
    if (els.findbar.hidden) { openFind(); return; }
    computeMatches();
    const f = S.find;
    if (!f.matches.length) return;
    const ed = els.editor;
    const i = finder.step(f.matches, f.idx, ed.selectionStart, ed.selectionEnd, dir);
    f.idx = i;
    selectRange(f.matches[i][0], f.matches[i][1], { keepFocusOn });
    updateFindCount();
  }

  /** Runs a replacement; a result that does not fit in a note changes nothing. */
  function withinNoteLimit(fn) {
    try { return fn(); } catch (err) {
      if (!(err instanceof finder.FindError)) throw err;
      toast(err.message, 'error');
      return null;
    }
  }

  function replaceOne() {
    computeMatches();
    const f = S.find;
    if (f.idx < 0) { findStep(1, els.replaceInput); return; }
    const [s, e] = f.matches[f.idx];
    const { value } = els.editor;
    const room = store.LIMITS.body - (value.length - (e - s));
    const repl = withinNoteLimit(() => {
      const text = finder.replaceAt(value, findPattern(), els.replaceInput.value, s, f.regex, room);
      if (text !== null && text.length > room) throw new finder.FindError('length');
      return text;
    });
    if (repl === null) return;
    replaceRange(s, e, repl, s + repl.length);
    findStep(1, els.replaceInput);
  }

  function replaceAll() {
    const re = findPattern();
    if (!re) { toast(els.findCount.textContent || 'Nothing to replace.', els.findCount.textContent ? 'error' : 'info'); return; }
    const { value } = els.editor;
    const res = withinNoteLimit(() => finder.replaceAll(value, re, els.replaceInput.value, S.find.regex, store.LIMITS.body));
    if (!res) return;
    if (!res.count) { computeMatches(); toast('Nothing to replace.'); return; }
    replaceRange(0, value.length, res.text, 0);
    computeMatches();
    toast(`Replaced ${res.count} match${res.count === 1 ? '' : 'es'}. Press Ctrl+Z to undo.`);
  }

  // --------------------------------------------------------------- palette

  function commandList() {
    const note = active();
    const editable = isEditable(note);
    const markdownEditable = editable && !isScript(note);
    const C = (group, title, run, keys, when = true) => ({ group, title, run, keys, when });
    const tf = (title, key) => C('Transform', title, () => applyTransform(T.TRANSFORMS[key], title), null, editable);
    const sx = (title, key) => C('Security', title, () => applyTransform(secops.TRANSFORMS[key], title), null, editable);
    return [
      C('Note', 'New note', newNote, 'Alt N'),
      C('Note', 'Open today’s log', openDaily, 'Alt T'),
      C('Note', note && note.pinned ? 'Unpin note' : 'Pin note', togglePin, 'Alt P', !!note),
      C('Note', 'Duplicate note', duplicateNote, null, editable && !note.cipher),
      C('Note', 'Show version history', showHistory, null, editable),
      C('Note', 'Go to heading', () => setTimeout(() => openPalette('@'), 0), '@', editable && !isScript(note)),
      C('Note', 'Script mode: choose a language…', chooseLanguage, null, editable),
      C('Note', 'Back to a Markdown note', () => setNoteLang(active(), '', true), null, editable && isScript(note)),
      C('Note', 'Move to folder…', () => moveToFolder(), null, !!note),
      C('Note', 'New subfolder here…', () => newSubfolderHere(), null, !!(note && note.folder) && folders.depthOf(note.folder) < store.LIMITS.folderDepth),
      C('Note', 'Rename folder…', () => renameFolder(), null, folders.allFolderPaths(S.notes).size > 0),
      C('Note', 'Move folder…', () => moveFolder(), null, folders.allFolderPaths(S.notes).size > 0),
      C('Note', 'Remove from folder', () => removeFromFolder(), null, !!(note && note.folder)),
      C('Note', 'Undo delete', () => undoDelete(), null, !!S.pendingDelete),
      C('Note', 'Delete note', () => deleteNote(), null, !!note),
      C('Note', S.trash.length ? `Open the bin… (${S.trash.length})` : 'Open the bin…', () => openBin(), null, S.trash.length > 0),
      C('Note', 'Remove unused images', () => removeUnusedImages(), null, S.notes.some((n) => imagesOf(n).length > 0)),
      C('File', 'Save', saveCommand, 'Ctrl S', platform.isDesktop && !!note),
      C('File', 'Save as file…', () => saveAsFileFor(active()), 'Ctrl Shift S', platform.isDesktop && !!note),
      C('File', 'Open workspace…', disk.pick),
      C('File', 'New folder in workspace…', () => disk.createChild(false)),
      C('File', 'Save to workspace file', saveBrowserFile, 'Ctrl S', browserLinks.has(S.activeId)),
      C('File', 'Open file…', openFileCommand, 'Ctrl O', platform.isDesktop),
      C('File', 'Show file in folder', revealActive, null, platform.isDesktop && !!(note && note.file)),
      C('File', 'Unlink from file', unlinkActive, null, platform.isDesktop && !!(note && note.file)),
      C('File', 'Export note as Markdown', exportNote, null, editable),
      C('File', 'Export note as file', exportNoteFile, null, editable && isScript(note) && !platform.isDesktop),
      C('File', 'Export note as PDF', exportPdf, 'Ctrl P', editable),
      C('File', 'Export backup of all notes', exportBackup),
      C('File', 'Export encrypted backup of all notes', exportEncryptedBackup),
      C('File', 'Import a file', () => els.fileInput.click()),
      C('File', 'Import Nmap scan…', pickScan),
      C('Edit', 'Find and replace', () => openFind(), 'Ctrl F', editable),
      C('Edit', 'Go to line…', gotoLineDialog, 'Ctrl G', editable),
      C('Edit', 'Comment or uncomment lines', () => applyLineEdit('comment'), 'Ctrl /', editable && isScript(note)),
      C('Edit', 'Duplicate line', () => applyLineEdit('duplicate'), 'Ctrl Shift D', editable),
      C('Edit', 'Move line up', () => applyLineEdit('move', -1), 'Alt ↑', editable),
      C('Edit', 'Move line down', () => applyLineEdit('move', 1), 'Alt ↓', editable),
      C('Format', 'Bold', () => formatAction('bold'), null, markdownEditable),
      C('Format', 'Italic', () => formatAction('italic'), null, markdownEditable),
      C('Format', 'Strikethrough', () => formatAction('strike'), null, markdownEditable),
      C('Format', 'Highlight', () => formatAction('mark'), null, markdownEditable),
      C('Format', 'Code', () => formatAction('code'), null, markdownEditable),
      C('Format', 'Link', () => formatAction('link'), null, markdownEditable),
      C('Format', 'Quote', () => formatAction('quote'), null, markdownEditable),
      C('Format', 'Bulleted list', () => formatAction('list'), null, markdownEditable),
      C('Format', 'Format table', () => runTableEdit('formatAt'), null, markdownEditable),
      C('Format', 'Table: add row below', () => runTableEdit('addRowBelow'), null, markdownEditable),
      C('Format', 'Table: delete row', () => runTableEdit('deleteRow'), null, markdownEditable),
      C('Format', 'Table: add column right', () => runTableEdit('addColumnRight'), null, markdownEditable),
      C('Format', 'Table: delete column', () => runTableEdit('deleteColumn'), null, markdownEditable),
      C('View', 'Layout: Write only', () => setView('edit'), null, S.settings.view !== 'edit' && !refOpen()),
      C('View', 'Layout: Split', () => setView('split'), null, S.settings.view !== 'split' && !refOpen()),
      C('View', 'Layout: Read only', () => setView('preview'), null, S.settings.view !== 'preview' && !refOpen()),
      C('View', refOpen() ? 'Open another note beside…' : 'Open a note beside…', () => openRefPicker(), 'Alt O', S.notes.length > 1),
      C('View', 'Swap the editor and the reference note', () => swapRef(), null, refOpen() && ref.id !== S.activeId),
      C('View', 'Close the reference note', () => closeRef({ focus: true }), null, refOpen()),
      C('View', 'Compare two notes…', () => compareNotesDialog(), null, editable && S.notes.some((n) => n.id !== note.id && isEditable(n))),
      C('View', 'Go back to previous note', () => goBack(), 'Alt ←', navHistory.canBack(noteExists)),
      C('View', 'Go forward to next note', () => goForward(), 'Alt →', navHistory.canForward(noteExists)),
      C('View', 'Show or hide note list', toggleSidebar, 'Ctrl B'),
      C('View', 'Zen mode', toggleZen, 'Alt Z'),
      ...store.THEMES.filter((t) => t !== S.settings.theme).map((t) => C('Theme', `Theme: ${THEME_NAMES[t]}`, () => setTheme(t))),
      C('View', $('outline').hidden ? 'Show note outline' : 'Hide note outline', toggleOutline),
      C('Settings', 'Settings…', () => showSettings(), 'Ctrl ,'),
      C('Settings', 'Markdown preview font…', () => showSettings('Preview')),
      C('Settings', 'Custom theme…', () => customThemeDialog()),
      C('Settings', S.settings.crt ? 'Turn off CRT effect' : 'Turn on CRT effect', toggleCrt),
      C('Settings', S.settings.sound ? 'Turn off typing sounds' : 'Turn on typing sounds', toggleSound),
      C('Settings', S.settings.arrows ? 'Turn off arrow replacement' : 'Turn on arrow replacement', toggleArrows),
      C('Settings', lineNumbersTitle(), cycleLineNumbers),
      C('Settings', `Text width: ${store.textWidthLabel(S.settings.textWidth)} (change)`, () => cycleTextWidth()),
      C('Settings', S.settings.ruler ? 'Hide the ruler' : 'Show the ruler', () => toggleRuler()),
      C('Settings', `Reset the split divider (now ${S.settings.splitRatio} / ${100 - S.settings.splitRatio})`, () => resetSplitRatio(), null, S.settings.splitRatio !== store.SPLIT_RATIO_DEFAULT),
      C('Settings', S.settings.syntaxColors ? 'Turn off syntax colouring' : 'Turn on syntax colouring', toggleSyntaxColors),
      C('Settings', S.settings.math ? 'Turn off math formulas' : 'Turn on math formulas', () => toggleMath()),
      C('Settings', S.settings.boot ? 'Skip the boot screen on start' : 'Show the boot screen on start', toggleBoot),
      C('Settings', S.settings.selectionToolbar ? 'Turn off the selection toolbar' : 'Turn on the selection toolbar', toggleSelectionToolbar),
      C('View', 'Keyboard shortcuts', showShortcuts, 'F1'),
      C('View', 'About CyberPad', () => showAbout()),
      C('View', 'Check for updates…', () => checkForUpdates()),
      C('Insert', 'Insert date', () => insertText(T.ymd(new Date())), '/date', editable),
      C('Insert', 'Insert time', () => insertText(T.hm(new Date())), '/time', editable),
      C('Insert', 'Insert table', () => insertText(T.expandSlash('table', {}).text), '/table', editable),
      C('Insert', 'Convert selection to table (CSV/TSV)', () => convertSelectionToTable(), null, markdownEditable && els.editor.selectionStart !== els.editor.selectionEnd),
      C('Insert', 'Insert table from CSV/TSV…', () => insertTableFromDelimitedDialog(), null, markdownEditable),
      C('Insert', 'Insert image…', () => insertImageCommand(), null, editable),
      C('Insert', 'Insert redacted image…', () => insertRedactedImageCommand(), null, markdownEditable),
      C('Insert', 'Insert formula', () => insertSlash('math'), '/math', markdownEditable),
      C('Insert', 'Templates…', () => templatesDialog()),
      ...S.templates.map((t) => C('Templates', `Template: ${t.name}`, () => insertTemplate(t.name), SLASH_NAMES.includes(t.name) ? null : `/${t.name}`, editable)),
      C('Templates', 'Insert pentest finding', () => insertSlash('finding'), '/finding', editable),
      C('Templates', 'Insert IOC table', () => insertSlash('ioc'), '/ioc', editable),
      C('Templates', 'Insert incident timeline (UTC)', () => insertSlash('timeline'), '/timeline', editable),
      C('Templates', 'Insert UTC timestamp', () => insertSlash('utc'), '/utc', editable),
      C('Templates', 'New encrypted credentials note', newCredentialsNote, '/credentials'),
      tf('UPPERCASE', 'upper'),
      tf('lowercase', 'lower'),
      tf('Title Case', 'title'),
      tf('Sort lines', 'sortLines'),
      tf('Reverse lines', 'reverseLines'),
      tf('Remove duplicate lines', 'dedupeLines'),
      tf('Remove empty lines', 'removeEmptyLines'),
      tf('Trim trailing spaces', 'trimTrailing'),
      tf('Number lines', 'numberLines'),
      tf('Base64 encode', 'base64Encode'),
      tf('Base64 decode', 'base64Decode'),
      tf('URL encode', 'urlEncode'),
      tf('URL decode', 'urlDecode'),
      tf('Format JSON', 'jsonPretty'),
      tf('Minify JSON', 'jsonMinify'),
      C('Tools', 'Calculate selection', calcSelection, null, editable),
      C('Tools', 'Sum numbers in selection', sumSelection, null, editable),
      C('Tools', 'Start 25-minute focus timer', () => startTimer(25, 'Focus')),
      C('Tools', 'Start 5-minute break timer', () => startTimer(5, 'Break')),
      C('Tools', 'Stop timer', () => stopTimer(false), null, !!S.timer),
      C('Tools', 'View a file as hex…', () => hexViewDialog()),
      C('CTF', 'New CTF challenge…', newChallengeDialog),
      C('CTF', 'Insert challenge template', () => insertSlash('ctf'), '/ctf', markdownEditable),
      C('CTF', 'Insert writeup template', () => insertSlash('writeup'), '/writeup', markdownEditable),
      C('CTF', 'Decode or encode…', () => openDecodeDialog()),
      C('CTF', 'Try common decodings', tryDecodingsCommand, null, editable),
      C('CTF', 'Find flags in this note', findFlagsHere, null, editable),
      C('CTF', 'Find flags in all notes', findFlagsEverywhere),
      C('CTF', 'Flag formats…', flagFormatsDialog),
      C('CTF', 'View a file as hex…', () => hexViewDialog()),
      C('CTF', 'Build CTF report from this folder', buildReportCommand, null, !!(note && note.folder)),
      C('Vault', 'Encrypt note', encryptActive, null, editable && !note.cipher),
      C('Vault', 'Remove encryption', decryptActive, null, editable && !!note.cipher),
      C('Vault', 'Lock encrypted notes', () => lockAll(), masterOn() ? null : 'Alt L', S.keys.size > 0),
      C('Vault', 'Lock CyberPad now', () => lockNow(), 'Alt L', masterOn()),
      C('Vault', 'Set master passphrase…', () => setMasterPassphrase(), null, !masterOn()),
      C('Vault', 'Change master passphrase…', () => changeMasterPassphrase(), null, masterOn()),
      C('Vault', 'Remove master passphrase…', () => removeMasterPassphrase(), null, masterOn()),
      C('Vault', `Auto-lock after ${S.settings.autoLockMinutes} min idle: change`, cycleAutoLock),
      C('Vault', masterOn()
        ? (S.settings.lockOnHide ? 'Stop locking CyberPad when the window is hidden' : 'Lock CyberPad when the window is hidden')
        : (S.settings.lockOnHide ? 'Stop locking encrypted notes when the tab is hidden' : 'Lock encrypted notes when the tab is hidden'), toggleLockOnHide),
      C('Vault', S.settings.clearClipboard ? 'Stop clearing the clipboard after copying from encrypted notes' : 'Clear the clipboard 30 s after copying from encrypted notes', toggleClearClipboard),
      C('Security', 'Extract IOCs', showIocs, null, editable),
      sx('Defang IOCs', 'defang'),
      sx('Refang IOCs', 'refang'),
      C('Security', 'Scan note for secrets', () => showSecretFindings(false), null, editable),
      C('Security', 'Mask secrets in note', maskSecretsActive, null, editable),
      C('Security', 'Hash selection (SHA-1, SHA-256, SHA-384, SHA-512)', hashSelection, null, editable),
      C('Security', 'Hash a file', () => els.hashFileInput.click()),
      C('Security', 'Decode JWT', decodeJwtDialog, null, editable),
      C('Security', 'Convert timestamp', timestampDialog, null, editable),
      C('Security', 'CVSS calculator (3.1 and 4.0)', () => cvssDialog()),
      C('Security', 'Subnet calculator (IPv4 and IPv6)', subnetDialog),
      C('Security', 'Build pentest report from this folder…', () => pentestReportDialog(), null, !!(note && note.folder)),
      sx('Hex encode', 'hexEncode'),
      sx('Hex decode', 'hexDecode'),
      sx('HTML entity encode', 'htmlEncode'),
      sx('HTML entity decode', 'htmlDecode'),
      sx('ROT13', 'rot13'),
    ].filter((c) => c.when);
  }

  function paletteItems(query) {
    let q = query.trim();
    const noteItems = (run) => sortedNotes().map((n) => ({ group: 'Notes', title: titleOf(n), keys: T.relativeTime(n.updated), run: () => run(n.id), id: n.id }));
    const pick = S.pal.pick;
    if (pick) {
      // Choosing a note for something else (the reference pane): the same rows and the same matching, notes only,
      // without the open one. A locked note is listed as "Encrypted note", as everywhere.
      const others = noteItems(pick.run).filter((n) => n.id !== S.activeId);
      const list = typeof pick.filter === 'function' ? others.filter((n) => pick.filter(n.id)) : others;
      if (!q) return list.slice(0, 60);
      return list
        .map((i) => ({ ...i, score: T.paletteScore(q, i) }))
        .filter((i) => i.score > 0)
        .sort((a, b) => b.score - a.score)
        .slice(0, 60);
    }
    if (q.startsWith('@')) {
      const note = active();
      if (!isEditable(note) || isScript(note)) return [];
      const hq = q.slice(1).trim();
      return T.headings(els.editor.value)
        .map((hd) => ({ group: 'Headings', title: `${'  '.repeat(hd.level - 1)}${hd.text}`, keys: `Ln ${hd.line + 1}`, run: () => jumpToHeading(hd.line), score: hq ? T.fuzzyScore(hq, hd.text) : 1 }))
        .filter((i) => i.score > 0)
        .sort((a, b) => b.score - a.score);
    }
    if (q.startsWith('#')) {
      const match = q.slice(1).trim().toLowerCase();
      const tags = new Map();
      for (const n of S.notes) for (const tag of metaOf(n).tags) {
        if (tag.toLowerCase().includes(match)) tags.set(tag, (tags.get(tag) || 0) + 1);
      }
      return [...tags].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 60)
        .map(([tag, count]) => ({ group: 'Tags', title: '#' + tag, keys: String(count), run: () => {
          S.query = els.search.value = '';
          if (!narrow.matches && !S.settings.sidebar) toggleSidebar();
          S.tag = null;
          setTag(tag);
        } }));
    }
    const cmds = commandList();
    const commandsOnly = q.startsWith('>');
    if (commandsOnly) q = q.slice(1).trim();
    if (commandsOnly && !q) return T.paletteSections(cmds).flatMap((s) => s.items);
    const notes = noteItems((id) => openNote(id));
    if (!q) {
      const browse = [...notes.filter((n) => n.id !== S.activeId).slice(0, 5).map((n) => ({ ...n, group: 'Recent notes' })), ...cmds];
      return T.paletteSections(browse).flatMap((s) => s.items);
    }
    return (commandsOnly ? cmds : [...cmds, ...notes])
      .map((i) => ({ ...i, score: T.paletteScore(q, i) }))
      .filter((i) => i.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 60);
  }

  // Chromium resets a textarea's selection when a modal <dialog> closes and
  // hands focus back to it, so dialogs snapshot and restore it themselves.
  function saveEditorSelection() {
    const ed = els.editor;
    return { start: ed.selectionStart, end: ed.selectionEnd, dir: ed.selectionDirection, top: ed.scrollTop };
  }

  function restoreEditorSelection(sel) {
    if (!sel || els.editor.hidden) return;
    setSel(sel.start, sel.end, sel.dir);
    els.editor.scrollTop = sel.top;
  }

  const PALETTE_PLACEHOLDER = els.paletteInput.placeholder;

  /** `pick` ({ placeholder, run(id) }) turns the palette into a note chooser for one use: it lists notes only. */
  function openPalette(prefill = '', pick = null) {
    closeSlash();
    closeWiki();
    hideSeltools();
    if (els.modal.open) return;
    if (!els.palette.open) {
      S.paletteSel = saveEditorSelection();
      els.palette.showModal();
    }
    S.pal.pick = pick && typeof pick.run === 'function' ? pick : null;
    els.paletteInput.placeholder = S.pal.pick ? S.pal.pick.placeholder : PALETTE_PLACEHOLDER; // a fixed text of the page, never note content
    els.palette.setAttribute('aria-label', S.pal.pick ? 'Choose a note' : 'Command palette');
    els.paletteInput.value = prefill;
    S.pal.idx = 0;
    S.pal.section = null;
    renderPalette();
    els.paletteInput.focus();
    els.paletteInput.setSelectionRange(prefill.length, prefill.length);
  }

  // The mode comes from the input on every render: '@' jumps to a heading,
  // other text filters, and an empty (or spaces-only) box browses by section.
  function paletteMode(q = els.paletteInput.value) {
    if (S.pal.pick) return 'pick'; // a flat list of notes, with or without text in the box
    const t = q.trim();
    if (t.startsWith('@')) return 'heading';
    return t ? 'filter' : 'browse';
  }

  // Browse items are flat and ordered by section, so each section is one run.
  function paletteRanges(items) {
    const ranges = [];
    items.forEach((item, i) => {
      const name = T.sectionOf(item.group);
      const last = ranges[ranges.length - 1];
      if (last && last.name === name) last.end = i + 1;
      else ranges.push({ name, start: i, end: i + 1 });
    });
    return ranges;
  }

  function jumpPaletteSection(step) {
    const ranges = paletteRanges(S.pal.items);
    if (!ranges.length) return;
    const cur = ranges.findIndex((r) => S.pal.idx >= r.start && S.pal.idx < r.end);
    selectPaletteIndex(ranges[(cur + step + ranges.length) % ranges.length].start);
  }

  // Arrow keys usually only move two highlights. Rebuild the rows when crossing a section in the side layout.
  function selectPaletteIndex(index) {
    const prev = $('pal-' + S.pal.idx);
    const next = $('pal-' + index);
    S.pal.idx = index;
    if (!prev || !next) { renderPalette(); return; }
    prev.setAttribute('aria-selected', 'false');
    next.setAttribute('aria-selected', 'true');
    els.paletteInput.setAttribute('aria-activedescendant', next.id);
    if (paletteMode() === 'browse' && T.sectionOf(S.pal.items[index].group) !== S.pal.section) {
      announcePaletteSection(paletteRanges(S.pal.items).find((r) => index >= r.start && index < r.end));
    }
    const header = next.previousElementSibling;
    if (header && header.classList.contains('palette-group')) header.scrollIntoView({ block: 'nearest' });
    next.scrollIntoView({ block: 'nearest' });
  }

  function announcePaletteSection(current) {
    const name = current ? current.name : null;
    if (name !== S.pal.section) {
      S.pal.section = name;
      const n = current ? current.end - current.start : 0;
      const noun = name === 'Recent notes' ? (n === 1 ? 'note' : 'notes') : (n === 1 ? 'command' : 'commands');
      els.paletteStatus.textContent = current ? `${name}, ${n} ${noun}` : '';
    }
  }

  function setPaletteLayout(sections) {
    if (S.pal.pick) return;
    S.settings.paletteSections = sections;
    schedulePersist();
    renderPalette();
    els.paletteInput.focus();
  }

  function renderPalette() {
    const q = els.paletteInput.value;
    const mode = paletteMode(q);
    const items = paletteItems(q);
    S.pal.items = items;
    S.pal.idx = Math.min(S.pal.idx, Math.max(0, items.length - 1));
    const browse = mode === 'browse';
    const ranges = browse ? paletteRanges(items) : [];
    const sections = browse && S.settings.paletteSections;
    const { current, shown, offset } = workspace.paletteWindow(items, ranges, S.pal.idx, sections);
    els.palette.classList.toggle('side', sections);
    $('pal-list').parentElement.hidden = !browse;
    $('pal-list').setAttribute('aria-pressed', String(!sections));
    $('pal-side').setAttribute('aria-pressed', String(sections));
    const frag = document.createDocumentFragment();
    let group = null;
    shown.forEach((item, k) => {
      const i = offset + k;
      const category = T.sectionOf(item.group);
      if ((mode === 'heading' || browse) && category !== group) {
        group = category;
        frag.append(h('li', { class: 'palette-group', role: 'presentation' }, group));
      }
      frag.append(h('li', {
        class: 'palette-item', role: 'option', id: `pal-${i}`, 'data-idx': i, 'aria-selected': String(i === S.pal.idx),
      },
      workspaceUI.paletteLabel(item, category, q),
      mode === 'filter' ? h('span', { class: 'hint' }, category) : null,
      item.keys && (item.id || category === 'Headings' || category === 'Tags' ?
        h('span', { class: 'keys' }, item.keys) : h('span', { class: 'keys' }, item.keys.split(' ').map((key) => h('kbd', null, key))))));
    });
    if (!items.length) {
      frag.append(h('li', { class: 'palette-empty' }, mode === 'heading' ? 'This note has no headings. Start a line with # to make one.' : 'Nothing matches. Try another word.'));
    }
    els.paletteList.replaceChildren(frag);
    els.paletteInput.setAttribute('aria-activedescendant', items.length ? `pal-${S.pal.idx}` : '');

    els.paletteSections.hidden = !sections;
    if (sections) {
      els.paletteSections.replaceChildren(...ranges.map((r) => h('button', {
        type: 'button', tabindex: '-1', class: 'palette-section', 'aria-pressed': String(r === current), 'data-start': r.start,
      },
      workspaceUI.sectionIcon(r.name), r.name,
      r.name === 'Recent notes' ? null : h('span', { class: 'count' }, String(r.end - r.start)))));
    } else {
      els.paletteSections.replaceChildren();
    }

    announcePaletteSection(current);

    const help = (key, text) => h('span', null, h('kbd', null, key), text);
    const filters = [['>', 'Commands'], ['@', 'Headings'], ['#', 'Tags']];
    els.paletteFoot.replaceChildren(help('↑ ↓', 'Move'), ...(browse ? [help('Tab', 'Section'),
      ...filters.map(([prefix, label]) => h('button', { type: 'button', 'data-prefix': prefix }, h('kbd', null, prefix), label))] : []),
      help('Enter', mode === 'pick' ? 'Choose' : 'Run'));

    const sel = els.paletteList.querySelector('[aria-selected="true"]');
    if (S.pal.idx === offset) els.paletteList.scrollTop = 0;
    else if (sel) sel.scrollIntoView({ block: 'nearest' });
    if (browse) {
      const pressed = els.paletteSections.querySelector('[aria-pressed="true"]');
      if (pressed) pressed.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
  }

  function clearPaletteResults() {
    S.pal.items = [];
    els.paletteInput.value = '';
    els.paletteStatus.textContent = '';
    els.paletteList.replaceChildren();
    els.paletteSections.replaceChildren();
  }

  // Chromium fires the dialog 'close' event a few hundred ms after close(), and
  // resets the editor selection in between, so restore it synchronously here.
  function closePalette() {
    if (!els.palette.open) return;
    const sel = S.paletteSel;
    S.paletteSel = null;
    S.pal.pick = null;
    els.palette.close();
    clearPaletteResults();
    // The reference pane covers the editor (narrow screens): focus goes back to the pane, never to the hidden editor.
    if (refCoversEditor()) { if (!els.modal.open) els.refScroll.focus(); return; }
    if (sel && !els.modal.open && isEditable(active())) {
      els.editor.focus();
      restoreEditorSelection(sel);
    }
  }

  function runPaletteItem(i) {
    const item = S.pal.items[i];
    if (!item) return;
    closePalette(); // commands act on the selection the user had
    item.run();
  }

  function applyTransform(fn, name) {
    const note = active();
    if (!isEditable(note) || typeof fn !== 'function') return;
    const ed = els.editor;
    let s = ed.selectionStart;
    let e = ed.selectionEnd;
    const whole = s === e;
    if (whole) { s = 0; e = ed.value.length; }
    let out;
    try {
      out = fn(ed.value.slice(s, e));
    } catch (err) {
      if (!(err instanceof T.TransformError) && !(err instanceof secops.SecOpsError)) throw err;
      toast(err.message, 'error');
      return;
    }
    if (out.length > store.LIMITS.body) { toast('The result would be too long for one note.', 'error'); return; }
    replaceRange(s, e, out, s, s + out.length);
    toast(`${name}: applied to ${whole ? 'the whole note' : 'the selection'}.`);
  }

  function selectedText() {
    const ed = els.editor;
    return ed.value.slice(ed.selectionStart, ed.selectionEnd);
  }

  function calcSelection() {
    const sel = selectedText().trim();
    if (!sel) { toast('Select a sum first, like 12 * (3 + 4).'); return; }
    try {
      const value = calc.evaluate(sel.replace(/=\s*$/, ''));
      const ed = els.editor;
      replaceRange(ed.selectionEnd, ed.selectionEnd, ` = ${calc.format(value)}`);
    } catch (err) {
      if (!(err instanceof calc.CalcError)) throw err;
      toast(`That selection is not a sum I can work out: ${err.message}.`, 'error');
    }
  }

  function sumSelection() {
    const ns = T.numberStats(selectedText());
    if (!ns) { toast('Select some text that contains numbers.'); return; }
    toast(`${ns.count} numbers: sum ${calc.format(ns.sum)}, average ${calc.format(ns.avg)}, min ${calc.format(ns.min)}, max ${calc.format(ns.max)}.`);
  }

  // ----------------------------------------------------------- table tools

  const TABLE_OPS = Object.freeze({
    formatAt: tables.formatAt,
    addRowBelow: tables.addRowBelow,
    deleteRow: tables.deleteRow,
    addColumnRight: tables.addColumnRight,
    deleteColumn: tables.deleteColumn,
  });

  function runTableEdit(op) {
    const note = active();
    if (appLocked() || !isEditable(note) || isScript(note) || els.editor.hidden) return;
    const fn = Object.prototype.hasOwnProperty.call(TABLE_OPS, op) ? TABLE_OPS[op] : null;
    if (!fn) return;
    if (paneLayout().view === 'preview') {
      toast('Switch to Write or Split layout to edit a table.');
      return;
    }
    const ed = els.editor;
    const value = ed.value;
    const pos = ed.selectionStart;
    const res = fn(value, pos);
    if (!res) {
      if (!tables.findTableAt(value, pos)) {
        toast('Place the cursor inside a Markdown table first.');
        return;
      }
      if (op === 'deleteRow') toast('Cannot delete the header or separator row.');
      else if (op === 'deleteColumn') toast('Cannot delete the last remaining column.');
      else if (op === 'addColumnRight') toast(`Tables can have at most ${tables.LIMITS.maxCols} columns.`);
      else if (op === 'addRowBelow') toast(`Tables can have at most ${tables.LIMITS.maxRows.toLocaleString('en-US')} rows.`);
      else toast('Could not edit this table.');
      return;
    }
    if (op === 'formatAt' && value.slice(res.start, res.end) === res.text) {
      toast('Table is already formatted.');
      return;
    }
    const nextLen = value.length - (res.end - res.start) + res.text.length;
    if (nextLen > store.LIMITS.body) {
      toast('That change would exceed the note size limit.', 'error');
      return;
    }
    replaceRange(res.start, res.end, res.text, res.caret);
  }

  function convertSelectionToTable() {
    const note = active();
    if (appLocked() || !isEditable(note) || isScript(note) || els.editor.hidden) return;
    if (paneLayout().view === 'preview') {
      toast('Switch to Write or Split layout to convert text to a table.');
      return;
    }
    const ed = els.editor;
    const start = ed.selectionStart;
    const end = ed.selectionEnd;
    if (start === end) {
      toast('Select CSV or TSV lines first.');
      return;
    }
    const res = tables.fromDelimited(ed.value.slice(start, end));
    if (!res.ok) {
      toast(res.error, 'error');
      return;
    }
    const nextLen = ed.value.length - (end - start) + res.text.length;
    if (nextLen > store.LIMITS.body) {
      toast('That table would exceed the note size limit.', 'error');
      return;
    }
    replaceRange(start, end, res.text, start, start + res.text.length);
    toast(`Converted to a ${res.cols}×${res.rows} table.`);
  }

  async function insertTableFromDelimitedDialog() {
    const note = active();
    if (appLocked() || !isEditable(note) || isScript(note)) return;
    if (paneLayout().view === 'preview') {
      toast('Switch to Write or Split layout to insert a table.');
      return;
    }
    const gen = M.gen;
    const lgen = lockGen;
    const input = h('textarea', {
      id: 'csv-input',
      class: 'csv-input',
      autocomplete: 'off',
      placeholder: 'Paste rows separated by commas or semicolons (CSV) or tabs (TSV)…',
      maxlength: String(tables.LIMITS.maxInput),
    });
    input.spellcheck = false;
    const delimSel = h('select', { id: 'csv-delim' },
      h('option', { value: 'auto' }, 'Auto-detect (CSV or TSV)'),
      h('option', { value: ',' }, 'Comma (CSV)'),
      h('option', { value: ';' }, 'Semicolon (CSV)'),
      h('option', { value: '\t' }, 'Tab (TSV)'),
    );
    const errEl = h('p', { class: 'form-error', role: 'alert' });
    const clearError = () => { errEl.textContent = ''; };
    input.addEventListener('input', clearError);
    delimSel.addEventListener('change', clearError);

    const converted = await showDialog({
      title: 'Insert table from CSV/TSV',
      className: 'wide csv-dialog',
      sensitive: true,
      initialFocus: '#csv-input',
      body: [
        h('label', { class: 'field' }, h('span', null, 'Delimiter'), delimSel),
        h('label', { class: 'field' }, h('span', null, 'CSV or TSV text'), input),
        errEl,
      ],
      actions: [
        { label: 'Cancel', value: null },
        { label: 'Insert table', submit: true, className: 'btn-primary' },
      ],
      onSubmit: () => {
        const opts = delimSel.value === 'auto' ? {} : { delimiter: delimSel.value };
        const r = tables.fromDelimited(input.value, opts);
        if (!r.ok) { errEl.textContent = r.error; input.focus(); return undefined; }
        return r;
      },
    });
    input.value = '';
    if (!converted) return;
    if (gen !== M.gen || lgen !== lockGen || appLocked() || active() !== note || !isEditable(note) || isScript(note)) return;
    const ed = els.editor;
    const p = templates.place(ed.value, { text: converted.text, caret: converted.text.length, block: true }, ed.selectionStart, ed.selectionEnd);
    if (p.length > store.LIMITS.body) {
      toast('That table would exceed the note size limit.', 'error');
      return;
    }
    replaceRange(p.start, p.end, p.text, p.caret);
    toast(`Inserted a ${converted.cols}×${converted.rows} table.`);
  }

  // -------------------------------------------------------- security tools

  /** The selection, or the whole note when nothing is selected. */
  function scopeText() {
    const ed = els.editor;
    const whole = ed.selectionStart === ed.selectionEnd;
    return { text: whole ? ed.value : ed.value.slice(ed.selectionStart, ed.selectionEnd), whole };
  }

  function copyRow(label, value) {
    const btn = h('button', { type: 'button', class: 'chip' }, 'Copy');
    btn.addEventListener('click', () => copyText(value));
    return h('div', { class: 'result-row' }, h('span', { class: 'result-label' }, label), h('pre', { class: 'result-value' }, value), btn);
  }

  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

  // IOC extractor --------------------------------------------------------

  async function showIocs() {
    const note = active();
    if (!isEditable(note)) return;
    const { text, whole } = scopeText();
    const where = whole ? 'this note' : 'the selection';
    const iocs = secops.extractIocs(IM.withoutRefIds(text)); // an image id is not a hash to report
    const total = secops.iocCount(iocs);
    if (!total) { toast(`No IOCs found in ${where}.`); return; }

    const defangBox = h('input', { type: 'checkbox', checked: true });
    const list = h('div', { class: 'result-list' });
    const fill = () => {
      const def = defangBox.checked;
      list.replaceChildren(...secops.IOC_TYPES
        .filter(([k]) => iocs[k].length)
        .map(([k, label]) => copyRow(`${label} (${iocs[k].length})`, iocs[k].map((v) => (def ? secops.defangValue(k, v) : v)).join('\n'))));
    };
    defangBox.addEventListener('change', fill);
    fill();

    const res = await showDialog({
      title: `${plural(total, 'IOC')} found in ${where}`,
      className: 'wide',
      body: [h('label', { class: 'check' }, defangBox, 'Defang values, so they are safe to paste into tickets and chat'), list],
      actions: [
        { label: 'Close', value: null },
        { label: 'Download CSV', value: 'csv' },
        { label: 'Open as new note', value: 'note', className: 'btn-primary' },
      ],
    });
    const defanged = defangBox.checked;
    const stamp = new Date().toISOString();
    if (res === 'csv') {
      const saved = await exportOut('iocCsv', `iocs-${T.slugify(titleOf(note))}-${stamp.slice(0, 10)}.csv`, secops.iocsToCsv(iocs, { defanged }), 'text/csv;charset=utf-8');
      if (saved) toast(`Saved ${saved}. Cells that a spreadsheet could run as formulas are escaped.`);
    } else if (res === 'note') {
      addNote(secops.iocsToMarkdown(iocs, { defanged, source: titleOf(note), when: `${stamp.slice(0, 16).replace('T', ' ')} UTC` }), undefined, active() ? active().folder : '');
    }
  }

  // CTF helpers -----------------------------------------------------------
  //
  // Decoded text and note text reach the page only as text nodes or a form control's value, never as markup.
  // A dialog that holds text from an encrypted note is marked sensitive (see showDialog), so a lock closes and empties it.

  const CTF_EMPTY = 'Enter some text to convert.';
  const CTF_TOO_LONG = 'That text is too long to convert (limit 100,000 characters).';
  const CTF_FLAG_CAP = 200;
  const CTF_SLICE = 20; // notes searched per timer tick
  const FLAG_VIA = { plain: 'plain text', reversed: 'reversed', base64: 'inside Base64', base32: 'inside Base32', hex: 'inside hex' };

  /** What a dialog may change in the editor later: the note, its whole text and the range, as they were when it opened. */
  function ctfTarget() {
    const note = active();
    const ed = els.editor;
    if (!isEditable(note) || ed.hidden) return null;
    return { id: note.id, value: ed.value, start: ed.selectionStart, end: ed.selectionEnd, text: ed.value.slice(ed.selectionStart, ed.selectionEnd) };
  }

  /** Replace the saved selection, or add a line below the one it ended on. Refuses when the note or its text is not what it was. */
  function applyCtfOutput(target, action, output) {
    const note = active();
    const ed = els.editor;
    const done = action === 'replace' ? 'replaced' : 'inserted';
    if (!target || !note || note.id !== target.id || !isEditable(note) || ed.hidden || ed.value !== target.value) {
      toast(`The note changed, so nothing was ${done}.`, 'error');
      return;
    }
    const value = target.value;
    if (action === 'replace') {
      if (target.start === target.end) return;
      if (value.length - (target.end - target.start) + output.length > store.LIMITS.body) { toast('The result would be too long for one note.', 'error'); return; }
      replaceRange(target.start, target.end, output, target.start, target.start + output.length);
      return;
    }
    // A selection that ends right after a line break belongs to the line before it.
    const at = target.end > target.start && value[target.end - 1] === '\n' ? target.end - 1 : target.end;
    const { end } = lineBounds(value, at);
    if (value.length + 1 + output.length > store.LIMITS.body) { toast('The result would be too long for one note.', 'error'); return; }
    replaceRange(end, end, `\n${output}`, end + 1 + output.length);
  }

  function ctfCopyRow(label, value, fromEncrypted = false) {
    const btn = h('button', { type: 'button', class: 'chip', 'aria-label': `Copy ${label}` }, 'Copy');
    btn.addEventListener('click', () => copyText(value, fromEncrypted));
    return h('div', { class: 'result-row' }, h('span', { class: 'result-label' }, label), h('pre', { class: 'result-value' }, value), btn);
  }

  const codecName = (id) => { const c = ctf.CODECS.find((x) => x.id === id); return c ? c.name : id; };

  // Decode or encode… -----------------------------------------------------

  async function openDecodeDialog(selectionText) {
    void selectionText; // the editor's own selection is read (and kept) by ctfTarget
    const note = active();
    const target = ctfTarget();
    const initial = target ? target.text : '';
    const input = h('textarea', { id: 'decode-input', maxlength: ctf.LIMITS.input, autocomplete: 'off' });
    input.rows = 5;
    input.spellcheck = false;
    input.value = initial;
    const out = h('textarea', { id: 'decode-output', class: 'ctf-out' });
    out.rows = 5;
    out.readOnly = true;
    out.spellcheck = false;
    const status = h('p', { role: 'status', class: 'ctf-status' });
    const results = h('div', { class: 'result-list ctf-results', hidden: true });
    const outBox = h('label', { class: 'field' }, h('span', null, 'Output'), out);

    const st = { codec: ctf.CODECS[0], dir: 'decode', view: 'output' };
    const values = {}; // codec id -> { param id -> text typed }
    let overflow = false;
    let closed = false;
    let timer = 0;
    let output = '';

    const codecSelect = h('select', { id: 'decode-codec' }, ctf.CODECS.map((c) => h('option', { value: c.id }, `${c.group}: ${c.name}`)));
    const dirButtons = {};
    for (const [dir, label] of [['decode', 'Decode'], ['encode', 'Encode']]) {
      dirButtons[dir] = h('button', { type: 'button', class: 'chip', 'aria-pressed': 'false' }, label);
      dirButtons[dir].addEventListener('click', () => { st.dir = dir; refresh(); });
    }
    const dirRow = h('div', { class: 'decode-dir', role: 'group', 'aria-label': 'Direction' }, dirButtons.decode, dirButtons.encode);
    const codecRow = h('div', { class: 'decode-row' }, h('label', { class: 'field' }, h('span', null, 'Codec'), codecSelect), dirRow);
    const paramBox = h('div', { class: 'decode-params' });

    const paramsFor = (codec) => {
      const vals = values[codec.id] || {};
      const p = {};
      for (const def of codec.params || []) {
        const raw = vals[def.id] === undefined ? String(def.default) : vals[def.id];
        // A number the module checks itself: anything that is not a whole number becomes NaN and gets its message.
        p[def.id] = def.type === 'int' ? (/^-?\d{1,9}$/.test(raw.trim()) ? Number(raw.trim()) : NaN) : raw;
      }
      return p;
    };

    const buildParams = () => {
      const fields = (st.codec.params || []).map((def) => {
        const saved = (values[st.codec.id] || {})[def.id];
        const text = saved === undefined ? String(def.default) : saved;
        let control;
        if (def.type === 'choice') {
          control = h('select', { id: `decode-p-${def.id}` }, def.choices.map((c) => h('option', { value: c }, c === 'hex' ? 'Hex' : 'Text')));
          control.value = text;
        } else {
          control = h('input', { id: `decode-p-${def.id}`, type: def.type === 'int' ? 'number' : 'text', autocomplete: 'off' });
          if (def.type === 'int') {
            // Fixed numbers from the codec table, set as properties: SAFE_ATTR does not list min, max or step.
            control.min = String(def.min);
            control.max = String(def.max);
            control.step = '1';
            control.inputMode = 'numeric';
          } else {
            control.maxLength = def.max;
            control.spellcheck = false;
          }
          control.value = text;
        }
        const remember = () => {
          const v = values[st.codec.id] || (values[st.codec.id] = {});
          v[def.id] = control.value;
          schedule();
        };
        control.addEventListener(def.type === 'choice' ? 'change' : 'input', remember);
        return h('label', { class: 'field' }, h('span', null, def.label), control);
      });
      paramBox.replaceChildren(...fields);
      paramBox.hidden = !fields.length || st.view !== 'output';
    };

    const toolBtn = (label, onClick) => {
      const b = h('button', { type: 'button', class: 'btn' }, label);
      b.addEventListener('click', onClick);
      return b;
    };
    const copyBtn = toolBtn('Copy', () => { if (output) copyText(output); });
    const replaceBtn = target && target.text ? toolBtn('Replace selection', () => { if (output && finishCurrentDialog) finishCurrentDialog({ action: 'replace', output }); }) : null;
    const insertBtn = target ? toolBtn('Insert below', () => { if (output && finishCurrentDialog) finishCurrentDialog({ action: 'insert', output }); }) : null;
    const bruteBtns = {};
    for (const [view, label] of [['caesar', 'Caesar brute force'], ['xor', 'XOR brute force']]) {
      bruteBtns[view] = h('button', { type: 'button', class: 'btn', 'aria-pressed': 'false' }, label);
      bruteBtns[view].addEventListener('click', () => { st.view = st.view === view ? 'output' : view; refresh(); });
    }
    const tools = h('div', { class: 'decode-tools' }, copyBtn, replaceBtn, insertBtn, bruteBtns.caesar, bruteBtns.xor);

    function renderBrute(text) {
      let rows = [];
      let message = '';
      if (text === '') message = CTF_EMPTY;
      else if (text.length > ctf.LIMITS.input) message = CTF_TOO_LONG;
      else if (st.view === 'caesar') rows = ctf.caesarBruteForce(text).map((r) => [`Shift ${r.shift}`, r.output]);
      else rows = ctf.xorBruteForce(text, S.settings.flagPrefixes).map((r) => [`Key 0x${r.keyHex}`, r.output]);
      results.replaceChildren(...rows.slice(0, ctf.LIMITS.results).map(([label, value]) => ctfCopyRow(label, value)));
      status.textContent = message || (rows.length ? '' : 'No results.');
    }

    function compute() {
      timer = 0;
      if (closed) return;
      const text = input.value;
      if (st.view !== 'output') { output = ''; renderBrute(text); updateTools(); return; }
      const fn = st.dir === 'decode' ? st.codec.decode : st.codec.encode;
      const res = fn ? fn(text, paramsFor(st.codec)) : { ok: false, message: 'This codec does not work that way.' };
      if (res.ok) {
        output = res.output;
        out.value = output;
        status.textContent = overflow ? `${CTF_TOO_LONG} The extra text was cut off.` : '';
      } else {
        output = '';
        out.value = '';
        status.textContent = res.message;
      }
      updateTools();
    }

    function schedule() {
      clearTimeout(timer);
      timer = setTimeout(compute, 150);
    }

    function updateTools() {
      const ready = st.view === 'output' && output !== '';
      copyBtn.disabled = !ready;
      if (replaceBtn) replaceBtn.disabled = !ready;
      if (insertBtn) insertBtn.disabled = !ready;
    }

    // Everything that depends on the codec, direction or view; then a fresh result.
    function refresh() {
      const c = st.codec;
      if (!c[st.dir]) st.dir = st.dir === 'decode' ? 'encode' : 'decode';
      for (const dir of ['decode', 'encode']) {
        dirButtons[dir].setAttribute('aria-pressed', String(st.dir === dir));
        dirButtons[dir].disabled = !c[dir];
      }
      for (const view of ['caesar', 'xor']) bruteBtns[view].setAttribute('aria-pressed', String(st.view === view));
      const brute = st.view !== 'output';
      outBox.hidden = brute;
      results.hidden = !brute;
      codecRow.hidden = brute;
      buildParams();
      clearTimeout(timer);
      compute();
    }

    codecSelect.addEventListener('change', () => {
      const c = ctf.CODECS.find((x) => x.id === codecSelect.value);
      if (!c) return;
      st.codec = c;
      refresh();
    });
    input.addEventListener('paste', (e) => {
      const pasted = e.clipboardData ? e.clipboardData.getData('text/plain') : '';
      if (input.value.length - (input.selectionEnd - input.selectionStart) + pasted.length > ctf.LIMITS.input) overflow = true;
    });
    input.addEventListener('input', () => {
      if (input.value.length < ctf.LIMITS.input) overflow = false;
      schedule();
    });

    refresh();
    const res = await showDialog({
      title: 'Decode or encode',
      className: 'wide ctf',
      initialFocus: '#decode-input',
      sensitive: true, // people paste secrets into CTF dialogs: any lock closes and empties them
      body: [
        h('label', { class: 'field' }, h('span', null, 'Input'), input),
        codecRow, paramBox, outBox, results, status, tools,
      ],
      actions: [{ label: 'Close', value: null, className: 'btn-primary' }],
      onSubmit: () => undefined, // Enter in a field never closes this dialog
    });
    closed = true;
    clearTimeout(timer);
    if (res && (res.action === 'replace' || res.action === 'insert') && typeof res.output === 'string') applyCtfOutput(target, res.action, res.output);
  }

  // Try common decodings ---------------------------------------------------

  async function tryDecodingsCommand() {
    const target = ctfTarget();
    if (!target) return;
    let text = target.text;
    if (text === '') {
      const { start, end } = lineBounds(target.value, target.start);
      text = target.value.slice(start, end).trim();
    }
    if (!text.trim()) { toast('Select some text, or put the cursor on the line to decode.'); return; }
    if (text.length > ctf.LIMITS.input) { toast(CTF_TOO_LONG, 'error'); return; }
    const note = active();
    const status = h('p', { role: 'status', class: 'ctf-status' }, 'Decoding…');
    const list = h('div', { class: 'result-list ctf-results' });
    let closed = false;
    const pending = showDialog({
      title: 'Common decodings',
      className: 'wide ctf',
      sensitive: true, // people paste secrets into CTF dialogs: any lock closes and empties them
      body: [status, list],
      actions: [{ label: 'Close', value: null, className: 'btn-primary' }],
    });
    // Let the dialog paint first: the search is bounded but can take a moment.
    setTimeout(() => {
      if (closed) return;
      let found = [];
      try {
        found = ctf.tryDecodings(text, S.settings.flagPrefixes);
      } catch (err) {
        console.error('decode failed', err && err.name);
      }
      if (closed) return;
      const rows = found.slice(0, ctf.LIMITS.results);
      if (!rows.length) { status.textContent = 'Nothing readable came out of the common decodings.'; return; }
      status.textContent = `${plural(rows.length, 'result')}, best first.`;
      list.replaceChildren(...rows.map((r) => {
        const way = r.path.map(codecName).join(' → ') + (r.detail ? ` (${r.detail})` : '');
        const btns = h('div', { class: 'ctf-btns' });
        const add = (label, onClick) => { const b = h('button', { type: 'button', class: 'chip' }, label); b.addEventListener('click', onClick); btns.append(b); };
        add('Copy', () => copyText(r.output));
        if (target.text) add('Replace selection', () => { if (finishCurrentDialog) finishCurrentDialog({ action: 'replace', output: r.output }); });
        add('Insert below', () => { if (finishCurrentDialog) finishCurrentDialog({ action: 'insert', output: r.output }); });
        return h('div', { class: 'result-row' },
          h('span', { class: 'result-label' }, `${way}, ${Math.round(r.score * 100)}%`),
          h('pre', { class: 'result-value' }, r.output), btns);
      }));
    }, 0);
    const res = await pending;
    closed = true;
    if (res && (res.action === 'replace' || res.action === 'insert') && typeof res.output === 'string') applyCtfOutput(target, res.action, res.output);
  }

  // Flags ------------------------------------------------------------------

  function flagRow(f, id, fromEncrypted) {
    const line = h('button', { type: 'button', class: 'chip' }, `Line ${f.line}`);
    line.addEventListener('click', () => { if (finishCurrentDialog) finishCurrentDialog({ id, line: f.line }); });
    const copy = h('button', { type: 'button', class: 'chip', 'aria-label': `Copy flag on line ${f.line}` }, 'Copy');
    copy.addEventListener('click', () => copyText(f.flag, fromEncrypted));
    return h('div', { class: 'flag-row' }, h('code', { class: 'flag-code' }, f.flag), h('span', { class: 'flag-via' }, FLAG_VIA[f.via] || f.via), line, copy);
  }

  const NO_FLAGS = 'No flags found. Check Flag formats… if your CTF uses another prefix.';

  async function findFlagsHere() {
    const note = active();
    if (!isEditable(note) || els.editor.hidden) return;
    const body = bodyOf(note);
    if (typeof body !== 'string') return;
    const flags = ctf.findFlags(body, S.settings.flagPrefixes);
    const res = await showDialog({
      title: 'Flags in this note',
      className: 'wide ctf',
      sensitive: true, // people paste secrets into CTF dialogs: any lock closes and empties them
      body: [
        h('p', { role: 'status', class: 'ctf-status' }, flags.length ? `${plural(flags.length, 'flag')} found` : NO_FLAGS),
        h('div', { class: 'result-list ctf-results' }, flags.map((f) => flagRow(f, note.id, false))),
      ],
      actions: [{ label: 'Close', value: null, className: 'btn-primary' }],
    });
    if (res && typeof res.line === 'number' && active() === note && isEditable(note)) gotoLine(res.line - 1);
  }

  async function findFlagsEverywhere() {
    const prefixes = S.settings.flagPrefixes;
    const all = sortedNotes();
    const skipped = all.filter(isLocked).length;
    const todo = all.filter((n) => !isLocked(n));
    const status = h('p', { role: 'status', class: 'ctf-status' }, 'Searching…');
    const groups = h('div', { class: 'result-list ctf-results' });
    const foot = h('p', { class: 'ctf-status' });
    let closed = false;
    // It lists titles and flags from unlocked encrypted notes: any lock closes and empties it.
    const pending = showDialog({
      title: 'Flags in all notes',
      className: 'wide ctf',
      sensitive: true,
      body: [status, groups, foot],
      actions: [{ label: 'Close', value: null, className: 'btn-primary' }],
    });
    let i = 0;
    let total = 0;
    let noteCount = 0;
    let capped = false;
    const finishSearch = () => {
      status.textContent = total ? `${plural(total, 'flag')} found in ${plural(noteCount, 'note')}` : NO_FLAGS;
      const bits = [];
      if (capped) bits.push(`Showing the first ${CTF_FLAG_CAP} flags.`);
      if (skipped) bits.push(`${skipped} locked note${skipped === 1 ? ' was' : 's were'} not searched.`);
      foot.textContent = bits.join(' ');
    };
    const step = () => {
      if (closed) return;
      const stop = Math.min(todo.length, i + CTF_SLICE);
      while (i < stop && !capped) {
        const n = todo[i++];
        const body = bodyOf(n);
        if (typeof body !== 'string' || body === '') continue;
        const flags = ctf.findFlags(body, prefixes);
        if (!flags.length) continue;
        const shown = flags.slice(0, CTF_FLAG_CAP - total);
        total += shown.length;
        noteCount++;
        if (total >= CTF_FLAG_CAP && (flags.length > shown.length || i < todo.length)) capped = true;
        const open = h('button', { type: 'button', class: 'chip flag-note' }, titleOf(n));
        open.addEventListener('click', () => { if (finishCurrentDialog) finishCurrentDialog({ id: n.id, line: 0 }); });
        groups.append(h('div', { class: 'flag-group' }, open, shown.map((f) => flagRow(f, n.id, !!n.cipher))));
      }
      if (i < todo.length && !capped) setTimeout(step, 0);
      else finishSearch();
    };
    setTimeout(step, 0);
    const res = await pending;
    closed = true;
    if (res && typeof res.id === 'string' && noteById(res.id)) {
      openNote(res.id);
      const n = active();
      if (res.line > 0 && n && n.id === res.id && isEditable(n)) gotoLine(res.line - 1);
    }
  }

  // Flag formats… ----------------------------------------------------------

  const PREFIX_RE = /^[A-Za-z0-9_]{1,20}$/;

  async function flagFormatsDialog() {
    const area = h('textarea', { id: 'flag-prefixes', maxlength: 1000, autocomplete: 'off' });
    area.rows = 8;
    area.spellcheck = false;
    area.value = S.settings.flagPrefixes.join('\n');
    const err = h('p', { class: 'form-error', role: 'alert' });
    const res = await showDialog({
      title: 'Flag formats',
      initialFocus: '#flag-prefixes',
      body: [
        h('label', { class: 'field' }, h('span', null, 'Flag prefixes, one per line'), area),
        h('p', null, 'A flag looks like prefix{...}. Letters, digits and underscores, up to 20 characters each, at most 30 prefixes.'),
        err,
      ],
      actions: [
        { label: 'Cancel', value: null },
        { label: 'Reset to defaults', value: 'reset' },
        { label: 'Save', submit: true, className: 'btn-primary' },
      ],
      onSubmit: () => {
        const list = area.value.split(/\r\n|\r|\n/).map((l) => l.trim()).filter((l) => l !== '');
        if (list.some((l) => !PREFIX_RE.test(l))) { err.textContent = 'Each prefix can only contain letters, digits and underscores, up to 20 characters.'; area.focus(); return undefined; }
        if (!list.length) { err.textContent = 'Enter at least one prefix, or choose Reset to defaults.'; area.focus(); return undefined; }
        if (list.length > ctf.LIMITS.prefixes) { err.textContent = 'Keep it to 30 prefixes at most.'; area.focus(); return undefined; }
        return { list };
      },
    });
    if (res === 'reset') {
      S.settings.flagPrefixes = ctf.DEFAULT_PREFIXES.slice();
      saveSettings();
      toast('Flag formats reset to defaults.');
    } else if (res && Array.isArray(res.list)) {
      S.settings.flagPrefixes = ctf.validatePrefixes(res.list);
      saveSettings();
      toast('Flag formats saved.');
    }
  }

  // New CTF challenge… -----------------------------------------------------

  async function newChallengeDialog() {
    const open = active();
    const list = folders.folderList(S.notes);
    const event = h('input', {
      type: 'text', id: 'ctf-event', maxlength: store.LIMITS.folderPath,
      autocomplete: 'off', placeholder: 'e.g. ExampleCTF/Web', value: open ? open.folder : '',
    });
    const choices = folderChips(list, (path) => { event.value = path; err.textContent = ''; event.focus(); });
    const name = h('input', { type: 'text', id: 'ctf-name', maxlength: 120, autocomplete: 'off' });
    const category = h('select', { id: 'ctf-category' }, ctf.CATEGORIES.map((c) => h('option', { value: c }, c)));
    const points = h('input', { type: 'number', id: 'ctf-points', autocomplete: 'off', value: '100' });
    // Fixed values, set as properties: SAFE_ATTR does not list min, max, step or inputmode.
    points.min = '0';
    points.max = '100000';
    points.step = '1';
    points.inputMode = 'numeric';
    const err = h('p', { class: 'form-error', role: 'alert' });
    const pending = showDialog({
      title: 'New CTF challenge',
      sensitive: true,
      initialFocus: '#ctf-event',
      body: [
        h('label', { class: 'field' }, h('span', null, 'Event (folder path)'), event),
        choices,
        h('label', { class: 'field' }, h('span', null, 'Challenge name'), name),
        h('label', { class: 'field' }, h('span', null, 'Category'), category),
        h('label', { class: 'field' }, h('span', null, 'Points'), points),
        err,
      ],
      actions: [{ label: 'Cancel', value: null }, { label: 'Create challenge', submit: true, className: 'btn-primary' }],
      onSubmit: () => {
        const folder = folders.cleanPath(event.value);
        if (!folder) { err.textContent = FOLDER_PATH_MSG; event.focus(); return undefined; }
        const cap = folders.canAddFolder(S.notes, folder);
        if (!cap.ok) { err.textContent = folderReasonMsg(cap.reason); event.focus(); return undefined; }
        const title = name.value.trim();
        if (!title) { err.textContent = 'Enter a challenge name.'; name.focus(); return undefined; }
        const raw = points.value.trim();
        const pts = /^\d{1,6}$/.test(raw) ? Number(raw) : NaN;
        if (!(pts >= 0 && pts <= 100000)) { err.textContent = 'Enter the points as a whole number from 0 to 100000.'; points.focus(); return undefined; }
        const cat = ctf.CATEGORIES.includes(category.value) ? category.value : 'misc';
        return { folder, title, cat, pts };
      },
    });
    // The page checks the numbers itself and shows its own messages; the browser's built-in bubble would replace them.
    if (points.form) points.form.noValidate = true;
    const res = await pending;
    if (!res || appLocked()) return;
    if (!folders.canAddFolder(S.notes, res.folder).ok) { toast(FOLDER_LIMIT_MSG, 'error'); return; }
    S.tag = null; // clear any active tag filter so the new challenge folder appears in the tree
    const created = addNote(ctf.challengeTemplate({ name: res.title, event: res.folder, category: res.cat, points: res.pts }), undefined, res.folder);
    if (created) toast(`Challenge note created in ${res.folder}.`);
  }

  // Build CTF report from this folder --------------------------------------

  function buildReportCommand() {
    const open = active();
    if (!open || !open.folder) return;
    const folder = open.folder;
    // An encrypted note, locked or not, is passed as a bare marker: its title, text and language are never read.
    const inFolder = sortedNotes().filter((n) => folders.matchesFolder(n.folder, folder, true));
    // The images the copied text shows come along, from the plain notes only (an encrypted note is never read
    // here), each from the note whose text mentions it (reportPlan).
    const plan = reportPlan(inFolder.filter((n) => !n.cipher));
    const notes = inFolder.map((n) => (n.cipher
      ? { encrypted: true }
      : { title: titleOf(n), body: plan.body(n), lang: n.lang || '', encrypted: false }));
    const rep = ctf.buildReport({ folder, notes, now: new Date() });
    const picks = reportImages(rep.body, plan);
    const created = addNote(withImagesLeftOut(rep.body, picks.left, 'en'), undefined, folder, '', picks.kept.map(copyImageEntry));
    if (!created) return;
    const left = rep.leftOut.length;
    toast(`Report created with ${plural(rep.included, 'note')}.`
      + (rep.skippedEncrypted > 0 ? ` ${rep.skippedEncrypted} encrypted note${rep.skippedEncrypted === 1 ? ' was' : 's were'} left out.` : '')
      + (left > 0 ? ` ${left} note${left === 1 ? '' : 's'} did not fit.` : '')
      + (picks.left > 0 ? ` ${plural(picks.left, 'image')} did not fit.` : ''));
  }

  // Build pentest report from this folder… ---------------------------------

  const PENTEST_LOCKED_MSG = 'Some notes locked while you were typing. Unlock them and build the report again.';
  const PENTEST_CHANGED_MSG = 'The notes changed while the dialog was open. Nothing was created. Build the report again.';

  /**
   * The Markdown notes of a folder (and optionally its subfolders), in list order, as pentest.buildReport takes them.
   * A locked encrypted note is a bare marker: its title and text are never read. Script notes are not sources.
   */
  function pentestSources(folder, plan = null, includeSubfolders = true) {
    return sortedNotes().filter((n) => folders.matchesFolder(n.folder, folder, includeSubfolders) && !isScript(n)).map((n) => {
      if (isLocked(n)) return { locked: true };
      const body = plan ? plan.body(n) : bodyOf(n); // with a plan: the text with the image ids the report uses
      if (typeof body !== 'string') return { locked: true }; // unlocked but without its text: treated as locked
      return { body, encrypted: !!n.cipher };
    });
  }

  /** Numbers only: the report text built for counting never leaves this function. */
  function pentestCounts(folder, lang, includeSubfolders = true) {
    const rep = pentest.buildReport({ details: { engagement: 'Preview' }, lang, now: new Date(), notes: pentestSources(folder, null, includeSubfolders) });
    return { findings: rep.findings, notes: rep.notes, locked: rep.skippedLocked, leftOut: rep.leftOut, notRead: rep.notRead, fromEncrypted: rep.fromEncrypted, failed: !!rep.error };
  }

  /** The report builder refused: its message is fixed text of the module and never holds note text or details. */
  const pentestFailedMsg = (rep) => `The report was not created. ${rep.error}`;

  function pentestToast(rep, encrypted, imagesLeft = 0) {
    toast(`Report created with ${plural(rep.findings, 'finding')}.`
      + (encrypted ? ' Only the encrypted copy is saved.' : '')
      + (imagesLeft > 0 ? ` ${plural(imagesLeft, 'image')} did not fit.` : '')
      + (rep.skippedLocked > 0 ? ` ${rep.skippedLocked} locked note${rep.skippedLocked === 1 ? ' was' : 's were'} left out.` : '')
      + (rep.leftOut > 0 ? ` ${rep.leftOut} finding${rep.leftOut === 1 ? '' : 's'} did not fit.` : '')
      + (rep.notRead > 0 ? ` ${rep.notRead} note${rep.notRead === 1 ? ' was' : 's were'} not read: the folder holds too much text for one report.` : ''));
  }

  async function pentestReportDialog() {
    const open = active();
    if (!open || !open.folder) return;
    const folder = open.folder;
    if (S.notes.length >= store.LIMITS.notes) {
      toast(`You have reached ${store.LIMITS.notes} notes. Delete some to make room.`, 'error');
      return;
    }
    // Ids and folders only: the encrypted notes of the folder and its subfolders that are unlocked now.
    const watched = S.notes
      .filter((n) => folders.matchesFolder(n.folder, folder, true) && !isScript(n) && n.cipher && !isLocked(n))
      .map((n) => ({ id: n.id, folder: n.folder }));
    const lockedSince = (inc = true) => watched.some((w) => folders.matchesFolder(w.folder, folder, inc) && isLocked(noteById(w.id)));
    const startLang = pentest.LANGS.includes(S.settings.reportLanguage) ? S.settings.reportLanguage : 'en';
    let counts = pentestCounts(folder, startLang, true);
    let forced = counts.fromEncrypted;

    const infoText = (c) => {
      let s;
      if (c.failed) s = 'The findings could not be counted.';
      else if (!c.findings) s = 'No findings in this folder. Write one with /finding in a Markdown note first.';
      else s = `${plural(c.findings, 'finding')} in ${plural(c.notes, 'note')}.`;
      if (c.locked > 0) s += ` ${plural(c.locked, 'locked note')} will be left out.`;
      if (c.leftOut > 0) s += ` ${plural(c.leftOut, 'finding')} will not fit in the report.`;
      if (c.notRead > 0) s += ` ${plural(c.notRead, 'note')} will not be read: the folder holds too much text for one report.`;
      return s;
    };

    const suggestedEngagement = folder.length <= pentest.LIMITS.text ? folder : folders.leafName(folder);
    const client = h('input', { type: 'text', id: 'pt-client', maxlength: pentest.LIMITS.text, autocomplete: 'off' });
    const engagement = h('input', { type: 'text', id: 'pt-engagement', maxlength: pentest.LIMITS.text, autocomplete: 'off', value: suggestedEngagement });
    const tester = h('input', { type: 'text', id: 'pt-tester', maxlength: pentest.LIMITS.text, autocomplete: 'off' });
    const from = h('input', { type: 'date', id: 'pt-from', autocomplete: 'off' });
    const to = h('input', { type: 'date', id: 'pt-to', autocomplete: 'off' });
    const scope = h('textarea', { id: 'pt-scope', maxlength: pentest.LIMITS.scope, autocomplete: 'off' });
    const lang = h('select', { id: 'pt-lang' }, [['en', 'English'], ['it', 'Italian']].map(([value, label]) => h('option', { value }, label)));
    lang.value = startLang;
    const includeSubs = h('input', { type: 'checkbox', id: 'pt-subfolders', checked: true });
    const encrypt = h('input', { type: 'checkbox', id: 'pt-encrypt', checked: forced, disabled: forced });
    const encryptText = h('span', null, forced
      ? 'Encrypt the report (always on: it holds findings from encrypted notes)'
      : 'Encrypt the report');
    const infoEl = h('p', { role: 'status' }, infoText(counts));
    const err = h('p', { class: 'form-error', role: 'alert' });
    const labels = {
      client: h('label', { class: 'field' }, h('span', null, 'Client (optional)'), client),
      engagement: h('label', { class: 'field' }, h('span', null, 'Engagement'), engagement),
      tester: h('label', { class: 'field' }, h('span', null, 'Tester (optional)'), tester),
      from: h('label', { class: 'field' }, h('span', null, 'Test dates, from (optional)'), from),
      to: h('label', { class: 'field' }, h('span', null, 'Test dates, to (optional)'), to),
      scope: h('label', { class: 'field' }, h('span', null, 'Scope (optional)'), scope),
      lang: h('label', { class: 'field' }, h('span', null, 'Language of the report'), lang),
    };
    const inputs = { client, engagement, tester, from, to, scope, lang };
    // The message goes right under the field it is about.
    const refuse = (field, message) => {
      const name = Object.prototype.hasOwnProperty.call(labels, field) ? field : 'engagement';
      labels[name].after(err);
      err.textContent = message;
      inputs[name].focus();
      return undefined;
    };

    let userEncrypt = false;
    encrypt.addEventListener('change', () => { if (!forced) userEncrypt = encrypt.checked === true; });
    const refreshScope = () => {
      counts = pentestCounts(folder, lang.value, includeSubs.checked === true);
      forced = counts.fromEncrypted;
      infoEl.textContent = infoText(counts);
      encrypt.disabled = forced;
      encrypt.checked = forced || userEncrypt;
      encryptText.textContent = forced
        ? 'Encrypt the report (always on: it holds findings from encrypted notes)'
        : 'Encrypt the report';
      const create = engagement.form ? engagement.form.querySelector('button[type="submit"]') : null;
      if (create) create.disabled = !counts.findings;
      if (counts.findings && err.textContent === 'There are no findings to put in a report.') err.textContent = '';
    };
    includeSubs.addEventListener('change', refreshScope);

    const pending = showDialog({
      title: 'Build pentest report',
      sensitive: true, // it counts findings of unlocked encrypted notes and holds client details: any lock closes and empties it
      initialFocus: '#pt-client',
      body: [
        infoEl,
        h('label', { class: 'check' }, includeSubs, 'Include subfolders'),
        labels.client, labels.engagement, labels.tester, labels.from, labels.to, labels.scope, labels.lang,
        h('label', { class: 'check' }, encrypt, encryptText),
        err,
      ],
      actions: [{ label: 'Cancel', value: null }, { label: 'Create report', submit: true, className: 'btn-primary' }],
      onSubmit: () => {
        if (!counts.findings) return refuse('engagement', 'There are no findings to put in a report.');
        for (const name of ['from', 'to']) { // a half-typed date reads as empty: refuse it instead of dropping it
          if (inputs[name].validity && inputs[name].validity.badInput) return refuse(name, 'Enter a real date, or clear the field.');
        }
        const res = pentest.validateDetails({
          client: client.value, engagement: engagement.value, tester: tester.value,
          from: from.value, to: to.value, scope: scope.value, lang: lang.value,
        });
        if (!res.ok) return refuse(res.field, res.message);
        return { details: res.details, encrypt: forced || encrypt.checked === true, includeSubfolders: includeSubs.checked === true };
      },
    });
    // The page checks the fields itself and shows its own messages; the browser's built-in bubble would replace them.
    if (engagement.form) {
      engagement.form.noValidate = true;
      const create = engagement.form.querySelector('button[type="submit"]');
      if (create && !counts.findings) create.disabled = true;
    }
    const res = await pending;
    if (!res) {
      if (lockedSince(includeSubs.checked === true)) toast(PENTEST_LOCKED_MSG, 'error');
      return;
    }
    if (lockedSince(res.includeSubfolders)) { toast(PENTEST_LOCKED_MSG, 'error'); return; }
    // Only the language is remembered. Client, tester and scope stay in local variables until they are in the report.
    if (S.settings.reportLanguage !== res.details.lang) {
      S.settings.reportLanguage = res.details.lang;
      saveSettings();
    }
    const build = (plan) => pentest.buildReport({ details: res.details, lang: res.details.lang, now: new Date(), notes: pentestSources(folder, plan, res.includeSubfolders) });
    const folderNotes = () => S.notes.filter((n) => folders.matchesFolder(n.folder, folder, res.includeSubfolders) && !isScript(n));

    if (!res.encrypt) {
      // A plain report takes images from plain notes only: nothing of an encrypted note reaches it, text or picture.
      const plan = reportPlan(folderNotes().filter((n) => !n.cipher));
      const rep = build(plan);
      // Text from an encrypted note must never reach a plain note: if the notes changed that way, stop.
      if (rep.error) { toast(pentestFailedMsg(rep), 'error'); return; }
      if (rep.fromEncrypted || !rep.findings) { toast(PENTEST_CHANGED_MSG, 'error'); return; }
      const picks = reportImages(rep.body, plan);
      const body = withImagesLeftOut(rep.body, picks.left, res.details.lang);
      if (addNote(body, undefined, folder, '', picks.kept.map(copyImageEntry))) pentestToast(rep, false, picks.left);
      return;
    }

    // Encrypted: the text is built when the passphrase is submitted and exists only in local variables until it is sealed.
    let sealed = null;
    let made = null; // numbers for the message
    let stale = false;
    let changed = false;
    let failed = ''; // a fixed message from the report builder
    let over = false; // the dialog has gone: a seal that is still running must leave nothing behind
    let picks = { kept: [], left: 0 }; // the images the report shows, in local variables until they are sealed
    const ok = await sealWithNewPassphrase({
      title: 'Encrypt the pentest report',
      intro: 'The report is encrypted before it is saved. A forgotten passphrase cannot be recovered.',
      submitLabel: 'Create report',
      failureText: 'The report was not created.',
      idPrefix: 'ptrep',
      sensitive: true, // any lock closes it: the notes it would read are locking
      plain: () => {
        if (over) return null;
        if (lockedSince(res.includeSubfolders)) { stale = true; return null; }
        // The report is encrypted, so it may take images from the unlocked encrypted notes as well as the plain ones.
        const plan = reportPlan(folderNotes().filter((n) => !isLocked(n)));
        const rep = build(plan);
        if (rep.error) { failed = pentestFailedMsg(rep); return null; }
        if (!rep.findings) { changed = true; return null; }
        made = { findings: rep.findings, skippedLocked: rep.skippedLocked, leftOut: rep.leftOut, notRead: rep.notRead };
        picks = reportImages(rep.body, plan);
        return withImagesLeftOut(rep.body, picks.left, res.details.lang);
      },
      extra: (keyInfo) => (over ? [] : sealImages(keyInfo, picks.kept)), // under the report's own key; a failure creates nothing
      commit: (keyInfo, cipher, plain, pics) => {
        if (!over) sealed = { keyInfo, cipher, plain, images: pics, imagePlain: picks.kept.map(copyImageEntry) };
      },
    });
    over = true;
    const imagesLeft = picks.left;
    picks = { kept: [], left: 0 };
    if (stale || (!ok && lockedSince(res.includeSubfolders))) { sealed = null; toast(PENTEST_LOCKED_MSG, 'error'); return; }
    if (failed) { toast(failed, 'error'); return; }
    if (changed) { toast(PENTEST_CHANGED_MSG, 'error'); return; }
    if (!ok || !sealed || !made) { sealed = null; return; }
    if (addSealedNote(sealed, folder)) pentestToast(made, true, imagesLeft);
  }

  // Secret scanner -------------------------------------------------------

  let secretTimer = 0;
  function scheduleSecretScan() {
    clearTimeout(secretTimer);
    secretTimer = setTimeout(runSecretScan, 700);
  }

  const findingSignature = (findings) => findings.map((f) => `${f.id}:${f.value}`).join('\u0000');

  /** Warn when a plain-text note looks like it holds credentials. */
  function runSecretScan() {
    clearTimeout(secretTimer);
    const note = active();
    if (!isEditable(note) || note.cipher) {
      S.secretFindings = [];
      els.secretAlert.hidden = true;
      return;
    }
    const findings = secops.scanSecrets(els.editor.value);
    S.secretFindings = findings;
    if (!findings.length || S.secretIgnored.get(note.id) === findingSignature(findings)) {
      els.secretAlert.hidden = true;
      return;
    }
    const kinds = [...new Set(findings.map((f) => f.label))];
    const msg = `This note is saved as plain text and seems to contain ${findings.length === 1 ? 'a secret' : `${findings.length} secrets`}: `
      + `${kinds.slice(0, 3).join(', ')}${kinds.length > 3 ? `, and ${kinds.length - 3} more kinds` : ''}.`;
    if (els.secretAlertText.textContent !== msg) els.secretAlertText.textContent = msg;
    els.secretAlert.hidden = false;
  }

  function ignoreSecrets() {
    const note = active();
    if (!note) return;
    S.secretIgnored.set(note.id, findingSignature(S.secretFindings));
    els.secretAlert.hidden = true;
    toast('Warning hidden for now. It comes back if new secrets appear in this note.');
  }

  async function maskSecretsActive() {
    const note = active();
    if (!isEditable(note)) return;
    const value = els.editor.value;
    const findings = secops.scanSecrets(value);
    if (!findings.length) { toast('No likely secrets found in this note.'); return; }
    const ok = await confirmDialog(
      `Mask ${plural(findings.length, 'secret')}?`,
      'Each one is replaced with a [REDACTED] marker, and the same values are removed from this note’s version history. Rotate the real credentials as well: copies saved before now, such as exported backups, still contain them.',
      'Mask secrets',
      true,
    );
    if (!ok) return;
    if (active() !== note || !isEditable(note) || els.editor.value !== value) { toast('The note changed while the dialog was open. Run the scan again.', 'error'); return; }
    const masked = secops.maskSecrets(value, findings);
    const values = findings.map((f) => f.value);
    // Update the stored copy first, so no history snapshot of the unmasked text is taken.
    if (note.cipher) {
      S.plain.set(note.id, masked);
    } else {
      note.body = masked;
      note.history = note.history.map((snap) => ({ t: snap.t, body: secops.scrubValues(snap.body, values) }));
    }
    replaceRange(0, value.length, masked, 0);
    persistNow();
    runSecretScan();
    toast(`Masked ${plural(findings.length, 'secret')}. Remember to rotate them.`);
  }

  async function showSecretFindings() {
    const note = active();
    if (!isEditable(note)) return;
    const findings = secops.scanSecrets(els.editor.value);
    if (!findings.length) { toast('No likely secrets found in this note.'); return; }
    const encrypted = !!note.cipher;
    const list = h('ul', { class: 'finding-list' }, findings.map((f) => {
      const b = h('button', { type: 'button', title: 'Select it in the editor' },
        h('span', { class: 'line' }, `Ln ${f.line}`),
        h('span', { class: 'kind' }, f.label),
        h('span', { class: 'masked' }, f.preview));
      b.addEventListener('click', () => {
        if (finishCurrentDialog) finishCurrentDialog(null);
        selectRange(f.start, f.end);
      });
      return h('li', null, b);
    }));
    const res = await showDialog({
      title: `${plural(findings.length, 'likely secret')} in this note`,
      className: 'wide',
      body: [
        h('p', null, encrypted
          ? 'This note is encrypted, so these values are only stored as ciphertext.'
          : `This note is saved as plain text ${platform.isDesktop ? 'in the data folder' : 'in browser storage'}. Encrypt it, or mask the values and rotate the real credentials.`),
        list,
        h('p', null, 'Detection is pattern-based: it can miss secrets and flag harmless text. Values are masked here and never logged.'),
      ],
      actions: [
        { label: 'Close', value: null },
        { label: 'Mask all', value: 'mask', className: 'btn-danger' },
        ...(encrypted ? [] : [{ label: 'Encrypt note', value: 'encrypt', className: 'btn-primary' }]),
      ],
    });
    if (res === 'mask') maskSecretsActive();
    else if (res === 'encrypt') encryptActive();
  }

  // Hashes ---------------------------------------------------------------

  const MAX_HASH_FILE = 256 * 1024 * 1024;

  function showHashDialog(title, detail, hashes) {
    showDialog({
      title,
      className: 'wide',
      body: [
        h('p', null, `${detail} SHA-1 is only for matching existing indicators. MD5 is not offered because browsers do not provide it, and this app does not ship its own hash code.`),
        h('div', { class: 'result-list' }, Object.entries(hashes).map(([k, v]) => copyRow(k, v))),
      ],
      actions: [{ label: 'Close', value: null, className: 'btn-primary' }],
    });
  }

  async function hashSelection() {
    const { text, whole } = scopeText();
    if (!text) { toast('There is nothing to hash yet.'); return; }
    let hashes;
    try {
      hashes = await secops.hashText(text);
    } catch (err) {
      if (!(err instanceof secops.SecOpsError)) throw err;
      toast(err.message, 'error');
      return;
    }
    showHashDialog(`Hashes of ${whole ? 'the whole note' : 'the selection'}`, `Input: ${new TextEncoder().encode(text).length.toLocaleString()} bytes of UTF-8 text.`, hashes);
  }

  async function hashFile(file) {
    if (!file) return;
    if (appLocked()) return;
    const gen = M.gen;
    if (file.size > MAX_HASH_FILE) { toast('That file is larger than 256 MB, the limit for hashing in the browser.', 'error'); return; }
    toast(`Hashing ${file.name}…`);
    let hashes;
    try {
      hashes = await secops.hashBytes(await file.arrayBuffer());
    } catch (err) {
      if (err instanceof secops.SecOpsError) toast(err.message, 'error');
      else { console.error('hash failed', errName(err)); toast('That file could not be read.', 'error'); }
      return;
    }
    if (gen !== M.gen || appLocked()) return;
    showHashDialog(`Hashes of ${file.name}`, `Input: ${file.size.toLocaleString()} bytes. The file was only read, never opened or run, and nothing was uploaded.`, hashes);
  }

  // ------------------------------------------------------------- hex view
  // A read-only look at any file: its bytes as hex, the strings in them and the type from the first bytes. The size
  // is checked before the file is read, and the bytes live in one object of the open dialog: they are dropped when
  // the dialog closes (it is sensitive, so any lock closes it) and when another file is chosen. Nothing of the file
  // is stored or logged. It reaches the page only as hex digits and printable ASCII (0x20 to 0x7E) in text nodes,
  // and its name as text: no element is ever given the file, its bytes or an address made from them.

  const HX = window.NP.hexview;
  const HEX_STRING_ROWS = 200; // strings drawn at a time; "Show more" adds as many
  const HEX_LIMIT_TEXT = `${HX.LIMITS.fileBytes / (1024 * 1024)} MB`;
  let hexDrop = null;          // while the hex dialog is open: takes a dropped file, so that it is not imported as a note

  async function hexViewDialog() {
    if (appLocked()) return;
    const gen = M.gen;
    let closed = false;
    let loadSeq = 0;
    let noteText = null; // the text of "Open strings as a note", handed over when the dialog closes
    // Everything that comes from the file. drop() lets go of all of it.
    // `mark` ({ from, to }, file offsets) stays while the pages are turned, so a match that crosses a page boundary
    // is marked on both pages. `findAt` is the last match; `anchor` is where the next search starts when there is none.
    const st = { bytes: null, name: '', sha: '', page: 0, rows: [], mark: null, findAt: null, anchor: null, strings: [], total: 0, listed: [], shown: 0, selected: null };
    let noteWarned = false; // "notes are not being saved" was said once for Open strings as a note

    const btn = (label, onClick, cls = 'chip') => {
      const b = h('button', { type: 'button', class: cls }, label);
      b.addEventListener('click', onClick);
      return b;
    };
    const field = (label, control) => h('label', { class: 'field' }, h('span', null, label), control);
    const textInput = (attrs) => {
      const el = h('input', { type: 'text', autocomplete: 'off', ...attrs });
      el.spellcheck = false; // a fixed constant, set as a property: the attribute is not in the h() allow-list
      return el;
    };
    const onEnter = (el, fn) => el.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      e.preventDefault(); // Enter never submits the dialog
      fn(e);
    });

    // -- the file ---------------------------------------------------------
    const input = h('input', { type: 'file', hidden: true, tabindex: '-1', 'aria-hidden': 'true' }); // any file: no accept list
    const choose = btn('Choose a file…', () => input.click(), 'btn');
    choose.id = 'hex-choose';
    const dropBox = h('div', { class: 'hex-drop' }, choose, input,
      h('span', { class: 'muted' }, `or drop a file here. Up to ${HEX_LIMIT_TEXT}. The file is only read: it is never stored, run or shown as anything but bytes.`));
    const status = h('p', { class: 'ctf-status', role: 'status' });
    const nameEl = h('dd');
    const sizeEl = h('dd');
    const typeEl = h('dd');
    const shaEl = h('code', { class: 'hex-sha' });
    const shaCopy = btn('Copy', () => { if (st.sha) copyText(st.sha, NOT_FROM_NOTE); });
    const info = h('dl', { class: 'hex-info', hidden: true },
      h('dt', null, 'File'), nameEl, h('dt', null, 'Size'), sizeEl, h('dt', null, 'Type'), typeEl,
      h('dt', null, 'SHA-256'), h('dd', null, shaEl, shaCopy));

    // -- hex --------------------------------------------------------------
    const grid = h('div', { class: 'hex-grid', tabindex: '0', role: 'group', 'aria-label': 'Bytes of the file: offset, hex and text' });
    const pos = h('span', { class: 'hex-pos' });
    const first = btn('First', () => turnTo(0));
    const prev = btn('Previous', () => turnTo(Math.max(0, st.page - HX.LIMITS.pageBytes)));
    const next = btn('Next', () => turnTo(st.page + HX.LIMITS.pageBytes));
    const last = btn('Last', () => turnTo(HX.lastPageStart(size())));
    const offInput = textInput({ id: 'hex-offset', maxlength: HX.LIMITS.offsetChars, placeholder: '4096 or 0x1000' });
    const modeSel = h('select', { id: 'hex-mode', 'aria-label': 'Find as' }, h('option', { value: 'text' }, 'Text'), h('option', { value: 'hex' }, 'Hex bytes'));
    const patInput = textInput({ id: 'hex-pattern', maxlength: HX.LIMITS.patternChars, placeholder: 'flag{ or de ad be ef' });
    const hexErr = h('p', { class: 'form-error', role: 'alert' });
    const hexPanel = h('div', { class: 'hex-panel' },
      h('div', { class: 'hex-tools' }, first, prev, next, last, pos, btn('Copy page', () => { if (st.rows.length) copyText(HX.dumpText(st.rows), NOT_FROM_NOTE); })),
      h('div', { class: 'hex-tools' },
        field('Go to offset', offInput), btn('Go', () => goTo()),
        field('Find', patInput), modeSel, btn('Find next', () => find(1)), btn('Find previous', () => find(-1))),
      hexErr, grid);

    // -- strings ------------------------------------------------------------
    const minInput = textInput({ id: 'hex-minlen', maxlength: 2, value: String(HX.LIMITS.minLengthDefault) });
    const utf16 = h('input', { type: 'checkbox', id: 'hex-utf16' });
    const filterInput = textInput({ id: 'hex-filter', maxlength: HX.LIMITS.filterChars, placeholder: 'Filter' });
    const strErr = h('p', { class: 'form-error', role: 'alert' });
    const strStatus = h('p', { class: 'ctf-status', role: 'status' });
    const selLabel = h('span', { class: 'hex-pos' });
    const copySel = btn('Copy selected string', () => { if (st.selected) copyText(st.selected.text, NOT_FROM_NOTE); });
    const asNote = btn('Open strings as a note', () => openAsNote());
    const flagsBtn = btn('Flags', () => showFlags());
    const flagsBox = h('div', { class: 'result-list ctf-results hex-flags' });
    const list = h('div', { class: 'hex-strings' });
    const moreBtn = btn('Show more', () => drawStrings());
    const strPanel = h('div', { class: 'hex-panel', hidden: true },
      h('div', { class: 'hex-tools' },
        field(`Shortest string (${HX.LIMITS.minLengthMin} to ${HX.LIMITS.minLengthMax})`, minInput),
        h('label', { class: 'check', for: 'hex-utf16' }, utf16, 'Also UTF-16LE'),
        btn('List strings', () => listStrings()),
        field('Filter', filterInput)),
      h('div', { class: 'hex-tools' }, flagsBtn, copySel, selLabel, asNote),
      strErr, strStatus, flagsBox, list, moreBtn);

    const tabHex = btn('Hex', () => showTab('hex'));
    const tabStr = btn('Strings', () => showTab('strings'));
    const tabs = h('div', { class: 'hex-tabs', role: 'group', 'aria-label': 'View', hidden: true }, tabHex, tabStr);
    const view = h('div', { class: 'hex-view', hidden: true }, hexPanel, strPanel);

    const size = () => (st.bytes ? st.bytes.length : 0);

    /** Lets go of the file: its bytes, everything worked out from them, and every node that shows them. */
    function drop() {
      st.bytes = null;
      st.name = '';
      st.sha = '';
      st.page = 0;
      st.rows = [];
      st.mark = null;
      st.findAt = null;
      st.anchor = null;
      st.strings = [];
      st.total = 0;
      st.listed = [];
      st.shown = 0;
      st.selected = null;
      noteText = null;
      for (const el of [grid, list, flagsBox]) el.replaceChildren();
      for (const el of [nameEl, sizeEl, typeEl, shaEl, pos, selLabel, hexErr, strErr, strStatus]) el.textContent = '';
      for (const el of [offInput, patInput, filterInput]) el.value = '';
      info.hidden = true;
      tabs.hidden = true;
      view.hidden = true;
    }

    function showTab(which) {
      const strings = which === 'strings';
      hexPanel.hidden = strings;
      strPanel.hidden = !strings;
      tabHex.setAttribute('aria-pressed', String(!strings));
      tabStr.setAttribute('aria-pressed', String(strings));
      if (strings && st.bytes && !st.strings.length && !strStatus.textContent) listStrings();
    }

    /** `said` is shown in the status line once the file is on screen (several files were dropped). */
    async function load(file, said = '') {
      if (closed || appLocked() || !file) return;
      const seq = ++loadSeq;
      drop(); // another file was chosen: the bytes of the one before go first
      // The size is checked before a single byte is read.
      if (typeof file.size !== 'number' || !(file.size <= HX.LIMITS.fileBytes)) {
        status.textContent = `That file is larger than ${HEX_LIMIT_TEXT}, the limit for the hex view, so it was not read.`;
        return;
      }
      status.textContent = 'Reading…';
      let bytes = null;
      try {
        const buf = await file.arrayBuffer();
        if (closed || seq !== loadSeq) return;
        // Checked again on what was actually read: a file can grow between the two.
        if (buf.byteLength > HX.LIMITS.fileBytes) {
          status.textContent = `That file is larger than ${HEX_LIMIT_TEXT}, the limit for the hex view.`;
          return;
        }
        bytes = new Uint8Array(buf);
      } catch (err) {
        console.error('hex view read failed', errName(err)); // the kind of error only: never the name or the bytes
        if (!closed && seq === loadSeq) status.textContent = 'That could not be read. If it is a folder, drop one file instead.';
        return;
      }
      let sha = '';
      try {
        sha = (await secops.hashBytes(bytes))['SHA-256'] || ''; // the Web Crypto path of "Hash a file"
      } catch (err) {
        if (!(err instanceof secops.SecOpsError)) console.error('hex view hash failed', errName(err));
      }
      // The dialog closed (a lock closes it) or another file was chosen while this one was read: it is not kept.
      if (closed || seq !== loadSeq || gen !== M.gen || appLocked()) return;
      st.bytes = bytes;
      // The name as it may be shown: printable ASCII only, anything else written as \uXXXX, at most 200 characters.
      st.name = HX.displayName(typeof file.name === 'string' ? file.name : '');
      st.sha = sha;
      nameEl.textContent = st.name; // as text
      sizeEl.textContent = HX.formatSize(bytes.length);
      typeEl.textContent = `${HX.detectType(bytes).name} (from the first bytes; the extension is not trusted)`;
      shaEl.textContent = sha || 'not available in this browser context';
      shaCopy.hidden = !sha;
      status.textContent = said;
      info.hidden = false;
      tabs.hidden = false;
      view.hidden = false;
      showTab('hex');
      showPage(0);
    }

    /** A page button: the mark stays (it may go on over the page boundary), and the next search starts from the page on screen. */
    function turnTo(offset) {
      st.findAt = null;
      st.anchor = null;
      showPage(offset);
    }

    /** Draws the page that holds `offset`: at most 256 rows are in the page at any time. `mark` replaces the mark; without it the mark stays. */
    function showPage(offset, mark = st.mark) {
      if (!st.bytes) return;
      hexErr.textContent = '';
      st.page = Math.min(HX.pageStart(offset), HX.lastPageStart(size()));
      st.mark = mark;
      st.rows = HX.formatRows(st.bytes, st.page, HX.LIMITS.pageRows);
      let marked = null;
      grid.replaceChildren(...st.rows.map((row) => {
        const p = mark ? HX.rowParts(row, mark.from, mark.to) : HX.rowParts(row);
        const el = h('div', { class: 'hex-row' },
          h('span', { class: 'hex-off' }, row.addr),
          h('span', { class: 'hex-bytes' }, p.hex[0], p.hex[1] ? h('mark', null, p.hex[1]) : null, p.hex[2]),
          h('span', { class: 'hex-ascii' }, p.ascii[0], p.ascii[1] ? h('mark', null, p.ascii[1]) : null, p.ascii[2]));
        if (p.hex[1] && !marked) marked = el;
        return el;
      }));
      if (!st.rows.length) grid.replaceChildren(h('p', { class: 'muted' }, 'The file is empty.'));
      if (marked) marked.scrollIntoView({ block: 'nearest' });
      else grid.scrollTop = 0;
      const total = size();
      const end = Math.min(total, st.page + HX.LIMITS.pageBytes);
      const pages = Math.max(1, Math.ceil(total / HX.LIMITS.pageBytes));
      pos.textContent = total
        ? `0x${HX.hexAddr(st.page)} to 0x${HX.hexAddr(end - 1)} of ${total.toLocaleString('en-US')} bytes, page ${st.page / HX.LIMITS.pageBytes + 1} of ${pages}`
        : '';
      first.disabled = st.page === 0;
      prev.disabled = st.page === 0;
      next.disabled = end >= total;
      last.disabled = end >= total;
    }

    function goTo() {
      if (!st.bytes) return;
      const r = HX.parseOffset(offInput.value, size());
      if (!r.ok) { hexErr.textContent = r.error; return; }
      showPage(r.value, { from: r.value, to: r.value + 1 });
      st.findAt = null;
      st.anchor = r.value;
    }

    function find(direction) {
      if (!st.bytes) return;
      const mode = modeSel.value === 'hex' ? 'hex' : 'text'; // allow-list: the value comes from the page
      const r = HX.parsePattern(patInput.value, mode);
      if (!r.ok) { hexErr.textContent = r.error; return; }
      let from;
      if (st.findAt !== null) from = st.findAt + direction; // the next one, also when it overlaps the last one
      else if (st.anchor !== null) from = st.anchor;         // after Go to offset or a click on a string
      else from = direction === 1 ? st.page : Math.min(size(), st.page + HX.LIMITS.pageBytes) - 1;
      const at = HX.findBytes(st.bytes, r.value, from, direction); // one bounded pass over the bytes
      if (at < 0) {
        hexErr.textContent = direction === 1 ? 'No match from here to the end of the file.' : 'No match from here back to the start of the file.';
        return;
      }
      showPage(at, { from: at, to: at + r.value.length });
      st.findAt = at;
      // A match that goes on over the end of the page is marked there too: say so, since only its start is on screen.
      if (at + r.value.length > st.page + HX.LIMITS.pageBytes) hexErr.textContent = 'This match goes on at the top of the next page, where it is marked too.';
    }

    function listStrings() {
      if (!st.bytes) return;
      strErr.textContent = '';
      const min = HX.parseMinLength(minInput.value);
      if (!min.ok) { strErr.textContent = min.error; return; }
      const res = HX.extractStrings(st.bytes, { minLength: min.value, utf16: utf16.checked === true });
      st.strings = res.strings;
      st.total = res.total;
      flagsBox.replaceChildren();
      applyFilter();
    }

    function applyFilter() {
      strErr.textContent = '';
      const f = HX.parseFilter(filterInput.value);
      if (!f.ok) { strErr.textContent = f.error; return; }
      st.listed = HX.filterStrings(st.strings, f.value);
      st.shown = 0;
      st.selected = null;
      selLabel.textContent = '';
      copySel.disabled = true;
      list.replaceChildren();
      drawStrings();
      const said = [];
      if (!st.strings.length) said.push('No strings of that length in this file.');
      else if (st.listed.length === st.strings.length) said.push(`${plural(st.strings.length, 'string')}.`);
      else said.push(`${st.listed.length.toLocaleString('en-US')} of ${plural(st.strings.length, 'string')} match the filter.`);
      if (st.total > st.strings.length) said.push(`The file has ${st.total.toLocaleString('en-US')}; only the first ${HX.LIMITS.strings.toLocaleString('en-US')} are listed.`);
      if (st.listed.length) {
        const fit = HX.stringsToText(st.listed, store.LIMITS.body, noteHeader());
        if (fit.omitted) said.push(`A note has room for ${fit.included.toLocaleString('en-US')} of them: ${fit.omitted.toLocaleString('en-US')} would be left out.`);
      }
      strStatus.textContent = said.join(' ');
      asNote.disabled = !st.listed.length;
      flagsBtn.disabled = !st.strings.length;
    }

    /** Adds the next rows of the list: the page never holds all 5,000 at once unless they were asked for. */
    function drawStrings() {
      const stop = Math.min(st.listed.length, st.shown + HEX_STRING_ROWS);
      const frag = document.createDocumentFragment();
      for (let i = st.shown; i < stop; i++) {
        const s = st.listed[i];
        frag.append(h('button', { type: 'button', class: 'hex-string', 'data-idx': i, title: 'Show these bytes in the hex view' },
          h('span', { class: 'hex-off' }, `0x${HX.hexAddr(s.offset)}`),
          h('span', { class: 'hex-str' }, s.text),
          s.kind === 'utf16' || s.cut ? h('span', { class: 'flag-via' }, [s.kind === 'utf16' ? 'UTF-16LE' : null, s.cut ? `first ${HX.LIMITS.stringChars} characters` : null].filter(Boolean).join(', ')) : null));
      }
      list.append(frag);
      st.shown = stop;
      moreBtn.hidden = st.shown >= st.listed.length;
      moreBtn.textContent = `Show more (${(st.listed.length - st.shown).toLocaleString('en-US')} left)`;
    }

    /** Selects a string and shows its bytes in the hex view. */
    function jumpTo(s) {
      if (!st.bytes || !s) return;
      st.selected = s;
      copySel.disabled = false;
      selLabel.textContent = `Selected: 0x${HX.hexAddr(s.offset)}`;
      for (const el of list.querySelectorAll('[aria-current="true"]')) el.removeAttribute('aria-current');
      const row = list.querySelector(`[data-idx="${st.listed.indexOf(s)}"]`); // an index the page made, never file text
      if (row) row.setAttribute('aria-current', 'true');
      showTab('hex');
      showPage(s.offset, { from: s.offset, to: s.offset + s.text.length * (s.kind === 'utf16' ? 2 : 1) });
      st.findAt = null;
      st.anchor = s.offset;
      grid.focus();
    }

    /** The CTF flag finder over the listed strings (one per line). A flag is shown only when it is plain ASCII. */
    function showFlags() {
      if (!st.strings.length) return;
      const flags = ctf.findFlags(st.strings.map((s) => s.text).join('\n'), S.settings.flagPrefixes);
      const rows = [];
      let hidden = 0;
      for (const f of flags) {
        const s = st.strings[f.line - 1];
        if (!s || !HX.isPrintable(f.flag)) { hidden++; continue; }
        rows.push(h('div', { class: 'flag-row' },
          h('code', { class: 'flag-code' }, f.flag),
          h('span', { class: 'flag-via' }, FLAG_VIA[f.via] || 'decoded'),
          btn(`0x${HX.hexAddr(s.offset)}`, () => jumpTo(s)),
          btn('Copy', () => copyText(f.flag, NOT_FROM_NOTE))));
      }
      const head = h('p', { class: 'ctf-status', role: 'status' }, rows.length ? `${plural(rows.length, 'flag')} found in the strings.` : NO_FLAGS);
      if (hidden) head.append(` ${plural(hidden, 'decoded flag')} with other than plain characters ${hidden === 1 ? 'is' : 'are'} not shown.`);
      flagsBox.replaceChildren(head, ...rows);
    }

    /** The name as the dialog shows it (HX.displayName: printable ASCII only), or "a file" for one without a name. */
    function noteHeader() {
      const name = HX.isPrintable(st.name) && st.name ? st.name : 'a file';
      return `Strings from ${name} (${HX.formatSize(size())}${st.sha ? `, SHA-256 ${st.sha}` : ''})\n`;
    }

    function openAsNote() {
      if (!st.listed.length) return;
      const out = HX.stringsToText(st.listed, store.LIMITS.body, noteHeader());
      if (!out.included) { strErr.textContent = 'These strings do not fit in one note.'; return; }
      // Everything that would stop the note is checked while the dialog, and the strings in it, are still here.
      if (appLocked() || gen !== M.gen) return;
      if (S.notes.length >= store.LIMITS.notes) {
        strErr.textContent = `You have reached ${store.LIMITS.notes} notes, so no note was made. The strings are still here: delete a note, then try again.`;
        return;
      }
      if (!S.storageOk && !noteWarned) {
        noteWarned = true;
        strErr.textContent = 'Notes are not being saved in this session: a note made now is lost when this window closes. Choose Open strings as a note again to make it anyway.';
        return;
      }
      noteText = out;
      if (finishCurrentDialog) finishCurrentDialog('note'); // the note is made once the dialog, and the file with it, is gone
    }

    input.addEventListener('change', () => {
      const file = input.files && input.files[0];
      input.value = '';
      load(file);
    });
    onEnter(offInput, () => goTo());
    onEnter(patInput, (e) => find(e.shiftKey ? -1 : 1));
    onEnter(minInput, () => listStrings());
    onEnter(filterInput, () => applyFilter());
    filterInput.addEventListener('input', () => applyFilter());
    list.addEventListener('click', (e) => {
      const row = e.target instanceof Element ? e.target.closest('button[data-idx]') : null;
      if (row) jumpTo(st.listed[Number(row.dataset.idx)]);
    });
    dropBox.addEventListener('dragover', () => dropBox.classList.add('over'));
    dropBox.addEventListener('dragleave', () => dropBox.classList.remove('over'));
    copySel.disabled = true;
    asNote.disabled = true;
    flagsBtn.disabled = true;
    moreBtn.hidden = true;

    /** A drop anywhere in the window while the dialog is open: one file is looked at, the first of several, and never a folder. */
    const takeDrop = (files, folder) => {
      dropBox.classList.remove('over');
      if (closed) return;
      const list = Array.isArray(files) ? files : [];
      if (folder === true) {
        ++loadSeq; // a read that is under way is for a file the user has just replaced
        drop();
        status.textContent = 'That is a folder. Drop one file, or use Choose a file.';
        return;
      }
      if (!list.length) { status.textContent = 'Nothing that can be read was dropped. Drop one file, or use Choose a file.'; return; }
      load(list[0], list.length > 1 ? `${list.length} files were dropped: this is the first one. The others were not read.` : '');
    };
    let res = null;
    try {
      // From here to the end of the dialog a dropped file comes to takeDrop. Whatever happens (also an error while
      // the dialog opens), the finally below gives drops back to the window, so a later drop is never swallowed.
      hexDrop = takeDrop;
      res = await showDialog({
        title: 'View a file as hex',
        className: 'wide hex',
        sensitive: true, // the bytes of a file may be secrets: any lock closes the dialog and drops them
        initialFocus: '#hex-choose',
        body: [dropBox, status, info, tabs, view],
        actions: [{ label: 'Close', value: null, className: 'btn-primary' }],
        onSubmit: () => undefined, // nothing in this dialog is submitted
      });
    } finally {
      closed = true;
      if (hexDrop === takeDrop) hexDrop = null;
    }
    const note = res === 'note' ? noteText : null;
    drop(); // closed by hand or by a lock: the bytes and everything made from them go
    if (!note || gen !== M.gen || appLocked()) return;
    const open = active();
    if (!addNote(note.text, 0, open ? open.folder : '', 'plain')) return;
    toast(note.omitted
      ? `Made a note with ${plural(note.included, 'string')}. ${note.omitted.toLocaleString('en-US')} did not fit and were left out.`
      : `Made a note with ${plural(note.included, 'string')}.`);
  }

  // JWT ------------------------------------------------------------------

  function decodeJwtDialog() {
    const { text } = scopeText();
    const token = secops.findJwt(text) || text.trim();
    if (!token) { toast('Select a JWT, or put one in the note.'); return; }
    let r;
    try {
      r = secops.decodeJwt(token);
    } catch (err) {
      if (!(err instanceof secops.SecOpsError)) throw err;
      toast(err.message, 'error');
      return;
    }
    const badges = [];
    if (r.expired === true) badges.push(h('span', { class: 'badge bad' }, 'Expired'));
    if (r.expired === false) badges.push(h('span', { class: 'badge good' }, 'Not expired'));
    if (r.notYetValid) badges.push(h('span', { class: 'badge bad' }, 'Not valid yet'));
    if (!r.signed || (r.alg || '').toLowerCase() === 'none') badges.push(h('span', { class: 'badge bad' }, 'Unsigned (alg: none)'));
    const claimNames = { iat: 'Issued at', nbf: 'Not before', exp: 'Expires' };
    showDialog({
      title: `Decoded JWT${r.alg ? ` (${r.alg})` : ''}`,
      className: 'wide',
      body: [
        h('p', null, 'Decoded only. The signature was not verified, so treat these claims as untrusted.'),
        badges.length ? h('p', null, badges.flatMap((b, i) => (i ? [' ', b] : [b]))) : null,
        h('div', { class: 'result-list' },
          copyRow('Header', JSON.stringify(r.header, null, 2)),
          copyRow('Payload', JSON.stringify(r.payload, null, 2)),
          Object.entries(r.claims).map(([k, iso]) => copyRow(`${claimNames[k]} (${k})`, `${iso}\n${new Date(iso).toLocaleString()} local`))),
      ],
      actions: [{ label: 'Close', value: null, className: 'btn-primary' }],
    });
  }

  // Timestamps -----------------------------------------------------------

  function tokenAtCaret() {
    const ed = els.editor;
    const v = ed.value;
    const s = ed.selectionStart;
    let a = s;
    let b = s;
    while (a > 0 && s - a < 64 && /[\w:.+-]/.test(v[a - 1])) a--;
    while (b < v.length && b - s < 64 && /[\w:.+-]/.test(v[b])) b++;
    return v.slice(a, b);
  }

  function timestampDialog() {
    const input = (selectedText() || tokenAtCaret()).trim();
    if (!input) { toast('Put the cursor on a timestamp, or select one.'); return; }
    let r;
    try {
      r = secops.convertTimestamp(input);
    } catch (err) {
      if (!(err instanceof secops.SecOpsError)) throw err;
      toast(err.message, 'error');
      return;
    }
    showDialog({
      title: 'Timestamp',
      className: 'wide',
      body: [
        h('p', null, `Read "${input}" as ${r.kind}.`),
        h('div', { class: 'result-list' },
          copyRow('UTC (ISO 8601)', r.iso),
          copyRow('Local time', `${r.date.toLocaleString()} (${T.relativeTime(r.unixMs)})`),
          copyRow('Unix seconds', String(r.unixSeconds)),
          copyRow('Unix milliseconds', String(r.unixMs)),
          copyRow('Windows FILETIME / AD', r.filetime.toString())),
      ],
      actions: [{ label: 'Close', value: null, className: 'btn-primary' }],
    });
  }

  // CVSS -----------------------------------------------------------------

  const DEFAULT_CVSS = 'CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:N/I:N/A:N';
  const DEFAULT_CVSS4 = 'CVSS:4.0/AV:N/AC:L/AT:N/PR:N/UI:N/VC:N/VI:N/VA:N/SC:N/SI:N/SA:N';

  /** A vector in the selection, or on the caret's line, with its range in the note. */
  function vectorInEditor() {
    const ed = els.editor;
    const v = ed.value;
    let from;
    let text;
    let caretAt = -1;
    if (ed.selectionStart !== ed.selectionEnd) {
      from = ed.selectionStart;
      text = v.slice(from, ed.selectionEnd);
    } else {
      const b = lineBounds(v, ed.selectionStart);
      from = b.start;
      text = v.slice(b.start, b.end);
      caretAt = ed.selectionStart - b.start;
    }
    const found = cvss.findVectors(text);
    const hit = found.find((f) => caretAt >= f.index && caretAt <= f.index + f.vector.length) || found[0];
    return hit ? { vector: hit.vector, start: from + hit.index, end: from + hit.index + hit.vector.length } : null;
  }

  function locateVector(vector) {
    const at = els.editor.value.indexOf(vector);
    return at < 0 ? null : { vector, start: at, end: at + vector.length };
  }

  /**
   * `readOnly`: the calculator opened for a vector that is not in the editor's note (the reference pane). It then
   * has Close and Copy only, and nothing is written anywhere. `copyFrom` says where a copied vector comes from (see copyText).
   */
  async function cvssDialog(initial, { readOnly = false, copyFrom = false } = {}) {
    const editable = readOnly !== true && isEditable(active());
    let target = null;
    if (editable) target = initial ? locateVector(initial) : vectorInEditor();
    const v4 = cvss.v4;
    const input = h('input', { type: 'text', class: 'cvss-input', maxlength: Math.max(cvss.MAX_VECTOR, v4.MAX_VECTOR), autocomplete: 'off', 'aria-label': 'CVSS vector' });
    input.spellcheck = false;
    input.value = initial || (target && target.vector) || DEFAULT_CVSS;
    const copyBtn = h('button', { type: 'button', class: 'chip' }, 'Copy');
    const err = h('p', { class: 'form-error', role: 'alert' });
    const scoreNum = h('span', { class: 'cvss-score-num' });
    const scoreSev = h('span', { class: 'sev' });
    const sub = h('span', { class: 'cvss-sub' });
    const picker = h('div', { class: 'cvss-picker' });
    const radios = new Map();
    const versionRadios = new Map();
    let state = null; // last valid result
    let shown = ''; // the version whose metrics the picker shows: '3.1' (also for a 3.0 vector) or '4.0'

    const familyOf = (version) => (version === v4.VERSION ? v4.VERSION : '3.1');
    const freshVector = (family) => (family === v4.VERSION ? DEFAULT_CVSS4 : DEFAULT_CVSS);

    const setMetric = (k, val) => {
      const from = state || cvss.calculate(freshVector(shown));
      input.value = cvss.buildVector(from.version, { ...from.metrics, [k]: val });
      update(false);
    };

    const fieldsets = (defs, keys) => keys.map((k) => {
      const def = defs[k];
      const opts = {};
      const row = h('div', { class: 'cvss-opts' });
      for (const [val, label] of Object.entries(def.values)) {
        const radio = h('input', { type: 'radio', name: `cvss-${k}`, value: val });
        radio.addEventListener('change', () => setMetric(k, val));
        opts[val] = radio;
        row.append(h('label', { title: `${k}:${val}` }, radio, h('span', null, label)));
      }
      radios.set(k, opts);
      return h('fieldset', { class: 'cvss-metric' }, h('legend', null, `${def.name} (${k})`), row);
    });

    /** Rebuilds the metric picker for a version. The optional groups are folded unless the vector uses them. */
    const showPicker = (family, metrics) => {
      shown = family;
      radios.clear();
      const is4 = family === v4.VERSION;
      const defs = is4 ? v4.METRICS : cvss.METRICS;
      const group = (title, keys) => {
        const d = h('details', { class: 'cvss-more' }, h('summary', null, title), h('div', { class: 'cvss-grid' }, fieldsets(defs, keys)));
        d.open = keys.some((k) => Object.prototype.hasOwnProperty.call(metrics, k) && metrics[k] !== 'X');
        return d;
      };
      const groups = is4
        ? [group('Threat metrics', v4.THREAT), group('Environmental metrics', v4.ENVIRONMENTAL), group('Supplemental metrics', v4.SUPPLEMENTAL)]
        : [group('Temporal metrics', cvss.TEMPORAL), group('Environmental metrics', cvss.ENVIRONMENTAL)];
      picker.replaceChildren(h('div', { class: 'cvss-grid' }, fieldsets(defs, is4 ? v4.BASE : cvss.BASE)), ...groups);
      for (const [f, radio] of versionRadios) radio.checked = f === family;
    };

    function update(fromInput) {
      let r;
      try {
        r = cvss.calculate(input.value);
      } catch (e) {
        if (!(e instanceof cvss.CvssError)) throw e;
        err.textContent = e.message;
        return;
      }
      err.textContent = '';
      state = r;
      if (!fromInput) input.value = r.vector;
      // A vector of the other version (typed, pasted or opened from a note) brings its own metrics.
      if (familyOf(r.version) !== shown) showPicker(familyOf(r.version), r.metrics);
      for (const [k, opts] of radios) {
        const cur = Object.prototype.hasOwnProperty.call(r.metrics, k) ? r.metrics[k] : 'X';
        for (const [val, el] of Object.entries(opts)) el.checked = val === cur;
      }
      scoreNum.textContent = r.base.toFixed(1);
      scoreSev.textContent = r.baseSeverity;
      scoreSev.className = `sev sev-${r.baseSeverity.toLowerCase()}`;
      if (r.version === v4.VERSION) {
        sub.textContent = `CVSS 4.0, ${r.nomenclature}`;
        return;
      }
      const extra = [`Impact ${r.impact.toFixed(1)}`, `Exploitability ${r.exploitability.toFixed(1)}`];
      if (r.temporal !== null) extra.push(`Temporal ${r.temporal.toFixed(1)} ${r.temporalSeverity}`);
      if (r.environmental !== null) extra.push(`Environmental ${r.environmental.toFixed(1)} ${r.environmentalSeverity}`);
      sub.textContent = extra.join(', ');
    }

    // The version choice. Choosing one starts a fresh vector of that version: the two metric sets do not convert.
    const versionRow = h('div', { class: 'cvss-opts' });
    for (const [family, label] of [['3.1', '3.1'], [v4.VERSION, '4.0']]) {
      const radio = h('input', { type: 'radio', name: 'cvss-version', value: family });
      radio.addEventListener('change', () => {
        if (!radio.checked || family === shown) return;
        input.value = freshVector(family);
        update(false);
      });
      versionRadios.set(family, radio);
      versionRow.append(h('label', { title: `CVSS ${label}` }, radio, h('span', null, label)));
    }

    input.addEventListener('input', () => update(true));
    copyBtn.addEventListener('click', () => { if (state && !err.textContent) copyText(state.vector, copyFrom); else input.focus(); });

    const actions = [{ label: 'Close', value: null }];
    if (editable) actions.push({ label: target ? 'Update in note' : 'Insert at cursor', submit: true, className: 'btn-primary' });
    const promise = showDialog({
      title: 'CVSS calculator',
      className: 'wide cvss',
      initialFocus: '.cvss-input',
      body: [
        h('fieldset', { class: 'cvss-metric cvss-version' }, h('legend', null, 'CVSS version'), versionRow),
        h('div', { class: 'cvss-vector-row' }, input, copyBtn),
        err,
        h('div', { class: 'cvss-score', 'aria-live': 'polite' }, scoreNum, scoreSev, sub),
        picker,
      ],
      actions,
      onSubmit: () => {
        if (!state || err.textContent) { input.focus(); return undefined; }
        return state.vector;
      },
    });
    update(true);
    // The text is not a valid vector: show the metrics of the version it names, so a pick starts a fresh one.
    if (!shown) showPicker(input.value.trim().startsWith(v4.PREFIX) ? v4.VERSION : '3.1', {});
    const result = await promise;
    if (!result || !editable) return;
    if (target && els.editor.value.slice(target.start, target.end) === target.vector) {
      if (result !== target.vector) replaceRange(target.start, target.end, result);
    } else {
      insertText(result);
    }
  }

  // Subnets --------------------------------------------------------------

  /** A network in the selection, or on the caret's line. */
  function networkInEditor() {
    if (!isEditable(active())) return '';
    const sel = selectedText().trim();
    if (sel) {
      if (sel.length <= netcalc.MAX_INPUT) {
        try {
          netcalc.calculate(sel);
          return sel;
        } catch (err) {
          if (!(err instanceof netcalc.NetError)) throw err;
        }
      }
      const inSel = netcalc.findNetworks(sel)[0];
      if (inSel) return inSel.value;
    }
    const ed = els.editor;
    const b = lineBounds(ed.value, ed.selectionStart);
    const found = netcalc.findNetworks(ed.value.slice(b.start, b.end));
    const caretAt = ed.selectionStart - b.start;
    const hit = found.find((f) => caretAt >= f.index && caretAt <= f.index + f.value.length) || found[0];
    return hit ? hit.value : '';
  }

  async function subnetDialog() {
    const editable = isEditable(active());
    const input = h('input', { type: 'text', class: 'net-input', maxlength: netcalc.MAX_INPUT, autocomplete: 'off', placeholder: '192.168.10.0/24 or 2001:db8::/48', 'aria-label': 'Address or network' });
    input.spellcheck = false;
    input.value = networkInEditor();
    const err = h('p', { class: 'form-error', role: 'alert' });
    const rows = h('div', { class: 'result-list compact' });
    const check = h('input', { type: 'text', class: 'net-input', maxlength: 45, autocomplete: 'off', placeholder: 'Is this address in the network?', 'aria-label': 'Address to check' });
    check.spellcheck = false;
    const checkOut = h('span', { class: 'net-check', 'aria-live': 'polite' });
    let state = null;

    const runCheck = () => {
      const a = check.value.trim();
      checkOut.className = 'net-check';
      if (!a || !state) { checkOut.textContent = ''; return; }
      try {
        const inside = netcalc.contains(state, a);
        checkOut.textContent = inside ? `Inside ${state.cidr}` : `Outside ${state.cidr}`;
        checkOut.className = `net-check badge ${inside ? 'good' : 'bad'}`;
      } catch (e) {
        if (!(e instanceof netcalc.NetError)) throw e;
        checkOut.textContent = e.message;
      }
    };

    const update = () => {
      state = null;
      err.textContent = '';
      if (!input.value.trim()) {
        rows.replaceChildren(h('p', { class: 'muted' }, 'Enter an IPv4 or IPv6 address with a prefix length or netmask.'));
        runCheck();
        return;
      }
      let r;
      try {
        r = netcalc.calculate(input.value);
      } catch (e) {
        if (!(e instanceof netcalc.NetError)) throw e;
        err.textContent = e.message;
        rows.replaceChildren();
        runCheck();
        return;
      }
      state = r;
      const list = [['Network (CIDR)', r.cidr]];
      if (r.family === 4) {
        list.push(['Netmask', r.netmask], ['Wildcard mask', r.wildcard], ['Usable host range', `${r.first} - ${r.last}`]);
        if (r.broadcast) list.push(['Broadcast', r.broadcast]);
        const p2p = r.prefix === 31 ? ' (point-to-point link, RFC 3021)' : '';
        list.push(['Hosts', `${Number(r.usable).toLocaleString()} usable of ${Number(r.total).toLocaleString()}${p2p}`]);
      } else {
        list.push(['Prefix mask', r.netmask], ['Address range', `${r.first} - ${r.last}`], ['Addresses', `2^${r.totalPower} = ${BigInt(r.total).toLocaleString()}`], ['Expanded address', r.expanded]);
      }
      list.push(['Address type', r.type]);
      rows.replaceChildren(...list.map(([k, v]) => copyRow(k, v)));
      runCheck();
    };

    input.addEventListener('input', update);
    check.addEventListener('input', runCheck);
    const actions = [{ label: 'Close', value: null }];
    if (editable) actions.push({ label: 'Insert summary', submit: true, className: 'btn-primary' });
    const promise = showDialog({
      title: 'Subnet calculator',
      className: 'wide',
      initialFocus: '.net-input',
      body: [
        input,
        err,
        rows,
        h('div', { class: 'net-check-row' }, check, checkOut),
      ],
      actions,
      onSubmit: () => {
        if (!state) { input.focus(); return undefined; }
        return netcalc.summary(state);
      },
    });
    update();
    const result = await promise;
    if (!result || !isEditable(active())) return;
    const { end } = lineBounds(els.editor.value, els.editor.selectionEnd);
    replaceRange(end, end, `\n${result}`, end + 1 + result.length);
  }

  // -------------------------------------------------------------- settings

  function changePreference(key, value) {
    if (appLocked()) return;
    // Keep side effects such as clearing the clipboard timer in their original handlers.
    const toggles = { sound: toggleSound, crt: toggleCrt, math: toggleMath, syntaxColors: toggleSyntaxColors,
      selectionToolbar: toggleSelectionToolbar, clearClipboard: toggleClearClipboard, lockOnHide: toggleLockOnHide, ruler: toggleRuler };
    if (key === 'theme') { setTheme(value); return; }
    if (S.settings[key] === value) return;
    if (toggles[key]) { toggles[key](); return; }
    S.settings[key] = store.validateSettings({ ...S.settings, [key]: value })[key];
    saveSettings();
    if (key === 'editorSize' || key === 'lineNumbers') {
      updateGutter();
      updateHl();
      refreshEditorLayout();
    }
  }

  async function showSettings(initial = 'Appearance') {
    if (appLocked() || els.modal.open) return;
    const actions = {
      custom: customThemeDialog, setMaster: setMasterPassphrase, changeMaster: changeMasterPassphrase,
      removeMaster: removeMasterPassphrase, lock: () => lockNow(), shortcuts: showShortcuts,
      hashFile: () => els.hashFileInput.click(), hash: hashSelection, cvss: () => cvssDialog(),
      scan: () => showSecretFindings(false), subnet: subnetDialog,
    };
    const picker = $('theme-options').content.querySelector('select').cloneNode(true);
    const panel = workspaceUI.preferences({
      initial, settings: S.settings, themePicker: picker, change: changePreference, masterOn: masterOn(),
      unlocked: S.keys.size > 0, editable: isEditable(active()), action: (id) => finishCurrentDialog(id),
    });
    const result = await showDialog({
      title: 'Settings', className: 'wide preferences', body: [panel], sensitive: true,
      initialFocus: '.pref-menu [aria-pressed="true"]',
      actions: [{ label: 'Done', value: null, className: 'btn-primary' }],
    });
    if (result && actions[result] && !appLocked()) actions[result]();
  }

  function saveSettings() {
    applySettings();
    schedulePersist();
  }

  function setView(view) {
    if (!store.VIEWS.includes(view)) return; // allow-list: the value comes from the UI
    if (refOpen()) { toast(VIEW_LOCKED_TIP); return; } // the reference pane is in the preview's place
    S.settings.view = view;
    if (view === 'preview') { closeSlash(); closeWiki(); }
    saveSettings();
    renderPreview();
  }

  function cycleView() {
    const v = store.VIEWS;
    setView(v[(v.indexOf(S.settings.view) + 1) % v.length]);
  }

  function setTheme(theme) {
    if (!store.THEMES.includes(theme)) return; // allow-list: the value comes from the UI
    if (theme === store.CUSTOM_THEME && !store.validCustomTheme(S.settings.customTheme)) {
      // No colours chosen yet: the editor opens, and the theme changes only when it is saved.
      applySettings(); // the menu goes back to the theme in use
      customThemeDialog();
      return;
    }
    S.settings.theme = theme;
    saveSettings();
  }

  /**
   * Custom theme…: the nine colours CyberPad is built on, each with a colour picker and a #rrggbb field, Start from
   * a built-in theme, Reset (back to how the dialog opened), the contrast check (it warns, it never blocks), and the
   * theme as one line of text to copy or paste. While it is open the app behind it shows the colours being tried
   * (themeDraft); they are saved, and the theme set to Custom, only by "Save and use". Every colour that reaches
   * the screen or the settings went through the store's validator: upper-case digits are accepted and stored in
   * lower case, anything else is refused. It holds colours only, never note text.
   */
  async function customThemeDialog() {
    if (appLocked()) return;
    const gen = M.gen;
    const first = store.validCustomTheme(S.settings.customTheme) || themeCore.builtIn(screenTheme()) || themeCore.builtIn(store.DEFAULT_SETTINGS.theme);
    let colours = [...first];
    const pickers = [];
    const fields = [];
    const err = h('p', { class: 'form-error', role: 'alert' });
    const warnings = h('ul', { class: 'ct-warnings', hidden: true });
    const verdict = h('p', { class: 'ct-ok', role: 'status' });
    const share = h('input', { type: 'text', class: 'ct-line', id: 'ct-share', 'aria-label': 'This theme as one line of text' });
    share.readOnly = true;
    const paste = h('input', { type: 'text', class: 'ct-line', id: 'ct-paste', maxlength: 200, autocomplete: 'off', placeholder: `${themeCore.LINE_PREFIX}…`, 'aria-label': 'Paste a theme line here' });
    paste.spellcheck = false;

    /** Shows `colours` on the app behind the dialog (the live preview), in the share line and in the contrast check. */
    const preview = () => {
      themeDraft = store.validCustomTheme(colours);
      applyTheme();
      syncHostTheme();
      share.value = themeCore.formatLine(colours) || '';
      const low = themeCore.contrastWarnings(colours);
      warnings.replaceChildren(...low.map((w) => h('li', null, `${w.label}: its contrast with the background is ${w.ratio.toFixed(2)}:1, below ${w.min}:1.`)));
      warnings.hidden = low.length === 0;
      verdict.className = low.length ? 'muted' : 'ct-ok';
      verdict.textContent = low.length
        ? 'This is a warning only: you can save the theme as it is.'
        : 'Contrast check passed: text, dim text and the three accents can be read on the background.';
    };
    /** Replaces all nine colours (Start from, Reset, a pasted line). Only a valid set is taken. */
    const setAll = (next) => {
      const valid = store.validCustomTheme(next);
      if (!valid) return false;
      colours = valid;
      colours.forEach((c, i) => { pickers[i].value = c; fields[i].value = c; fields[i].setAttribute('aria-invalid', 'false'); });
      err.textContent = '';
      preview();
      return true;
    };

    const rows = themeCore.TOKENS.map((token, i) => {
      const label = themeCore.LABELS[i];
      const picker = h('input', { type: 'color', id: `ct-${token}`, value: colours[i] });
      const field = h('input', { type: 'text', class: 'ct-hex', maxlength: 7, autocomplete: 'off', value: colours[i], 'aria-label': `${label}, as #rrggbb`, 'aria-invalid': 'false' });
      field.spellcheck = false;
      picker.addEventListener('input', () => {
        const c = themeCore.parseColour(picker.value);
        if (c === null) return;
        colours[i] = c;
        field.value = c;
        field.setAttribute('aria-invalid', 'false');
        preview();
      });
      field.addEventListener('input', () => {
        const c = themeCore.parseColour(field.value);
        field.setAttribute('aria-invalid', String(c === null));
        if (c === null) return; // not a colour (yet): nothing changes until it is one
        colours[i] = c;
        picker.value = c;
        preview();
      });
      pickers.push(picker);
      fields.push(field);
      return h('div', { class: 'ct-row' }, h('label', { for: `ct-${token}` }, label), picker, field);
    });

    const from = h('select', { id: 'ct-from', 'aria-label': 'Start from a built-in theme' },
      h('option', { value: '' }, 'Start from…'),
      themeCore.BUILT_IN_NAMES.map((name) => h('option', { value: name }, THEME_NAMES[name])));
    from.addEventListener('change', () => {
      const base = themeCore.builtIn(from.value); // an allow-list: any other value gives null
      from.value = '';
      if (base) setAll(base);
    });
    const reset = h('button', { type: 'button', class: 'chip' }, 'Reset');
    reset.addEventListener('click', () => { setAll(first); });
    const copy = h('button', { type: 'button', class: 'chip' }, 'Copy');
    copy.addEventListener('click', () => { copyText(share.value, NOT_FROM_NOTE); });
    const usePasted = () => {
      const got = themeCore.parseLine(paste.value);
      paste.setAttribute('aria-invalid', String(got === null));
      if (got === null) {
        err.textContent = `That is not a theme line. It is exactly "${themeCore.LINE_PREFIX}" followed by nine colours such as #1a2b3c with commas between them, and nothing else.`;
        return;
      }
      paste.value = '';
      setAll(got);
    };
    const apply = h('button', { type: 'button', class: 'chip' }, 'Use pasted line');
    apply.addEventListener('click', () => { usePasted(); });
    paste.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      e.preventDefault(); // Enter here uses the line; it does not save the dialog
      usePasted();
    });

    preview();
    const res = await showDialog({
      title: 'Custom theme',
      className: 'wide custom-theme',
      initialFocus: '#ct-void',
      body: [
        h('p', null, 'Your own colours for CyberPad. The app behind this dialog shows them as you choose; nothing is saved until you press "Save and use". Whether the theme counts as light or dark (scroll bars, the CRT effect, the title bar in the desktop app) follows the background colour.'),
        h('div', { class: 'ct-grid' }, rows),
        h('div', { class: 'ct-tools' }, from, reset),
        warnings,
        verdict,
        h('div', { class: 'ct-tools' }, h('label', { for: 'ct-share' }, 'Share'), share, copy),
        h('div', { class: 'ct-tools' }, h('label', { for: 'ct-paste' }, 'Paste'), paste, apply),
        err,
      ],
      actions: [
        { label: 'Cancel', value: null },
        { label: 'Save and use', submit: true, className: 'btn-primary' },
      ],
      onSubmit: () => {
        if (fields.some((f) => themeCore.parseColour(f.value) === null)) {
          err.textContent = 'Each colour is # and six hex digits, for example #1a2b3c.';
          return undefined;
        }
        return store.validCustomTheme(colours) || undefined;
      },
    });
    themeDraft = null; // whatever happened, the colours being tried are no longer on screen
    const final = res && gen === M.gen && !appLocked() ? store.validCustomTheme(res) : null;
    if (!final) { applyTheme(); syncHostTheme(); return; }
    S.settings.customTheme = final;
    S.settings.theme = store.CUSTOM_THEME;
    saveSettings();
    toast('Custom theme saved and in use.');
  }


  function toggleCrt() { S.settings.crt = !S.settings.crt; saveSettings(); }

  function toggleSound() {
    S.settings.sound = !S.settings.sound;
    saveSettings();
    if (S.settings.sound) sound.key('key');
    toast(S.settings.sound ? 'Typing sounds on.' : 'Typing sounds off.');
  }

  function toggleArrows() {
    S.settings.arrows = !S.settings.arrows;
    saveSettings();
    toast(S.settings.arrows ? 'Arrow replacement on.' : 'Arrow replacement off.');
  }

  /** Formulas on or off. Off: `$...$` and `$$` blocks are shown as they are written, as before formulas existed. */
  function toggleMath() {
    S.settings.math = !S.settings.math;
    saveSettings();
    ref.shown = null; // the same text is drawn differently now: the reference pane must not keep its drawing
    renderPreview();
    toast(S.settings.math ? 'Math formulas on.' : 'Math formulas off.');
  }

  function toggleBoot() {
    S.settings.boot = !S.settings.boot;
    saveSettings();
    toast(S.settings.boot ? 'The boot screen will show on start.' : 'The boot screen is skipped on start.');
  }

  function cycleAutoLock() {
    const a = store.AUTOLOCK;
    S.settings.autoLockMinutes = a[(a.indexOf(S.settings.autoLockMinutes) + 1) % a.length];
    saveSettings();
    updateStatus();
    toast(masterOn()
      ? `CyberPad now locks after ${S.settings.autoLockMinutes} min without activity.`
      : `Encrypted notes now lock after ${S.settings.autoLockMinutes} min without activity.`);
  }

  function setDrawer(open) {
    els.app.classList.toggle('sidebar-open', open);
    els.scrim.hidden = !open;
    applySettings();
  }

  function toggleSidebar() {
    if (narrow.matches) { setDrawer(!els.app.classList.contains('sidebar-open')); return; }
    S.settings.sidebar = !S.settings.sidebar;
    saveSettings();
  }

  function toggleZen() {
    const on = els.app.classList.toggle('zen');
    if (on) toast('Zen mode on. Press Alt+Z to leave.');
    // Zen mode hides the reference pane (and empties it: see renderRef); leaving Zen mode shows it again.
    if (refOpen()) { applySettings(); renderPreview(); }
    else if (syncDivider()) refreshEditorLayout(); // Zen mode has no divider and equal halves
    if (!refOpen() && !$('outline').hidden) renderPreview();
    if (isEditable(active())) els.editor.focus();
  }

  // ------------------------------------------------------------- dialogs

  let finishCurrentDialog = null;
  let dialogSensitive = false; // the open dialog may show text from an encrypted note: any lock closes and empties it

  function showDialog({ title, body = [], actions, className = '', initialFocus, onSubmit, sensitive = false }) {
    // Locked or locking: nothing opens, and whatever asked gets the answer of a cancelled dialog.
    if (appLocked()) return Promise.resolve(null);
    return new Promise((resolve) => {
      closeWiki();
      hideSeltools();
      if (els.palette.open) { S.paletteSel = null; els.palette.close(); }
      if (finishCurrentDialog) finishCurrentDialog(null); // cancel a dialog that is still open
      const dlg = els.modal;
      const back = document.activeElement;
      const editorSel = back === els.editor ? saveEditorSelection() : null;
      dlg.className = `modal ${className}`.trim();
      const form = h('form', { class: 'modal-form', autocomplete: 'off' });
      const actionsEl = h('div', { class: 'modal-actions' });
      let settled = false;
      // Esc, backdrop click or a programmatic close(). Close events are queued,
      // so one that arrives while a newer dialog is open belongs to an older one.
      const onClose = () => {
        if (dlg.open) return;
        finish(null);
      };
      // Clean up synchronously so a dialog opened right after this one is never touched.
      const finish = (value) => {
        if (settled) return;
        settled = true;
        if (finishCurrentDialog === finish) { finishCurrentDialog = null; dialogSensitive = false; }
        dlg.removeEventListener('close', onClose);
        if (dlg.open) dlg.close();
        dlg.replaceChildren();
        if (back && document.contains(back) && !back.hidden) back.focus();
        if (back === els.editor) restoreEditorSelection(editorSel);
        resolve(value);
      };
      for (const a of actions) {
        const btn = h('button', { type: a.submit ? 'submit' : 'button', class: a.className || 'btn' }, a.label);
        if (!a.submit) btn.addEventListener('click', () => finish(a.value));
        actionsEl.append(btn);
      }
      form.append(h('div', { class: 'modal-body' }, h('h2', { id: 'modal-title' }, title), body), actionsEl);
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (!onSubmit) { finish(true); return; }
        const result = await onSubmit(form);
        if (result !== undefined) finish(result);
      });
      dlg.replaceChildren(form);
      dlg.addEventListener('close', onClose);
      finishCurrentDialog = finish;
      dialogSensitive = !!sensitive;
      dlg.showModal();
      const first = (initialFocus && form.querySelector(initialFocus)) || form.querySelector('input, button[type="submit"]') || form.querySelector('button');
      if (first) first.focus();
    });
  }

  function confirmDialog(title, message, confirmLabel, danger = false, { sensitive = false } = {}) {
    return showDialog({
      title,
      className: danger ? 'danger' : '',
      sensitive,
      body: [h('p', null, message)],
      actions: [
        { label: 'Cancel', value: false },
        { label: confirmLabel, submit: true, className: danger ? 'btn-danger' : 'btn-primary' },
      ],
    }).then((v) => v === true);
  }

  async function showHistory() {
    const note = active();
    if (!isEditable(note)) return;
    if (note.cipher) { toast('Version history is off for encrypted notes, so no plaintext copies are kept.'); return; }
    if (!note.history.length) { toast('No earlier versions yet. A version is kept at most once a minute while you write.'); return; }
    const gen = M.gen;
    const lgen = lockGen;
    const items = [...note.history].reverse();
    let selected = 0;

    const restoreSelected = () => {
      note.history = store.addSnapshot(note.history, note.body, Date.now(), true);
      replaceRange(0, els.editor.value.length, items[selected].body, 0);
      persistNow();
      toast('Version restored. The text it replaced is in the history too.');
    };

    while (true) {
      if (gen !== M.gen || lgen !== lockGen || appLocked() || active() !== note || !isEditable(note) || note.cipher) return;
      const view = h('pre', { class: 'history-view', tabindex: 0 });
      const list = h('ul', { class: 'history-list' });
      const select = (i) => {
        selected = i;
        view.textContent = items[i].body;
        list.querySelectorAll('.history-pick').forEach((b, j) => b.setAttribute('aria-current', String(j === i)));
      };
      items.forEach((snap, i) => {
        const st = T.stats(snap.body);
        const pick = h('button', { type: 'button', class: 'history-pick' }, new Date(snap.t).toLocaleString(), h('span', { class: 'meta' }, `${st.words} words, ${T.relativeTime(snap.t)}`));
        pick.addEventListener('click', () => select(i));
        const cmp = h('button', { type: 'button', class: 'chip history-compare', title: 'Compare this version with the current note' }, 'Compare');
        cmp.addEventListener('click', () => {
          select(i);
          const trigger = els.modal.querySelector('.history-compare-action');
          if (trigger) trigger.click();
        });
        list.append(h('li', { class: 'history-item' }, pick, cmp));
      });
      select(selected);

      const res = await showDialog({
        title: `Earlier versions of "${titleOf(note)}"`,
        className: 'wide',
        sensitive: true,
        body: [h('div', { class: 'history' }, list, view)],
        actions: [
          { label: 'Close', value: null },
          { label: 'Compare', value: 'compare', className: 'btn history-compare-action' },
          { label: 'Restore this version', value: 'restore', className: 'btn-primary' },
        ],
      });
      if (gen !== M.gen || lgen !== lockGen || appLocked() || active() !== note || !isEditable(note) || note.cipher) return;
      if (res === 'restore') { restoreSelected(); return; }
      if (res !== 'compare') return;

      const snap = items[selected];
      const currentBody = bodyOf(note);
      if (typeof currentBody !== 'string') return;
      const stamp = new Date(snap.t).toLocaleString();
      const diffEl = diffview.buildDiffView(diff.diffLines(snap.body, currentBody), {
        leftLabel: `Version from ${stamp}`,
        rightLabel: 'Current',
      });
      const diffRes = await showDialog({
        title: `Compare version of "${titleOf(note)}"`,
        className: 'wide diff-modal',
        sensitive: true,
        body: [diffEl],
        actions: [
          { label: 'Back', value: 'back' },
          { label: 'Close', value: null },
          { label: 'Restore this version', value: 'restore', className: 'btn-primary' },
        ],
      });
      if (gen !== M.gen || lgen !== lockGen || appLocked() || active() !== note || !isEditable(note) || note.cipher) return;
      if (diffRes === 'restore') { restoreSelected(); return; }
      if (diffRes !== 'back') return;
    }
  }

  /** Picks another readable (non-locked) note and opens a sensitive diff modal against the active note. */
  function compareNotesDialog() {
    if (appLocked()) return;
    const note = active();
    if (!isEditable(note) || typeof bodyOf(note) !== 'string') return;
    const readableIds = S.notes.filter((n) => isEditable(n) && typeof bodyOf(n) === 'string').map((n) => n.id);
    const pickable = RP.pickable(readableIds, note.id);
    if (!pickable.length) { toast('There is no other readable note to compare with.'); return; }
    const gen = M.gen;
    const lgen = lockGen;
    const leftId = note.id;
    setTimeout(() => {
      if (appLocked() || gen !== M.gen || lgen !== lockGen) return;
      const cur = noteById(leftId);
      if (!isEditable(cur) || typeof bodyOf(cur) !== 'string') return;
      openPalette('', {
        placeholder: 'Compare with which note?',
        filter: (id) => {
          const n = noteById(id);
          return id !== leftId && isEditable(n) && typeof bodyOf(n) === 'string';
        },
        run: (otherId) => openNotesDiff(leftId, otherId),
      });
    }, 0);
  }

  async function openNotesDiff(leftId, rightId) {
    if (appLocked() || !leftId || !rightId || leftId === rightId) return;
    const gen = M.gen;
    const lgen = lockGen;
    let curLeft = leftId;
    let curRight = rightId;
    const host = h('div', { class: 'diff-host' });

    const loadPair = () => {
      if (appLocked() || gen !== M.gen || lgen !== lockGen) return null;
      const lNote = noteById(curLeft);
      const rNote = noteById(curRight);
      if (!isEditable(lNote) || !isEditable(rNote)) return null;
      const lBody = bodyOf(lNote);
      const rBody = bodyOf(rNote);
      if (typeof lBody !== 'string' || typeof rBody !== 'string') return null;
      return { lNote, rNote, lBody, rBody };
    };

    const initial = loadPair();
    if (!initial) return;

    if (initial.lNote.cipher || initial.rNote.cipher) {
      host.addEventListener('copy', () => { noteSensitiveCopy(true); });
    }

    const render = (focusSwap = false) => {
      const pair = loadPair();
      if (!pair) { host.replaceChildren(); return; }
      const result = diff.diffLines(pair.lBody, pair.rBody);
      const viewEl = diffview.buildDiffView(result, {
        leftLabel: titleOf(pair.lNote),
        rightLabel: titleOf(pair.rNote),
        onSwap: () => {
          const tmp = curLeft;
          curLeft = curRight;
          curRight = tmp;
          render(true);
        },
      });
      host.replaceChildren(viewEl);
      if (focusSwap) {
        const swapBtn = viewEl.querySelector('.diff-swap');
        if (swapBtn) swapBtn.focus();
      }
    };

    render(false);
    await showDialog({
      title: 'Compare notes',
      className: 'wide diff-modal',
      sensitive: true,
      body: [host],
      actions: [
        { label: 'Close', value: null, className: 'btn-primary' },
      ],
    });
    if (appLocked() || gen !== M.gen || lgen !== lockGen) return;
  }

  /** The version where it always shows: the status bar (a button that opens About) and the unlock screen. Not state. */
  function showVersion() {
    els.stVersion.textContent = about.versionLabel(APP_VERSION);
    els.stVersion.hidden = false;
    els.masterVersion.textContent = `CyberPad ${about.versionLabel(APP_VERSION)}`;
  }

  async function showAbout() {
    const res = await showDialog({
      title: 'About CyberPad',
      body: [
        about.versionLines(APP_VERSION, S.host.version, platform.isDesktop).map((line) => h('p', null, line)),
        h('p', null, platform.isDesktop
          ? `Notes are saved in ${S.host.dataDir || 'the data folder'}`
          : 'Notes are saved in this browser, on this device only.'),
      ],
      actions: [
        { label: 'Check for updates…', value: 'updates' },
        { label: 'Close', value: null, className: 'btn-primary' },
      ],
    });
    if (res === 'updates') checkForUpdates();
  }

  /**
   * Check for updates: a dialog with the installed version and one ordinary link to the releases page. CyberPad
   * makes no request and reads no answer; the link's address is a fixed constant of about.js, and it opens
   * the way every external link of a note does (a new tab; the default browser in the desktop app).
   */
  function checkForUpdates() {
    return showDialog({
      title: 'Check for updates',
      initialFocus: '.update-link',
      body: [
        h('p', null, `Installed version: ${about.validVersion(APP_VERSION) || 'unknown'}.`),
        h('p', null, 'CyberPad makes no network request of its own and does not read the answer. The link below is an ordinary link: it opens the releases page in your browser, where you can compare the latest version with the one installed.'),
        h('p', null, h('a', { class: 'update-link', href: about.RELEASES_URL, target: '_blank', rel: 'noopener noreferrer' }, 'Open the releases page')),
        h('p', { class: 'muted' }, about.RELEASES_URL),
      ],
      actions: [{ label: 'Close', value: null, className: 'btn-primary' }],
    });
  }

  function showShortcuts() {
    const rows = [
      ['Ctrl K', 'Command palette'], ['F2 in palette', 'Switch list / sections'], ['Ctrl ,', 'Settings'],
      ['Ctrl K, then >', 'Commands only'], ['Ctrl K, then #', 'Filter by tag'],
      ['Ctrl K, then @', 'Jump to a heading'], ['Alt N', 'New note'], ['Alt T', 'Today’s log'],
      ['Alt P', 'Pin or unpin note'], ['Ctrl S', 'Save now'], ['Ctrl P', 'Print preview and PDF export'],
      ['Ctrl E', 'Switch Write / Split / Read'], ['Ctrl B', 'Show or hide note list'],
      ['Ctrl F', 'Find'], ['Ctrl H', 'Find and replace'], ['F3 / Shift F3', 'Next / previous match'], ['Alt Z', 'Zen mode'],
      ['Alt O', 'Open a note beside the editor (reference note)'], ['F6', 'Move between the editor and the reference note'],
      ['Alt ← / Alt →', 'Go back / forward in note history'],
      ['Alt L', 'Lock encrypted notes (all of CyberPad when a master passphrase is set)'], ['Alt I', 'Extract IOCs from the note or selection'], ['/', 'Quick inserts (at the start of a word)'], ['[[', 'Link to another note (autocomplete)'], ['Tab after "="', 'Work out the sum on that line'],
      ['Ctrl Enter', 'Make a task, or tick it'], ['Tab / Shift Tab', 'Indent / outdent'], ['Esc, then Tab', 'Move focus out of the editor'],
      ['Ctrl /', 'Comment or uncomment lines (script notes)'], ['Ctrl Shift D', 'Duplicate the line or selected lines'],
      ['Alt ↑ / Alt ↓', 'Move the line or selected lines'], ['Ctrl G', 'Go to line (next match while the find bar is open)'],
      ['Paste a URL on a selection', 'Make a link'], ['Alt F10', 'Format toolbar (when text is selected)'],
      ['↑ / ↓ / ← / →', 'Move through the folder tree (Right opens, Left closes or goes to parent)'],
      ['Home / End / Enter', 'First / last row in the folder tree; open note or toggle folder'],
      ['Delete', 'Delete the focused note in the list'], ['Ctrl Z', 'Undo the last delete (in the note list)'],
    ];
    if (platform.isDesktop) {
      rows.splice(rows.findIndex(([k]) => k === 'Ctrl S'), 1,
        ['Ctrl S', 'Save now, and to the linked file (or choose a file)'], ['Ctrl Shift S', 'Save as file'], ['Ctrl O', 'Open file']);
    }
    showDialog({
      title: 'Keyboard shortcuts',
      body: [h('dl', { class: 'shortcuts' }, rows.map(([k, d]) => [h('dt', null, h('kbd', null, k)), h('dd', null, d)]))],
      actions: [{ label: 'Close', value: null, className: 'btn-primary' }],
    });
  }

  // -------------------------------------------------------- import/export

  /** Sends a file through the platform. Resolves to the saved name, or null when cancelled or failed (failures toast a reason, never content). */
  async function exportOut(kind, suggestedName, text, mime) {
    if (appLocked()) return null; // nothing leaves a locked page
    try {
      const res = await platform.exportFile({ kind, suggestedName, text, mime });
      return res && res.saved ? (res.name || suggestedName) : null;
    } catch (err) {
      const reason = err instanceof PlatformError ? err.reason : null;
      console.error('export failed', reason || (err && err.name));
      let message = `Export failed (${SAVE_REASON[reason] || 'unexpected error'}).`;
      if (reason === 'too-large') message = 'That file is over 64 MB, so it could not be exported.';
      // The host's reason is a short, safe sentence (never note content), shown as text.
      else if (err instanceof PlatformError && err.userFacing) message = `Not saved: ${err.message}`;
      toast(message, 'error');
      return null;
    }
  }

  async function exportNote() {
    const note = active();
    if (!isEditable(note)) return;
    // A Markdown note's pictures are written into the file, so it is complete on its own: said before it is made.
    const pics = isScript(note) ? { count: 0, added: 0 } : exportWithImages(note, bodyOf(note));
    if (note.cipher) {
      const ok = await confirmDialog('Export without encryption?',
        `The exported file will contain the note as plain text.${pics.count ? ` ${exportImageNotice(pics)} The pictures are not encrypted in the file either.` : ''}`, 'Export plain text', true);
      if (!ok || appLocked() || !noteById(note.id)) return;
      if (!isEditable(note)) { toast('The note was locked. Unlock it and try again.', 'error'); return; }
    } else if (pics.count) {
      const ok = await confirmDialog('Export with its images?', exportImageNotice(pics), 'Export');
      if (!ok || appLocked() || !noteById(note.id) || !isEditable(note)) return;
    }
    let text = bodyOf(note);
    if (isScript(note)) {
      // A fence longer than any run of backticks in the code cannot be closed by the code itself.
      let longest = 0;
      for (const m of text.matchAll(/`+/g)) longest = Math.max(longest, m[0].length);
      const fence = '`'.repeat(Math.max(3, longest + 1));
      text = `${fence}${note.lang}\n${text}${text.endsWith('\n') ? '' : '\n'}${fence}\n`;
    } else if (pics.count) {
      text = exportWithImages(note, text).text; // built from the text as it is now, by the pass the dialog's numbers came from
    }
    const saved = await exportOut('note', `${T.slugify(titleOf(note))}.md`, text, 'text/markdown;charset=utf-8');
    if (saved) toast(`Saved ${saved}.`);
  }

  /** Browser version: downloads a script note's text as it is, with the extension of its language (.txt for plain text). */
  async function exportNoteFile() {
    const note = active();
    if (!isEditable(note) || !isScript(note)) return;
    if (note.cipher) {
      const ok = await confirmDialog('Export without encryption?', 'The exported file will contain the note as plain text.', 'Export plain text', true);
      if (!ok || appLocked() || !noteById(note.id)) return;
      if (!isEditable(note)) { toast('The note was locked. Unlock it and try again.', 'error'); return; }
    }
    // An encrypted note's own extension would be .cpnote; this file is plain text, so it gets its language's extension.
    const ext = store.defaultExtFor({ lang: note.lang, cipher: null });
    // The source of a script note is written exactly as it is: nothing in it is ever rewritten, image references included.
    const saved = await exportOut('note', `${T.slugify(titleOf(note)) || 'note'}.${ext}`, bodyOf(note), 'text/plain;charset=utf-8');
    if (saved) toast(`Saved ${saved}.`);
  }

  // Printing is the PDF route: the print stylesheet draws the preview on paper and the
  // user picks "Save as PDF" in the print dialog. Nothing is written anywhere new.
  async function exportPdf() {
    const note = active();
    if (!isEditable(note)) return;
    if (note.cipher) {
      const ok = await confirmDialog('Export this encrypted note as PDF?', 'The PDF is not encrypted. Anyone who can open it can read the note.', 'Export as PDF');
      if (!ok || appLocked()) return;
      if (active() !== note || !isEditable(note)) { toast('The note was locked. Unlock it and try again.', 'error'); return; }
    }
    if (printing || preparingPrint || appLocked()) return;
    const generation = lockGen;
    const text = bodyOf(note);
    if (!text.trim()) { toast('Write something before printing this note.'); return; }
    const current = () => !appLocked() && generation === lockGen && active() === note && isEditable(note) && bodyOf(note) === text;
    renderPreview(true);
    let settings;
    try {
      settings = await printUI.show(els.preview, showDialog);
    } finally {
      if (!paneLayout().preview) renderPreview();
    }
    if (!settings) return;
    if (!current()) { if (!appLocked()) toast('The note changed. Open the preview again.'); return; }
    preparingPrint = true;
    try {
      printUI.start(els.preview, settings);
      prepareForPrint();
      // Wait for blob-backed pictures before printing (two seconds at most).
      await previewImagesReady();
      if (!current()) { afterPrint(); return; }
      printing = true;
      document.title = titleOf(note);
      toast('In the print dialog, choose Save as PDF.');
      window.print();
    } catch (e) {
      console.error('print failed', errName(e));
      afterPrint();
      toast('The print dialog could not be opened.', 'error');
      return;
    } finally {
      preparingPrint = false;
    }
    // Fallback for an engine that fires no afterprint: restore when the window next regains focus.
    // Only added when afterprint has not already run.
    if (printing) {
      window.addEventListener('focus', afterPrint, { once: true });
      printFocusCleanup = () => window.removeEventListener('focus', afterPrint);
    }
  }

  // beforeprint/afterprint also cover Ctrl+P in a browser. In Write layout the preview is
  // normally empty, so it is filled for the print and emptied again afterwards. A locked
  // note is never rendered.
  let printForced = false;
  let printFocusCleanup = null;
  let printing = false;
  let preparingPrint = false;
  function prepareForPrint() {
    closeSlash();
    closeWiki();
    g.hold = true; // the measuring copy of the note must not exist while printing
    clearMirror();
    clearRows();
    const note = active();
    if (!isEditable(note)) return;
    // The reference pane is never printed. While it is in the preview's place the preview is empty, as in Write layout.
    if (!paneLayout().preview) printForced = true;
    renderPreview(true);
  }
  function afterPrint() {
    printUI.clear(els.preview);
    printing = false;
    g.hold = false;
    updateGutter();
    updateHl();
    if (printFocusCleanup) { printFocusCleanup(); printFocusCleanup = null; }
    const note = active();
    document.title = note && !appLocked() ? `${titleOf(note)} | CyberPad` : 'CyberPad'; // no note name while the app is locked or locking
    if (printForced) { printForced = false; if (!paneLayout().preview) renderPreview(); }
  }

  /** The text of a backup: the notes and the user's templates. Never the bin, never the settings. */
  const backupText = () => store.makeBackup(S.notes, undefined, S.templates);

  async function exportBackup() {
    if (masterOn()) {
      const ok = await confirmDialog('Export a backup in plain text?',
        'A master passphrase is set, but this backup is a plain-text file: anyone who can open it can read your notes and templates (notes with their own passphrase stay encrypted). "Export encrypted backup" protects all of it.',
        'Export plain text', true);
      if (!ok || appLocked()) return;
    }
    const gen = M.gen;
    await flushSeals();
    if (gen !== M.gen || appLocked()) return; // locked while the last notes were being sealed: nothing is exported
    const saved = await exportOut('backup', `cyberpad-backup-${T.ymd(new Date())}.json`, backupText(), 'application/json;charset=utf-8');
    if (saved) toast(`Saved ${saved}. Backup of ${plural(S.notes.length, 'note')}${S.templates.length ? ` and ${plural(S.templates.length, 'template')}` : ''} exported. Encrypted notes stay encrypted, the rest is plain text. Use "Export encrypted backup" to protect all of it.`);
  }

  async function exportEncryptedBackup() {
    const gen = M.gen;
    await flushSeals();
    if (gen !== M.gen || appLocked()) return;
    const fields = newPassphraseFields('bak');
    const err = h('p', { class: 'form-error', role: 'alert' });
    const file = await showDialog({
      title: 'Export encrypted backup',
      initialFocus: '#bak-pass',
      body: [
        h('p', null, `All ${plural(S.notes.length, 'note')} go into one file sealed with AES-256-GCM under this passphrase. Notes that are already encrypted keep their own passphrase inside it. Without this passphrase the backup cannot be restored.`),
        ...fields.nodes,
        err,
      ],
      actions: [
        { label: 'Cancel', value: null },
        { label: 'Export encrypted backup', submit: true, className: 'btn-primary' },
      ],
      onSubmit: async (form) => {
        const problem = fields.problem();
        if (problem) { err.textContent = problem; return undefined; }
        const btn = form.querySelector('button[type="submit"]');
        btn.disabled = true;
        btn.textContent = 'Encrypting…';
        try {
          const keyInfo = await vault.createKey(fields.pass1.value);
          if (gen !== M.gen || appLocked()) return null; // the notes are gone from the page: an empty backup is not made
          const text = store.makeEncryptedBackup(await vault.seal(keyInfo, backupText(), 'backup'));
          if (gen !== M.gen || appLocked()) return null;
          if (text.length > store.LIMITS.backupBytes) {
            err.textContent = 'This backup would be larger than the 50 MB import limit, so it could not be restored. Nothing was exported.';
            return undefined;
          }
          return text;
        } catch (e) {
          if (e instanceof vault.VaultError || e instanceof store.StoreError) err.textContent = e.message;
          else { console.error('backup seal failed', errName(e)); err.textContent = 'Encryption failed in this browser. Nothing was exported.'; }
          return undefined;
        } finally {
          fields.clear();
          btn.disabled = false;
          btn.textContent = 'Export encrypted backup';
        }
      },
    });
    if (!file || gen !== M.gen || appLocked()) return;
    const saved = await exportOut('encryptedBackup', `cyberpad-backup-${T.ymd(new Date())}.encrypted.json`, file, 'application/json;charset=utf-8');
    if (saved) toast(`Saved ${saved}. Encrypted backup of ${plural(S.notes.length, 'note')}.`);
  }

  /** Asks for an encrypted backup's passphrase. Resolves to the decrypted text, or null. */
  function unlockBackupDialog(name, cipher) {
    const pass = h('input', { type: 'password', autocomplete: 'current-password', maxlength: 1024, id: 'bak-unlock' });
    const err = h('p', { class: 'form-error', role: 'alert' });
    return showDialog({
      title: 'Unlock encrypted backup',
      initialFocus: '#bak-unlock',
      body: [
        h('p', null, `"${name}" is an encrypted CyberPad backup. Enter the passphrase it was exported with.`),
        h('label', { class: 'field' }, h('span', null, 'Backup passphrase'), pass),
        err,
      ],
      actions: [
        { label: 'Cancel', value: null },
        { label: 'Unlock and import', submit: true, className: 'btn-primary' },
      ],
      onSubmit: async (form) => {
        const btn = form.querySelector('button[type="submit"]');
        btn.disabled = true;
        btn.textContent = 'Unlocking…';
        try {
          const { text } = await vault.unlock(pass.value, cipher, 'backup');
          pass.value = '';
          return text;
        } catch (e) {
          if (e instanceof vault.VaultError) err.textContent = e.message;
          else { console.error('backup unlock failed', errName(e)); err.textContent = 'Unlocking failed in this browser.'; }
          pass.select();
          return undefined;
        } finally {
          btn.disabled = false;
          btn.textContent = 'Unlock and import';
        }
      },
    });
  }

  /** Returns the envelope of an encrypted backup, or null if the text is not one. */
  function encryptedBackupIn(text) {
    try {
      return store.parseEncryptedBackup(text);
    } catch (err) {
      if (err instanceof store.StoreError && err.message === 'not-encrypted-backup') return null;
      throw err; // damaged encrypted backups are reported, never imported as text
    }
  }

  /** True when the text is JSON whose `app` field names CyberPad (or its old name): it claims to be a backup or note file. */
  function claimsBackup(text) {
    let raw;
    try { raw = JSON.parse(text); } catch (err) {
      if (err instanceof SyntaxError) return false;
      throw err;
    }
    return raw !== null && typeof raw === 'object' && !Array.isArray(raw) && (raw.app === 'cyberpad' || raw.app === 'neonpad');
  }

  /**
   * One Nmap XML file becomes one note, after a dialog with what was found. Names, banners and script output come
   * from the scanned machines: core/nmap.js reads and quotes them. The scan stays in local variables until then.
   */
  async function importScan(file) {
    if (appLocked()) return;
    const { nmap, nmapui } = window.NP;
    const gen = M.gen;
    const gone = () => gen !== M.gen || appLocked();
    let scan;
    try {
      if (store.checkImportFile(file.name, file.size) !== 'xml') throw new store.StoreError('An Nmap scan is an .xml file, saved with nmap -oX.');
      const text = store.decodeImportBytes(await file.arrayBuffer());
      if (gone()) return;
      const read = nmap.parse(text);
      if (!read.ok) throw new store.StoreError(read.error);
      scan = read.scan;
    } catch (err) {
      if (!(err instanceof store.StoreError)) throw err;
      if (!gone()) toast(`${file.name}: ${err.message}`, 'error');
      return;
    }

    const note = active();
    const form = nmapui.buildForm(h, {
      summary: nmap.summary(scan), folder: note ? note.folder : '', folderMax: store.LIMITS.folderPath, lang: S.settings.reportLanguage,
    });
    const err = h('p', { class: 'form-error', role: 'alert' });
    const pending = showDialog({
      title: 'Import Nmap scan',
      sensitive: true, // it is about an engagement and names its folder: any lock closes it
      initialFocus: '#nmap-folder',
      body: [form.nodes, err],
      actions: [{ label: 'Cancel', value: null }, { label: 'Create note', submit: true, className: 'btn-primary' }],
      onSubmit: () => {
        const values = form.values();
        const typed = values.folder.trim() !== '';
        const path = typed ? folders.cleanPath(values.folder) : '';
        const room = typed ? folders.canAddFolder(S.notes, path) : { ok: true };
        if (!room.ok) {
          err.textContent = folderReasonMsg(room.reason);
          form.folder.focus();
          return undefined;
        }
        return { ...values, folder: path };
      },
    });
    const res = await pending;
    if (!res || gone()) return;
    if (S.settings.reportLanguage !== res.lang) {
      S.settings.reportLanguage = res.lang;
      saveSettings();
    }
    const made = nmap.toMarkdown(scan, res);
    const done = () => toast(`Imported ${plural(made.hosts, 'host')} and ${plural(made.ports, 'port')} from ${file.name}.`
      + (made.leftOut ? ' Some of the scan did not fit: the note says what was left out.' : ''));

    if (!res.encrypt) {
      if (addNote(made.text, undefined, res.folder)) done();
      return;
    }
    let sealed = null;
    let over = false; // the dialog has gone: a seal that is still running must leave nothing behind
    const ok = await sealWithNewPassphrase({
      title: 'Encrypt the Nmap note',
      intro: 'The note is encrypted before it is saved. A forgotten passphrase cannot be recovered.',
      submitLabel: 'Create note',
      failureText: 'The note was not created.',
      idPrefix: 'nmapnote',
      sensitive: true,
      plain: () => (over ? null : made.text),
      commit: (keyInfo, cipher, plain) => { if (!over) sealed = { keyInfo, cipher, plain }; },
    });
    over = true;
    if (!ok || !sealed || gone()) return;
    if (addSealedNote(sealed, res.folder)) done();
  }

  /** One after the other: each has its own dialog. importScan does nothing on a locked page. */
  async function importScans(list) {
    for (const file of list) await importScan(file);
  }

  function pickScan() {
    if (appLocked()) return;
    const input = h('input', { type: 'file', hidden: true });
    input.accept = '.xml';
    input.addEventListener('change', () => {
      const file = input.files && input.files[0];
      if (file) importScan(file);
    }, { once: true });
    input.click();
  }

  async function importFiles(files) {
    if (appLocked()) return;
    const gen = M.gen;
    const gone = () => gen !== M.gen || appLocked(); // checked after every wait: nothing joins a locked or cleared page
    let lastId = null;
    let count = 0;
    let textNotes = 0;
    let templatesAdded = 0;
    const scans = []; // Nmap files: each one asks its questions after the other files are in
    for (const file of files.slice(0, 20)) {
      try {
        const ext = store.checkImportFile(file.name, file.size);
        const text = store.decodeImportBytes(await file.arrayBuffer());
        if (gone()) return;
        const type = store.fileTypeOf(ext);
        if (ext === 'xml') {
          if (window.NP.nmap.isNmap(text)) { scans.push(file); continue; }
          store.checkTextSize(file.size);
        }
        if (ext === 'json') {
          // Resolves false when the page was locked or cleared while the backup's images were being re-encoded.
          const mergeIn = async (backup, invalid, theirTemplates) => {
            // Notes that are here already stay as they are: importing a backup again adds only what is missing.
            const { fresh: all, known } = store.splitKnown(S.notes, backup);
            // The backup's images were validated like stored ones. That is not enough to keep them: each image of
            // a plain note is decoded and encoded again, as an added image is (reencodeImported).
            const pictures = all.reduce((sum, n) => sum + (n.cipher ? 0 : imagesOf(n).length), 0);
            if (pictures) toast(`Checking and re-encoding ${plural(pictures, 'picture')} of ${file.name}…`);
            const checked = await reencodeImported(all, gone);
            if (checked === null) return false;
            // Then they have to fit next to the ones already held.
            const fitted = fitImportedImages(checked.notes);
            const incoming = fitted.notes;
            const merged = store.mergeNotes(S.notes, incoming);
            S.notes = merged.notes;
            count += merged.added;
            if (merged.added) lastId = S.notes[S.notes.length - 1].id;
            const lost = invalid + checked.failed + fitted.dropped;
            // The backup's templates join the ones held: a name that exists already (or that a built-in has) is skipped and counted.
            const tm = templates.merge(S.templates, theirTemplates, SLASH_NAMES);
            if (tm.added) { S.templates = tm.templates; templatesAdded += tm.added; }
            toast(`Imported ${merged.added} note${merged.added === 1 ? '' : 's'} from ${file.name}${merged.skipped ? `; ${merged.skipped} skipped because the note limit was reached` : ''}.`
              + (known ? ` ${plural(known, 'note')} ${known === 1 ? 'was' : 'were'} already here and ${known === 1 ? 'was' : 'were'} not added again.` : '')
              + (tm.added ? ` ${plural(tm.added, 'template')} added.` : '')
              + (tm.skipped ? ` ${plural(tm.skipped, 'template')} skipped (a template or a quick insert with that name exists already, or the limit of ${templates.LIMITS.count} was reached).` : '')
              + (checked.kept ? ` ${plural(checked.kept, 'picture')} checked and re-encoded.` : '')
              + (checked.pending ? ` ${plural(checked.pending, 'picture')} of encrypted notes will be checked when the note is first unlocked, and ${checked.pending === 1 ? 'is' : 'are'} not shown before that.` : '')
              + (lost ? ` ${plural(lost, 'picture')} could not be kept (damaged, not a plain PNG or JPEG, or over the limits for images) and ${lost === 1 ? 'was' : 'were'} left out.` : ''), lost ? 'error' : 'info');
            return true;
          };
          const cipher = encryptedBackupIn(text);
          if (cipher) {
            const plain = await unlockBackupDialog(file.name, cipher);
            if (gone()) return;
            if (plain === null) continue; // cancelled
            let incoming;
            const stats = { dropped: 0 };
            try {
              incoming = store.parseBackup(plain, undefined, stats);
            } catch (err) {
              if (!(err instanceof store.StoreError)) throw err;
              throw new store.StoreError('The backup decrypted, but its contents are not a valid CyberPad backup.');
            }
            if (!(await mergeIn(incoming, stats.dropped, stats.templates))) return;
            continue;
          }
          let parsed = null;
          const stats = { dropped: 0 };
          try {
            parsed = store.parseBackup(text, undefined, stats);
          } catch (err) {
            if (!(err instanceof store.StoreError)) throw err;
            // A file that says it is a CyberPad backup but fails validation is reported, never imported as text.
            if (claimsBackup(text)) throw new store.StoreError('That file says it is a CyberPad backup, but it is damaged or not valid, so it was not imported.');
            // Any other JSON (or text that does not parse) is an ordinary file: it becomes a JSON note below.
          }
          if (parsed) {
            if (!(await mergeIn(parsed, stats.dropped, stats.templates))) return;
            continue;
          }
        }
        if (text.length > store.LIMITS.body) throw new store.StoreError('That file is too long for one note.');
        if (S.notes.length >= store.LIMITS.notes) throw new store.StoreError('The note limit has been reached.');
        const n = store.createNote(text);
        n.lang = type ? type.lang : '';
        S.notes.push(n);
        lastId = n.id;
        count++;
        textNotes++;
      } catch (err) {
        if (!(err instanceof store.StoreError)) throw err;
        toast(`${file.name}: ${err.message}`, 'error');
      }
    }
    importScans(scans); // it waits for a file first, so what follows here is done before a dialog opens
    if ((!count && !templatesAdded) || gone()) return;
    persistNow();
    S.meta.clear();
    renderAll();
    if (lastId) openNote(lastId);
    if (files.length === 1 && textNotes === 1) toast(`Imported ${files[0].name}.`);
  }

  // --------------------------------------------------------- linked files
  // Desktop only. A note can be linked to a .txt/.md/.cpnote file that receives every saved change. The page
  // knows only note.file = { linkId, name, format }; the host owns the paths. Encrypted notes go to files as
  // their persisted ciphertext only (filelink.fileTextOf). Logs carry error types, never text or file names.

  const FL = window.NP.filelink;
  const FILE_REASON = { timeout: 'the app did not answer in time', 'too-large': 'the note is too large for a file' };
  const FILE_LABEL = {
    pending: 'Checking file…', unknown: 'File not checked yet', saving: 'Saving to file…', saved: 'Saved to file',
    changed: 'File changed elsewhere', missing: 'File not found',
  };
  const BAR_STATES = ['changed', 'missing', 'failed'];
  const MAX_CHECK_ROUNDS = 3;

  const files = {
    tracker: FL.createTracker(), // note id -> file text last confirmed written, read or opened
    queue: FL.createWriteQueue(writeLinked),
    status: new Map(),    // note id -> { state, reason, paused }; state is a FILE_LABEL key or 'failed'
    outcome: new Map(),   // note id -> outcome of the last write: 'written' | 'conflict' | 'missing' | 'failed'
    lastInput: new Map(), // note id -> time of the last editor input in that note
    manual: new Map(),    // note id -> force flag of a write the user asked for (Save, Retry, Keep mine)
    adopt: new Map(),     // note id -> file text the note adopted, to confirm with a non-forced write of exactly it
    hold: new Set(),      // note ids whose link is moving to a new file (Save as): no writes meanwhile
    ready: false,         // startup checks done: automatic writes and focus checks may run
    started: false,       // the page is ready to open files the host has queued
    checking: false,
    checkAgain: false,
    opening: false,
    openWanted: false,    // the host asked for an openFile that has not been sent yet
    applying: false,      // the page itself is replacing editor text, which is not typing
  };
  const fileUi = { status: null, name: null, state: null, bar: null, text: null, actions: null, key: null };

  const errName = (err) => (err instanceof PlatformError ? err.reason : (err && err.name));
  const noteByLink = (linkId) => S.notes.find((n) => n.file && n.file.linkId === linkId) || null;
  const linkedTo = (id, linkId) => { const n = noteById(id); return !!(n && n.file && n.file.linkId === linkId); };
  const fileStatusOf = (id) => files.status.get(id) || { state: 'unknown', reason: null, paused: false };
  const msSinceInput = (id) => Date.now() - (files.lastInput.get(id) || 0);

  /** A short reason fit to show: the host's own sentence, a FileLinkError message, or a generic phrase. */
  function fileReason(err) {
    if ((err instanceof PlatformError && err.userFacing) || err instanceof FL.FileLinkError) return err.message;
    return FILE_REASON[err instanceof PlatformError ? err.reason : ''] || 'the app could not reach the file';
  }

  function fileTextOrNull(note) {
    try { return FL.fileTextOf(note); } catch (err) {
      if (err instanceof FL.FileLinkError) return null;
      throw err;
    }
  }

  /** Changes not yet confirmed in the file. For encrypted notes a pending or failed seal counts too. */
  function unwritten(note) {
    if (note.cipher && (S.sealTimers.has(note.id) || S.sealing.has(note.id) || S.sealFailed.has(note.id))) return true;
    const text = fileTextOrNull(note);
    return text === null || files.tracker.hasUnwritten(note.id, text);
  }

  /** Automatic writes wait for the user's choice after a conflict, a missing file or an unreadable file. */
  function writesPaused(id) {
    const st = fileStatusOf(id);
    return st.state === 'changed' || st.state === 'missing' || st.paused === true;
  }

  function setFileStatus(id, state, reason = null, paused = false) {
    files.status.set(id, { state, reason, paused });
    if (id === S.activeId) renderFileUi();
  }

  /**
   * The user's note now holds the file's text (reload, "Use the file's version", an equal file at startup or on
   * open). Reading never confirms content on the host, so adopt it with a non-forced write of exactly that text:
   * the host takes the file as it is when the bytes match, and reports a conflict if it changed again meanwhile.
   */
  function adoptFile(note, text) {
    files.adopt.set(note.id, text);
    requestWrite(note.id);
  }

  function confirmInSync(note) {
    const text = fileTextOrNull(note);
    if (text !== null) files.tracker.confirm(note.id, text);
    setFileStatus(note.id, 'saved');
  }

  function forgetFileState(id) {
    files.tracker.forget(id);
    files.status.delete(id);
    files.outcome.delete(id);
    files.manual.delete(id);
    files.adopt.delete(id);
    files.lastInput.delete(id);
  }

  /** Removes the link on the page only; callers tell the host. */
  function dropLink(note) {
    note.file = null;
    forgetFileState(note.id);
    if (note.id === S.activeId) renderFileUi();
  }

  /**
   * Best-effort host unlink; a failure leaves an orphan link that the next startup prune removes. A link the host
   * does not know is already unlinked there, so that is not a failure.
   */
  function forgetHostLink(linkId) {
    platform.unlinkFile(linkId).catch((err) => {
      if (!FL.isUnknownLink(err)) console.error('unlink failed', errName(err));
    });
  }

  function hasUnwrittenFiles() {
    // Paused writes (conflict, missing, damaged or mismatched file) and a link being moved never count as written,
    // whatever the last write's outcome was.
    return platform.isDesktop && S.notes.some((n) => n.file && unwritten(n)
      && (writesPaused(n.id) || files.hold.has(n.id) || files.outcome.get(n.id) !== 'written'));
  }

  // ---- writing

  function requestWrite(id, manual = false, force = false) {
    if (manual) files.manual.set(id, force || files.manual.get(id) === true);
    files.queue.request(id);
  }

  /** The write queue's writer: one write per note at a time. Reports its own failures (the queue ignores them). */
  async function writeLinked(id) {
    const adopting = files.adopt.has(id);
    const adoptText = files.adopt.get(id);
    const manual = adopting || files.manual.has(id);
    const force = !adopting && files.manual.get(id) === true; // an adoption is never forced
    files.manual.delete(id);
    files.adopt.delete(id);
    const note = noteById(id);
    if (!platform.isDesktop || !note || !note.file || files.hold.has(id)) return;
    if (!manual && writesPaused(id)) return;
    // Fail closed: never put plain text into a .cpnote, nor ciphertext into a text file.
    if ((note.file.format === 'cpnote') !== (note.cipher !== null)) {
      setFileStatus(id, 'failed', 'the file format does not match this note', true);
      return;
    }
    let text;
    try {
      text = adopting ? adoptText : FL.fileTextOf(note);
    } catch (err) {
      if (!(err instanceof FL.FileLinkError)) console.error('file write failed', errName(err));
      setFileStatus(id, 'failed', fileReason(err));
      return;
    }
    if (!manual && !files.tracker.hasUnwritten(id, text)) return;
    const { linkId } = note.file;
    setFileStatus(id, 'saving');
    try {
      const outcome = await platform.writeFile(linkId, text, force);
      if (!linkedTo(id, linkId)) return;
      files.outcome.set(id, outcome);
      if (outcome === 'written') {
        // A .cpnote adopted as formatted elsewhere still holds this note: track the note's own text, so no rewrite follows.
        const same = adopting && FL.matchesFile(note, text) ? fileTextOrNull(note) : null;
        files.tracker.confirm(id, same !== null ? same : text);
        setFileStatus(id, 'saved');
      } else {
        setFileStatus(id, outcome === 'conflict' ? 'changed' : 'missing');
      }
    } catch (err) {
      console.error('file write failed', errName(err));
      if (!linkedTo(id, linkId)) return;
      files.outcome.set(id, 'failed');
      setFileStatus(id, 'failed', fileReason(err));
    }
  }

  /** After a successful notes.json save: send every linked note whose file text is not confirmed yet. */
  function syncLinkedFiles(always = false) {
    if (!platform.isDesktop || (!files.ready && !always)) return;
    for (const n of S.notes) {
      if (!n.file || files.hold.has(n.id) || writesPaused(n.id)) continue;
      const text = fileTextOrNull(n);
      if (text !== null && !files.tracker.hasUnwritten(n.id, text)) continue;
      requestWrite(n.id);
    }
  }

  // ---- checking and reloading

  /**
   * Statuses for these links, or null when the check failed. The host refuses a whole batch if one id is
   * unknown to it (for example a racing unlink): then each link is asked alone, and one it refuses reads as missing.
   */
  async function fileStatuses(ids) {
    try {
      return await platform.checkFiles(ids);
    } catch (err) {
      console.error('file check failed', errName(err));
      if (!(err instanceof PlatformError) || err.reason !== 'host') return null;
      if (ids.length === 1) return { [ids[0]]: 'missing' };
    }
    const out = {};
    for (const id of ids) {
      try {
        Object.assign(out, await platform.checkFiles([id]));
      } catch (err) {
        if (err instanceof PlatformError && err.reason === 'host') out[id] = 'missing';
        else console.error('file check failed', errName(err));
      }
    }
    return out;
  }

  /** Puts a file's text into its note: plain text through the edit path (old text into history), .cpnote as a locked cipher. */
  async function replaceWithFileText(note, text) {
    if ((note.file && note.file.format === 'cpnote') !== (note.cipher !== null)) throw new FL.FileLinkError('The file format does not match this note.');
    if (note.cipher) {
      const cipher = FL.parseCpnote(text);
      clearTimeout(S.sealTimers.get(note.id));
      S.sealTimers.delete(note.id);
      const sealing = S.sealing.get(note.id);
      if (sealing) await sealing; // a seal finishing later must not overwrite the file's version
      if (!noteById(note.id) || !note.cipher) throw new FL.FileLinkError('The note changed while the file was read.');
      // A sensitive dialog closes on any lock; another one only when it may show this note's old plaintext.
      if (finishCurrentDialog && (dialogSensitive || note.id === S.activeId)) finishCurrentDialog(null);
      note.cipher = cipher;
      note.body = '';
      note.history = [];
      note.updated = Date.now();
      S.keys.delete(note.id);
      S.plain.delete(note.id);
      S.imgPlain.delete(note.id); // locked again: its decrypted images go, and their blob addresses
      imageUrls.releaseNote(note.id);
      S.meta.delete(note.id);
      S.sealFailed.delete(note.id);
      if (ref.id === note.id) emptyRef(); // the note is locked again: its old text leaves the reference pane at once
      closeWiki();
      persistNow();
      if (note.id === S.activeId) { closeSlash(); renderAll(); } else {
        renderList();
        if (!$('outline').hidden) renderPreview();
      }
    } else {
      if (text.length > store.LIMITS.body) throw new FL.FileLinkError('That file is too long for one note.');
      replaceNoteBody(note, text);
    }
    adoptFile(note, text);
  }

  function replaceNoteBody(note, text) {
    const now = Date.now();
    note.history = store.addSnapshot(note.history, note.body, now, true);
    if (note.id === S.activeId && isEditable(note)) {
      files.applying = true;
      try { replaceRange(0, els.editor.value.length, text, 0); } finally { files.applying = false; }
    }
    note.body = text;
    note.updated = now;
    persistNow();
    if (note.id === S.activeId) {
      renderEditor();
      renderPreview();
      updateStatus();
      runSecretScan();
      if (!els.findbar.hidden) computeMatches();
    }
    renderList();
    renderTags();
  }

  function damagedFile(note, err) {
    setFileStatus(note.id, 'failed', err.message, true);
    toast(`Not saved to file: ${err.message}`, 'error');
  }

  /** Reads the linked file into the note. `silent` (a focus check) backs off to the conflict bar if the note changed meanwhile. */
  async function reloadFromFile(note, linkId, silent) {
    let res;
    try {
      res = await platform.readFile(linkId);
    } catch (err) {
      console.error('file read failed', errName(err));
      if (!silent && linkedTo(note.id, linkId)) toast(`The file could not be read: ${fileReason(err)}`, 'error');
      return false;
    }
    if (!linkedTo(note.id, linkId)) return false;
    const { name } = note.file;
    if (res.missing) { setFileStatus(note.id, 'missing'); return false; }
    if (FL.matchesFile(note, res.text)) { adoptFile(note, res.text); return true; }
    if (silent && FL.decide({ status: 'changed', hasUnwritten: unwritten(note), msSinceInput: msSinceInput(note.id) }) !== 'reload') {
      setFileStatus(note.id, 'changed');
      return false;
    }
    try {
      await replaceWithFileText(note, res.text);
    } catch (err) {
      if (!(err instanceof FL.FileLinkError)) throw err;
      damagedFile(note, err);
      return false;
    }
    if (silent) toast(`Reloaded ${name} from disk.`);
    return true;
  }

  async function actOnStatus(note, linkId, status) {
    if (!linkedTo(note.id, linkId) || !status || status === 'unknown') return;
    if (status === 'ok') {
      // The file is there and unchanged: a missing or unchecked link can resume.
      if (['missing', 'unknown', 'pending'].includes(fileStatusOf(note.id).state)) {
        if (unwritten(note)) { setFileStatus(note.id, 'unknown'); requestWrite(note.id); } else setFileStatus(note.id, 'saved');
      }
      return;
    }
    const decision = FL.decide({ status, hasUnwritten: unwritten(note), msSinceInput: msSinceInput(note.id) });
    if (decision === 'missing') setFileStatus(note.id, 'missing');
    else if (decision === 'conflict') setFileStatus(note.id, 'changed');
    else if (decision === 'reload') await reloadFromFile(note, linkId, true);
  }

  /** On window focus: check every linked file and act per decide(). One check at a time; a request meanwhile runs once more. */
  async function checkLinkedFiles() {
    if (!platform.isDesktop || !files.ready) return;
    if (files.checking) { files.checkAgain = true; return; }
    files.checking = true;
    try {
      for (let round = 0; round < MAX_CHECK_ROUNDS; round++) {
        files.checkAgain = false;
        const pairs = S.notes.filter((n) => n.file).map((n) => [n, n.file.linkId]);
        if (!pairs.length) break;
        const statuses = await fileStatuses(pairs.map(([, linkId]) => linkId));
        if (statuses) for (const [n, linkId] of pairs) await actOnStatus(n, linkId, statuses[linkId]);
        if (!files.checkAgain) break;
      }
    } catch (err) {
      console.error('file check failed', errName(err));
    } finally {
      files.checking = false;
    }
  }

  /** Startup: prune orphan links, then seed each linked note's state from its file, one at a time. */
  async function startLinkedFiles(source) {
    if (!platform.isDesktop) return;
    const fromDisk = source === 'main' || source === 'backup';
    const pairs = S.notes.filter((n) => n.file).map((n) => [n, n.file.linkId]);
    try {
      if (fromDisk && S.storageOk) {
        try {
          await platform.pruneLinks([...new Set(pairs.map(([, linkId]) => linkId))]);
        } catch (err) {
          console.error('link prune failed', errName(err));
        }
      }
      if (fromDisk && pairs.length) await seedLinkedFiles(pairs, source);
    } catch (err) {
      console.error('file check failed', errName(err));
    } finally {
      files.ready = true;
      syncLinkedFiles();
    }
  }

  async function seedLinkedFiles(pairs, source) {
    for (const [n] of pairs) setFileStatus(n.id, 'pending');
    const statuses = await fileStatuses(pairs.map(([, linkId]) => linkId));
    for (const [n, linkId] of pairs) {
      if (!linkedTo(n.id, linkId)) continue;
      const status = statuses ? statuses[linkId] : undefined;
      if (status === 'missing') setFileStatus(n.id, 'missing');
      else if (status === 'ok' || status === 'changed') await seedOne(n, linkId, status, source);
      if (linkedTo(n.id, linkId) && fileStatusOf(n.id).state === 'pending') setFileStatus(n.id, 'unknown');
    }
  }

  /** Reads one linked file at startup and acts per FL.seedAction (after a backup restore, never writes over a different file). */
  async function seedOne(note, linkId, status, source) {
    let res;
    try {
      res = await platform.readFile(linkId);
    } catch (err) {
      console.error('file read failed', errName(err));
      return;
    }
    if (!linkedTo(note.id, linkId)) return;
    const equal = !res.missing && FL.matchesFile(note, res.text);
    let matchesLast;
    if (!res.missing && status === 'changed' && !equal && source === 'main') matchesLast = await noteMatchesLastWrite(note, linkId);
    if (!linkedTo(note.id, linkId)) return;
    const action = FL.seedAction({ status: res.missing ? 'missing' : status, equal, source, matchesLast });
    if (action === 'missing') setFileStatus(note.id, 'missing');
    else if (action === 'confirm') confirmInSync(note); // the file still holds what CyberPad last wrote or adopted
    else if (action === 'adopt') adoptFile(note, res.text); // changed elsewhere to exactly the note's text: adopt it
    else if (action === 'write') { setFileStatus(note.id, 'unknown'); requestWrite(note.id); } // the note is newer, e.g. a close timed out
    else if (action === 'reload') await reloadAtStartup(note, res.text);
    else if (action === 'conflict') setFileStatus(note.id, 'changed');
  }

  /**
   * Asks the host whether the note's text is exactly what CyberPad last wrote to this file (or the user adopted). True
   * means the note has nothing unwritten, so a file edited while CyberPad was closed can be taken silently. Any failure
   * or a change to the note while asking is false (the conflict bar then asks).
   */
  async function noteMatchesLastWrite(note, linkId) {
    const text = fileTextOrNull(note);
    if (text === null) return false;
    try {
      const match = await platform.matchesLastWrite(linkId, text);
      if (match !== true || !linkedTo(note.id, linkId) || fileTextOrNull(note) !== text) return false;
      // An encrypted note unlocked and edited meanwhile has plaintext not yet sealed into its cipher.
      return !(note.cipher && (S.sealTimers.has(note.id) || S.sealing.has(note.id) || S.sealFailed.has(note.id)));
    } catch (err) {
      console.error('last write check failed', errName(err));
      return false;
    }
  }

  /** The silent reload at startup: the file's text replaces the note's; adoption (a non-forced write) confirms it. */
  async function reloadAtStartup(note, text) {
    const { name } = note.file;
    try {
      await replaceWithFileText(note, text);
    } catch (err) {
      if (!(err instanceof FL.FileLinkError)) throw err;
      damagedFile(note, err);
      return;
    }
    toast(`Reloaded ${name} from disk.`);
  }

  // ---- commands

  /** Ctrl+S on the desktop: save notes.json, then write a linked note now, or choose a file for an unlinked one. */
  function saveCommand() {
    const note = active();
    flushSeals().then(() => saveNow()).then((ok) => {
      if (ok && S.settings.saveConfirmations) toast('Saved.');
      if (!note || !noteById(note.id)) return undefined;
      if (note.file) { requestWrite(note.id, true, false); return undefined; }
      return saveAsFileFor(note);
    });
  }

  function suggestedNameFor(note, format, copy) {
    const current = note.file && note.file.format === format ? note.file.name : null;
    if (!copy && current && current.length <= 120) return current;
    const title = titleOf(note);
    // ".env" or ".gitignore" as a title: keep the leading dot, so the host's dot-file rule gives ".env", not "env.env".
    if (!copy && title.length > 1 && title[0] === '.' && FL.formatsFor(note).includes(title.slice(1).toLowerCase())) return title.toLowerCase();
    return FL.suggestedFileName(copy ? `${title} copy` : title, format);
  }

  function reportFileError(err, prefix) {
    console.error('file action failed', errName(err));
    if (err instanceof PlatformError && err.userFacing && err.linkId) {
      const holder = noteByLink(err.linkId) || restorePendingHolding(err.linkId);
      toast('That file is already linked to another note.', 'error', holder ? [{ label: 'Show it', fn: () => openNote(holder.id) }] : null);
    } else {
      toast(`${prefix}: ${fileReason(err)}`, 'error');
    }
  }

  /**
   * Save as file…: link the note to a file the user picks (on a linked note the link moves; the old file stays).
   * With `copy`, the file is a one-off copy and the note keeps its current link.
   */
  async function saveAsFileFor(note, { copy = false } = {}) {
    if (!platform.isDesktop || !note || !noteById(note.id) || files.hold.has(note.id)) return;
    await flushSeals();
    if (S.sealFailed.has(note.id)) { toast('The latest changes could not be encrypted, so they were not saved to a file. Press Ctrl+S to retry.', 'error'); return; }
    // The host's dialog offers this type first, then every supported type; the reply says what the user picked.
    // The type the note is linked to now comes first, when it still fits the note; else the language's own.
    const linked = note.file && FL.formatsFor(note).includes(note.file.format) ? note.file.format : null;
    const format = linked || store.defaultExtFor(note);
    if (!noteById(note.id) || !FL.formatsFor(note).includes(format)) return;
    let relinkId = !copy && note.file ? note.file.linkId : null;
    files.hold.add(note.id);
    try {
      if (relinkId) await files.queue.idle(); // the write in flight to the old file finishes first
      const suggestedName = suggestedNameFor(note, format, copy);
      let text;
      let res;
      for (let attempt = 0; ; attempt++) {
        // Re-check after every await: the note may have been deleted, encrypted, decrypted or unlinked meanwhile,
        // and plain text must never go into a .cpnote (nor ciphertext into a text file).
        const linkNow = note.file ? note.file.linkId : null;
        if (!noteById(note.id) || !FL.formatsFor(note).includes(format) || (!copy && relinkId !== linkNow)) {
          toast('The note changed before it could be saved, so nothing was saved. Try again.', 'error');
          return;
        }
        text = FL.fileTextOf(note);
        try {
          res = await platform.saveAsFile({ format, suggestedName, text, relinkId });
          break;
        } catch (err) {
          // The host does not know this link (stale): drop it, then save as a new link once.
          // The re-check above then refuses if the note was linked elsewhere meanwhile.
          if (!relinkId || attempt > 0 || !FL.isUnknownLink(err)) throw err;
          if (linkedTo(note.id, relinkId)) {
            dropLink(note);
            persistNow();
            renderList();
            updateStatus();
          }
          relinkId = null;
        }
      }
      if (!res.linked) return;
      if (copy) {
        forgetHostLink(res.linkId); // a copy is not linked: the note stays with its own file
        toast(`Saved a copy as ${res.name}.`);
        return;
      }
      if (!noteById(note.id) || !FL.formatsFor(note).includes(res.format)) { forgetHostLink(res.linkId); return; }
      note.file = { linkId: res.linkId, name: res.name, format: res.format };
      // Saved under another type than offered: the note's mode follows it, unless the user set the language by hand.
      const type = store.fileTypeOf(res.format);
      const modeChanged = res.format !== format && !note.cipher && !langByHand.has(note.id) && !!type && type.lang !== note.lang;
      if (modeChanged) note.lang = type.lang;
      files.tracker.confirm(note.id, text);
      files.outcome.set(note.id, 'written');
      setFileStatus(note.id, 'saved');
      persistNow();
      if (modeChanged) refreshAfterLang(note);
      renderList();
      updateStatus();
      const now = note.lang === '' ? 'Markdown' : ((codeedit.language(note.lang) || {}).name || note.lang);
      toast(`Saved to ${res.name}. Every change now goes to this file too.${modeChanged ? ` It is now a ${now} note.` : ''}`);
    } catch (err) {
      if (err instanceof FL.FileLinkError) toast(`Not saved to file: ${err.message}`, 'error');
      else reportFileError(err, 'Not saved to file');
    } finally {
      files.hold.delete(note.id);
      syncLinkedFiles();
    }
  }

  /** After encrypting a note that was linked to a .txt/.md file: that file still holds plain text. */
  async function noticePlainFileLeft(note, file) {
    const choice = await showDialog({
      title: 'Note encrypted',
      body: [h('p', null, `Only the encrypted copy is saved. The note is no longer linked to ${file.name}, which still holds the last saved text as plain text. CyberPad never deletes your files, so delete it yourself if you no longer need it.`)],
      actions: [
        { label: 'Close', value: null },
        { label: 'Save as encrypted file…', value: 'save', className: 'btn-primary' },
      ],
    });
    if (choice === 'save') saveAsFileFor(note);
  }

  async function unlinkActive() {
    const note = active();
    if (!platform.isDesktop || !note || !note.file) return;
    const { linkId, name } = note.file;
    dropLink(note); // on the page first, so nothing more is written
    persistNow();
    renderList();
    updateStatus();
    forgetHostLink(linkId);
    toast(`Unlinked from ${name}. The note and the file both stay.`);
  }

  async function revealActive() {
    const note = active();
    if (!platform.isDesktop || !note || !note.file) return;
    try {
      await platform.revealFile(note.file.linkId);
    } catch (err) {
      reportFileError(err, 'The file could not be shown');
    }
  }

  async function useFileVersion(id, linkId) {
    const note = noteById(id);
    if (!linkedTo(id, linkId)) return;
    const ok = await reloadFromFile(note, linkId, false);
    if (!ok) return;
    toast(note.cipher
      ? 'The note now holds the file’s version. Unlock it with that version’s passphrase.'
      : 'The note now holds the file’s version. The text it replaced is in the version history.');
  }

  /** Reads the linked plain-text file on disk via the existing readFile bridge and opens a sensitive diff modal. */
  async function viewLinkedFileDiff(id, linkId) {
    if (!platform.isDesktop || appLocked()) return;
    const note = noteById(id);
    if (!linkedTo(id, linkId) || !isEditable(note) || note.cipher || note.file.format === 'cpnote') return;
    const gen = M.gen;
    const lgen = lockGen;
    let res;
    try {
      res = await platform.readFile(linkId);
    } catch (err) {
      console.error('file read failed', errName(err));
      if (linkedTo(id, linkId) && !appLocked() && gen === M.gen && lgen === lockGen) {
        toast(`The file could not be read: ${fileReason(err)}`, 'error');
      }
      return;
    }
    if (gen !== M.gen || lgen !== lockGen || appLocked() || !linkedTo(id, linkId)) return;
    const cur = noteById(id);
    if (!isEditable(cur) || cur.cipher || cur.file.format === 'cpnote') return;
    if (res.missing) {
      setFileStatus(cur.id, 'missing');
      toast(`${cur.file.name} can’t be found on disk.`, 'error');
      return;
    }
    if (typeof res.text !== 'string') return;
    const currentBody = bodyOf(cur);
    if (typeof currentBody !== 'string') return;
    const viewEl = diffview.buildDiffView(diff.diffLines(currentBody, res.text), {
      leftLabel: 'Current in CyberPad',
      rightLabel: 'File on disk',
    });
    const choice = await showDialog({
      title: `Changes in ${cur.file.name}`,
      className: 'wide diff-modal',
      sensitive: true,
      body: [viewEl],
      actions: [
        { label: 'Close', value: null },
        { label: "Use the file's version", value: 'use-file', className: 'btn-primary' },
      ],
    });
    if (choice !== 'use-file') return;
    if (gen !== M.gen || lgen !== lockGen || appLocked() || !linkedTo(id, linkId)) return;
    const after = noteById(id);
    if (!isEditable(after) || after.cipher || after.file.format === 'cpnote') return;
    await useFileVersion(id, linkId);
  }

  // ---- local folder navigation and session-only browser links
  function reportDiskError(error) {
    if (platform.isDesktop) { reportFileError(error, 'Workspace'); return; }
    const reason = error instanceof store.StoreError ? error.message
      : error.name === 'NotAllowedError' ? 'Allow file access to use this workspace.'
        : 'Could not access this item. Refresh the folder or choose it again.';
    toast(reason, 'error');
  }

  const disk = directoryUI.create({
    platform, locked: appLocked, showDialog, toast, report: reportDiskError, open: openDiskEntry,
    canCreate: () => {
      if (S.notes.length < store.LIMITS.notes) return true;
      toast('Delete a note to make room before creating a file.', 'error');
      return false;
    },
    reveal: () => {
      if (els.app.classList.contains('zen')) toggleZen();
      if (narrow.matches) setDrawer(true);
      else if (!S.settings.sidebar) toggleSidebar();
    },
  });

  async function openDiskEntry(entry, live) {
    if (platform.isDesktop) {
      if (files.opening) { toast('Please wait for the other file to open.'); return; }
      return runOpen(entry.token, live);
    }
    for (const [id, link] of browserLinks) {
      if (link.file.name !== entry.name || !await link.handle.isSameEntry(entry.handle)) continue;
      if (!live()) return;
      if (browserLinks.get(id) === link && noteById(id)) { openNote(id); return; }
    }
    const link = await directory.readBrowserFile(entry.handle);
    if (!live()) return;
    const known = directory.noteForFile(S.notes, link, (n) => !browserLinks.has(n.id));
    if (known) {
      const { note } = known;
      const choice = known.same ? 'link' : await showDialog({
        title: `Open ${entry.name}`,
        sensitive: true,
        body: [h('p', null, `This file was last opened or saved with the note “${titleOf(note)}”, which has changed since. Continue with that note, whose text you can then save to the file, or open the file as a new note.`)],
        actions: [
          { label: 'Cancel', value: null },
          { label: 'Open as a new note', value: 'new' },
          { label: 'Continue with that note', value: 'link', className: 'btn-primary' },
        ],
      });
      if (!choice || !live()) return;
      if (choice === 'link') {
        if (noteById(note.id) !== note || note.cipher || browserLinks.has(note.id)) return;
        linkBrowserFile(note, link);
        openNote(note.id);
        toast(`${entry.name} is linked to this note again. Use Ctrl+S to write changes to the file.`);
        return;
      }
    }
    S.tag = null;
    const note = addNote(link.body, 0, '', link.lang);
    if (!note) return;
    linkBrowserFile(note, link);
    renderBrowserFile();
    renderList();
    toast('Opened ' + entry.name + '. Use Ctrl+S to write changes to this file.');
  }

  /** The hash is kept with the note, so that the file finds it again after a reload (the link itself is not kept). */
  function linkBrowserFile(note, link) {
    browserLinks.set(note.id, link);
    rememberDisk(note, link);
  }

  function rememberDisk(note, link) {
    if (note.diskHash === link.digest) return;
    note.diskHash = link.digest;
    persistNow();
  }

  const DISK_LABEL = {
    saving: (name) => `${name} · Saving…`,
    saved: (name) => `${name} · Saved to disk`,
    unsaved: (name) => `${name} · Not saved to disk yet: Ctrl+S saves it`,
    changed: (name) => `${name} was changed outside CyberPad. Choose which version to keep.`,
    missing: (name) => `${name} can’t be found. It may have been moved, renamed or deleted. The note is safe in CyberPad.`,
  };

  function renderBrowserFile() {
    if (platform.isDesktop) return;
    const bar = $('browser-file');
    const link = browserLinks.get(S.activeId);
    const note = active();
    bar.hidden = !link || !note;
    if (bar.hidden) { bar.firstElementChild.textContent = ''; return; }
    const state = link.saving ? 'saving' : directory.diskState(link, note.body);
    const label = DISK_LABEL[state](link.file.name);
    if (bar.firstElementChild.textContent !== label) bar.firstElementChild.textContent = label;
    bar.dataset.state = state;
    const changed = state === 'changed';
    $('save-browser-file').hidden = changed;
    $('save-browser-file').disabled = !!link.saving;
    for (const id of ['keep-browser-file', 'use-browser-file', 'diff-browser-file']) $(id).hidden = !changed;
  }

  /** Looks at the open note's file on disk, so a change made elsewhere shows before the next save. */
  async function checkBrowserLink() {
    const link = browserLinks.get(S.activeId);
    if (!link || link.saving || appLocked()) return;
    try {
      await directory.checkBrowserFile(link);
    } catch (err) {
      console.error('file check failed', errName(err)); // access not granted again yet: saving asks for it
    }
    renderBrowserFile();
  }

  /** What the conflict buttons act on: the open note and its link, as long as both stay as they are. */
  function browserConflict() {
    const note = active();
    const link = browserLinks.get(S.activeId);
    if (!link || link.saving || !isEditable(note) || note.cipher || appLocked()) return null;
    const { body } = note;
    return { note, link, live: () => !appLocked() && active() === note && !note.cipher && note.body === body && browserLinks.get(note.id) === link };
  }

  function keepBrowserVersion() {
    const c = browserConflict();
    if (!c) return;
    directory.keepMine(c.link);
    saveBrowserFile();
  }

  async function useDiskVersion() {
    const c = browserConflict();
    if (!c) return;
    try {
      const read = await directory.readBrowserFile(c.link.handle);
      if (!c.live()) return;
      replaceNoteBody(c.note, read.body);
      directory.takeDisk(c.link, read);
      rememberDisk(c.note, c.link);
      toast('The note now holds the file’s version. The text it replaced is in the version history.');
    } catch (err) {
      if (c.live()) reportDiskError(err);
    }
    renderBrowserFile();
  }

  async function viewDiskDiff() {
    const c = browserConflict();
    if (!c) return;
    let read;
    try { read = await directory.readBrowserFile(c.link.handle); } catch (err) {
      if (c.live()) reportDiskError(err);
      return;
    }
    if (!c.live()) return;
    const choice = await showDialog({
      title: `Changes in ${c.link.file.name}`,
      className: 'wide diff-modal',
      sensitive: true,
      body: [diffview.buildDiffView(diff.diffLines(c.note.body, read.body), { leftLabel: 'Current in CyberPad', rightLabel: 'File on disk' })],
      actions: [
        { label: 'Close', value: null },
        { label: "Use the file's version", value: 'use-file', className: 'btn-primary' },
      ],
    });
    if (choice === 'use-file' && c.live()) await useDiskVersion();
  }

  async function saveBrowserFile() {
    const note = active();
    const link = browserLinks.get(S.activeId);
    if (!link || link.saving || !note || note.cipher || appLocked()) return;
    const text = note.body;
    const valid = () => !appLocked() && !note.cipher && noteById(note.id) === note &&
      browserLinks.get(note.id) === link && note.body === text;
    link.saving = true;
    renderBrowserFile();
    try {
      persistNow();
      const saved = await directory.writeBrowserFile(link, text, valid);
      if (!appLocked() && browserLinks.get(note.id) === link) {
        if (saved) rememberDisk(note, link);
        if (saved) toast('Saved ' + link.file.name + '.' + (imagesOf(note).length ? ' Images stay in CyberPad.' : ''));
        else toast('The note changed. Save again to update the file.', 'error');
      }
    } catch (error) {
      if (!appLocked() && browserLinks.get(note.id) === link) reportDiskError(error);
    } finally {
      link.saving = false;
      renderBrowserFile();
    }
  }

  // ---- opening

  function openFileCommand() {
    if (!platform.isDesktop || files.opening || appLocked()) return;
    runOpen();
  }

  /** Host-queued opens (command line, second instance): one openFile per request, never while a CyberPad dialog is open. */
  function drainOpens() {
    if (!files.openWanted || !files.started || files.opening || appLocked()) return;
    if (els.modal.open || els.palette.open) return; // retried when that dialog closes
    files.openWanted = false;
    runOpen();
  }

  async function runOpen(token = null, live = () => true) {
    files.opening = true;
    try {
      const res = await platform.openFile(token);
      if (res.opened && !live()) {
        if (!res.alreadyLinked) forgetHostLink(res.linkId);
        return;
      }
      if (res.opened) await adoptOpened(res);
    } catch (err) {
      if (live()) reportFileError(err, 'Not opened');
    } finally {
      files.opening = false;
      setTimeout(drainOpens, 0);
    }
  }

  async function adoptOpened(res) {
    if (M.locked) {
      // The page locked while the file was being opened: nothing joins a cleared page.
      if (!res.alreadyLinked) forgetHostLink(res.linkId);
      return;
    }
    if (res.alreadyLinked) {
      const holder = noteByLink(res.linkId) || restorePendingHolding(res.linkId);
      if (holder) { await showOpenedNote(holder, res); return; }
    }
    if (S.notes.length >= store.LIMITS.notes) {
      toast(`You have reached ${store.LIMITS.notes} notes, so ${res.name} was not opened. Delete some to make room.`, 'error');
      if (!res.alreadyLinked) forgetHostLink(res.linkId);
      return;
    }
    let note;
    try {
      note = FL.noteFromFile(res);
    } catch (err) {
      if (!(err instanceof FL.FileLinkError)) throw err;
      toast(`${res.name} was not opened: ${err.message}`, 'error');
      if (!res.alreadyLinked) forgetHostLink(res.linkId);
      return;
    }
    S.notes.push(note);
    confirmInSync(note);
    S.query = '';
    els.search.value = '';
    openNote(note.id);
    renderTags();
    persistNow();
    toast(note.cipher ? `Opened ${res.name}. Unlock it with its passphrase.` : `Opened ${res.name}. Every change is saved to it too.`);
  }

  /** The opened file is already linked to a note: show that note, and bring in the file's text if it changed. */
  async function showOpenedNote(note, res) {
    openNote(note.id);
    if (FL.matchesFile(note, res.text)) { adoptFile(note, res.text); return; }
    if (FL.decide({ status: 'changed', hasUnwritten: unwritten(note), msSinceInput: msSinceInput(note.id) }) !== 'reload') {
      setFileStatus(note.id, 'changed');
      return;
    }
    try {
      await replaceWithFileText(note, res.text);
      toast(`Reloaded ${res.name} from disk.`);
    } catch (err) {
      if (!(err instanceof FL.FileLinkError)) throw err;
      damagedFile(note, err);
    }
  }

  // ---- status line and file bar

  function setupFileUi() {
    if (!platform.isDesktop) return;
    fileUi.name = h('span', { class: 'st-file-name' });
    fileUi.state = h('span', { class: 'st-file-state' });
    fileUi.status = h('span', { class: 'st st-file', hidden: true }, fileUi.name, fileUi.state);
    els.stSave.after(fileUi.status);
    fileUi.text = h('span', { class: 'alert-text' });
    fileUi.actions = h('span', { class: 'alert-actions' });
    fileUi.bar = h('div', { class: 'alertbar filebar', role: 'alert', hidden: true },
      h('span', { class: 'filebar-mark', 'aria-hidden': 'true' }, '⇄'), fileUi.text, fileUi.actions);
    els.secretAlert.after(fileUi.bar);
  }

  const fileLabel = (st) => (st.state === 'failed' ? `Not saved to file: ${st.reason || 'unexpected error'}` : FILE_LABEL[st.state] || FILE_LABEL.unknown);

  function renderFileUi() {
    if (!fileUi.status) return;
    const note = active();
    if (!note || !note.file) {
      fileUi.status.hidden = true;
      fileUi.bar.hidden = true;
      fileUi.key = null;
      return;
    }
    const st = fileStatusOf(note.id);
    const label = fileLabel(st);
    fileUi.status.hidden = false;
    fileUi.status.dataset.state = st.state;
    if (fileUi.name.textContent !== note.file.name) fileUi.name.textContent = note.file.name;
    if (fileUi.state.textContent !== label) fileUi.state.textContent = label;
    const canDiff = isEditable(note) && !note.cipher && note.file.format !== 'cpnote';
    const key = BAR_STATES.includes(st.state) ? [note.id, note.file.linkId, note.file.name, st.state, st.reason, canDiff].join('\u0000') : null;
    if (key === fileUi.key) return;
    fileUi.key = key;
    if (!key) { fileUi.bar.hidden = true; fileUi.actions.replaceChildren(); return; }
    const { id } = note;
    const { linkId, name } = note.file;
    const act = (text, fn) => {
      const b = h('button', { type: 'button', class: 'chip' }, text);
      b.addEventListener('click', () => runBarAction(fn));
      return b;
    };
    const saveAs = act('Save as file…', () => saveAsFileFor(noteById(id)));
    const retry = act('Retry', () => { if (linkedTo(id, linkId)) requestWrite(id, true, false); });
    if (st.state === 'changed') {
      fileUi.text.textContent = `${name} was changed outside CyberPad. Choose which version to keep.`;
      const barButtons = [
        act('Keep mine', () => { if (linkedTo(id, linkId)) requestWrite(id, true, true); }),
        act("Use the file's version", () => useFileVersion(id, linkId)),
      ];
      if (canDiff) barButtons.push(act('View diff', () => viewLinkedFileDiff(id, linkId)));
      barButtons.push(act('Save mine as a copy…', () => saveAsFileFor(noteById(id), { copy: true })));
      fileUi.actions.replaceChildren(...barButtons);
    } else if (st.state === 'missing') {
      fileUi.text.textContent = `${name} can’t be found. It may have been moved, renamed or deleted. The note is safe in CyberPad, and CyberPad never recreates the file. If the file comes back unchanged, saving to it resumes on its own.`;
      fileUi.actions.replaceChildren(saveAs, act('Unlink', () => { if (linkedTo(id, linkId)) unlinkActive(); }), retry);
    } else {
      fileUi.text.textContent = `${label}${/[.!?]$/.test(label) ? '' : '.'} The note is safe in CyberPad.`;
      fileUi.actions.replaceChildren(retry, saveAs);
    }
    fileUi.bar.hidden = false;
  }

  /** Runs a file bar action with its buttons disabled, so a double click can't start it twice. */
  function runBarAction(fn) {
    const buttons = [...fileUi.actions.querySelectorAll('button')];
    buttons.forEach((b) => { b.disabled = true; });
    Promise.resolve()
      .then(fn)
      .catch((err) => console.error('file action failed', errName(err)))
      .finally(() => {
        buttons.forEach((b) => { b.disabled = false; });
        fileUi.key = null;
        renderFileUi();
      });
  }

  function wireFileEvents() {
    if (!platform.isDesktop) return;
    window.addEventListener('focus', () => { checkLinkedFiles(); });
    // Host-queued opens wait for CyberPad's own dialogs.
    els.modal.addEventListener('close', () => setTimeout(drainOpens, 0));
    els.palette.addEventListener('close', () => setTimeout(drainOpens, 0));
  }

  // ---------------------------------------------------------------- timer

  function startTimer(minutes, label) {
    stopTimer(true);
    S.timer = { end: Date.now() + minutes * 60000, label, id: setInterval(tickTimer, 1000) };
    tickTimer();
    toast(`${label} timer started: ${minutes} minutes.`);
  }

  function tickTimer() {
    if (!S.timer) return;
    const left = S.timer.end - Date.now();
    if (left <= 0) {
      const { label } = S.timer;
      stopTimer(true);
      sound.chime();
      toast(label === 'Focus' ? 'Focus session done. Take a short break.' : 'Break is over.');
      return;
    }
    const m = Math.floor(left / 60000);
    const s = Math.floor((left % 60000) / 1000);
    els.stTimer.textContent = `${S.timer.label} ${m}:${String(s).padStart(2, '0')}`;
    els.stTimer.hidden = false;
  }

  function stopTimer(silent) {
    if (S.timer) clearInterval(S.timer.id);
    const had = !!S.timer;
    S.timer = null;
    els.stTimer.hidden = true;
    if (!silent && had) toast('Timer stopped.');
  }

  // ---------------------------------------------------------------- toast

  /** `actions` is an optional list of { label, fn } shown as buttons; a click closes the toast and runs fn. */
  function toast(message, kind = 'info', actions = null) {
    // While the app is locking or locked no message is shown or announced: a toast may name a note or a file.
    if (appLocked()) return h('div');
    const t = h('div', { class: kind === 'error' ? 'toast error' : 'toast' }, message);
    const buttons = Array.isArray(actions) ? actions.slice(0, 3) : [];
    if (buttons.length) {
      t.classList.add('has-actions');
      const row = h('span', { class: 'toast-actions' });
      for (const a of buttons) {
        const b = h('button', { type: 'button', class: 'chip' }, a.label);
        b.addEventListener('click', () => { t.remove(); a.fn(); });
        row.append(b);
      }
      t.append(row);
    }
    els.toasts.append(t);
    while (els.toasts.children.length > 4) els.toasts.firstElementChild.remove();
    setTimeout(() => t.remove(), buttons.length ? 12000 : (kind === 'error' ? 7000 : 3500));
    return t;
  }

  /** Said of a copy whose text is known not to come from an encrypted note: a plain note in the reference pane, or a file in the hex view. */
  const NOT_FROM_NOTE = 'plain';

  /**
   * `fromEncrypted`: true when the text came from an encrypted note other than the open one, so the clipboard is
   * cleared all the same; NOT_FROM_NOTE when it is known not to come from an encrypted note, so no clear is
   * scheduled and nothing says "encrypted" even while an encrypted note is in the editor; false (the default): the
   * note in the editor decides, which is the conservative rule for everything copied from the editor or its dialogs.
   */
  function copyText(text, fromEncrypted = false) {
    if (!navigator.clipboard) { toast('Copying is not available here. Select the text and press Ctrl+C.', 'error'); return; }
    navigator.clipboard.writeText(text).then(
      () => { if (!noteSensitiveCopy(fromEncrypted)) toast('Copied to the clipboard.'); },
      (err) => { console.error('copy failed', errName(err)); toast('Copy failed. Select the text and press Ctrl+C.', 'error'); },
    );
  }

  // Text copied while an unlocked encrypted note is open is cleared from the
  // clipboard after CLIP_CLEAR_MS. Browsers only allow clipboard writes while the
  // page has focus, so a clear that comes due in the background runs on return.
  // The clipboard is never read: it is overwritten even if something else was
  // copied since, which is the documented trade-off.
  const CLIP_CLEAR_MS = 30000;
  const clip = { pending: false, timer: 0 };

  /** Call after any copy. Returns true when a clear was scheduled (and announced). */
  function noteSensitiveCopy(force = false) {
    const note = active();
    if (!S.settings.clearClipboard) return false;
    if (force === NOT_FROM_NOTE) return false; // known not to come from an encrypted note: no clear, and no such message
    if (force !== true && (!note || !note.cipher || isLocked(note))) return false; // only a literal true forces (never an Event)
    const first = !clip.pending;
    clip.pending = true;
    clearTimeout(clip.timer);
    clip.timer = setTimeout(() => { clip.timer = 0; clearClipboardNow(); }, CLIP_CLEAR_MS);
    if (first) toast(`Copied from an encrypted note. The clipboard is cleared in ${CLIP_CLEAR_MS / 1000} seconds.`);
    return true;
  }

  async function clearClipboardNow() {
    if (!clip.pending || !navigator.clipboard || !document.hasFocus()) return; // retried on focus
    clearTimeout(clip.timer);
    clip.timer = 0;
    try {
      await navigator.clipboard.writeText('');
      clip.pending = false;
      toast('Clipboard cleared. It held text from an encrypted note.');
    } catch (err) {
      // NotAllowedError means the page lost focus mid-call; the focus handler retries.
      if (!(err && err.name === 'NotAllowedError')) { console.error('clipboard clear failed', errName(err)); toast('The clipboard could not be cleared. Copy something else over it.', 'error'); }
    }
  }

  function toggleClearClipboard() {
    S.settings.clearClipboard = !S.settings.clearClipboard;
    if (!S.settings.clearClipboard) { clip.pending = false; clearTimeout(clip.timer); clip.timer = 0; }
    saveSettings();
    toast(S.settings.clearClipboard
      ? 'Text copied from encrypted notes is now cleared from the clipboard after 30 seconds.'
      : 'The clipboard is no longer cleared after copying from encrypted notes.');
  }

  function toggleLockOnHide() {
    S.settings.lockOnHide = !S.settings.lockOnHide;
    saveSettings();
    if (masterOn()) {
      toast(S.settings.lockOnHide
        ? 'CyberPad now locks when its window is hidden or minimised.'
        : 'CyberPad no longer locks when its window is hidden. It still locks after the idle time.');
      return;
    }
    toast(S.settings.lockOnHide
      ? 'Encrypted notes now lock when you switch away from this tab.'
      : 'Encrypted notes no longer lock when the tab is hidden. They still lock after the idle time.');
  }

  // ----------------------------------------------------------------- boot

  function bootSequence() {
    return new Promise((resolve) => {
      if (M.skipBoot || !S.settings.boot || reducedMotion.matches) { resolve(); return; }
      const kb = Math.max(1, Math.round((S.lastStateChars * 2) / 1024));
      const encrypted = S.notes.filter((n) => n.cipher).length;
      const tagCount = new Set(S.notes.flatMap((n) => metaOf(n).tags)).size;
      const lines = [
        [['CYBERPAD', 'hot'], ['  local notes terminal']],
        [['reading storage ......... '], ['ok', 'ok'], [`  ${S.notes.length} notes, ${kb} KB`]],
        [['cipher module ........... '], ['ok', 'ok'], [`  AES-256-GCM, ${encrypted} sealed`]],
        [['indexing tags ........... '], ['ok', 'ok'], [`  ${tagCount} tags`]],
        [['screen .................. '], ['ok', 'ok'], [`  ${THEME_NAMES[screenTheme()].toLowerCase()} display`]],
        [['ready ']],
      ];
      els.bootLog.replaceChildren();
      els.boot.hidden = false;
      let i = 0;
      let done = false;
      let timer = 0;
      const finish = () => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        window.removeEventListener('keydown', finish, true);
        window.removeEventListener('pointerdown', finish, true);
        els.boot.classList.add('fade');
        setTimeout(() => {
          els.boot.hidden = true;
          els.boot.classList.remove('fade');
          els.wordmark.classList.add('glitch');
          setTimeout(() => els.wordmark.classList.remove('glitch'), 500);
          resolve();
        }, 260);
      };
      const step = () => {
        if (done) return;
        if (i < lines.length) {
          const row = h('div', null, lines[i].map(([t, cls]) => (cls ? h('span', { class: cls }, t) : t)));
          if (i === lines.length - 1) row.append(h('span', { class: 'cursor-block' }));
          els.bootLog.append(row);
          i++;
          timer = setTimeout(step, i === lines.length ? 420 : 130);
        } else {
          finish();
        }
      };
      window.addEventListener('keydown', finish, true);
      window.addEventListener('pointerdown', finish, true);
      step();
    });
  }

  // --------------------------------------------------------------- events

  function onGlobalKeydown(e) {
    S.lastActive = Date.now();
    const mod = e.ctrlKey || e.metaKey;
    const k = e.key.toLowerCase();
    // Alt+L locks from anywhere: it is handled before the dialog and palette checks.
    if (e.altKey && !mod && !e.shiftKey && e.code === 'KeyL') { e.preventDefault(); lockNow(); return; }
    if (mod && !e.altKey && !e.shiftKey && k === 'p' && (els.modal.open || els.palette.open || appLocked())) { e.preventDefault(); return; }
    if (appLocked()) return; // the unlock screen has no shortcuts
    if (els.modal.open) return;

    if (mod && !e.altKey && (k === 'k' || (e.shiftKey && k === 'p'))) {
      e.preventDefault();
      if (els.palette.open) closePalette(); else openPalette();
      return;
    }
    if (els.palette.open) return;

    if (mod && !e.altKey && !e.shiftKey && k === ',') { e.preventDefault(); showSettings(); return; }
    if (mod && !e.altKey && !e.shiftKey && k === 'p') { e.preventDefault(); exportPdf(); return; }
    if (mod && !e.altKey && k === 's') {
      e.preventDefault();
      if (browserLinks.has(S.activeId)) { saveBrowserFile(); return; }
      if (!platform.isDesktop) flushSeals().then(() => saveNow()).then((ok) => { if (ok && S.settings.saveConfirmations) toast('Saved.'); });
      else if (e.shiftKey) saveAsFileFor(active());
      else saveCommand();
      return;
    }
    if (platform.isDesktop && mod && !e.altKey && !e.shiftKey && k === 'o') { e.preventDefault(); openFileCommand(); return; }
    if (mod && !e.altKey && !e.shiftKey && k === 'e') { e.preventDefault(); cycleView(); return; }
    if (mod && !e.altKey && !e.shiftKey && k === 'b') { e.preventDefault(); toggleSidebar(); return; }
    if (mod && !e.altKey && !e.shiftKey && k === 'f') { e.preventDefault(); openFind(); return; }
    if (mod && !e.altKey && !e.shiftKey && k === 'h') { e.preventDefault(); openFind(true); return; }
    if (e.key === 'F3') { e.preventDefault(); findStep(e.shiftKey ? -1 : 1); return; }
    if (mod && !e.altKey && k === 'g') {
      // Same rule as in the editor: Find next while the find bar is open, otherwise Go to line, wherever focus is.
      e.preventDefault();
      if (!els.findbar.hidden || e.shiftKey) findStep(e.shiftKey ? -1 : 1);
      else if (isEditable(active()) && !els.editor.hidden) gotoLineDialog();
      return;
    }
    if (e.key === 'F1') { e.preventDefault(); showShortcuts(); return; }
    if (e.key === 'F6' && !mod && !e.altKey && !e.shiftKey) {
      if (cycleRefFocus()) e.preventDefault(); // without a reference pane the key keeps its browser meaning
      return;
    }
    if (e.altKey && !mod && !e.shiftKey && e.code === 'KeyO') { e.preventDefault(); openRefPicker(); return; }

    if (e.altKey && !mod && !e.shiftKey && e.key === 'F10') {
      if (focusSeltools()) e.preventDefault();
      return;
    }
    if (e.altKey && !mod && !e.shiftKey && !e.isComposing && e.keyCode !== 229 && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
      const activeEl = document.activeElement;
      const tag = activeEl && activeEl.tagName ? activeEl.tagName : '';
      if (tag === 'INPUT' || tag === 'SELECT' || (IS_MAC && tag === 'TEXTAREA')) return;
      e.preventDefault();
      if (e.key === 'ArrowLeft') goBack();
      else goForward();
      return;
    }
    if (e.altKey && !mod && !e.shiftKey) {
      const actions = { KeyN: newNote, KeyT: openDaily, KeyP: togglePin, KeyZ: toggleZen, KeyI: showIocs };
      const fn = actions[e.code];
      if (fn) { e.preventDefault(); fn(); }
    }
  }

  function wireEvents() {
    const ed = els.editor;
    ed.addEventListener('input', onEditorInput);
    ed.addEventListener('keydown', onEditorKeydown);
    ed.addEventListener('paste', onEditorPaste);
    els.stLang.addEventListener('click', chooseLanguage);
    wireSeltools();
    wireRuler();
    wireDivider();
    ['keyup', 'mouseup', 'select', 'focus'].forEach((t) => ed.addEventListener(t, scheduleStatus));
    ed.addEventListener('blur', () => setTimeout(() => { if (document.activeElement !== ed) { closeSlash(); closeWiki(); } }, 120));
    ed.addEventListener('mousedown', () => { arrowMemo = null; closeSlash(); closeWiki(); });
    ed.addEventListener('keyup', (e) => {
      if (S.wiki.open && ['ArrowLeft', 'ArrowRight', 'Home', 'End', 'PageUp', 'PageDown'].includes(e.key)) updateWiki();
    });
    ed.addEventListener('input', onGutterInput);
    ed.addEventListener('beforeinput', onHlBeforeInput);
    ed.addEventListener('input', onHlInput); // after onGutterInput: the layer reuses the gutter's line count
    ['keyup', 'mouseup', 'select', 'focus'].forEach((t) => ed.addEventListener(t, scheduleBracket));
    ['keyup', 'mouseup', 'select', 'focus'].forEach((t) => ed.addEventListener(t, onGutterCaret));
    document.addEventListener('selectionchange', () => {
      if (document.activeElement === ed) {
        onGutterCaret();
        scheduleBracket();
        if (S.wiki.open) updateWiki();
      }
    });
    if (typeof ResizeObserver === 'function') new ResizeObserver(() => { if (g.on) drawGutter(); hlRefresh(); }).observe(ed);
    ed.addEventListener('scroll', () => {
      scheduleGutterDraw();
      onHlScroll();
      if (performance.now() > selQuietUntil) hideSeltools();
      if (S.slash.open) renderSlash();
      if (S.wiki.open) scheduleWikiPosition();
      if (!S.settings.syncScroll || S.settings.view !== 'split') return;
      const max = ed.scrollHeight - ed.clientHeight;
      const pmax = els.previewPane.scrollHeight - els.previewPane.clientHeight;
      if (max > 0 && pmax > 0) els.previewPane.scrollTop = (ed.scrollTop / max) * pmax;
    }, { passive: true });

    els.slash.addEventListener('mousedown', (e) => {
      const item = e.target.closest('.slash-item');
      if (!item) return;
      e.preventDefault();
      acceptSlash(Number(item.dataset.idx));
    });

    els.wikiMenu.addEventListener('mousedown', (e) => {
      if (e.button !== 0 || !(e.target instanceof Element)) return;
      const item = e.target.closest('.slash-item');
      if (!item) return;
      e.preventDefault();
      acceptWiki(Number(item.dataset.idx));
    });

    els.preview.addEventListener('click', (e) => {
      const box = e.target.closest('input[type="checkbox"][data-line]');
      if (box) { toggleTaskLine(Number(box.dataset.line)); return; }
      const wiki = e.target.closest('a[data-wiki]');
      if (wiki) { e.preventDefault(); openOrCreateByTitle(wiki.dataset.wiki); return; }
      const tag = e.target.closest('a[data-tag]');
      if (tag) { e.preventDefault(); setTag(tag.dataset.tag); return; }
      const fn = e.target.closest('a[data-fn-target]');
      if (fn) { e.preventDefault(); jumpFootnote(els.preview, fn.dataset.fnTarget); return; }
      const copy = e.target.closest('button[data-copy]');
      if (copy) { copyText(copy.parentElement.querySelector('code').textContent); return; }
      const sev = e.target.closest('button[data-cvss]');
      if (sev) { cvssDialog(sev.dataset.cvss); return; }
      const pic = e.target.closest('button[data-image]');
      if (pic) showImageDialog(active(), pic.dataset.image, pic);
    });

    els.backlinks.addEventListener('click', (e) => {
      const b = e.target.closest('[data-open]');
      if (b) openNote(b.dataset.open);
    });

    els.noteList.addEventListener('focusin', (e) => {
      if (isFlatList() || !treeRows.length) return;
      const item = e.target instanceof Element ? e.target.closest('[role="treeitem"]') : null;
      if (!item || !els.noteList.contains(item)) return;
      const row = treeRows.find((r) => r.el === item);
      if (row) setRovingFocus(row, { focus: false });
    });
    els.noteList.addEventListener('click', (e) => {
      const t = e.target instanceof Element ? e.target : null;
      if (!t) return;
      const del = t.closest('.note-del');
      if (del) { const n = noteById(del.dataset.id); if (n) deleteNote(n); return; }
      const head = t.closest('.folder-head');
      if (head) { toggleFolder(head.dataset.folder, { focus: true }); return; }
      const b = t.closest('.note-item');
      if (b) openNote(b.dataset.id);
    });
    els.noteList.addEventListener('keydown', (e) => {
      if ((e.key === 'z' || e.key === 'Z') && (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && S.pendingDelete) {
        e.preventDefault();
        undoDelete(undefined, { fromList: true });
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
      if (!isFlatList() && treeRows.length) {
        if (e.target instanceof Element && e.target.closest('button')) return;
        const item = e.target instanceof Element ? e.target.closest('[role="treeitem"]') : null;
        if (!item || !els.noteList.contains(item)) return;
        const idx = treeRows.findIndex((r) => r.el === item);
        const act = folders.treeKeyAction(treeRows, idx, e.key);
        if (!act) return;
        e.preventDefault();
        if (act.type === 'focus') setRovingFocus(treeRows[act.index], { focus: true });
        else if (act.type === 'expand') setFolderOpen(act.path, true, { focus: true });
        else if (act.type === 'collapse') setFolderOpen(act.path, false, { focus: true });
        else if (act.type === 'toggle') toggleFolder(act.path, { focus: true });
        else if (act.type === 'open') {
          const readOnly = paneLayout().view === 'preview';
          openNote(act.id, { focus: !readOnly });
          if (readOnly) focusTreeKey({ kind: 'note', id: act.id });
        } else if (act.type === 'delete') { const n = noteById(act.id); if (n) deleteNote(n); }
        return;
      }
      if (e.key !== 'Delete') return;
      const b = e.target instanceof Element ? e.target.closest('.note-item') : null;
      const n = b ? noteById(b.dataset.id) : null;
      if (n) { e.preventDefault(); deleteNote(n); }
    });
    wireFolderDrag();

    els.tagList.addEventListener('click', (e) => {
      const b = e.target.closest('[data-tag]');
      if (b) setTag(b.dataset.tag);
    });
    els.btnClearFilter.addEventListener('click', () => setTag(S.tag));

    els.search.addEventListener('input', () => { disk.notes(); S.query = els.search.value.slice(0, 200); renderList(); });
    els.search.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        const first = visibleNotes()[0];
        if (first) openNote(first.id);
      } else if (e.key === 'Escape') {
        els.search.value = '';
        S.query = '';
        renderList();
      }
    });

    els.btnNew.addEventListener('click', newNote);
    $('btn-pdf').addEventListener('click', exportPdf);
    $('save-browser-file').addEventListener('click', saveBrowserFile);
    $('keep-browser-file').addEventListener('click', keepBrowserVersion);
    $('use-browser-file').addEventListener('click', useDiskVersion);
    $('diff-browser-file').addEventListener('click', viewDiskDiff);
    if (!platform.isDesktop) window.addEventListener('focus', checkBrowserLink);
    $('detach-browser-file').addEventListener('click', () => {
      browserLinks.delete(S.activeId);
      renderList();
      toast('Unlinked. Your note and the file both stay.');
    });
    els.btnSidebar.addEventListener('click', toggleSidebar);
    els.scrim.addEventListener('click', () => setDrawer(false));
    $('btn-settings').addEventListener('click', () => showSettings());
    $('btn-tools').addEventListener('click', () => showSettings('Tools'));
    $('tab-new').addEventListener('click', newNote);
    $('open-notes').addEventListener('click', changeTab);
    if (typeof ResizeObserver === 'function') new ResizeObserver(() => {
      $('open-notes').querySelector('[aria-current]')?.parentElement.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }).observe($('open-notes'));
    $('btn-history').addEventListener('click', showHistory);
    $('btn-trash').addEventListener('click', () => openBin());
    $('btn-zen').addEventListener('click', toggleZen);
    $('btn-outline').addEventListener('click', toggleOutline);
    $('outline').addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.preventDefault(); toggleOutline(); }
    });
    $('btn-sync').addEventListener('click', () => changePreference('syncScroll', !S.settings.syncScroll));
    els.btnPalette.addEventListener('click', () => openPalette());
    els.stVersion.addEventListener('click', () => { showAbout(); });
    document.querySelectorAll('.segmented [data-view]').forEach((b) => b.addEventListener('click', () => setView(b.dataset.view)));
    wireRef();

    els.unlockForm.addEventListener('submit', onUnlockSubmit);

    // find bar
    els.findInput.addEventListener('input', computeMatches);
    els.findInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); findStep(e.shiftKey ? -1 : 1, els.findInput); }
      if (e.key === 'Escape') { e.preventDefault(); closeFind(); }
    });
    els.replaceInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); if (mod(e)) replaceAll(); else replaceOne(); }
      if (e.key === 'Escape') { e.preventDefault(); closeFind(); }
    });
    const flip = (btn, key) => btn.addEventListener('click', () => {
      S.find[key] = !S.find[key];
      btn.setAttribute('aria-pressed', String(S.find[key]));
      computeMatches();
    });
    flip(els.findCase, 'case');
    flip(els.findRegex, 'regex');
    $('find-next').addEventListener('click', () => findStep(1));
    $('find-prev').addEventListener('click', () => findStep(-1));
    $('find-replace').addEventListener('click', replaceOne);
    $('find-replace-all').addEventListener('click', replaceAll);
    $('find-close').addEventListener('click', closeFind);

    // palette
    $('pal-close').addEventListener('click', closePalette);
    $('pal-list').addEventListener('click', () => setPaletteLayout(false));
    $('pal-side').addEventListener('click', () => setPaletteLayout(true));
    els.paletteFoot.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-prefix]');
      if (btn) openPalette(btn.dataset.prefix);
    });
    els.paletteInput.addEventListener('input', () => { S.pal.idx = 0; renderPalette(); });
    els.paletteInput.addEventListener('keydown', (e) => {
      const n = S.pal.items.length;
      if (e.key === 'F2' && paletteMode() === 'browse') {
        e.preventDefault();
        setPaletteLayout(!S.settings.paletteSections);
      } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        if (n) selectPaletteIndex((S.pal.idx + (e.key === 'ArrowDown' ? 1 : -1) + n) % n);
      } else if (e.key === 'Enter') {
        e.preventDefault();
        runPaletteItem(S.pal.idx);
      } else if (e.key === 'Tab') {
        // Focus never leaves the search box; Tab only jumps sections in browse mode.
        e.preventDefault();
        if (paletteMode() === 'browse') jumpPaletteSection(e.shiftKey ? -1 : 1);
      } else if (paletteMode() === 'browse' && (e.key === 'PageDown' || e.key === 'PageUp')) {
        e.preventDefault();
        jumpPaletteSection(e.key === 'PageUp' ? -1 : 1);
      }
    });
    // mousedown must not take focus from the input, so keys keep working
    els.paletteSections.addEventListener('mousedown', (e) => e.preventDefault());
    els.paletteSections.addEventListener('click', (e) => {
      const btn = e.target.closest('.palette-section');
      if (!btn) return;
      S.pal.idx = Number(btn.dataset.start);
      renderPalette();
    });
    els.paletteList.addEventListener('click', (e) => {
      const item = e.target.closest('.palette-item');
      if (item) runPaletteItem(Number(item.dataset.idx));
    });
    els.palette.addEventListener('click', (e) => { if (e.target === els.palette) closePalette(); });
    els.palette.addEventListener('cancel', (e) => { e.preventDefault(); closePalette(); });
    // Fallback for any close path that skipped closePalette(): restore only if the
    // selection is still pending, so a late event never steals focus or moves the caret.
    els.palette.addEventListener('close', () => {
      if (!els.palette.open) S.pal.pick = null; // a late event of an earlier close must not end a chooser opened since
      if (els.palette.open) return;
      clearPaletteResults();
      const sel = S.paletteSel;
      S.paletteSel = null;
      if (refCoversEditor()) return; // closePalette has put focus in the pane; the hidden editor never gets it
      if (sel && !els.palette.open && !els.modal.open && isEditable(active())) {
        els.editor.focus();
        restoreEditorSelection(sel);
      }
    });
    els.modal.addEventListener('click', (e) => {
      if (e.target === els.modal && !els.modal.classList.contains('redact-modal')) els.modal.close();
    });

    // import
    els.hashFileInput.addEventListener('change', () => {
      const file = els.hashFileInput.files[0];
      els.hashFileInput.value = '';
      hashFile(file);
    });
    $('secret-encrypt').addEventListener('click', encryptActive);
    $('secret-mask').addEventListener('click', maskSecretsActive);
    $('secret-review').addEventListener('click', showSecretFindings);
    $('secret-ignore').addEventListener('click', ignoreSecrets);

    els.fileInput.addEventListener('change', () => {
      const files = [...els.fileInput.files];
      els.fileInput.value = '';
      importFiles(files);
    });
    let dragDepth = 0;
    const hasFiles = (e) => e.dataTransfer && [...e.dataTransfer.types].includes('Files');
    // While the hex view is open a dropped file goes to it (see `drop` below), so the import hint is not shown.
    window.addEventListener('dragenter', (e) => { if (hasFiles(e) && !appLocked()) { e.preventDefault(); if (hexDrop) return; dragDepth++; els.dropzone.hidden = false; } });
    window.addEventListener('dragover', (e) => { if (hasFiles(e)) e.preventDefault(); });
    window.addEventListener('dragleave', (e) => { if (hasFiles(e) && --dragDepth <= 0) { dragDepth = 0; els.dropzone.hidden = true; } });
    window.addEventListener('drop', (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      dragDepth = 0;
      els.dropzone.hidden = true;
      if (appLocked()) return; // nothing is imported into a locked page
      // The hex view is open: the file is looked at there, and is never imported as a note.
      if (hexDrop) {
        // Whether the first thing dropped is a folder is asked here: it can only be asked while the drop is handled.
        const item = e.dataTransfer.items && e.dataTransfer.items[0];
        const entry = item && typeof item.webkitGetAsEntry === 'function' ? item.webkitGetAsEntry() : null;
        hexDrop([...e.dataTransfer.files], !!(entry && entry.isDirectory === true));
        return;
      }
      const dropped = [...e.dataTransfer.files];
      // On the editor a picture joins the open note; everything else, and every drop elsewhere, is imported as before.
      if (e.target instanceof Node && els.editorPane.contains(e.target)) { dropOnEditor(dropped); return; }
      importFiles(dropped);
    });

    document.addEventListener('keydown', onGlobalKeydown);
    // Reading counts as activity: the wheel or a finger that scrolls. Mouse movement does not (a mouse that trembles on
    // the desk would keep notes unlocked), nor does a scroll event, which the page can cause itself.
    for (const type of ['pointerdown', 'wheel', 'touchmove']) {
      document.addEventListener(type, () => { S.lastActive = Date.now(); }, { passive: true, capture: true });
    }

    // The desktop host asks for a flush before closing instead.
    if (!platform.isDesktop) {
      window.addEventListener('beforeunload', (e) => {
        if (S.saveTimer) saveNow();
        // With a master passphrase a save is encrypted first, so it cannot finish inside this handler: ask to stay.
        const sealingState = (masterOn() && saveQueue.busy()) || (M.locked && hasUnsavedChanges()) || M.held; // held: the notes exist only in this page
        if (S.sealTimers.size || S.sealing.size || sealingState) {
          for (const id of [...S.sealTimers.keys()]) sealNow(id);
          e.preventDefault();
          e.returnValue = '';
        }
      });
    }
    window.addEventListener('pagehide', finalizePendingDelete);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') {
        if (appLocked()) return;
        finalizePendingDelete();
        if (S.saveTimer) saveNow();
        for (const id of [...S.sealTimers.keys()]) sealNow(id);
        // With a master passphrase the whole app locks (its save is part of the lock), else the encrypted notes.
        if (S.settings.lockOnHide && (masterOn() || S.keys.size)) lockNow('Encrypted notes were locked because the tab was hidden.');
      }
    });
    window.addEventListener('beforeprint', prepareForPrint);
    window.addEventListener('afterprint', afterPrint);
    document.addEventListener('copy', () => { noteSensitiveCopy(selectionCopySource()); }); // where the selection is decides (see selectionCopySource)
    document.addEventListener('cut', () => { noteSensitiveCopy(); });
    window.addEventListener('focus', () => { if (clip.pending && !clip.timer) clearClipboardNow(); });
    narrow.addEventListener('change', () => { setDrawer(false); renderRef(); });
    // Registered once. It only matters while the setting is System.
    if (darkScheme) darkScheme.addEventListener('change', () => { if (S.settings.theme === 'system') applySettings(); });
    wireFileEvents();
  }

  const mod = (e) => e.ctrlKey || e.metaKey;

  // ----------------------------------------------------------------- init

  async function init() {
    // Registered before the first await: the host may ask as soon as the page has loaded. Opens wait for `files.started`.
    if (platform.isDesktop) platform.onOpenRequested(() => { files.openWanted = true; drainOpens(); });
    // This load follows a lock: no boot animation. The flag is a constant, read once and removed.
    const lockFlag = takeLockFlag();
    M.skipBoot = lockFlag.skipBoot;
    if (lockFlag.clip) {
      // The lock could not clear the clipboard (the window had no focus): do it as soon as this page has focus.
      clip.pending = true;
      window.addEventListener('focus', () => { if (clip.pending && !clip.timer) clearClipboardNow(); });
      clearClipboardNow();
    }
    wireMasterScreen();
    showVersion(); // before anything is read: the unlock screen shows it too
    // Before the notes are read: a change made by another tab from now on is never missed, also on the unlock screen.
    if (!platform.isDesktop) window.addEventListener('storage', (e) => { onStorageEvent(e); });
    // With a master passphrase, load() shows only the unlock screen and waits there: nothing below runs before it opens.
    const started = await load();
    const { source } = started;
    S.lastActive = Date.now(); // the time spent on the unlock screen is not idle time
    if (platform.isDesktop) {
      // Resolves true only when every change is saved, in notes.json and in linked files; false makes the host ask before closing.
      platform.onFlushRequest(async () => {
        // Locked without a reload: the only thing left to save is the kept envelope.
        if (M.locked) return M.blob === null || (await writeLockedBlob()) === 'saved';
        finalizePendingDelete();
        await flushSeals();
        if (await saveNow()) syncLinkedFiles(true);
        await files.queue.idle();
        return !hasUnsavedChanges() && !hasUnwrittenFiles();
      });
    }
    wireEvents();
    setupFileUi();
    renderAll();
    setSaveState('saved');
    let first = started;
    if (started.ask) {
      // The copy that opened is not the one the master passphrase protected. Saving is off until the user decides.
      setSaveState('error', 'Not saving');
      if (!(await askAtStart(started.ask))) { blockWindow('closed'); return; }
      if (M.blocked) return;
      first = await started.settle();
      if (M.blocked) return;
      setSaveState('saved');
      if (started.ask !== 'older') toast('No master passphrase is set now. Set one again from the command palette (Vault).', 'error');
    }
    if (M.blocked) return;
    // After a quarantine attempt the notes kept in memory may exist nowhere on disk: write them straight back
    // (as a change, so closing asks if that write fails). A first run only stores the welcome note.
    if (first.resave) persistNow();
    else if (first.firstRun) saveNow();
    pruneImagesAtStart(); // only here, never while editing: an undo can still bring a reference back
    // The bin lets go of a note after about 30 days: checked once an hour, never at start (see purgeBin).
    setInterval(() => { purgeBin(); }, 3600000);
    noteAfterUnlock(lockFlag.change);
    startLinkedFiles(source);
    setInterval(() => {
      els.stClock.textContent = T.hm(new Date());
      if (appLocked()) return;
      const limit = S.settings.autoLockMinutes * 60000;
      if ((masterOn() || S.keys.size) && Date.now() - S.lastActive > limit) {
        lockNow(`Encrypted notes locked after ${S.settings.autoLockMinutes} min without activity.`);
      }
    }, 15000);
    await bootSequence();
    const note = active();
    if (isEditable(note)) els.editor.focus();
    else els.unlockPass.focus();
    files.started = true;
    drainOpens();
  }

  init();
})();
