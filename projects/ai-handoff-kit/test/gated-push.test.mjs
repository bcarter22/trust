// SPDX-License-Identifier: MIT
// Every test uses a throwaway repo and a local bare "remote" in a temp folder. No network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { EXIT, gatedPush } from '../bin/gated-push.mjs';

// Inside a git hook, GIT_DIR / GIT_INDEX_FILE / ... point at the real repo. Remove them so every
// git command below acts on the temp repos only.
for (const k of Object.keys(process.env)) if (/^GIT_/i.test(k)) delete process.env[k];

const run = (cwd, ...args) => {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8' });
  assert.equal(r.status, 0, `git ${args.join(' ')}: ${r.stderr}`);
  return r.stdout.trim();
};

/** A work repo on `branch` with one commit, an origin bare remote, fake test and scanner scripts. */
function setup({ branch = 'feat/search' } = {}) {
  const base = mkdtempSync(join(tmpdir(), 'gated-push-'));
  const remote = join(base, 'remote.git');
  const work = join(base, 'work');
  run(base, 'init', '-q', '--bare', remote);
  run(base, 'init', '-q', '-b', branch, work);
  run(work, 'config', 'user.email', 'tester@example.invalid');
  run(work, 'config', 'user.name', 'Tester');
  run(work, 'config', 'commit.gpgsign', 'false');
  run(work, 'remote', 'add', 'origin', remote);
  writeFileSync(join(work, 'README.md'), '# recipe-box\n');
  run(work, 'add', 'README.md');
  run(work, 'commit', '-qm', 'start');
  // Helper scripts live outside the work repo so they are never staged.
  writeFileSync(join(base, 'pass.mjs'), 'process.exit(0);\n');
  writeFileSync(join(base, 'fail.mjs'), "console.log('1 failing test'); process.exit(1);\n");
  writeFileSync(join(base, 'no-git-env.mjs'),
    "const leaked = Object.keys(process.env).filter((k) => /^GIT_/i.test(k));\n" +
    "if (leaked.length) { console.log('leaked: ' + leaked.join(',')); process.exit(1); }\n");
  writeFileSync(join(base, 'scan-clean.mjs'), 'process.exit(0);\n');
  writeFileSync(join(base, 'scan-leak.mjs'), "console.log('Finding: REDACTED'); process.exit(1);\n");
  writeFileSync(join(base, 'scan-broken.mjs'), 'process.exit(126);\n');
  // Stand-ins for agent-approval-gate's `aag verify` (its own tests use the real one).
  writeFileSync(join(base, 'approve-ok.mjs'),
    "import { writeFileSync } from 'node:fs';\nwriteFileSync(process.env.AAG_ARGS_FILE, JSON.stringify(process.argv.slice(2)));\n" +
    "console.log('aag: approved: staged'); process.exit(0);\n");
  writeFileSync(join(base, 'approve-no.mjs'), "console.log('aag: NOT approved: staged: no-approval'); process.exit(1);\n");
  const env = { ...process.env, GATED_PUSH_GITLEAKS: join(base, 'scan-clean.mjs') };
  return {
    base,
    work,
    remote,
    env,
    script: (n) => `node "${join(base, n)}"`,
    cleanup: () => rmSync(base, { recursive: true, force: true }),
  };
}

async function push(s, argv, env = s.env) {
  const lines = [];
  const code = await gatedPush(argv, { cwd: s.work, env, log: (l) => lines.push(l) });
  return { code, out: lines.join('\n') };
}

const head = (s) => run(s.work, 'log', '-1', '--format=%s');
const remoteHas = (s, branch) => spawnSync('git', ['rev-parse', '--verify', '-q', `refs/heads/${branch}`], { cwd: s.remote }).status === 0;

test('happy path: tests pass, scan clean, commits only what was staged, pushes the branch', async () => {
  const s = setup();
  try {
    writeFileSync(join(s.work, 'search.js'), 'export const search = () => [];\n');
    writeFileSync(join(s.work, 'notes.txt'), 'not staged, must stay out\n');
    run(s.work, 'add', 'search.js');
    const r = await push(s, ['--test', s.script('pass.mjs'), '-m', 'Add recipe search']);
    assert.equal(r.code, EXIT.OK, r.out);
    assert.equal(head(s), 'Add recipe search');
    assert.deepEqual(run(s.work, 'show', '--name-only', '--format=', 'HEAD').split('\n'), ['search.js']);
    assert.match(run(s.work, 'status', '--porcelain'), /\?\? notes\.txt/, 'unstaged file left alone (no git add -A)');
    assert.ok(remoteHas(s, 'feat/search'), 'branch pushed to the bare remote');
    assert.match(r.out, /staged files:\n {2}A\tsearch\.js/);
    assert.match(r.out, /1 file changed/);
    assert.match(r.out, /secret scan clean/);
  } finally {
    s.cleanup();
  }
});

