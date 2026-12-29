'use strict';
// Smoke test of the real page in a real browser: it starts, renders, saves and reloads without a single error.
//   npm run test:page
// Needs an installed Edge or Chrome (or CYBERPAD_BROWSER=<path of one>) and nothing else: the page is served from
// 127.0.0.1 and the browser is driven over the DevTools pipe, which opens no port. The profile is a temporary folder,
// so no real notes are read or written. Not named *.test.js on purpose: `npm test` must not need a browser.

const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
const VERSION = require('../package.json').version;
const TOTAL_MS = 90000; // the whole run
const WAIT_MS = 20000; // one condition on the page
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' };

function findBrowser() {
  if (process.env.CYBERPAD_BROWSER) return process.env.CYBERPAD_BROWSER;
  const windows = [process.env['ProgramFiles(x86)'], process.env.ProgramFiles, process.env.LOCALAPPDATA].filter(Boolean)
    .flatMap((base) => [path.join(base, 'Microsoft/Edge/Application/msedge.exe'), path.join(base, 'Google/Chrome/Application/chrome.exe')]);
  const others = ['/usr/bin/microsoft-edge', '/usr/bin/google-chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'];
  const found = (process.platform === 'win32' ? windows : others).find((p) => fs.existsSync(p));
  if (!found) throw new Error('No Edge or Chrome found. Set CYBERPAD_BROWSER to the path of one.');
  return found;
}

