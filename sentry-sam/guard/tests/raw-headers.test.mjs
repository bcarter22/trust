// SPDX-License-Identifier: FSL-1.1-MIT
// The raw-header reader (guard/src/raw-headers.ts) against a fixture page and a stand-in fetch:
// it only ever asks the wrapper for the allowlisted path, once per message, one at a time, at
// most one per second, and anything that is not a raw message counts as "unavailable".
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { RAW_HEADERS } from '../src/raw-headers-config.ts';
import { createRawReader, findAccountKey, looksLikeRawHeaders, nthArrayItem } from '../src/raw-headers.ts';
import { assertAllowedPath, GMAIL_ORIGIN } from '../src/readonly-get.ts';
import { fakeResponse, fixtureDocument } from './helpers.mjs';

const RAW = 'Delivered-To: someone\r\nReceived: by x\r\nAuthentication-Results: mx; spf=pass\r\nFrom: A <a at example.com>\r\nSubject: x\r\n\r\nBODY-MARKER';
const LOC = { pathname: '/mail/u/0/' };

describe('reading the account key from the page, without running anything', () => {
  it('finds it in the inline start-up data of the fixture page', () => {
    assert.equal(findAccountKey(fixtureDocument('gmail-page.html')), '1a2b3c4d5e');
  });
  it('ignores external scripts and keys of the wrong shape', () => {
    assert.equal(findAccountKey({ scripts: [{ src: 'https://x/y.js', textContent: 'var GLOBALS=[0,0,0,0,0,0,0,0,0,"abcdef1234"]' }] }), null);
    assert.equal(findAccountKey({ scripts: [{ src: '', textContent: 'var GLOBALS=[0,0,0,0,0,0,0,0,0,"NOT-HEX!"]' }] }), null);
    assert.equal(findAccountKey({ scripts: [{ src: '', textContent: 'var GLOBALS=[0,0,0,0,0,0,0,0,0,x()]' }] }), null);
    assert.equal(findAccountKey({ scripts: [] }), null);
  });
  it('the tokenizer walks nested brackets and quoted commas', () => {
    const src = '["a,b",[1,[2,"]"]],{x:[3]},"k"]';
    assert.equal(nthArrayItem(src, 1, 3), 'k');
    assert.equal(nthArrayItem(src, 1, 0), 'a,b');
    assert.equal(nthArrayItem(src, 1, 1), null);
    assert.equal(nthArrayItem(src, 1, 9), null);
  });
});

describe('what counts as a raw message', () => {
  it('a header block does', () => assert.equal(looksLikeRawHeaders(RAW.split('\r\n\r\n')[0]), true));
  it('an HTML page, a sign-in page, an error or too few headers do not', () => {
    assert.equal(looksLikeRawHeaders('<!DOCTYPE html><html><body>Sign in</body></html>'), false);
    assert.equal(looksLikeRawHeaders('Sign in to continue'), false);
    assert.equal(looksLikeRawHeaders(''), false);
    assert.equal(looksLikeRawHeaders('From: a\r\nX-Other: b'), false);
  });
});

describe('the path it builds is always one the wrapper allows', () => {
  it('for 2,000 random well-shaped ids and keys', () => {
    for (let i = 0; i < 2000; i++) {
      const id = randomBytes(10).toString('hex').slice(0, 12 + (i % 9));
      const ik = randomBytes(8).toString('hex').slice(0, 6 + (i % 11));
      const account = i % 100;
      assert.ok(RAW_HEADERS.idRe.test(id) && RAW_HEADERS.ikRe.test(ik));
      assert.equal(assertAllowedPath(RAW_HEADERS.path(account, ik, id)), GMAIL_ORIGIN + RAW_HEADERS.path(account, ik, id));
    }
  });
  it('is rate-limited and capped', () => {
    assert.equal(RAW_HEADERS.minIntervalMs, 1000);
    assert.equal(RAW_HEADERS.maxPerPage, 60);
    assert.equal(RAW_HEADERS.maxHeaderBytes, 64 * 1024);
  });
});

describe('createRawReader: request discipline', () => {
  let calls;
  let inFlight;
  let maxInFlight;
  let answer;
  beforeEach(() => {
    calls = [];
    inFlight = 0;
    maxInFlight = 0;
    answer = () => fakeResponse({ chunks: [RAW] }).res;
    globalThis.location = { origin: GMAIL_ORIGIN };
    globalThis.fetch = async (url, init) => {
      calls.push({ url, method: init.method, at: Date.now() });
      inFlight++;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise((r) => setTimeout(r, 20));
      inFlight--;
      return answer(url);
    };
  });
  afterEach(() => {
    delete globalThis.location;
    delete globalThis.fetch;
  });

  it('stays silent (zero requests) when the page has no account key', async () => {
    const reader = createRawReader({ scripts: [] }, LOC);
    assert.equal(reader.available, false);
    assert.deepEqual(await reader.read('18fa000000000001'), { ok: false, why: 'account key not found' });
    assert.equal(calls.length, 0);
  });

  it('never sends an id of the wrong shape', async () => {
    const reader = createRawReader(fixtureDocument('gmail-page.html'), LOC);
    for (const bad of ['../../x', '18FA000000000001', '18fa', '18fa000000000001&act=dl', '']) {
      assert.equal((await reader.read(bad)).ok, false);
    }
    assert.equal(calls.length, 0);
  });

  it('asks for exactly the allowlisted path with GET, keeps only the header block', async () => {
    const reader = createRawReader(fixtureDocument('gmail-page.html'), LOC);
    const r = await reader.read('18fa000000000001');
    assert.equal(r.ok, true);
    assert.equal(r.headers.includes('BODY-MARKER'), false);
    assert.deepEqual(calls.map((c) => [c.method, c.url]), [['GET', `${GMAIL_ORIGIN}/mail/u/0/?ik=1a2b3c4d5e&view=att&th=18fa000000000001&attid=0&disp=comp&safe=1&zw`]]);
  });

  it('a non-raw answer (sign-in page) is "unavailable", never a pass', async () => {
    answer = () => fakeResponse({ chunks: ['<!DOCTYPE html><html><body>Sign in</body></html>'] }).res;
    const reader = createRawReader(fixtureDocument('gmail-page.html'), LOC);
    assert.deepEqual(await reader.read('18fa000000000003'), { ok: false, why: 'response is not a raw message' });
  });

  it('asks for each message once, one request at a time, at least a second apart', async () => {
    const reader = createRawReader(fixtureDocument('gmail-page.html'), LOC);
    const ids = ['18fa000000000001', '18fa000000000002', '18fa000000000001', '18fa000000000003'];
    await Promise.all(ids.map((id) => reader.read(id)));
    assert.equal(calls.length, 3);
    assert.equal(maxInFlight, 1);
    for (let i = 1; i < calls.length; i++) assert.ok(calls[i].at - calls[i - 1].at >= 950, `gap ${calls[i].at - calls[i - 1].at} ms`);
  });
});
