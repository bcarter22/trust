// SPDX-License-Identifier: MIT
// Integration with ai-handoff-kit's gated-push --require-approval, using the real gated-push and
// the real aag. Runs inside the trust repo, where both projects sit side by side; when this
// project is copied out on its own, ai-handoff-kit is not there and the test is skipped.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { main } from '../bin/aag.mjs';
import { approverKeys, git, remoteWithMain, REPO, write } from './helpers.mjs';

const AAG = fileURLToPath(new URL('../bin/aag.mjs', import.meta.url));
const GATED_PUSH = fileURLToPath(new URL('../../ai-handoff-kit/bin/gated-push.mjs', import.meta.url));
const skip = existsSync(GATED_PUSH) ? false : 'ai-handoff-kit is not next to this project';
const approver = await approverKeys();

async function gatedPush(args, cwd) {
  const { gatedPush: run, EXIT } = await import(pathToFileURL(GATED_PUSH).href);
  const lines = [];
  const pass = join(cwd, '..', 'pass.mjs');
  writeFileSync(pass, 'process.exit(0);\n');
  const code = await run(['--test', `node "${pass}"`, ...args], {
    cwd,
    // No gitleaks needed for this test: a stand-in scanner that always passes.
    env: { ...process.env, GATED_PUSH_AAG: AAG, GATED_PUSH_GITLEAKS: pass },
    log: (l) => lines.push(l),
  });
  return { code, EXIT, out: lines.join('\n') };
}

test('gated-push --require-approval: blocks without an approval, commits and pushes with one', { skip }, async () => {
  const r = await remoteWithMain();
  try {
    git(r.work, 'checkout', '-q', '-b', 'feat/search');
    write(r.work, 'src/search.js', 'export function search(recipes, q) {\n  return recipes.filter((x) => x.title.includes(q));\n}\n');
    git(r.work, 'add', 'src/search.js');
    const approvals = join(r.base, 'approvals');

    const blocked = await gatedPush(['-m', 'Search by title', '--require-approval', approvals], r.work);
    assert.equal(blocked.code, blocked.EXIT.NOT_APPROVED, blocked.out);
    assert.match(blocked.out, /NOT approved: staged: no-approval/);
    assert.equal(git(r.work, 'log', '-1', '--format=%s'), 'start', 'nothing committed');

    // The approver signs the staged diff (key kept outside the repo).
    const req = join(r.base, 'request.json');
    const key = join(r.base, 'approver.key');
    writeFileSync(key, approver.privateKey + '\n');
    await main(['request', '--staged', '--repo', REPO, '--out', req], { cwd: r.work, out: () => {} });
    assert.equal(await main(['approve', '--key', key, '--request', req, '--out-dir', approvals, '--yes'], { out: () => {} }), 0);

    const ok = await gatedPush(['-m', 'Search by title', '--require-approval', approvals], r.work);
    assert.equal(ok.code, ok.EXIT.OK, ok.out);
    assert.match(ok.out, /approval verified/);
    assert.equal(git(r.work, 'log', '-1', '--format=%s'), 'Search by title');
    assert.equal(git(r.remote, 'log', '-1', '--format=%s', 'feat/search'), 'Search by title', 'pushed');
  } finally {
    r.cleanup();
  }
});
