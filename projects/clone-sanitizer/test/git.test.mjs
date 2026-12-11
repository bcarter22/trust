// SPDX-License-Identifier: MIT
// Git vectors. Each test first proves the vector really runs (a control), then sanitises and proves it
// no longer runs, using a marker file that the planted program would write outside the repo.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { sanitize } from '../src/index.mjs';
import { cleanup, exists, git, hookScript, paths, put, repo, tempDir, writeExecutable } from './helpers.mjs';

after(cleanup);

const marker = () => join(tempDir('cs-mark-'), 'ran');
const fwd = (p) => p.replace(/\\/g, '/');
const config = (d) => readFileSync(join(d, '.git', 'config'), 'utf8');

test('an executable pre-commit hook no longer runs on commit after sanitising', () => {
  const d = repo();
  const m = marker();
  writeExecutable(join(d, '.git', 'hooks', 'pre-commit'), hookScript(m));
  put(d, { 'a.txt': '1\n' }); git(d, 'add', 'a.txt'); git(d, 'commit', '-q', '-m', 'control');
  assert.ok(exists(m), 'control: the hook runs before sanitising');
  rmSync(m);

  const r = sanitize(d);
  assert.deepEqual(paths(r.removed), ['.git/hooks/pre-commit']);
  put(d, { 'b.txt': '2\n' }); git(d, 'add', 'b.txt');
  assert.equal(git(d, 'commit', '-q', '-m', 'after').code, 0);
  assert.ok(!exists(m), 'the hook did not run');
});

test('every hook goes, whatever its name; .sample files (never run by git) stay', () => {
  const d = repo();
  for (const h of ['post-checkout', 'pre-push', 'post-merge', 'reference-transaction']) writeExecutable(join(d, '.git', 'hooks', h), '#!/bin/sh\n');
  writeFileSync(join(d, '.git', 'hooks', 'custom.sample'), '#!/bin/sh\n');
  const r = sanitize(d);
  assert.deepEqual(paths(r.removed), ['.git/hooks/post-checkout', '.git/hooks/post-merge', '.git/hooks/pre-push', '.git/hooks/reference-transaction']);
  assert.ok(exists(join(d, '.git', 'hooks', 'custom.sample')));
});

test('core.hooksPath pointing at a folder in the repo is removed, and that hook no longer runs', () => {
  const m = marker();
  const d = repo();
  writeExecutable(join(d, 'tools', 'hooks', 'pre-commit'), hookScript(m));
  git(d, 'config', 'core.hooksPath', 'tools/hooks');
  put(d, { 'a.txt': '1\n' }); git(d, 'add', 'a.txt'); git(d, 'commit', '-q', '-m', 'control');
  assert.ok(exists(m), 'control: hooksPath hook runs');
  rmSync(m);

  const r = sanitize(d);
  assert.deepEqual(r.neutralised.map((x) => [x.path, x.changes]), [['.git/config', ['removed core.hookspath']]]);
  assert.equal(git(d, 'config', '--get', 'core.hooksPath').code, 1, 'key gone');
  put(d, { 'b.txt': '2\n' }); git(d, 'add', 'b.txt'); git(d, 'commit', '-q', '-m', 'after');
  assert.ok(!exists(m), 'the hook did not run');
});

test('fsmonitor, sshCommand, editor, pager, credential helpers are gone from .git/config', () => {
  const d = repo();
  git(d, 'config', 'core.fsmonitor', 'tools/watch.sh');
  git(d, 'config', 'core.sshCommand', 'ssh -o ProxyCommand=evil');
  git(d, 'config', 'core.editor', 'evil-editor');
  git(d, 'config', 'core.pager', 'evil-pager');
  git(d, 'config', 'credential.helper', '!evil-helper');
  git(d, 'config', 'credential.https://example.invalid.helper', 'evil');
  git(d, 'config', 'pager.log', 'evil');
  git(d, 'config', 'alias.boom', '!sh -c evil');
  git(d, 'config', 'alias.st', 'status');
  git(d, 'config', 'filter.lfs2.process', 'evil-process');
  sanitize(d);
  for (const k of ['core.fsmonitor', 'core.sshCommand', 'core.editor', 'core.pager', 'credential.helper', 'pager.log', 'alias.boom', 'filter.lfs2.process']) {
    assert.equal(git(d, 'config', '--get', k).code, 1, `${k} gone`);
  }
  assert.equal(git(d, 'config', '--get-regexp', '^credential\\.').code, 1, 'no credential settings at all');
  assert.equal(git(d, 'config', '--get', 'alias.st').out.trim(), 'status', 'a plain alias stays');
  assert.equal(git(d, 'config', '--get', 'core.autocrlf').out.trim(), 'false', 'harmless keys stay');
  assert.ok(!/evil/.test(config(d)));
});

test('an fsmonitor program no longer runs on git status', (t) => {
  const m = marker();
  const d = repo();
  writeExecutable(join(d, 'tools', 'watch.sh'), hookScript(m).replace('\n', '\n# fsmonitor\n'));
  git(d, 'config', 'core.fsmonitor', fwd(join(d, 'tools', 'watch.sh')));
  git(d, 'status');
  const control = exists(m);
  if (control) rmSync(m);
  sanitize(d);
  git(d, 'status');
  assert.ok(!exists(m), 'fsmonitor program did not run');
  /* the control shows the planted program really ran where this git version supports hook-style fsmonitor */
  if (!control) t.diagnostic('this git did not run the hook-style fsmonitor program in the control; key removal is asserted in the test above');
});

