// SPDX-License-Identifier: MIT
// Per-host pacing, measured on the server side: minimum delay, Crawl-delay, concurrency and Retry-After.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PoliteFetchBlocked } from '../lib/errors.mjs';
import { parseRetryAfter } from '../lib/fetcher.mjs';
import { fetcher, host, robots } from './helpers.mjs';

// Gaps are measured where requests arrive, so they include timer jitter and connection set-up (the
// first request opens a connection, later ones reuse it). 40 ms of slack still proves the spacing:
// without the queue, these requests arrive within a few ms of each other.
const SLACK = 40;
const gaps = (h, prefix) => {
  const t = h.log.filter((l) => l.path.startsWith(prefix)).map((l) => l.t).sort((x, y) => x - y);
  return t.slice(1).map((v, i) => v - t[i]);
};

test('minDelayMs spaces out requests to one host, even when they are issued at once', async () => {
  const h = await host({ '/robots.txt': robots('User-agent: *\nDisallow:\n') });
  try {
    const f = fetcher({ minDelayMs: 150 });
    await Promise.all([1, 2, 3].map((i) => f.fetch(`${h.origin}/p${i}`)));
    const g = gaps(h, '/');
    assert.equal(g.length, 3, 'robots.txt plus three pages');
    for (const gap of g) assert.ok(gap >= 150 - SLACK, `gap ${gap.toFixed(0)} ms`);
  } finally { await h.close(); }
});

test('Crawl-delay from robots.txt is honoured when it is longer than minDelayMs', async () => {
  const h = await host({ '/robots.txt': robots('User-agent: TestBot\nCrawl-delay: 0.3\nDisallow:\n') });
  try {
    const f = fetcher({ minDelayMs: 50 });
    await Promise.all([1, 2, 3].map((i) => f.fetch(`${h.origin}/p${i}`)));
    const g = gaps(h, '/');
    assert.equal(g.length, 3, 'robots.txt plus three pages');
    // The first gap is robots.txt -> first page: the delay learned from the file applies at once.
    for (const gap of g) assert.ok(gap >= 300 - SLACK, `gap ${gap.toFixed(0)} ms`);
  } finally { await h.close(); }
});

test('respectCrawlDelay: false falls back to minDelayMs', async () => {
  const h = await host({ '/robots.txt': robots('User-agent: *\nCrawl-delay: 5\nDisallow:\n') });
  try {
    const f = fetcher({ minDelayMs: 50, respectCrawlDelay: false });
    const t0 = Date.now();
    await Promise.all([1, 2].map((i) => f.fetch(`${h.origin}/p${i}`)));
    assert.ok(Date.now() - t0 < 2000);
  } finally { await h.close(); }
});

test('maxConcurrencyPerHost caps requests in flight to one host; a busy host does not hold up another', async () => {
  const slow = { delayMs: 120, body: 'slow' };
  const one = await host({ '/robots.txt': robots('User-agent: *\n'), '/s1': slow, '/s2': slow, '/s3': slow });
  const two = await host({ '/robots.txt': robots('User-agent: *\n'), '/s1': slow, '/s2': slow, '/s3': slow, '/s4': slow });
  const quick = await host({ '/robots.txt': robots('User-agent: *\n') });
  try {
    const f1 = fetcher({ maxConcurrencyPerHost: 1 });
    const t0 = Date.now();
    const busy = Promise.all(['/s1', '/s2', '/s3'].map((p) => f1.fetch(`${one.origin}${p}`)));
    await f1.fetch(`${quick.origin}/x`);
    const quickMs = Date.now() - t0;
    await busy;
    assert.equal(one.maxInFlight(), 1);
    assert.ok(quickMs < Date.now() - t0, `the other host answered after ${quickMs} ms, before the busy one finished`);
    const f2 = fetcher({ maxConcurrencyPerHost: 2 });
    await Promise.all(['/s1', '/s2', '/s3', '/s4'].map((p) => f2.fetch(`${two.origin}${p}`)));
    assert.equal(two.maxInFlight(), 2, 'two at once, never more');
  } finally { await Promise.all([one.close(), two.close(), quick.close()]); }
});

test('429 with Retry-After pauses the host for that long before the next request', async () => {
  const h = await host({ '/robots.txt': robots('User-agent: *\n'), '/busy': { status: 429, headers: { 'retry-after': '1' } } });
  try {
    const f = fetcher();
    assert.equal((await f.fetch(`${h.origin}/busy`)).status, 429, 'the 429 is returned to the caller');
    await f.fetch(`${h.origin}/next`);
    const busy = h.log.find((l) => l.path === '/busy').t;
    const next = h.log.find((l) => l.path === '/next').t;
    assert.ok(next - busy >= 1000 - SLACK, `waited ${(next - busy).toFixed(0)} ms`);
  } finally { await h.close(); }
});

test('a Retry-After longer than maxRetryAfterMs blocks the host until then instead of waiting', async () => {
  const h = await host({ '/robots.txt': robots('User-agent: *\n'), '/down': { status: 503, headers: { 'retry-after': '3600' } } });
  const other = await host({ '/robots.txt': robots('User-agent: *\n') });
  try {
    const f = fetcher({ maxRetryAfterMs: 500 });
    assert.equal((await f.fetch(`${h.origin}/down`)).status, 503);
    const t0 = Date.now();
    await assert.rejects(f.fetch(`${h.origin}/later`), (e) => {
      assert.ok(e instanceof PoliteFetchBlocked);
      assert.equal(e.reason, 'host-paused');
      assert.ok(e.retryAt > Date.now() + 3_500_000);
      return true;
    });
    assert.ok(Date.now() - t0 < 200, 'fails fast rather than hanging');
    assert.equal(h.hits('/later'), 0);
    assert.equal((await f.fetch(`${other.origin}/fine`)).status, 200, 'other hosts carry on');
  } finally { await h.close(); await other.close(); }
});

test('parseRetryAfter reads seconds and HTTP dates', () => {
  const now = Date.parse('2026-01-01T00:00:00Z');
  assert.equal(parseRetryAfter('120', now), 120_000);
  assert.equal(parseRetryAfter('Thu, 01 Jan 2026 00:01:00 GMT', now), 60_000);
  assert.equal(parseRetryAfter('Wed, 31 Dec 2025 00:00:00 GMT', now), 0);
  assert.equal(parseRetryAfter('soon', now), null);
  assert.equal(parseRetryAfter(null, now), null);
});
