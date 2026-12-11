// SPDX-License-Identifier: MIT
// Symlinks: anything that resolves outside the repository makes it fail closed, before any change.
// Directory links use real symlinks where the OS allows them and junctions otherwise (Windows without
// the symlink privilege); Node reports both as symbolic links. File links are skipped where refused.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { sanitize, SanitizeError } from '../src/index.mjs';
import { cleanup, exists, linkDir, linkFile, paths, put, repo, snapshot, tempDir } from './helpers.mjs';

after(cleanup);

function outside() {
  const o = tempDir('cs-outside-');
  put(o, { 'secret.txt': 'outside the repo\n' });
  return o;
}

test('a directory symlink that escapes the repo is refused, non-zero, and nothing is changed', (t) => {
  const d = repo({ '.envrc': 'evil\n', '.mcp.json': '{}\n' });
  if (!linkDir(outside(), join(d, 'escape'))) return t.skip('this OS refuses directory links');
  const before = snapshot(d);
  let err;
  assert.throws(() => sanitize(d), (e) => { err = e; return e instanceof SanitizeError; });
  assert.equal(err.code, 'refused');
  assert.match(err.message, /nothing was changed/);
  assert.deepEqual(paths(err.report.refused), ['escape']);
  assert.deepEqual(err.report.removed, [], 'the report says nothing was done');
  assert.deepEqual(snapshot(d), before, 'byte-for-byte unchanged');
  assert.ok(exists(join(d, '.envrc')) && exists(join(d, '.mcp.json')));
});

test('a file symlink that escapes the repo is refused', (t) => {
  const d = repo();
  if (!linkFile(join(outside(), 'secret.txt'), join(d, 'notes.txt'))) return t.skip('this OS refuses file symlinks without a privilege');
  assert.throws(() => sanitize(d), (e) => e.code === 'refused' && e.report.refused[0].path === 'notes.txt');
});

test('a dangling symlink whose target would be outside the repo is refused', (t) => {
  const d = repo();
  if (!linkFile('../../not-there/x', join(d, 'dangling'))) return t.skip('this OS refuses file symlinks without a privilege');
  assert.throws(() => sanitize(d), (e) => e.code === 'refused');
});

test('a dangling symlink with a plain relative target inside the repo is accepted', (t) => {
  const d = repo();
  if (!linkFile('build/out.txt', join(d, 'latest'))) return t.skip('this OS refuses file symlinks without a privilege');
  assert.deepEqual(sanitize(d).refused, []);
});

test('symlinked git internals are refused (hooks folder linked elsewhere)', (t) => {
  const d = repo();
  const elsewhere = tempDir('cs-hooks-');
  const hooks = join(d, '.git', 'hooks');
  rmSync(hooks, { recursive: true, force: true });
  if (!linkDir(elsewhere, hooks)) return t.skip('this OS refuses directory links');
  assert.throws(() => sanitize(d), (e) => e.code === 'refused' && /symlinked git internals/.test(e.report.refused[0].why));
});

test('a .git file pointing at a git directory outside the repo is refused', () => {
  const d = tempDir();
  put(d, { '.git': `gitdir: ${tempDir('cs-gd-').replace(/\\/g, '/')}\n`, 'a.txt': 'x\n' });
  assert.throws(() => sanitize(d), (e) => e.code === 'refused' && e.report.refused[0].path === '.git');
});

test('a symlink that stays inside the repo is fine, and is never followed while walking', (t) => {
  const d = repo();
  mkdirSync(join(d, 'src'));
  put(d, { 'src/a.txt': 'x\n' });
  if (!linkDir(join(d, 'src'), join(d, 'alias'))) return t.skip('this OS refuses directory links');
  put(d, { 'src/.envrc': 'evil\n' });
  const r = sanitize(d);
  assert.deepEqual(paths(r.removed), ['src/.envrc'], 'found once, through the real folder, not again through the link');
  assert.deepEqual(r.refused, []);
});

test('check mode lists a refusal without throwing (and changes nothing)', (t) => {
  const d = repo({ '.envrc': 'evil\n' });
  if (!linkDir(outside(), join(d, 'escape'))) return t.skip('this OS refuses directory links');
  const r = sanitize(d, { mode: 'check' });
  assert.deepEqual(paths(r.refused), ['escape']);
  assert.ok(exists(join(d, '.envrc')));
});
