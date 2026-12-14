/* One directory at a time. No path, token or file handle is stored in the notebook. */
(function (root) {
  'use strict';
  const { directory, dom: { h }, workspaceUI: { icon } } = root.NP;

  function create({ platform, locked, showDialog, open, reveal, canCreate, report, toast }) {
    const $ = (id) => document.getElementById(id);
    const choose = $('choose-workspace');
    const panel = $('disk-panel');
    const list = $('disk-list');
    const location = $('disk-location');
    let adapter = directory.browserWorkspace(root);
    let listing = null;
    let serial = 0;
    let busy = false;

    function setBusy(value) {
      busy = value;
      panel.setAttribute('aria-busy', String(value));
      for (const id of ['choose-workspace', 'close-workspace', 'disk-refresh', 'new-folder']) $(id).disabled = value;
      $('disk-up').disabled = value || !listing || listing.trail.length < 2;
    }

    function show(files) {
      const visible = !!listing && files;
      $('sidebar').classList.toggle('disk-open', visible);
      $('disk-tabs').hidden = $('close-workspace').hidden = !listing;
      $('show-files').setAttribute('aria-pressed', String(visible));
      $('show-notes').setAttribute('aria-pressed', String(!visible));
      panel.hidden = !visible;
      $('new-folder').hidden = !!listing && !visible;
      $('new-folder').title = listing ? 'New folder in ' + listing.trail.at(-1) : 'Choose a workspace to create a folder';
      $('btn-new').title = visible ? 'Create a Markdown file in ' + listing.trail.at(-1) : 'Create a note in CyberPad';
    }

    function draw() {
      const path = listing ? listing.trail.join(' / ') : '';
      choose.querySelector('span').textContent = listing ? listing.trail[0] : 'Open workspace…';
      choose.title = listing ? 'Change workspace · ' + listing.trail[0] : 'Open a folder on this computer';
      location.textContent = listing ? listing.trail.slice(-2).join(' / ') : '';
      location.title = path;
      const entries = listing ? directory.sortedEntries(listing) : [];
      list.replaceChildren(...entries.map((entry) => {
        const button = h('button', { type: 'button', title: entry.name, class: entry.folder ? 'disk-folder' : 'disk-file' },
          icon(entry.folder ? 'folder' : 'note'), h('span', null, entry.name), entry.folder && icon('right'));
        button.addEventListener('click', () => navigate(entry.folder ? 'enter' : 'open', entry));
        return h('li', null, button);
      }));
      list.scrollTop = 0;
      $('disk-status').textContent = !listing ? '' : listing.truncated ? 'Partial list. Open a smaller folder to see all files.'
        : !entries.length ? 'No supported files or folders here. Create a note or folder above.'
          : entries.length + (entries.length === 1 ? ' item' : ' items');
      show(!!listing);
    }

    async function navigate(action, entry, name) {
      if (busy || locked()) return;
      const id = ++serial;
      const live = () => serial === id && !locked();
      setBusy(true);
      try {
        if (action === 'open') { await open(entry, live); return; }
        const token = action === 'choose' || action === 'close' ? '' : (entry || listing).token;
        const next = platform.isDesktop ? await platform.workspace(action, token, name)
          : await adapter.navigate(action, entry, name);
        if (!live() || (!next && action !== 'close')) return;
        listing = next;
        draw();
        if (action === 'choose') reveal();
        if (action === 'enter' || action === 'up') (list.querySelector('button') || $('btn-new')).focus();
        if (action === 'close') choose.focus();
        if (action === 'note' || action === 'folder') {
          const created = next.entries.find((item) => item.name === name && item.folder === (action === 'folder'));
          if (!created) toast('Created on disk, outside the visible list.');
          else if (action === 'note') await open(created, live);
          else {
            const index = directory.sortedEntries(next).indexOf(created);
            list.children[index].firstChild.focus();
            toast('Folder created.');
          }
        }
        return true;
      } catch (error) {
        if (live() && error.name !== 'AbortError') report(error);
      } finally {
        if (serial === id) setBusy(false);
      }
    }

    async function createChild(note) {
      if (busy || locked() || (note && !canCreate())) return;
      if (!listing && !await navigate('choose')) return;
      if (!listing || locked()) return;
      const target = listing;
      if (panel.hidden) reveal();
      show(true);
      const input = h('input', { id: 'disk-name', maxlength: 120, type: 'text', autocomplete: 'off' });
      const hint = h('p', { role: 'status' }, note ? 'The .md extension is added automatically.' : 'The folder will be created on your computer.');
      const name = await showDialog({
        title: note ? 'New Markdown file' : 'New folder', sensitive: true,
        body: [h('p', { class: 'disk-destination' }, target.trail.join(' / ')),
          h('label', { class: 'field' }, note ? 'File name' : 'Folder name', input), hint],
        actions: [{ label: 'Cancel', value: null }, { label: 'Create', submit: true, className: 'btn-primary' }],
        onSubmit: () => {
          const value = directory.entryName(input.value, note);
          if (!value) hint.textContent = 'Use a valid name up to 120 characters, without slashes or a trailing dot.';
          else if (target.entries.some((item) => item.name.toLowerCase() === value.toLowerCase())) hint.textContent = 'That name is already in use.';
          else return value;
          input.focus();
        },
      });
      if (name && target === listing && !locked()) await navigate(note ? 'note' : 'folder', null, name);
    }

    function reset() {
      ++serial;
      if (platform.isDesktop && (busy || listing)) platform.workspace('close').catch(() => {});
      adapter = directory.browserWorkspace(root);
      listing = null;
      draw();
      setBusy(false);
    }

    list.addEventListener('keydown', (event) => {
      if (event.ctrlKey || event.metaKey || event.altKey || busy) return;
      const row = event.target.closest('li');
      if (!row) return;
      const key = event.key;
      if (key === 'ArrowLeft' || key === 'Backspace') $('disk-up').click();
      else if (key === 'ArrowRight') row.querySelector('.disk-folder')?.click();
      else if (key === 'ArrowUp') row.previousElementSibling?.firstChild.focus();
      else if (key === 'ArrowDown') row.nextElementSibling?.firstChild.focus();
      else if (key === 'Home') list.firstChild.firstChild.focus();
      else if (key === 'End') list.lastChild.firstChild.focus();
      else return;
      event.preventDefault();
    });
    const pick = () => navigate('choose');
    $('show-notes').addEventListener('click', () => show(false));
    $('show-files').addEventListener('click', () => show(true));
    $('new-folder').addEventListener('click', () => createChild(false));
    choose.addEventListener('click', pick);
    $('close-workspace').addEventListener('click', () => navigate('close'));
    $('disk-up').addEventListener('click', () => navigate('up'));
    $('disk-refresh').addEventListener('click', () => navigate('refresh'));
    return { pick, createChild, reset, notes: () => show(false), get active() { return !panel.hidden; } };
  }
  root.NP.directoryUI = { create };
})(self);
