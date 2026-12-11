// SPDX-License-Identifier: MIT
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cli } from '../bin/polite-fetch.mjs';
import { CONTACT, UA, host, robots } from './helpers.mjs';

function capture() {
  const o = { out: [], err: [], bytes: [] };
  o.io = { log: (s) => o.out.push(s), error: (s) => o.err.push(s), write: (b) => o.bytes.push(Buffer.from(b).toString()) };
  return o;
}
const id = ['--ua', UA, '--contact', CONTACT, '--min-delay', '0'];

test('check prints allow or deny with the deciding rule', async () => {
  const h = await host({ '/robots.txt': robots('User-agent: *\nDisallow: /admin\nAllow: /admin/help\n') });
  try {
    const deny = capture();
    assert.equal(await cli(['check', `${h.origin}/admin/users`, ...id], deny.io), 1);
    assert.match(deny.out[0], /^deny {2}http/);
    assert.match(deny.out[1], /rule: {3}Disallow: \/admin \(line 2\)/);
    const allow = capture();
    assert.equal(await cli(['check', `${h.origin}/admin/help`, ...id], allow.io), 0);
    assert.match(allow.out.join('\n'), /^allow[\s\S]*Allow: \/admin\/help \(line 3\)/);
    assert.equal(h.hits('/admin/users') + h.hits('/admin/help'), 0, 'check never requests the URL itself');
  } finally { await h.close(); }
});

test('get prints the body, or refuses with the reason', async () => {
  const h = await host({ '/robots.txt': robots('User-agent: *\nDisallow: /no\n'), '/yes': 'hello' });
  try {
    const ok = capture();
    assert.equal(await cli(['get', `${h.origin}/yes`, ...id], ok.io), 0);
    assert.equal(ok.bytes.join(''), 'hello');
    assert.match(ok.err[0], /^HTTP 200/);
    const no = capture();
    assert.equal(await cli(['get', `${h.origin}/no`, ...id], no.io), 1);
    assert.match(no.err[0], /not fetching .*\/no \(disallowed: Disallow: \/no \(line 2\)\)/);
  } finally { await h.close(); }
});

test('identity comes from flags or the environment, and is required', async () => {
  const c = capture();
  assert.equal(await cli(['check', 'http://127.0.0.1:9/x'], c.io, {}), 2);
  assert.match(c.err[0], /userAgent is required/);
  const bad = capture();
  assert.equal(await cli(['check', 'http://127.0.0.1:9/x', '--ua', 'Mozilla/5.0', '--contact', CONTACT], bad.io, {}), 2);
  const usage = capture();
  assert.equal(await cli(['fetch-everything'], usage.io), 2);
  assert.match(usage.err[0], /^usage:/);
});
