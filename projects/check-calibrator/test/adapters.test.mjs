// SPDX-License-Identifier: MIT
// Adapters: a real shell test script calibrated in temp folders, a mocked AI judge, and plain functions.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { calibrate } from '../src/calibrate.mjs';
import { mutateText } from '../src/mutate.mjs';
import { cleanEnv, functionCheck, judgeCheck, shellCheck } from '../src/adapters.mjs';
import './helpers.mjs';

const node = process.execPath;
const GOOD = [
  'export function discount(price, percent) {',
  '  if (percent <= 0) return price;',
  '  if (percent >= 100) return 0;',
  '  return price - (price * percent) / 100;',
  '}',
  '',
].join('\n');
/* a tiny test script: the thing being calibrated */
const TEST = [
  "import { discount } from './discount.mjs';",
  "const ok = discount(200, 10) === 180 && discount(50, 0) === 50 && discount(80, 100) === 0 && discount(80, 150) === 0 && discount(40, -5) === 40 && discount(100, 99) === 1 && discount(100, 1) === 99;",
  "if (!ok) { console.error('discount is wrong'); process.exit(1); }",
  "console.log('discount ok');",
  '',
].join('\n');
const WEAK_TEST = "import { discount } from './discount.mjs';\nif (typeof discount !== 'function') process.exit(1);\n";

test('shell: a real test script passes the good file and fails each mutant, each run in its own temp folder', async () => {
  const mutants = mutateText(GOOD);
  assert.ok(mutants.length >= 8);
  const check = shellCheck({ command: node, args: ['check.mjs'], files: { 'check.mjs': TEST }, candidateFile: 'discount.mjs' });
  const r = await calibrate({ check, goods: [{ id: 'good', candidate: GOOD }], mutants, repeats: 1 });
  assert.match(r.results[0].detail, /^exit 0: discount ok$/);
  assert.match(r.results.find((x) => x.kind === 'mutant' && x.result === 'fail').detail, /^exit 1/);
  /* two mutants survive because they are EQUIVALENT: they change the code but not what it does.
     >= 101 still returns 0 at 100% (the formula gives 0 too), and the two guards can run in either order.
     No test can catch those; the honest move is to exclude them, with the reason, not to weaken the bar. */
  assert.equal(r.status, 'blind');
  assert.deepEqual(r.results.filter((x) => x.result === 'pass' && x.kind === 'mutant').map((x) => x.why), [
    'change-number at line 3, column 18: 100 → 101',
    'swap-lines at line 2: swapped lines 2 and 3',
  ]);
  const EQUIVALENT = new Set(r.blind);
  const r2 = await calibrate({ check, goods: [{ id: 'good', candidate: GOOD }], mutants: mutants.filter((m) => !EQUIVALENT.has(m.id)), repeats: 1 });
  assert.equal(r2.status, 'trusted');
});

test('shell: a weak test script is blind to the mutants it cannot see', async () => {
  const r = await calibrate({
    check: shellCheck({ command: node, args: ['check.mjs'], files: { 'check.mjs': WEAK_TEST }, candidateFile: 'discount.mjs' }),
    goods: [{ id: 'good', candidate: GOOD }], mutants: mutateText(GOOD), repeats: 1,
  });
  assert.equal(r.status, 'blind');
  assert.ok(r.blind.length >= 3);
});

test('shell: a tree candidate is written as is; the temp folder is removed afterwards', async () => {
  const check = shellCheck({ command: node, args: ['-e', "const fs=require('fs');console.log(process.cwd());process.exit(fs.readFileSync('src/a.txt','utf8')==='yes'?0:1)"] });
  const pass = await check({ 'src/a.txt': 'yes' });
  const seen = pass.detail.replace(/^exit 0: /, '');
  assert.equal(pass.pass, true);
  assert.equal(existsSync(seen), false, 'temp folder removed');
  assert.equal((await check({ 'src/a.txt': 'no' })).pass, false);
  await assert.rejects(Promise.resolve().then(() => check({ '../escape.txt': 'x' })), /outside the temp folder/);
  await assert.rejects(Promise.resolve().then(() => check('just text')), /candidateFile/);
});

