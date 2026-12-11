// SPDX-License-Identifier: MIT
// Ed25519 keys as 64-character hex strings. A key id is the first 16 hex characters of the
// SHA-256 of the public key: short enough to read out, long enough not to collide by accident.

import { createHash } from 'node:crypto';
import * as ed from '@noble/ed25519';

const HEX64 = /^[0-9a-f]{64}$/;

export const toHex = (bytes) => Buffer.from(bytes).toString('hex');

/** 32 key bytes from a 64-character hex string or a Uint8Array(32). Throws on anything else. */
export function keyBytes(k, what = 'key') {
  if (k instanceof Uint8Array && k.length === 32) return k;
  if (typeof k === 'string' && HEX64.test(k.trim().toLowerCase())) return Uint8Array.from(Buffer.from(k.trim().toLowerCase(), 'hex'));
  throw new TypeError(`${what} must be 32 bytes or 64 hex characters`);
}

/** Key id for a public key. */
export function keyId(publicKey) {
  return createHash('sha256').update(keyBytes(publicKey, 'public key')).digest('hex').slice(0, 16);
}

/**
 * A new key pair. seed (32 bytes or hex) makes it deterministic; that is for tests only.
 * @returns {Promise<{ privateKey: string, publicKey: string, keyId: string }>}
 */
export async function generateKeyPair(seed) {
  const sk = seed === undefined ? ed.utils.randomSecretKey() : keyBytes(seed, 'seed');
  const pk = await ed.getPublicKeyAsync(sk);
  return { privateKey: toHex(sk), publicKey: toHex(pk), keyId: keyId(pk) };
}

/** Public key (hex) for a private key. */
export async function publicKeyOf(privateKey) {
  return toHex(await ed.getPublicKeyAsync(keyBytes(privateKey, 'private key')));
}

/** Ed25519 signature (hex) over bytes. */
export async function sign(bytes, privateKey) {
  return toHex(await ed.signAsync(bytes, keyBytes(privateKey, 'private key')));
}

/** True if sigHex is a valid signature by publicKey over bytes. Never throws on bad input. */
export async function verifySig(bytes, sigHex, publicKey) {
  try {
    if (typeof sigHex !== 'string' || !/^[0-9a-f]{128}$/.test(sigHex)) return false;
    return await ed.verifyAsync(Uint8Array.from(Buffer.from(sigHex, 'hex')), bytes, keyBytes(publicKey));
  } catch {
    return false;
  }
}

/**
 * Read a public-key allowlist: { "approvers": [{ "name": "...", "publicKey": "<64 hex>" }] }.
 * Returns Map keyId -> { name, publicKey }. Throws on a malformed list.
 */
export function parseAllowlist(json) {
  const list = typeof json === 'string' ? JSON.parse(json) : json;
  if (!list || !Array.isArray(list.approvers)) throw new TypeError('allowlist must be { "approvers": [ { "name", "publicKey" } ] }');
  const out = new Map();
  for (const [i, a] of list.approvers.entries()) {
    if (!a || typeof a.name !== 'string' || !a.name.trim()) throw new TypeError(`approvers[${i}]: name is required`);
    const pk = toHex(keyBytes(a.publicKey, `approvers[${i}].publicKey`));
    out.set(keyId(pk), { name: a.name, publicKey: pk });
  }
  return out;
}