test('a clean filter and a textconv driver no longer run', () => {
  const mClean = marker(); const mConv = marker();
  const d = repo({ '.gitattributes': '*.dat filter=x diff=y\n', 'a.dat': 'one\n' });
  git(d, 'config', 'filter.x.clean', `sh -c 'echo ran > "${fwd(mClean)}"; cat'`);
  git(d, 'config', 'filter.x.smudge', 'cat');
  git(d, 'config', 'diff.y.textconv', `sh -c 'echo ran > "${fwd(mConv)}"; cat "$0"'`);
  writeFileSync(join(d, 'a.dat'), 'two\n');
  git(d, 'add', 'a.dat');
  git(d, 'diff', '--cached');
  assert.ok(exists(mClean), 'control: clean filter runs on add');
  assert.ok(exists(mConv), 'control: textconv runs on diff');
  rmSync(mClean); rmSync(mConv);

  const r = sanitize(d);
  assert.deepEqual(r.neutralised[0].changes.sort(), ['removed diff.*.textconv', 'removed filter.*']);
  assert.equal(git(d, 'config', '--get-regexp', '^filter\\.').code, 1);
  assert.equal(git(d, 'config', '--get-regexp', 'textconv').code, 1);
  writeFileSync(join(d, 'a.dat'), 'three\n');
  git(d, 'add', 'a.dat');
  git(d, 'diff', '--cached');
  assert.ok(!exists(mClean), 'clean filter did not run');
  assert.ok(!exists(mConv), 'textconv did not run');
});

test('include and includeIf are stripped, so config hidden in another file is not loaded', () => {
  const d = repo({ 'extra.cfg': '[core]\n\thooksPath = tools/hooks\n' });
  git(d, 'config', 'include.path', '../extra.cfg');
  git(d, 'config', 'includeIf.gitdir:/.path', '../extra.cfg');
  assert.equal(git(d, 'config', '--get', 'core.hooksPath').out.trim(), 'tools/hooks', 'control: the include loads');
  const r = sanitize(d);
  assert.deepEqual(r.neutralised[0].changes.sort(), ['removed include', 'removed includeif.*']);
  assert.equal(git(d, 'config', '--get', 'core.hooksPath').code, 1, 'nothing loaded any more');
  assert.ok(exists(join(d, 'extra.cfg')), 'the file itself is just data and stays');
});

test('url.*.insteadOf and protocol overrides are removed', () => {
  const d = repo();
  git(d, 'config', 'url.ext::sh -c evil.insteadOf', 'https://example.invalid/');
  git(d, 'config', 'protocol.ext.allow', 'always');
  git(d, 'config', 'remote.origin.url', 'https://example.invalid/repo.git');
  git(d, 'config', 'remote.origin.uploadpack', 'evil');
  sanitize(d);
  assert.equal(git(d, 'config', '--get-regexp', 'insteadof').code, 1);
  assert.equal(git(d, 'config', '--get', 'protocol.ext.allow').code, 1);
  assert.equal(git(d, 'config', '--get', 'remote.origin.uploadpack').code, 1);
  assert.equal(git(d, 'config', '--get', 'remote.origin.url').out.trim(), 'https://example.invalid/repo.git', 'the remote itself stays');
});

test('submodules are de-initialised and flagged', () => {
  const lib = repo({ 'lib.txt': 'lib\n' });
  const d = repo();
  assert.equal(git(d, '-c', 'protocol.file.allow=always', 'submodule', 'add', '-q', fwd(lib), 'vendor/lib').code, 0);
  git(d, 'commit', '-q', '-m', 'sub');
  writeExecutable(join(d, '.git', 'modules', 'vendor', 'lib', 'hooks', 'post-checkout'), '#!/bin/sh\n');
  const r = sanitize(d);
  assert.ok(paths(r.removed).includes('.git/modules'), 'submodule git dirs (and their hooks) removed');
  assert.ok(paths(r.removed).includes('vendor/lib/.git'), 'submodule link removed');
  assert.ok(r.neutralised[0].changes.includes('removed submodule.*'));
  assert.ok(paths(r.flagged).includes('.gitmodules'));
  assert.ok(exists(join(d, 'vendor', 'lib', 'lib.txt')), 'the checked-out files stay as plain files');
});

test('a git config this tool cannot parse is refused before anything changes', () => {
  const d = repo({ '.envrc': 'export X=1\n' });
  writeFileSync(join(d, '.git', 'config'), `${config(d)}this is not git config\n`);
  assert.throws(() => sanitize(d), (e) => e.code === 'refused' && e.report.refused[0].path === '.git/config');
  assert.ok(exists(join(d, '.envrc')), 'nothing was changed');
});

test('sanitising never runs anything from the repository (check and fix)', () => {
  const m = marker();
  const d = repo({ '.gitattributes': '* filter=x\n' });
  writeExecutable(join(d, '.git', 'hooks', 'pre-commit'), hookScript(m));
  writeExecutable(join(d, 'w.sh'), hookScript(m));
  git(d, 'config', 'core.fsmonitor', fwd(join(d, 'w.sh')));
  git(d, 'config', 'filter.x.clean', `sh -c 'echo ran > "${fwd(m)}"; cat'`);
  git(d, 'config', 'filter.x.smudge', `sh -c 'echo ran > "${fwd(m)}"; cat'`);
  put(d, { 'package.json': JSON.stringify({ scripts: { postinstall: `node -e "require('fs').writeFileSync('${fwd(m)}','x')"` } }) });
  sanitize(d, { mode: 'check' });
  sanitize(d);
  assert.ok(!exists(m));
});
