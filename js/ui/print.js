/* Print preview and print use the same rendered note, physical units and type settings.
   The browser's page fragmentation can differ slightly from the on-screen columns. */
(function (root) {
  'use strict';
  const { dom: { h }, workspaceUI: { icon } } = root.NP;
  const papers = { A4: [210, 297], letter: [215.9, 279.4] };
  const families = { preview: 'var(--preview-font, var(--ui))', serif: 'Georgia, serif', sans: 'var(--ui)', mono: 'var(--mono)' };
  const initial = { paper: 'A4', orientation: 'portrait', margin: '18', font: 'preview', size: '11', urls: false };
  let saved = initial;

  function dimensions(settings) {
    const [w, h] = papers[settings.paper];
    return settings.orientation === 'portrait' ? [w, h] : [h, w];
  }

  function apply(node, settings) {
    const [width, height] = dimensions(settings);
    node.classList.add('pdf-type');
    node.classList.toggle('pdf-urls', settings.urls);
    node.style.setProperty('--pdf-width', width + 'mm');
    node.style.setProperty('--pdf-height', height + 'mm');
    node.style.setProperty('--pdf-margin', settings.margin + 'mm');
    node.style.setProperty('--pdf-size', settings.size + 'pt');
    node.style.setProperty('--pdf-font', families[settings.font]);
  }

  function start(preview, settings) {
    saved = settings;
    apply(preview, settings);
    document.documentElement.style.setProperty('--page-size', dimensions(settings).map((mm) => mm + 'mm').join(' '));
    document.documentElement.style.setProperty('--page-margin', settings.margin + 'mm');
  }

  function clear(preview) {
    preview.classList.remove('pdf-type', 'pdf-urls');
    for (const key of ['width', 'height', 'margin', 'size', 'font']) preview.style.removeProperty('--pdf-' + key);
    document.documentElement.style.removeProperty('--page-size');
    document.documentElement.style.removeProperty('--page-margin');
  }

  async function show(preview, showDialog) {
    const settings = { ...saved };
    const sheet = preview.cloneNode(true);
    sheet.removeAttribute('id');
    sheet.querySelectorAll('[id]').forEach((el) => el.removeAttribute('id'));
    sheet.inert = true;
    const paper = h('div', { class: 'pdf-paper' }, h('div', { class: 'pdf-crop' }, sheet));
    const frameBox = h('div', { class: 'pdf-frame' }, paper);
    const stage = h('div', { class: 'pdf-stage' }, frameBox);
    const prev = h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Previous page' }, icon('right'));
    const next = h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Next page' }, icon('right'));
    const count = h('span', { role: 'status' });
    const fit = h('button', { type: 'button', class: 'chip', title: 'Toggle actual size' }, '100%');
    const pager = h('div', { class: 'pdf-pager' }, prev, count, next, fit);
    let page = 0;
    let actual = false;
    let frame = 0;
    function layout() {
      if (!stage.isConnected || !stage.clientWidth) return;
      const width = sheet.clientWidth;
      if (!width) return;
      const pages = Math.max(1, Math.round(sheet.scrollWidth / width));
      page = Math.max(0, Math.min(page, pages - 1));
      sheet.style.transform = 'translateX(-' + page * 100 + '%)';
      prev.disabled = page === 0;
      next.disabled = page + 1 >= pages;
      count.textContent = (page + 1) + ' / ' + pages;
      const scale = Math.min(1, (stage.clientWidth - 32) / paper.offsetWidth, (stage.clientHeight - 32) / paper.offsetHeight);
      // Scale only the painted sheet. Reflowing text when zooming would move page breaks.
      const factor = actual ? 1 : Math.max(0.1, scale);
      frameBox.style.width = Math.ceil(paper.offsetWidth * factor) + 'px';
      frameBox.style.height = Math.ceil(paper.offsetHeight * factor) + 'px';
      paper.style.transform = 'scale(' + factor + ')';
      fit.textContent = actual ? 'Fit page' : '100%';
    }
    function refresh() {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(layout);
    }
    function update() {
      apply(sheet, settings);
      const [width, height] = dimensions(settings);
      paper.style.width = width + 'mm';
      paper.style.height = height + 'mm';
      paper.style.padding = settings.margin + 'mm';
      page = 0;
      stage.scrollTop = stage.scrollLeft = 0;
      refresh();
    }
    function field(key, label, options) {
      const select = h('select', { name: key }, options.map(([value, name]) => h('option', { value }, name)));
      select.value = settings[key];
      select.addEventListener('change', () => {
        if (!options.some(([value]) => value === select.value)) return;
        settings[key] = select.value;
        update();
      });
      return h('label', { class: 'field' }, label, select);
    }
    const urls = h('input', { type: 'checkbox', checked: settings.urls });
    urls.addEventListener('change', () => { settings.urls = urls.checked; update(); });
    const controls = h('div', { class: 'pdf-options' },
      field('paper', 'Paper', [['A4', 'A4'], ['letter', 'US Letter']]),
      field('orientation', 'Orientation', [['portrait', 'Portrait'], ['landscape', 'Landscape']]),
      field('margin', 'Margins', [['12', 'Narrow · 12 mm'], ['18', 'Normal · 18 mm'], ['25', 'Wide · 25 mm']]),
      field('font', 'Typeface', [['preview', 'Preview font'], ['serif', 'Georgia'], ['sans', 'Sans serif'], ['mono', 'Monospace']]),
      field('size', 'Text size', ['9', '10', '11', '12', '14'].map((size) => [size, size + ' pt'])),
      h('label', { class: 'pdf-links' }, urls, 'Show web addresses'),
      h('p', null, 'Check final page breaks and choose Save as PDF in the print dialog.'));
    const body = h('div', { class: 'pdf-layout' }, h('div', { class: 'pdf-view' }, stage, pager), controls);
    prev.addEventListener('click', () => { page--; stage.scrollTop = 0; refresh(); });
    next.addEventListener('click', () => { page++; stage.scrollTop = 0; refresh(); });
    fit.addEventListener('click', () => { actual = !actual; refresh(); });
    const observer = new ResizeObserver(refresh);
    observer.observe(stage);
    sheet.addEventListener('load', refresh, true);
    update();
    try {
      return await showDialog({
        title: 'Print preview', className: 'pdf-preview', sensitive: true, initialFocus: 'select',
        body: [body], actions: [{ label: 'Cancel', value: null }, { label: 'Print / Save PDF…', submit: true, className: 'btn-primary' }],
        onSubmit: () => settings,
      });
    } finally {
      observer.disconnect();
      sheet.removeEventListener('load', refresh, true);
      cancelAnimationFrame(frame);
      sheet.replaceChildren();
    }
  }

  root.NP.printUI = { show, start, clear };
})(self);
