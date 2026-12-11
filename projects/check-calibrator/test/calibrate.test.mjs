// SPDX-License-Identifier: MIT
// calibrate(): the four statuses, timeouts, the catch-rate floor and input checks.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calibrate, validateInput } from '../src/calibrate.mjs';
import './helpers.mjs';

/* the thing being checked: "is this a valid even number between 0 and 100?" */
const goods = [{ id: 'zero', candidate: 0 }, { id: 'forty-two', candidate: 42 }, { id: 'hundred', candidate: 100 }];
const mutants = [
  { id: 'odd', candidate: 41, why: 'off by one: 42 → 41' },
  { id: 'too-big', candidate: 102, why: 'over the top: 100 → 102' },
  { id: 'negative', candidate: -2, why: 'below zero: 0 → -2' },
  { id: 'string', candidate: '42', why: 'type changed: number → string' },
];
const correct = (n) => typeof n === 'number' && Number.isInteger(n) && n % 2 === 0 && n >= 0 && n <= 100;

test('a correct check is trusted: 100% catch rate, no false rejects', async () => {
  const r = await calibrate({ check: correct, goods, mutants });
  assert.equal(r.status, 'trusted');
  assert.equal(r.catchRate, 1);
  assert.deepEqual([r.caught, r.mutants, r.goods], [4, 4, 3]);
  assert.deepEqual([r.blind, r.falseRejects, r.flaky, r.timeouts, r.problems], [[], [], [], [], []]);
  assert.ok(r.results.every((x) => x.verdicts.length === 3), 'each candidate is checked 3 times by default');
  assert.equal(r.results.find((x) => x.id === 'odd').why, 'off by one: 42 → 41', 'each mutant keeps its why');
});

test('an always-pass check is blind, and every mutant it let through is listed', async () => {
  const r = await calibrate({ check: () => true, goods, mutants });
  assert.equal(r.status, 'blind');
  assert.equal(r.catchRate, 0);
  assert.deepEqual(r.blind, ['odd', 'too-big', 'negative', 'string']);
});

test('a check that misses one mutant is blind to exactly that one', async () => {
  const noTypeCheck = (n) => Number(n) % 2 === 0 && n >= 0 && n <= 100;
  const r = await calibrate({ check: noTypeCheck, goods, mutants });
  assert.equal(r.status, 'blind');
  assert.deepEqual(r.blind, ['string']);
  assert.equal(r.catchRate, 0.75);
});

test('a too-strict check is over-strict, and the good answers it rejected are listed', async () => {
  const r = await calibrate({ check: (n) => correct(n) && n > 0 && n < 100, goods, mutants });
  assert.equal(r.status, 'over-strict');
  assert.deepEqual(r.falseRejects, ['zero', 'hundred']);
  assert.equal(r.catchRate, 1);
});

test('blind outranks over-strict, and both are listed in problems', async () => {
  const r = await calibrate({ check: (n) => n !== 0, goods, mutants });
  assert.equal(r.status, 'blind');
  assert.deepEqual(r.problems, ['blind', 'over-strict']);
});

test('a randomised check is flaky: repeats expose verdicts that change', async () => {
  let i = 0;
  const coin = () => (i++ % 2 === 0); // alternates, so every candidate gets both answers across 3 runs
  const r = await calibrate({ check: coin, goods, mutants, repeats: 3 });
  assert.equal(r.status, 'flaky');
  assert.equal(r.flaky.length, 7);
  assert.ok(r.results.every((x) => x.result === 'mixed'));
  const once = await calibrate({ check: (() => { let j = 0; return () => (j++ % 2 === 0); })(), goods, mutants, repeats: 1 });
  assert.notEqual(once.status, 'flaky', 'with one run per candidate, flakiness cannot be seen');
});

test('a timeout is handled, reported per candidate, and makes the check flaky', async () => {
  const slowOnString = (n, { signal }) => (typeof n === 'string'
    ? new Promise((res) => { const t = setTimeout(() => res(false), 5000); signal.addEventListener('abort', () => clearTimeout(t)); })
    : correct(n));
  const t0 = Date.now();
  const r = await calibrate({ check: slowOnString, goods, mutants, repeats: 2, timeoutMs: 50 });
  assert.ok(Date.now() - t0 < 2000, 'did not wait for the slow check');
  assert.equal(r.status, 'flaky');
  assert.deepEqual(r.timeouts, ['string']);
  const s = r.results.find((x) => x.id === 'string');
  assert.deepEqual(s.verdicts, ['timeout', 'timeout']);
  assert.match(s.detail, /50 ms/);
});

test('a check that throws counts as a fail, with the error as detail; async checks and { pass, detail } work', async () => {
  const r = await calibrate({
    check: async (n) => { if (typeof n !== 'number') throw new Error('not a number'); return { pass: correct(n), detail: `saw ${n}` }; },
    goods, mutants, repeats: 1,
  });
  assert.equal(r.status, 'trusted');
  assert.equal(r.results.find((x) => x.id === 'string').detail, 'threw: not a number');
  assert.equal(r.results.find((x) => x.id === 'odd').detail, 'saw 41');
});

test('minCatchRate: below 1, a few blind mutants are tolerated but still listed', async () => {
  const noTypeCheck = (n) => Number(n) % 2 === 0 && n >= 0 && n <= 100;
  const loose = await calibrate({ check: noTypeCheck, goods, mutants, minCatchRate: 0.75 });
  assert.equal(loose.status, 'trusted');
  assert.deepEqual(loose.blind, ['string']);
  const strict = await calibrate({ check: noTypeCheck, goods, mutants, minCatchRate: 0.8 });
  assert.equal(strict.status, 'blind');
});

test('input is checked: missing parts, duplicate ids, a mutant without why, bad numbers, a bad return value', async () => {
  assert.deepEqual(validateInput({ check: correct, goods, mutants }), []);
  const p = validateInput({ check: 1, goods: [], mutants: [{ id: 'a', candidate: 1 }, { id: 'a', candidate: 2, why: 'x' }], repeats: 0, timeoutMs: -1, minCatchRate: 2 });
  for (const want of [/check must be a function/, /goods must be a non-empty list/, /mutants\[0\]\.why/, /duplicate id "a"/, /repeats/, /timeoutMs/, /minCatchRate/]) assert.ok(p.some((x) => want.test(x)), String(want));
  await assert.rejects(calibrate({ check: correct, goods: [], mutants }), /calibrate: goods/);
  await assert.rejects(calibrate({ check: () => 'yes', goods, mutants }), /a check must return/);
});
