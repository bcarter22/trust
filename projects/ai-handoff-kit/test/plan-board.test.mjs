// SPDX-License-Identifier: MIT
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { cells, main, parsePlan } from '../bin/plan-board.mjs';

for (const k of Object.keys(process.env)) if (/^GIT_/i.test(k)) delete process.env[k];

const fx = (name) => fileURLToPath(new URL(`./fixtures/plans/${name}`, import.meta.url));
const CLI = fileURLToPath(new URL('../bin/plan-board.mjs', import.meta.url));

test('cells: trims, drops the outer pipes, keeps escaped pipes', () => {
  assert.deepEqual(cells('| a | b \\| c |  d|'), ['a', 'b | c', 'd']);
});

test('parsePlan: reads the four columns in any order and ignores extra columns', () => {
  const md = '| status | verify | owner | id | title |\n|:--|---|---|---|--:|\n| done | `npm test` | sam | X1 | First |\n';
  assert.deepEqual(parsePlan(md).rows, [{ id: 'X1', title: 'First', status: 'done', verify: 'npm test' }]);
});

test('good plan: every check passes, rows without a check are not run, exit 0', async () => {
  const { code, lines } = await main([fx('good.md')]);
  assert.equal(code, 0, lines.join('\n'));
  assert.match(lines[0], /^GREEN {2}R1 {2}Show the recipe list/);
  assert.match(lines[1], /^GREEN {2}R2/);
  assert.match(lines[2], /^- {6}R3 .*no verify command/);
  assert.equal(lines.at(-1), 'plan-board: 2 green, 0 red, 1 not run');
});

test('failing row: red with the exit code and the end of its output; done-without-check is red; exit 1', async () => {
  const { code, lines } = await main([fx('failing.md')]);
  const text = lines.join('\n');
  assert.equal(code, 1);
  assert.match(text, /RED {4}R2 {2}Add recipe search {2}\[done\] {2}\(exit 3\)/);
  assert.match(text, /\| search test failed/);
  assert.match(text, /RED {4}R3 .*marked done but has no verify command/);
  assert.equal(lines.at(-1), 'plan-board: 1 green, 2 red, 0 not run');
});

test('malformed table: exit 2 with the line number', async () => {
  const { code, lines } = await main([fx('malformed.md')]);
  assert.equal(code, 2);
  assert.match(lines[0], /malformed plan: line 6: expected 4 cells, found 3/);
});

test('missing table, missing separator, duplicate ids, empty table and missing file all exit 2', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'plan-board-'));
  try {
    const cases = {
      'none.md': ['# no table here\n', /no table with the columns/],
      'nosep.md': ['| id | title | status | verify |\n| R1 | a | done | x |\n', /must be a separator/],
      'dupe.md': ['| id | title | status | verify |\n|---|---|---|---|\n| R1 | a | next | |\n| R1 | b | next | |\n', /duplicate id\(s\): R1/],
      'empty.md': ['| id | title | status | verify |\n|---|---|---|---|\n', /has no rows/],
    };
    for (const [name, [body, re]] of Object.entries(cases)) {
      writeFileSync(join(dir, name), body);
      const r = await main([join(dir, name)]);
      assert.equal(r.code, 2, name);
      assert.match(r.lines[0], re, name);
    }
    assert.equal((await main([join(dir, 'absent.md')])).code, 2);
    assert.equal((await main([fx('good.md'), '--timeout', 'soon'])).code, 2);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('timeout: a hanging check is killed, marked red, and the board finishes quickly', async () => {
  const started = Date.now();
  const { code, lines } = await main([fx('timeout.md'), '--timeout', '700']);
  const took = Date.now() - started;
  assert.equal(code, 1);
  assert.match(lines.join('\n'), /RED {4}R2 {2}Sync recipes \(hangs\) {2}\[in progress\] {2}\(timed out after 700 ms\)/);
  assert.ok(took < 10_000, `took ${took} ms; the hanging process was not killed`);
});

test('--json prints the board as data', async () => {
  const { code, lines } = await main([fx('failing.md'), '--json']);
  const board = JSON.parse(lines.join('\n'));
  assert.equal(code, 1);
  assert.deepEqual(board.summary, { green: 1, red: 2, notRun: 0 });
  assert.deepEqual(board.results.map((r) => [r.id, r.result]), [['R1', 'green'], ['R2', 'red'], ['R3', 'red']]);
});

test('checks run in the plan file folder, without GIT_* variables', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'plan-board-cwd-'));
  try {
    writeFileSync(join(dir, 'marker.txt'), 'here');
    writeFileSync(join(dir, 'check.mjs'), "import { existsSync } from 'node:fs';\n" +
      "const leaked = Object.keys(process.env).filter((k) => /^GIT_/i.test(k));\n" +
      "process.exit(existsSync('marker.txt') && leaked.length === 0 ? 0 : 1);\n");
    writeFileSync(join(dir, 'PLAN.md'), '| id | title | status | verify |\n|---|---|---|---|\n| C1 | cwd and env | done | `node check.mjs` |\n');
    const r = spawnSync(process.execPath, [CLI, join(dir, 'PLAN.md')], {
      encoding: 'utf8',
      env: { ...process.env, GIT_DIR: join(dir, 'not-a-repo'), GIT_INDEX_FILE: join(dir, 'nope') },
    });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.match(r.stdout, /GREEN {2}C1/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
