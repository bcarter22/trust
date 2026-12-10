// SPDX-License-Identifier: MIT
// offline-license-keys: signed licence keys that verify offline and catch typos.
//
//   const { publicKey, privateKey } = await generateKeyPair();
//   const key = await mint({ payload, privateKey });
//   const result = await verify(key, publicKey, { product: 'recipe-box' });
//
// Works in Node 20+ and modern browsers (signatures use @noble/ed25519 and Web Crypto's SHA-512).

import * as ed from '@noble/ed25519';
import { clean, decodeKey, encodeKey, GROUP } from './codec.mjs';
import { decodePayload, encodePayload, payloadProblems, toDay } from './payload.mjs';

export { payloadProblems };

const SIG = 64;

/**
 * Accept a 32-byte key as a Uint8Array or a 64-character hex string.
 * @param {Uint8Array | string} k
 * @returns {Uint8Array | null}
 */
export function keyBytes(k) {
  if (k instanceof Uint8Array) return k.length === 32 ? k : null;
  if (typeof k === 'string' && /^[0-9a-fA-F]{64}$/.test(k.trim())) {
    const s = k.trim();
    return Uint8Array.from({ length: 32 }, (_, i) => parseInt(s.slice(i * 2, i * 2 + 2), 16));
  }
  return null;
}

/** @param {Uint8Array} b */
export const toHex = (b) => [...b].map((x) => x.toString(16).padStart(2, '0')).join('');

/**
 * A new random key pair. Keep privateKey secret; ship publicKey inside your app.
 * @param {Uint8Array} [seed] 32 bytes; only for reproducible tests. Omit in real use.
 * @returns {Promise<{ publicKey: Uint8Array, privateKey: Uint8Array }>}
 */
export async function generateKeyPair(seed) {
  const privateKey = seed ? Uint8Array.from(seed) : ed.utils.randomSecretKey();
  if (privateKey.length !== 32) throw new TypeError('seed must be 32 bytes');
  return { publicKey: await ed.getPublicKeyAsync(privateKey), privateKey };
}

/**
 * Sign a payload and return the licence key text.
 * @param {{ payload: object, privateKey: Uint8Array | string }} args
 * @returns {Promise<string>}
 */
export async function mint({ payload, privateKey }) {
  const sk = keyBytes(privateKey);
  if (!sk) throw new TypeError('privateKey must be 32 bytes (Uint8Array or 64 hex characters)');
  const body = encodePayload(payload);
  const sig = await ed.signAsync(body, sk);
  const all = new Uint8Array(body.length + SIG);
  all.set(body, 0);
  all.set(sig, body.length);
  return encodeKey(all);
}

/**
 * The canonical form of what a user typed: upper case, O→0, I/L→1, separators removed and
 * regrouped. Returns null if it holds characters that can't be part of a key.
 * @param {unknown} key
 * @returns {string | null}
 */
export function normalize(key) {
  const c = clean(key);
  if (!c) return null;
  const groups = [];
  for (let i = 0; i < c.length; i += GROUP) groups.push(c.slice(i, i + GROUP));
  return groups.join('-');
}

/** Today's date (UTC) as YYYY-MM-DD. */
const today = (now) => new Date(now ?? Date.now()).toISOString().slice(0, 10);

/**
 * Check a key. Never throws on user input; it always resolves to a result.
 *
 * Order: malformed → typo (with the 1-based group) → malformed payload → bad-signature →
 * wrong-product → expired. Product and expiry are only looked at after the signature passes.
 *
 * @param {unknown} key what the user typed or pasted
 * @param {Uint8Array | string} publicKey 32 bytes, or 64 hex characters
 * @param {{ product?: string, now?: Date | number | string }} [options]
 *   now: the clock to use (defaults to the current time); a key is valid through its expires date.
 * @returns {Promise<{ ok: true, payload: object } | { ok: false, reason: 'malformed' | 'typo' | 'bad-signature' | 'wrong-product' | 'expired', group?: number }>}
 */
export async function verify(key, publicKey, { product, now } = {}) {
  try {
    const pk = keyBytes(publicKey);
    if (!pk) throw new TypeError('publicKey must be 32 bytes (Uint8Array or 64 hex characters)');
    const chars = clean(key);
    const d = decodeKey(chars);
    if (!d.ok) return d.reason === 'typo' ? { ok: false, reason: 'typo', group: d.group } : { ok: false, reason: 'malformed' };
    const parsed = decodePayload(d.bytes);
    if (!parsed || parsed.rest.length !== SIG) return { ok: false, reason: 'malformed' };
    const body = d.bytes.subarray(0, d.bytes.length - SIG);
    let good = false;
    try {
      good = await ed.verifyAsync(parsed.rest, body, pk);
    } catch {
      good = false;
    }
    if (!good) return { ok: false, reason: 'bad-signature' };
    const { payload } = parsed;
    if (product !== undefined && payload.product !== product) return { ok: false, reason: 'wrong-product' };
    if (payload.expires) {
      const day = toDay(today(typeof now === 'string' ? `${now}T00:00:00Z` : now));
      if (day !== null && day > toDay(payload.expires)) return { ok: false, reason: 'expired' };
    }
    return { ok: true, payload };
  } catch (e) {
    // A bad publicKey is a programming error in the app, not user input: report it loudly.
    if (e instanceof TypeError && /publicKey/.test(e.message)) throw e;
    return { ok: false, reason: 'malformed' };
  }
}
