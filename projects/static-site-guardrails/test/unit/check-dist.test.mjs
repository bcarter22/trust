// SPDX-License-Identifier: MIT
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { checkDist, main } from '../../bin/check-dist.mjs';

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const GOOD = here('../../example/good');
const BAD = here('../../example/bad/built-site');
const CLI = here('../../bin/check-dist.mjs');

/** Copy the bad build into a temp folder and add a 301 KB file (generated, never committed). */
function badBuild() {
  const dir = mkdtempSync(join(tmpdir(), 'guardrails-dist-'));
  cpSync(BAD, dir, { recursive: true });
  writeFileSync(join(dir, 'assets', 'huge.js'), Buffer.alloc(301 * 1024, 0x61));
  return { dir, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

test('the good example passes with the defaults', () => {
  const r = checkDist(GOOD);
  assert.deepEqual(r.hits, []);
  assert.equal(r.files, 2);
});

test('the bad build fails once for each kind of problem, with the reason', () => {
  const b = badBuild();
  try {
    const { hits } = checkDist(b.dir);
    assert.deepEqual(hits, [
      { path: 'assets/app.js.map', reason: 'forbidden extension ".map"' },
      { path: 'assets/huge.js', reason: 'too large: 301.0 KB (limit 300.0 KB)' },
      { path: 'originals/', reason: 'forbidden folder "originals"' },
    ]);
  } finally {
    b.cleanup();
  }
});

test('segments match whole folder names, case-insensitively, at any depth', () => {
  const dir = mkdtempSync(join(tmpdir(), 'guardrails-seg-'));
  try {
    mkdirSync(join(dir, 'a', 'Source'), { recursive: true });
    mkdirSync(join(dir, 'resources'));
    mkdirSync(join(dir, '.git'));
    writeFileSync(join(dir, 'a', 'Source', 'x.txt'), 'x');
    writeFileSync(join(dir, 'resources', 'ok.txt'), 'x');
    const paths = checkDist(dir).hits.map((h) => h.path);
    assert.deepEqual(paths, ['.git/', 'a/Source/']);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('extensions: dot optional in config, case-insensitive, and .env variants caught', () => {
  const dir = mkdtempSync(join(tmpdir(), 'guardrails-ext-'));
  try {
    for (const f of ['ART.PSD', 'logo.ai', '.env', '.env.production', 'site.css', 'environment.txt']) writeFileSync(join(dir, f), 'x');
    const hits = checkDist(dir, { forbiddenExtensions: ['psd', '.ai', '.env'] }).hits.map((h) => h.path);
    assert.deepEqual(hits.sort(), ['.env', '.env.production', 'ART.PSD', 'logo.ai']);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('maxBytes is a strict limit: a file exactly at the limit passes', () => {
  const dir = mkdtempSync(join(tmpdir(), 'guardrails-size-'));
  try {
    writeFileSync(join(dir, 'at.txt'), Buffer.alloc(100));
    writeFileSync(join(dir, 'over.txt'), Buffer.alloc(101));
    assert.deepEqual(checkDist(dir, { maxBytes: 100 }).hits.map((h) => h.path), ['over.txt']);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('CLI flags override the config and replace its lists', async () => {
  const b = badBuild();
  try {
    let r = await main([b.dir, '--max-bytes', String(10 * 1024 * 1024), '--forbid-segment', 'nothing', '--forbid-ext', '.psd']);
    assert.equal(r.code, 0, r.lines.join('\n'));
    assert.match(r.lines.at(-1), /all clear/);
    r = await main([b.dir, '--forbid-segment', 'assets']);
    assert.equal(r.code, 1);
    assert.ok(r.lines.some((l) => l.includes('assets/  forbidden folder "assets"')));
    assert.ok(!r.lines.some((l) => l.includes('originals')), 'originals no longer forbidden once the list is replaced');
  } finally {
    b.cleanup();
  }
});

test('a config file sets dist and checkDist options', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'guardrails-cfg-'));
  try {
    mkdirSync(join(dir, 'out'));
    writeFileSync(join(dir, 'out', 'a.txt'), Buffer.alloc(50));
    writeFileSync(join(dir, 'guardrails.config.mjs'), "export default { dist: 'out', checkDist: { maxBytes: 10 } };\n");
    const r = await main(['--config', join(dir, 'guardrails.config.mjs')]);
    assert.equal(r.code, 1);
    assert.match(r.lines[0], /a\.txt {2}too large/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('usage errors exit 2', async () => {
  assert.equal((await main([join(tmpdir(), 'definitely-not-here-guardrails')])).code, 2);
  assert.equal((await main([GOOD, '--max-bytes', 'lots'])).code, 2);
});

test('the CLI prints paths with reasons and a summary, and exits 1 on the bad build', () => {
  const b = badBuild();
  try {
    const r = spawnSync(process.execPath, [CLI, b.dir], { encoding: 'utf8' });
    assert.equal(r.status, 1);
    assert.match(r.stdout, /originals\/ {2}forbidden folder "originals"/);
    assert.match(r.stdout, /4 file\(s\) scanned, 3 problem\(s\)/);
    const ok = spawnSync(process.execPath, [CLI, GOOD], { encoding: 'utf8' });
    assert.equal(ok.status, 0);
    assert.match(ok.stdout, /2 file\(s\) scanned, 0 problem\(s\), all clear/);
  } finally {
    b.cleanup();
  }
});
