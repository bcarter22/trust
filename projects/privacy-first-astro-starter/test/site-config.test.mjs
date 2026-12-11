// SPDX-License-Identifier: MIT
import { test } from 'node:test';
import assert from 'node:assert/strict';
import site from '../site.config.mjs';
import { contrast, validateSiteConfig } from '../scripts/site-config.mjs';

const valid = () => structuredClone(site);
const problems = (edit) => { const c = valid(); edit(c); return validateSiteConfig(c); };

test('the shipped site.config is valid', () => {
  assert.deepEqual(validateSiteConfig(site), []);
});

test('contrast is the WCAG ratio', () => {
  assert.equal(contrast('#000000', '#ffffff'), 21);
  assert.equal(contrast('#777777', '#777777'), 1);
});

test('missing fields, wrong types and unknown fields are rejected', () => {
  assert.match(problems((c) => { delete c.name; }).join(), /"name" must be a non-empty string/);
  assert.match(problems((c) => { c.tagline = '  '; }).join(), /"tagline"/);
  assert.match(problems((c) => { c.nav = 'Home'; }).join(), /"nav" must be an array/);
  assert.match(problems((c) => { c.analyticsId = 'X'; }).join(), /unknown field "analyticsId"/);
  assert.deepEqual(validateSiteConfig(null), ['site.config: the default export must be an object']);
});

test('the site url must be https with no path', () => {
  assert.match(problems((c) => { c.url = 'http://www.example.com'; }).join(), /"url" must be an https/);
  assert.match(problems((c) => { c.url = 'https://www.example.com/shop/'; }).join(), /"url" must be an https/);
  assert.match(problems((c) => { c.url = 'not a url'; }).join(), /"url" must be an https/);
});

test('email, lang and nav are checked', () => {
  assert.match(problems((c) => { c.email = 'hello at example'; }).join(), /"email" is not an email/);
  assert.match(problems((c) => { c.lang = 'English'; }).join(), /"lang"/);
  assert.match(problems((c) => { c.nav = []; }).join(), /at least one link/);
  assert.match(problems((c) => { c.nav[0].href = 'https://elsewhere.example/'; }).join(), /nav\[0\]\.href must be a path on this site/);
  assert.match(problems((c) => { c.nav[0].href = '//elsewhere.example/'; }).join(), /nav\[0\]\.href/);
});

test('socials are plain https links; anything embed-like is rejected', () => {
  assert.deepEqual(problems((c) => { c.socials = [{ label: 'Social', href: 'https://social.example/@shop' }]; }), []);
  assert.match(problems((c) => { c.socials = [{ label: 'Social', href: 'http://social.example/@shop' }]; }).join(), /must be an https:\/\/ link/);
  assert.match(problems((c) => { c.socials = [{ label: 'Feed', href: 'https://social.example/@shop', embed: true }]; }).join(), /unknown field "embed"/);
});

test('the Open Graph image must be a local file', () => {
  assert.deepEqual(problems((c) => { c.ogImage = '/og.png'; }), []);
  assert.match(problems((c) => { c.ogImage = 'https://images.example.net/og.png'; }).join(), /"ogImage" must be a local/);
  assert.match(problems((c) => { c.ogImage = '/og.svg'; }).join(), /"ogImage"/);
});

test('colours must be hex and readable (4.5:1) in both schemes', () => {
  assert.match(problems((c) => { c.colours.light.accent = 'blue'; }).join(), /colours\.light\.accent must be a #rrggbb/);
  assert.match(problems((c) => { c.colours.dark.muted = '#444444'; }).join(), /colours\.dark\.muted has [\d.]+:1 contrast/);
  assert.match(problems((c) => { delete c.colours.dark; }).join(), /colours\.dark is missing/);
  assert.match(problems((c) => { c.colours.light.brand = '#123456'; }).join(), /unknown field "brand"/);
});
