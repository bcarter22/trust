#!/usr/bin/env node
// SPDX-License-Identifier: MIT
// Release check for capacitor.config.(ts|js|json): fails on server.url, server.cleartext: true or a non-empty
// server.allowNavigation, unless each is allowlisted with a reason. Values set by code count as unsafe.
//   node bin/check-capacitor-config.mjs [--config capacitor.config.ts] [--allow capacitor.allow.json]
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ConfigError, readJson } from '../lib/allow.mjs';
import { checkCapacitor } from '../lib/capacitor.mjs';
import { EXIT, args, main } from '../lib/cli.mjs';

const USAGE = 'usage: check-capacitor-config [--config <capacitor.config.ts|js|json>] [--allow <capacitor.allow.json>]';
const NAMES = ['capacitor.config.ts', 'capacitor.config.js', 'capacitor.config.mjs', 'capacitor.config.json'];

export async function run(argv, out = console, base = process.cwd()) {
  const a = args(argv, { config: { type: 'string' }, allow: { type: 'string' } }, USAGE);
  const file = a.config ?? NAMES.map((n) => join(base, n)).find((p) => existsSync(p));
  if (!file) throw new ConfigError(`no capacitor.config.(ts|js|json) in ${base}; pass --config\n${USAGE}`);
  let text;
  try { text = readFileSync(file, 'utf8'); } catch (e) { throw new ConfigError(`${file}: cannot read (${e.code || e.message})`); }
  const r = checkCapacitor(text, file, a.allow ? readJson(a.allow) : { allow: [] }, { allowName: a.allow });
  if (r.config) throw new ConfigError(r.failures.join('\n'));
  for (const f of r.failures) out.log(`FAIL  ${f}`);
  for (const n of r.notes) out.log(`note  ${n}`);
  out.log(r.ok ? 'check-capacitor-config: ok (no remote server, no cleartext, no outside navigation)' : `check-capacitor-config: ${r.failures.length} problem(s)`);
  return r.ok ? EXIT.OK : EXIT.FAIL;
}

/** The command: config and usage errors become exit 2. */
export const cli = (argv, out = console, base = process.cwd()) => main((a, o) => run(a, o, base), argv, out);

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) process.exitCode = await cli(process.argv.slice(2));
