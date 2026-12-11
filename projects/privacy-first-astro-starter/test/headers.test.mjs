// SPDX-License-Identifier: MIT
// One source (headers.config.mjs), four outputs. Each output is parsed back and must say exactly the
// same thing, so the hosts and the <meta> fallback cannot drift apart.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { headers, csp } from '../headers.config.mjs';
import { META_IGNORED, OUTPUTS, metaCsp } from '../lib/headers.mjs';
import { ROOT, htmlPages, readDist } from './helpers.mjs';

const committed = (rel) => readFileSync(join(ROOT, rel), 'utf8').replace(/\r\n/g, '\n');
const parseCsp = (s) => Object.fromEntries(s.split(';').map((d) => d.trim()).filter(Boolean).map((d) => { const [k, ...v] = d.split(/\s+/); return [k, v]; }));

test('the policy is the one this starter promises', () => {
  const h = Object.fromEntries(headers);
  assert.equal(h['Content-Security-Policy'], "default-src 'self'; img-src 'self' data:; script-src 'self'; style-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'");
  assert.equal(h['Referrer-Policy'], 'no-referrer');
  assert.equal(h['X-Content-Type-Options'], 'nosniff');
  assert.equal(h['Cross-Origin-Opener-Policy'], 'same-origin');
  assert.match(h['Strict-Transport-Security'], /^max-age=\d{8,}; includeSubDomains$/);
  for (const f of ['camera', 'microphone', 'geolocation', 'browsing-topics', 'payment', 'usb']) {
    assert.ok(h['Permissions-Policy'].split(', ').includes(`${f}=()`), `Permissions-Policy denies ${f}`);
  }
  // interest-cohort (FLoC) is gone from Chrome, which now warns about it in the console when it is sent.
  assert.ok(!h['Permissions-Policy'].includes('interest-cohort'), 'no interest-cohort');
});

test('the committed vercel.json, public/_headers and nginx snippet are exactly what headers.config renders', () => {
  for (const [rel, render] of Object.entries(OUTPUTS)) assert.equal(committed(rel), render(), `${rel} drifted: run npm run headers`);
});

test('parsed back, every host file carries the same headers in the same order', () => {
  const vercel = JSON.parse(committed('vercel.json')).headers[0].headers.map(({ key, value }) => [key, value]);
  const netlify = committed('public/_headers').split('\n').filter((l) => /^ {2}\S/.test(l)).map((l) => { const i = l.indexOf(':'); return [l.slice(2, i), l.slice(i + 1).trim()]; });
  const nginx = [...committed('deploy/nginx-headers.conf').matchAll(/^add_header (\S+) "((?:[^"\\]|\\.)*)" always;$/gm)].map((m) => [m[1], m[2].replace(/\\(.)/g, '$1')]);
  assert.deepEqual(vercel, headers);
  assert.deepEqual(netlify, headers);
  assert.deepEqual(nginx, headers);
  assert.equal(JSON.parse(committed('vercel.json')).headers[0].source, '/(.*)', 'vercel.json covers every path');
  assert.match(committed('public/_headers'), /^\/\*$/m, '_headers covers every path');
});

test('the <meta> CSP is the header CSP minus only what browsers ignore in <meta>', () => {
  const header = parseCsp(Object.fromEntries(headers)['Content-Security-Policy']);
  const meta = parseCsp(metaCsp());
  const expected = Object.fromEntries(Object.entries(header).filter(([k]) => !META_IGNORED.includes(k)));
  assert.deepEqual(meta, expected);
  assert.deepEqual(Object.keys(header).filter((k) => !(k in meta)), ['frame-ancestors']);
  assert.deepEqual(parseCsp(metaCsp(csp)), meta);
});

test('every built page carries that <meta> CSP and no-referrer, and the build copies _headers as is', () => {
  const pages = htmlPages();
  assert.ok(pages.length >= 6, `${pages.length} pages`);
  for (const p of pages) {
    const html = readDist(p);
    const m = /<meta http-equiv="Content-Security-Policy" content="([^"]+)">/.exec(html);
    assert.ok(m, `${p}: meta CSP`);
    assert.equal(m[1], metaCsp(), `${p}: meta CSP matches headers.config`);
    assert.match(html, /<meta name="referrer" content="no-referrer">/, `${p}: referrer`);
  }
  assert.equal(readDist('_headers').replace(/\r\n/g, '\n'), committed('public/_headers'));
});
