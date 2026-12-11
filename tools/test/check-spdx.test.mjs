// SPDX-License-Identifier: MIT
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { checkSpdx, headerId, licenceId, MIT, FSL } from '../check-spdx.mjs';

const MIT_TEXT = 'MIT License\n\nCopyright (c) 2026 Someone\n\nPermission is hereby granted, free of charge, ...\n';
const FSL_TEXT = '# Functional Source License, Version 1.1, MIT Future License\n\n...Permission is hereby granted, free of charge...\n';

function repo(files) {
  const root = mkdtempSync(join(tmpdir(), 'trust-spdx-'));
  for (const [p, c] of Object.entries(files)) {
    mkdirSync(dirname(join(root, p)), { recursive: true });
    writeFileSync(join(root, p), c);
  }
  return { root, cleanup: () => rmSync(root, { recursive: true, force: true }) };
}

test('licenceId tells MIT from FSL-1.1-MIT (FSL quotes MIT, so it must win)', () => {
  assert.equal(licenceId(MIT_TEXT), MIT);
  assert.equal(licenceId(FSL_TEXT), FSL);
  assert.equal(licenceId('All rights reserved.'), null);
});

test('headerId reads the id from the first 5 lines only', () => {
  assert.equal(headerId('#!/usr/bin/env node\n// SPDX-License-Identifier: MIT\n'), 'MIT');
  assert.equal(headerId('/* SPDX-License-Identifier: FSL-1.1-MIT */'), FSL);
  assert.equal(headerId('1\n2\n3\n4\n5\n// SPDX-License-Identifier: MIT\n'), null);
});

test('a clean repo passes; tools/ must be MIT', () => {
  const r = repo({
    'tools/a.mjs': '// SPDX-License-Identifier: MIT\n',
    'tools/README.md': 'not source, not checked',
    'projects/p1/LICENSE': MIT_TEXT,
    'projects/p1/src/x.ts': '// SPDX-License-Identifier: MIT\n',
    'projects/p2/LICENSE': FSL_TEXT,
    'projects/p2/app.py': '# SPDX-License-Identifier: FSL-1.1-MIT\n',
    'projects/p2/node_modules/dep/i.js': 'no header, but skipped',
    'projects/p2/.astro/types.d.ts': 'generated, no header, skipped',
    'projects/p2/test-results/x.js': 'generated, no header, skipped',
  });
  try {
    const out = checkSpdx(r.root);
    assert.deepEqual(out.problems, []);
    assert.equal(out.checked, 3);
  } finally {
    r.cleanup();
  }
});

test('missing and mismatched headers are reported with their paths', () => {
  const r = repo({
    'tools/a.mjs': 'console.log(1)\n',
    'projects/p1/LICENSE': FSL_TEXT,
    'projects/p1/x.css': '/* SPDX-License-Identifier: MIT */\n',
    'projects/p1/y.kt': '// SPDX-License-Identifier: FSL-1.1-MIT\n',
  });
  try {
    const { problems } = checkSpdx(r.root);
    assert.equal(problems.length, 2);
    assert.match(problems[0], /^tools\/a\.mjs: no SPDX/);
    assert.match(problems[1], /^projects\/p1\/x\.css: header says MIT, licence is FSL-1.1-MIT/);
  } finally {
    r.cleanup();
  }
});

test('a project without a recognised LICENSE is a problem', () => {
  const r = repo({ 'projects/nolic/a.js': '// SPDX-License-Identifier: MIT\n', 'projects/odd/LICENSE': 'Custom', 'projects/odd/b.js': '' });
  try {
    const { problems } = checkSpdx(r.root);
    assert.ok(problems.some((p) => p.includes('projects/nolic: no LICENSE')));
    assert.ok(problems.some((p) => p.includes('projects/odd/LICENSE: not recognised')));
  } finally {
    r.cleanup();
  }
});

test('projects/sentry-sam and /sentry-sam are skipped, and the output says so', () => {
  const r = repo({ 'projects/sentry-sam/a.js': 'no header\n', 'sentry-sam/b.js': 'no header\n' });
  try {
    const { problems, notes } = checkSpdx(r.root);
    assert.deepEqual(problems, []);
    assert.ok(notes.some((n) => n.startsWith('projects/sentry-sam: skipped')));
    assert.ok(notes.some((n) => n.startsWith('sentry-sam/: skipped')));
  } finally {
    r.cleanup();
  }
});
