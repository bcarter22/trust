// SPDX-License-Identifier: MIT
// Fixture repositories, built at test time with a real git. Every GIT_* variable is cleared first, so a
// test run inside a git hook (where git sets GIT_DIR, GIT_INDEX_FILE, ...) can't touch the outer repo.
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync, chmodSync, lstatSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

for (const k of Object.keys(process.env)) if (k.startsWith('GIT_')) delete process.env[k];
/* no user or system config leaks into fixtures; a fixed identity for commits */
const ENV = {
  ...process.env,
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_CONFIG_GLOBAL: process.platform === 'win32' ? 'NUL' : '/dev/null',
  GIT_AUTHOR_NAME: 'Fixture', GIT_AUTHOR_EMAIL: 'fixture@example.invalid',
  GIT_COMMITTER_NAME: 'Fixture', GIT_COMMITTER_EMAIL: 'fixture@example.invalid',
};

/** run git in a fixture; returns { code, out } */
export function git(cwd, ...args) {
  const r = spawnSync('git', args, { cwd, env: ENV, encoding: 'utf8' });
  return { code: r.status, out: `${r.stdout}${r.stderr}` };
}

const made = [];
/** a fresh temp folder (removed by cleanup()) */
export function tempDir(prefix = 'cs-') {
  const d = mkdtempSync(join(tmpdir(), prefix));
  made.push(d);
  return d;
}
export function cleanup() { for (const d of made.splice(0)) rmSync(d, { recursive: true, force: true }); }

/** write files ({ 'a/b.txt': 'text' }), creating folders */
export function put(root, files) {
  for (const [rel, text] of Object.entries(files)) {
    const p = join(root, rel);
    mkdirSync(dirname(p), { recursive: true });
    writeFileSync(p, text);
  }
}

/** a git repository with one committed file (README.md) */
export function repo(files = {}) {
  const d = tempDir();
  git(d, 'init', '-q', '-b', 'main');
  git(d, 'config', 'core.autocrlf', 'false');
  put(d, { 'README.md': '# fixture\n', ...files });
  git(d, 'add', '-A');
  git(d, 'commit', '-q', '-m', 'init');
  return d;
}

/** an executable shell hook that touches a marker file outside the repo when it runs */
export function hookScript(marker) {
  return `#!/bin/sh\necho ran > "${marker.split(sep).join('/')}"\n`;
}
export function writeExecutable(path, text) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
  chmodSync(path, 0o755);
}

/**
 * Make a link to a directory. Real symlinks where the OS allows them; on Windows without that
 * privilege, a junction (Node reports both as symbolic links). Returns false if neither works.
 */
export function linkDir(target, path) {
  for (const type of ['dir', 'junction']) {
    try { symlinkSync(target, path, type); return true; } catch { /* next */ }
  }
  return false;
}
/** a file symlink; false where the OS refuses (Windows without the privilege) */
export function linkFile(target, path) {
  try { symlinkSync(target, path, 'file'); return true; } catch { return false; }
}

/** every file under root (not following links) with its SHA-256, for "nothing else changed" checks */
export function snapshot(root, skip = new Set(['.git'])) {
  const out = {};
  const walk = (dir) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (skip.has(e.name)) continue;
      const p = join(dir, e.name);
      const rel = relative(root, p).split(sep).join('/');
      if (e.isSymbolicLink()) out[rel] = 'link';
      else if (e.isDirectory()) walk(p);
      else out[rel] = createHash('sha256').update(readFileSync(p)).digest('hex');
    }
  };
  walk(root);
  return out;
}

export const exists = (p) => { try { lstatSync(p); return true; } catch { return false; } };
export const paths = (list) => list.map((x) => x.path).sort();
