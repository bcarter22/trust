// SPDX-License-Identifier: MIT
// Redirects are followed by hand, and every hop is checked against THAT hop's robots.txt before it is
// requested. Each local server is a separate host (different port, and 127.0.0.1 vs localhost).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PoliteFetchBlocked } from '../lib/errors.mjs';
import { fetcher, host, robots } from './helpers.mjs';

async function pair() {
  const b = await host({ '/robots.txt': robots('User-agent: *\nDisallow: /private\n'), '/public': 'b-public', '/private': 'b-private' });
  const a = await host({ '/robots.txt': robots('User-agent: *\nDisallow:\n') });
  return { a, b, close: () => Promise.all([a.close(), b.close()]) };
}

test('a redirect from an allowed page to a disallowed path on another host is blocked BEFORE it is requested', async () => {
  const { a, b, close } = await pair();
  a.routes['/go'] = { status: 302, headers: { location: `${b.localhost}/private` } };
  try {
    await assert.rejects(fetcher().fetch(`${a.origin}/go`), (e) => {
      assert.ok(e instanceof PoliteFetchBlocked);
      assert.equal(e.url, `${b.localhost}/private`);
      assert.equal(e.host, `localhost:${b.port}`);
      assert.equal(e.reason, 'disallowed');
      assert.equal(e.rule, 'Disallow: /private (line 2)');
      return true;
    });
    assert.equal(a.hits('/go'), 1);
    assert.deepEqual(b.log.map((l) => l.path), ['/robots.txt'], 'the other host only ever saw its robots.txt');
  } finally { await close(); }
});

test('an allowed cross-host redirect is followed, after reading the new host\'s robots.txt', async () => {
  const { a, b, close } = await pair();
  a.routes['/go'] = { status: 301, headers: { location: `${b.localhost}/public` } };
  try {
    const res = await fetcher().fetch(`${a.origin}/go`);
    assert.equal(res.status, 200);
    assert.equal(await res.text(), 'b-public');
    assert.equal(res.url, `${b.localhost}/public`);
    assert.deepEqual(b.log.map((l) => l.path), ['/robots.txt', '/public']);
  } finally { await close(); }
});

test('a same-host redirect into a disallowed path is blocked too', async () => {
  const { b, close } = await pair();
  b.routes['/old'] = { status: 308, headers: { location: '/private/new' } };
  try {
    await assert.rejects(fetcher().fetch(`${b.origin}/old`), (e) => e.reason === 'disallowed' && e.url === `${b.origin}/private/new`);
    assert.equal(b.hits('/private/new'), 0);
  } finally { await close(); }
});

test('every host is checked, not just the first one asked for', async () => {
  const { b, close } = await pair();
  try {
    await assert.rejects(fetcher().fetch(`${b.localhost}/private`), PoliteFetchBlocked);
    assert.equal(b.hits('/private'), 0);
  } finally { await close(); }
});

test('303 turns a POST into a GET without a body; 307 keeps the method and body', async () => {
  const { a, close } = await pair();
  a.routes['/form'] = { status: 303, headers: { location: '/done' } };
  a.routes['/keep'] = { status: 307, headers: { location: '/kept' } };
  try {
    const f = fetcher();
    await f.fetch(`${a.origin}/form`, { method: 'POST', body: 'x=1', headers: { 'content-type': 'application/x-www-form-urlencoded' } });
    const done = a.log.find((l) => l.path === '/done');
    assert.equal(done.method, 'GET');
    assert.equal(done.body, '');
    await f.fetch(`${a.origin}/keep`, { method: 'PUT', body: 'y=2' });
    const kept = a.log.find((l) => l.path === '/kept');
    assert.equal(kept.method, 'PUT');
    assert.equal(kept.body, 'y=2');
  } finally { await close(); }
});

test('Authorization is dropped when a redirect leaves the origin, and kept when it does not', async () => {
  const { a, b, close } = await pair();
  a.routes['/same'] = { status: 302, headers: { location: '/landing' } };
  a.routes['/away'] = { status: 302, headers: { location: `${b.localhost}/public` } };
  try {
    const f = fetcher();
    await f.fetch(`${a.origin}/same`, { headers: { authorization: 'Bearer test-only' } });
    assert.equal(a.log.find((l) => l.path === '/landing').auth, 'Bearer test-only');
    await f.fetch(`${a.origin}/away`, { headers: { authorization: 'Bearer test-only' } });
    assert.equal(b.log.find((l) => l.path === '/public').auth, null);
  } finally { await close(); }
});

test('redirect modes and limits: "manual" returns the 3xx, "error" throws, a loop stops at maxRedirects, non-http targets are refused', async () => {
  const { a, close } = await pair();
  a.routes['/loop'] = { status: 302, headers: { location: '/loop' } };
  a.routes['/file'] = { status: 302, headers: { location: 'file:///etc/passwd' } };
  try {
    const f = fetcher({ maxRedirects: 3 });
    assert.equal((await f.fetch(`${a.origin}/loop`, { redirect: 'manual' })).status, 302);
    await assert.rejects(f.fetch(`${a.origin}/loop`, { redirect: 'error' }), TypeError);
    const before = a.hits('/loop');
    await assert.rejects(f.fetch(`${a.origin}/loop`), /more than 3 redirects/);
    assert.equal(a.hits('/loop') - before, 4, 'the first request plus 3 redirects');
    await assert.rejects(f.fetch(`${a.origin}/file`), (e) => e instanceof PoliteFetchBlocked && e.reason === 'scheme');
  } finally { await close(); }
});
