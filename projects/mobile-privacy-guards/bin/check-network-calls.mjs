#!/usr/bin/env node
// SPDX-License-Identifier: MIT
// Static scan of JS/TS, Kotlin/Java and Swift source for network APIs. Every hit must match an allowlist entry
// { file, api, reason }; unlisted hits fail with file:line, and so do allowlist entries that match nothing.
//   node bin/check-network-calls.mjs --src src --src android/app/src --src ios/App --allow network.allow.json
//   (--src also takes a comma-separated list)
import { fileURLToPath } from 'node:url';
import { ConfigError, readJson } from '../lib/allow.mjs';
import { EXIT, args, main } from '../lib/cli.mjs';
import { checkNetwork } from '../lib/network.mjs';

const USAGE = 'usage: check-network-calls --src <dir>[,<dir>…] [--src <dir> …] --allow <network.allow.json>';

export async function run(argv, out = console, base = process.cwd()) {
  const a = args(argv, { src: { type: 'string', multiple: true }, allow: { type: 'string' } }, USAGE);
  if (!a.src?.length || !a.allow) throw new ConfigError(USAGE);
  const srcs = a.src.flatMap((s) => s.split(',')).map((s) => s.trim()).filter(Boolean);
  let r;
  try { r = checkNetwork({ srcs, allowJson: readJson(a.allow), base, allowName: a.allow }); } catch (e) {
    if (e.code === 'ENOENT') throw new ConfigError(`--src: ${e.path} does not exist`);
    throw e;
  }
  if (r.problems.length) { for (const p of r.problems) out.error(p); return EXIT.USAGE; }
  for (const h of r.unlisted) out.log(`FAIL  ${h.file}:${h.line}  ${h.api}  not in the allowlist  | ${h.text}`);
  for (const s of r.stale) out.log(`FAIL  allowlist entry { file: ${s.file}, api: ${s.api} } matches nothing: remove it`);
  for (const h of r.allowed) out.log(`ok    ${h.file}:${h.line}  ${h.api}  (${h.reason})`);
  out.log(r.ok
    ? `check-network-calls: ok (${r.files} file(s), ${r.allowed.length} allowlisted call(s))`
    : `check-network-calls: ${r.unlisted.length} unlisted call(s), ${r.stale.length} stale entr${r.stale.length === 1 ? 'y' : 'ies'} in ${r.files} file(s)`);
  return r.ok ? EXIT.OK : EXIT.FAIL;
}

/** The command: config and usage errors become exit 2. */
export const cli = (argv, out = console, base = process.cwd()) => main((a, o) => run(a, o, base), argv, out);

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) process.exitCode = await cli(process.argv.slice(2));
