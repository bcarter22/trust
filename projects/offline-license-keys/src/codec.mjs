// SPDX-License-Identifier: MIT
// Crockford Base32 with one check character per group.
//
// A key is a byte string written as groups of GROUP characters: DATA data characters followed by
// one check character (the last group may hold fewer data characters, but always ends with its
// check character). Checking each group on its own means a typo is found, and located, before any
// signature work. See FORMAT.md for the maths and why it catches every single-character
// substitution and every adjacent transposition inside a group.

/** The 32 Crockford Base32 symbols: digits and letters without I, L, O and U. */
export const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
/** Data characters per group, and characters per group including the check character. */
export const DATA = 4;
export const GROUP = DATA + 1;

const VALUE = new Map([...ALPHABET].map((c, i) => [c, i]));
// Crockford's reading aids: O reads as zero, I and L as one.
for (const [alias, real] of [['O', '0'], ['I', '1'], ['L', '1']]) VALUE.set(alias, VALUE.get(real));

/**
 * Multiply in GF(32) (polynomial x^5 + x^2 + 1). Addition in this field is XOR.
 * @param {number} a
 * @param {number} b
 */
export function gfMul(a, b) {
  let r = 0;
  for (let i = 0; i < 5; i++) {
    if (b & 1) r ^= a;
    b >>= 1;
    a <<= 1;
    if (a & 32) a ^= 0b100101;
  }
  return r;
}

/** The multiplier used by the check: x, i.e. 2. Anything other than 0 and 1 works. */
const A = 2;

/**
 * Fold a list of 5-bit values, starting from the group's number: s = A*s + v in GF(32).
 * @param {number[]} values
 * @param {number} groupIndex 0-based
 */
function fold(values, groupIndex) {
  let s = (groupIndex + 1) & 31;
  for (const v of values) s = gfMul(A, s) ^ v;
  return s;
}

/**
 * The check value for a group's data values: the value c that makes fold(data + [c]) zero.
 * @param {number[]} data
 * @param {number} groupIndex
 */
export function checkValue(data, groupIndex) {
  return gfMul(A, fold(data, groupIndex)); // A*s + c = 0  <=>  c = A*s (minus is plus in GF(2^5))
}

/**
 * Turn user input into bare canonical characters: upper case, O->0, I/L->1, spaces and dashes
 * removed. Returns null if anything else is left over.
 * @param {unknown} input
 * @returns {string | null}
 */
export function clean(input) {
  if (typeof input !== 'string' || input.length > 4096) return null;
  let out = '';
  for (const ch of input.toUpperCase()) {
    if (ch === '-' || /\s/.test(ch)) continue;
    const v = VALUE.get(ch);
    if (v === undefined) return null;
    out += ALPHABET[v];
  }
  return out;
}

/** Bytes to 5-bit values (big-endian bit order, zero-padded at the end). */
export function toValues(bytes) {
  const out = [];
  let acc = 0;
  let bits = 0;
  for (const b of bytes) {
    acc = (acc << 8) | b;
    bits += 8;
    while (bits >= 5) {
      out.push((acc >> (bits - 5)) & 31);
      bits -= 5;
    }
    acc &= (1 << bits) - 1;
  }
  if (bits > 0) out.push((acc << (5 - bits)) & 31);
  return out;
}

/** 5-bit values back to bytes. Returns null if the length or the padding bits are not canonical. */
export function fromValues(values) {
  const nBytes = Math.floor((values.length * 5) / 8);
  if (Math.ceil((nBytes * 8) / 5) !== values.length) return null;
  const out = new Uint8Array(nBytes);
  let acc = 0;
  let bits = 0;
  let k = 0;
  for (const v of values) {
    acc = (acc << 5) | v;
    bits += 5;
    if (bits >= 8) {
      out[k++] = (acc >> (bits - 8)) & 255;
      bits -= 8;
    }
    acc &= (1 << bits) - 1;
  }
  if (acc !== 0) return null; // padding bits must be zero
  return out;
}

/**
 * Encode bytes as a grouped key with check characters.
 * @param {Uint8Array} bytes
 * @returns {string}
 */
export function encodeKey(bytes) {
  const values = toValues(bytes);
  const groups = [];
  for (let g = 0; g * DATA < values.length; g++) {
    const data = values.slice(g * DATA, g * DATA + DATA);
    groups.push([...data, checkValue(data, g)].map((v) => ALPHABET[v]).join(''));
  }
  return groups.join('-');
}

/**
 * Check and strip the check characters.
 * @param {string} chars canonical characters (from clean), no separators
 * @returns {{ ok: true, bytes: Uint8Array } | { ok: false, reason: 'malformed' } | { ok: false, reason: 'typo', group: number }}
 *   group is 1-based, counting from the left.
 */
export function decodeKey(chars) {
  if (!chars) return { ok: false, reason: 'malformed' };
  const groups = [];
  for (let i = 0; i < chars.length; i += GROUP) groups.push(chars.slice(i, i + GROUP));
  if (groups.at(-1).length < 2) return { ok: false, reason: 'malformed' }; // a lone check char
  const values = [];
  for (const [g, text] of groups.entries()) {
    const vals = [...text].map((c) => VALUE.get(c));
    if (fold(vals, g) !== 0) return { ok: false, reason: 'typo', group: g + 1 };
    values.push(...vals.slice(0, -1));
  }
  const bytes = fromValues(values);
  return bytes ? { ok: true, bytes } : { ok: false, reason: 'malformed' };
}