test('shell: GIT_* variables never reach the command', async () => {
  process.env.GIT_DIR = '/somewhere/else';
  try {
    assert.equal(cleanEnv().GIT_DIR, undefined);
    const v = await shellCheck({ command: node, args: ['-e', "process.exit(Object.keys(process.env).some(k=>k.startsWith('GIT_'))?1:0)"] })({ 'x.txt': '' });
    assert.equal(v.pass, true);
  } finally { delete process.env.GIT_DIR; }
});

test('shell: a hang is killed after timeoutMs and counts as a fail; without it, the calibrator timeout applies', async () => {
  const hang = ['-e', 'setTimeout(() => {}, 60000)'];
  const t0 = Date.now();
  const v = await shellCheck({ command: node, args: hang, timeoutMs: 300 })({ 'x.txt': '' });
  assert.equal(v.pass, false);
  assert.match(v.detail, /killed after 300 ms/);
  const r = await calibrate({ check: shellCheck({ command: node, args: hang }), goods: [{ id: 'g', candidate: { 'x.txt': '' } }], mutants: [{ id: 'm', candidate: { 'x.txt': '' }, why: 'same' }], repeats: 1, timeoutMs: 300 });
  assert.deepEqual(r.timeouts, ['g', 'm']);
  assert.equal(r.status, 'flaky');
  assert.ok(Date.now() - t0 < 10000, 'killed, not waited out');
});

/* a stand-in for an AI grader: no network, no keys. It scores an answer against a rubric. */
const answers = {
  goods: [{ id: 'good-1', candidate: 'Preheat the oven to 200 C, then bake for 20 minutes.' }, { id: 'good-2', candidate: 'Bake for 20 minutes at 200 C after preheating.' }],
  mutants: [
    { id: 'wrong-temp', candidate: 'Preheat the oven to 120 C, then bake for 20 minutes.', why: 'temperature 200 → 120' },
    { id: 'wrong-time', candidate: 'Preheat the oven to 200 C, then bake for 2 minutes.', why: 'time 20 → 2' },
    { id: 'no-preheat', candidate: 'Bake for 20 minutes.', why: 'dropped the temperature' },
  ],
};

test('judge: a lenient mocked judge (it likes anything that sounds like a recipe) is flagged blind', async () => {
  let calls = 0;
  const lenient = judgeCheck({ rubric: 'Bake at 200 C for 20 minutes', judge: async (text) => { calls++; return { score: /bake/i.test(text) ? 0.9 : 0.1, reason: 'mentions baking' }; } });
  const r = await calibrate({ check: lenient, ...answers, repeats: 2 });
  assert.equal(r.status, 'blind');
  assert.deepEqual(r.blind, ['wrong-temp', 'wrong-time', 'no-preheat']);
  assert.equal(calls, 10);
  assert.match(r.results[0].detail, /^score 0.9: mentions baking$/);
});

test('judge: a careful mocked judge is trusted; the rubric and threshold are passed through', async () => {
  const seen = [];
  const careful = judgeCheck({
    rubric: 'Bake at 200 C for 20 minutes', threshold: 0.8,
    judge: (text, { rubric }) => { seen.push(rubric); return /\b200 C\b/.test(text) && /\b20 minutes\b/.test(text) ? 0.95 : 0.4; },
  });
  const r = await calibrate({ check: careful, ...answers });
  assert.equal(r.status, 'trusted');
  assert.ok(seen.every((x) => x === 'Bake at 200 C for 20 minutes'));
  assert.equal((await judgeCheck({ judge: () => true })('x')).pass, true);
  assert.equal((await judgeCheck({ judge: () => ({ pass: false, reason: 'no' }) })('x')).detail, 'no');
  await assert.rejects(judgeCheck({ judge: () => 'great!' })('x'), /a judge must return/);
  assert.throws(() => judgeCheck({ judge: () => 1, threshold: 2 }), /threshold/);
});

test('function: any JS function, sync or async; a wrong return type is an error', async () => {
  assert.deepEqual(await functionCheck((x) => x > 1)(2), { pass: true });
  assert.deepEqual(await functionCheck(async (x) => ({ pass: x > 1, detail: 'cmp' }))(0), { pass: false, detail: 'cmp' });
  await assert.rejects(functionCheck(() => 1)(0), /a check must return/);
  assert.throws(() => functionCheck('nope'), /needs a function/);
});
