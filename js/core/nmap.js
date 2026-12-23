/*
 * Nmap import: reads the XML that `nmap -oX` writes and turns it into one Markdown note.
 * Pure functions, no DOM.
 *
 * The file is treated as hostile: names, banners and script output come from the scanned machines. The reader is
 * a scanner written for this format, not a general XML parser. It refuses every document type declaration but
 * `<!DOCTYPE nmaprun>`, so custom entities and external references do not exist; nothing is evaluated or fetched;
 * everything is bounded by LIMITS. In the note, text from the file is plain words, inline code or a code block.
 */
(function (root, factory) {
  'use strict';
  const mod = factory();
  if (typeof module === 'object' && module.exports) module.exports = mod;
  else (root.NP = root.NP || {}).nmap = mod;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const LIMITS = Object.freeze({
    input: 20 * 1024 * 1024, // characters of the file
    depth: 64, // elements inside each other
    attrs: 64, // attributes of one element
    hosts: 20000,
    ports: 100000, // over all hosts
    names: 10, // names of one host
    script: 20000, // characters of one script output
    scripts: 4000000, // characters of all script outputs
    rows: 2000, // rows of the table
    table: 500000, // characters of the table
    note: 950000, // characters of the note
    list: 500, // hosts in the list of those without ports
    text: 200, // characters of a name, a product and so on
    args: 2000, // characters of the command
  });

  /** Ends the reading with a message for the user. The message never quotes the file. */
  class NmapError extends Error {}
  const DAMAGED = 'That Nmap file is damaged, so it was not imported.';
  const NOT_NMAP = 'That file is not an Nmap XML file. Save the scan with nmap -oX file.xml.';

  // ---------------------------------------------------------------- reading

  const DOCTYPE = /<!DOCTYPE\s{1,50}nmaprun\s{0,50}>/y;
  const OPEN = /<([A-Za-z_][\w:.-]{0,63})/y;
  const CLOSE = /<\/([A-Za-z_][\w:.-]{0,63})\s*>/y;
  const ATTR = /\s+([A-Za-z_][\w:.-]{0,63})\s*=\s*(?:"([^"<]*)"|'([^'<]*)')/y;
  const TAG_END = /\s*(\/?)>/y;
  const ENTITIES = new Map([['lt', '<'], ['gt', '>'], ['amp', '&'], ['quot', '"'], ['apos', "'"]]);

  function matchAt(re, text, at) {
    re.lastIndex = at;
    return re.exec(text);
  }

  /** The five standard entities and character numbers; anything else after `&` ends the reading. */
  function decode(raw) {
    if (!raw.includes('&')) return raw;
    return raw.replace(/&(?:([a-z]{2,4}|#[0-9]{1,7}|#x[0-9A-Fa-f]{1,6});)?/g, (all, name) => {
      if (name === undefined) throw new NmapError(DAMAGED);
      if (name[0] !== '#') {
        if (!ENTITIES.has(name)) throw new NmapError(DAMAGED);
        return ENTITIES.get(name);
      }
      const code = name[1] === 'x' ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
      const real = code > 0 && code <= 0x10ffff && (code < 0xd800 || code > 0xdfff);
      return real ? String.fromCodePoint(code) : '\uFFFD';
    });
  }

  /** Cut to `max` characters without splitting a surrogate pair. */
  function cut(s, max) {
    if (s.length <= max) return s;
    const last = s.charCodeAt(max - 1);
    return s.slice(0, last >= 0xd800 && last <= 0xdbff ? max - 1 : max);
  }

  const wholeNumber = (v, max) => (typeof v === 'string' && /^\d{1,10}$/.test(v) && Number(v) <= max ? Number(v) : null);

  /** True when the root element is <nmaprun>, or the document type says so (then parse gives the reason to refuse). */
  function isNmap(text) {
    if (typeof text !== 'string') return false;
    let pos = text.charCodeAt(0) === 0xfeff ? 1 : 0;
    for (;;) {
      pos = matchAt(/\s*/y, text, pos)[0].length + pos;
      let end;
      if (text.startsWith('<?', pos)) end = text.indexOf('?>', pos + 2);
      else if (text.startsWith('<!--', pos)) end = text.indexOf('-->', pos + 4);
      else return matchAt(/<(?:!DOCTYPE\s{1,50})?nmaprun(?=[\s>/[])/y, text, pos) !== null;
      if (end === -1) return false;
      pos = text.indexOf('>', end) + 1;
    }
  }

  /**
   * Walks the elements. `open(name, get, path)` and `close(name, path)` get the names of the elements around as
   * `path`; `get(attribute)` decodes a value or gives undefined. Text between elements is not used. Returns false
   * when the file stops before the root element is closed.
   */
  function walk(text, open, close) {
    const path = [];
    let pos = text.charCodeAt(0) === 0xfeff ? 1 : 0;
    let typed = false;
    let started = false;
    const cutShort = () => {
      if (!started) throw new NmapError(NOT_NMAP);
      return false;
    };
    for (;;) {
      const lt = text.indexOf('<', pos);
      if (!started && text.slice(pos, lt === -1 ? text.length : lt).trim()) throw new NmapError(NOT_NMAP);
      if (lt === -1) return cutShort();
      if (text.startsWith('<?', lt) || text.startsWith('<!--', lt)) {
        const end = text[lt + 1] === '?' ? text.indexOf('?>', lt + 2) : text.indexOf('-->', lt + 4);
        if (end === -1) return cutShort();
        pos = text.indexOf('>', end) + 1;
        continue;
      }
      // From here on a `<` without any `>` after it is where the file stops.
      if (text.indexOf('>', lt) === -1) return cutShort();
      if (text[lt + 1] === '!') {
        const m = matchAt(DOCTYPE, text, lt);
        if (!m || typed || started) throw new NmapError('That Nmap file declares its own document type or entities. CyberPad does not read those, so it was not imported.');
        typed = true;
        pos = lt + m[0].length;
        continue;
      }
      if (text[lt + 1] === '/') {
        const m = matchAt(CLOSE, text, lt);
        if (!m || path.pop() !== m[1]) throw new NmapError(DAMAGED);
        close(m[1], path);
        if (!path.length) return true;
        pos = lt + m[0].length;
        continue;
      }
      const tag = matchAt(OPEN, text, lt);
      if (!tag) throw new NmapError(DAMAGED);
      const name = tag[1];
      if (!started && name !== 'nmaprun') throw new NmapError(NOT_NMAP);
      pos = lt + tag[0].length;
      const attrs = new Map();
      let count = 0;
      for (let a = matchAt(ATTR, text, pos); a; a = matchAt(ATTR, text, pos)) {
        if (++count > LIMITS.attrs) throw new NmapError(DAMAGED);
        if (!attrs.has(a[1])) attrs.set(a[1], a[2] !== undefined ? a[2] : a[3]);
        pos += a[0].length;
      }
      const end = matchAt(TAG_END, text, pos);
      if (!end) {
        if (text.indexOf('>', pos) === -1) return cutShort();
        throw new NmapError(DAMAGED);
      }
      pos += end[0].length;
      started = true;
      open(name, (key) => (attrs.has(key) ? decode(attrs.get(key)) : undefined), path);
      if (end[1]) {
        close(name, path);
        if (!path.length) return true;
      } else {
        path.push(name);
        if (path.length > LIMITS.depth) throw new NmapError(DAMAGED);
      }
    }
  }

  const IPV4 = /^\d{1,3}(?:\.\d{1,3}){3}$/;
  const IPV6 = /^(?=[^%]*:[^%]*:)[0-9A-Fa-f:.]{2,45}(?:%[A-Za-z0-9.-]{1,32})?$/;
  const MAC = /^[0-9A-Fa-f]{2}(?::[0-9A-Fa-f]{2}){5}$/;
  const PROTOCOLS = new Set(['tcp', 'udp', 'sctp', 'ip']);

  function addCount(list, state, n) {
    const held = list.find((e) => e[0] === state);
    if (held) held[1] += n;
    else if (list.length < 20) list.push([state, n]);
  }

  function readScan(text) {
    const scan = { args: '', version: '', start: null, up: null, total: null, hosts: [], complete: false, dropped: 0 };
    let host = null;
    let port = null;
    let ports = 0;
    let room = LIMITS.scripts;
    let failed = false;
    const short = (v) => cut(v || '', LIMITS.text);

    const open = (name, get, path) => {
      const parent = path[path.length - 1];
      const inHost = host !== null && path[1] === 'host';
      if (name === 'nmaprun' && !path.length) {
        scan.args = cut(get('args') || '', LIMITS.args);
        scan.version = cut(get('version') || '', 20);
        scan.start = wholeNumber(get('start'), 4102444800); // up to the year 2100
      } else if (name === 'host' && path.length === 1) {
        host = { addr: '', mac: '', vendor: '', names: [], state: '', os: null, ports: [], other: [] };
      } else if (name === 'finished' && parent === 'runstats') {
        failed = get('exit') === 'error';
      } else if (name === 'hosts' && parent === 'runstats') {
        scan.up = wholeNumber(get('up'), 1e10);
        scan.total = wholeNumber(get('total'), 1e10);
      } else if (!inHost) {
        return;
      } else if (path.length === 2) {
        if (name === 'status') host.state = short(get('state'));
        else if (name === 'address') {
          const addr = get('addr') || '';
          if (get('addrtype') === 'mac') {
            if (MAC.test(addr)) { host.mac = addr; host.vendor = short(get('vendor')); }
          } else if (!host.addr && (IPV4.test(addr) || IPV6.test(addr))) host.addr = addr;
        }
      } else if (name === 'hostname' && parent === 'hostnames') {
        const v = short(get('name'));
        if (v && host.names.length < LIMITS.names && !host.names.includes(v)) host.names.push(v);
      } else if (name === 'osmatch' && parent === 'os') {
        const accuracy = wholeNumber(get('accuracy'), 100) || 0;
        if (!host.os || accuracy > host.os.accuracy) host.os = { name: short(get('name')), accuracy };
      } else if (name === 'extraports' && parent === 'ports') {
        const n = wholeNumber(get('count'), 1e6);
        if (n) addCount(host.other, short(get('state')), n);
      } else if (name === 'port' && parent === 'ports') {
        const id = wholeNumber(get('portid'), 65535);
        const proto = get('protocol');
        if (id !== null && PROTOCOLS.has(proto)) port = { id, proto, state: '', service: '', version: '', scripts: [] };
      } else if (port && parent === 'port' && name === 'state') {
        port.state = short(get('state'));
      } else if (port && parent === 'port' && name === 'service') {
        const base = short(get('name'));
        port.service = get('tunnel') === 'ssl' ? `ssl/${base}` : base;
        const extra = short(get('extrainfo'));
        port.version = [short(get('product')), short(get('version')), extra && `(${extra})`].filter(Boolean).join(' ');
      } else if (name === 'script' && ((port && parent === 'port') || parent === 'hostscript')) {
        const whole = get('output') || '';
        const output = whole.length > LIMITS.script ? `${cut(whole, LIMITS.script)}\n[cut at ${LIMITS.script} characters]` : whole;
        if (output.length > room) { scan.dropped++; return; }
        room -= output.length;
        const list = port && parent === 'port' ? port.scripts : (host.scripts = host.scripts || []);
        list.push({ id: short(get('id')), output });
      }
    };

    const close = (name, path) => {
      if (name === 'port' && port && path[path.length - 1] === 'ports') {
        if (ports < LIMITS.ports) { host.ports.push(port); ports++; } else scan.dropped++;
        port = null;
      } else if (name === 'host' && host && path.length === 1) {
        if (scan.hosts.length < LIMITS.hosts) scan.hosts.push(host); else scan.dropped++;
        host = null;
        port = null;
      }
    };

    scan.complete = walk(text, open, close) && !failed;
    return scan;
  }

  /** Reads a file: { ok: true, scan } or { ok: false, error }. Never throws on bad input. */
  function parse(text) {
    if (typeof text !== 'string') return { ok: false, error: NOT_NMAP };
    if (text.length > LIMITS.input) return { ok: false, error: 'That Nmap file is too large.' };
    try {
      return { ok: true, scan: readScan(text) };
    } catch (err) {
      if (err instanceof NmapError) return { ok: false, error: err.message };
      throw err;
    }
  }

  // ------------------------------------------------------------------- note

  const LABELS = Object.freeze({
    en: Object.freeze({
      hosts: (n) => `${n} host${n === 1 ? '' : 's'}`, command: 'Command', started: 'Started', up: 'Hosts up', of: 'of',
      cols: ['Host', 'Name', 'Port', 'State', 'Service', 'Version'], noAddress: 'Host without an address',
      names: 'Names', os: 'OS', other: 'Other ports', hostScripts: 'Host scripts', quiet: 'Hosts up without listed ports',
      partial: 'The scan was interrupted: this note holds only what was complete in the file.',
      left: 'Left out because of the size limits', none: 'No open ports were found.',
      rows: (n) => `${n} table row${n === 1 ? '' : 's'}`, scripts: (n) => `${n} script output${n === 1 ? '' : 's'}`,
      sections: (n) => `the details of ${n} host${n === 1 ? '' : 's'}`, dropped: (n) => `${n} other item${n === 1 ? '' : 's'}`,
    }),
    it: Object.freeze({
      hosts: (n) => `${n} host`, command: 'Comando', started: 'Avvio', up: 'Host attivi', of: 'di',
      cols: ['Host', 'Nome', 'Porta', 'Stato', 'Servizio', 'Versione'], noAddress: 'Host senza indirizzo',
      names: 'Nomi', os: 'Sistema operativo', other: 'Altre porte', hostScripts: 'Script sull\'host', quiet: 'Host attivi senza porte elencate',
      partial: 'La scansione è stata interrotta: questa nota contiene solo ciò che era completo nel file.',
      left: 'Esclusi per i limiti di dimensione', none: 'Nessuna porta aperta trovata.',
      rows: (n) => `${n} righe della tabella`, scripts: (n) => `${n} output di script`,
      sections: (n) => `i dettagli di ${n} host`, dropped: (n) => `${n} altri elementi`,
    }),
  });
  const LANGS = Object.freeze(['en', 'it']);

  const HIDDEN = /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/gu;
  const PLAIN = /^[\p{L}\p{N} .,:/+()'@-]*$/u;

  /** One line of text from the file: plain words as they are, anything else as inline code. */
  function inline(value, max = LIMITS.text) {
    const v = cut(cut(value, max * 4).replace(HIDDEN, ' ').replace(/\s+/g, ' ').trim(), max);
    if (!v || (PLAIN.test(v) && !v.includes('//'))) return v;
    return `\`${v.replace(/`/g, "'")}\``;
  }

  const cell = (value) => inline(value).replace(/\|/g, '\\|');

  /** A code block whose fence is longer than any run of backticks in the text. */
  function codeBlock(text) {
    const clean = text.replace(/\r\n?/g, '\n').replace(HIDDEN, (c) => (c === '\n' || c === '\t' ? c : ' ')).trimEnd();
    let longest = 2;
    for (const m of clean.matchAll(/`+/g)) longest = Math.max(longest, m[0].length);
    const fence = '`'.repeat(longest + 1);
    return `${fence}\n${clean}\n${fence}`;
  }

  const scriptText = (s) => `${cut(s.id, LIMITS.text).replace(HIDDEN, ' ')}:${/^\r?\n/.test(s.output) ? '' : ' '}${s.output.trimEnd()}`;

  const isUp = (h) => h.state === 'up' || (h.state !== 'down' && h.ports.length > 0);

  /** The numbers the dialog shows before anything is created. */
  function summary(scan) {
    const count = (state) => scan.hosts.reduce((sum, h) => sum + h.ports.filter((p) => p.state === state).length, 0);
    return {
      up: scan.up !== null ? scan.up : scan.hosts.filter(isUp).length,
      total: scan.total,
      open: count('open'),
      openFiltered: count('open|filtered'),
      scripts: scan.hosts.reduce((sum, h) => sum + (h.scripts || []).length + h.ports.reduce((n, p) => n + p.scripts.length, 0), 0),
      complete: scan.complete,
    };
  }

  const TARGET4 = /^(?:[\d*][\d,*-]{0,20}\.){3}[\d*][\d,*-]{0,20}(?:\/\d{1,2})?$/;
  const TARGET6 = /^(?=.*:.*:)[0-9A-Fa-f:.]{2,45}(?:\/\d{1,3})?$/;
  const WITH_ADDRESS = new Set(['-S', '-D', '-sI', '-b', '-g', '--exclude', '--dns-servers', '--proxies', '--proxy', '--ip-options']);

  /** What was scanned, from the command; else the only host; else how many hosts. */
  function targetOf(scan, L) {
    const words = scan.args.split(' ').slice(0, 300);
    const targets = words.filter((w, i) => w.length <= 90 && (TARGET4.test(w) || TARGET6.test(w)) && !WITH_ADDRESS.has(words[i - 1]));
    if (targets.length) return targets.length === 1 ? targets[0] : `${targets[0]} +${targets.length - 1}`;
    if (scan.hosts.length === 1 && scan.hosts[0].addr) return scan.hosts[0].addr;
    return L.hosts(scan.hosts.length);
  }

  const pad2 = (n) => String(n).padStart(2, '0');

  /** The note: { title, text, hosts, ports, leftOut }. `leftOut` counts what did not fit; the note says it too. */
  function toMarkdown(scan, { scripts = true, openFiltered = false, lang = 'en' } = {}) {
    const L = LABELS[LANGS.includes(lang) ? lang : 'en'];
    const listed = (p) => p.state === 'open' || (openFiltered && p.state === 'open|filtered');
    const start = scan.start === null ? null : new Date(scan.start * 1000);
    const day = start && `${start.getFullYear()}-${pad2(start.getMonth() + 1)}-${pad2(start.getDate())}`;
    const target = targetOf(scan, L);
    const left = { rows: 0, scripts: 0, sections: 0, dropped: scan.dropped };
    const sum = summary(scan);
    const label = (h) => (h.addr || L.noAddress) + (h.names.length ? ` (${inline(h.names[0])})` : '');
    const others = (h) => {
      const list = h.other.map((e) => [...e]);
      for (const p of h.ports) if (!listed(p)) addCount(list, p.state || '?', 1);
      return list.map(([state, n]) => `${n} ${inline(state)}`).join(', ');
    };

    // The table, a row for each port.
    const cols = L.cols.filter((c, i) => i !== 3 || openFiltered);
    const table = [`| ${cols.join(' | ')} |`, `|${' --- |'.repeat(cols.length)}`];
    let size = 0;
    let ports = 0;
    for (const h of scan.hosts) {
      for (const p of h.ports) {
        if (!listed(p)) continue;
        ports++;
        const cells = [h.addr || L.noAddress, cell(h.names[0] || ''), `${p.id}/${p.proto}`, cell(p.state), cell(p.service), cell(p.version)];
        const row = `| ${cells.filter((c, i) => i !== 3 || openFiltered).join(' | ')} |`;
        if (table.length - 2 >= LIMITS.rows || size + row.length > LIMITS.table) { left.rows++; continue; }
        size += row.length + 1;
        table.push(row);
      }
    }

    // A section for each host with listed ports or host scripts, while there is room.
    const sections = [];
    const quiet = [];
    size += 5000 + scan.args.length; // the head and the notices
    const roomForList = 60000;
    const fits = (text) => size + text.length + 2 <= LIMITS.note - roomForList;
    const take = (text) => { sections.push(text); size += text.length + 2; };
    for (const h of scan.hosts) {
      const shown = h.ports.filter(listed);
      const own = h.scripts || [];
      if (!shown.length && !own.length) {
        if (isUp(h)) quiet.push(h);
        continue;
      }
      const facts = [];
      if (h.names.length > 1) facts.push(`- **${L.names}:** ${h.names.map((n) => inline(n)).join(', ')}`);
      if (h.mac) facts.push(`- **MAC:** ${h.mac}${h.vendor ? ` (${inline(h.vendor)})` : ''}`);
      if (h.os && h.os.name) facts.push(`- **${L.os}:** ${inline(h.os.name)} (${h.os.accuracy}%)`);
      const rest = others(h);
      if (rest) facts.push(`- **${L.other}:** ${rest}`);
      const head = `## ${label(h)}${facts.length ? `\n\n${facts.join('\n')}` : ''}`;
      const blocks = [...shown.map((p) => [`${p.id}/${p.proto} ${inline(p.service)}`.trim(), p.scripts]), [L.hostScripts, own]].filter((b) => b[1].length);
      if (!fits(head)) {
        left.sections++;
        if (scripts) for (const b of blocks) left.scripts += b[1].length;
        continue;
      }
      take(head);
      if (!scripts) continue;
      for (const [title, list] of blocks) {
        const block = `### ${title}\n\n${codeBlock(list.map(scriptText).join('\n\n'))}`;
        if (fits(block)) take(block);
        else left.scripts += list.length;
      }
    }
    if (quiet.length) {
      const lines = [];
      let listSize = 0;
      for (const h of quiet) {
        const rest = others(h);
        const line = `- ${label(h)}${rest ? `: ${rest}` : ''}`;
        if (lines.length >= LIMITS.list || listSize + line.length > roomForList - 1000) { left.sections++; continue; }
        listSize += line.length + 1;
        lines.push(line);
      }
      sections.push(`## ${L.quiet}\n\n${lines.join('\n')}`);
    }

    const head = [];
    if (scan.args) head.push(`- **${L.command}:** \`${cut(scan.args, LIMITS.args).replace(HIDDEN, ' ').replace(/`/g, "'").trim()}\``);
    const version = scan.version ? `Nmap ${inline(scan.version)}` : '';
    if (start) head.push(`- **${L.started}:** ${day} ${pad2(start.getHours())}:${pad2(start.getMinutes())}${version && `, ${version}`}`);
    head.push(`- **${L.up}:** ${sum.up}${sum.total === null ? '' : ` ${L.of} ${sum.total}`}`);
    const missing = ['rows', 'scripts', 'sections', 'dropped'].filter((k) => left[k]).map((k) => L[k](left[k]));
    const notices = [!scan.complete && L.partial, missing.length && `${L.left}: ${missing.join(', ')}.`].filter(Boolean);

    const parts = [`# Nmap ${inline(target)}${day ? `, ${day}` : ''}`];
    if (notices.length) parts.push(`> [!WARNING]\n> ${notices.join('\n> ')}`);
    parts.push(head.join('\n'), ports ? table.join('\n') : L.none, ...sections);
    return {
      title: `Nmap ${target}${day ? `, ${day}` : ''}`,
      text: `${parts.join('\n\n')}\n`,
      hosts: sum.up,
      ports,
      leftOut: left.rows + left.scripts + left.sections + left.dropped,
    };
  }

  return { LIMITS, LANGS, isNmap, parse, summary, toMarkdown };
});
