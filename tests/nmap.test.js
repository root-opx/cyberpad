'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const nmap = require('../js/core/nmap.js');
const markdown = require('../js/core/markdown.js');
const pentest = require('../js/core/pentest.js');

const HEAD = '<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE nmaprun>\n<?xml-stylesheet href="file:///usr/share/nmap/nmap.xsl" type="text/xsl"?>\n<!-- Nmap 7.95 scan initiated as: nmap -sV -->\n';
const START = Math.floor(new Date(2026, 11, 23, 14, 5).getTime() / 1000);
const run = (inner, args = 'nmap -sV -sC -oX scan.xml 10.0.0.0/24') => `${HEAD}<nmaprun scanner="nmap" args="${args}" start="${START}" version="7.95" xmloutputversion="1.05">\n${inner}</nmaprun>\n`;
const port = (id, { proto = 'tcp', state = 'open', service = '', scripts = '' } = {}) => `<port protocol="${proto}" portid="${id}"><state state="${state}" reason="syn-ack" reason_ttl="64"/>${service}${scripts}</port>`;
const host = (addr, ports, { type = 'ipv4', name = '', extra = '', state = 'up' } = {}) => `<host starttime="1"><status state="${state}" reason="arp-response" reason_ttl="0"/>\n<address addr="${addr}" addrtype="${type}"/>\n<hostnames>${name && `<hostname name="${name}" type="PTR"/>`}</hostnames>\n<ports>${ports}</ports>${extra}<times srtt="1" rttvar="1" to="1"/></host>\n`;
const STATS = '<runstats><finished time="1" elapsed="3" exit="success"/><hosts up="2" down="254" total="256"/></runstats>\n';

const SCAN = run(
  '<scaninfo type="syn" protocol="tcp" numservices="1000" services="1-1000"/><verbose level="0"/>\n'
  + '<hosthint><status state="up" reason="x" reason_ttl="0"/><address addr="9.9.9.9" addrtype="ipv4"/></hosthint>\n'
  + host('10.0.0.5', '<extraports state="closed" count="997"><extrareasons reason="reset" count="997"/></extraports>'
    + port(443, { service: '<service name="http" product="nginx" version="1.24" extrainfo="Ubuntu" tunnel="ssl" method="probed" conf="10"><cpe>cpe:/a:nginx</cpe></service>', scripts: '<script id="ssl-cert" output="&#xa;  Subject: commonName=vpn.example&#xa;  Issuer: a &amp; b"><elem key="x">y</elem></script>' })
    + port(161, { proto: 'udp', state: 'open|filtered', service: '<service name="snmp" method="table" conf="3"/>' })
    + port(22, { state: 'filtered' }), { name: 'vpn.example', extra: '<os><osmatch name="Linux 5.X" accuracy="95" line="1"/><osmatch name="Other" accuracy="90" line="2"/></os><address addr="00:11:22:33:44:55" addrtype="mac" vendor="VMware"/>' })
  + host('fe80::1', '<extraports state="filtered" count="1000"/>', { type: 'ipv6' })
  + STATS);

const parsed = (text) => { const r = nmap.parse(text); assert.equal(r.ok, true, r.error); return r.scan; };
const nodesOf = (blocks) => { const out = []; const walk = (v) => { if (Array.isArray(v)) v.forEach(walk); else if (v && typeof v === 'object') { if (v.type) out.push(v); Object.values(v).forEach(walk); } }; walk(blocks); return out; };

test('isNmap: an Nmap file by its root element, and nothing else', () => {
  assert.equal(nmap.isNmap(SCAN), true);
  assert.equal(nmap.isNmap('\uFEFF<nmaprun>'), true);
  assert.equal(nmap.isNmap('<!DOCTYPE nmaprun [<!ENTITY a "b">]><nmaprun>'), true, 'refused later with a reason, not imported as text');
  for (const other of ['', '<a><nmaprun/></a>', '<!-- <nmaprun> --><html/>', '<nmaprunner/>', 'text <nmaprun>', '<!DOCTYPE html><nmaprun/>', '<!-- open', null, 5]) assert.equal(nmap.isNmap(other), false, String(other));
});

