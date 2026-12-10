#!/usr/bin/env node
// SPDX-License-Identifier: MIT
// Turn a PLAN.md table into a green/red board by running each row's verify command.
//
//   node bin/plan-board.mjs [PLAN.md] [--json] [--timeout <ms>]
//
// PLAN.md needs a markdown table with these four columns (any order, any extra columns ignored):
//
//   | id | title            | status | verify                 |
//   |----|------------------|--------|------------------------|
//   | R1 | Add recipe list  | done   | `npm test -- list`     |
//   | R2 | Add search       | next   |                        |
//
// Rules:
//   - a row with a verify command runs it (in PLAN.md's folder, with a timeout): exit 0 = green
//   - a row marked done with no verify command is red: "done" needs evidence
//   - any other row with no command is not run, and is neither green nor red
//   - backticks around a command are removed; write \| for a literal pipe inside a cell
// Exit codes: 0 no red rows, 1 at least one red row, 2 missing file or malformed table.

import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { isMain, runCommand } from '../lib/run.mjs';

export const COLUMNS = ['id', 'title', 'status', 'verify'];
export const DEFAULT_TIMEOUT_MS = 60_000;
const EMPTY = new Set(['', '-', '—', 'n/a']);

/** Split one table line into trimmed cells, honouring \| as a literal pipe. */
export function cells(line) {
  const t = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  return t.split(/(?<!\\)\|/).map((c) => c.replace(/\\\|/g, '|').trim());
}

/**
 * Find the first table with the four columns. Returns { rows: [{ id, title, status, verify }] }.
 * Throws an Error with a readable message if the table is missing or malformed.
 */
export function parsePlan(md) {
  const lines = md.split(/\r?\n/);
  for (let i = 0; i < lines.length - 1; i++) {
    if (!lines[i].trim().startsWith('|')) continue;
    const header = cells(lines[i]).map((h) => h.toLowerCase());
    if (!COLUMNS.every((c) => header.includes(c))) continue;
    const sep = cells(lines[i + 1]);
    if (sep.length !== header.length || !sep.every((c) => /^:?-+:?$/.test(c))) {
      throw new Error(`line ${i + 2}: the line after the header must be a separator like |---|---|---|---|`);
    }
    const idx = Object.fromEntries(COLUMNS.map((c) => [c, header.indexOf(c)]));
    const rows = [];
    for (let j = i + 2; j < lines.length && lines[j].trim().startsWith('|'); j++) {
      const row = cells(lines[j]);
      if (row.length !== header.length) {
        throw new Error(`line ${j + 1}: expected ${header.length} cells, found ${row.length}`);
      }
      const verify = row[idx.verify].replace(/^`+|`+$/g, '').trim();
      const id = row[idx.id];
      if (!id) throw new Error(`line ${j + 1}: the id cell is empty`);
      rows.push({ id, title: row[idx.title], status: row[idx.status], verify: EMPTY.has(verify.toLowerCase()) ? '' : verify });
    }
    if (!rows.length) throw new Error(`line ${i + 1}: the plan table has no rows`);
    const dupes = rows.map((r) => r.id).filter((id, n, all) => all.indexOf(id) !== n);
    if (dupes.length) throw new Error(`duplicate id(s): ${[...new Set(dupes)].join(', ')}`);
    return { rows };
  }
  throw new Error(`no table with the columns | ${COLUMNS.join(' | ')} | was found`);
}

const isDone = (status) => /^(done|complete|completed)$/i.test(status.trim());

/** Run every row. Resolves to { results, summary }. */
export async function runBoard(rows, { cwd, timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
  const results = [];
  for (const r of rows) {
    if (!r.verify) {
      results.push(isDone(r.status)
        ? { ...r, result: 'red', reason: 'marked done but has no verify command' }
        : { ...r, result: 'not-run', reason: 'no verify command' });
      continue;
    }
    const out = await runCommand(r.verify, { cwd, timeoutMs });
    if (out.timedOut) results.push({ ...r, result: 'red', reason: `timed out after ${timeoutMs} ms`, ms: out.ms });
    else if (out.code === 0) results.push({ ...r, result: 'green', ms: out.ms });
    else results.push({ ...r, result: 'red', reason: `exit ${out.code}`, ms: out.ms, tail: out.output.trim().split(/\r?\n/).slice(-5) });
  }
  const count = (k) => results.filter((x) => x.result === k).length;
  return { results, summary: { green: count('green'), red: count('red'), notRun: count('not-run') } };
}

/** Human-readable board lines. */
export function formatBoard({ results, summary }) {
  const label = { green: 'GREEN', red: 'RED  ', 'not-run': '-    ' };
  const lines = [];
  for (const r of results) {
    lines.push(`${label[r.result]}  ${r.id}  ${r.title}  [${r.status || 'no status'}]${r.reason ? `  (${r.reason})` : ''}`);
    for (const t of r.tail || []) lines.push(`         | ${t}`);
  }
  lines.push(`plan-board: ${summary.green} green, ${summary.red} red, ${summary.notRun} not run`);
  return lines;
}

/** CLI entry. Resolves to { code, lines }. */
export async function main(argv) {
  let values;
  let positionals;
  try {
    ({ values, positionals } = parseArgs({
      args: argv,
      allowPositionals: true,
      options: { json: { type: 'boolean', default: false }, timeout: { type: 'string' } },
    }));
  } catch (e) {
    return { code: 2, lines: [`plan-board: ${e.message}`] };
  }
  const file = resolve(positionals[0] || 'PLAN.md');
  const timeoutMs = values.timeout === undefined ? DEFAULT_TIMEOUT_MS : Number(values.timeout);
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) return { code: 2, lines: ['plan-board: --timeout must be a positive number of milliseconds'] };
  if (!existsSync(file)) return { code: 2, lines: [`plan-board: no such file: ${positionals[0] || 'PLAN.md'}`] };
  let rows;
  try {
    ({ rows } = parsePlan(readFileSync(file, 'utf8')));
  } catch (e) {
    return { code: 2, lines: [`plan-board: malformed plan: ${e.message}`] };
  }
  const board = await runBoard(rows, { cwd: dirname(file), timeoutMs });
  const lines = values.json ? [JSON.stringify(board, null, 2)] : formatBoard(board);
  return { code: board.summary.red ? 1 : 0, lines };
}

if (isMain(import.meta.url)) {
  const { code, lines } = await main(process.argv.slice(2));
  for (const l of lines) console.log(l);
  process.exitCode = code;
}
