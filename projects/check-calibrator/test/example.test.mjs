// SPDX-License-Identifier: MIT
// examples/plan-board: calibrating a plan board's verify command. The strong test is trusted, the weak one blind.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { calibrate } from '../src/calibrate.mjs';
import { ROOT } from './helpers.mjs';

const EX = join(ROOT, 'examples', 'plan-board');
const load = async (name) => (await import(new URL(`../examples/plan-board/${name}`, import.meta.url))).default;

test('the plan names both verify commands the example calibrates', () => {
  const plan = readFileSync(join(EX, 'PLAN.md'), 'utf8');
  assert.match(plan, /\| slug \|.*\| node --test test\/slugify\.test\.mjs \|/);
  assert.match(plan, /\| weak \|.*\| node --test test-weak\/slugify\.test\.mjs \|/);
});

test('the strong verify command is trusted: it fails every generated mutant', async () => {
  const r = await calibrate({ ...(await load('calibrate.config.mjs')), repeats: 1 });
  assert.equal(r.status, 'trusted', `blind to ${r.blind.join(', ')}`);
  assert.ok(r.mutants >= 15);
});

test('the weak verify command is blind, even though it passes the good answer', async () => {
  const r = await calibrate({ ...(await load('calibrate.weak.config.mjs')), repeats: 1 });
  assert.equal(r.status, 'blind');
  assert.deepEqual(r.falseRejects, []);
  assert.ok(r.blind.length >= 5);
});