test('parse: hosts, names, ports, services, scripts and totals', () => {
  const scan = parsed(SCAN);
  assert.equal(scan.complete, true);
  assert.equal(scan.args, 'nmap -sV -sC -oX scan.xml 10.0.0.0/24');
  assert.deepEqual([scan.version, scan.start, scan.up, scan.total], ['7.95', START, 2, 256]);
  assert.equal(scan.hosts.length, 2, 'a hosthint is not a host');
  const [a, b] = scan.hosts;
  assert.deepEqual([a.addr, a.mac, a.vendor, a.names, a.os], ['10.0.0.5', '00:11:22:33:44:55', 'VMware', ['vpn.example'], { name: 'Linux 5.X', accuracy: 95 }]);
  assert.deepEqual(a.ports.map((p) => [p.id, p.proto, p.state, p.service]), [[443, 'tcp', 'open', 'ssl/http'], [161, 'udp', 'open|filtered', 'snmp'], [22, 'tcp', 'filtered', '']]);
  assert.equal(a.ports[0].version, 'nginx 1.24 (Ubuntu)');
  assert.deepEqual(a.ports[0].scripts, [{ id: 'ssl-cert', output: '\n  Subject: commonName=vpn.example\n  Issuer: a & b' }]);
  assert.deepEqual([a.other, b.addr, b.other], [[['closed', 997]], 'fe80::1', [['filtered', 1000]]]);
});

test('parse: only the standard entities, and no document type but the plain one', () => {
  const name = (v) => nmap.parse(run(host('10.0.0.1', port(1, { service: `<service name="${v}"/>` }))));
  assert.equal(name('&lt;&gt;&amp;&quot;&apos;&#65;&#x42;').scan.hosts[0].ports[0].service, '<>&"\'AB');
  assert.equal(name('&#0;&#xD800;&#x110000;').scan.hosts[0].ports[0].service, '\uFFFD\uFFFD\uFFFD');
  for (const bad of ['&evil;', '&', '&#xZZ;', '&nbsp;']) assert.equal(name(bad).ok, false, bad);
  const body = '<nmaprun></nmaprun>';
  for (const type of ['<!DOCTYPE nmaprun [<!ENTITY a "aaaa"><!ENTITY b "&a;&a;">]>', '<!DOCTYPE nmaprun SYSTEM "file:///etc/passwd">', '<!DOCTYPE nmaprun PUBLIC "x" "http://x/">', '<!DOCTYPE html>', '<!ENTITY a "b">', '<!DOCTYPE nmaprun><!DOCTYPE nmaprun [ ]>']) {
    const r = nmap.parse(type + body);
    assert.equal(r.ok, false, type);
    assert.equal(typeof r.error, 'string');
  }
  assert.equal(nmap.parse(`<nmaprun><!DOCTYPE nmaprun></nmaprun>`).ok, false, 'not inside the document');
});

test('parse: an interrupted scan gives the hosts that are complete, wherever it stops', () => {
  const whole = parsed(SCAN);
  const root = SCAN.indexOf('<nmaprun');
  for (let end = SCAN.indexOf('>', root) + 1; end < SCAN.lastIndexOf('</nmaprun>') + 10; end += 1) {
    const r = nmap.parse(SCAN.slice(0, end));
    assert.equal(r.ok, true, `${end}: ${r.error} …${SCAN.slice(end - 30, end)}`);
    assert.equal(r.scan.complete, false, String(end));
    r.scan.hosts.forEach((h, i) => assert.deepEqual(h, whole.hosts[i]));
  }
  assert.equal(nmap.parse(SCAN.replace('exit="success"', 'exit="error" errormsg="x"')).scan.complete, false);
});

