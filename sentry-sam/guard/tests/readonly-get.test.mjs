// SPDX-License-Identifier: FSL-1.1-MIT
// The single network call (guard/src/readonly-get.ts), tested on its own with a stand-in fetch:
// what it allows, what it refuses, and exactly what it sends.
import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import { assertAllowedPath, gmailReadOnlyGet, GMAIL_ORIGIN, MAX_BYTES, PATH_ALLOWLIST, REDIRECT_HOST, ReadOnlyGetError, TIMEOUT_MS } from '../src/readonly-get.ts';
import { fakeResponse, GOOD } from './helpers.mjs';

const code = async (p) => {
  try {
    await p;
  } catch (err) {
    assert.ok(err instanceof ReadOnlyGetError, `expected a ReadOnlyGetError, got ${err}`);
    return err.code;
  }
  return 'resolved';
};

describe('assertAllowedPath: only the one raw-message path shape on mail.google.com', () => {
  it('has exactly one allowlist entry', () => assert.equal(PATH_ALLOWLIST.length, 1));

  it('accepts the raw-message path', () => {
    assert.equal(assertAllowedPath(GOOD), GMAIL_ORIGIN + GOOD);
    assert.equal(assertAllowedPath(GOOD.replace('/u/0/', '/u/12/')), `${GMAIL_ORIGIN}${GOOD.replace('/u/0/', '/u/12/')}`);
  });

  const refused = {
    'an action parameter (act=)': GOOD.replace('&view=att', '&act=rd&view=att'),
    'an extra parameter at the end': `${GOOD}&act=dl`,
    'parameters in another order': '/mail/u/0/?view=att&ik=1a2b3c4d5e&th=18fa000000000001&attid=0&disp=comp&safe=1&zw',
    'another view': GOOD.replace('view=att', 'view=om'),
    'another attachment': GOOD.replace('attid=0', 'attid=1'),
    'a protocol-relative URL': `//evil.example${GOOD}`,
    'an absolute URL': GMAIL_ORIGIN + GOOD,
    'a fragment': `${GOOD}#x`,
    'a backslash': GOOD.replace('/mail/u', '/mail\\u'),
    'an @': GOOD.replace('/mail/', '/mail@x/'),
    'whitespace': `${GOOD} `,
    'a newline': `${GOOD}\n`,
    'a three-digit account': GOOD.replace('/u/0/', '/u/123/'),
    'upper-case hex message id': GOOD.replace('18fa000000000001', '18FA000000000001'),
    'a short message id': GOOD.replace('18fa000000000001', '18fa0000'),
    'a long account key': GOOD.replace('1a2b3c4d5e', '1a2b3c4d5e6f7a8b9c'),
    'a dot-dot segment': GOOD.replace('/mail/u/0/', '/mail/u/0/../'),
    'percent-encoded dots': GOOD.replace('/mail/u/0/', '/mail/u/0/%2e%2e/'),
    'an over-long path': `${GOOD}${'0'.repeat(300)}`,
    'the empty string': '',
  };
  for (const [what, path] of Object.entries(refused)) {
    it(`refuses ${what}`, () => assert.throws(() => assertAllowedPath(path), ReadOnlyGetError));
  }
  it('refuses a non-string', () => {
    assert.throws(() => assertAllowedPath(123), ReadOnlyGetError);
    assert.throws(() => assertAllowedPath(null), ReadOnlyGetError);
  });
});

