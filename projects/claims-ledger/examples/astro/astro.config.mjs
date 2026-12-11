// SPDX-License-Identifier: MIT
// Example only: add the integration to your Astro config (for example the privacy-first-astro-starter's).
import { defineConfig } from 'astro/config';
import claimsLedger from './claims-integration.mjs';

export default defineConfig({
  output: 'static',
  integrations: [claimsLedger({ ledger: 'claims.json' })],
});
