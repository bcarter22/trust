// SPDX-License-Identifier: MIT
// No http:// and no other site's URLs anywhere in dist/. The only exceptions are the plain social links
// from site.config (an <a href>, which loads nothing until clicked) and XML namespace names.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import site from '../site.config.mjs';
import { foreignUrls } from '../lib/dist-scan.mjs';
import { distFiles, readDist } from './helpers.mjs';

const opts = { siteOrigin: new URL(site.url).origin, links: site.socials.map((s) => s.href) };

test('dist/ has no http:// URLs and no URLs on other hosts', () => {
  const problems = [];
  for (const f of distFiles().filter((f) => /\.(html|css|js|xml|txt|svg|json|webmanifest)$/.test(f) || f === '_headers')) {
    for (const p of foreignUrls(readDist(f), opts)) problems.push(`${f}:${p.line} ${p.why}: ${p.url}`);
  }
  assert.deepEqual(problems, []);
});

test('the scan catches what it should (so a pass means something)', () => {
  const o = { siteOrigin: 'https://www.example.com', links: ['https://social.example/@shop'] };
  const found = (s) => foreignUrls(s, o).map((p) => p.why);
  assert.deepEqual(found('<img src="http://www.example.com/a.png">'), ['plain http:// URL']);
  assert.deepEqual(found('<script src="https://cdn.example.net/x.js"></script>'), ['URL on another host']);
  assert.deepEqual(found('<link href="//fonts.example.org/css">'), ['protocol-relative URL to another host']);
  assert.deepEqual(found('body{background:url(https://img.example.net/b.png)}'), ['URL on another host']);
  assert.deepEqual(found('<iframe src="https://social.example/@shop"></iframe>'), ['URL on another host'], 'a social URL is only allowed as a link');
  assert.deepEqual(found('<a href="https://social.example/@shop">Us</a>'), []);
  assert.deepEqual(found('<a href="https://www.example.com/about/">About</a><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'), []);
});
