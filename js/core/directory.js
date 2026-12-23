/* Disk workspace. A listing is session-only. The browser keeps File System Access handles,
   the desktop keeps paths in the host and gives the page short-lived entry tokens. */
(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./store.js'));
  else root.NP.directory = factory(root.NP.store);
})(typeof self !== 'undefined' ? self : this, function (store) {
  'use strict';
  const limit = 1000;
  const fail = (message) => { throw new store.StoreError(message); };

  function entryName(raw, note) {
    if (typeof raw !== 'string') return '';
    let name = raw.trim();
    if (!name || /[\p{Cc}\p{Cf}\p{Cs}<>:"/\\|?*]/u.test(name) || name.endsWith('.') ||
        /^(?:con|nul|prn|aux|conin\$|conout\$|(?:com|lpt)[0-9¹²³])$/i.test(name.split('.')[0].trim())) return '';
    if (note && !/\.md$/i.test(name)) name += '.md';
    if (note) {
      try { store.checkImportFile(name, 0); } catch { return ''; }
    }
    return name.length <= 120 && (!note || name.length > 3) ? name : '';
  }

  function sortedEntries(list) {
    return list.entries.slice().sort((a, b) => Number(b.folder) - Number(a.folder) ||
      a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));
  }

  async function createChild(dir, name, note) {
    if (!name || entryName(name, note) !== name) fail('Choose a valid name.');
    // Check both files and directories. Never open a writer as part of creating a note.
    try {
      await dir.getFileHandle(name);
      fail('That name is already in use.');
    } catch (e) {
      if (e.name === 'TypeMismatchError') fail('That name is already in use.');
      if (e.name !== 'NotFoundError') throw e;
    }
    if (note) await dir.getFileHandle(name, { create: true });
    else await dir.getDirectoryHandle(name, { create: true });
  }

  function browserWorkspace(env) {
    let trail = [];
    async function navigate(action, entry, name) {
      let next = trail;
      if (action === 'choose') {
        if (typeof env.showDirectoryPicker !== 'function') fail('Open CyberPad in Chrome, Edge or the Windows app to work with a folder.');
        const root = await env.showDirectoryPicker({ mode: 'readwrite' });
        next = [root];
      } else if (action === 'close') { trail = []; return null; }
      else if (!trail.length) fail('Choose a workspace first.');
      else if (action === 'enter') next = [...trail, entry.handle];
      else if (action === 'up' && trail.length > 1) next = trail.slice(0, -1);
      else if (action === 'folder' || action === 'note') await createChild(trail.at(-1), name, action === 'note');

      const entries = [];
      let truncated = false;
      let scanned = 0;
      for await (const handle of next.at(-1).values()) {
        if (++scanned > 10000 || entries.length === limit) { truncated = true; break; }
        const folder = handle.kind === 'directory';
        const ext = handle.name.slice(handle.name.lastIndexOf('.') + 1).toLowerCase();
        if (!folder && (!handle.name.includes('.') || !store.IMPORT_EXTENSIONS.includes(ext))) continue;
        entries.push({ folder, name: handle.name, handle });
      }
      trail = next;
      return { trail: next.map((dir) => dir.name), entries, truncated };
    }
    return { navigate };
  }

  async function readBrowserFile(handle) {
    const file = await handle.getFile();
    const ext = store.checkImportFile(file.name, file.size);
    if (file.size > store.LIMITS.importBytes) fail('This file exceeds the workspace limit of 2 MB.');
    const bytes = new Uint8Array(await file.arrayBuffer());
    const body = store.decodeImportBytes(bytes);
    if (body.length > store.LIMITS.body) fail('That file is too long for one note.');
    const bom = bytes[0] === 239 && bytes[1] === 187 && bytes[2] === 191;
    const crlf = bytes.some((b, i) => b === 13 && bytes[i + 1] === 10);
    const digest = await fingerprint(bytes);
    return { handle, file, body, conflict: null, missing: false, lang: store.fileTypeOf(ext).lang, bom, crlf, digest };
  }

  async function fingerprint(bytes) {
    const hash = await crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, '0')).join('');
  }

  // A link remembers the file as it was last read or written (file, digest, body). `conflict` is another version that
  // was found on disk since ({ file, digest }), `missing` that the file was not there.

  /** Looks at the file again. True when it is still the version the link remembers. */
  async function checkBrowserFile(link) {
    let file;
    try { file = await link.handle.getFile(); } catch (e) {
      if (e.name !== 'NotFoundError') throw e;
      link.missing = true;
      return false;
    }
    const digest = file.size > store.LIMITS.importBytes ? '' : await fingerprint(await file.arrayBuffer());
    link.missing = false;
    link.conflict = digest === link.digest ? null : { file, digest };
    if (!link.conflict) link.file = file;
    return !link.conflict;
  }

  /** 'saved' | 'unsaved' | 'changed' | 'missing', for a note with this text. */
  function diskState(link, body) {
    if (link.missing) return 'missing';
    if (link.conflict) return 'changed';
    return link.body === body ? 'saved' : 'unsaved';
  }

  /** The user keeps the note's text: the next write may replace the version that was found, and no later one. */
  function keepMine(link) {
    if (link.conflict) Object.assign(link, link.conflict, { conflict: null, body: null });
  }

  /** The user takes the version on disk, as readBrowserFile returned it. */
  function takeDisk(link, read) {
    const { file, body, bom, crlf, digest } = read;
    Object.assign(link, { file, body, bom, crlf, digest, conflict: null, missing: false });
  }

  /**
   * The note a file belongs to when its link is gone (unlinked, or the page was loaded again): { note, same }.
   * `same` means the note holds the file's text; else the file is as the note last saw it (diskHash) and the note
   * was changed since: the user decides, since two files may hold the same text.
   * `free(note)` tells whether the note has no link.
   */
  function noteForFile(notes, file, free) {
    if (!file.body.trim()) return null;
    const own = notes.filter((n) => !n.cipher && !n.file && n.lang === file.lang && free(n)).sort((a, b) => b.updated - a.updated);
    const same = own.find((n) => n.body === file.body);
    const note = same || own.find((n) => n.diskHash === file.digest);
    return note ? { note, same: note === same } : null;
  }

  async function writeBrowserFile(link, text, valid) {
    const check = async () => {
      if (await checkBrowserFile(link)) return;
      fail(link.missing ? 'The file can’t be found. It may have been moved, renamed or deleted.' : 'The file changed on disk. Choose which version to keep.');
    };
    await check();
    const data = (link.bom ? '\uFEFF' : '') + (link.crlf ? text.replace(/\n/g, '\r\n') : text);
    const bytes = new TextEncoder().encode(data);
    if (bytes.length > store.LIMITS.importBytes) fail('The workspace file would exceed 2 MB.');
    const digest = await fingerprint(bytes);
    if (!valid()) return false;
    const writer = await link.handle.createWritable();
    try {
      await writer.write(data);
      await check();
      if (!valid()) { await writer.abort(); return false; }
      await writer.close();
    } catch (e) {
      try { await writer.abort(); } catch { /* the stream may already be closed */ }
      throw e;
    }
    link.file = await link.handle.getFile();
    link.digest = digest;
    link.body = text;
    return true;
  }

  return { entryName, sortedEntries, browserWorkspace, readBrowserFile, writeBrowserFile, checkBrowserFile, diskState, keepMine, takeDisk, noteForFile };
});
