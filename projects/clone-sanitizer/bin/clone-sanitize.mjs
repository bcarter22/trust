#!/usr/bin/env node
// SPDX-License-Identifier: MIT
// clone-sanitize fix <dir>     remove or neutralise everything that could run code or reconfigure an agent
// clone-sanitize check <dir>   change nothing; list what fix would do and what needs a human look
//   --json                     print the report as JSON
//   --strip-instructions       fix: also remove agent instruction files (CLAUDE.md, AGENTS.md, ...)
//   --allow-flagged            check: flagged items alone don't fail (they are still listed)
// Exit codes: 0 done / clean; 1 check found something; 2 refused or failed (fail closed); 3 usage.
// It never follows a symlink and never runs anything from the repository.
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sanitize, SanitizeError } from '../src/sanitize.mjs';

const USAGE = 'usage: clone-sanitize fix|check <dir> [--json] [--strip-instructions] [--allow-flagged]';

/** @param {import('../index.d.ts').Report} r */
export function formatReport(r) {
  const verb = r.mode === 'check' ? 'would remove' : 'removed';
  const verb2 = r.mode === 'check' ? 'would neutralise' : 'neutralised';
  const out = [];
  for (const x of r.refused) out.push(`REFUSED      ${x.path}  ${x.why}`);
  for (const x of r.removed) out.push(`${verb.padEnd(16)} ${x.path}  ${x.why}`);
  for (const x of r.neutralised) out.push(`${verb2.padEnd(16)} ${x.path}  ${x.changes.join('; ')}`);
  for (const x of r.flagged) out.push(`flagged          ${x.path}  ${x.why}`);
  for (const a of r.advice) out.push(`advice: ${a}`);
  out.push(`clone-sanitize ${r.mode}: ${r.removed.length} ${verb}, ${r.neutralised.length} ${verb2}, ${r.flagged.length} flagged, ${r.refused.length} refused`);
  return out.join('\n');
}

/**
 * @param {string[]} argv
 * @param {{ log?: (s: string) => void }} [io]
 * @returns {number}
 */
export function main(argv, { log = console.log } = {}) {
  const flags = new Set(argv.filter((a) => a.startsWith('--')));
  const [cmd, dir, ...extra] = argv.filter((a) => !a.startsWith('--'));
  const known = new Set(['--json', '--strip-instructions', '--allow-flagged']);
  if (!['fix', 'check'].includes(cmd) || !dir || extra.length || [...flags].some((f) => !known.has(f))) { log(USAGE); return 3; }
  const json = flags.has('--json');
  let report;
  try {
    report = sanitize(resolve(dir), { mode: cmd, stripInstructions: flags.has('--strip-instructions') });
  } catch (e) {
    if (e instanceof SanitizeError) {
      log(json ? JSON.stringify({ error: e.code, message: e.message, report: e.report }, null, 2) : `${formatReport(e.report)}\nclone-sanitize: ${e.message}`);
      return 2;
    }
    log(`clone-sanitize: ${e.message}`);
    return 3;
  }
  log(json ? JSON.stringify(report, null, 2) : formatReport(report));
  if (cmd === 'fix') return 0;
  if (report.refused.length) return 2;
  const risky = report.removed.length + report.neutralised.length + (flags.has('--allow-flagged') ? 0 : report.flagged.length);
  return risky ? 1 : 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv.slice(2));
