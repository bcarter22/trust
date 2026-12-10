// SPDX-License-Identifier: MIT
// Self-test setup. Everything runs on 127.0.0.1; nothing here reaches the internet.
//   4410  example/good          the site under test for the ready-to-copy template
//   4411  example/bad           pages that each break one check
//   4412  example/third-party   a "third-party" origin: same machine, different port

import { defineConfig } from '@playwright/test';
import { fileURLToPath } from 'node:url';

export const PORTS = { good: 4410, bad: 4411, thirdParty: 4412 };

// The template spec reads its pages and widths from this config file.
process.env.GUARDRAILS_CONFIG = fileURLToPath(new URL('./test/fixtures/good.config.mjs', import.meta.url));

// readyPath must return 2xx: Playwright does not treat a 404 as "server is up".
const server = (folder, port, readyPath = '/') => ({
  command: `node lib/serve.mjs ${folder} ${port}`,
  url: `http://127.0.0.1:${port}${readyPath}`,
  reuseExistingServer: false,
  timeout: 15_000,
});

export default defineConfig({
  testDir: '.',
  testMatch: ['test/browser/**/*.spec.mjs', 'templates/guardrails.spec.mjs'],
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  reporter: process.env.CI ? 'line' : 'list',
  use: {
    browserName: 'chromium',
    baseURL: `http://127.0.0.1:${PORTS.good}`,
  },
  webServer: [
    server('example/good', PORTS.good),
    server('example/bad', PORTS.bad, '/cookie.html'),
    server('example/third-party', PORTS.thirdParty, '/tracker.js'),
  ],
});
