// SPDX-License-Identifier: MIT
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = fileURLToPath(new URL('..', import.meta.url));
export const DIST = join(ROOT, 'dist');

/** Every file in dist/, as posix paths. Fails loudly if the site has not been built. */
export function distFiles() {
  if (!existsSync(join(DIST, 'index.html'))) throw new Error('dist/ is empty: run `npm run build` (npm test builds first)');
  const out = [];
  const walk = (d) => {
    for (const n of readdirSync(d).sort()) {
      const p = join(d, n);
      if (statSync(p).isDirectory()) walk(p);
      else out.push(relative(DIST, p).split(sep).join('/'));
    }
  };
  walk(DIST);
  return out;
}

export const readDist = (rel) => readFileSync(join(DIST, rel), 'utf8');
export const htmlPages = () => distFiles().filter((f) => f.endsWith('.html'));
