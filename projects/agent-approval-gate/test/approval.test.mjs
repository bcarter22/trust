// SPDX-License-Identifier: MIT
// Approvals: bound to one diff, one base commit, one repo and a time window; never reusable.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApproval, envelopeProblems, verifyApproval } from '../src/approval.mjs';
import { parseAllowlist } from '../src/keys.mjs';
import { agentKeys, approverKeys, BASE, DIFF_A, DIFF_B, REPO } from './helpers.mjs';

const NOW = Date.parse('2026-06-01T12:00:00Z');
const approver = await approverKeys();
const agent = await agentKeys();
const allow = parseAllowlist({ approvers: [{ name: 'Robin', publicKey: approver.publicKey }] });
const approve = (over = {}, key = approver.privateKey) => createApproval({ repo: REPO, baseCommit: BASE, diffText: DIFF_A, scope: ['push', 'merge'], now: NOW, ...over }, key);
const check = (a, opts = {}) => verifyApproval(a.envelope, a.signature, allow, { diffText: DIFF_A, baseCommit: BASE, repo: REPO, now: NOW + 60_000, ...opts });

test('a valid approval for the exact diff passes and names the approver', async () => {
  const a = await approve();
  const r = await check(a);
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.approver, 'Robin');
  assert.equal(r.keyId, approver.keyId);
  assert.deepEqual(envelopeProblems(a.envelope), []);
});

test('an approval for diff A is rejected on diff B (one character different)', async () => {
  const r = await check(await approve(), { diffText: DIFF_B });
  assert.equal(r.reason, 'diff-mismatch');
});

test('the same diff on a different base commit is rejected', async () => {
  const r = await check(await approve(), { baseCommit: 'b'.repeat(40) });
  assert.equal(r.reason, 'base-mismatch');
});

test('expired, and not yet valid (beyond 5 minutes of clock skew)', async () => {
  const a = await approve({ ttlMs: 60 * 60 * 1000 });
  assert.equal((await check(a, { now: NOW + 60 * 60 * 1000 })).ok, true, 'still valid at the last second');
  assert.equal((await check(a, { now: NOW + 60 * 60 * 1000 + 1000 })).reason, 'expired');
  assert.equal((await check(a, { now: NOW - 4 * 60 * 1000 })).ok, true, 'small clock skew is fine');
  assert.equal((await check(a, { now: NOW - 6 * 60 * 1000 })).reason, 'expired');
});

test('a replayed nonce is rejected', async () => {
  const a = await approve();
  assert.equal((await check(a, { seenNonces: new Set(['0'.repeat(32)]) })).ok, true);
  assert.equal((await check(a, { seenNonces: new Set([a.envelope.nonce]) })).reason, 'replayed');
});

test('a key that is not on the allowlist is rejected, even with a valid signature', async () => {
  const selfSigned = await approve({}, agent.privateKey);
  assert.equal((await check(selfSigned)).reason, 'unknown-key');
  // Claiming the approver's key id does not help: the signature does not match that key.
  const forged = { envelope: selfSigned.envelope, signature: { ...selfSigned.signature, keyId: approver.keyId } };
  assert.equal((await check(forged)).reason, 'bad-signature');
});

test('tampering with any envelope field breaks the signature', async () => {
  const a = await approve();
  const changes = {
    repo: 'example/other',
    baseCommit: 'c'.repeat(40),
    diffHash: 'd'.repeat(64),
    scope: ['push'],
    nonce: 'e'.repeat(32),
    issuedAt: '2026-06-01T11:00:00Z',
    expiresAt: '2026-06-09T12:00:00Z',
  };
  for (const [k, v] of Object.entries(changes)) {
    const r = await verifyApproval({ ...a.envelope, [k]: v }, a.signature, allow, { diffText: DIFF_A, baseCommit: BASE, now: NOW + 60_000 });
    assert.equal(r.reason, 'bad-signature', k);
  }
  const flipped = a.signature.value.replace(/^./, (c) => (c === '0' ? '1' : '0'));
  assert.equal((await check({ envelope: a.envelope, signature: { ...a.signature, value: flipped } })).reason, 'bad-signature', 'signature');
});

test('repo and scope are enforced when the caller names them', async () => {
  assert.equal((await check(await approve(), { repo: 'example/other' })).reason, 'repo-mismatch');
  assert.equal((await check(await approve({ scope: ['push'] }), { action: 'merge' })).reason, 'scope-mismatch');
  assert.equal((await check(await approve({ scope: ['push'] }), { action: 'push' })).ok, true);
});

test('malformed envelopes: unknown or missing fields, bad values, too long a lifetime', async () => {
  const a = await approve();
  const bad = [
    { ...a.envelope, extra: 1 },
    (({ nonce, ...rest }) => rest)(a.envelope),
    { ...a.envelope, v: 2 },
    { ...a.envelope, scope: [] },
    { ...a.envelope, scope: ['deploy'] },
    { ...a.envelope, baseCommit: 'main' },
    { ...a.envelope, expiresAt: a.envelope.issuedAt },
    { ...a.envelope, expiresAt: '2026-08-01T12:00:00Z' },
  ];
  for (const env of bad) assert.equal((await check({ envelope: env, signature: a.signature })).reason, 'malformed', JSON.stringify(env));
  assert.equal((await check({ envelope: a.envelope, signature: null })).reason, 'malformed');
  await assert.rejects(() => approve({ baseCommit: 'nope' }), TypeError);
});

test('verifyApproval never throws, whatever it is given', async () => {
  const junk = [null, undefined, 0, 'x', [], {}, { v: 1 }, new Date(), Symbol.iterator];
  for (const e of junk) for (const s of junk) {
    const r = await verifyApproval(e, s, allow, { diffText: DIFF_A, baseCommit: BASE });
    assert.equal(r.ok, false);
  }
  const a = await approve();
  assert.equal((await verifyApproval(a.envelope, a.signature, ['not hex'], { diffText: DIFF_A, baseCommit: BASE })).ok, false);
  assert.equal((await verifyApproval(a.envelope, a.signature, allow, {})).reason, 'malformed');
});
