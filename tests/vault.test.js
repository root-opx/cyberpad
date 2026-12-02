'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const vault = require('../js/core/vault.js');

const ITER = vault.MIN_ITERATIONS; // keep tests fast; the app uses DEFAULT_ITERATIONS

test('seal and unlock round-trip', async () => {
  const k = await vault.createKey('correct horse battery', ITER);
  const env = await vault.seal(k, 'secret ✓ text');
  assert.equal(env.v, 1);
  assert.equal(env.kdf, 'PBKDF2-SHA256');
  assert.ok(!env.data.includes('secret'));
  const { text, keyInfo } = await vault.unlock('correct horse battery', env);
  assert.equal(text, 'secret ✓ text');
  assert.equal(await vault.open(keyInfo, await vault.seal(keyInfo, 'again')), 'again');
});

test('every seal uses a fresh IV', async () => {
  const k = await vault.createKey('correct horse battery', ITER);
  const a = await vault.seal(k, 'same');
  const b = await vault.seal(k, 'same');
  assert.notEqual(a.iv, b.iv);
  assert.notEqual(a.data, b.data);
});

test('wrong passphrase fails closed', async () => {
  const k = await vault.createKey('correct horse battery', ITER);
  const env = await vault.seal(k, 'secret');
  await assert.rejects(vault.unlock('wrong passphrase!', env), vault.VaultError);
});

test('tampered ciphertext is rejected', async () => {
  const k = await vault.createKey('correct horse battery', ITER);
  const env = await vault.seal(k, 'secret');
  const bytes = Buffer.from(env.data, 'base64');
  bytes[0] ^= 1;
  await assert.rejects(vault.open(k, { ...env, data: bytes.toString('base64') }), vault.VaultError);
});

test('short passphrases and unsafe envelopes are refused', async () => {
  await assert.rejects(vault.createKey('short', ITER), vault.VaultError);
  const k = await vault.createKey('correct horse battery', ITER);
  const env = await vault.seal(k, 'secret');
  await assert.rejects(vault.unlock('correct horse battery', { ...env, iter: 1 }), vault.VaultError);
  await assert.rejects(vault.unlock('correct horse battery', { ...env, v: 2 }), vault.VaultError);
  await assert.rejects(vault.unlock('correct horse battery', { ...env, iv: '!!' }), vault.VaultError);
});

test('strength hint', () => {
  assert.equal(vault.strength('abc').level, 0);
  assert.equal(vault.strength('abcdefgh').level, 1);
  assert.equal(vault.strength('Tr0ub4dor&3-long-phrase').level, 3);
});

test('backup and note ciphertexts are bound to their purpose', async () => {
  const k = await vault.createKey('correct horse battery', ITER);
  const backup = await vault.seal(k, '{"app":"cyberpad"}', 'backup');
  const { text } = await vault.unlock('correct horse battery', backup, 'backup');
  assert.equal(text, '{"app":"cyberpad"}');
  // A backup cannot be opened as a note, nor a note as a backup.
  await assert.rejects(vault.unlock('correct horse battery', backup), vault.VaultError);
  const note = await vault.seal(k, 'note body');
  await assert.rejects(vault.open(k, note, 'backup'), vault.VaultError);
  await assert.rejects(vault.seal(k, 'x', 'toString'), vault.VaultError);
  await assert.rejects(vault.unlock('correct horse battery', backup, '__proto__'), vault.VaultError);
});

test('the state purpose opens only state ciphertexts, and nothing else opens them', async () => {
  const k = await vault.createKey('correct horse battery', ITER);
  const state = await vault.seal(k, '{"v":1,"notes":[]}', 'state');
  assert.equal((await vault.unlock('correct horse battery', state, 'state')).text, '{"v":1,"notes":[]}');
  assert.equal(await vault.open(k, state, 'state'), '{"v":1,"notes":[]}');
  // A state is never opened as a note or as a backup, with the right key or the right passphrase.
  await assert.rejects(vault.open(k, state), vault.VaultError);
  await assert.rejects(vault.open(k, state, 'note'), vault.VaultError);
  await assert.rejects(vault.open(k, state, 'backup'), vault.VaultError);
  await assert.rejects(vault.unlock('correct horse battery', state), vault.VaultError);
  await assert.rejects(vault.unlock('correct horse battery', state, 'backup'), vault.VaultError);
  // And a note or a backup is never opened as the state.
  const note = await vault.seal(k, 'note body');
  const backup = await vault.seal(k, '{"app":"cyberpad"}', 'backup');
  await assert.rejects(vault.open(k, note, 'state'), vault.VaultError);
  await assert.rejects(vault.open(k, backup, 'state'), vault.VaultError);
  await assert.rejects(vault.unlock('correct horse battery', note, 'state'), vault.VaultError);
  await assert.rejects(vault.unlock('correct horse battery', backup, 'state'), vault.VaultError);
});

test('a state ciphertext with a changed salt, IV, data or iteration count does not open', async () => {
  const k = await vault.createKey('correct horse battery', ITER);
  const env = await vault.seal(k, 'the whole state', 'state');
  const flip = (b64) => { const bytes = Buffer.from(b64, 'base64'); bytes[bytes.length - 1] ^= 0x80; return bytes.toString('base64'); };
  assert.equal((await vault.unlock('correct horse battery', env, 'state')).text, 'the whole state');
  for (const changed of [
    { ...env, salt: flip(env.salt) },
    { ...env, iv: flip(env.iv) },
    { ...env, data: flip(env.data) },
    { ...env, data: env.data.slice(0, -4) },
    { ...env, iter: env.iter + 1 },
    { ...env, iter: vault.MIN_ITERATIONS - 1 },
    { ...env, iter: vault.MAX_ITERATIONS + 1 },
    { ...env, iter: 1e12 },
    { ...env, iter: '100000' },
    { ...env, kdf: 'PBKDF2-SHA1' },
    { ...env, v: 2 },
  ]) {
    await assert.rejects(vault.unlock('correct horse battery', changed, 'state'), vault.VaultError);
  }
  // The right key with a tampered envelope fails too (the IV and the data are authenticated).
  await assert.rejects(vault.open(k, { ...env, iv: flip(env.iv) }, 'state'), vault.VaultError);
  await assert.rejects(vault.open(k, { ...env, data: flip(env.data) }, 'state'), vault.VaultError);
});

test('every state seal uses a fresh IV, and the key cannot be exported', async () => {
  const k = await vault.createKey('correct horse battery', ITER);
  const ivs = new Set();
  for (let i = 0; i < 20; i++) ivs.add((await vault.seal(k, 'same state', 'state')).iv);
  assert.equal(ivs.size, 20);
  assert.equal(k.key.extractable, false);
  await assert.rejects(globalThis.crypto.subtle.exportKey('raw', k.key));
  const { keyInfo } = await vault.unlock('correct horse battery', await vault.seal(k, 'x', 'state'), 'state');
  assert.equal(keyInfo.key.extractable, false);
});
