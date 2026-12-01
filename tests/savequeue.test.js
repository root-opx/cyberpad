'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createSaveQueue } = require('../js/core/savequeue.js');

const tick = () => new Promise((r) => setImmediate(r));

/** A step whose calls wait until the test lets each one through, in any order it likes. */
function gate() {
  const calls = [];
  const fn = (...args) => new Promise((resolve, reject) => { calls.push({ args, resolve, reject }); });
  return { fn, calls };
}

/** A queue over a counter "state" with a store that remembers every write. */
function rig({ seal, write, retry } = {}) {
  const world = { state: 0, stored: [], rounds: [] };
  const queue = createSaveQueue({
    snapshot: () => ({ seq: world.state, text: `state-${world.state}` }),
    seal: seal || ((snap) => `sealed(${snap.text})`),
    write: write || (async (stored) => { world.stored.push(stored); }),
    retry,
    settled: (r) => world.rounds.push(r),
  });
  return { world, queue };
}

test('one request: snapshot, seal, write, then the result', async () => {
  const { world, queue } = rig();
  world.state = 7;
  const r = await queue.request();
  assert.equal(r.ok, true);
  assert.equal(r.stage, null);
  assert.equal(r.snap.seq, 7);
  assert.equal(r.stored, 'sealed(state-7)');
  assert.deepEqual(world.stored, ['sealed(state-7)']);
  assert.equal(queue.busy(), false);
});

test('with a synchronous seal the write starts inside request(), before it returns', () => {
  let written = null;
  const queue = createSaveQueue({
    snapshot: () => ({ text: 'plain' }),
    seal: (snap) => snap.text,
    write: (stored) => { written = stored; return Promise.resolve(); },
  });
  queue.request();
  assert.equal(written, 'plain', 'a page-hide handler still writes in time');
});

test('nothing is written before the seal has finished, and "saved" only comes after the write', async () => {
  const sealing = gate();
  const writing = gate();
  const { world, queue } = rig({ seal: sealing.fn, write: writing.fn });
  let done = false;
  const p = queue.request().then((r) => { done = true; return r; });
  await tick();
  assert.equal(sealing.calls.length, 1);
  assert.equal(writing.calls.length, 0, 'no write while the state is still being encrypted');
  sealing.calls[0].resolve('ciphertext-0');
  await tick();
  assert.equal(writing.calls.length, 1);
  assert.equal(writing.calls[0].args[0], 'ciphertext-0', 'only the sealed text reaches the writer');
  assert.equal(done, false, 'not reported saved while the write is in flight');
  assert.equal(world.rounds.length, 0);
  writing.calls[0].resolve();
  assert.equal((await p).ok, true);
  assert.equal(world.rounds.length, 1);
});

test('one save at a time: requests during a round never start a second seal or write', async () => {
  const sealing = gate();
  const writing = gate();
  const { world, queue } = rig({ seal: sealing.fn, write: writing.fn });
  const first = queue.request();
  world.state = 1;
  const second = queue.request();
  world.state = 2;
  const third = queue.request();
  assert.equal(second, first, 'a request during a round joins it');
  assert.equal(third, first);
  await tick();
  assert.equal(sealing.calls.length, 1);
  assert.equal(queue.waiting(), true);
  sealing.calls[0].resolve('c0');
  await tick();
  assert.equal(sealing.calls.length, 1, 'the next seal waits for the write');
  assert.equal(writing.calls.length, 1);
  writing.calls[0].resolve();
  await tick();
  // Exactly one more round, however many requests arrived, and it takes the newest state.
  assert.equal(sealing.calls.length, 2);
  assert.equal(sealing.calls[1].args[0].seq, 2, 'newest state wins');
  sealing.calls[1].resolve('c2');
  await tick();
  writing.calls[1].resolve();
  const r = await first;
  assert.equal(r.ok, true);
  assert.equal(r.snap.seq, 2, 'the promise resolves with the round that covers the last request');
  assert.equal(sealing.calls.length, 2);
  assert.equal(writing.calls.length, 2);
  assert.deepEqual(writing.calls.map((c) => c.args[0]), ['c0', 'c2'], 'writes land in order');
});

