// SPDX-License-Identifier: MIT
// The three places an approval is enforced:
//   checkStaged  - before a commit (ai-handoff-kit's gated-push --require-approval)
//   checkPrePush - in a pre-push hook (advisory: anyone who controls the machine can skip hooks)
//   checkPullRequest - in CI, on the server (the one an agent cannot skip, once branch protection
//                      requires the check)
// Each returns { ok, reason, detail, diffHash, baseCommit }. Reasons are verifyApproval's, plus:
//   no-allowlist   no approver keys where they must be
//   no-approval    no approval file for this exact diff (detail names the hash to approve)
//   stray-approval-file  something other than .approvals/<hash>.json changed under .approvals/

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { diffHash } from './diff-hash.mjs';
import { parseAllowlist } from './keys.mjs';
import { parseApprovalFile, verifyApproval } from './approval.mjs';
import { APPROVALS_DIR, KEYS_FILE, changedUnder, commitOf, mergeBase, rangeDiff, showFile, stagedDiff } from './git.mjs';

const no = (reason, detail, extra = {}) => ({ ok: false, reason, detail, ...extra });

async function decide({ diffText, baseCommit, allowlistText, allowlistFrom, approvalText, approvalFrom, repo, action, now, seenNonces }) {
  const hash = diffHash(diffText);
  const extra = { diffHash: hash, baseCommit };
  if (allowlistText === null || allowlistText === undefined) return no('no-allowlist', `no approver keys at ${allowlistFrom}`, extra);
  let keys;
  try {
    keys = parseAllowlist(allowlistText);
  } catch (e) {
    return no('no-allowlist', `${allowlistFrom}: ${e.message}`, extra);
  }
  if (approvalText === null || approvalText === undefined) return no('no-approval', `no approval for diff ${hash} on base ${baseCommit} (looked for ${approvalFrom})`, extra);
  const a = parseApprovalFile(approvalText);
  if (!a) return no('malformed', `${approvalFrom} is not an approval file`, extra);
  const r = await verifyApproval(a.envelope, a.signature, keys, { diffText, baseCommit, repo, action, now, seenNonces });
  return { ...r, ...extra };
}

/**
 * The staged change in a working repo, against HEAD.
 * approvalsDir: where to look for <diffHash>.json (may be outside the repo).
 * keysFile: an approver allowlist on disk; by default .github/approval-keys.json as committed at
 * HEAD (never the working copy, which the agent could have just edited).
 */
export async function checkStaged({ dir, approvalsDir, keysFile, repo, now, seenNonces }) {
  const baseCommit = commitOf(dir, 'HEAD');
  const diffText = stagedDiff(dir);
  const approvalPath = join(approvalsDir, `${diffHash(diffText)}.json`);
  return decide({
    diffText,
    baseCommit,
    allowlistText: keysFile ? (existsSync(keysFile) ? readFileSync(keysFile, 'utf8') : null) : showFile(dir, baseCommit, KEYS_FILE),
    allowlistFrom: keysFile || `${KEYS_FILE} at HEAD`,
    approvalText: existsSync(approvalPath) ? readFileSync(approvalPath, 'utf8') : null,
    approvalFrom: approvalPath,
    repo,
    action: 'push',
    now,
    seenNonces,
  });
}

/** The change from the merge base of (base, head) to head, as a pull request or a push shows it. */
async function checkRange({ dir, base, head, repo, action, now, seenNonces, approvalFromWorktree }) {
  const baseTip = commitOf(dir, base);
  const headCommit = commitOf(dir, head);
  const mb = mergeBase(dir, baseTip, headCommit);
  const stray = changedUnder(dir, mb, headCommit, APPROVALS_DIR).filter((c) => !/^\.approvals\/[0-9a-f]{64}\.json$/.test(c.path) || !/^[AM]$/.test(c.status));
  if (stray.length) return no('stray-approval-file', `only new .approvals/<hash>.json files may change here: ${stray.map((c) => `${c.status} ${c.path}`).join(', ')}`, { baseCommit: mb });
  const diffText = rangeDiff(dir, mb, headCommit);
  const rel = `${APPROVALS_DIR}/${diffHash(diffText)}.json`;
  let approvalText = showFile(dir, headCommit, rel);
  if (approvalText === null && approvalFromWorktree) {
    const p = join(dir, rel);
    if (existsSync(p)) approvalText = readFileSync(p, 'utf8');
  }
  return decide({
    diffText,
    baseCommit: mb,
    // The allowlist comes from the target branch, never from the change being checked.
    allowlistText: showFile(dir, baseTip, KEYS_FILE),
    allowlistFrom: `${KEYS_FILE} on ${base}`,
    approvalText,
    approvalFrom: rel,
    repo,
    action,
    now,
    seenNonces,
  });
}

/** CI: the pull request's head against its target branch. The approval must be committed in the PR. */
export function checkPullRequest({ dir, base, head, repo, now }) {
  return checkRange({ dir, base, head, repo, action: 'merge', now, approvalFromWorktree: false });
}

/**
 * pre-push hook: git passes "<local ref> <local sha> <remote ref> <remote sha>" lines on stdin.
 * Every pushed commit is checked against baseRef (default origin/main). Deleting a branch needs no
 * approval. The approval may be committed, or sit uncommitted in .approvals/.
 * Returns { ok, results: [{ ref, ...check }] }.
 */
export async function checkPrePush({ dir, stdinText, baseRef = 'origin/main', repo, now }) {
  const results = [];
  for (const line of String(stdinText).split(/\r?\n/).filter((l) => l.trim())) {
    const [localRef, localSha] = line.trim().split(/\s+/);
    if (/^0+$/.test(localSha)) continue;
    try {
      results.push({ ref: localRef, ...(await checkRange({ dir, base: baseRef, head: localSha, repo, action: 'push', now, approvalFromWorktree: true })) });
    } catch (e) {
      results.push({ ref: localRef, ok: false, reason: 'malformed', detail: e.message });
    }
  }
  return { ok: results.every((r) => r.ok), results };
}
