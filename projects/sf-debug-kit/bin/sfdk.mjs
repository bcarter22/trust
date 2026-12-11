#!/usr/bin/env node
// SPDX-License-Identifier: MIT
// sfdk diagnose <file> [--json]           plain-English findings (exit 1 if any are errors)
// sfdk packet <file> [--json]             a redacted diagnosis packet to paste into an AI assistant
// sfdk redact <file>                      the whole log, redacted
//   --keep <value>                        never redact this exact value (repeatable)
//   --unsafe-no-redact                    packet/redact without redaction (prints a warning)
// sfdk fetch [--log-id <id> | --number <n>] [--target-org <alias>] [--packet]
//   Optional: runs `sf apex get log` for your own org and prints the log (or its packet) to stdout.
//   It never writes files. It is not run by this project's tests.
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from '../src/parse.mjs';
import { diagnose } from '../src/diagnose.mjs';
import { redact } from '../src/redact.mjs';
import { packet, UNSAFE_WARNING } from '../src/packet.mjs';

export const USAGE = `usage:
  sfdk diagnose <file> [--json]
  sfdk packet <file> [--json] [--keep <value>]... [--unsafe-no-redact]
  sfdk redact <file> [--keep <value>]... [--unsafe-no-redact]
  sfdk fetch [--log-id <id> | --number <n>] [--target-org <alias>] [--packet]`;

function formatFindings(findings) {
  if (!findings.length) return 'No problems found by the built-in checks.';
  return findings.map((f, i) => [
    `${i + 1}. [${f.severity.toUpperCase()}] ${f.type}`,
    `   What happened: ${f.what}`,
    `   Where: ${f.where}`,
    `   Likely fix: ${f.fix}`,
    ...f.evidence.slice(0, 4).map((e) => `   > ${e.logLine}: ${e.text}`),
  ].join('\n')).join('\n\n');
}

/**
 * @param {string[]} argv
 * @param {{ out?: (s: string) => void, err?: (s: string) => void, readFile?: (p: string) => string }} [io]
 * @returns {number} exit code: 0 ok, 1 error findings (diagnose), 2 usage or input error
 */
export function main(argv, { out = (s) => process.stdout.write(`${s}\n`), err = (s) => process.stderr.write(`${s}\n`), readFile = (p) => readFileSync(p, 'utf8') } = {}) {
  const [cmd, ...rest] = argv;
  const flags = { keep: [] }; const pos = [];
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i];
    if (a === '--json') flags.json = true;
    else if (a === '--unsafe-no-redact') flags.unsafe = true;
    else if (a === '--packet') flags.packet = true;
    else if (['--keep', '--log-id', '--number', '--target-org'].includes(a)) {
      if (rest[i + 1] === undefined) { err(`sfdk: ${a} needs a value\n${USAGE}`); return 2; }
      if (a === '--keep') flags.keep.push(rest[++i]); else flags[a.slice(2)] = rest[++i];
    } else if (a.startsWith('--')) { err(`sfdk: unknown option ${a}\n${USAGE}`); return 2; } else pos.push(a);
  }
  if (cmd === 'fetch') return fetchLog(flags, { out, err });
  if (!['diagnose', 'packet', 'redact'].includes(cmd) || pos.length !== 1) { err(USAGE); return 2; }
  let text;
  try { text = readFile(pos[0]); } catch (e) { err(`sfdk: cannot read ${pos[0]}: ${e.code ?? e.message}`); return 2; }
  if (flags.unsafe && cmd !== 'diagnose') err(UNSAFE_WARNING);
  if (cmd === 'redact') { out(flags.unsafe ? text : redact(text, { keep: flags.keep })); return 0; }
  const parsed = parse(text);
  const findings = diagnose(parsed);
  if (cmd === 'diagnose') {
    out(flags.json ? JSON.stringify(findings, null, 2) : formatFindings(findings));
    return findings.some((f) => f.severity === 'error') ? 1 : 0;
  }
  const p = packet(parsed, findings, { unsafeNoRedact: flags.unsafe === true, keep: flags.keep });
  out(flags.json ? JSON.stringify(p.json, null, 2) : p.markdown);
  return 0;
}

/** optional: fetch a log from your own org with the Salesforce CLI; prints, never writes files */
function fetchLog(flags, { out, err }) {
  const args = ['apex', 'get', 'log'];
  if (flags['log-id']) args.push('--log-id', flags['log-id']);
  else if (flags.number) args.push('--number', flags.number);
  if (flags['target-org']) args.push('--target-org', flags['target-org']);
  const r = spawnSync('sf', args, { encoding: 'utf8', shell: process.platform === 'win32', maxBuffer: 64 * 1024 * 1024 });
  if (r.error || r.status !== 0) { err(`sfdk: sf apex get log failed: ${r.error?.message ?? r.stderr.trim()}`); return 2; }
  if (!flags.packet) { out(flags.unsafe ? r.stdout : redact(r.stdout, { keep: flags.keep })); return 0; }
  const parsed = parse(r.stdout);
  out(packet(parsed, diagnose(parsed), { unsafeNoRedact: flags.unsafe === true, keep: flags.keep }).markdown);
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv.slice(2));
