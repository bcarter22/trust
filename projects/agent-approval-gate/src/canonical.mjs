// SPDX-License-Identifier: MIT
// RFC 8785 JSON Canonicalization Scheme (JCS): one exact byte form for a JSON value, so a
// signature over it means the same thing on every machine.
//
//   - object members sorted by key, comparing UTF-16 code units
//   - no whitespace
//   - numbers in ECMAScript's shortest round-trip form (what JSON.stringify gives a finite number)
//   - strings escaped only where JSON requires it (", \ and control characters)
// Values that JSON cannot carry exactly (undefined, functions, symbols, BigInt, NaN, Infinity,
// strings with lone surrogates) throw a TypeError rather than being silently changed.

/** Canonical JSON text for value. */
export function canonicalize(value) {
  return ser(value, '$');
}

/** Canonical JSON as UTF-8 bytes (what gets hashed or signed). */
export function canonicalBytes(value) {
  return new TextEncoder().encode(canonicalize(value));
}

const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

function str(s, at) {
  if (LONE_SURROGATE.test(s)) throw new TypeError(`${at}: string holds a lone surrogate, which is not valid I-JSON`);
  return JSON.stringify(s);
}

function ser(v, at) {
  if (v === null) return 'null';
  switch (typeof v) {
    case 'boolean':
      return v ? 'true' : 'false';
    case 'number':
      if (!Number.isFinite(v)) throw new TypeError(`${at}: ${v} cannot be represented in JSON`);
      return JSON.stringify(v); // -0 becomes 0, as JCS requires
    case 'string':
      return str(v, at);
    case 'object': {
      if (Array.isArray(v)) return `[${v.map((x, i) => ser(x, `${at}[${i}]`)).join(',')}]`;
      const proto = Object.getPrototypeOf(v);
      if (proto !== Object.prototype && proto !== null) throw new TypeError(`${at}: only plain objects can be canonicalized`);
      const keys = Object.keys(v).sort(); // default sort compares UTF-16 code units, as JCS specifies
      const parts = [];
      for (const k of keys) {
        if (v[k] === undefined) throw new TypeError(`${at}.${k}: undefined is not JSON`);
        parts.push(`${str(k, at)}:${ser(v[k], `${at}.${k}`)}`);
      }
      return `{${parts.join(',')}}`;
    }
    default:
      throw new TypeError(`${at}: a ${typeof v} is not JSON`);
  }
}
