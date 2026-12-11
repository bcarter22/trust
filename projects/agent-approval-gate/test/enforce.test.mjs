// SPDX-License-Identifier: MIT
// Enforcement against real (temporary) git repos with a local bare remote standing in for GitHub:
// the server-side pull-request check and the pre-push hook template. No network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkPullRequest } from '../src/enforce.mjs';
import { main } from '../bin/aag.mjs';
import { agentKeys, approverKeys, git, remoteWithMain, REPO, write } from './helpers.mjs';

const AAG = fileURLToPath(new URL('../bin/aag.mjs', import.meta.url));
const HOOK = fileURLToPath(new URL('../templates/pre-push', import.meta.url));
const approver = await approverKeys();
const agent = await agentKeys();

const quiet = () => {
  const lines = [];
  return { out: (l) => lines.push(l), text: () => lines.join('\n') };
};

/** The agent's change on a branch: request it, and (optionally) have the approver sign it. */
async function agentChange(r, { approve = true, key = approver.privateKey, branch = 'feat/search' } = {}) {
  git(r.work, 'checkout', '-q', '-b', branch);
  write(r.work, 'src/search.js', 'export function search(recipes, q) {\n  return recipes.filter((x) => x.title.includes(q));\n}\n');
  git(r.work, 'commit', '-qam', 'Search by title');
  const req = join(r.base, 'request.json');
  const o = quiet();
  assert.equal(await main(['request', '--base', 'origin/main', '--repo', REPO, '--out', req], { cwd: r.work, out: o.out }), 0, o.text());
  if (approve) {
    // The approver's key lives outside every repo, standing in for a different device.
    const keyFile = join(r.base, `${key.slice(0, 6)}.key`);
    writeFileSync(keyFile, `# test key\n${key}\n`);
    const a = quiet();
    assert.equal(await main(['approve', '--key', keyFile, '--request', req, '--out-dir', join(r.work, '.approvals'), '--yes'], { out: a.out }), 0, a.text());
  }
  return req;
}

const commitApprovals = (r) => {
  git(r.work, 'add', '.approvals');
  git(r.work, 'commit', '-qm', 'Approval');
};

async function ciCheck(r, branch = 'feat/search') {
  git(r.work, 'push', '-q', 'origin', branch);
  const ci = r.clone(`ci-${Math.random().toString(36).slice(2, 8)}`);
  return checkPullRequest({ dir: ci, base: 'origin/main', head: `origin/${branch}`, repo: REPO });
}

test('PR check: a change with its committed approval passes', async () => {
  const r = await remoteWithMain();
  try {
    await agentChange(r);
    commitApprovals(r);
    const res = await ciCheck(r);
    assert.equal(res.ok, true, JSON.stringify(res));
    assert.equal(res.approver, 'Robin (approver)');
  } finally {
    r.cleanup();
  }
});

test('PR check: no approval fails, and says which diff hash needs one', async () => {
  const r = await remoteWithMain();
  try {
    await agentChange(r, { approve: false });
    const res = await ciCheck(r);
    assert.equal(res.reason, 'no-approval');
    assert.match(res.detail, new RegExp(res.diffHash));
  } finally {
    r.cleanup();
  }
});

test('PR check: a commit added after the approval is not covered', async () => {
  const r = await remoteWithMain();
  try {
    await agentChange(r);
    commitApprovals(r);
    write(r.work, 'src/extra.js', 'export const x = 1;\n');
    git(r.work, 'add', 'src/extra.js');
    git(r.work, 'commit', '-qm', 'sneaky extra');
    assert.equal((await ciCheck(r)).reason, 'no-approval');
  } finally {
    r.cleanup();
  }
});

test('PR check: an approval file renamed to cover a different diff is rejected', async () => {
  const r = await remoteWithMain();
  try {
    await agentChange(r);
    write(r.work, 'src/extra.js', 'export const x = 1;\n');
    git(r.work, 'add', 'src/extra.js');
    git(r.work, 'commit', '-qm', 'more');
    const o = quiet();
    await main(['request', '--base', 'origin/main'], { cwd: r.work, out: o.out });
    const newHash = /diffHash\s+([0-9a-f]{64})/.exec(o.text())[1];
    const [old] = spawnSync('git', ['ls-files', '--others', '--exclude-standard', '.approvals'], { cwd: r.work, encoding: 'utf8' }).stdout.trim().split('\n');
    renameSync(join(r.work, old), join(r.work, '.approvals', `${newHash}.json`));
    commitApprovals(r);
    assert.equal((await ciCheck(r)).reason, 'diff-mismatch');
  } finally {
    r.cleanup();
  }
});

