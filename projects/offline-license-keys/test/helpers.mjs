// SPDX-License-Identifier: MIT
// Shared test fixtures. The key pair is derived at test time from a public phrase, so no private
// key, seed or PEM is ever stored in the repo. It is a TEST key: anyone can derive it.
import { createHash } from 'node:crypto';
import { generateKeyPair } from '../src/index.mjs';

export const SEED_PHRASE = 'offline-license-keys test vector';

export async function testKeyPair() {
  return generateKeyPair(new Uint8Array(createHash('sha256').update(SEED_PHRASE).digest()));
}

/** A second, unrelated pair (for "wrong public key" tests). */
export async function otherKeyPair() {
  return generateKeyPair(new Uint8Array(createHash('sha256').update('a different test phrase').digest()));
}

/** A fictional product's licence. */
export const SAMPLE = {
  v: 1,
  product: 'recipe-box',
  features: ['export', 'sync'],
  issued: '2026-03-01',
  expires: '2027-02-28',
  id: 'ORDER-1042',
};