describe('gmailReadOnlyGet: one body-less GET, checked before and after', () => {
  let calls;
  let next;
  beforeEach(() => {
    calls = [];
    next = () => fakeResponse().res;
    globalThis.location = { origin: GMAIL_ORIGIN };
    globalThis.fetch = async (url, init) => {
      calls.push({ url, init });
      return next(url, init);
    };
  });
  afterEach(() => {
    delete globalThis.location;
    delete globalThis.fetch;
    mock.timers.reset();
  });

  it('sends exactly one GET with no body, no extra headers, cookies to mail.google.com only', async () => {
    const text = await gmailReadOnlyGet(GOOD);
    assert.equal(text, 'Received: x\r\n\r\nbody');
    assert.equal(calls.length, 1);
    const { url, init } = calls[0];
    assert.equal(url, GMAIL_ORIGIN + GOOD);
    assert.deepEqual(Object.keys(init).sort(), ['cache', 'credentials', 'method', 'mode', 'redirect', 'referrerPolicy', 'signal']);
    assert.equal(init.method, 'GET');
    assert.equal(init.body, undefined);
    assert.equal(init.credentials, 'same-origin');
    assert.equal(init.redirect, 'follow');
    assert.equal(init.cache, 'no-store');
    assert.equal(init.referrerPolicy, 'no-referrer');
  });

  it('makes no request when the page is not mail.google.com', async () => {
    globalThis.location = { origin: 'https://evil.example' };
    assert.equal(await code(gmailReadOnlyGet(GOOD)), 'bad-origin');
    delete globalThis.location;
    assert.equal(await code(gmailReadOnlyGet(GOOD)), 'bad-origin');
    assert.equal(calls.length, 0);
  });

  it('makes no request for a path that is not allowlisted', async () => {
    assert.equal(await code(gmailReadOnlyGet(`${GOOD}&act=dl`)), 'bad-path');
    assert.equal(await code(gmailReadOnlyGet('https://evil.example/x')), 'bad-path');
    assert.equal(calls.length, 0);
  });

  it(`accepts a redirect that ends on https://${REDIRECT_HOST}`, async () => {
    next = () => fakeResponse({ redirected: true, url: `https://${REDIRECT_HOST}/attachment/u/0/?x=1` }).res;
    assert.match(await gmailReadOnlyGet(GOOD), /^Received/);
  });

  const badEnds = {
    'another host': 'https://collector.example.net/x',
    'the right host over http': `http://${REDIRECT_HOST}/x`,
    'the right host with a user name': `https://u:p@${REDIRECT_HOST}/x`,
    'a look-alike host': `https://${REDIRECT_HOST}.evil.example/x`,
    'a sub-domain of the host': `https://a.${REDIRECT_HOST}/x`,
    'another port': `https://${REDIRECT_HOST}:8443/x`,
  };
  for (const [what, url] of Object.entries(badEnds)) {
    it(`refuses a redirect to ${what}, and cancels the download`, async () => {
      const { res, state } = fakeResponse({ redirected: true, url });
      next = () => res;
      assert.equal(await code(gmailReadOnlyGet(GOOD)), 'redirected');
      assert.equal(state.cancelled, true);
    });
  }

  it('refuses an unredirected answer from another origin', async () => {
    next = () => fakeResponse({ redirected: false, url: `https://${REDIRECT_HOST}/x` }).res;
    assert.equal(await code(gmailReadOnlyGet(GOOD)), 'redirected');
  });

  it('turns an HTTP error into an error, not text', async () => {
    next = () => fakeResponse({ status: 404, chunks: ['not found'] }).res;
    assert.equal(await code(gmailReadOnlyGet(GOOD)), 'http');
  });

  it('refuses a body declared over 2 MB without reading it', async () => {
    next = () => fakeResponse({ headers: { 'content-length': String(MAX_BYTES + 1) } }).res;
    assert.equal(await code(gmailReadOnlyGet(GOOD)), 'too-large');
  });

  it('stops reading at 2 MB when the size was not declared', async () => {
    const chunk = new Uint8Array(512 * 1024).fill(65);
    // Eight chunks of 512 KB: the reader must give up after the fifth (over 2 MB) and cancel the rest.
    const { res, state } = fakeResponse({ chunks: Array.from({ length: 8 }, () => chunk) });
    next = () => res;
    assert.equal(await code(gmailReadOnlyGet(GOOD)), 'too-large');
    assert.equal(state.cancelled, true);
  });

  it('header-only read: returns the header block and cancels the rest', async () => {
    const { res, state } = fakeResponse({ chunks: ['From: a\r\nSubj', 'ect: b\r\n\r\nBODY-MARKER', 'more body'] });
    next = () => res;
    assert.equal(await gmailReadOnlyGet(GOOD, { headerOnlyBytes: 64 * 1024 }), 'From: a\r\nSubject: b');
    assert.equal(state.cancelled, true);
  });

  it('a failed request becomes "network", never a result', async () => {
    globalThis.fetch = async () => {
      throw new TypeError('offline');
    };
    assert.equal(await code(gmailReadOnlyGet(GOOD)), 'network');
  });

  it(`gives up after ${TIMEOUT_MS} ms`, async () => {
    mock.timers.enable({ apis: ['setTimeout'] });
    globalThis.fetch = (_url, init) =>
      new Promise((_resolve, reject) => {
        init.signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
      });
    const p = gmailReadOnlyGet(GOOD);
    mock.timers.tick(TIMEOUT_MS);
    assert.equal(await code(p), 'timeout');
  });
});