/** Serves index.html, css/ and js/ only: the list is made up front, and a request never becomes a file path. */
function startServer() {
  const files = new Map([['/', 'index.html']]);
  for (const dir of ['css', 'js']) {
    for (const entry of fs.readdirSync(path.join(ROOT, dir), { recursive: true, withFileTypes: true })) {
      if (!entry.isFile()) continue;
      const rel = path.relative(ROOT, path.join(entry.parentPath || entry.path, entry.name)).split(path.sep).join('/');
      files.set('/' + rel, rel);
    }
  }
  const server = http.createServer((req, res) => {
    const rel = req.method === 'GET' ? files.get(req.url.split('?')[0]) : undefined;
    if (!rel) { res.writeHead(404).end(); return; }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(rel)] || 'application/octet-stream', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store' });
    res.end(fs.readFileSync(path.join(ROOT, rel)));
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

/** DevTools protocol over file descriptors 3 and 4: JSON messages that end with a NUL byte. */
function connect(child, onEvent) {
  const pending = new Map();
  let nextId = 0;
  let chunks = [];
  let closed = null;
  const fail = (err) => {
    closed = closed || err;
    for (const p of pending.values()) p.reject(closed);
    pending.clear();
  };
  child.once('error', fail);
  child.once('exit', (code) => fail(new Error(`the browser ended early (exit code ${code})`)));
  child.stdio[3].on('error', fail);
  child.stdio[4].on('error', fail);
  child.stdio[4].on('data', (data) => {
    let end;
    while ((end = data.indexOf(0)) >= 0) {
      const msg = JSON.parse(Buffer.concat([...chunks, data.subarray(0, end)]).toString('utf8'));
      chunks = [];
      data = data.subarray(end + 1);
      const p = pending.get(msg.id);
      if (!p) { if (msg.method) onEvent(msg.method, msg.params, msg.sessionId); continue; }
      pending.delete(msg.id);
      if (msg.error) p.reject(new Error(`${p.method}: ${msg.error.message}`));
      else p.resolve(msg.result);
    }
    if (data.length) chunks.push(data);
  });
  return (method, params = {}, sessionId = undefined) => new Promise((resolve, reject) => {
    if (closed) { reject(closed); return; }
    const id = ++nextId;
    pending.set(id, { method, resolve, reject });
    child.stdio[3].write(JSON.stringify({ id, method, params, sessionId }) + '\0');
  });
}

async function run(send, origin, state) {
  const { problems } = state;
  const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
  state.sessionId = sessionId;
  const cdp = (method, params) => send(method, params, sessionId);
  for (const domain of ['Runtime', 'Log', 'Page', 'Network']) await cdp(`${domain}.enable`);

  const evaluate = async (expression) => {
    const r = await cdp('Runtime.evaluate', { expression, returnByValue: true });
    if (r.exceptionDetails) throw new Error(`${expression}: ${r.exceptionDetails.exception?.description || r.exceptionDetails.text}`);
    return r.result.value;
  };
  const waitFor = async (what, expression) => {
    const end = Date.now() + WAIT_MS;
    while (!(await evaluate(expression))) {
      if (Date.now() > end) throw new Error(`timed out waiting for: ${what}`);
      await new Promise((r) => setTimeout(r, 50));
    }
  };
  const noProblems = (when) => assert.deepEqual(problems, [], `errors ${when}`);
  // The last things init() does are to end the start-up screen and to focus the editor.
  const started = `document.readyState === 'complete' && document.getElementById('boot').hidden && document.activeElement === document.getElementById('editor')`;

  await cdp('Page.navigate', { url: `${origin}/` });
  await waitFor('the page to start', started);
  assert.ok((await evaluate(`document.getElementById('st-version').textContent`)).includes(VERSION), 'the status bar shows the version');
  assert.ok(await evaluate(`document.getElementById('editor').value.length > 0`), 'a first run opens the welcome note');
  noProblems('while starting');
  console.log('ok - starts with the welcome note');

  const text = [
    '# Smoke heading', '', 'Some **bold text**.', '',
    '<img src=x onerror="window.injected=1"><script>window.injected=1</script>', '',
    '[link](javascript:window.injected=1)',
  ].join('\n');
  await evaluate(`document.getElementById('editor').select()`);
  await cdp('Input.insertText', { text });
  await waitFor('the preview to follow the editor', `[...document.querySelectorAll('#preview h1')].some((e) => e.textContent.includes('Smoke heading'))`);
  assert.equal(await evaluate(`document.querySelector('#preview strong').textContent`), 'bold text');
  assert.equal(await evaluate(`document.querySelectorAll('#preview img, #preview script, #preview a[href^="javascript:" i]').length`), 0, 'markup in a note stays text');
  assert.equal(await evaluate('typeof window.injected'), 'undefined', 'nothing in a note runs');
  noProblems('while typing');
  console.log('ok - renders what is typed, and runs none of it');

  await waitFor('the note to be saved', `(localStorage.getItem('cyberpad.v1') || '').includes('Smoke heading')`);
  await evaluate('window.beforeReload = true');
  await cdp('Page.reload');
  await waitFor('the page to start again', `!window.beforeReload && ${started}`);
  assert.equal(await evaluate(`document.getElementById('editor').value`), text, 'the note is back after a reload');
  noProblems('after the reload');
  console.log('ok - saves, and opens the same note after a reload');
}

async function main() {
  const browser = findBrowser();
  const server = await startServer();
  const origin = `http://127.0.0.1:${server.address().port}`;
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'cyberpad-smoke-'));
  const state = { problems: [], sessionId: null };
  const report = (kind, detail) => state.problems.push(`${kind}: ${String(detail).slice(0, 500)}`);
  console.log(`browser: ${browser}`);

  const child = spawn(browser, [
    '--headless=new', '--remote-debugging-pipe', `--user-data-dir=${profile}`,
    '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--disable-sync',
    '--disable-background-networking', '--disable-component-update',
    '--enable-automation', '--do-not-de-elevate', // hosted runners are administrators: a relaunch would drop the pipe
    'about:blank',
  ], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'], windowsHide: true });
  const exited = new Promise((resolve) => { child.once('exit', resolve); child.once('error', resolve); });

  const send = connect(child, (method, p, sessionId) => {
    if (!state.sessionId || sessionId !== state.sessionId) return;
    if (method === 'Runtime.exceptionThrown') report('exception', p.exceptionDetails.exception?.description || p.exceptionDetails.text);
    else if (method === 'Runtime.consoleAPICalled' && (p.type === 'error' || p.type === 'assert')) report('console.error', p.args.map((a) => a.value ?? a.description).join(' '));
    else if (method === 'Log.entryAdded' && p.entry.level === 'error') report('browser log', `${p.entry.text} ${p.entry.url || ''}`); // CSP violations, 404s
    else if (method === 'Page.javascriptDialogOpening') report('dialog', p.message || p.type);
    else if (method === 'Network.requestWillBeSent' && !/^(data|blob):/.test(p.request.url) && new URL(p.request.url).origin !== origin) report('outside request', p.request.url);
  });

  let timer;
  try {
    const timeout = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`no result after ${TOTAL_MS / 1000} s`)), TOTAL_MS); });
    await Promise.race([run(send, origin, state), timeout]);
  } catch (err) {
    if (state.problems.length) console.error(`errors reported by the page:\n  ${state.problems.join('\n  ')}`);
    throw err;
  } finally {
    clearTimeout(timer);
    // Browser.close lets the browser end its own child processes; kill() is for one that does not answer.
    send('Browser.close').catch(() => {});
    const killer = setTimeout(() => child.kill(), 5000);
    await exited;
    clearTimeout(killer);
    server.closeAllConnections();
    server.close();
    try {
      fs.rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
    } catch (err) {
      console.warn(`the temporary profile was not removed: ${profile} (${err.code})`);
    }
  }
}

main().catch((err) => {
  console.error(`FAILED: ${err.message}`);
  process.exitCode = 1;
});
