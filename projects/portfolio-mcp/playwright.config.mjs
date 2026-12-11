// SPDX-License-Identifier: MIT
// Runs static-site-guardrails' ready-made spec against dist-guardrails/. Started by scripts/guardrails.mjs,
// which sets GUARDRAILS_DIR. A plain object on purpose: @playwright/test lives in the guardrails project.
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const guardrails = process.env.GUARDRAILS_DIR;
if (!guardrails) throw new Error('run this through scripts/guardrails.mjs (npm run guardrails)');
const PORT = Number(process.env.GUARDRAILS_PORT || 4433);

process.env.GUARDRAILS_CONFIG = here('./guardrails.config.mjs');

export default {
  testDir: join(guardrails, 'templates'),
  testMatch: ['guardrails.spec.mjs'],
  outputDir: here('./test-results'),
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  reporter: 'list',
  use: { browserName: 'chromium', baseURL: `http://127.0.0.1:${PORT}/` },
  webServer: {
    command: `node "${join(guardrails, 'lib', 'serve.mjs')}" "${here('./dist-guardrails')}" ${PORT}`,
    url: `http://127.0.0.1:${PORT}/connect.html`,
    reuseExistingServer: false,
    timeout: 15_000,
  },
};
