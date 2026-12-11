#!/usr/bin/env node
// SPDX-License-Identifier: MIT
// Commit what you staged, but only after the tests pass and a secret scan is clean; then push.
//
//   node bin/gated-push.mjs --test "<command>" -m "<message>"
//                           [--no-push] [--require-secret-scan] [--allow-branch <name>]...
//                           [--require-approval <dir>]
//
// Order:
//   1. check this is a git repo on a named branch (not a detached HEAD)
//   2. refuse main/master unless --allow-branch names it
//   3. refuse if nothing is staged (this tool never runs `git add`: you choose what goes in)
//   4. run the test command (with git's GIT_* variables removed); stop if it fails
//   5. print the staged files and a diff stat
//   6. secret scan of the staged changes with gitleaks, if it is on PATH; if it is missing, warn,
//      or stop when --require-secret-scan is set
//   6b. with --require-approval <dir>: a person must have signed off on this exact staged diff.
//      The check is delegated to agent-approval-gate (`aag verify --staged --approvals <dir>`);
//      if it rejects, or the verifier cannot be found, nothing is committed
//   7. commit with your message (your git hooks still run)
//   8. push the current branch to origin (skipped with --no-push)
//
// Exit codes (one per reason, so scripts and agents can tell them apart):
export const EXIT = {
  OK: 0,
  USAGE: 2,
  NOT_A_REPO: 3,
  PROTECTED_BRANCH: 4,
  NOTHING_STAGED: 5,
  TESTS_FAILED: 6,
  SECRETS_FOUND: 7,
  SCANNER_MISSING: 8,
  COMMIT_FAILED: 9,
  PUSH_FAILED: 10,
  SCANNER_ERROR: 11,
  NOT_APPROVED: 12,
  VERIFIER_MISSING: 13,
};
// The gitleaks command can be replaced with GATED_PUSH_GITLEAKS (a program name, or a .mjs/.js file
// that is run with node). The tests use this; you normally don't need it.
// Likewise GATED_PUSH_AAG names the approval verifier (default: `aag` on PATH, from
// agent-approval-gate; a path to its bin/aag.mjs works too).

import { spawnSync } from 'node:child_process';
import { parseArgs } from 'node:util';
import { envWithoutGit, git, isMain, runCommand } from '../lib/run.mjs';

export const PROTECTED = ['main', 'master'];

const program = (name) => (/\.(m?js)$/i.test(name) ? { cmd: process.execPath, pre: [name] } : { cmd: name, pre: [] });
const scanner = (env) => program(env.GATED_PUSH_GITLEAKS || 'gitleaks');
const verifier = (env) => program(env.GATED_PUSH_AAG || 'aag');

