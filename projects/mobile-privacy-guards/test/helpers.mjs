// SPDX-License-Identifier: MIT
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const FIX = fileURLToPath(new URL('./fixtures/', import.meta.url));

/** Collects what a CLI prints. */
export function capture() {
  const lines = [];
  return { out: { log: (l) => lines.push(String(l)), error: (l) => lines.push(String(l)) }, text: () => lines.join('\n'), lines };
}

/** A temp folder holding the given files ({ 'a/b.ts': '…' }); call cleanup() when done. */
export function tree(files) {
  const root = mkdtempSync(join(tmpdir(), 'mpg-'));
  for (const [rel, body] of Object.entries(files)) {
    const p = join(root, rel);
    mkdirSync(dirname(p), { recursive: true });
    writeFileSync(p, typeof body === 'string' ? body : JSON.stringify(body, null, 2));
  }
  return { root, path: (rel) => join(root, rel), cleanup: () => rmSync(root, { recursive: true, force: true }) };
}
