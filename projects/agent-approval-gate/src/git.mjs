// SPDX-License-Identifier: MIT
// The one way this package asks git for a diff. The approver's side and the checking side must
// produce byte-identical text, so every option that changes git's output is pinned here, and
// approval files (.approvals/) are left out: they are added after the change they approve.

import { spawnSync } from 'node:child_process';

export const APPROVALS_DIR = '.approvals';
export const KEYS_FILE = '.github/approval-keys.json';
export const DIFF_CONFIG = [
  '-c', 'core.quotepath=false',
  '-c', 'diff.noprefix=false',
  '-c', 'diff.mnemonicPrefix=false',
  '-c', 'diff.relative=false',
  '-c', 'diff.external=',
];
export const DIFF_FLAGS = ['--no-ext-diff', '--no-textconv', '--no-color', '--no-renames', '--binary', '--full-index', '--src-prefix=a/', '--dst-prefix=b/'];
export const PATHSPEC = ['--', '.', `:(exclude)${APPROVALS_DIR}`];

/** Run git in dir. Returns { status, stdout, stderr }. */
export function git(dir, args, { env = process.env, input } = {}) {
  const r = spawnSync('git', args, { cwd: dir, encoding: 'utf8', env, input, maxBuffer: 256 * 1024 * 1024 });
  if (r.error) throw r.error;
  return r;
}

function must(dir, args, what) {
  const r = git(dir, args);
  if (r.status !== 0) throw new Error(`${what}: ${(r.stderr || r.stdout).trim() || `git exited ${r.status}`}`);
  return r.stdout;
}

/** Full commit id for a revision. */
export const commitOf = (dir, rev) => must(dir, ['rev-parse', '--verify', '--quiet', `${rev}^{commit}`], `no such commit: ${rev}`).trim();

/** The best common ancestor of two commits. */
export const mergeBase = (dir, a, b) => must(dir, ['merge-base', a, b], `no common ancestor of ${a} and ${b}`).trim();

/** Diff between two commits (tree to tree), approvals left out. */
export const rangeDiff = (dir, base, head) => must(dir, [...DIFF_CONFIG, 'diff', ...DIFF_FLAGS, base, head, ...PATHSPEC], 'git diff');

/** Diff of what is staged against HEAD, approvals left out. */
export const stagedDiff = (dir) => must(dir, [...DIFF_CONFIG, 'diff', '--cached', ...DIFF_FLAGS, 'HEAD', ...PATHSPEC], 'git diff --cached');

/** A file's content at a revision, or null if it is not there. */
export function showFile(dir, rev, path) {
  const r = git(dir, ['show', `${rev}:${path}`]);
  return r.status === 0 ? r.stdout : null;
}

/** [{ status, path }] changed between two commits under one folder (approvals included). */
export function changedUnder(dir, base, head, folder) {
  const out = must(dir, ['-c', 'core.quotepath=false', 'diff', '--name-status', '--no-renames', base, head, '--', folder], 'git diff --name-status');
  return out.split('\n').filter(Boolean).map((l) => {
    const [status, ...rest] = l.split('\t');
    return { status, path: rest.join('\t') };
  });
}

/** Per-file +/- line counts for a diff, for the human summary. */
export function summarize(diffText) {
  const files = [];
  let cur = null;
  for (const line of String(diffText).replace(/\r\n?/g, '\n').split('\n')) {
    const m = /^diff --git a\/(.*) b\/(.*)$/.exec(line);
    if (m) {
      cur = { path: m[2], added: 0, removed: 0, binary: false };
      files.push(cur);
    } else if (cur && line.startsWith('+') && !line.startsWith('+++ ')) cur.added++;
    else if (cur && line.startsWith('-') && !line.startsWith('--- ')) cur.removed++;
    else if (cur && line.startsWith('GIT binary patch')) cur.binary = true;
  }
  return files;
}
