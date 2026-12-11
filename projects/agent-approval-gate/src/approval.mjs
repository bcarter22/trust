// SPDX-License-Identifier: MIT
// Approval envelopes: a person's signed "yes" to one exact diff on one exact base commit.
//
// Envelope (FORMAT.md has the details):
//   { v: 1, repo, baseCommit, diffHash, scope: ["push", ...], nonce, issuedAt, expiresAt }
// Signed bytes: "agent-approval-gate/approval/v1\n" + canonicalize(envelope)   (RFC 8785)
// Signature:    { keyId, value }   Ed25519 by an approver key; value is 128 hex characters.
// An approval file (.approvals/<diffHash>.json) holds { envelope, signature }.

import { randomBytes } from 'node:crypto';
import { canonicalize } from './canonical.mjs';
import { diffHash as hashDiff } from './diff-hash.mjs';
import { keyId as idOf, publicKeyOf, sign, toHex, keyBytes, verifySig } from './keys.mjs';

export const VERSION = 1;
export const DOMAIN = 'agent-approval-gate/approval/v1\n';
export const SCOPES = ['push', 'merge'];
/** Allowed difference between clocks when checking issuedAt. */
export const CLOCK_SKEW_MS = 5 * 60 * 1000;
export const MAX_LIFETIME_MS = 30 * 24 * 60 * 60 * 1000;
export const REASONS = ['malformed', 'unknown-key', 'bad-signature', 'repo-mismatch', 'base-mismatch', 'diff-mismatch', 'scope-mismatch', 'expired', 'replayed'];

const FIELDS = ['v', 'repo', 'baseCommit', 'diffHash', 'scope', 'nonce', 'issuedAt', 'expiresAt'];
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;
const SHA = /^[0-9a-f]{40}([0-9a-f]{24})?$/; // SHA-1 or SHA-256 object ids
const HEX64 = /^[0-9a-f]{64}$/;
const REPO = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

/** Seconds-precision UTC timestamp. */
export const isoSeconds = (ms) => new Date(Math.floor(ms / 1000) * 1000).toISOString().replace('.000Z', 'Z');

/** Problems with an envelope's shape (empty = well formed). */
export function envelopeProblems(env) {
  if (!env || typeof env !== 'object' || Array.isArray(env)) return ['envelope is not an object'];
  const p = [];
  for (const k of Object.keys(env)) if (!FIELDS.includes(k)) p.push(`unknown field "${k}"`);
  for (const k of FIELDS) if (!(k in env)) p.push(`missing field "${k}"`);
  if (p.length) return p;
  if (env.v !== VERSION) p.push(`v must be ${VERSION}`);
  if (typeof env.repo !== 'string' || !REPO.test(env.repo)) p.push('repo must be "owner/name"');
  if (typeof env.baseCommit !== 'string' || !SHA.test(env.baseCommit)) p.push('baseCommit must be a full lowercase commit id');
  if (typeof env.diffHash !== 'string' || !HEX64.test(env.diffHash)) p.push('diffHash must be 64 lowercase hex characters');
  if (!Array.isArray(env.scope) || !env.scope.length || !env.scope.every((s) => SCOPES.includes(s)) || new Set(env.scope).size !== env.scope.length) p.push(`scope must be a non-empty list from ${SCOPES.join(', ')}`);
  if (typeof env.nonce !== 'string' || !/^[0-9a-f]{32}$/.test(env.nonce)) p.push('nonce must be 32 lowercase hex characters');
  for (const k of ['issuedAt', 'expiresAt']) if (typeof env[k] !== 'string' || !ISO.test(env[k]) || Number.isNaN(Date.parse(env[k]))) p.push(`${k} must be YYYY-MM-DDTHH:MM:SSZ`);
  if (!p.length) {
    const life = Date.parse(env.expiresAt) - Date.parse(env.issuedAt);
    if (life <= 0) p.push('expiresAt must be after issuedAt');
    else if (life > MAX_LIFETIME_MS) p.push('an approval may last at most 30 days');
  }
  return p;
}

/** The exact bytes an approver signs. */
export function signingBytes(envelope) {
  return new TextEncoder().encode(DOMAIN + canonicalize(envelope));
}

/**
 * Build and sign an approval.
 * Give diffText (preferred: the hash is computed here from what the approver read) or diffHash.
 * @returns {Promise<{ envelope: object, signature: { keyId: string, value: string } }>}
 */