test('--no-push commits but does not push', async () => {
  const s = setup();
  try {
    writeFileSync(join(s.work, 'a.js'), 'x\n');
    run(s.work, 'add', 'a.js');
    const r = await push(s, ['--test', s.script('pass.mjs'), '-m', 'local only', '--no-push']);
    assert.equal(r.code, EXIT.OK, r.out);
    assert.equal(head(s), 'local only');
    assert.ok(!remoteHas(s, 'feat/search'));
  } finally {
    s.cleanup();
  }
});

test('nothing staged: refuses, even with changed and untracked files around', async () => {
  const s = setup();
  try {
    writeFileSync(join(s.work, 'README.md'), '# changed but not staged\n');
    writeFileSync(join(s.work, 'new.js'), 'x\n');
    const r = await push(s, ['--test', s.script('pass.mjs'), '-m', 'nope']);
    assert.equal(r.code, EXIT.NOTHING_STAGED);
    assert.equal(head(s), 'start');
    assert.equal(run(s.work, 'diff', '--cached', '--name-only'), '', 'it did not stage anything itself');
  } finally {
    s.cleanup();
  }
});

test('tests fail: stops before committing', async () => {
  const s = setup();
  try {
    writeFileSync(join(s.work, 'a.js'), 'x\n');
    run(s.work, 'add', 'a.js');
    const r = await push(s, ['--test', s.script('fail.mjs'), '-m', 'should not land']);
    assert.equal(r.code, EXIT.TESTS_FAILED);
    assert.equal(head(s), 'start');
    assert.match(r.out, /tests failed \(exit 1\)/);
  } finally {
    s.cleanup();
  }
});

test('the test command runs without GIT_* variables, even when the caller has them', async () => {
  const s = setup();
  try {
    writeFileSync(join(s.work, 'a.js'), 'x\n');
    run(s.work, 'add', 'a.js');
    const env = { ...s.env, GIT_LEAK_PROBE: 'set-by-a-hook' };
    const r = await push(s, ['--test', s.script('no-git-env.mjs'), '-m', 'env clean', '--no-push'], env);
    assert.equal(r.code, EXIT.OK, r.out);
  } finally {
    s.cleanup();
  }
});

test('secret scan finds something: stops before committing', async () => {
  const s = setup();
  try {
    writeFileSync(join(s.work, 'a.js'), 'x\n');
    run(s.work, 'add', 'a.js');
    const env = { ...s.env, GATED_PUSH_GITLEAKS: join(s.base, 'scan-leak.mjs') };
    const r = await push(s, ['--test', s.script('pass.mjs'), '-m', 'leaky'], env);
    assert.equal(r.code, EXIT.SECRETS_FOUND);
    assert.equal(head(s), 'start');
  } finally {
    s.cleanup();
  }
});

test('scanner error is its own exit code', async () => {
  const s = setup();
  try {
    writeFileSync(join(s.work, 'a.js'), 'x\n');
    run(s.work, 'add', 'a.js');
    const env = { ...s.env, GATED_PUSH_GITLEAKS: join(s.base, 'scan-broken.mjs') };
    const r = await push(s, ['--test', s.script('pass.mjs'), '-m', 'x'], env);
    assert.equal(r.code, EXIT.SCANNER_ERROR);
    assert.equal(head(s), 'start');
  } finally {
    s.cleanup();
  }
});

test('scanner missing: warns and continues, or stops with --require-secret-scan', async () => {
  const s = setup();
  try {
    writeFileSync(join(s.work, 'a.js'), 'x\n');
    run(s.work, 'add', 'a.js');
    const env = { ...s.env, GATED_PUSH_GITLEAKS: 'no-such-scanner-for-gated-push-tests' };
    const strict = await push(s, ['--test', s.script('pass.mjs'), '-m', 'x', '--require-secret-scan'], env);
    assert.equal(strict.code, EXIT.SCANNER_MISSING);
    assert.equal(head(s), 'start');
    const loose = await push(s, ['--test', s.script('pass.mjs'), '-m', 'unscanned', '--no-push'], env);
    assert.equal(loose.code, EXIT.OK, loose.out);
    assert.match(loose.out, /WARNING: gitleaks is not on PATH/);
    assert.equal(head(s), 'unscanned');
  } finally {
    s.cleanup();
  }
});

test('main is refused unless --allow-branch main', async () => {
  const s = setup({ branch: 'main' });
  try {
    writeFileSync(join(s.work, 'a.js'), 'x\n');
    run(s.work, 'add', 'a.js');
    const refused = await push(s, ['--test', s.script('pass.mjs'), '-m', 'x']);
    assert.equal(refused.code, EXIT.PROTECTED_BRANCH);
    const allowed = await push(s, ['--test', s.script('pass.mjs'), '-m', 'on main', '--allow-branch', 'main']);
    assert.equal(allowed.code, EXIT.OK, allowed.out);
    assert.ok(remoteHas(s, 'main'));
  } finally {
    s.cleanup();
  }
});

test('push failure keeps the commit and has its own exit code', async () => {
  const s = setup();
  try {
    run(s.work, 'remote', 'set-url', 'origin', join(s.base, 'missing-remote.git'));
    writeFileSync(join(s.work, 'a.js'), 'x\n');
    run(s.work, 'add', 'a.js');
    const r = await push(s, ['--test', s.script('pass.mjs'), '-m', 'kept locally']);
    assert.equal(r.code, EXIT.PUSH_FAILED);
    assert.equal(head(s), 'kept locally');
  } finally {
    s.cleanup();
  }
});

