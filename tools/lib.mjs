// SPDX-License-Identifier: MIT
// Shared helpers for the repo tools. Node built-ins only.

import { readdirSync, readFileSync, lstatSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

/** True when the module with this import.meta.url is the script node was started with. */
export const isMain = (metaUrl) => Boolean(process.argv[1]) && metaUrl === pathToFileURL(process.argv[1]).href;

/** Absolute path of the repo root (the folder that holds tools/). */
export const REPO_ROOT = fileURLToPath(new URL('..', import.meta.url)).replace(/[\\/]$/, '');

/** Turn a path into forward-slash form. */
export const toPosix = (p) => p.split(sep).join('/');

/**
 * Convert a glob to a RegExp that matches a whole forward-slash relative path.
 *   **  any number of path segments (including none)
 *   *   any characters except '/'
 *   ?   one character except '/'
 * Everything else is literal. Matching is case-sensitive.
 */
export function globToRegExp(glob) {
  let re = '';
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === '*') {
      if (glob[i + 1] === '*') {
        i++;
        if (glob[i + 1] === '/') {
          i++;
          re += '(?:.*/)?';
        } else {
          re += '.*';
        }
      } else {
        re += '[^/]*';
      }
    } else if (c === '?') {
      re += '[^/]';
    } else {
      re += c.replace(/[.+^${}()|[\]\\]/g, '\\$&');
    }
  }
  return new RegExp(`^${re}$`);
}

/** True if the string holds glob characters. */
export const isGlob = (s) => /[*?]/.test(s);

/**
 * List every file under dir (relative, forward slashes), sorted.
 * Symlinks are reported separately and never followed.
 * Folders whose name is in skipDirs are not entered.
 */
export function walk(dir, { skipDirs = [] } = {}) {
  const files = [];
  const links = [];
  const visit = (abs) => {
    for (const name of readdirSync(abs)) {
      const full = join(abs, name);
      const st = lstatSync(full);
      const rel = toPosix(relative(dir, full));
      if (st.isSymbolicLink()) links.push(rel);
      else if (st.isDirectory()) {
        if (!skipDirs.includes(name)) visit(full);
      } else if (st.isFile()) files.push(rel);
    }
  };
  visit(dir);
  return { files: files.sort(), links: links.sort() };
}

/** A file is treated as binary if its first 8 KB hold a NUL byte. */
export function isBinaryBuffer(buf) {
  const n = Math.min(buf.length, 8192);
  for (let i = 0; i < n; i++) if (buf[i] === 0) return true;
  return false;
}

export const isBinaryFile = (abs) => isBinaryBuffer(readFileSync(abs));

/** The project folders under <root>/projects (names only, sorted). */
export function projectNames(root) {
  try {
    return readdirSync(join(root, 'projects'), { withFileTypes: true })
      .filter((d) => d.isDirectory() && !d.name.startsWith('.'))
      .map((d) => d.name)
      .sort();
  } catch {
    return [];
  }
}

/** Projects the checks leave alone for now. */
export const IGNORED_PROJECTS = ['sentry-sam'];

/** True when running under a CI service. */
export const inCI = (env = process.env) => env.CI === 'true' || env.GITHUB_ACTIONS === 'true';