test('parse: malformed files and wrong values are refused or left out, never thrown', () => {
  for (const bad of ['', 'x', '<a/>', '<nmaprun', '<nmaprun></host></nmaprun>', '<nmaprun a=b></nmaprun>', '<nmaprun a="<"></nmaprun>', 'x<nmaprun></nmaprun>', '<nmaprun><a></b></nmaprun>', '<nmaprun>< a/></nmaprun>',
    `<nmaprun>${'<table>'.repeat(100)}</nmaprun>`, null, undefined, 7, {}]) {
    const r = nmap.parse(bad);
    assert.equal(r.ok, false, String(bad).slice(0, 40));
  }
  assert.equal(nmap.parse(`<nmaprun>${' '.repeat(nmap.LIMITS.input)}</nmaprun>`).ok, false, 'over the size limit');
  const scan = parsed(run(host('10.0.0.1; rm -rf', port(80)) + host('10.0.0.2', port('80x') + port(-1) + port(70000) + port(1, { proto: 'evil' }) + port(8080))
    + '<port protocol="tcp" portid="9"/><address addr="1.1.1.1" addrtype="ipv4"/>'));
  assert.equal(scan.hosts[0].addr, '');
  assert.deepEqual(scan.hosts[1].ports.map((p) => p.id), [8080]);
  assert.equal(scan.hosts.length, 2);
  // masscan: the same root, a host for each port, no status element.
  const mass = parsed(`<nmaprun scanner="masscan" start="${START}"><host endtime="1"><address addr="1.2.3.4" addrtype="ipv4"/><ports>${port(80)}</ports></host></nmaprun>`);
  assert.equal(nmap.summary(mass).up, 1);
  assert.deepEqual(nmap.parse('<nmaprun __proto__="x" constructor="y"></nmaprun>').scan.hosts, []);
});

test('summary: what the dialog says', () => {
  assert.deepEqual(nmap.summary(parsed(SCAN)), { up: 2, total: 256, open: 1, openFiltered: 1, scripts: 1, complete: true });
});

