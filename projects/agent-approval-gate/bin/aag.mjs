#!/usr/bin/env node
// SPDX-License-Identifier: MIT
// aag: agent approval gate.
//
//   aag keygen  --out <file> [--force]
//        New approver (or checkpoint) key. The private key goes to <file> (owner-only permissions
//        where the OS has them); the public key and key id go to stdout. Refuses to write inside
//        a git working tree unless --force: a key in a repo is one commit away from being public.
//   aag request [--base <ref> | --staged] [--repo owner/name] [--out request.json]
//        Run where the agent works. Prints the diff hash and a short summary for the human, and
//        writes a request file (the diff plus what it applies to) to carry to the approver.
//   aag approve --key <file> --request request.json --out-dir <dir> [--scope push,merge] [--ttl 24h] [--yes]   (scope defaults to push,merge)
//        Run on a DIFFERENT device or user from the agent: the agent must never be able to read
//        this key. Re-hashes the diff in the request (so you sign what you read), then writes
//        <dir>/<diffHash>.json. Without --yes it shows the summary and stops.
//   aag verify --staged --approvals <dir> [--keys <file>] | --pr --base <ref> --head <ref> | --pre-push [--base-ref origin/main]
//              [--repo owner/name] [--seen <file>] [--log <file> [--checkpoint-key <file> --checkpoint-every N --checkpoints <file>]]
//        Checks the change against its approval. --pre-push reads git's pre-push lines on stdin.
//   aag log-verify <log> [--checkpoints <file> --checkpoint-keys <file>]
//        Checks the audit log's hash chain, and its signed checkpoints if given.
//
// Exit codes: 0 ok · 1 rejected (no approval, bad approval, tampered log) · 2 usage · 3 refused.

import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import { generateKeyPair, keyBytes, toHex } from '../src/keys.mjs';
import { diffHash } from '../src/diff-hash.mjs';
import { approvalFileText, createApproval, SCOPES } from '../src/approval.mjs';
import { appendEvent, verifyLog } from '../src/audit-log.mjs';
import { commitOf, mergeBase, rangeDiff, stagedDiff, summarize } from '../src/git.mjs';
import { checkPrePush, checkPullRequest, checkStaged } from '../src/enforce.mjs';

export const EXIT = { OK: 0, REJECTED: 1, USAGE: 2, REFUSED: 3 };
const noGitEnv = () => Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^GIT_/i.test(k)));

/** Read a key file: comment lines start with #, the key is the first other line. */
export function readKeyFile(file) {
  const line = readFileSync(file, 'utf8').split(/\r?\n/).map((l) => l.trim()).find((l) => l && !l.startsWith('#'));
  return toHex(keyBytes(line || '', `key in ${file}`));
}

/** Public keys from a file: one 64-hex key per line, # comments allowed. */
function readPublicKeys(file) {
  return readFileSync(file, 'utf8').split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#')).map((l) => toHex(keyBytes(l, `key in ${file}`)));
}

/** True if dir is inside a git working tree (checked with git's own variables removed). */
function insideGitTree(dir) {
  let d = resolve(dir);
  while (!existsSync(d)) d = dirname(d);
  const r = spawnSync('git', ['rev-parse', '--is-inside-work-tree'], { cwd: d, encoding: 'utf8', env: noGitEnv() });
  return r.status === 0 && r.stdout.trim() === 'true';
}

export function parseTtl(s) {
  const m = /^(\d+)([mhd])$/.exec(String(s));
  if (!m) return null;
  return Number(m[1]) * { m: 60_000, h: 3_600_000, d: 86_400_000 }[m[2]];
}

const fmtSummary = (files) => files.map((f) => `  ${f.binary ? 'binary' : `+${f.added} -${f.removed}`.padEnd(12)} ${f.path}`);

async function keygen(v, out) {
  if (!v.out) return (out('usage: aag keygen --out <file> [--force]'), EXIT.USAGE);
  const file = resolve(v.out);
  if (existsSync(file)) return (out(`aag: ${v.out} already exists; not overwriting a key`), EXIT.REFUSED);
  if (insideGitTree(dirname(file)) && !v.force) return (out(`aag: refusing to write a private key inside a git working tree (${dirname(file)}). Put it outside any repo, or pass --force if you really mean it.`), EXIT.REFUSED);
  const kp = await generateKeyPair();
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `# agent-approval-gate private key ${kp.keyId}. NEVER commit this file, and never let an agent read it.\n${kp.privateKey}\n`, { mode: 0o600, flag: 'wx' });
  try {
    chmodSync(file, 0o600);
  } catch {
    /* not every file system has POSIX modes */
  }
  console.error(`aag: wrote the private key to ${v.out}: never commit this file, and keep it away from the agent`);
  out(`publicKey ${kp.publicKey}`);
  out(`keyId ${kp.keyId}`);
  return EXIT.OK;
}