test('commit failure (a hook rejects it) has its own exit code', async () => {
  const s = setup();
  try {
    writeFileSync(join(s.base, 'reject.mjs'), 'process.exit(1);\n');
    run(s.work, 'config', 'core.hooksPath', join(s.base, 'hooks'));
    const { mkdirSync, chmodSync } = await import('node:fs');
    mkdirSync(join(s.base, 'hooks'));
    writeFileSync(join(s.base, 'hooks', 'pre-commit'), '#!/bin/sh\nexit 1\n');
    chmodSync(join(s.base, 'hooks', 'pre-commit'), 0o755);
    writeFileSync(join(s.work, 'a.js'), 'x\n');
    run(s.work, 'add', 'a.js');
    const r = await push(s, ['--test', s.script('pass.mjs'), '-m', 'rejected']);
    assert.equal(r.code, EXIT.COMMIT_FAILED, r.out);
    assert.equal(head(s), 'start');
  } finally {
    s.cleanup();
  }
});

test('usage errors, a folder that is not a repo, and a detached HEAD', async () => {
  const s = setup();
  try {
    assert.equal((await push(s, ['-m', 'no test'])).code, EXIT.USAGE);
    assert.equal((await push(s, ['--test', 'x'])).code, EXIT.USAGE);
    assert.equal((await push(s, ['--test', 'x', '-m', '   '])).code, EXIT.USAGE);
    assert.equal((await push(s, ['--bogus'])).code, EXIT.USAGE);

    const lines = [];
    const notRepo = await gatedPush(['--test', 'x', '-m', 'y'], { cwd: s.base, env: s.env, log: (l) => lines.push(l) });
    assert.equal(notRepo, EXIT.NOT_A_REPO, lines.join('\n'));

    run(s.work, 'checkout', '-q', '--detach');
    assert.equal((await push(s, ['--test', 'x', '-m', 'y'])).code, EXIT.NOT_A_REPO);
  } finally {
    s.cleanup();
  }
});

test('exit codes are all different', () => {
  const codes = Object.values(EXIT);
  assert.equal(new Set(codes).size, codes.length);
});

// ---------------------------------------------------------------- --require-approval

test('--require-approval: an approved change is committed; the verifier gets --staged and the folder', async () => {
  const s = setup();
  try {
    writeFileSync(join(s.work, 'search.js'), 'export const search = () => [];\n');
    run(s.work, 'add', 'search.js');
    const argsFile = join(s.base, 'args.json');
    const env = { ...s.env, GATED_PUSH_AAG: join(s.base, 'approve-ok.mjs'), AAG_ARGS_FILE: argsFile };
    const r = await push(s, ['--test', s.script('pass.mjs'), '-m', 'Add search', '--no-push', '--require-approval', join(s.base, 'approvals')], env);
    assert.equal(r.code, EXIT.OK, r.out);
    assert.match(r.out, /approval verified/);
    assert.equal(head(s), 'Add search');
    assert.deepEqual(JSON.parse(readFileSync(argsFile, 'utf8')), ['verify', '--staged', '--approvals', join(s.base, 'approvals')]);
  } finally {
    s.cleanup();
  }
});

test('--require-approval: a rejected change is not committed (exit NOT_APPROVED)', async () => {
  const s = setup();
  try {
    writeFileSync(join(s.work, 'search.js'), 'export const search = () => [];\n');
    run(s.work, 'add', 'search.js');
    const r = await push(s, ['--test', s.script('pass.mjs'), '-m', 'Add search', '--require-approval', 'approvals'], { ...s.env, GATED_PUSH_AAG: join(s.base, 'approve-no.mjs') });
    assert.equal(r.code, EXIT.NOT_APPROVED, r.out);
    assert.match(r.out, /no-approval/);
    assert.equal(head(s), 'start', 'nothing committed');
    assert.equal(remoteHas(s, 'feat/search'), false);
  } finally {
    s.cleanup();
  }
});

test('--require-approval: a missing verifier fails closed (exit VERIFIER_MISSING); without the flag it is never called', async () => {
  const s = setup();
  try {
    writeFileSync(join(s.work, 'search.js'), 'export const search = () => [];\n');
    run(s.work, 'add', 'search.js');
    const missing = { ...s.env, GATED_PUSH_AAG: 'aag-not-installed-anywhere' };
    const r = await push(s, ['--test', s.script('pass.mjs'), '-m', 'Add search', '--require-approval', 'approvals'], missing);
    assert.equal(r.code, EXIT.VERIFIER_MISSING, r.out);
    assert.equal(head(s), 'start');
    const plain = await push(s, ['--test', s.script('pass.mjs'), '-m', 'Add search', '--no-push'], missing);
    assert.equal(plain.code, EXIT.OK, plain.out);
  } finally {
    s.cleanup();
  }
});
