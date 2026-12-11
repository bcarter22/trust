// SPDX-License-Identifier: MIT
// Parser and matcher vectors, written from the text of RFC 9309. Section numbers refer to it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAX_ROBOTS_BYTES, matchRobots, normalizePath, parseRobots } from '../lib/robots.mjs';

const allowed = (txt, path, token = 'TestBot') => matchRobots(parseRobots(txt), token, `https://site.test${path}`).allowed;
const verdict = (txt, path, token = 'TestBot') => matchRobots(parseRobots(txt), token, `https://site.test${path}`);

test('2.2.1 group selection: the group naming the product token wins over "*", matched case-insensitively', () => {
  const txt = 'User-agent: *\nDisallow: /\n\nUser-agent: TESTBOT\nDisallow: /only-this\n';
  assert.equal(allowed(txt, '/page'), true, 'testbot group, not *');
  assert.equal(allowed(txt, '/only-this'), false);
  assert.equal(allowed(txt, '/page', 'OtherBot'), false, 'other crawlers fall back to *');
  assert.equal(verdict(txt, '/only-this').agent, 'TestBot');
  assert.equal(verdict(txt, '/x', 'OtherBot').agent, '*');
});

test('2.2.1 a user-agent value written with a version still names the product token', () => {
  assert.equal(allowed('User-agent: testbot/2.0\nDisallow: /a\n', '/a'), false);
});

test('2.2.1 a token that matches no group, with no "*" group, has no rules', () => {
  const txt = 'User-agent: OtherBot\nDisallow: /\n';
  assert.equal(allowed(txt, '/anything'), true);
  assert.equal(verdict(txt, '/anything').agent, null);
});

test('2.2.1 several groups for the same token are merged into one', () => {
  const txt = 'User-agent: TestBot\nDisallow: /a\n\nUser-agent: *\nDisallow: /b\n\nUser-agent: testbot\nDisallow: /c\n';
  assert.equal(allowed(txt, '/a'), false);
  assert.equal(allowed(txt, '/c'), false);
  assert.equal(allowed(txt, '/b'), true, 'the * group does not join in once a named group exists');
  const stars = 'User-agent: *\nDisallow: /x\nUser-agent: *\nDisallow: /y\n';
  assert.equal(allowed(stars, '/x'), false);
  assert.equal(allowed(stars, '/y'), false);
});

test('2.1 consecutive user-agent lines share one group; a user-agent after rules starts a new one', () => {
  const txt = 'User-agent: AlphaBot\nUser-agent: TestBot\nDisallow: /shared\nUser-agent: BetaBot\nDisallow: /beta\n';
  assert.equal(allowed(txt, '/shared'), false);
  assert.equal(allowed(txt, '/shared', 'AlphaBot'), false);
  assert.equal(allowed(txt, '/beta'), true);
  assert.equal(allowed(txt, '/shared', 'BetaBot'), true);
});

test('2.1 rules before the first user-agent line belong to no group', () => {
  assert.equal(allowed('Disallow: /\nUser-agent: *\nDisallow: /x\n', '/page'), true);
});

test('2.2.2 longest match: the rule with the most octets decides', () => {
  const txt = 'User-agent: *\nDisallow: /shop\nAllow: /shop/public\nDisallow: /shop/public/drafts\n';
  assert.equal(allowed(txt, '/shop/cart'), false);
  assert.equal(allowed(txt, '/shop/public/item'), true);
  assert.equal(allowed(txt, '/shop/public/drafts/1'), false);
  assert.equal(verdict(txt, '/shop/public/item').rule, 'Allow: /shop/public (line 3)');
  // Order in the file does not matter.
  assert.equal(allowed('User-agent: *\nAllow: /shop/public\nDisallow: /shop\n', '/shop/public/x'), true);
});

test('2.2.2 when an allow and a disallow rule are equally long, allow wins', () => {
  assert.equal(allowed('User-agent: *\nDisallow: /page\nAllow: /page\n', '/page'), true);
  assert.equal(allowed('User-agent: *\nAllow: /page\nDisallow: /page\n', '/page'), true);
  assert.equal(allowed('User-agent: *\nDisallow: /p*e\nAllow: /pa*\n', '/page'), true, 'same octet count with wildcards');
});

test('2.2.3 "*" matches any run of characters, and a final "$" anchors the end', () => {
  const txt = 'User-agent: *\nDisallow: /*.pdf$\nDisallow: /private*/notes\nDisallow: /*?session=\n';
  assert.equal(allowed(txt, '/files/report.pdf'), false);
  assert.equal(allowed(txt, '/files/report.pdf?download=1'), true, '$ means the path must end there');
  assert.equal(allowed(txt, '/files/report.pdfx'), true);
  assert.equal(allowed(txt, '/private-2024/notes/a'), false);
  assert.equal(allowed(txt, '/private/notes'), false, '* can match nothing');
  assert.equal(allowed(txt, '/catalogue?session=abc'), false, 'the query is part of the matched path');
  assert.equal(allowed(txt, '/catalogue?page=2'), true);
  assert.equal(allowed('User-agent: *\nDisallow: /exact$\n', '/exact/more'), true);
  assert.equal(allowed('User-agent: *\nDisallow: /exact$\n', '/exact'), false);
  assert.equal(allowed('User-agent: *\nDisallow: /a.b\n', '/axb'), true, 'other regex characters are literal');
});

