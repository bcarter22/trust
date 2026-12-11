// SPDX-License-Identifier: MIT
// A weak verify test: it only checks that slugify exists and returns a string. It passes on the good
// answer, so on its own it looks fine. Calibration shows it is blind.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { slugify } from '../src/slugify.mjs';

test('slugify returns a string', () => {
  assert.equal(typeof slugify('Tomato Soup'), 'string');
});
