// SPDX-License-Identifier: MIT
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = fileURLToPath(new URL('..', import.meta.url));
export const FIXTURES = join(ROOT, 'test', 'fixtures');
/** a synthetic fixture log by name (test/fixtures/<name>.apexlog) */
export const fixture = (name) => readFileSync(join(FIXTURES, `${name}.apexlog`), 'utf8');
export const fixtureNames = () => readdirSync(FIXTURES).filter((f) => f.endsWith('.apexlog')).map((f) => f.replace(/\.apexlog$/, '')).sort();
for (const k of Object.keys(process.env)) if (k.startsWith('GIT_')) delete process.env[k];
