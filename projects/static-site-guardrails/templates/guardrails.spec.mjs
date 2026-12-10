// SPDX-License-Identifier: MIT
// Ready-to-copy Playwright spec: runs all four guardrail checks on every configured page at every
// configured viewport width.
//
// To use it in your own site:
//   1. Copy this file into your Playwright tests folder.
//   2. Point the two imports below at where you keep lib/config.mjs and lib/checks.mjs.
//   3. Write a guardrails.config.mjs (see README) with `pages` and `widths`.
//   4. Set `use.baseURL` in playwright.config to the URL your built site is served on.
// The config file is ./guardrails.config.mjs, or the file named by GUARDRAILS_CONFIG.

import { test, expect } from '@playwright/test';
import { loadConfig } from '../lib/config.mjs';
import { axeViolations, consoleErrors, cookiesSet, thirdPartyRequests } from '../lib/checks.mjs';

const config = await loadConfig(process.env.GUARDRAILS_CONFIG);

for (const width of config.widths) {
  for (const path of config.pages) {
    test(`guardrails: ${path} at ${width}px`, async ({ page, context, baseURL }) => {
      await page.setViewportSize({ width, height: 900 });
      const requests = thirdPartyRequests(page, baseURL, { allow: config.allow });
      const errors = consoleErrors(page);

      await page.goto(path, { waitUntil: 'networkidle' });

      expect.soft(requests.found(), 'third-party requests').toEqual([]);
      expect.soft(await cookiesSet(context), 'cookies set').toEqual([]);
      expect.soft(await axeViolations(page, { tags: config.axeTags }), 'axe violations').toEqual([]);
      expect.soft(errors.found(), 'console errors').toEqual([]);
    });
  }
}
