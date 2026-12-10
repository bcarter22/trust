// SPDX-License-Identifier: MIT
// EXPORT-MANIFEST.json must match the files on disk: every listed file exists with the same size
// and SHA-256, and no project file is missing from the list.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const SKIP = new Set(['node_modules', 'test-results', 'playwright-report', '.git']);

function projectFiles(dir = ROOT, out = []) {
  for (const name of readdirSync(dir)) {
    if (SKIP.has(name)) continue;
    const full = join(dir, name);
    if (statSync(full).isDirectory()) projectFiles(full, out);
    else out.push(relative(ROOT, full).split(sep).join('/'));
  }
  return out;
}

const manifest = JSON.parse(readFileSync(join(ROOT, 'EXPORT-MANIFEST.json'), 'utf8'));

test('the manifest names its source without a local path', () => {
  assert.equal(manifest.source, 'written for this repo');
});

test('every listed file matches its size and sha256', () => {
  for (const f of manifest.files) {
    const buf = readFileSync(join(ROOT, f.path));
    assert.equal(buf.length, f.bytes, `${f.path}: size`);
    assert.equal(createHash('sha256').update(buf).digest('hex'), f.sha256, `${f.path}: sha256`);
  }
});

test('every project file is listed (except the manifest itself)', () => {
  const listed = new Set(manifest.files.map((f) => f.path));
  const missing = projectFiles().filter((p) => p !== 'EXPORT-MANIFEST.json' && !listed.has(p));
  assert.deepEqual(missing, []);
});
