// SPDX-License-Identifier: MIT
// diffHash: line endings and file order do not matter; every content byte does.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canonicalDiff, diffHash, splitSections } from '../src/diff-hash.mjs';
import { DIFF_A, DIFF_B } from './helpers.mjs';

const reorder = (d) => {
  const [pre, ...s] = splitSections(d);
  return pre + s.reverse().map((x) => x.replace(/\n*$/, '\n')).join('');
};

test('a 64-character lowercase hex SHA-256', () => {
  assert.match(diffHash(DIFF_A), /^[0-9a-f]{64}$/);
});

test('CRLF, lone CR and LF line endings hash the same', () => {
  assert.equal(diffHash(DIFF_A.replace(/\n/g, '\r\n')), diffHash(DIFF_A));
  assert.equal(diffHash(DIFF_A.replace(/\n/g, '\r')), diffHash(DIFF_A));
});

test('the order git printed the files in does not matter', () => {
  const swapped = reorder(DIFF_A);
  assert.notEqual(swapped, DIFF_A);
  assert.equal(diffHash(swapped), diffHash(DIFF_A));
  assert.equal(diffHash(reorder(DIFF_A).replace(/\n/g, '\r\n')), diffHash(DIFF_A), 'both at once');
  assert.ok(canonicalDiff(DIFF_A).indexOf('README.md') < canonicalDiff(DIFF_A).indexOf('src/search.js'), 'sorted by path');
});

test('changing any single byte changes the hash (every position, exhaustively)', () => {
  const h = diffHash(DIFF_A);
  let checked = 0;
  for (let i = 0; i < DIFF_A.length; i++) {
    if (DIFF_A[i] === '\n') continue; // a newline is replaced below by a visible character instead
    const swap = DIFF_A[i] === 'x' ? 'y' : 'x';
    const changed = DIFF_A.slice(0, i) + swap + DIFF_A.slice(i + 1);
    assert.notEqual(diffHash(changed), h, `byte ${i}`);
    checked++;
  }
  for (let i = 0; i < DIFF_A.length - 1; i++) {
    if (DIFF_A[i] !== '\n') continue;
    assert.notEqual(diffHash(DIFF_A.slice(0, i) + 'x' + DIFF_A.slice(i + 1)), h, `newline at ${i}`);
    checked++;
  }
  assert.ok(checked > 500, `${checked} positions checked`);
});

test('adding or removing a line, or a whole file, changes the hash', () => {
  assert.notEqual(diffHash(DIFF_B), diffHash(DIFF_A));
  assert.notEqual(diffHash(DIFF_A.replace('+Search by title.\n', '')), diffHash(DIFF_A));
  assert.notEqual(diffHash(DIFF_A.replace(/diff --git a\/README\.md[\s\S]*$/, '')), diffHash(DIFF_A));
});
