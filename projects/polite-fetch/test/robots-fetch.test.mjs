// SPDX-License-Identifier: MIT
// What happens with each robots.txt fetch outcome (RFC 9309 2.3.1).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PoliteFetchBlocked } from '../lib/errors.mjs';
import { deadPort, fetcher, host, robots } from './helpers.mjs';

const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));

test('2xx: the file is parsed and its rules apply', async () => {
  const h = await host({ '/robots.txt': robots('User-agent: *\nDisallow: /private\n') });
  try {
    const f = fetcher();
    assert.equal((await f.fetch(`${h.origin}/public`)).status, 200);
    await assert.rejects(f.fetch(`${h.origin}/private/x`), (e) => e instanceof PoliteFetchBlocked && e.reason === 'disallowed' && e.rule === 'Disallow: /private (line 2)');
    assert.equal(h.hits('/private/x'), 0);
  } finally { await h.close(); }
});

test('4xx (404, 403, 410): no robots.txt means no rules, so everything is allowed', async () => {
  for (const status of [404, 403, 410]) {
    const h = await host({ '/robots.txt': { status } });
    try {
      const v = await fetcher().check(`${h.origin}/anything`);
      assert.equal(v.allowed, true, `HTTP ${status}`);
      assert.match(v.detail, new RegExp(`HTTP ${status}: no rules`));
    } finally { await h.close(); }
  }
});

test('5xx: everything is disallowed, then robots.txt is asked again after a back-off', async () => {
  const h = await host({ '/robots.txt': { status: 503 } });
  try {
    const f = fetcher({ robotsRetryBaseMs: 150 });
    await assert.rejects(f.fetch(`${h.origin}/page`), (e) => e.reason === 'robots-unreachable' && /HTTP 503/.test(e.detail));
    assert.equal(h.hits('/page'), 0);
    // Within the back-off the answer is cached.
    assert.equal((await f.check(`${h.origin}/page`)).allowed, false);
    assert.equal(h.hits('/robots.txt'), 1);
    h.routes['/robots.txt'] = robots('User-agent: *\nDisallow:\n');
    await sleep(200);
    assert.equal((await f.fetch(`${h.origin}/page`)).status, 200);
    assert.equal(h.hits('/robots.txt'), 2);
  } finally { await h.close(); }
});

test('the back-off doubles with each consecutive failure', async () => {
  const h = await host({ '/robots.txt': { status: 500 } });
  try {
    const f = fetcher({ robotsRetryBaseMs: 100 });
    const origin = h.origin;
    const first = await f.robots(origin);
    assert.equal(first.failures, 1);
    await sleep(120);
    const second = await f.robots(origin);
    assert.equal(second.failures, 2);
    assert.ok(second.expires - Date.now() > 150, 'second back-off is about 200 ms');
  } finally { await h.close(); }
});

test('429 from robots.txt counts as unreachable, not as "no file"', async () => {
  const h = await host({ '/robots.txt': { status: 429 } });
  try {
    assert.equal((await fetcher().check(`${h.origin}/x`)).reason, 'robots-unreachable');
  } finally { await h.close(); }
});

test('network error: nothing listening means everything is disallowed', async () => {
  const dead = await deadPort();
  const v = await fetcher({ timeoutMs: 2000 }).check(`${dead}/page`);
  assert.equal(v.allowed, false);
  assert.equal(v.reason, 'robots-unreachable');
  assert.match(v.detail, /unreachable/);
});

test('robots.txt redirects are followed (up to 5, across hosts) and the final file applies to the original site', async () => {
  const b = await host({ '/rules.txt': robots('User-agent: *\nDisallow: /blocked\n') });
  const a = await host({
    '/robots.txt': { status: 301, headers: { location: '/robots-1' } },
    '/robots-1': { status: 302, headers: { location: `${b.localhost}/hop` } },
  });
  b.routes['/hop'] = { status: 307, headers: { location: '/rules.txt' } };
  try {
    const f = fetcher();
    const v = await f.check(`${a.origin}/blocked/page`);
    assert.equal(v.allowed, false);
    assert.match(v.detail, /via http:\/\/localhost:\d+\/rules\.txt/);
    assert.equal((await f.check(`${a.origin}/fine`)).allowed, true);
  } finally { await a.close(); await b.close(); }
});

test('more than 5 robots.txt redirects: treated as unavailable (RFC 9309 2.3.1.2), and the 6th is never followed', async () => {
  const routes = { '/robots.txt': { status: 302, headers: { location: '/r1' } } };
  for (let i = 1; i <= 7; i++) routes[`/r${i}`] = { status: 302, headers: { location: `/r${i + 1}` } };
  const h = await host(routes);
  try {
    const v = await fetcher().check(`${h.origin}/x`);
    assert.equal(v.allowed, true);
    assert.match(v.detail, /more than 5 times/);
    assert.equal(h.hits('/r5'), 1);
    assert.equal(h.hits('/r6'), 0);
  } finally { await h.close(); }
});