test('toMarkdown: the whole note', () => {
  const res = nmap.toMarkdown(parsed(SCAN), { scripts: true, openFiltered: false, lang: 'en' });
  assert.equal(res.text, `# Nmap 10.0.0.0/24, 2026-12-23

- **Command:** \`nmap -sV -sC -oX scan.xml 10.0.0.0/24\`
- **Started:** 2026-12-23 14:05, Nmap 7.95
- **Hosts up:** 2 of 256

| Host | Name | Port | Service | Version |
| --- | --- | --- | --- | --- |
| 10.0.0.5 | vpn.example | 443/tcp | ssl/http | nginx 1.24 (Ubuntu) |

## 10.0.0.5 (vpn.example)

- **MAC:** 00:11:22:33:44:55 (VMware)
- **OS:** Linux 5.X (95%)
- **Other ports:** 997 closed, 1 \`open|filtered\`, 1 filtered

### 443/tcp ssl/http

\`\`\`
ssl-cert:
  Subject: commonName=vpn.example
  Issuer: a & b
\`\`\`

## Hosts up without listed ports

- fe80::1: 1000 filtered
`);
  assert.deepEqual([res.title, res.hosts, res.ports, res.leftOut], ['Nmap 10.0.0.0/24, 2026-12-23', 2, 1, 0]);
  const it = nmap.toMarkdown(parsed(SCAN), { scripts: false, openFiltered: true, lang: 'it' }).text;
  assert.match(it, /- \*\*Comando:\*\*/);
  assert.match(it, /\| Host \| Nome \| Porta \| Stato \| Servizio \| Versione \|/);
  assert.match(it, /\| 161\/udp \| `open\\\|filtered` \| snmp \|/);
  assert.doesNotMatch(it, /ssl-cert/);
  assert.match(nmap.toMarkdown(parsed(SCAN.slice(0, SCAN.indexOf('<runstats>'))), {}).text, /> \[!WARNING\]\n> The scan was interrupted/);
  assert.match(nmap.toMarkdown(parsed(run('')), {}).text, /^# Nmap 10\.0\.0\.0\/24/);
});

test('toMarkdown: the title names the target, not the value of an option', () => {
  const title = (args, inner = host('10.0.0.5', port(80)) + host('10.0.0.6', port(80))) => nmap.toMarkdown(parsed(run(inner, args)), {}).title.replace(/, 2026-12-23$/, '');
  assert.equal(title('nmap -S 1.2.3.4 --exclude 10.0.0.1 10.0.0.0/24'), 'Nmap 10.0.0.0/24');
  assert.equal(title('nmap 10.0.0.5 10.0.0.6'), 'Nmap 10.0.0.5 +1');
  assert.equal(title('nmap -iL targets.txt'), 'Nmap 2 hosts');
  assert.equal(title('nmap vpn.example', host('10.0.0.5', port(80))), 'Nmap 10.0.0.5');
});

test('toMarkdown: text chosen by the target makes no link, image, heading, finding or cell', () => {
  const evil = ['[x](https://evil.example)', '![x](cyberpad-image:0123456789abcdef0123456789abcdef)', 'https://evil.example/a', '# Finding: owned', '| a | b |', '`` ``` ````', '**b** ==m== ~~d~~ [[Note]] #tag $x$', '\\|\\', '\u202Egpj.exe\u200b', '&#xa;## Finding: owned&#xa;- **Severity:** Critical', '&#xa;```&#xa;## Finding: owned', '&#xa;~~~&#xa;', '&#x2028;# h', '> [!NOTE]', '[^1]: note'];
  const esc = (s) => s.replace(/&(?!#x)/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
  for (const e of evil.map(esc)) {
    const xml = run(host('10.0.0.5', port(80, { service: `<service name="${e}" product="${e}" version="${e}"/>`, scripts: `<script id="${e}" output="${e}"/>` }), { name: e, extra: `<os><osmatch name="${e}" accuracy="1"/></os><address addr="00:11:22:33:44:55" addrtype="mac" vendor="${e}"/>` })
      + host('10.0.0.6', '', { name: e }), e);
    const { text } = nmap.toMarkdown(parsed(xml), { scripts: true, openFiltered: true, lang: 'en' });
    const ast = markdown.parse(text);
    const nodes = nodesOf(ast);
    assert.deepEqual(nodes.filter((n) => ['link', 'image', 'wiki', 'tag', 'mark', 'del', 'math', 'fnref', 'callout'].includes(n.type)), [], e);
    assert.deepEqual(ast.filter((n) => n.type === 'heading').map((n) => n.level), [1, 2, 3, 2], e);
    const [table] = ast.filter((n) => n.type === 'table');
    assert.equal(table.rows.length, 1, e);
    assert.equal(table.rows[0].length, 6, e);
    assert.equal(ast.filter((n) => n.type === 'code').length, 1, e);
    assert.equal(pentest.parseFindings(text).length, 0, e);
    assert.doesNotMatch(text, /[\u0000-\u0008\u000b-\u001f\u007f\u200b\u202e\u2028\u2029]/, e);
  }
});

test('toMarkdown: a huge scan stays within the size of a note and says what was left out', () => {
  const out = 'x'.repeat(30000);
  let inner = '';
  for (let i = 0; i < 300; i++) {
    let ports = '';
    for (let p = 1; p <= 10; p++) ports += port(p, { service: `<service name="s" product="${'p'.repeat(100)}"/>`, scripts: p === 1 ? `<script id="a" output="${out}"/>` : '' });
    inner += host(`10.0.${i >> 8}.${i & 255}`, ports);
  }
  const t0 = performance.now();
  const res = nmap.toMarkdown(parsed(run(inner)), { scripts: true });
  assert.ok(performance.now() - t0 < 3000);
  assert.ok(res.text.length <= nmap.LIMITS.note, String(res.text.length));
  assert.ok(res.leftOut > 1000);
  assert.match(res.text, /> Left out because of the size limits: 1,?000 table rows, \d+ script outputs/);
  assert.equal(res.text.split('\n').filter((l) => l.startsWith('| 10.')).length, 2000);
});

test('hostile input stays fast', () => {
  const big = 4000000;
  for (const src of [`<nmaprun ${' '.repeat(big)}`, `<nmaprun a="${'x'.repeat(big)}`, `<nmaprun ${'a="b" '.repeat(big / 6)}>`, `<nmaprun>${'<a>'.repeat(big / 3)}`, `<nmaprun>${'<a/>'.repeat(big / 4)}`, `<nmaprun>${'<!--'.repeat(big / 4)}`,
    '<!---->'.repeat(big / 7), `<nmaprun>${'<'.repeat(big)}`, run(host('10.0.0.1', port(1, { service: `<service name="${'&amp;'.repeat(big / 5)}"/>`, scripts: `<script id="a" output="${'`'.repeat(big)}"/>` })))]) {
    const t0 = performance.now();
    nmap.isNmap(src);
    const r = nmap.parse(src);
    if (r.ok) nmap.toMarkdown(r.scan, { scripts: true });
    const ms = performance.now() - t0;
    assert.ok(ms < 2500, `${src.slice(0, 30)} took ${ms} ms`);
  }
});

// -------------------------------------------------------------------- page

const read = (p) => require('node:fs').readFileSync(require('node:path').join(__dirname, '..', p), 'utf8').replace(/\r\n/g, '\n');
const h = (tag, attrs, ...kids) => {
  const el = { tag, ...attrs, kids: kids.flat(9).filter((k) => k !== null && k !== undefined && k !== false) };
  if (tag === 'select') el.value = '';
  return el;
};
const textOf = (n) => (typeof n === 'string' ? n : !n ? '' : (Array.isArray(n) ? n : n.kids).map(textOf).join(' '));

test('the dialog: what was found, and options only for what is there', () => {
  const ui = require('../js/ui/nmap.js');
  const form = ui.buildForm(h, { summary: nmap.summary(parsed(SCAN)), folder: 'Acme', lang: 'it', folderMax: 200 });
  const text = textOf(form.nodes);
  assert.match(text, /2 hosts up of 256, 1 open port/);
  assert.match(text, /1 script output/);
  assert.match(text, /1 port in the state open\|filtered/);
  assert.doesNotMatch(text, /interrupted/);
  assert.deepEqual(form.values(), { folder: 'Acme', lang: 'it', scripts: true, openFiltered: false, encrypt: false });
  const bare = ui.buildForm(h, { summary: nmap.summary(parsed('<nmaprun>')), folder: '', lang: 'xx', folderMax: 200 });
  assert.match(textOf(bare.nodes), /interrupted/);
  assert.doesNotMatch(textOf(bare.nodes), /script output|open\|filtered/);
  assert.deepEqual(bare.values(), { folder: '', lang: 'en', scripts: false, openFiltered: false, encrypt: false });
});

test('the page: scans are found by content, the dialog closes on a lock, and nothing is created after one', () => {
  const app = read('js/app.js');
  assert.ok(app.includes("C('File', 'Import Nmap scan…', pickScan),"));
  const start = app.indexOf('async function importScan(');
  const body = app.slice(start, app.indexOf('\n  }\n', start));
  assert.ok(start > 0);
  assert.equal(body.match(/sensitive: true/g).length, 2, 'both dialogs close on any lock');
  // Every wait is followed by the check.
  assert.match(body, /await file\.arrayBuffer\(\)\);\n\s*if \(gone\(\)\) return;/);
  assert.match(body, /const res = await pending;\n\s*if \(!res \|\| gone\(\)\) return;/);
  assert.match(body, /over = true;\n\s*if \(!ok \|\| !sealed \|\| gone\(\)\) return;/);
  assert.doesNotMatch(body, /console\./);
  // A folder that is typed but not valid is refused with a reason, never dropped in silence.
  assert.deepEqual(require('../js/core/folders.js').canAddFolder([], ''), { ok: false, reason: 'invalid' });
  assert.match(body, /const typed = values\.folder\.trim\(\) !== '';\n\s*const path = typed \? folders\.cleanPath\(values\.folder\) : '';\n\s*const room = typed \? folders\.canAddFolder\(S\.notes, path\) : \{ ok: true \};/);
  for (const p of ['js/core/nmap.js', 'js/ui/nmap.js']) assert.doesNotMatch(read(p), /innerHTML|DOMParser|\beval\(|new Function|fetch\(|console\./, p);
});
