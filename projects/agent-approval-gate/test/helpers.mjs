// SPDX-License-Identifier: MIT
// Shared test fixtures. Keys are derived at test time from public phrases, so no private key or
// seed is stored in the repo. They are TEST keys: anyone can derive them.
// Temp repos only; git's GIT_* variables are cleared so a hook running these tests can never
// point them at the real repo.
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { generateKeyPair } from '../src/keys.mjs';

for (const k of Object.keys(process.env)) if (/^GIT_/i.test(k)) delete process.env[k];

export const SEED_PHRASE = 'agent-approval-gate test vector';
const seed = (label) => new Uint8Array(createHash('sha256').update(`${SEED_PHRASE}/${label}`).digest());

/** The approver's key pair. */
export const approverKeys = () => generateKeyPair(seed('approver'));
/** A key that is NOT on any allowlist (the "agent" signing for itself). */
export const agentKeys = () => generateKeyPair(seed('agent'));
/** The audit log's checkpoint key. */
export const checkpointKeys = () => generateKeyPair(seed('checkpoint'));

export const REPO = 'example/recipe-box';
export const BASE = 'a'.repeat(40);

export const DIFF_A = [
  'diff --git a/src/search.js b/src/search.js',
  'index 1111111111111111111111111111111111111111..2222222222222222222222222222222222222222 100644',
  '--- a/src/search.js',
  '+++ b/src/search.js',
  '@@ -1,2 +1,3 @@',
  ' export function search(recipes, q) {',
  '-  return recipes;',
  "+  return recipes.filter((r) => r.title.includes(q));",
  ' }',
  'diff --git a/README.md b/README.md',
  'index 3333333333333333333333333333333333333333..4444444444444444444444444444444444444444 100644',
  '--- a/README.md',
  '+++ b/README.md',
  '@@ -1 +1,2 @@',
  ' # recipe-box',
  '+Search by title.',
  '',
].join('\n');

/** The same change with one character different. */
export const DIFF_B = DIFF_A.replace('includes(q)', 'includes(Q)');

/** Run git in cwd; throws with stderr on failure. */
export function git(cwd, ...args) {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`);
  return r.stdout.trim();
}

export function write(dir, rel, text) {
  mkdirSync(dirname(join(dir, rel)), { recursive: true });
  writeFileSync(join(dir, rel), text);
}

/**
 * A bare "GitHub" remote whose main holds the approver allowlist, plus a work clone.
 * Returns { base, remote, work, clone(name), cleanup }.
 */
export async function remoteWithMain() {
  const base = mkdtempSync(join(tmpdir(), 'aag-'));
  const remote = join(base, 'remote.git');
  const work = join(base, 'work');
  git(base, 'init', '-q', '--bare', '-b', 'main', remote);
  git(base, 'init', '-q', '-b', 'main', work);
  setUser(work);
  const approver = await approverKeys();
  write(work, 'README.md', '# recipe-box\n');
  write(work, 'src/search.js', 'export function search(recipes, q) {\n  return recipes;\n}\n');
  write(work, '.github/approval-keys.json', JSON.stringify({ approvers: [{ name: 'Robin (approver)', publicKey: approver.publicKey }] }, null, 2) + '\n');
  git(work, 'add', '-A');
  git(work, 'commit', '-qm', 'start');
  git(work, 'remote', 'add', 'origin', remote);
  git(work, 'push', '-q', '-u', 'origin', 'main');
  return {
    base,
    remote,
    work,
    clone(name) {
      const dir = join(base, name);
      git(base, 'clone', '-q', remote, dir);
      setUser(dir);
      return dir;
    },
    cleanup: () => rmSync(base, { recursive: true, force: true }),
  };
}

export function setUser(dir) {
  git(dir, 'config', 'user.email', 'tester@example.invalid');
  git(dir, 'config', 'user.name', 'Tester');
  git(dir, 'config', 'commit.gpgsign', 'false');
  git(dir, 'config', 'core.autocrlf', 'false');
}
