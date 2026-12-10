// SPDX-License-Identifier: FSL-1.1-MIT
/**
 * Crockford base32 and the key's 2-character check.
 *
 * Alphabet: 0123456789ABCDEFGHJKMNPQRSTVWXYZ (no I, L, O, U). Reading is forgiving: lower case is
 * upper-cased, I and L read as 1, O reads as 0 (Crockford's own rule).
 *
 * The check is a CRC-10 over the 5-bit symbols (generator x^10 + x^3 + 1). Any error confined to
 * 10 consecutive bits of the symbol stream is ALWAYS caught: every single-character substitution
 * (5 bits) and every swap of two neighbouring characters (10 bits), including the two check
 * characters themselves. tests/unit/license-format.test.ts checks this exhaustively over a key.
 */

export const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

const VALUE = new Map<string, number>();
for (let i = 0; i < ALPHABET.length; i++) VALUE.set(ALPHABET.charAt(i), i);
VALUE.set('I', 1);
VALUE.set('L', 1);
VALUE.set('O', 0);

/** x^10 + x^3 + 1, without the x^10 term. */
const CRC_POLY = 0x009;
const CRC_BITS = 10;
const CRC_MASK = (1 << CRC_BITS) - 1;

/** Bytes -> symbol values (0..31), MSB first, zero bits padded at the end. */
export function bytesToSymbols(bytes: Uint8Array): number[] {
  const out: number[] = [];
  let acc = 0;
  let bits = 0;
  for (const b of bytes) {
    acc = (acc << 8) | b;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      out.push((acc >> bits) & 31);
    }
    acc &= (1 << bits) - 1;
  }
  if (bits > 0) out.push((acc << (5 - bits)) & 31);
  return out;
}

/**
 * Symbol values -> bytes. Returns null when the symbol count cannot come from whole bytes, or
 * when the padding bits are not zero (so every byte string has exactly one spelling).
 */
export function symbolsToBytes(symbols: readonly number[]): Uint8Array | null {
  const nBytes = Math.floor((symbols.length * 5) / 8);
  if (Math.ceil((nBytes * 8) / 5) !== symbols.length) return null;
  const out = new Uint8Array(nBytes);
  let acc = 0;
  let bits = 0;
  let i = 0;
  for (const s of symbols) {
    acc = (acc << 5) | s;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      if (i < nBytes) out[i++] = (acc >> bits) & 0xff;
      acc &= (1 << bits) - 1;
    }
  }
  if (acc !== 0) return null;
  return out;
}

export const symbolsToText = (symbols: readonly number[]): string => symbols.map((s) => ALPHABET.charAt(s)).join('');

/** Text -> symbol values, forgiving (case, I/L/O). null if any character is not base32. */
export function textToSymbols(text: string): number[] | null {
  const out: number[] = [];
  for (const ch of text.toUpperCase()) {
    const v = VALUE.get(ch);
    if (v === undefined) return null;
    out.push(v);
  }
  return out;
}

/** CRC-10 of the symbol stream (5 bits per symbol, MSB first). */
export function crc10(symbols: readonly number[]): number {
  let reg = 0;
  for (const s of symbols) {
    for (let b = 4; b >= 0; b--) {
      const bit = (s >> b) & 1;
      const fb = ((reg >> (CRC_BITS - 1)) & 1) ^ bit;
      reg = (reg << 1) & CRC_MASK;
      if (fb) reg ^= CRC_POLY;
    }
  }
  return reg;
}

/** The two check symbols for a run of data symbols. */
export function checkSymbols(symbols: readonly number[]): [number, number] {
  const c = crc10(symbols);
  return [(c >> 5) & 31, c & 31];
}
