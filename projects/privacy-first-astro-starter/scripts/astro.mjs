#!/usr/bin/env node
// SPDX-License-Identifier: MIT
// Run the Astro CLI with its telemetry switched off, so building the site makes no network calls.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const bin = fileURLToPath(new URL('../node_modules/astro/bin/astro.mjs', import.meta.url));
if (!existsSync(bin)) {
  console.error('astro is not installed: run npm ci');
  process.exit(1);
}
const env = { ...process.env, ASTRO_TELEMETRY_DISABLED: '1' };
const r = spawnSync(process.execPath, [bin, ...process.argv.slice(2)], { stdio: 'inherit', env });
process.exitCode = r.status ?? 1;
