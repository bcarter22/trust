// SPDX-License-Identifier: MIT
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { main } from '../bin/olk.mjs';

// Inside a git hook, GIT_DIR and friends point at the real repo; clear them so the temp repo is used.
for (const k of Object.keys(process.env)) if (/^GIT_/i.test(k)) delete process.env[k];

function tmp() {
  const dir = mkdtempSync(join(tmpdir(), 'olk-'));
  return { dir, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

test('keygen refuses inside a git working tree without --force, and allows it with --force', async () => {
  const t = tmp();
  try {
    const repo = join(t.dir, 'repo');
    mkdirSync(join(repo, 'keys'), { recursive: true });
    assert.equal(spawnSync('git', ['init', '-q', repo]).status, 0);
    const path = join(repo, 'keys', 'private.key');
    const refused = await main(['keygen', '--out', path]);
    assert.equal(refused.code, 3);
    assert.match(refused.err.join('\n'), /inside a git working tree/);
    assert.ok(!existsSync(path), 'nothing written');
    const forced = await main(['keygen', '--out', path, '--force']);
    assert.equal(forced.code, 0, forced.err.join('\n'));
    assert.ok(existsSync(path));
  } finally {
    t.cleanup();
  }
});

test('keygen outside a repo: public key on stdout, private key in the file, warning, no overwrite', async () => {
  const t = tmp();
  try {
    const path = join(t.dir, 'private.key');
    const r = await main(['keygen', '--out', path]);
    assert.equal(r.code, 0, r.err.join('\n'));
    assert.match(r.out[0], /^[0-9a-f]{64}$/);
    assert.match(r.err.join('\n'), /never commit this file/);
    const text = readFileSync(path, 'utf8');
    assert.match(text, /NEVER COMMIT THIS FILE/);
    assert.ok(!text.includes(r.out[0]), 'the public key is not the file content');
    if (process.platform !== 'win32') assert.equal(statSync(path).mode & 0o777, 0o600);
    assert.equal((await main(['keygen', '--out', path])).code, 3, 'refuses to overwrite');
  } finally {
    t.cleanup();
  }
});

test('mint and verify through the CLI', async () => {
  const t = tmp();
  try {
    const path = join(t.dir, 'private.key');
    const pub = (await main(['keygen', '--out', path])).out[0];
    const m = await main(['mint', '--private', path, '--product', 'recipe-box', '--id', 'CLI-1', '--features', 'sync, export', '--issued', '2026-05-01', '--expires', '2026-12-31']);
    assert.equal(m.code, 0, m.err.join('\n'));
    const key = m.out[0];
    const ok = await main(['verify', key, '--public', pub, '--product', 'recipe-box', '--now', '2026-06-01']);
    assert.equal(ok.code, 0);
    assert.deepEqual(JSON.parse(ok.out[0]).payload.features, ['export', 'sync']);
    const late = await main(['verify', key, '--public', pub, '--now', '2027-01-01']);
    assert.equal(late.code, 1);
    assert.equal(JSON.parse(late.out[0]).reason, 'expired');
  } finally {
    t.cleanup();
  }
});

test('usage errors exit 2', async () => {
  assert.equal((await main([])).code, 2);
  assert.equal((await main(['keygen'])).code, 2);
  assert.equal((await main(['mint', '--product', 'x'])).code, 2);
  assert.equal((await main(['verify', 'ABCDE', '--public', 'zz'])).code, 2);
  assert.equal((await main(['keygen', '--bogus'])).code, 2);
});

test('the CLI runs as a script', () => {
  const r = spawnSync(process.execPath, [new URL('../bin/olk.mjs', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')], { encoding: 'utf8' });
  assert.equal(r.status, 2);
  assert.match(r.stderr, /usage: olk/);
});