test('no lost update: an edit at any moment of a round is in the last write', async () => {
  // The edit arrives (a) while sealing, (b) while writing, (c) in the microtask gap right after the write resolves.
  for (const moment of ['sealing', 'writing', 'after-write']) {
    const sealing = gate();
    const writing = gate();
    const { world, queue } = rig({ seal: sealing.fn, write: writing.fn });
    const edit = () => { world.state += 1; return queue.request(); };
    const p = queue.request();
    await tick();
    if (moment === 'sealing') edit();
    sealing.calls[0].resolve('c-first');
    await tick();
    if (moment === 'writing') edit();
    writing.calls[0].resolve();
    if (moment === 'after-write') edit(); // same turn as the resolve: the loop has not looked at the flag yet
    await tick();
    assert.equal(sealing.calls.length, 2, `${moment}: a second round runs`);
    assert.equal(sealing.calls[1].args[0].seq, 1, `${moment}: it holds the edit`);
    sealing.calls[1].resolve('c-second');
    await tick();
    writing.calls[1].resolve();
    const r = await p;
    assert.equal(r.snap.seq, world.state, `${moment}: the result covers the latest state`);
    assert.equal(writing.calls[writing.calls.length - 1].args[0], 'c-second');
    assert.equal(queue.busy(), false);
  }
});

test('a request made from inside a step joins the running round instead of starting a second one', async () => {
  let snapshots = 0;
  let queue = null;
  const writes = [];
  queue = createSaveQueue({
    snapshot: () => { snapshots++; if (snapshots === 1) queue.request(); return { n: snapshots }; },
    seal: (snap) => `s${snap.n}`,
    write: async (stored) => { writes.push(stored); },
  });
  const r = await queue.request();
  assert.deepEqual(writes, ['s1', 's2'], 'two rounds, one after the other');
  assert.equal(r.snap.n, 2);
});

test('a failed write leaves the previous stored copy, reports failure, and the next request retries', async () => {
  let copy = 'old-copy';
  let fail = true;
  const { world, queue } = rig({
    write: async (stored) => { if (fail) throw new Error('disk full'); copy = stored; },
  });
  world.state = 1;
  const bad = await queue.request();
  assert.equal(bad.ok, false);
  assert.equal(bad.stage, 'write');
  assert.equal(bad.error.message, 'disk full');
  assert.equal(bad.stored, 'sealed(state-1)', 'the sealed text is handed back, so a lock can keep it');
  assert.equal(copy, 'old-copy', 'the last good copy is untouched');
  assert.equal(queue.busy(), false, 'the queue is not stuck');
  fail = false;
  world.state = 2;
  const good = await queue.request();
  assert.equal(good.ok, true);
  assert.equal(copy, 'sealed(state-2)');
  assert.deepEqual(world.rounds.map((r) => r.ok), [false, true], 'every round is reported, in order');
});

test('a failed seal writes nothing and reports the seal stage', async () => {
  let writes = 0;
  const { queue } = rig({
    seal: async () => { throw new Error('no crypto'); },
    write: async () => { writes++; },
  });
  const r = await queue.request();
  assert.equal(r.ok, false);
  assert.equal(r.stage, 'seal');
  assert.equal(r.stored, null);
  assert.equal(writes, 0);
});

test('a seal that returns something other than text is a failure, never a write', async () => {
  for (const out of [undefined, null, 42, { text: 'x' }, Promise.resolve(null)]) {
    let writes = 0;
    const { queue } = rig({ seal: () => out, write: async () => { writes++; } });
    const r = await queue.request();
    assert.equal(r.ok, false);
    assert.equal(r.stage, 'seal');
    assert.equal(writes, 0);
  }
});

test('a snapshot that throws (a locked page) seals and writes nothing', async () => {
  let seals = 0;
  let writes = 0;
  const queue = createSaveQueue({
    snapshot: () => { throw new Error('locked'); },
    seal: () => { seals++; return 'x'; },
    write: async () => { writes++; },
  });
  const r = await queue.request();
  assert.equal(r.ok, false);
  assert.equal(r.stage, 'snapshot');
  assert.equal(seals + writes, 0);
});

test('a failure in the middle is followed by the waiting round, and the last result wins', async () => {
  const writing = gate();
  const { world, queue } = rig({ write: writing.fn });
  const p = queue.request();
  await tick();
  world.state = 5;
  queue.request();
  writing.calls[0].reject(new Error('first write failed'));
  await tick();
  assert.equal(writing.calls.length, 2, 'the change that arrived during the failed save still gets its round');
  assert.equal(writing.calls[1].args[0], 'sealed(state-5)');
  writing.calls[1].resolve();
  const r = await p;
  assert.equal(r.ok, true);
  assert.deepEqual(world.rounds.map((x) => x.ok), [false, true]);
});

test('and the other way round: a success followed by a failed last round resolves as failed', async () => {
  const writing = gate();
  const { world, queue } = rig({ write: writing.fn });
  const p = queue.request();
  await tick();
  world.state = 1;
  queue.request();
  writing.calls[0].resolve();
  await tick();
  writing.calls[1].reject(new Error('second write failed'));
  const r = await p;
  assert.equal(r.ok, false, 'the newest state is not stored, so the caller is told');
  assert.deepEqual(world.rounds.map((x) => [x.ok, x.snap.seq]), [[true, 0], [false, 1]]);
});

