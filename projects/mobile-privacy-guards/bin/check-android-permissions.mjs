#!/usr/bin/env node
// SPDX-License-Identifier: MIT
// Fails unless the MERGED Android manifest requests only allowlisted permissions (each with a reason), and
// flags android:usesCleartextTraffic="true" and android:allowBackup (unless "false") unless allowlisted.
//   node bin/check-android-permissions.mjs --manifest <merged AndroidManifest.xml> --allow permissions.allow.json
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { ConfigError, readJson } from '../lib/allow.mjs';
import { checkPermissions } from '../lib/android.mjs';
import { EXIT, args, main } from '../lib/cli.mjs';

const USAGE = 'usage: check-android-permissions --manifest <merged AndroidManifest.xml> --allow <permissions.allow.json>';

export async function run(argv, out = console) {
  const a = args(argv, { manifest: { type: 'string' }, allow: { type: 'string' } }, USAGE);
  if (!a.manifest || !a.allow) throw new ConfigError(USAGE);
  let xml;
  try { xml = readFileSync(a.manifest, 'utf8'); } catch (e) { throw new ConfigError(`${a.manifest}: cannot read (${e.code || e.message})`); }
  const r = checkPermissions(xml, readJson(a.allow), { manifestName: a.manifest, allowName: a.allow });
  if (r.config) throw new ConfigError(r.failures.join('\n'));
  for (const f of r.failures) out.log(`FAIL  ${f}`);
  for (const n of r.notes) out.log(`note  ${n}`);
  out.log(r.ok ? `check-android-permissions: ok (${r.requested.length} permission(s), all allowlisted)` : `check-android-permissions: ${r.failures.length} problem(s)`);
  return r.ok ? EXIT.OK : EXIT.FAIL;
}

/** The command: config and usage errors become exit 2. */
export const cli = (argv, out = console) => main((a, o) => run(a, o), argv, out);

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) process.exitCode = await cli(process.argv.slice(2));
