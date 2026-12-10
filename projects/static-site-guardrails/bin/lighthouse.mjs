#!/usr/bin/env node
// SPDX-License-Identifier: MIT
// Run Lighthouse on the configured pages, in mobile and desktop modes, against the BUILT site.
//
//   node bin/lighthouse.mjs [--config guardrails.config.mjs]
//
// Serves config.dist on 127.0.0.1:<lighthouse.port>, opens Playwright's Chromium in headless mode,
// prints scores and page weight for every page and mode, and exits 1 if any score falls below
// lighthouse.thresholds. This is a manual / optional CI step, not part of `npm test`: it is slow
// and its performance scores depend on the machine.

import { parseArgs } from 'node:util';
import { existsSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import lighthouse from 'lighthouse';
import desktopConfig from 'lighthouse/core/config/desktop-config.js';
import { launch } from 'chrome-launcher';
import { chromium } from '@playwright/test';
import { loadConfig } from '../lib/config.mjs';
import { serve } from '../lib/serve.mjs';
import { CATEGORIES, evaluateThresholds, formatFailure, pageWeight } from '../lib/thresholds.mjs';

export async function runLighthouse(cfg, log = console.log) {
  if (!existsSync(cfg.dist)) throw new Error(`no build folder at ${cfg.dist}; build the site first`);
  const port = cfg.lighthouse.port;
  const server = await serve(cfg.dist, port);
  const chrome = await launch({ chromePath: chromium.executablePath(), chromeFlags: ['--headless=new'] });
  const results = [];
  try {
    for (const path of cfg.pages) {
      for (const [mode, config] of [['mobile', undefined], ['desktop', desktopConfig]]) {
        const url = new URL(path, `http://127.0.0.1:${port}`).href;
        const { lhr } = await lighthouse(url, { port: chrome.port, output: 'json', logLevel: 'error' }, config);
        const scores = Object.fromEntries(CATEGORIES.map((c) => [c, lhr.categories[c]?.score ?? null]));
        const weight = pageWeight(lhr.audits['network-requests']?.details?.items || []);
        results.push({ page: path, mode, scores, weight });
        const s = CATEGORIES.map((c) => `${c} ${scores[c] === null ? '-' : Math.round(scores[c] * 100)}`).join(', ');
        log(`lighthouse: ${path} [${mode}] ${s} | ${(weight.totalBytes / 1024).toFixed(1)} KB total, ` +
          `${(weight.nonImageBytes / 1024).toFixed(1)} KB excluding images, ${weight.requests} request(s)`);
      }
    }
  } finally {
    await chrome.kill();
    await new Promise((ok) => server.close(ok));
  }
  return { results, failures: evaluateThresholds(results, cfg.lighthouse.thresholds) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { values } = parseArgs({ options: { config: { type: 'string' } } });
  try {
    const cfg = await loadConfig(values.config);
    const { failures } = await runLighthouse(cfg);
    for (const f of failures) console.log(`lighthouse: BELOW THRESHOLD ${formatFailure(f)}`);
    console.log(failures.length ? `lighthouse: ${failures.length} score(s) below threshold` : 'lighthouse: all scores meet the thresholds');
    process.exitCode = failures.length ? 1 : 0;
  } catch (e) {
    console.error(`lighthouse: ${e.message}`);
    process.exitCode = 2;
  }
}
