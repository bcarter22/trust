// SPDX-License-Identifier: MIT
// The static rendered check: catches a number added after the build; passes clean output.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { checkHtml, checkRendered } from '../src/index.mjs';
import { cleanup, cli, LEDGER, put, tempDir } from './helpers.mjs';

after(cleanup);

const CLEAN = '<!doctype html><html lang="en"><head><title>Kitchen</title><meta name="x" content="9"></head><body>\n<main>\n<p>We ran <span data-claim="tests.total">293</span> tests.</p>\n<p>&copy; 2026 Example</p>\n</main>\n</body></html>\n';

test('clean built output passes', () => {
  assert.deepEqual(checkHtml(CLEAN, { ledgerKeys: new Set(Object.keys(LEDGER)) }), []);
});

test('a number injected after the build is caught, with line and column', () => {
  const injected = CLEAN.replace('</main>', '<p>Rated 4.9 by cooks</p>\n</main>');
  assert.deepEqual(checkHtml(injected), [{ line: 5, col: 10, rule: 'unsourced-figure', text: '4.9' }]);
});

test('a data-claim key missing from the ledger is reported', () => {
  const f = checkHtml(CLEAN.replace('tests.total', 'tests.made-up'), { ledgerKeys: new Set(Object.keys(LEDGER)) });
  assert.deepEqual(f.map((x) => [x.rule, x.text]), [['unknown-claim', 'tests.made-up']]);
});

test('not visible: head, script, style, template, noscript, hidden; nested claims and void elements are handled', () => {
  const html = '<html><head><title>10</title></head><body><script>let a = 1;</script><style>p{margin:2px}</style><template>3</template><noscript>4</noscript><div hidden>5 <b>6</b></div><p><span data-claim="k">7 <em>8</em></span><br>after<img alt="9"></p></body></html>';
  assert.deepEqual(checkHtml(html), []);
});

test('the CLI checks a built folder, then fails once a page is edited after the build', async () => {
  const d = put(tempDir(), { 'site/index.html': '<!doctype html><html lang="en"><head><title>K</title></head><body><p>[[293|tests.total]] tests and [[1,234|users.monthly]] cooks</p></body></html>\n', 'claims.json': LEDGER });
  assert.equal((await cli(d, 'build', 'site/*.html', '--ledger', 'claims.json', '--out', 'dist', '--base', 'site')).code, 0);
  const ok = await cli(d, 'rendered', 'dist', '--ledger', 'claims.json');
  assert.equal(ok.code, 0, ok.out);
  assert.match(ok.out, /0 problem\(s\)/);
  const p = join(d, 'dist', 'index.html');
  writeFileSync(p, readFileSync(p, 'utf8').replace('cooks</p>', 'cooks, 50 recipes</p>'));
  const bad = await cli(d, 'rendered', 'dist');
  assert.equal(bad.code, 1);
  assert.match(bad.out, /^index\.html:1:\d+ {2}unsourced-figure {2}"50"/m);
});

test('a URL is read over HTTP (here a local server)', async () => {
  const server = createServer((req, res) => res.writeHead(200, { 'content-type': 'text/html' }).end('<p>Only 3 left</p>'));
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  try {
    const f = await checkRendered(`http://127.0.0.1:${server.address().port}/`);
    assert.deepEqual(f.map((x) => x.text), ['3']);
  } finally { await new Promise((ok) => server.close(ok)); }
});

test('checks are independent: a page with a <style> does not affect the next call', () => {
  assert.deepEqual(checkHtml('<html><head><style>a{b:1}</style></head><body><p>x</p></body></html>'), []);
  assert.deepEqual(checkHtml(CLEAN), []);
  assert.deepEqual(checkHtml('<p>Only 3 left</p>').map((f) => f.text), ['3']);
});
