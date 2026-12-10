// SPDX-License-Identifier: MIT
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { steps, testFiles } from '../gate.mjs';

test('the gate runs every step in the documented order', () => {
  const root = mkdtempSync(join(tmpdir(), 'trust-gate-'));
  try {
    mkdirSync(join(root, 'projects', 'with-tests'), { recursive: true });
    writeFileSync(join(root, 'projects', 'with-tests', 'package.json'), JSON.stringify({ scripts: { test: 'node --test' } }));
    mkdirSync(join(root, 'projects', 'no-script'), { recursive: true });
    writeFileSync(join(root, 'projects', 'no-script', 'package.json'), JSON.stringify({ scripts: {} }));
    mkdirSync(join(root, 'projects', 'no-pkg'), { recursive: true });
    assert.deepEqual(
      steps(root).map((s) => s.name),
      [
        'tools tests',
        'projects/with-tests tests',
        'check-spdx',
        'check-structure',
        'check-forbidden',
        'gitleaks dir (working tree)',
        'gitleaks git --staged',
      ],
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('a project package.json that does not parse becomes a failing step', () => {
  const root = mkdtempSync(join(tmpdir(), 'trust-gate-'));
  try {
    mkdirSync(join(root, 'projects', 'broken'), { recursive: true });
    writeFileSync(join(root, 'projects', 'broken', 'package.json'), '{ not json');
    const step = steps(root).find((s) => s.name === 'projects/broken tests');
    assert.ok(step);
    assert.equal(step.run(), false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('tools tests are found in this repo', () => {
  const files = testFiles();
  assert.ok(files.length >= 5);
  assert.ok(files.every((f) => f.endsWith('.test.mjs')));
});
