// SPDX-License-Identifier: MIT
// Fixtures are written at test time into temp folders; every number and source in them is made up.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { main } from '../bin/claims.mjs';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

const made = [];
export function tempDir() { const d = mkdtempSync(join(tmpdir(), 'claims-')); made.push(d); return d; }
export function cleanup() { for (const d of made.splice(0)) rmSync(d, { recursive: true, force: true }); }

/** write { 'a/b.md': 'text', 'claims.json': {...} } (objects are written as JSON) */
export function put(root, files) {
  for (const [rel, v] of Object.entries(files)) {
    const p = join(root, rel);
    mkdirSync(dirname(p), { recursive: true });
    writeFileSync(p, typeof v === 'string' ? v : `${JSON.stringify(v, null, 2)}\n`);
  }
  return root;
}

/** a small fictional ledger */
export const LEDGER = Object.freeze({
  'tests.total': { value: 293, source: 'npm test (fixture)', date: '2026-12-01' },
  'users.monthly': { value: 1234, source: 'https://example.com/stats', date: '2026-11-15', note: 'made up for tests' },
});
export const entry = (value, extra = {}) => ({ value, source: 'fixture', date: '2026-12-01', ...extra });

/** run the CLI in-process */
export async function cli(cwd, ...argv) {
  const lines = [];
  const code = await main(argv, { log: (s) => lines.push(s), cwd, now: new Date('2026-12-11T00:00:00Z') });
  return { code, out: lines.join('\n') };
}
