// SPDX-License-Identifier: MIT
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkForbidden, defaultDenylistPath, formatReport, hitLines, parseDenylist } from '../check-forbidden.mjs';

// These tests create throwaway git repos. Inside a git hook, GIT_DIR / GIT_INDEX_FILE / ... point
// at the real repo, and every git command here would act on it instead. Drop them first.
for (const k of Object.keys(process.env)) if (/^GIT_/i.test(k)) delete process.env[k];

// Made-up terms only. The real list lives outside the repo.
const DENY = '# comment\n\nZorblax\nQuux Industries\nacct_9ZZ*\n';

const git = (cwd, ...args) => {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout;
};

function repo(files) {
  const base = mkdtempSync(join(tmpdir(), 'trust-forbid-'));
  const root = join(base, 'repo');
  mkdirSync(root);
  git(root, 'init', '-q');
  for (const [p, c] of Object.entries(files)) {
    mkdirSync(dirname(join(root, p)), { recursive: true });
    writeFileSync(join(root, p), c);
  }
  const list = join(base, 'denylist.txt');
  writeFileSync(list, DENY);
  return { base, root, list, cleanup: () => rmSync(base, { recursive: true, force: true }) };
}

test('parseDenylist: whole word, case-insensitive, * makes a prefix', () => {
  const pats = parseDenylist(DENY);
  assert.equal(pats.length, 3);
  const any = (s) => pats.some((re) => re.test(s));
  assert.ok(any('we met zorblax today'));
  assert.ok(any('ZORBLAX.'));
  assert.ok(!any('zorblaxes'), 'not a whole word');
  assert.ok(!any('xzorblax'), 'not a whole word');
  assert.ok(any('for quux industries,'));
  assert.ok(any('id acct_9ZZabc123'), 'prefix term matches a longer id');
  assert.ok(!any('xacct_9ZZabc'), 'prefix still needs a word start');
});

test('hitLines returns 1-based line numbers', () => {
  assert.deepEqual(hitLines('a\nzorblax\nb\r\nZorblax!\n', parseDenylist('Zorblax')), [2, 4]);
});

test('staged and tracked files are scanned; output is path:line only', () => {
  const r = repo({ 'clean.md': 'nothing here\n', 'notes/a.md': 'line one\nmet Zorblax\n' });
  try {
    git(r.root, 'add', 'clean.md');
    git(r.root, '-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qm', 'c');
    git(r.root, 'add', 'notes/a.md'); // staged, not committed
    const res = checkForbidden({ cwd: r.root, env: { TRUST_DENYLIST: r.list } });
    assert.equal(res.status, 'hits');
    assert.deepEqual(res.hits, ['notes/a.md:2']);
    assert.equal(res.files, 2);
  } finally {
    r.cleanup();
  }
});

test('untracked files are not scanned; the staged copy is what counts', () => {
  const r = repo({ 'a.md': 'clean\n', 'untracked.md': 'Zorblax\n' });
  try {
    git(r.root, 'add', 'a.md');
    writeFileSync(join(r.root, 'a.md'), 'Zorblax in the working tree only\n');
    const res = checkForbidden({ cwd: r.root, env: { TRUST_DENYLIST: r.list } });
    assert.equal(res.status, 'ok');
  } finally {
    r.cleanup();
  }
});

test('file names are checked too', () => {
  const r = repo({ 'docs/zorblax-plan.md': 'clean\n' });
  try {
    git(r.root, 'add', '.');
    const res = checkForbidden({ cwd: r.root, env: { TRUST_DENYLIST: r.list } });
    assert.deepEqual(res.hits, ['docs/zorblax-plan.md:name']);
  } finally {
    r.cleanup();
  }
});

test('missing denylist: fails locally, skips in CI', () => {
  const r = repo({});
  try {
    const gone = join(r.base, 'nope.txt');
    assert.equal(checkForbidden({ cwd: r.root, env: { TRUST_DENYLIST: gone } }).status, 'missing');
    assert.equal(checkForbidden({ cwd: r.root, env: { TRUST_DENYLIST: gone, CI: 'true' } }).status, 'skipped');
    assert.equal(checkForbidden({ cwd: r.root, env: { TRUST_DENYLIST: gone, GITHUB_ACTIONS: 'true' } }).status, 'skipped');
  } finally {
    r.cleanup();
  }
});

test('an empty denylist fails rather than passing silently', () => {
  const r = repo({});
  try {
    writeFileSync(r.list, '# only comments\n\n');
    assert.equal(checkForbidden({ cwd: r.root, env: { TRUST_DENYLIST: r.list } }).status, 'empty');
  } finally {
    r.cleanup();
  }
});

test('default denylist path is outside the repo, under USERPROFILE/.trust', () => {
  const p = defaultDenylistPath({ USERPROFILE: join('X:', 'home') });
  assert.equal(p, join('X:', 'home', '.trust', 'denylist.txt'));
  const repoRoot = fileURLToPath(new URL('../..', import.meta.url));
  assert.ok(!defaultDenylistPath().startsWith(repoRoot));
});

test('the report never prints the matched term, and sets the exit code', () => {
  const r = repo({ 'a.md': 'x\nZorblax here\nQuux Industries too\n' });
  try {
    git(r.root, 'add', '.');
    const rep = formatReport(checkForbidden({ cwd: r.root, env: { TRUST_DENYLIST: r.list } }));
    const text = rep.lines.join('\n');
    assert.equal(rep.code, 1);
    assert.match(text, /a\.md:2/);
    assert.match(text, /a\.md:3/);
    assert.ok(!/zorblax|quux/i.test(text));
    assert.equal(formatReport({ status: 'skipped', hits: [] }).code, 0);
    assert.match(formatReport({ status: 'skipped', hits: [] }).lines[0], /WARNING/);
    assert.equal(formatReport({ status: 'missing', hits: [] }).code, 1);
    assert.equal(formatReport({ status: 'ok', hits: [], files: 3 }).code, 0);
  } finally {
    r.cleanup();
  }
});
