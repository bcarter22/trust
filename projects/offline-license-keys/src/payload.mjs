// SPDX-License-Identifier: MIT
// The payload: compact, canonical bytes. One payload has exactly one encoding, and decoding
// refuses anything that would not re-encode to the same bytes. See FORMAT.md.

export const VERSION = 1;
const EPOCH = Date.UTC(2000, 0, 1);
const DAY = 86_400_000;
const TEXT = /^[\x21-\x7e]+$/; // printable ASCII, no spaces
const LIMITS = { product: 64, feature: 32, features: 32, id: 32 };

/** @param {string} s YYYY-MM-DD → days since 2000-01-01, or null if not a real date in range. */
export function toDay(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const [y, m, d] = s.split('-').map(Number);
  const t = Date.UTC(y, m - 1, d);
  const back = new Date(t);
  if (back.getUTCFullYear() !== y || back.getUTCMonth() !== m - 1 || back.getUTCDate() !== d) return null;
  const n = (t - EPOCH) / DAY;
  return n >= 1 && n <= 0xffff ? n : null; // 0 is reserved for "no expiry"
}

/** @param {number} n days since 2000-01-01 → YYYY-MM-DD */
export function fromDay(n) {
  return new Date(EPOCH + n * DAY).toISOString().slice(0, 10);
}

/** The problems with a payload object, as plain sentences (empty = valid). */
export function payloadProblems(p) {
  const out = [];
  if (!p || typeof p !== 'object' || Array.isArray(p)) return ['payload must be an object'];
  const allowed = new Set(['v', 'product', 'features', 'issued', 'expires', 'id']);
  for (const k of Object.keys(p)) if (!allowed.has(k)) out.push(`unknown field "${k}"`);
  if (p.v !== VERSION) out.push(`v must be ${VERSION}`);
  const text = (name, value, max) => {
    if (typeof value !== 'string' || !TEXT.test(value) || value.length > max) out.push(`${name} must be 1-${max} printable ASCII characters without spaces`);
  };
  text('product', p.product, LIMITS.product);
  text('id', p.id, LIMITS.id);
  if (!Array.isArray(p.features) || p.features.length > LIMITS.features) out.push(`features must be an array of at most ${LIMITS.features} names`);
  else {
    p.features.forEach((f, i) => text(`features[${i}]`, f, LIMITS.feature));
    if (new Set(p.features).size !== p.features.length) out.push('features must not repeat');
  }
  const issued = toDay(p.issued);
  if (issued === null) out.push('issued must be a date YYYY-MM-DD between 2000-01-02 and 2179-06-06');
  if (p.expires !== undefined) {
    const exp = toDay(p.expires);
    if (exp === null) out.push('expires must be a date YYYY-MM-DD between 2000-01-02 and 2179-06-06');
    else if (issued !== null && exp < issued) out.push('expires must not be before issued');
  }
  return out;
}

const enc = new TextEncoder();
const dec = new TextDecoder();

/**
 * Payload object → canonical bytes. Features are sorted, so their order in the object doesn't
 * matter. Throws on an invalid payload (this is the minting side, not user input).
 */
export function encodePayload(p) {
  const problems = payloadProblems(p);
  if (problems.length) throw new TypeError(`invalid payload: ${problems.join('; ')}`);
  const out = [VERSION];
  const str = (s) => out.push(s.length, ...enc.encode(s));
  str(p.product);
  const features = [...p.features].sort();
  out.push(features.length);
  for (const f of features) str(f);
  const u16 = (n) => out.push(n >> 8, n & 255);
  u16(toDay(p.issued));
  u16(p.expires === undefined ? 0 : toDay(p.expires));
  str(p.id);
  return Uint8Array.from(out);
}

/**
 * Bytes → { payload, rest } where rest is what follows the payload (the signature), or null if the
 * bytes are not a canonical payload.
 * @param {Uint8Array} bytes
 */
export function decodePayload(bytes) {
  let i = 0;
  const need = (n) => {
    if (i + n > bytes.length) throw new RangeError('short');
  };
  const byte = () => (need(1), bytes[i++]);
  const str = (max) => {
    const n = byte();
    if (n < 1 || n > max) throw new RangeError('length');
    need(n);
    const s = dec.decode(bytes.subarray(i, i + n));
    i += n;
    if (!TEXT.test(s)) throw new RangeError('text');
    return s;
  };
  try {
    if (byte() !== VERSION) return null;
    const product = str(LIMITS.product);
    const count = byte();
    if (count > LIMITS.features) return null;
    const features = [];
    for (let k = 0; k < count; k++) features.push(str(LIMITS.feature));
    const u16 = () => (byte() << 8) | byte();
    const issued = u16();
    const expires = u16();
    const id = str(LIMITS.id);
    if (issued === 0) return null;
    const payload = { v: VERSION, product, features, issued: fromDay(issued), id };
    if (expires) payload.expires = fromDay(expires);
    const head = bytes.subarray(0, i);
    // Canonical: re-encoding must give exactly these bytes (sorted, unique features, valid dates).
    let again;
    try {
      again = encodePayload(payload);
    } catch {
      return null;
    }
    if (again.length !== head.length || again.some((b, k) => b !== head[k])) return null;
    return { payload, rest: bytes.subarray(i) };
  } catch {
    return null;
  }
}
