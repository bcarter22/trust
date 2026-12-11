// SPDX-License-Identifier: MIT
// The command line, the shipped examples, and the Astro integration's hooks (driven directly, without Astro).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import claimsLedger from '../examples/astro/claims-integration.mjs';
import { cleanup, cli, LEDGER, put, ROOT, tempDir } from './helpers.mjs';

after(cleanup);

test('usage and input errors exit 2', async () => {
  const d = put(tempDir(), { 'a.md': 'x', 'claims.json': LEDGER, 'bad.json': '{', 'cfg.json': { ignore: 'no' } });
  assert.equal((await cli(d)).code, 2);
  assert.equal((await cli(d, 'check', 'a.md')).code, 2, 'no --ledger');
  assert.equal((await cli(d, 'build', 'a.md', '--ledger', 'claims.json')).code, 2, 'no --out');
  assert.equal((await cli(d, 'check', 'a.md', '--ledger', 'missing.json')).code, 2);
  assert.equal((await cli(d, 'check', 'a.md', '--ledger', 'bad.json')).code, 2);
  assert.equal((await cli(d, 'check', 'nothing/*.md', '--ledger', 'claims.json')).code, 2);
  assert.equal((await cli(d, 'check', 'a.md', '--ledger', 'claims.json', '--config', 'cfg.json')).code, 2);
  assert.equal((await cli(d, 'check', 'a.md', '--ledger', 'claims.json', '--verbose')).code, 2);
  assert.equal((await cli(d, 'check', 'a.md', '--ledger')).code, 2);
});

test('--json prints the problems as data', async () => {
  const d = put(tempDir(), { 'a.md': 'Only 3 left. [[293|tests.total]] [[1,234|users.monthly]]', 'claims.json': LEDGER });
  const r = await cli(d, 'check', 'a.md', '--ledger', 'claims.json', '--json');
  assert.equal(r.code, 1);
  const j = JSON.parse(r.out);
  assert.deepEqual(j.errors.map((e) => [e.file, e.line, e.col, e.rule]), [['a.md', 1, 6, 'figure-outside-marker']]);
});

test('a config file sets ignore patterns and the age warning', async () => {
  const d = put(tempDir(), { 'a.md': 'RFC 9309. [[293|tests.total]] [[1,234|users.monthly]]', 'claims.json': LEDGER, 'claims.config.json': { ignore: ['\\bRFC \\d+'], maxAgeDays: 20 } });
  const r = await cli(d, 'check', 'a.md', '--ledger', 'claims.json', '--config', 'claims.config.json');
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /warning claims\.json:\d+:1 {2}old-entry {2}"users\.monthly" was last sourced 26 days ago/);
});

test('the shipped examples pass (markdown, html, astro), and the markdown one builds', async () => {
  const ex = join(ROOT, 'examples');
  assert.equal((await cli(join(ex, 'markdown'), 'check', 'content/*.md', '--ledger', 'claims.json')).code, 0);
  assert.equal((await cli(join(ex, 'html'), 'check', 'index.html', '--ledger', 'claims.json')).code, 0);
  assert.equal((await cli(join(ex, 'astro'), 'check', 'src/**/*.astro', '--ledger', 'claims.json')).code, 0);
  const out = tempDir();
  const r = await cli(join(ex, 'markdown'), 'build', 'content/*.md', '--ledger', 'claims.json', '--out', out);
  assert.equal(r.code, 0, r.out);
  assert.ok(existsSync(join(out, 'content', 'about.md')) && existsSync(join(out, 'claims.html')));
});

test('the bin runs as a program', () => {
  const d = put(tempDir(), { 'a.md': 'Only 3 left.', 'claims.json': {} });
  const r = spawnSync(process.execPath, [join(ROOT, 'bin', 'claims.mjs'), 'check', 'a.md', '--ledger', 'claims.json'], { cwd: d, encoding: 'utf8' });
  assert.equal(r.status, 1);
  assert.match(r.stdout, /a\.md:1:6 {2}figure-outside-marker/);
});

test('astro integration: strips markers in .astro files, stops the build on problems, checks the output, writes the ledger', async () => {
  const d = put(tempDir(), {
    'src/pages/index.astro': '---\nconst n = 3;\n---\n<p>[[293|tests.total]] tests, [[1,234|users.monthly]] cooks, {n} shelves</p>',
    'claims.json': LEDGER,
  });
  const integration = claimsLedger({ root: d });
  let plugins;
  integration.hooks['astro:config:setup']({ updateConfig: (c) => { plugins = c.vite.plugins; } });
  const out = plugins[0].transform(readFileSync(join(d, 'src/pages/index.astro'), 'utf8'), join(d, 'src/pages/index.astro'));
  assert.match(out.code, /<p><span data-claim="tests\.total">293<\/span> tests, <span data-claim="users\.monthly">1,234<\/span> cooks, \{n\} shelves<\/p>/);
  assert.equal(plugins[0].transform('const x = 1;', 'a.ts'), null, 'other files are left to Vite');

  integration.hooks['astro:build:start']();
  const dist = put(tempDir(), { 'index.html': `<!doctype html><html lang="en"><head><title>K</title></head><body>${out.code.split('---\n').pop().replace('{n}', 'several')}</body></html>` });
  await integration.hooks['astro:build:done']({ dir: pathToFileURL(`${dist}/`) });
  assert.ok(readFileSync(join(dist, 'claims.html'), 'utf8').includes('tests.total'));
  assert.deepEqual(JSON.parse(readFileSync(join(dist, 'claims.json'), 'utf8')).claims.map((c) => c.key), ['tests.total', 'users.monthly']);

  put(dist, { 'late.html': '<p>Only 7 left</p>' });
  await assert.rejects(integration.hooks['astro:build:done']({ dir: pathToFileURL(`${dist}/`) }), /late\.html:1:\d+ {2}unsourced-figure {2}"7"/);

  put(d, { 'src/pages/extra.astro': '<p>12 new recipes</p>' });
  assert.throws(() => integration.hooks['astro:build:start'](), /src\/pages\/extra\.astro:1:4 {2}figure-outside-marker/);
});