async function request(v, out, cwd) {
  if (v.staged && v.base) return (out('aag request: use --base <ref> or --staged, not both'), EXIT.USAGE);
  let baseCommit;
  let diffText;
  if (v.staged) {
    baseCommit = commitOf(cwd, 'HEAD');
    diffText = stagedDiff(cwd);
  } else {
    baseCommit = mergeBase(cwd, commitOf(cwd, v.base || 'origin/main'), commitOf(cwd, 'HEAD'));
    diffText = rangeDiff(cwd, baseCommit, commitOf(cwd, 'HEAD'));
  }
  const hash = diffHash(diffText);
  const files = summarize(diffText);
  out(`diffHash   ${hash}`);
  out(`baseCommit ${baseCommit}`);
  if (v.repo) out(`repo       ${v.repo}`);
  out(`${files.length} file(s) changed:`);
  for (const l of fmtSummary(files)) out(l);
  if (v.out) {
    writeFileSync(v.out, JSON.stringify({ v: 1, repo: v.repo || null, baseCommit, diffHash: hash, files, diff: diffText }, null, 2) + '\n');
    out(`wrote ${v.out}: take it to the approver's device and run aag approve there`);
  }
  return EXIT.OK;
}

async function approve(v, out) {
  if (!v.key || !v.request || !v['out-dir']) return (out('usage: aag approve --key <file> --request request.json --out-dir <dir> [--scope push,merge] [--ttl 24h] [--repo owner/name] [--yes]'), EXIT.USAGE);
  const req = JSON.parse(readFileSync(v.request, 'utf8'));
  const repo = v.repo || req.repo;
  if (!repo) return (out('aag approve: the request names no repo; pass --repo owner/name'), EXIT.USAGE);
  const scope = (v.scope || 'push,merge').split(',').map((s) => s.trim()).filter(Boolean);
  if (!scope.every((s) => SCOPES.includes(s))) return (out(`aag approve: --scope takes ${SCOPES.join(', ')}`), EXIT.USAGE);
  const ttl = parseTtl(v.ttl || '24h');
  if (!ttl) return (out('aag approve: --ttl looks like 30m, 24h or 7d'), EXIT.USAGE);
  const hash = diffHash(String(req.diff ?? ''));
  if (hash !== req.diffHash) return (out(`aag approve: the diff in ${v.request} hashes to ${hash}, but the request claims ${req.diffHash}. Not signing.`), EXIT.REJECTED);
  out(`repo ${repo} · base ${req.baseCommit} · scope ${scope.join(', ')} · valid ${v.ttl || '24h'}`);
  out(`diffHash ${hash}`);
  for (const l of fmtSummary(summarize(req.diff))) out(l);
  if (!v.yes) {
    out(`aag approve: read the whole diff (the "diff" field of ${v.request}), then run this again with --yes to sign it.`);
    return EXIT.REFUSED;
  }
  const a = await createApproval({ repo, baseCommit: req.baseCommit, diffText: req.diff, scope, ttlMs: ttl }, readKeyFile(v.key));
  mkdirSync(v['out-dir'], { recursive: true });
  const file = join(v['out-dir'], `${hash}.json`);
  writeFileSync(file, approvalFileText(a));
  out(`approved: wrote ${file} (key ${a.signature.keyId}, expires ${a.envelope.expiresAt})`);
  return EXIT.OK;
}

/** Nonces already used, from a file with one nonce per line. */
function seenSet(file) {
  return new Set(file && existsSync(file) ? readFileSync(file, 'utf8').split(/\r?\n/).filter(Boolean) : []);
}