test('PR check: an agent that adds its own key to the allowlist and self-approves is rejected', async () => {
  const r = await remoteWithMain();
  try {
    // The agent edits the allowlist to trust its own key, then signs its own approval.
    git(r.work, 'checkout', '-q', '-b', 'feat/search');
    write(r.work, '.github/approval-keys.json', JSON.stringify({ approvers: [{ name: 'agent', publicKey: agent.publicKey }] }));
    git(r.work, 'commit', '-qam', 'trust me');
    const req = join(r.base, 'req.json');
    await main(['request', '--base', 'origin/main', '--repo', REPO, '--out', req], { cwd: r.work, out: () => {} });
    const keyFile = join(r.base, 'agent.key');
    writeFileSync(keyFile, agent.privateKey + '\n');
    await main(['approve', '--key', keyFile, '--request', req, '--out-dir', join(r.work, '.approvals'), '--yes'], { out: () => {} });
    commitApprovals(r);
    const res = await ciCheck(r);
    assert.equal(res.reason, 'unknown-key', 'the allowlist comes from the target branch, not the PR');
  } finally {
    r.cleanup();
  }
});

test('PR check: anything but a new .approvals/<hash>.json under .approvals/ fails', async () => {
  const r = await remoteWithMain();
  try {
    await agentChange(r);
    write(r.work, '.approvals/notes.txt', 'hidden payload\n');
    commitApprovals(r);
    assert.equal((await ciCheck(r)).reason, 'stray-approval-file');
  } finally {
    r.cleanup();
  }
});

test('PR check through the CLI, as the workflow template runs it: exit 0 approved, 1 not', async () => {
  const r = await remoteWithMain();
  try {
    await agentChange(r, { approve: false });
    git(r.work, 'push', '-q', 'origin', 'feat/search');
    const ci = r.clone('ci');
    const run = () => {
      const o = quiet();
      return main(['verify', '--pr', '--base', 'origin/main', '--head', 'origin/feat/search', '--repo', REPO], { cwd: ci, out: o.out }).then((code) => ({ code, text: o.text() }));
    };
    const before = await run();
    assert.equal(before.code, 1);
    assert.match(before.text, /NOT approved: .*no-approval/);
    const req = join(r.base, 'request.json');
    const keyFile = join(r.base, 'approver.key');
    writeFileSync(keyFile, approver.privateKey + '\n');
    await main(['approve', '--key', keyFile, '--request', req, '--out-dir', join(r.work, '.approvals'), '--yes'], { out: () => {} });
    commitApprovals(r);
    git(r.work, 'push', '-q', 'origin', 'feat/search');
    git(ci, 'fetch', '-q', 'origin');
    const after = await run();
    assert.equal(after.code, 0, after.text);
    assert.match(after.text, /approved: origin\/feat\/search/);
  } finally {
    r.cleanup();
  }
});

function installHook(r) {
  const hooks = join(r.base, 'hooks');
  mkdirSync(hooks, { recursive: true });
  copyFileSync(HOOK, join(hooks, 'pre-push'));
  chmodSync(join(hooks, 'pre-push'), 0o755);
  git(r.work, 'config', 'core.hooksPath', hooks);
}

const push = (r, branch) => spawnSync('git', ['push', 'origin', branch], { cwd: r.work, encoding: 'utf8', env: { ...process.env, AAG } });
const remoteHas = (r, branch) => spawnSync('git', ['rev-parse', '--verify', '-q', `refs/heads/${branch}`], { cwd: r.remote }).status === 0;

test('pre-push hook template: blocks an unapproved push, allows an approved one', async () => {
  const r = await remoteWithMain();
  try {
    installHook(r);
    await agentChange(r, { approve: false });
    const blocked = push(r, 'feat/search');
    assert.notEqual(blocked.status, 0, 'push must fail');
    assert.match(blocked.stdout + blocked.stderr, /NOT approved: refs\/heads\/feat\/search: no-approval/);
    assert.equal(remoteHas(r, 'feat/search'), false, 'nothing reached the remote');

    // The approver signs; the approval sits in .approvals/ (not even committed yet).
    const req = join(r.base, 'request.json');
    await main(['request', '--base', 'origin/main', '--repo', REPO, '--out', req], { cwd: r.work, out: () => {} });
    const keyFile = join(r.base, 'approver.key');
    writeFileSync(keyFile, approver.privateKey + '\n');
    await main(['approve', '--key', keyFile, '--request', req, '--out-dir', join(r.work, '.approvals'), '--yes'], { out: () => {} });
    const allowed = push(r, 'feat/search');
    assert.equal(allowed.status, 0, allowed.stderr);
    assert.match(allowed.stdout + allowed.stderr, /approved: refs\/heads\/feat\/search/);
    assert.equal(remoteHas(r, 'feat/search'), true);
  } finally {
    r.cleanup();
  }
});

test('pre-push hook: advisory only, --no-verify skips it (which is why the CI check exists)', async () => {
  const r = await remoteWithMain();
  try {
    installHook(r);
    await agentChange(r, { approve: false });
    const res = spawnSync('git', ['push', '--no-verify', 'origin', 'feat/search'], { cwd: r.work, encoding: 'utf8', env: { ...process.env, AAG } });
    assert.equal(res.status, 0);
    assert.equal(remoteHas(r, 'feat/search'), true);
    assert.equal((await checkPullRequest({ dir: r.clone('ci'), base: 'origin/main', head: 'origin/feat/search', repo: REPO })).reason, 'no-approval', 'but the server-side check still fails it');
  } finally {
    r.cleanup();
  }
});
