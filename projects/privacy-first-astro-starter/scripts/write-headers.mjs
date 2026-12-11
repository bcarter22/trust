#!/usr/bin/env node
// SPDX-License-Identifier: MIT
// Write the security headers from headers.config.mjs into every host's format.
//   node scripts/write-headers.mjs          write the files
//   node scripts/write-headers.mjs --check  only report files that differ (exit 1)
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { OUTPUTS } from '../lib/headers.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const check = process.argv.includes('--check');
let stale = 0;
for (const [rel, render] of Object.entries(OUTPUTS)) {
  const file = join(ROOT, rel);
  const want = render();
  const have = existsSync(file) ? readFileSync(file, 'utf8').replace(/\r\n/g, '\n') : null;
  if (have === want) continue;
  if (check) {
    console.log(`headers: ${rel} differs from headers.config.mjs (run npm run headers)`);
    stale++;
  } else {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, want);
    console.log(`headers: wrote ${rel}`);
  }
}
process.exitCode = stale ? 1 : 0;
