// SPDX-License-Identifier: MIT
// Each bad page must fail exactly the check it was built to fail, with the expected reason, and
// pass the other three. The good site is covered by templates/guardrails.spec.mjs.
// Every test also proves it stayed on this machine: no request may leave 127.0.0.1.

import { test, expect } from '@playwright/test';
import { axeViolations, consoleErrors, cookiesSet, thirdPartyRequests } from '../../lib/checks.mjs';

const BAD = 'http://127.0.0.1:4411';
const THIRD_PARTY = 'http://127.0.0.1:4412';

let offMachine;
test.beforeEach(async ({ context }) => {
  offMachine = [];
  context.on('request', (req) => {
    const { protocol, hostname } = new URL(req.url());
    if (!['data:', 'blob:', 'about:'].includes(protocol) && hostname !== '127.0.0.1') offMachine.push(req.url());
  });
});
test.afterEach(() => {
  expect(offMachine, 'requests that left 127.0.0.1').toEqual([]);
});

/** Open a page with all four checks attached; return every check's findings. */
async function runAll(page, context, path, { allow = [] } = {}) {
  const requests = thirdPartyRequests(page, BAD, { allow });
  const errors = consoleErrors(page);
  await page.goto(`${BAD}${path}`, { waitUntil: 'networkidle' });
  return {
    thirdParty: requests.found(),
    cookies: await cookiesSet(context),
    axe: await axeViolations(page),
    console: errors.found(),
  };
}

test('third-party script: caught, with its URL; the other checks pass', async ({ page, context }) => {
  const r = await runAll(page, context, '/third-party.html');
  expect(r.thirdParty).toEqual([{ url: `${THIRD_PARTY}/tracker.js`, type: 'script' }]);
  expect(await page.evaluate(() => window.exampleTrackerLoaded)).toBe(true);
  expect(r.cookies).toEqual([]);
  expect(r.axe).toEqual([]);
  expect(r.console).toEqual([]);
});

test('third-party script: passes when its origin is on the allow list', async ({ page, context }) => {
  const r = await runAll(page, context, '/third-party.html', { allow: [THIRD_PARTY] });
  expect(r.thirdParty).toEqual([]);
});

test('cookie set by script: caught by name (never by value); the other checks pass', async ({ page, context }) => {
  const r = await runAll(page, context, '/cookie.html');
  expect(r.cookies).toEqual([{ name: 'visitor_id', domain: '127.0.0.1', path: '/' }]);
  expect(JSON.stringify(r.cookies)).not.toContain('example');
  expect(r.thirdParty).toEqual([]);
  expect(r.axe).toEqual([]);
  expect(r.console).toEqual([]);
});

test('image without alt text: caught as axe rule image-alt; the other checks pass', async ({ page, context }) => {
  const r = await runAll(page, context, '/no-alt.html');
  expect(r.axe.map((v) => v.id)).toEqual(['image-alt']);
  expect(r.axe[0].targets).toEqual(['img']);
  expect(r.thirdParty).toEqual([]);
  expect(r.cookies).toEqual([]);
  expect(r.console).toEqual([]);
});

test('console.error: caught with its message; the other checks pass', async ({ page, context }) => {
  const r = await runAll(page, context, '/console-error.html');
  expect(r.console).toEqual(['console.error: example failure from console-error.html']);
  expect(r.thirdParty).toEqual([]);
  expect(r.cookies).toEqual([]);
  expect(r.axe).toEqual([]);
});

test('uncaught page errors count as console errors', async ({ page }) => {
  const errors = consoleErrors(page);
  await page.goto(`${BAD}/cookie.html`);
  await page.evaluate(() => setTimeout(() => { throw new Error('thrown on purpose'); }, 0));
  await expect.poll(() => errors.found()).toEqual(['uncaught: thrown on purpose']);
});
