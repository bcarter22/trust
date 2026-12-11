// SPDX-License-Identifier: MIT
// EXPORT-MANIFEST.json lists every committed file in this folder with its exact size and SHA-256.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { ROOT } from './helpers.mjs';

const manifest = JSON.parse(readFileSync(join(ROOT, 'EXPORT-MANIFEST.json'), 'utf8'));
/* generated or installed locally, and git-ignored (see .gitignore) */
const SKIP = new Set(['node_modules', '.git', 'dist', 'dist-guardrails', 'test-results']);

function files(dir = ROOT, out = []) {
  for (const name of readdirSync(dir).sort()) {
    if (SKIP.has(name)) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) files(p, out);
    else out.push(relative(ROOT, p).split(sep).join('/'));
  }
  return out;
}

test('the manifest records its source as "written for this repo"', () => {
  assert.equal(manifest.source, 'written for this repo');
});

test('every listed file exists with the recorded size and SHA-256', () => {
  for (const f of manifest.files) {
    const bytes = readFileSync(join(ROOT, f.path));
    assert.equal(bytes.length, f.bytes, `${f.path}: size`);
    assert.equal(createHash('sha256').update(bytes).digest('hex'), f.sha256, `${f.path}: sha256`);
  }
});

test('every file on disk is listed', () => {
  const listed = new Set(manifest.files.map((f) => f.path));
  assert.deepEqual(files().filter((p) => p !== 'EXPORT-MANIFEST.json' && !listed.has(p)), []);
});
