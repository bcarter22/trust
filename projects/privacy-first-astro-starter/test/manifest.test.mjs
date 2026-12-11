// SPDX-License-Identifier: MIT
// EXPORT-MANIFEST.json lists every file in this folder with its exact size and SHA-256.
// Installed and built folders (node_modules, dist, .astro, test-results) are not part of the source.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = fileURLToPath(new URL('..', import.meta.url));
const SKIP = new Set(['node_modules', '.git', 'dist', '.astro', 'test-results', 'playwright-report']);
const manifest = JSON.parse(readFileSync(join(HERE, 'EXPORT-MANIFEST.json'), 'utf8'));

function onDisk(dir = HERE, acc = []) {
  for (const name of readdirSync(dir).sort()) {
    if (SKIP.has(name)) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) onDisk(p, acc);
    else acc.push(relative(HERE, p).split(sep).join('/'));
  }
  return acc;
}

test('source is recorded as "written for this repo"', () => {
  assert.equal(manifest.source, 'written for this repo');
});

test('each listed file has the recorded size and SHA-256', () => {
  for (const f of manifest.files) {
    const bytes = readFileSync(join(HERE, f.path));
    assert.equal(bytes.length, f.bytes, `${f.path}: size`);
    assert.equal(createHash('sha256').update(bytes).digest('hex'), f.sha256, `${f.path}: sha256`);
  }
});

test('nothing on disk is missing from the manifest', () => {
  const listed = new Set(manifest.files.map((f) => f.path));
  assert.deepEqual(onDisk().filter((p) => p !== 'EXPORT-MANIFEST.json' && !listed.has(p)), []);
});
