// SPDX-License-Identifier: MIT
// Config loading, the local server and the pure third-party decision.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULTS, loadConfig, mergeConfig } from '../../lib/config.mjs';
import { resolveFile, serve } from '../../lib/serve.mjs';
import { isThirdParty, originOf } from '../../lib/checks.mjs';

const GOOD = fileURLToPath(new URL('../../example/good', import.meta.url));

test('defaults match the documented values', () => {
  assert.deepEqual(DEFAULTS.checkDist.forbiddenSegments, ['source', 'originals', '.git']);
  assert.deepEqual(DEFAULTS.checkDist.forbiddenExtensions, ['.psd', '.ai', '.sketch', '.fig', '.map', '.env', '.pem', '.key']);
  assert.equal(DEFAULTS.checkDist.maxBytes, 300 * 1024);
  assert.deepEqual(DEFAULTS.allow, []);
  assert.deepEqual(DEFAULTS.axeTags, ['wcag2a', 'wcag2aa']);
});

test('mergeConfig keeps defaults for anything left out and resolves dist', () => {
  const c = mergeConfig({ checkDist: { maxBytes: 5 }, lighthouse: { thresholds: { seo: 0.5 } }, dist: 'out' }, resolve('/site'));
  assert.equal(c.checkDist.maxBytes, 5);
  assert.deepEqual(c.checkDist.forbiddenSegments, ['source', 'originals', '.git']);
  assert.equal(c.lighthouse.thresholds.seo, 0.5);
  assert.equal(c.lighthouse.thresholds.accessibility, 1);
  assert.equal(c.lighthouse.port, 4173);
  assert.equal(c.dist, resolve('/site', 'out'));
  assert.notEqual(c.checkDist, DEFAULTS.checkDist, 'defaults are never mutated');
});

test('loadConfig reads a file and resolves dist next to it; a named missing file is an error', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'guardrails-load-'));
  try {
    writeFileSync(join(dir, 'g.config.mjs'), "export default { pages: ['/a'], dist: 'public' };\n");
    const c = await loadConfig(join(dir, 'g.config.mjs'));
    assert.deepEqual(c.pages, ['/a']);
    assert.equal(c.dist, join(dir, 'public'));
    await assert.rejects(loadConfig(join(dir, 'missing.mjs')), /not found/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('resolveFile maps / to index.html and refuses to leave the folder', () => {
  const root = resolve('/srv/site');
  assert.equal(resolveFile(root, '/'), join(root, 'index.html'));
  assert.equal(resolveFile(root, '/a/b.css?v=1#x'), join(root, 'a', 'b.css'));
  assert.equal(resolveFile(root, '/../secret.txt'), null);
  assert.equal(resolveFile(root, '/%2e%2e/%2e%2e/etc/passwd'), null);
  assert.equal(resolveFile(root, '/a%00b'), null);
  assert.equal(resolveFile(root, '/%E0%A4%A'), null);
});

test('serve answers on 127.0.0.1 with the right type, and 404s outside the folder', async () => {
  const server = await serve(GOOD, 0);
  const { port } = server.address();
  try {
    const ok = await fetch(`http://127.0.0.1:${port}/about.html`);
    assert.equal(ok.status, 200);
    assert.match(ok.headers.get('content-type'), /text\/html/);
    const root = await fetch(`http://127.0.0.1:${port}/`);
    assert.match(await root.text(), /Example home/);
    assert.equal((await fetch(`http://127.0.0.1:${port}/nope.html`)).status, 404);
    assert.equal((await fetch(`http://127.0.0.1:${port}/%2e%2e/%2e%2e/package.json`)).status, 404);
  } finally {
    await new Promise((ok) => server.close(ok));
  }
});

test('isThirdParty: same origin and local schemes pass; another port or host fails unless allowed', () => {
  const base = 'http://127.0.0.1:4410/';
  assert.equal(isThirdParty('http://127.0.0.1:4410/x.js', base), false);
  assert.equal(isThirdParty('data:image/png;base64,AAAA', base), false);
  assert.equal(isThirdParty('blob:http://127.0.0.1:4410/123', base), false);
  assert.equal(isThirdParty('http://127.0.0.1:4412/tracker.js', base), true, 'different port = different origin');
  assert.equal(isThirdParty('https://127.0.0.1:4410/x.js', base), true, 'different scheme = different origin');
  assert.equal(isThirdParty('http://localhost:4410/x.js', base), true, 'different host name = different origin');
  assert.equal(isThirdParty('http://127.0.0.1:4412/t.js', base, ['http://127.0.0.1:4412/anything']), false);
  assert.equal(originOf('about:blank'), null);
});