test('retry: after a failed write a second snapshot is sealed and written once', async () => {
  const stored = [];
  let attempts = 0;
  const { queue } = rig({
    write: async (text) => { attempts++; if (attempts === 1) throw new Error('quota'); stored.push(text); },
    retry: (err, snap) => (err.message === 'quota' ? { seq: snap.seq, text: 'trimmed' } : null),
  });
  const r = await queue.request();
  assert.equal(r.ok, true);
  assert.equal(r.retried, true);
  assert.deepEqual(stored, ['sealed(trimmed)']);
  assert.equal(attempts, 2);
});

test('retry: tried once only, and not at all when it declines or the seal failed', async () => {
  let attempts = 0;
  let asked = 0;
  const always = rig({
    write: async () => { attempts++; throw new Error('quota'); },
    retry: (err, snap) => { asked++; return { seq: snap.seq, text: 'trimmed' }; },
  });
  const r = await always.queue.request();
  assert.equal(r.ok, false);
  assert.equal(r.retried, true);
  assert.equal(attempts, 2);
  assert.equal(asked, 1);

  const declined = rig({ write: async () => { throw new Error('other'); }, retry: () => null });
  assert.equal((await declined.queue.request()).retried, false);

  let asked2 = 0;
  const sealFails = rig({ seal: async () => { throw new Error('x'); }, retry: () => { asked2++; return { text: 'y' }; } });
  await sealFails.queue.request();
  assert.equal(asked2, 0, 'a retry is for a failed write, not a failed seal');

  const throwing = rig({ write: async () => { throw new Error('quota'); }, retry: () => { throw new Error('boom'); } });
  const t = await throwing.queue.request();
  assert.equal(t.ok, false);
  assert.equal(t.stage, 'write');
  assert.equal(throwing.queue.busy(), false);
});

test('idle() waits for the running round and for the one waiting behind it', async () => {
  const writing = gate();
  const { world, queue } = rig({ write: writing.fn });
  await queue.idle(); // nothing running: resolves at once
  queue.request();
  await tick();
  world.state = 1;
  queue.request();
  let idle = false;
  const waiting = queue.idle().then(() => { idle = true; });
  writing.calls[0].resolve();
  await tick();
  assert.equal(idle, false, 'a round is still waiting');
  writing.calls[1].resolve();
  await waiting;
  assert.equal(idle, true);
  assert.equal(queue.busy(), false);
});

test('a reporting hook that throws does not break the queue', async () => {
  const stored = [];
  const queue = createSaveQueue({
    snapshot: () => ({ text: 'a' }),
    seal: (s) => s.text,
    write: async (t) => { stored.push(t); },
    settled: () => { throw new Error('ui failed'); },
  });
  assert.equal((await queue.request()).ok, true);
  assert.equal((await queue.request()).ok, true);
  assert.equal(stored.length, 2);
});

test('request() never rejects, and the steps are required', async () => {
  assert.throws(() => createSaveQueue({ snapshot: () => ({}), seal: () => '' }), TypeError);
  const queue = createSaveQueue({
    snapshot: () => ({}),
    seal: () => { throw new Error('sync throw'); },
    write: () => { throw new Error('unreachable'); },
  });
  const r = await queue.request();
  assert.equal(r.ok, false);
  assert.equal(r.stage, 'seal');
});

test('fuzz: random edits and failures; the store never goes back and ends on the newest state', async () => {
  let seed = 12345;
  const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  for (let run = 0; run < 40; run++) {
    const world = { state: 0, copy: -1, writes: [] };
    let inFlight = 0;
    const queue = createSaveQueue({
      snapshot: () => ({ seq: world.state }),
      seal: async (snap) => { for (let i = 0; i < Math.floor(rnd() * 3); i++) await tick(); return String(snap.seq); },
      write: async (stored) => {
        inFlight++;
        assert.equal(inFlight, 1, 'never two writes at once');
        for (let i = 0; i < Math.floor(rnd() * 3); i++) await tick();
        inFlight--;
        if (rnd() < 0.25) throw new Error('write failed');
        world.copy = Number(stored);
        world.writes.push(world.copy);
      },
    });
    let last = null;
    for (let step = 0; step < 30; step++) {
      world.state += 1;
      last = queue.request();
      if (rnd() < 0.5) await tick();
    }
    let result = await last;
    await queue.idle();
    // A failure is retried by the next request, as the page does on the next change.
    for (let i = 0; i < 50 && !result.ok; i++) result = await queue.request();
    assert.equal(result.ok, true);
    assert.equal(world.copy, world.state, 'the stored copy is the newest state');
    for (let i = 1; i < world.writes.length; i++) assert.ok(world.writes[i] >= world.writes[i - 1], 'no older state written over a newer one');
  }
});
