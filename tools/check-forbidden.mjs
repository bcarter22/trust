#!/usr/bin/env node
// SPDX-License-Identifier: MIT
// Scan every tracked and staged file (the content in the git index) for forbidden terms.
//
// The terms come from a local file OUTSIDE the repo, because the terms themselves must never be
// published:  %USERPROFILE%\.trust\denylist.txt  (override with the TRUST_DENYLIST variable).
// One term per line; blank lines and lines starting with # are ignored. Matching is
// case-insensitive and whole-word. A term ending in * is a prefix: the word may continue after it.
//
// Output is path:line only, never the matched term. File names are checked too (path:name).
// If the denylist is missing: fail locally, skip with a warning in CI.

import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { REPO_ROOT, inCI, isBinaryBuffer, isMain } from './lib.mjs';

export function defaultDenylistPath(env = process.env) {
  if (env.TRUST_DENYLIST) return env.TRUST_DENYLIST;
  return join(env.USERPROFILE || homedir(), '.trust', 'denylist.txt');
}

/** Parse denylist text into RegExps. */
export function parseDenylist(text) {
  const out = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const prefix = line.endsWith('*');
    const term = prefix ? line.slice(0, -1) : line;
    if (!term) continue;
    const esc = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    out.push(new RegExp(`(?<![\\p{L}\\p{N}_])${esc}${prefix ? '' : '(?![\\p{L}\\p{N}_])'}`, 'iu'));
  }
  return out;
}

/** Line numbers (1-based) of text that match any pattern. */
export function hitLines(text, patterns) {
  const hits = [];
  text.split(/\r?\n/).forEach((line, i) => {
    if (patterns.some((re) => re.test(line))) hits.push(i + 1);
  });
  return hits;
}

/** Every path in the index with its blob content: [{ path, content: Buffer }]. */
export function indexBlobs(cwd) {
  const ls = spawnSync('git', ['ls-files', '-s', '-z'], { cwd, encoding: 'buffer', maxBuffer: 1 << 30 });
  if (ls.status !== 0) throw new Error(`git ls-files failed: ${ls.stderr.toString().trim()}`);
  const entries = ls.stdout
    .toString('utf8')
    .split('\0')
    .filter(Boolean)
    .map((e) => {
      const [meta, path] = e.split('\t');
      const [mode, oid] = meta.split(' ');
      return { mode, oid, path };
    })
    .filter((e) => e.mode !== '160000'); // skip submodules
  if (!entries.length) return [];
  const cat = spawnSync('git', ['cat-file', '--batch'], {
    cwd,
    input: entries.map((e) => e.oid).join('\n') + '\n',
    maxBuffer: 1 << 30,
  });
  if (cat.status !== 0) throw new Error(`git cat-file failed: ${cat.stderr.toString().trim()}`);
  const buf = cat.stdout;
  const out = [];
  let pos = 0;
  for (const e of entries) {
    const nl = buf.indexOf(0x0a, pos);
    const header = buf.subarray(pos, nl).toString();
    const size = Number(header.split(' ')[2]);
    out.push({ path: e.path, content: buf.subarray(nl + 1, nl + 1 + size) });
    pos = nl + 1 + size + 1;
  }
  return out;
}

/**
 * Returns { status: 'ok' | 'hits' | 'missing' | 'skipped' | 'empty', hits: string[], files: number }.
 * hits are "path:line" (or "path:name" when the file name itself matches).
 */
export function checkForbidden({ cwd = REPO_ROOT, env = process.env } = {}) {
  const listPath = defaultDenylistPath(env);
  if (!existsSync(listPath)) {
    return { status: inCI(env) ? 'skipped' : 'missing', hits: [], files: 0 };
  }
  const patterns = parseDenylist(readFileSync(listPath, 'utf8'));
  if (!patterns.length) return { status: 'empty', hits: [], files: 0 };
  const hits = [];
  const blobs = indexBlobs(cwd);
  for (const { path, content } of blobs) {
    if (patterns.some((re) => re.test(path))) hits.push(`${path}:name`);
    if (isBinaryBuffer(content)) continue;
    for (const n of hitLines(content.toString('utf8'), patterns)) hits.push(`${path}:${n}`);
  }
  return { status: hits.length ? 'hits' : 'ok', hits, files: blobs.length };
}

/** The lines the CLI prints for a result, and its exit code. Never includes a matched term. */
export function formatReport(r) {
  const lines = [];
  if (r.status === 'skipped') {
    lines.push('check-forbidden: WARNING: no denylist file in CI, check skipped (it runs locally in the hooks)');
  } else if (r.status === 'missing') {
    lines.push('check-forbidden: denylist not found at %USERPROFILE%/.trust/denylist.txt (or TRUST_DENYLIST); create it, one term per line');
  } else if (r.status === 'empty') {
    lines.push('check-forbidden: the denylist holds no terms');
  } else {
    for (const h of r.hits) lines.push(`check-forbidden: ${h}`);
    lines.push(`check-forbidden: ${r.files} file(s) scanned, ${r.hits.length} hit(s)`);
  }
  return { lines, code: r.status === 'ok' || r.status === 'skipped' ? 0 : 1 };
}

if (isMain(import.meta.url)) {
  const { lines, code } = formatReport(checkForbidden());
  for (const l of lines) console.log(l);
  process.exitCode = code;
}