test('2.2.2 percent-encoding: unreserved characters compare decoded, others stay encoded, hex case ignored', () => {
  assert.equal(normalizePath('/%7Euser/%2f/%aa'), '/~user/%2F/%AA');
  assert.equal(allowed('User-agent: *\nDisallow: /%7Euser\n', '/~user/page'), false);
  assert.equal(allowed('User-agent: *\nDisallow: /~user\n', '/%7euser/page'), false);
  assert.equal(allowed('User-agent: *\nDisallow: /a%2fb\n', '/a%2Fb'), false, 'hex case does not matter');
  assert.equal(allowed('User-agent: *\nDisallow: /a%2Fb\n', '/a/b'), true, 'an encoded "/" is not a "/"');
  assert.equal(allowed('User-agent: *\nDisallow: /café\n', '/caf%C3%A9'), false, 'non-ASCII in a rule is UTF-8 encoded');
  assert.equal(allowed('User-agent: *\nDisallow: /caf%C3%A9\n', '/café'), false);
});

test('2.2.2 an empty Disallow (or Allow) matches nothing', () => {
  assert.equal(allowed('User-agent: *\nDisallow:\n', '/anything'), true);
  assert.equal(allowed('User-agent: *\nDisallow: /x\nAllow:\n', '/x'), false);
});

test('2.2 comments, blank lines, CRLF, a BOM and loose spacing are all handled', () => {
  const txt = '\ufeff# robots for site.test\r\n\r\nuser-AGENT :  TestBot   # us\r\n\r\n# still the same group\r\nDISALLOW:/secret # keep out\r\n\r\nallow : /secret/ok\r\n';
  assert.equal(allowed(txt, '/secret/x'), false);
  assert.equal(allowed(txt, '/secret/ok/1'), true);
  assert.equal(verdict(txt, '/secret/x').rule, 'Disallow: /secret (line 6)');
  assert.equal(allowed('User-agent: *\nDisallow: /a#b\n', '/a'), false, 'everything after # is a comment');
  assert.equal(allowed('User-agent: *\nnonsense line\nDisallow /missing-colon\nFoo: bar\nDisallow: /x\n', '/missing-colon'), true);
});

test('2.3.1 /robots.txt itself is always allowed', () => {
  assert.equal(allowed('User-agent: *\nDisallow: /\n', '/robots.txt'), true);
  assert.equal(allowed('User-agent: *\nDisallow: /\n', '/robots.txt?x=1'), false, 'only the exact path');
});

test('2.5 only the first 500 KiB are parsed; a rule cut by the limit is dropped', () => {
  const head = 'User-agent: *\nDisallow: /early\n';
  const pad = `#${'x'.repeat(1000)}\n`.repeat(Math.ceil((MAX_ROBOTS_BYTES - head.length) / 1002));
  const txt = `${head}${pad}Disallow: /late\n`;
  assert.ok(new TextEncoder().encode(txt).length > MAX_ROBOTS_BYTES);
  const p = parseRobots(txt);
  assert.equal(p.truncated, true);
  assert.equal(matchRobots(p, 'TestBot', 'https://site.test/early').allowed, false);
  assert.equal(matchRobots(p, 'TestBot', 'https://site.test/late').allowed, true);
  // A line straddling the limit is dropped, not read as a shorter rule.
  // The limit falls just after "Disallow: /cu", so a careless parser would read "Disallow: /cu".
  const straddle = `User-agent: *\n${'#'.repeat(MAX_ROBOTS_BYTES - 'User-agent: *\n'.length - 'Disallow: /cu'.length - 1)}\nDisallow: /cut-in-half\n`;
  assert.equal(new TextDecoder().decode(new TextEncoder().encode(straddle).subarray(MAX_ROBOTS_BYTES - 13, MAX_ROBOTS_BYTES)), 'Disallow: /cu');
  assert.equal(matchRobots(parseRobots(straddle), 'TestBot', 'https://site.test/cub').allowed, true);
  assert.equal(parseRobots(head).truncated, false);
});

test('Crawl-delay and Sitemap lines are read without ending the group', () => {
  const p = parseRobots('User-agent: TestBot\nCrawl-delay: 2.5\nSitemap: https://site.test/sitemap.xml\nDisallow: /x\n');
  assert.equal(p.groups.length, 1);
  assert.equal(p.groups[0].crawlDelay, 2.5);
  assert.deepEqual(p.sitemaps, ['https://site.test/sitemap.xml']);
  assert.equal(matchRobots(p, 'TestBot', 'https://site.test/x').allowed, false);
});
