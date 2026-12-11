// SPDX-License-Identifier: MIT
// RFC 8785 (JCS) vectors: key order, numbers, strings and unicode, plus what must be refused.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canonicalize, canonicalBytes } from '../src/canonical.mjs';

test('RFC 8785 section 3.2.2 example: literals, numbers and escapes', () => {
  const input = JSON.parse('{"numbers": [333333333.33333329, 1E30, 4.50, 2e-3, 0.000000000000000000000000001], "string": "\\u20ac$\\u000F\\u000aA\'\\u0042\\u0022\\u005c\\\\\\"\\/", "literals": [null, true, false]}');
  assert.equal(canonicalize(input), '{"literals":[null,true,false],"numbers":[333333333.3333333,1e+30,4.5,0.002,1e-27],"string":"€$\\u000f\\nA\'B\\"\\\\\\\\\\"/"}');
});

test('RFC 8785 section 3.2.3: keys sort by UTF-16 code units, not by code point or locale', () => {
  const input = { '\u20ac': 'Euro Sign', '\r': 'Carriage Return', '\ufb33': 'Hebrew Letter Dalet With Dagesh', '1': 'One', '\ud83d\ude00': 'Emoji: Grinning Face', '\u0080': 'Control', '\u00f6': 'Latin Small Letter O With Diaeresis' };
  // Read the keys from the text itself: JSON.parse would move the integer-like key "1" first.
  const keys = [...canonicalize(input).matchAll(/"((?:[^"\\]|\\.)*)":/g)].map((m) => JSON.parse(`"${m[1]}"`));
  assert.deepEqual(keys, ['\r', '1', '\u0080', '\u00f6', '\u20ac', '\ud83d\ude00', '\ufb33']);
});

test('RFC 8785 appendix B: number serialisation', () => {
  const cases = [
    [0, '0'], [-0, '0'], [1, '1'], [-1, '-1'], [0.1, '0.1'], [1e21, '1e+21'], [1e20, '100000000000000000000'],
    [123e-20, '1.23e-18'], [0.000001, '0.000001'], [1e-7, '1e-7'], [5e-324, '5e-324'],
    [1.7976931348623157e308, '1.7976931348623157e+308'], [9007199254740992, '9007199254740992'],
    [-9007199254740992, '-9007199254740992'], [295147905179352830000, '295147905179352830000'],
    [4.35, '4.35'], [0.0001, '0.0001'],
  ];
  for (const [n, s] of cases) assert.equal(canonicalize(n), s, String(n));
});

test('strings: only what JSON requires is escaped; non-ASCII stays as UTF-8', () => {
  assert.equal(canonicalize('é ü 中 😀'), '"é ü 中 😀"');
  assert.equal(canonicalize('\u0000\u001f\b\t\n\f\r"\\/'), '"\\u0000\\u001f\\b\\t\\n\\f\\r\\"\\\\/"');
  assert.deepEqual([...canonicalBytes('é')], [0x22, 0xc3, 0xa9, 0x22]);
});

test('nesting, arrays keep order, no whitespace; key order of the input never matters', () => {
  assert.equal(canonicalize({ b: [3, { y: 1, x: 2 }], a: { d: null, c: true } }), '{"a":{"c":true,"d":null},"b":[3,{"x":2,"y":1}]}');
  assert.equal(canonicalize({ z: 1, a: 2 }), canonicalize({ a: 2, z: 1 }));
});

test('values JSON cannot carry exactly are refused, not changed', () => {
  for (const bad of [NaN, Infinity, -Infinity, undefined, () => 1, Symbol('s'), 10n, new Date(0), new Map(), { a: undefined }, '\ud800', 'x\udc00', [1, NaN]]) {
    assert.throws(() => canonicalize(bad), TypeError, String(typeof bad === 'symbol' ? 'symbol' : bad));
  }
});
