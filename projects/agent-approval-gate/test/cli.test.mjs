// SPDX-License-Identifier: MIT
// The aag command line, end to end in temp folders: keygen, request, approve, verify, log-verify.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { EXIT, main, parseTtl } from '../bin/aag.mjs';
import { approverKeys, checkpointKeys, git, remoteWithMain, REPO, write } from './helpers.mjs';

const approver = await approverKeys();
const cp = await checkpointKeys();

async function aag(args, opts = {}) {
  const lines = [];
  const code = await main(args, { out: (l) => lines.push(l), ...opts });
  return { code, out: lines.join('\n') };
}

test('keygen refuses inside a git working tree unless --force', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'aag-keygen-'));
  try {
    git(dir, 'init', '-q');
    const file = join(dir, 'sub', 'approver.key');
    const r = await aag(['keygen', '--out', file]);
    assert.equal(r.code, EXIT.REFUSED);
    assert.match(r.out, /refusing to write a private key inside a git working tree/);
    assert.equal(existsSync(file), false);
    assert.equal((await aag(['keygen', '--out', file, '--force'])).code, EXIT.OK);
    assert.ok(existsSync(file));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('keygen outside a repo: private key to the file (owner-only), public key to stdout, never overwrites', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'aag-keygen-'));
  try {
    const file = join(dir, 'approver.key');
    const r = await aag(['keygen', '--out', file]);
    assert.equal(r.code, EXIT.OK);
    assert.match(r.out, /^publicKey [0-9a-f]{64}\nkeyId [0-9a-f]{16}$/);
    const text = readFileSync(file, 'utf8');
    assert.match(text, /NEVER commit this file/);
    assert.ok(!r.out.includes(text.trim().split('\n')[1]), 'the private key is not printed');
    if (process.platform !== 'win32') assert.equal(statSync(file).mode & 0o777, 0o600);
    assert.equal((await aag(['keygen', '--out', file])).code, EXIT.REFUSED);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

/** A repo with a staged change, a request file, and an approver key file outside the repo. */
async function staged() {
  const r = await remoteWithMain();
  write(r.work, 'src/search.js', 'export function search(recipes, q) {\n  return recipes.filter((x) => x.title.includes(q));\n}\n');
  git(r.work, 'add', 'src/search.js');
  const req = join(r.base, 'request.json');
  const key = join(r.base, 'approver.key');
  writeFileSync(key, `# test key\n${approver.privateKey}\n`);
  const approvals = join(r.base, 'approvals');
  return { ...r, req, key, approvals };
}

test('request → approve → verify --staged; approve needs --yes and refuses a doctored request', async () => {
  const s = await staged();
  try {
    const q = await aag(['request', '--staged', '--repo', REPO, '--out', s.req], { cwd: s.work });
    assert.equal(q.code, EXIT.OK);
    assert.match(q.out, /diffHash +[0-9a-f]{64}\nbaseCommit [0-9a-f]{40}\nrepo +example\/recipe-box\n1 file\(s\) changed:\n +\+1 -1 +src\/search\.js/);

    const unsure = await aag(['approve', '--key', s.key, '--request', s.req, '--out-dir', s.approvals]);
    assert.equal(unsure.code, EXIT.REFUSED);
    assert.equal(existsSync(s.approvals), false, 'nothing signed without --yes');

    const doctored = JSON.parse(readFileSync(s.req, 'utf8'));
    doctored.diff = doctored.diff.replace('includes(q)', 'includes(q) || true');
    writeFileSync(join(s.base, 'doctored.json'), JSON.stringify(doctored));
    const bad = await aag(['approve', '--key', s.key, '--request', join(s.base, 'doctored.json'), '--out-dir', s.approvals, '--yes']);
    assert.equal(bad.code, EXIT.REJECTED);
    assert.match(bad.out, /Not signing/);

    const ok = await aag(['approve', '--key', s.key, '--request', s.req, '--out-dir', s.approvals, '--yes']);
    assert.equal(ok.code, EXIT.OK, ok.out);
    assert.equal(readdirSync(s.approvals).length, 1);

    const v = await aag(['verify', '--staged', '--approvals', s.approvals], { cwd: s.work });
    assert.equal(v.code, EXIT.OK, v.out);
    assert.match(v.out, /approved: staged/);

    // Stage one more line: the approval no longer covers it.
    write(s.work, 'README.md', '# recipe-box\nmore\n');
    git(s.work, 'add', 'README.md');
    const after = await aag(['verify', '--staged', '--approvals', s.approvals], { cwd: s.work });
    assert.equal(after.code, EXIT.REJECTED);
    assert.match(after.out, /no-approval/);
  } finally {
    s.cleanup();
  }
});

test('verify --seen: an approval works once; using it again is "replayed"', async () => {
  const s = await staged();
  try {
    await aag(['request', '--staged', '--repo', REPO, '--out', s.req], { cwd: s.work });
    await aag(['approve', '--key', s.key, '--request', s.req, '--out-dir', s.approvals, '--yes']);
    const seen = join(s.base, 'seen.txt');
    assert.equal((await aag(['verify', '--staged', '--approvals', s.approvals, '--seen', seen], { cwd: s.work })).code, EXIT.OK);
    const again = await aag(['verify', '--staged', '--approvals', s.approvals, '--seen', seen], { cwd: s.work });
    assert.equal(again.code, EXIT.REJECTED);
    assert.match(again.out, /replayed/);
  } finally {
    s.cleanup();
  }
});

test('verify --log writes the audit log; log-verify passes it, then catches an edit', async () => {
  const s = await staged();
  try {
    await aag(['request', '--staged', '--repo', REPO, '--out', s.req], { cwd: s.work });
    await aag(['approve', '--key', s.key, '--request', s.req, '--out-dir', s.approvals, '--yes']);
    const log = join(s.base, 'audit.jsonl');
    const cpKeyFile = join(s.base, 'checkpoint.key');
    const cpPub = join(s.base, 'checkpoint.pub');
    writeFileSync(cpKeyFile, cp.privateKey + '\n');
    writeFileSync(cpPub, `# checkpoint key\n${cp.publicKey}\n`);
    for (let i = 0; i < 4; i++) {
      await aag(['verify', '--staged', '--approvals', i % 2 ? join(s.base, 'none') : s.approvals, '--log', log, '--checkpoint-key', cpKeyFile, '--checkpoint-every', '2'], { cwd: s.work });
    }
    assert.equal(readFileSync(log, 'utf8').trim().split('\n').length, 4);
    const good = await aag(['log-verify', log, '--checkpoints', `${log}.checkpoints`, '--checkpoint-keys', cpPub]);
    assert.equal(good.code, EXIT.OK, good.out);
    assert.match(good.out, /log intact \(4 entries\)/);

    writeFileSync(log, readFileSync(log, 'utf8').replace('"ok":false', '"ok":true'));
    const bad = await aag(['log-verify', log, '--checkpoints', `${log}.checkpoints`, '--checkpoint-keys', cpPub]);
    assert.equal(bad.code, EXIT.REJECTED);
    assert.match(bad.out, /edited: log line 2 was changed/);
  } finally {
    s.cleanup();
  }
});

test('usage errors exit 2; --ttl parsing', async () => {
  assert.equal((await aag([])).code, EXIT.USAGE);
  assert.equal((await aag(['keygen'])).code, EXIT.USAGE);
  assert.equal((await aag(['verify'])).code, EXIT.USAGE);
  assert.equal((await aag(['verify', '--staged', '--pr'])).code, EXIT.USAGE);
  assert.equal((await aag(['approve', '--key', 'k'])).code, EXIT.USAGE);
  assert.equal((await aag(['log-verify'])).code, EXIT.USAGE);
  assert.equal((await aag(['keygen', '--bogus'])).code, EXIT.USAGE);
  assert.equal(parseTtl('30m'), 1_800_000);
  assert.equal(parseTtl('24h'), 86_400_000);
  assert.equal(parseTtl('7d'), 604_800_000);
  assert.equal(parseTtl('1w'), null);
});
