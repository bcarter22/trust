// SPDX-License-Identifier: MIT
// agent-approval-gate: a person signs off on the exact diff, with a key the agent never holds.
export { canonicalize, canonicalBytes } from './canonical.mjs';
export { canonicalDiff, diffHash, normalizeEol } from './diff-hash.mjs';
export { generateKeyPair, keyId, parseAllowlist, publicKeyOf } from './keys.mjs';
export { createApproval, envelopeProblems, parseApprovalFile, approvalFileText, signingBytes, verifyApproval, REASONS, SCOPES } from './approval.mjs';
export { appendEvent, entryHash, makeCheckpoint, verifyLog, GENESIS } from './audit-log.mjs';
export { checkPrePush, checkPullRequest, checkStaged } from './enforce.mjs';
export { APPROVALS_DIR, KEYS_FILE } from './git.mjs';
