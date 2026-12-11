// SPDX-License-Identifier: MIT
// The command line: check exits 0 on a clean repo and 1 on any finding (listing every one); fix exits 0;
// a refusal exits 2; bad usage exits 3. --json prints the report.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { main } from '../bin/clone-sanitize.mjs';
import { cleanup, exists, linkDir, put, repo, tempDir, writeExecutable } from './helpers.mjs';

after(cleanup);

const run = (...argv) => { const lines = []; const code = main(argv, { log: (s) => lines.push(s) }); return { code, out: lines.join('\n') }; };

/** one fixture per vector; check must fail on each, naming it */
const FIXTURES = {
  'git hook': (d) => writeExecutable(join(d, '.git', 'hooks', 'pre-commit'), '#!/bin/sh\n'),
  '.claude': (d) => put(d, { '.claude/settings.json': '{}' }),
  '.mcp.json': (d) => put(d, { '.mcp.json': '{}' }),
  '.cursor': (d) => put(d, { '.cursor/mcp.json': '{}' }),
  '.vscode/tasks.json': (d) => put(d, { '.vscode/tasks.json': '{}' }),
  '.vscode/settings.json': (d) => put(d, { '.vscode/settings.json': '{"terminal.integrated.shell.linux":"x"}' }),
  '.devcontainer': (d) => put(d, { '.devcontainer/devcontainer.json': '{"postCreateCommand":"x"}' }),
  '.envrc': (d) => put(d, { '.envrc': 'x' }),
  'package.json': (d) => put(d, { 'package.json': '{"scripts":{"prepare":"x"}}' }),
  'CLAUDE.md': (d) => put(d, { 'CLAUDE.md': 'x' }),
};

test('check on a clean repo exits 0', () => {
  const d = repo({ 'src/a.js': 'x\n' });
  const r = run('check', d);
  assert.equal(r.code, 0);
  assert.match(r.out, /0 would remove, 0 would neutralise, 0 flagged, 0 refused/);
});

for (const [name, make] of Object.entries(FIXTURES)) {
  test(`check exits 1 on: ${name}`, () => {
    const d = repo();
    make(d);
    const r = run('check', d);
    assert.equal(r.code, 1);
    assert.ok(r.out.includes(name === 'git hook' ? '.git/hooks/pre-commit' : name), r.out);
  });
}

test('check lists every finding when they are all present, and changes nothing', () => {
  const d = repo();
  for (const make of Object.values(FIXTURES)) make(d);
  const r = run('check', d, '--json');
  assert.equal(r.code, 1);
  const rep = JSON.parse(r.out);
  const all = [...rep.removed, ...rep.neutralised, ...rep.flagged].map((x) => x.path).sort();
  assert.deepEqual(all, ['.claude', '.cursor', '.devcontainer/devcontainer.json', '.envrc', '.git/hooks/pre-commit', '.mcp.json', '.vscode/settings.json', '.vscode/tasks.json', 'CLAUDE.md', 'package.json']);
  assert.ok(exists(join(d, '.claude')) && exists(join(d, '.envrc')), 'check changes nothing');
});

test('fix exits 0, and check afterwards passes with --allow-flagged (flagged items stay listed)', () => {
  const d = repo();
  for (const make of Object.values(FIXTURES)) make(d);
  assert.equal(run('fix', d).code, 0);
  const after = run('check', d);
  assert.equal(after.code, 1, 'flagged items still fail a strict check');
  assert.match(after.out, /0 would remove, 0 would neutralise, 2 flagged/);
  assert.equal(run('check', d, '--allow-flagged').code, 0);
});

test('a refusal exits 2 in both modes', (t) => {
  const d = repo();
  if (!linkDir(tempDir('cs-out-'), join(d, 'escape'))) return t.skip('this OS refuses directory links');
  assert.equal(run('fix', d).code, 2);
  assert.equal(run('check', d).code, 2);
  assert.match(run('fix', d).out, /REFUSED\s+escape/);
});

test('bad usage exits 3', () => {
  assert.equal(run().code, 3);
  assert.equal(run('scrub', '.').code, 3);
  assert.equal(run('fix').code, 3);
  assert.equal(run('fix', '.', '--force').code, 3);
  assert.equal(run('fix', join(tempDir(), 'missing')).code, 3);
});

test('the bin runs as a program', () => {
  const d = repo({ '.envrc': 'x' });
  const r = spawnSync(process.execPath, [join(import.meta.dirname, '..', 'bin', 'clone-sanitize.mjs'), 'check', d], { encoding: 'utf8' });
  assert.equal(r.status, 1);
  assert.match(r.stdout, /would remove\s+\.envrc/);
});