/** Run the whole flow. log(line) gets every line of output. Resolves to an exit code. */
export async function gatedPush(argv, { cwd = process.cwd(), env = process.env, log = console.log } = {}) {
  let values;
  try {
    ({ values } = parseArgs({
      args: argv,
      options: {
        test: { type: 'string' },
        message: { type: 'string', short: 'm' },
        'no-push': { type: 'boolean', default: false },
        'require-secret-scan': { type: 'boolean', default: false },
        'allow-branch': { type: 'string', multiple: true, default: [] },
        'require-approval': { type: 'string' },
      },
    }));
  } catch (e) {
    log(`gated-push: ${e.message}`);
    return EXIT.USAGE;
  }
  if (!values.test || !values.message || !values.message.trim()) {
    log('usage: gated-push --test "<command>" -m "<message>" [--no-push] [--require-secret-scan] [--allow-branch <name>] [--require-approval <dir>]');
    return EXIT.USAGE;
  }

  // 1. A repo, on a branch.
  if (git(cwd, ['rev-parse', '--is-inside-work-tree']).stdout.trim() !== 'true') {
    log('gated-push: not inside a git working tree');
    return EXIT.NOT_A_REPO;
  }
  const branch = git(cwd, ['symbolic-ref', '--short', '-q', 'HEAD']).stdout.trim();
  if (!branch) {
    log('gated-push: HEAD is detached; check out a branch first');
    return EXIT.NOT_A_REPO;
  }

  // 2. Protected branches.
  if (PROTECTED.includes(branch) && !values['allow-branch'].includes(branch)) {
    log(`gated-push: refusing to commit on "${branch}". Use a feature branch, or pass --allow-branch ${branch} if you mean it.`);
    return EXIT.PROTECTED_BRANCH;
  }

  // 3. Something staged.
  const staged = git(cwd, ['diff', '--cached', '--name-status']).stdout.trim();
  if (!staged) {
    log('gated-push: nothing is staged. Stage exactly the files you mean to commit (git add <file>), then run this again.');
    return EXIT.NOTHING_STAGED;
  }

  // 4. Tests.
  log(`gated-push: running tests: ${values.test}`);
  const t = await runCommand(values.test, { cwd, env: envWithoutGit(env), echo: true });
  if (t.code !== 0) {
    log(`gated-push: tests failed (exit ${t.code}); nothing was committed`);
    return EXIT.TESTS_FAILED;
  }
  log(`gated-push: tests passed in ${(t.ms / 1000).toFixed(1)}s`);

  // 5. What will be committed.
  log('gated-push: staged files:');
  for (const line of staged.split('\n')) log(`  ${line}`);
  log(git(cwd, ['diff', '--cached', '--stat']).stdout.trimEnd());

  // 6. Secret scan.
  const s = scanner(env);
  const scan = spawnSync(s.cmd, [...s.pre, 'git', '--staged', '--redact', '--no-banner', '--exit-code', '1', '.'], {
    cwd,
    encoding: 'utf8',
    env,
  });
  if (scan.error && scan.error.code === 'ENOENT') {
    if (values['require-secret-scan']) {
      log('gated-push: gitleaks is not on PATH and --require-secret-scan is set; nothing was committed');
      return EXIT.SCANNER_MISSING;
    }
    log('gated-push: WARNING: gitleaks is not on PATH, so the staged changes were NOT scanned for secrets');
  } else if (scan.status === 1) {
    log((scan.stdout + scan.stderr).trimEnd());
    log('gated-push: the secret scan found something in the staged changes; nothing was committed');
    return EXIT.SECRETS_FOUND;
  } else if (scan.status !== 0) {
    log((scan.stdout + scan.stderr).trimEnd());
    log(`gated-push: the secret scan could not run (exit ${scan.status}); nothing was committed`);
    return EXIT.SCANNER_ERROR;
  } else {
    log('gated-push: secret scan clean');
  }

  // 6b. Human approval of this exact diff.
  if (values['require-approval'] !== undefined) {
    const v = verifier(env);
    const res = spawnSync(v.cmd, [...v.pre, 'verify', '--staged', '--approvals', values['require-approval']], { cwd, encoding: 'utf8', env: envWithoutGit(env) });
    if (res.error && res.error.code === 'ENOENT') {
      log('gated-push: --require-approval is set but the approval verifier (aag, from agent-approval-gate) was not found; nothing was committed');
      return EXIT.VERIFIER_MISSING;
    }
    const said = (res.stdout + res.stderr).trimEnd();
    if (said) log(said);
    if (res.status !== 0) {
      log('gated-push: this staged change has no valid approval; nothing was committed. Run `aag request --staged` and have the approver sign it.');
      return EXIT.NOT_APPROVED;
    }
    log('gated-push: approval verified');
  }

  // 7. Commit.
  const c = git(cwd, ['commit', '-m', values.message], { env });
  if (c.status !== 0) {
    log((c.stdout + c.stderr).trimEnd());
    log('gated-push: git commit failed');
    return EXIT.COMMIT_FAILED;
  }
  log(`gated-push: committed ${git(cwd, ['rev-parse', '--short', 'HEAD']).stdout.trim()} on ${branch}`);

  // 8. Push.
  if (values['no-push']) {
    log('gated-push: --no-push given; not pushing');
    return EXIT.OK;
  }
  const p = git(cwd, ['push', '-u', 'origin', branch], { env });
  if (p.status !== 0) {
    log((p.stdout + p.stderr).trimEnd());
    log('gated-push: push failed; the commit is still there locally');
    return EXIT.PUSH_FAILED;
  }
  log(`gated-push: pushed ${branch} to origin`);
  return EXIT.OK;
}

if (isMain(import.meta.url)) {
  process.exitCode = await gatedPush(process.argv.slice(2));
}
