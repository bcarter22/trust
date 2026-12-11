// SPDX-License-Identifier: MIT
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { envWithoutGit, steps, testFiles } from '../gate.mjs';

test('test steps run without git hook variables (they would point tests at the real repo)', () => {
  const env = envWithoutGit({ GIT_DIR: '/r/.git', GIT_INDEX_FILE: '/r/.git/index', git_work_tree: 'x', PATH: '/bin', GITHUB_ACTIONS: 'true' });
  assert.deepEqual(env, { PATH: '/bin', GITHUB_ACTIONS: 'true' });
});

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
        'depot --check',
        'site guardrails',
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

test('a project with a package-lock.json but no node_modules fails with "run npm ci"', () => {
  const root = mkdtempSync(join(tmpdir(), 'trust-gate-'));
  try {
    const dir = join(root, 'projects', 'needs-ci');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ scripts: { test: 'node --test' } }));
    writeFileSync(join(dir, 'package-lock.json'), '{}');
    const step = steps(root).find((s) => s.name === 'projects/needs-ci tests');
    assert.ok(step, 'the project is not skipped');
    const logged = [];
    const orig = console.log;
    console.log = (m) => logged.push(m);
    try {
      assert.equal(step.run(), false);
    } finally {
      console.log = orig;
    }
    assert.match(logged.join('\n'), /run npm ci in projects\/needs-ci/);

    mkdirSync(join(dir, 'node_modules'));
    assert.ok(steps(root).some((s) => s.name === 'projects/needs-ci tests'), 'installed: the real test step runs');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('tools tests are found in this repo', () => {
  const files = testFiles();
  assert.ok(files.length >= 5);
  assert.ok(files.every((f) => f.endsWith('.test.mjs')));
});