export async function createApproval({ repo, baseCommit, diffText, diffHash, scope = ['push'], nonce, issuedAt, expiresAt, ttlMs = 24 * 60 * 60 * 1000, now = Date.now() }, privateKey) {
  const envelope = {
    v: VERSION,
    repo,
    baseCommit,
    diffHash: diffText !== undefined ? hashDiff(diffText) : diffHash,
    scope: [...scope].sort(),
    nonce: nonce || toHex(randomBytes(16)),
    issuedAt: issuedAt || isoSeconds(now),
    expiresAt: expiresAt || isoSeconds(now + ttlMs),
  };
  const p = envelopeProblems(envelope);
  if (p.length) throw new TypeError(`cannot create approval: ${p.join('; ')}`);
  keyBytes(privateKey, 'private key');
  const pk = await publicKeyOf(privateKey);
  return { envelope, signature: { keyId: idOf(pk), value: await sign(signingBytes(envelope), privateKey) } };
}

const asMs = (now) => (now instanceof Date ? now.getTime() : typeof now === 'string' ? Date.parse(now) : now);
const fail = (reason, detail) => ({ ok: false, reason, detail });

/**
 * Check an approval against the change it is supposed to cover. Never throws on bad input.
 *
 * approverPublicKeys: Map keyId -> { publicKey } (from parseAllowlist), or an array of hex keys.
 * opts.diffText:   the diff actually being pushed or merged (its hash is recomputed here)
 * opts.baseCommit: the commit that diff is against
 * opts.repo:       optional; when given, the envelope must name the same repo
 * opts.action:     optional; when given ("push" or "merge"), it must be in the envelope's scope
 * opts.now:        ms, Date or ISO string (default Date.now())
 * opts.seenNonces: optional Set (or anything with has()) of nonces already used
 *
 * Order: malformed → unknown-key → bad-signature → repo → base → diff → scope → expired → replayed.
 * Nothing about the envelope is believed until its signature checks out.
 * @returns {Promise<{ ok: true, envelope, keyId, approver } | { ok: false, reason: string, detail?: string }>}
 */
export async function verifyApproval(envelope, signature, approverPublicKeys, opts = {}) {
  try {
    const p = envelopeProblems(envelope);
    if (p.length) return fail('malformed', p.join('; '));
    if (!signature || typeof signature.keyId !== 'string' || typeof signature.value !== 'string') return fail('malformed', 'signature must be { keyId, value }');
    if (typeof opts.diffText !== 'string' || typeof opts.baseCommit !== 'string') return fail('malformed', 'diffText and baseCommit are required to verify');

    const keys = new Map();
    if (approverPublicKeys instanceof Map) for (const [id, v] of approverPublicKeys) keys.set(id, { name: v.name || id, publicKey: v.publicKey });
    else for (const k of approverPublicKeys || []) keys.set(idOf(k), { name: idOf(k), publicKey: toHex(keyBytes(k)) });
    const approver = keys.get(signature.keyId);
    if (!approver) return fail('unknown-key', `key ${signature.keyId} is not on the allowlist`);
    if (!(await verifySig(signingBytes(envelope), signature.value, approver.publicKey))) return fail('bad-signature', 'the signature does not match this envelope and key');

    if (opts.repo !== undefined && envelope.repo !== opts.repo) return fail('repo-mismatch', `approved for ${envelope.repo}, not ${opts.repo}`);
    if (envelope.baseCommit !== opts.baseCommit.toLowerCase()) return fail('base-mismatch', `approved against ${envelope.baseCommit.slice(0, 12)}, but the change is against ${opts.baseCommit.slice(0, 12)}`);
    const actual = hashDiff(opts.diffText);
    if (envelope.diffHash !== actual) return fail('diff-mismatch', `approved diff ${envelope.diffHash.slice(0, 12)}, actual diff ${actual.slice(0, 12)}`);
    if (opts.action !== undefined && !envelope.scope.includes(opts.action)) return fail('scope-mismatch', `approved for ${envelope.scope.join(', ')}, not ${opts.action}`);
    const now = asMs(opts.now ?? Date.now());
    if (!Number.isFinite(now)) return fail('malformed', 'now is not a time');
    if (now > Date.parse(envelope.expiresAt)) return fail('expired', `expired at ${envelope.expiresAt}`);
    if (now + CLOCK_SKEW_MS < Date.parse(envelope.issuedAt)) return fail('expired', `not valid until ${envelope.issuedAt}`);
    if (opts.seenNonces && opts.seenNonces.has(envelope.nonce)) return fail('replayed', 'this approval has already been used');
    return { ok: true, envelope, keyId: signature.keyId, approver: approver.name };
  } catch (e) {
    return fail('malformed', e.message);
  }
}

/** Parse an approval file's text. Returns { envelope, signature } or null. */
export function parseApprovalFile(text) {
  try {
    const j = JSON.parse(text);
    if (!j || typeof j !== 'object' || !j.envelope || !j.signature) return null;
    const keys = Object.keys(j).sort().join(',');
    return keys === 'envelope,signature' ? j : null;
  } catch {
    return null;
  }
}

/** Approval file text: stable, readable JSON. */
export const approvalFileText = (a) => JSON.stringify({ envelope: a.envelope, signature: a.signature }, null, 2) + '\n';