async function verify(v, out, cwd, stdinText) {
  const modes = ['staged', 'pr', 'pre-push'].filter((m) => v[m]);
  if (modes.length !== 1) return (out('aag verify: choose one of --staged, --pr or --pre-push'), EXIT.USAGE);
  const seen = seenSet(v.seen);
  let results;
  if (v.staged) {
    if (!v.approvals) return (out('aag verify --staged needs --approvals <dir>'), EXIT.USAGE);
    results = [{ ref: 'staged', ...(await checkStaged({ dir: cwd, approvalsDir: v.approvals, keysFile: v.keys, repo: v.repo, seenNonces: seen })) }];
  } else if (v.pr) {
    if (!v.base || !v.head) return (out('aag verify --pr needs --base <ref> and --head <ref>'), EXIT.USAGE);
    results = [{ ref: v.head, ...(await checkPullRequest({ dir: cwd, base: v.base, head: v.head, repo: v.repo })) }];
  } else {
    results = (await checkPrePush({ dir: cwd, stdinText, baseRef: v['base-ref'] || 'origin/main', repo: v.repo })).results;
  }
  for (const r of results) {
    out(r.ok ? `aag: approved: ${r.ref} (diff ${r.diffHash.slice(0, 12)}, approver ${r.approver})` : `aag: NOT approved: ${r.ref}: ${r.reason}${r.detail ? ` (${r.detail})` : ''}`);
    if (r.ok && v.seen) writeFileSync(v.seen, `${r.envelope.nonce}\n`, { flag: 'a' });
    if (v.log) {
      const cp = v['checkpoint-key'] ? { privateKey: readKeyFile(v['checkpoint-key']), every: Number(v['checkpoint-every'] || 10), file: v.checkpoints || `${v.log}.checkpoints` } : undefined;
      await appendEvent(v.log, { type: 'verify', mode: modes[0], ref: r.ref, ok: r.ok, reason: r.ok ? null : r.reason, diffHash: r.diffHash || null, baseCommit: r.baseCommit || null, keyId: r.keyId || null }, { checkpoint: cp });
    }
  }
  return results.every((r) => r.ok) ? EXIT.OK : EXIT.REJECTED;
}

async function logVerify(v, positionals, out) {
  const file = positionals[0];
  if (!file) return (out('usage: aag log-verify <log> [--checkpoints <file> --checkpoint-keys <file>]'), EXIT.USAGE);
  const opts = {};
  if (v.checkpoints) {
    if (!v['checkpoint-keys']) return (out('aag log-verify: --checkpoints needs --checkpoint-keys <file of public keys>'), EXIT.USAGE);
    opts.checkpoints = existsSync(v.checkpoints) ? readFileSync(v.checkpoints, 'utf8') : '';
    opts.checkpointKeys = readPublicKeys(v['checkpoint-keys']);
  }
  const r = await verifyLog(readFileSync(file, 'utf8'), opts);
  for (const p of r.problems) out(`aag: ${p.kind}: ${p.detail}`);
  for (const n of r.notes) out(`aag: note: ${n}`);
  out(r.ok ? `aag: log intact (${r.count} entries)` : `aag: log TAMPERED (${r.problems.length} problem(s))`);
  return r.ok ? EXIT.OK : EXIT.REJECTED;
}

/** Run the CLI. Resolves to an exit code. */
export async function main(argv, { out = console.log, cwd = process.cwd(), stdinText = '' } = {}) {
  const [cmd, ...rest] = argv;
  let parsed;
  try {
    parsed = parseArgs({
      args: rest,
      allowPositionals: true,
      options: {
        out: { type: 'string' }, force: { type: 'boolean' }, base: { type: 'string' }, head: { type: 'string' }, staged: { type: 'boolean' },
        repo: { type: 'string' }, key: { type: 'string' }, request: { type: 'string' }, 'out-dir': { type: 'string' }, scope: { type: 'string' },
        ttl: { type: 'string' }, yes: { type: 'boolean' }, approvals: { type: 'string' }, keys: { type: 'string' }, pr: { type: 'boolean' },
        'pre-push': { type: 'boolean' }, 'base-ref': { type: 'string' }, seen: { type: 'string' }, log: { type: 'string' },
        'checkpoint-key': { type: 'string' }, 'checkpoint-every': { type: 'string' }, checkpoints: { type: 'string' }, 'checkpoint-keys': { type: 'string' },
      },
    });
  } catch (e) {
    out(`aag: ${e.message}`);
    return EXIT.USAGE;
  }
  const v = parsed.values;
  try {
    switch (cmd) {
      case 'keygen': return await keygen(v, out);
      case 'request': return await request(v, out, cwd);
      case 'approve': return await approve(v, out);
      case 'verify': return await verify(v, out, cwd, stdinText);
      case 'log-verify': return await logVerify(v, parsed.positionals, out);
      default:
        out('usage: aag <keygen | request | approve | verify | log-verify> ... (see the top of bin/aag.mjs)');
        return EXIT.USAGE;
    }
  } catch (e) {
    out(`aag: ${e.message}`);
    return EXIT.REJECTED;
  }
}

async function readStdin() {
  if (process.stdin.isTTY) return '';
  const chunks = [];
  for await (const c of process.stdin) chunks.push(c);
  return Buffer.concat(chunks).toString('utf8');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const argv = process.argv.slice(2);
  const stdinText = argv[0] === 'verify' && argv.includes('--pre-push') ? await readStdin() : '';
  process.exitCode = await main(argv, { stdinText });
}
