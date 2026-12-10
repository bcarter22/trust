// SPDX-License-Identifier: MIT
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { parseAllowlist, planExport, refusalFor, resolveDest, runExport, MANIFEST } from '../export.mjs';
import { globToRegExp } from '../lib.mjs';

function setup(files) {
  const base = mkdtempSync(join(tmpdir(), 'trust-export-'));
  const src = join(base, 'my-src');
  const root = join(base, 'repo');
  mkdirSync(join(root, 'projects'), { recursive: true });
  for (const [p, content] of Object.entries(files)) {
    const abs = join(src, p);
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, content);
  }
  const allowFile = (text) => {
    const f = join(base, 'allow.txt');
    writeFileSync(f, text);
    return f;
  };
  return { base, src, root, allowFile, cleanup: () => rmSync(base, { recursive: true, force: true }) };
}

const quiet = () => {
  const lines = [];
  return { out: (l) => lines.push(l), lines };
};

test('globToRegExp: *, ** and ? behave like path globs', () => {
  assert.ok(globToRegExp('src/*.js').test('src/a.js'));
  assert.ok(!globToRegExp('src/*.js').test('src/x/a.js'));
  assert.ok(globToRegExp('src/**/*.js').test('src/a.js'));
  assert.ok(globToRegExp('src/**/*.js').test('src/x/y/a.js'));
  assert.ok(globToRegExp('**').test('any/where/at/all.txt'));
  assert.ok(globToRegExp('a?.md').test('ab.md'));
  assert.ok(!globToRegExp('a?.md').test('a/.md'));
  assert.ok(!globToRegExp('a.md').test('aXmd'), 'dots are literal');
});

test('parseAllowlist: comments and blanks ignored; exact paths and globs split', () => {
  const a = parseAllowlist('# note\n\nREADME.md\n./src/**/*.js\r\n');
  assert.deepEqual([...a.exact], ['README.md']);
  assert.equal(a.globs.length, 1);
  assert.equal(a.globs[0].glob, 'src/**/*.js');
});

test('refusalFor: refuses secret-shaped names and .git folders, allows normal files', () => {
  for (const p of ['.env', '.env.local', 'cfg/.ENV.production', 'a/server.pem', 'k.key', 'x.p12', 'up.jks',
    'keystore.properties', 'db/my-credentials.json', 'CLIENT_SECRET.txt', 'data.db', 'x.sqlite', 'm.eml',
    '.git/config', 'sub/.git/HEAD']) {
    assert.ok(refusalFor(p), `should refuse ${p}`);
  }
  for (const p of ['README.md', 'src/keys.js', 'src/env.ts', 'docs/git.md']) {
    assert.equal(refusalFor(p), null, `should allow ${p}`);
  }
});

test('deny by default: only allowlisted files are planned', () => {
  const s = setup({ 'README.md': '# hi\n', 'src/a.js': 'a', 'src/b.js': 'b', 'notes/private.md': 'no' });
  try {
    const plan = planExport(s.src, 'README.md\nsrc/*.js\n');
    assert.deepEqual(plan.files.map((f) => f.path), ['README.md', 'src/a.js', 'src/b.js']);
    assert.deepEqual(plan.refusals, []);
  } finally {
    s.cleanup();
  }
});

test('refusals win over the allowlist, and a refusal writes nothing and exits 1', () => {
  const s = setup({ 'README.md': 'ok\n', '.env': 'X=1\n', 'cert.pem': 'not a key\n' });
  try {
    const q = quiet();
    const code = runExport({ src: s.src, allow: s.allowFile('**\n'), dest: 'projects/demo', root: s.root, out: q.out });
    assert.equal(code, 1);
    assert.ok(!existsSync(join(s.root, 'projects', 'demo')), 'nothing written');
    const text = q.lines.join('\n');
    assert.match(text, /REFUSED 2/);
    assert.match(text, /\.env {2}\(\.env file\)/);
    assert.match(text, /cert\.pem/);
  } finally {
    s.cleanup();
  }
});

