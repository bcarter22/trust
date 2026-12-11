// SPDX-License-Identifier: MIT
// Runs static-site-guardrails' ready-to-copy spec against the walk-in depot.
// Plain object on purpose: @playwright/test is installed in projects/static-site-guardrails, and the
// spec imports it from there. Run it through tools/site-check.mjs, which sets everything up.
//   SITE_URL unset: serve site/dist on 127.0.0.1:4420 and check that.
//   SITE_URL set:   check the live site at that URL instead (no local server).
import { fileURLToPath } from 'node:url';

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const PORT = 4420;
const live = process.env.SITE_URL;

process.env.GUARDRAILS_CONFIG = here('./guardrails.config.mjs');

export default {
  testDir: here('../projects/static-site-guardrails/templates'),
  testMatch: ['guardrails.spec.mjs'],
  outputDir: here('./test-results'),
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  reporter: process.env.CI ? 'line' : 'list',
  use: { browserName: 'chromium', baseURL: live || `http://127.0.0.1:${PORT}/` },
  webServer: live
    ? undefined
    : {
        command: `node projects/static-site-guardrails/lib/serve.mjs site/dist ${PORT}`,
        cwd: here('..'),
        url: `http://127.0.0.1:${PORT}/index.html`,
        reuseExistingServer: false,
        timeout: 15_000,
      },
};
