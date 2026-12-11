// SPDX-License-Identifier: MIT
// Types for agent-approval-gate (hand-written; the code is plain JavaScript with JSDoc).

/** RFC 8785 canonical JSON text. Throws TypeError for values JSON cannot carry exactly. */
export function canonicalize(value: unknown): string;
/** canonicalize() as UTF-8 bytes. */
export function canonicalBytes(value: unknown): Uint8Array;

/** Line endings normalised to LF. */
export function normalizeEol(text: string): string;
/** The normalised diff that diffHash hashes: LF line endings, file sections sorted by path. */
export function canonicalDiff(diffText: string): string;
/** SHA-256 (lowercase hex) of canonicalDiff(diffText). */
export function diffHash(diffText: string): string;

export interface KeyPair {
  /** 64 hex characters. Keep it away from the agent. */
  privateKey: string;
  /** 64 hex characters. */
  publicKey: string;
  /** First 16 hex characters of SHA-256(publicKey). */
  keyId: string;
}
/** A new Ed25519 key pair. A seed makes it deterministic (tests only). */
export function generateKeyPair(seed?: Uint8Array | string): Promise<KeyPair>;
export function keyId(publicKey: Uint8Array | string): string;
export function publicKeyOf(privateKey: Uint8Array | string): Promise<string>;
/** Parse { "approvers": [{ "name", "publicKey" }] } into keyId -> approver. Throws if malformed. */
export function parseAllowlist(json: string | object): Map<string, { name: string; publicKey: string }>;

export type Scope = 'push' | 'merge';
export const SCOPES: Scope[];

export interface Envelope {
  v: 1;
  /** "owner/name" */
  repo: string;
  /** Full commit id the diff is against. */
  baseCommit: string;
  /** diffHash() of the approved diff. */
  diffHash: string;
  scope: Scope[];
  /** 32 lowercase hex characters. */
  nonce: string;
  /** YYYY-MM-DDTHH:MM:SSZ */
  issuedAt: string;
  /** YYYY-MM-DDTHH:MM:SSZ, at most 30 days after issuedAt. */
  expiresAt: string;
}
export interface Signature {
  keyId: string;
  /** Ed25519 signature, 128 hex characters. */
  value: string;
}
export interface Approval {
  envelope: Envelope;
  signature: Signature;
}

export interface CreateApprovalOptions {
  repo: string;
  baseCommit: string;
  /** Preferred: the diff the approver read (hashed here). */
  diffText?: string;
  diffHash?: string;
  scope?: Scope[];
  nonce?: string;
  issuedAt?: string;
  expiresAt?: string;
  /** Lifetime when expiresAt is not given. Default 24 hours. */
  ttlMs?: number;
  now?: number;
}
export function createApproval(opts: CreateApprovalOptions, privateKey: Uint8Array | string): Promise<Approval>;
/** Problems with an envelope's shape; empty when well formed. */
export function envelopeProblems(envelope: unknown): string[];
/** The exact bytes an approver signs. */
export function signingBytes(envelope: Envelope): Uint8Array;
export function parseApprovalFile(text: string): Approval | null;
export function approvalFileText(approval: Approval): string;

export type Reason =
  | 'malformed'
  | 'unknown-key'
  | 'bad-signature'
  | 'repo-mismatch'
  | 'base-mismatch'
  | 'diff-mismatch'
  | 'scope-mismatch'
  | 'expired'
  | 'replayed';
export const REASONS: Reason[];

export interface VerifyOptions {
  /** The diff actually being pushed or merged. */
  diffText: string;
  /** The commit that diff is against. */
  baseCommit: string;
  repo?: string;
  action?: Scope;
  now?: number | Date | string;
  seenNonces?: { has(nonce: string): boolean };
}
export type VerifyResult =
  | { ok: true; envelope: Envelope; keyId: string; approver: string }
  | { ok: false; reason: Reason; detail?: string };
/** Never throws on bad input. */
export function verifyApproval(
  envelope: unknown,
  signature: unknown,
  approverPublicKeys: Map<string, { name?: string; publicKey: string }> | Array<Uint8Array | string>,
  opts: VerifyOptions,
): Promise<VerifyResult>;

export const GENESIS: string;
export interface LogEntry {
  seq: number;
  at: string;
  event: Record<string, unknown>;
  prevHash: string;
  hash: string;
}
export interface Checkpoint {
  count: number;
  head: string;
  at: string;
  keyId: string;
  sig: string;
}
export function entryHash(entry: Omit<LogEntry, 'hash'>): string;
export function makeCheckpoint(cp: { count: number; head: string; at: string }, privateKey: Uint8Array | string): Promise<Checkpoint>;
export function appendEvent(
  file: string,
  event: Record<string, unknown>,
  opts?: { now?: number; checkpoint?: { privateKey: string; every: number; file: string } },
): Promise<LogEntry>;
export type LogProblemKind = 'unreadable' | 'malformed' | 'order' | 'chain' | 'edited' | 'checkpoint-signature' | 'truncated' | 'rewritten';
export function verifyLog(
  logText: string,
  opts?: { checkpoints?: string; checkpointKeys?: string[] },
): Promise<{ ok: boolean; count: number; problems: { line: number; kind: LogProblemKind; detail: string }[]; notes: string[] }>;

export type CheckReason = Reason | 'no-allowlist' | 'no-approval' | 'stray-approval-file';
export type CheckResult =
  | { ok: true; envelope: Envelope; keyId: string; approver: string; diffHash: string; baseCommit: string }
  | { ok: false; reason: CheckReason; detail?: string; diffHash?: string; baseCommit?: string };
export function checkStaged(opts: { dir: string; approvalsDir: string; keysFile?: string; repo?: string; now?: number; seenNonces?: { has(n: string): boolean } }): Promise<CheckResult>;
export function checkPullRequest(opts: { dir: string; base: string; head: string; repo?: string; now?: number }): Promise<CheckResult>;
export function checkPrePush(opts: { dir: string; stdinText: string; baseRef?: string; repo?: string; now?: number }): Promise<{ ok: boolean; results: Array<CheckResult & { ref: string }> }>;

export const APPROVALS_DIR: '.approvals';
export const KEYS_FILE: '.github/approval-keys.json';