test('files over 1 MB are refused even when allowlisted', () => {
  const s = setup({ 'big.txt': 'a'.repeat(1024 * 1024 + 1) });
  try {
    const plan = planExport(s.src, 'big.txt\n');
    assert.equal(plan.files.length, 0);
    assert.match(plan.refusals[0].why, /over 1 MB/);
  } finally {
    s.cleanup();
  }
});

test('binary files need an exact-path allowlist entry', () => {
  const bin = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0x01, 0x02]);
  const s = setup({ 'img/logo.png': bin });
  try {
    const viaGlob = planExport(s.src, 'img/*.png\n');
    assert.equal(viaGlob.refusals.length, 1);
    assert.match(viaGlob.refusals[0].why, /binary/);
    const exact = planExport(s.src, 'img/logo.png\n');
    assert.equal(exact.refusals.length, 0);
    assert.deepEqual(exact.files.map((f) => f.path), ['img/logo.png']);
  } finally {
    s.cleanup();
  }
});

test('a real export copies files and writes a manifest with basename, bytes and sha256', () => {
  const s = setup({ 'README.md': '# Demo\n', 'src/index.js': 'export const x = 1;\n' });
  try {
    const q = quiet();
    const code = runExport({ src: s.src, allow: s.allowFile('README.md\nsrc/**\n'), dest: 'projects/demo', root: s.root, out: q.out });
    assert.equal(code, 0, q.lines.join('\n'));
    const dest = join(s.root, 'projects', 'demo');
    assert.equal(readFileSync(join(dest, 'src', 'index.js'), 'utf8'), 'export const x = 1;\n');
    const m = JSON.parse(readFileSync(join(dest, MANIFEST), 'utf8'));
    assert.equal(m.source, 'my-src', 'source is the basename only');
    assert.ok(!JSON.stringify(m).includes(s.base), 'no full local path in the manifest');
    const entry = m.files.find((f) => f.path === 'src/index.js');
    assert.equal(entry.bytes, 20);
    assert.equal(entry.sha256, createHash('sha256').update('export const x = 1;\n').digest('hex'));
    assert.match(q.lines.join('\n'), /src\/index\.js/, 'file list printed');
  } finally {
    s.cleanup();
  }
});

test('--dry-run prints the list and writes nothing', () => {
  const s = setup({ 'README.md': 'x' });
  try {
    const q = quiet();
    const code = runExport({ src: s.src, allow: s.allowFile('README.md\n'), dest: 'projects/demo', dryRun: true, root: s.root, out: q.out });
    assert.equal(code, 0);
    assert.deepEqual(readdirSync(join(s.root, 'projects')), []);
    assert.match(q.lines.join('\n'), /dry run/);
  } finally {
    s.cleanup();
  }
});

test('dest must be projects/<name> inside the repo, and must be empty', () => {
  const s = setup({ 'README.md': 'x' });
  try {
    assert.throws(() => resolveDest('tools/x', s.root));
    assert.throws(() => resolveDest('projects/a/b', s.root));
    assert.throws(() => resolveDest('projects/../../escape', s.root));
    assert.throws(() => resolveDest('projects', s.root));
    assert.ok(resolveDest('projects/ok', s.root).endsWith('ok'));

    mkdirSync(join(s.root, 'projects', 'full'));
    writeFileSync(join(s.root, 'projects', 'full', 'x'), 'x');
    const q = quiet();
    assert.equal(runExport({ src: s.src, allow: s.allowFile('README.md\n'), dest: 'projects/full', root: s.root, out: q.out }), 2);
  } finally {
    s.cleanup();
  }
});

test('missing arguments print usage and exit 2', () => {
  const q = quiet();
  assert.equal(runExport({ out: q.out }), 2);
  assert.match(q.lines[0], /usage/);
});
