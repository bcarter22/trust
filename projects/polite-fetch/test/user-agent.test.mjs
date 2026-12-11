// SPDX-License-Identifier: MIT
// polite-fetch only runs as an honest, contactable crawler.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPoliteFetcher } from '../lib/fetcher.mjs';
import { PoliteFetchConfigError } from '../lib/errors.mjs';
import { CONTACT, UA, fetcher, host, robots } from './helpers.mjs';

const refuses = (opts, pattern) => assert.throws(() => createPoliteFetcher(opts), (e) => e instanceof PoliteFetchConfigError && pattern.test(e.message));

test('a blank or missing user-agent is refused', () => {
  refuses({ contactUrl: CONTACT }, /userAgent is required/);
  refuses({ userAgent: '   ', contactUrl: CONTACT }, /userAgent is required/);
  refuses(undefined, /options are required/);
});

test('a browser or another crawler\'s user-agent is refused', () => {
  refuses({ userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131 Safari/537.36', contactUrl: CONTACT }, /Token\/version/);
  for (const ua of ['Mozilla/5.0', 'Chrome/131.0', 'Safari', 'Googlebot/2.1', 'Googlebot-Image', 'bingbot/2.0', 'GPTBot/1.0', 'ClaudeBot']) {
    refuses({ userAgent: ua, contactUrl: CONTACT }, /looks like a browser or another crawler/);
  }
});

test('the product token must be letters, "_" and "-" (RFC 9309), and honest names are accepted', () => {
  refuses({ userAgent: 'Recipe Bot', contactUrl: CONTACT }, /Token\/version/);
  refuses({ userAgent: 'Bot2000', contactUrl: CONTACT }, /letters/);
  for (const ua of ['RecipeBot', 'RecipeBot/1.2', 'KnowledgeBot/3', 'Cooperative_Bot', 'my-crawler/0.1']) {
    assert.doesNotThrow(() => createPoliteFetcher({ userAgent: ua, contactUrl: CONTACT }), ua);
  }
});

test('a contact URL is required and must be http(s) or mailto', () => {
  refuses({ userAgent: UA }, /contactUrl is required/);
  refuses({ userAgent: UA, contactUrl: 'call me' }, /contactUrl/);
  refuses({ userAgent: UA, contactUrl: 'javascript:alert(1)' }, /contactUrl/);
  assert.equal(createPoliteFetcher({ userAgent: UA, contactUrl: 'mailto:bots@example.test' }).userAgent, 'TestBot/1.0 (+mailto:bots@example.test)');
});

test('there is no switch to ignore robots.txt, rotate proxies or change the user-agent', () => {
  refuses({ userAgent: UA, contactUrl: CONTACT, ignoreRobots: true }, /always obeyed.*not even for testing/);
  refuses({ userAgent: UA, contactUrl: CONTACT, proxies: ['x'] }, /proxy rotation/);
  refuses({ userAgent: UA, contactUrl: CONTACT, rotateUserAgent: true }, /never changes or disguises/);
  refuses({ userAgent: UA, contactUrl: CONTACT, retries: 9 }, /unknown option "retries"/);
  refuses({ userAgent: UA, contactUrl: CONTACT, minDelayMs: -1 }, /minDelayMs/);
  refuses({ userAgent: UA, contactUrl: CONTACT, maxConcurrencyPerHost: 0 }, /maxConcurrencyPerHost/);
});

test('a per-request User-Agent header is refused; every request (robots.txt included) carries the real one', async () => {
  const h = await host({ '/robots.txt': robots('User-agent: TestBot\nDisallow: /not-for-testbot\n\nUser-agent: *\nDisallow: /\n') });
  try {
    const f = fetcher();
    await assert.rejects(f.fetch(`${h.origin}/a`, { headers: { 'User-Agent': 'Mozilla/5.0' } }), PoliteFetchConfigError);
    assert.equal(h.hits('/a'), 0);
    const res = await f.fetch(`${h.origin}/a`);
    assert.equal(res.status, 200, 'the TestBot group applies, not the * group');
    assert.equal(f.userAgent, `TestBot/1.0 (+${CONTACT})`);
    assert.deepEqual([...new Set(h.log.map((l) => l.ua))], [`TestBot/1.0 (+${CONTACT})`]);
    assert.equal((await f.check(`${h.origin}/not-for-testbot`)).allowed, false);
  } finally { await h.close(); }
});
