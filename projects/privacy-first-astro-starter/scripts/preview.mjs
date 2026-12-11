#!/usr/bin/env node
// SPDX-License-Identifier: MIT
// Preview the built site with Astro's own preview server (telemetry off).
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const astro = fileURLToPath(new URL('./astro.mjs', import.meta.url));
process.exitCode = spawnSync(process.execPath, [astro, 'preview', ...process.argv.slice(2)], { stdio: 'inherit' }).status ?? 1;
