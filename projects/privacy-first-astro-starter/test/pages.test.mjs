// SPDX-License-Identifier: MIT
// Structure every page needs, checked on the built HTML.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import site from '../site.config.mjs';
import { distFiles, htmlPages, readDist } from './helpers.mjs';

test('every page has exactly one h1, the configured lang and a non-empty title', () => {
  for (const p of htmlPages()) {
    const html = readDist(p);
    assert.equal((html.match(/<h1[\s>]/g) || []).length, 1, `${p}: one <h1>`);
    assert.match(html, new RegExp(`<html[^>]*\\slang="${site.lang}"`), `${p}: lang`);
    const t = /<title>([^<]*)<\/title>/.exec(html);
    assert.ok(t && t[1].trim(), `${p}: title`);
  }
});

test('every page has the skip link, the landmarks and a canonical link on the configured site', () => {
  for (const p of htmlPages()) {
    const html = readDist(p);
    assert.match(html, /<a class="skip-link" href="#main">/, `${p}: skip link`);
    for (const tag of ['header', 'nav', 'main id="main"', 'footer']) assert.ok(html.includes(`<${tag}`), `${p}: <${tag}>`);
    assert.match(html, new RegExp(`<link rel="canonical" href="${site.url}/`), `${p}: canonical`);
    assert.match(html, /<meta property="og:title" content="[^"]+">/, `${p}: og:title`);
  }
});

test('nothing the CSP would block: no inline styles, inline scripts or event handlers', () => {
  for (const p of htmlPages()) {
    const html = readDist(p);
    assert.doesNotMatch(html, /<style[\s>]/i, `${p}: <style>`);
    assert.doesNotMatch(html, /\sstyle\s*=/i, `${p}: style=""`);
    assert.doesNotMatch(html, /\son[a-z]+\s*=/i, `${p}: on*= handler`);
    for (const m of html.matchAll(/<script\b([^>]*)>/gi)) assert.match(m[1], /\ssrc="\/[^"/]/, `${p}: every <script> loads a same-site file`);
  }
});

test('only the contact page loads any script, and it is the one small enhancement', () => {
  for (const p of htmlPages()) {
    const scripts = [...readDist(p).matchAll(/<script\b[^>]*src="([^"]+)"/g)].map((m) => m[1]);
    assert.deepEqual(scripts, p === 'contact/index.html' ? ['/copy-email.js'] : [], p);
  }
  assert.ok(!distFiles().some((f) => /^_astro\/.*\.js$/.test(f)), 'no bundled client JS');
});

test('the sitemap lists every page but the 404, and robots.txt points at it', () => {
  const sitemap = readDist('sitemap.xml');
  const locs = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  assert.deepEqual(locs, ['/', '/about/', '/contact/', '/privacy/', '/services/'].map((p) => `${site.url}${p}`));
  assert.match(readDist('robots.txt'), new RegExp(`^Sitemap: ${site.url}/sitemap.xml$`, 'm'));
});

test('the privacy page states the promise', () => {
  assert.match(readDist('privacy/index.html'), /this site uses no cookies, analytics or third-party requests/i);
});
