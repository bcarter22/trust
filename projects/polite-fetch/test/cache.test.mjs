// SPDX-License-Identifier: MIT
// robots.txt is fetched once per origin, then cached for robotsCacheTtlMs (24 h by default).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULTS } from '../lib/fetcher.mjs';
import { fetcher, host, robots } from './helpers.mjs';

test('the default cache lifetime is 24 hours', () => {
  assert.equal(DEFAULTS.robotsCacheTtlMs, 24 * 60 * 60 * 1000);
});

test('many requests to one origin fetch robots.txt once', async () => {
  const h = await host({ '/robots.txt': robots('User-agent: *\nDisallow: /no\n') });
  try {
    const f = fetcher();
    for (let i = 0; i < 6; i++) await f.fetch(`${h.origin}/page${i}`);
    await f.check(`${h.origin}/no`);
    assert.equal(h.hits('/robots.txt'), 1);
    assert.deepEqual(f.stats(), { robotsFetches: 1, origins: 1 });
  } finally { await h.close(); }
});

test('requests issued together share one robots.txt fetch', async () => {
  const h = await host({ '/robots.txt': { ...robots('User-agent: *\n'), delayMs: 80 } });
  try {
    const f = fetcher();
    await Promise.all([1, 2, 3, 4, 5].map((i) => f.check(`${h.origin}/p${i}`)));
    assert.equal(h.hits('/robots.txt'), 1);
  } finally { await h.close(); }
});

test('each origin has its own robots.txt: the same server as 127.0.0.1 and as localhost is two origins', async () => {
  const h = await host({ '/robots.txt': robots('User-agent: *\n') });
  try {
    const f = fetcher();
    await f.fetch(`${h.origin}/a`);
    await f.fetch(`${h.localhost}/a`);
    await f.fetch(`${h.origin}/b`);
    assert.equal(h.hits('/robots.txt'), 2);
    assert.deepEqual([...new Set(h.log.filter((l) => l.path === '/robots.txt').map((l) => l.host))].sort(), [`127.0.0.1:${h.port}`, `localhost:${h.port}`]);
  } finally { await h.close(); }
});

test('after the cache lifetime robots.txt is fetched again, and new rules apply', async () => {
  const h = await host({ '/robots.txt': robots('User-agent: *\n') });
  try {
    const f = fetcher({ robotsCacheTtlMs: 100 });
    assert.equal((await f.check(`${h.origin}/x`)).allowed, true);
    h.routes['/robots.txt'] = robots('User-agent: *\nDisallow: /x\n');
    assert.equal((await f.check(`${h.origin}/x`)).allowed, true, 'still cached');
    await new Promise((ok) => setTimeout(ok, 150));
    assert.equal((await f.check(`${h.origin}/x`)).allowed, false);
    assert.equal(h.hits('/robots.txt'), 2);
  } finally { await h.close(); }
});
