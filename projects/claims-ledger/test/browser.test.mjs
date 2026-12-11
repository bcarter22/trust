// SPDX-License-Identifier: MIT
// Browser mode (Playwright, Chromium): finds a number that JavaScript writes after load, which the static
// check can't see. Pages are served from 127.0.0.1; any request to another origin is blocked and counted,
// so the test never reaches the internet.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { checkRendered } from '../src/index.mjs';
import { checkBrowser } from '../src/browser.mjs';
import { cleanup, put, tempDir } from './helpers.mjs';

after(cleanup);

test('browser mode catches a script-written number the static check misses, with zero outside requests', async () => {
  const d = put(tempDir(), {
    'index.html': '<!doctype html><html lang="en"><head><title>K</title></head><body><p>We ran <span data-claim="tests.total">293</span> tests.</p></body></html>',
    'stock.html': '<!doctype html><html lang="en"><head><title>K</title><script src="stock.js" defer></script></head><body><p id="stock">Loading</p></body></html>',
    'stock.js': "document.getElementById('stock').textContent = 'Only 42 left';\n",
  });
  assert.deepEqual(await checkRendered(d), [], 'static mode sees no figure: the number only exists after the script runs');

  const r = await checkBrowser(d, { ledgerKeys: new Set(['tests.total']) });
  assert.deepEqual(r.findings, [{ file: 'stock.html', where: 'p#stock', rule: 'unsourced-figure', text: '42' }]);
  assert.equal(r.outsideRequests, 0, 'nothing tried to leave 127.0.0.1');

  /* and if a page does try, the request is blocked before it leaves: counted, never sent */
  const e = put(tempDir(), { 'index.html': '<!doctype html><html lang="en"><head><title>K</title></head><body><img src="https://example.invalid/pixel.png" alt="pixel"><p>Clean</p></body></html>' });
  const blocked = await checkBrowser(join(e));
  assert.deepEqual(blocked.findings, []);
  assert.equal(blocked.outsideRequests, 1);
});
