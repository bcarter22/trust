// SPDX-License-Identifier: MIT
// The audit log: every kind of tampering is detected; checkpoints catch rewrites and truncation.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { appendEvent, entryHash, GENESIS, verifyLog } from '../src/audit-log.mjs';
import { agentKeys, checkpointKeys } from './helpers.mjs';

const cpKey = await checkpointKeys();

/** A 12-entry log with a signed checkpoint every 4 entries. */
async function makeLog() {
  const dir = mkdtempSync(join(tmpdir(), 'aag-log-'));
  const log = join(dir, 'audit.jsonl');
  const cps = join(dir, 'audit.checkpoints');
  for (let i = 1; i <= 12; i++) {
    await appendEvent(log, { type: 'verify', ref: `feat/step-${i}`, ok: i % 3 !== 0 }, { now: Date.parse('2026-06-01T00:00:00Z') + i * 1000, checkpoint: { privateKey: cpKey.privateKey, every: 4, file: cps } });
  }
  const lines = readFileSync(log, 'utf8').trim().split('\n');
  return { lines, cps: readFileSync(cps, 'utf8'), cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

const verify = (lines, cps, keys = [cpKey.publicKey]) => verifyLog(lines.join('\n') + '\n', { checkpoints: cps, checkpointKeys: keys });
const kinds = (r) => [...new Set(r.problems.map((p) => p.kind))].sort();

/** Recompute every hash from line i on, as a careful attacker would. */
function rechain(lines) {
  let prev = GENESIS;
  return lines.map((l, i) => {
    const e = JSON.parse(l);
    const base = { seq: i + 1, at: e.at, event: e.event, prevHash: prev };
    prev = entryHash(base);
    return JSON.stringify({ ...base, hash: prev });
  });
}

test('an untouched log verifies, with 3 checkpoints', async () => {
  const l = await makeLog();
  try {
    assert.equal(l.lines.length, 12);
    assert.equal(l.cps.trim().split('\n').length, 3);
    const r = await verify(l.lines, l.cps);
    assert.equal(r.ok, true, JSON.stringify(r.problems));
    assert.equal(r.count, 12);
  } finally {
    l.cleanup();
  }
});

test('edit: changing one entry is detected at that line', async () => {
  const l = await makeLog();
  try {
    const lines = [...l.lines];
    lines[5] = lines[5].replace('"ok":false', '"ok":true');
    assert.notEqual(lines[5], l.lines[5]);
    const r = await verify(lines, l.cps);
    assert.deepEqual(kinds(r), ['edited']);
    assert.ok(r.problems.some((p) => p.kind === 'edited' && p.line === 6));
  } finally {
    l.cleanup();
  }
});

test('delete: removing an entry is detected', async () => {
  const l = await makeLog();
  try {
    const lines = l.lines.filter((_, i) => i !== 2);
    const r = await verify(lines, l.cps);
    assert.ok(kinds(r).includes('order') && kinds(r).includes('chain'), JSON.stringify(kinds(r)));
  } finally {
    l.cleanup();
  }
});

test('reorder: swapping two entries is detected', async () => {
  const l = await makeLog();
  try {
    const lines = [...l.lines];
    [lines[6], lines[7]] = [lines[7], lines[6]];
    const r = await verify(lines, l.cps);
    assert.ok(kinds(r).includes('order') && kinds(r).includes('chain'), JSON.stringify(kinds(r)));
  } finally {
    l.cleanup();
  }
});

test('insert: a new entry is detected, even when every later hash is recomputed', async () => {
  const l = await makeLog();
  try {
    const forged = JSON.stringify({ seq: 5, at: '2026-06-01T00:00:04Z', event: { type: 'verify', ref: 'sneaky', ok: true }, prevHash: JSON.parse(l.lines[3]).hash, hash: 'f'.repeat(64) });
    const naive = [...l.lines.slice(0, 4), forged, ...l.lines.slice(4)];
    assert.ok(kinds(await verify(naive, l.cps)).includes('order'));
    // A careful attacker rebuilds the whole chain: the chain is clean, the checkpoints are not.
    const careful = rechain(naive);
    const r = await verify(careful, l.cps);
    assert.deepEqual(kinds(r), ['rewritten']);
  } finally {
    l.cleanup();
  }
});

test('edit with the chain rebuilt is caught only by the checkpoints, so they matter', async () => {
  const l = await makeLog();
  try {
    const lines = l.lines.map((x, i) => (i === 1 ? x.replace('feat/step-2', 'feat/other') : x));
    const careful = rechain(lines);
    assert.equal((await verifyLog(careful.join('\n'))).ok, true, 'without checkpoints this goes unseen');
    assert.deepEqual(kinds(await verify(careful, l.cps)), ['rewritten']);
  } finally {
    l.cleanup();
  }
});

test('truncate: cutting the log below a checkpoint is detected', async () => {
  const l = await makeLog();
  try {
    const r = await verify(l.lines.slice(0, 6), l.cps);
    assert.deepEqual(kinds(r), ['truncated']);
    assert.match(r.problems[0].detail, /vouches for 8 entries, the log has 6/);
    // Cutting after the last checkpoint (entry 12 is one) is still caught; past it, nothing can be.
    assert.deepEqual(kinds(await verify(l.lines.slice(0, 11), l.cps)), ['truncated']);
  } finally {
    l.cleanup();
  }
});

test('checkpoints signed by an unknown key, or altered, are rejected', async () => {
  const l = await makeLog();
  try {
    const other = await agentKeys();
    assert.deepEqual(kinds(await verify(l.lines, l.cps, [other.publicKey])), ['checkpoint-signature']);
    const altered = l.cps.replace('"count":8', '"count":7');
    assert.deepEqual(kinds(await verify(l.lines, altered)), ['checkpoint-signature']);
  } finally {
    l.cleanup();
  }
});

test('garbage lines are reported, not fatal; no checkpoints gives a note', async () => {
  const r = await verifyLog('{"not":"an entry"}\nnot json\n');
  assert.equal(r.ok, false);
  assert.deepEqual(kinds(r), ['malformed', 'unreadable']);
  assert.match(r.notes[0], /no checkpoints/);
});
