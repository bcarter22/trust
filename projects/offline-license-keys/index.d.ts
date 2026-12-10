// SPDX-License-Identifier: MIT
// Types for offline-license-keys (hand-written; the source is plain JavaScript with JSDoc).

/** What a licence key carries. Dates are YYYY-MM-DD (UTC). */
export interface Payload {
  /** Format version. Always 1. */
  v: 1;
  /** Your product's identifier: 1-64 printable ASCII characters, no spaces. */
  product: string;
  /** Feature names: up to 32, each 1-32 printable ASCII characters, no repeats. Stored sorted. */
  features: string[];
  /** The day the key was issued. */
  issued: string;
  /** The last day the key is valid. Omit for a key that never expires. */
  expires?: string;
  /** Your identifier for this key (an order number, for example): 1-32 printable ASCII characters. */
  id: string;
}

export type Failure = 'malformed' | 'typo' | 'bad-signature' | 'wrong-product' | 'expired';

export type VerifyResult =
  | { ok: true; payload: Payload }
  | { ok: false; reason: 'typo'; group: number }
  | { ok: false; reason: Exclude<Failure, 'typo'> };

/** A 32-byte key as bytes, or as 64 hex characters. */
export type KeyInput = Uint8Array | string;

export interface KeyPair {
  publicKey: Uint8Array;
  privateKey: Uint8Array;
}

/** A new random key pair. Pass a 32-byte seed only for reproducible tests. */
export function generateKeyPair(seed?: Uint8Array): Promise<KeyPair>;

/** Sign a payload; resolves to the key text (grouped Crockford Base32). Throws on an invalid payload. */
export function mint(args: { payload: Payload; privateKey: KeyInput }): Promise<string>;

/**
 * Check a key offline. Never rejects for anything the user typed. A publicKey that isn't 32 bytes
 * is a programming error and throws a TypeError.
 */
export function verify(key: unknown, publicKey: KeyInput, options?: { product?: string; now?: Date | number | string }): Promise<VerifyResult>;

/** Canonical form of typed input (upper case, O→0, I/L→1, regrouped), or null if it can't be a key. */
export function normalize(key: unknown): string | null;

/** The problems with a payload, as sentences; an empty array means it is valid. */
export function payloadProblems(payload: unknown): string[];

/** Parse a 32-byte key from bytes or hex; null if it isn't one. */
export function keyBytes(key: KeyInput): Uint8Array | null;

/** Bytes to lower-case hex. */
export function toHex(bytes: Uint8Array): string;
