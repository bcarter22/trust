// SPDX-License-Identifier: MIT
// Fixed vectors: the same payloads and the same derived test key always give the same key text.
// Ed25519 signatures are deterministic, so any change here means the format changed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mint, verify } from '../src/index.mjs';
import { testKeyPair } from './helpers.mjs';
import { CASES } from './vector-cases.mjs';

const vectors = JSON.parse(readFileSync(new URL('./vectors.json', import.meta.url), 'utf8'));
const kp = await testKeyPair();

test('vectors.json matches the vector cases', () => {
  assert.deepEqual(vectors.map((v) => [v.name, v.payload]), CASES.map((c) => [c.name, c.payload]));
});

for (const v of vectors) {
  test(`vector: ${v.name}`, async () => {
    assert.equal(await mint({ payload: v.payload, privateKey: kp.privateKey }), v.expected);
    assert.deepEqual(await verify(v.expected, kp.publicKey, { now: v.payload.issued }), { ok: true, payload: v.payload });
  });
}
