// SPDX-License-Identifier: MIT
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mint, normalize, payloadProblems, verify } from '../src/index.mjs';
import { clean, decodeKey, encodeKey } from '../src/codec.mjs';
import { encodePayload } from '../src/payload.mjs';
import { otherKeyPair, SAMPLE, testKeyPair } from './helpers.mjs';

const kp = await testKeyPair();
const key = await mint({ payload: SAMPLE, privateKey: kp.privateKey });
const NOW = { now: '2026-06-01' };

test('mint → verify round trip returns the payload', async () => {
  const r = await verify(key, kp.publicKey, { product: 'recipe-box', ...NOW });
  assert.deepEqual(r, { ok: true, payload: SAMPLE });
});

test('the key is grouped Crockford Base32: XXXXX-XXXXX-…', () => {
  assert.match(key, /^[0-9A-HJKMNP-TV-Z]{2,5}(-[0-9A-HJKMNP-TV-Z]{2,5})*$/);
  assert.ok(key.split('-').slice(0, -1).every((g) => g.length === 5));
});

test('a hex public key works the same as bytes', async () => {
  const hex = Buffer.from(kp.publicKey).toString('hex');
  assert.equal((await verify(key, hex, NOW)).ok, true);
});

test('features are stored sorted: order in the payload does not change the key', async () => {
  const swapped = await mint({ payload: { ...SAMPLE, features: ['sync', 'export'] }, privateKey: kp.privateKey });
  assert.equal(swapped, key);
});

test('a key without expires never expires', async () => {
  const { expires, ...forever } = SAMPLE;
  const k = await mint({ payload: forever, privateKey: kp.privateKey });
  const r = await verify(k, kp.publicKey, { now: '2179-01-01' });
  assert.deepEqual(r, { ok: true, payload: forever });
});

test('wrong public key: bad-signature', async () => {
  const other = await otherKeyPair();
  assert.deepEqual(await verify(key, other.publicKey, NOW), { ok: false, reason: 'bad-signature' });
});

test('tampered payload, check characters recomputed: bad-signature', async () => {
  const { bytes } = decodeKey(clean(key));
  const body = encodePayload(SAMPLE);
  const sig = bytes.subarray(body.length);
  for (const change of [{ product: 'recipe-bot' }, { features: ['export', 'sync', 'teams'] }, { expires: '2099-12-31' }, { id: 'ORDER-1043' }]) {
    const forged = encodePayload({ ...SAMPLE, ...change });
    const all = new Uint8Array(forged.length + sig.length);
    all.set(forged);
    all.set(sig, forged.length);
    const forgedKey = encodeKey(all); // every group's check character is valid
    assert.equal(decodeKey(clean(forgedKey)).ok, true);
    assert.deepEqual(await verify(forgedKey, kp.publicKey, NOW), { ok: false, reason: 'bad-signature' }, JSON.stringify(change));
  }
  // a flipped signature bit, re-encoded with fresh check characters
  const flipped = Uint8Array.from(bytes);
  flipped[flipped.length - 1] ^= 1;
  assert.deepEqual(await verify(encodeKey(flipped), kp.publicKey, NOW), { ok: false, reason: 'bad-signature' });
});

test('wrong-product, only after the signature passes', async () => {
  assert.deepEqual(await verify(key, kp.publicKey, { product: 'photo-box', ...NOW }), { ok: false, reason: 'wrong-product' });
  assert.equal((await verify(key, kp.publicKey, NOW)).ok, true, 'no product given: not checked');
});

test('expired: valid through the expires date, expired the day after (injected clock)', async () => {
  assert.equal((await verify(key, kp.publicKey, { now: '2027-02-28' })).ok, true);
  assert.equal((await verify(key, kp.publicKey, { now: new Date('2027-02-28T23:59:59Z') })).ok, true);
  assert.deepEqual(await verify(key, kp.publicKey, { now: '2027-03-01' }), { ok: false, reason: 'expired' });
  assert.deepEqual(await verify(key, kp.publicKey, { now: Date.UTC(2030, 0, 1) }), { ok: false, reason: 'expired' });
});

test('normalization: case, O/I/L, spaces and dashes', async () => {
  const bare = key.replace(/-/g, '');
  const variants = [
    key.toLowerCase(),
    bare,
    ` ${key.split('-').join(' - ')} `,
    bare.replace(/(.{3})/g, '$1--'),
    key.replace(/0/g, 'o').replace(/1/g, (_, i) => (i % 2 ? 'I' : 'l')),
    `\t${key}\n`,
  ];
  for (const v of variants) {
    assert.equal(normalize(v), key, v);
    assert.equal((await verify(v, kp.publicKey, NOW)).ok, true, v);
  }
  assert.equal(normalize('ABCDE-U'), null, 'U is not Crockford Base32');
  assert.equal(normalize('AB*CD'), null);
  assert.equal(normalize(42), null);
  assert.equal(normalize(''), null);
});

test('malformed: empty, junk, truncated, too long, wrong types', async () => {
  const cases = ['', '-----', 'hello world!', 'ABCDE-U1234', key + key.slice(0, 1), null, undefined, 12345, {}, [], key.slice(0, 12)];
  for (const c of cases) {
    const r = await verify(c, kp.publicKey, NOW);
    assert.equal(r.ok, false, String(c));
    assert.ok(['malformed', 'typo'].includes(r.reason), `${String(c)} → ${r.reason}`);
  }
  assert.deepEqual(await verify('', kp.publicKey), { ok: false, reason: 'malformed' });
  // whole groups dropped from the end: every remaining group checks out, so it is malformed, not a typo
  const groups = key.split('-');
  assert.deepEqual(await verify(groups.slice(0, -1).join('-'), kp.publicKey, NOW), { ok: false, reason: 'malformed' });
});

test('fuzz: 5,000 random strings never throw and never pass', async () => {
  let seed = 12345;
  const rand = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  const pool = '0123456789ABCDEFGHJKMNPQRSTVWXYZabcxyzOIL- \t*#é\u0000漢';
  for (let n = 0; n < 5000; n++) {
    const len = Math.floor(rand() * 220);
    let s = '';
    for (let i = 0; i < len; i++) s += pool[Math.floor(rand() * pool.length)];
    const r = await verify(s, kp.publicKey, NOW);
    assert.equal(r.ok, false);
    assert.ok(['malformed', 'typo', 'bad-signature'].includes(r.reason));
  }
});

test('a bad public key is a programming error and throws', async () => {
  await assert.rejects(verify(key, 'not-a-key'), /publicKey/);
  await assert.rejects(verify(key, new Uint8Array(31)), /publicKey/);
});

test('mint refuses an invalid payload', async () => {
  for (const bad of [{ ...SAMPLE, v: 2 }, { ...SAMPLE, product: 'has space' }, { ...SAMPLE, issued: '2026-02-30' }, { ...SAMPLE, expires: '2025-01-01' }, { ...SAMPLE, features: ['a', 'a'] }, { ...SAMPLE, extra: 1 }]) {
    await assert.rejects(mint({ payload: bad, privateKey: kp.privateKey }), /invalid payload/);
    assert.ok(payloadProblems(bad).length > 0);
  }
  await assert.rejects(mint({ payload: SAMPLE, privateKey: 'nope' }), /privateKey/);
});
