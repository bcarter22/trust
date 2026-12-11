// SPDX-License-Identifier: MIT
// A small glob: **, *, ?, {a,b}. Paths are relative to cwd, with / separators. node_modules and
// dot-folders are never walked.
import { readdirSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

/** @param {string} glob */
export function globToRegExp(glob) {
  let re = ''; let i = 0;
  while (i < glob.length) {
    const c = glob[i];
    if (c === '*' && glob[i + 1] === '*') { re += glob[i + 2] === '/' ? '(?:.*/)?' : '.*'; i += glob[i + 2] === '/' ? 3 : 2; continue; }
    if (c === '*') re += '[^/]*';
    else if (c === '?') re += '[^/]';
    else if (c === '{') { const end = glob.indexOf('}', i); re += `(?:${glob.slice(i + 1, end).split(',').map((s) => s.replace(/[.+^$()|[\]\\]/g, '\\$&')).join('|')})`; i = end; }
    else re += c.replace(/[.+^$()|[\]\\]/g, '\\$&');
    i++;
  }
  return new RegExp(`^${re}$`);
}

/**
 * @param {string[]} patterns
 * @param {string} [cwd]
 * @returns {string[]} matching files, sorted
 */
export function glob(patterns, cwd = process.cwd()) {
  const out = new Set();
  for (const pat of patterns) {
    const p = pat.replace(/\\/g, '/').replace(/^\.\//, '');
    const base = p.split('/').filter((part, i, all) => all.slice(0, i + 1).every((x) => !/[*?{]/.test(x))).join('/');
    const re = globToRegExp(p);
    const walk = (dir) => {
      let entries;
      try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return; }
      for (const e of entries) {
        const abs = join(dir, e.name);
        const rel = relative(cwd, abs).split(sep).join('/');
        if (e.isDirectory()) { if (e.name !== 'node_modules' && !e.name.startsWith('.')) walk(abs); } else if (re.test(rel)) out.add(rel);
      }
    };
    if (!/[*?{]/.test(p)) { try { readdirSync(join(cwd, p)); walk(join(cwd, p)); } catch { out.add(p); } continue; }
    walk(join(cwd, base === p ? '' : base));
  }
  return [...out].sort();
}
