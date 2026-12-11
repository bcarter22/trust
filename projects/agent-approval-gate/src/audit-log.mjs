// SPDX-License-Identifier: MIT
// A tamper-evident, append-only audit log: JSON Lines, one entry per line, hash-chained.
//
//   entry = { seq, at, event, prevHash, hash }
//   hash  = SHA-256( "agent-approval-gate/log/v1\n" + canonicalize({ seq, at, event, prevHash }) )
//   the first entry's prevHash is 64 zeros
//
// The chain alone shows an edited, deleted, reordered or inserted line, unless whoever changed it
// also rewrote every hash after it. Signed checkpoints close that gap: every N entries a key that
// is NOT kept with the log signs { count, head }, and the checkpoints go to a separate file (ideally
// somewhere the agent cannot write). A checkpoint then catches a rewritten chain and a log that was
// cut short below it. What happened after the last checkpoint can still be cut off unseen: keep
// checkpoints frequent, and copy them off the machine.
// This is detection, not prevention: the file is an ordinary file.

import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { canonicalize } from './canonical.mjs';
import { keyId as idOf, publicKeyOf, sign, verifySig } from './keys.mjs';
import { isoSeconds } from './approval.mjs';

export const GENESIS = '0'.repeat(64);
const LOG_DOMAIN = 'agent-approval-gate/log/v1\n';
const CP_DOMAIN = 'agent-approval-gate/checkpoint/v1\n';

/** The hash of one entry (without its own hash field). */
export function entryHash({ seq, at, event, prevHash }) {
  return createHash('sha256').update(LOG_DOMAIN + canonicalize({ seq, at, event, prevHash }), 'utf8').digest('hex');
}

/** Parse JSONL text into entries; blank lines are skipped. Returns { entries, problems }. */
function parseLines(text, what) {
  const entries = [];
  const problems = [];
  String(text).split(/\r?\n/).forEach((line, i) => {
    if (!line.trim()) return;
    try {
      entries.push({ line: i + 1, value: JSON.parse(line) });
    } catch {
      problems.push({ line: i + 1, kind: 'unreadable', detail: `${what} line ${i + 1} is not JSON` });
    }
  });
  return { entries, problems };
}

/** Last entry in a log file, or null. */
function lastEntry(file) {
  if (!existsSync(file)) return null;
  const lines = readFileSync(file, 'utf8').split(/\r?\n/).filter((l) => l.trim());
  return lines.length ? JSON.parse(lines[lines.length - 1]) : null;
}

/** The bytes a checkpoint key signs. */
export const checkpointBytes = ({ count, head, at }) => new TextEncoder().encode(CP_DOMAIN + canonicalize({ count, head, at }));

/** A signed checkpoint for a log of `count` entries whose last hash is `head`. */
export async function makeCheckpoint({ count, head, at }, privateKey) {
  const pk = await publicKeyOf(privateKey);
  return { count, head, at, keyId: idOf(pk), sig: await sign(checkpointBytes({ count, head, at }), privateKey) };
}

/**
 * Append one event (a JSON object) to the log file. Returns the new entry.
 * With checkpoint: { privateKey, every, file }, a signed checkpoint is appended to that file
 * whenever the entry count is a multiple of `every`.
 */
export async function appendEvent(file, event, { now = Date.now(), checkpoint } = {}) {
  if (!event || typeof event !== 'object' || Array.isArray(event)) throw new TypeError('event must be a JSON object');
  const prev = lastEntry(file);
  const base = { seq: prev ? prev.seq + 1 : 1, at: isoSeconds(now), event, prevHash: prev ? prev.hash : GENESIS };
  const entry = { ...base, hash: entryHash(base) };
  mkdirSync(dirname(file), { recursive: true });
  appendFileSync(file, JSON.stringify(entry) + '\n');
  if (checkpoint && checkpoint.every > 0 && entry.seq % checkpoint.every === 0) {
    const cp = await makeCheckpoint({ count: entry.seq, head: entry.hash, at: entry.at }, checkpoint.privateKey);
    mkdirSync(dirname(checkpoint.file), { recursive: true });
    appendFileSync(checkpoint.file, JSON.stringify(cp) + '\n');
  }
  return entry;
}

/**
 * Verify a log (JSONL text) and, optionally, its checkpoints (JSONL text) against a list of
 * checkpoint public keys (hex). Returns { ok, count, problems: [{ line, kind, detail }], notes }.
 * kinds: unreadable, malformed, order (seq out of place: a deletion, insertion or reorder),
 * chain (prevHash does not match the entry before), edited (hash does not match the content),
 * checkpoint-signature, truncated (shorter than a checkpoint says), rewritten (hash at a
 * checkpoint differs).
 */
export async function verifyLog(logText, { checkpoints, checkpointKeys = [] } = {}) {
  const { entries, problems } = parseLines(logText, 'log');
  const notes = [];
  let prevHash = GENESIS;
  entries.forEach(({ line, value: e }, i) => {
    if (!e || typeof e !== 'object' || typeof e.seq !== 'number' || typeof e.hash !== 'string' || typeof e.prevHash !== 'string' || !e.event) {
      problems.push({ line, kind: 'malformed', detail: `log line ${line} is not a log entry` });
      prevHash = e && typeof e.hash === 'string' ? e.hash : prevHash;
      return;
    }
    if (e.seq !== i + 1) problems.push({ line, kind: 'order', detail: `log line ${line} has seq ${e.seq}, expected ${i + 1} (an entry was deleted, inserted or moved)` });
    if (e.prevHash !== prevHash) problems.push({ line, kind: 'chain', detail: `log line ${line} does not follow the entry before it` });
    let recomputed = null;
    try {
      recomputed = entryHash(e);
    } catch {
      /* unrepresentable content counts as edited */
    }
    if (recomputed !== e.hash) problems.push({ line, kind: 'edited', detail: `log line ${line} was changed after it was written` });
    prevHash = e.hash;
  });

  if (checkpoints === undefined) {
    notes.push('no checkpoints given: a log cut short, or rewritten with fresh hashes, cannot be detected');
  } else {
    const keys = new Map(checkpointKeys.map((k) => [idOf(k), k]));
    const cps = parseLines(checkpoints, 'checkpoint');
    problems.push(...cps.problems);
    for (const { line, value: cp } of cps.entries) {
      const pk = cp && keys.get(cp.keyId);
      const good = pk && Number.isInteger(cp.count) && cp.count > 0 && (await verifySig(checkpointBytes(cp), cp.sig, pk));
      if (!good) {
        problems.push({ line, kind: 'checkpoint-signature', detail: `checkpoint line ${line} is not signed by a trusted checkpoint key` });
        continue;
      }
      if (cp.count > entries.length) problems.push({ line, kind: 'truncated', detail: `checkpoint line ${line} vouches for ${cp.count} entries, the log has ${entries.length}` });
      else if (entries[cp.count - 1].value.hash !== cp.head) problems.push({ line, kind: 'rewritten', detail: `entry ${cp.count} does not match checkpoint line ${line}` });
    }
    if (!cps.entries.length) notes.push('the checkpoint file is empty');
  }
  return { ok: problems.length === 0, count: entries.length, problems, notes };
}
