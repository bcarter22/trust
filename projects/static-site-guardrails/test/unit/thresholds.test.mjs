// SPDX-License-Identifier: MIT
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluateThresholds, formatFailure, pageWeight } from '../../lib/thresholds.mjs';

const T = { performance: 0.9, accessibility: 1, 'best-practices': 0.9, seo: 0.9 };
const all = (n) => ({ performance: n, accessibility: n, 'best-practices': n, seo: n });

test('scores at or above every threshold pass', () => {
  const results = [
    { page: '/', mode: 'mobile', scores: all(1) },
    { page: '/', mode: 'desktop', scores: { ...all(0.9), accessibility: 1 } },
  ];
  assert.deepEqual(evaluateThresholds(results, T), []);
});

test('each score below its threshold is one failure, with page, mode and numbers', () => {
  const results = [{ page: '/about', mode: 'mobile', scores: { performance: 0.42, accessibility: 0.99, 'best-practices': 1, seo: 1 } }];
  assert.deepEqual(evaluateThresholds(results, T), [
    { page: '/about', mode: 'mobile', category: 'performance', score: 0.42, min: 0.9 },
    { page: '/about', mode: 'mobile', category: 'accessibility', score: 0.99, min: 1 },
  ]);
});

test('a missing or null score fails: a check that did not run has not passed', () => {
  const results = [{ page: '/', mode: 'desktop', scores: { performance: null, accessibility: 1, 'best-practices': 1 } }];
  const f = evaluateThresholds(results, T);
  assert.deepEqual(f.map((x) => [x.category, x.score]), [['performance', null], ['seo', null]]);
});

test('only the categories given are checked', () => {
  const results = [{ page: '/', mode: 'mobile', scores: all(0) }];
  assert.equal(evaluateThresholds(results, { seo: 0.5 }).length, 1);
  assert.deepEqual(evaluateThresholds(results, {}), []);
});

test('bad thresholds are rejected', () => {
  assert.throws(() => evaluateThresholds([], { speed: 0.9 }), /unknown Lighthouse category/);
  assert.throws(() => evaluateThresholds([], { seo: 90 }), /between 0 and 1/);
  assert.throws(() => evaluateThresholds([], { seo: '0.9' }), /between 0 and 1/);
});

test('formatFailure prints whole-number scores', () => {
  assert.equal(formatFailure({ page: '/', mode: 'mobile', category: 'seo', score: 0.825, min: 0.9 }), '/ [mobile] seo: 83 < 90');
  assert.equal(formatFailure({ page: '/', mode: 'desktop', category: 'performance', score: null, min: 0.9 }), '/ [desktop] performance: no score < 90');
});

test('pageWeight totals transfer size, with and without images', () => {
  const items = [
    { url: 'http://x/', resourceType: 'Document', transferSize: 1000 },
    { url: 'http://x/a.js', resourceType: 'Script', transferSize: 500 },
    { url: 'http://x/hero.webp?v=2', resourceType: 'Other', transferSize: 4000 },
    { url: 'http://x/i', resourceType: 'Image', transferSize: 2000 },
    { url: 'http://x/none', resourceType: 'Fetch' },
  ];
  assert.deepEqual(pageWeight(items), { totalBytes: 7500, nonImageBytes: 1500, requests: 5 });
  assert.deepEqual(pageWeight([]), { totalBytes: 0, nonImageBytes: 0, requests: 0 });
});
