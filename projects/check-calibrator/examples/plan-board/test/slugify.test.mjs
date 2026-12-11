// SPDX-License-Identifier: MIT
// The verify command's test for slugify. Strong enough to catch every mutant the example generates.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { slugify } from '../src/slugify.mjs';

test('lower-cases and joins words with single dashes', () => {
  assert.equal(slugify('Tomato  Soup!'), 'tomato-soup');
  assert.equal(slugify('  --Pad Thai--  '), 'pad-thai');
});
test('drops accents and keeps digits', () => {
  assert.equal(slugify('Crème Brûlée 2'), 'creme-brulee-2');
  assert.equal(slugify('Soup 9'), 'soup-9');
});
test('a title with no letters or digits is "untitled"', () => {
  assert.equal(slugify('!!!'), 'untitled');
});
test('long titles are cut at a word boundary, never mid-word, to the limit', () => {
  assert.equal(slugify('one two three four five six'), 'one-two-three-four-five');
  assert.equal(slugify('abcde fghij klmno pqrst uvw'), 'abcde-fghij-klmno-pqrst');
  assert.equal(slugify('abcde fghij klmno pqrst uvwx'), 'abcde-fghij-klmno-pqrst');
  assert.equal(slugify('one two three', 7), 'one-two');
  assert.equal(slugify('one two', 7), 'one-two');
  assert.equal(slugify('abcde fghij klmno pqrst u'), 'abcde-fghij-klmno-pqrst', '25 characters is one too many');
});
