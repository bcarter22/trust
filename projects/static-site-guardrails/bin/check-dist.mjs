#!/usr/bin/env node
// SPDX-License-Identifier: MIT
// Fail if a build folder holds source files, unwanted file types or oversized files.
//
//   node bin/check-dist.mjs [dir] [--config guardrails.config.mjs]
//                           [--max-bytes N] [--forbid-segment NAME]... [--forbid-ext .EXT]...
//
// Settings come from the defaults, then the config file's checkDist section, then the flags.
// A repeated flag replaces the whole list from the config (it does not add to it).
// Exit codes: 0 clean, 1 at least one hit, 2 usage error (for example, no such folder).

import { lstatSync, readdirSync, existsSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import { DEFAULTS, loadConfig } from '../lib/config.mjs';

const kb = (n) => `${(n / 1024).toFixed(1)} KB`;

/**
 * Scan dir. Returns { files, hits: [{ path, reason }] }, paths relative with forward slashes.
 * A file can have more than one hit (for example, a large .map file inside originals/).
 */
export function checkDist(dir, options = {}) {
  const opts = { ...DEFAULTS.checkDist, ...options };
  const segments = opts.forbiddenSegments.map((s) => s.replace(/[\\/]+$/, '').toLowerCase());
  const exts = opts.forbiddenExtensions.map((e) => (e.startsWith('.') ? e : `.${e}`).toLowerCase());
  const hits = [];
  let files = 0;

  const visit = (abs) => {
    for (const name of readdirSync(abs).sort()) {
      const full = join(abs, name);
      const rel = relative(dir, full).split(sep).join('/');
      const st = lstatSync(full);
      if (st.isDirectory()) {
        if (segments.includes(name.toLowerCase())) hits.push({ path: `${rel}/`, reason: `forbidden folder "${name}"` });
        visit(full);
        continue;
      }
      if (!st.isFile()) continue; // symlinks and other special files are not followed
      files++;
      const lower = name.toLowerCase();
      const ext = exts.find((e) => lower.endsWith(e) || lower.startsWith(`${e}.`));
      if (ext) hits.push({ path: rel, reason: `forbidden extension "${ext}"` });
      if (st.size > opts.maxBytes) hits.push({ path: rel, reason: `too large: ${kb(st.size)} (limit ${kb(opts.maxBytes)})` });
    }
  };
  visit(dir);
  return { files, hits };
}

/** Run the CLI. Returns { code, lines }. */
export async function main(argv) {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      config: { type: 'string' },
      'max-bytes': { type: 'string' },
      'forbid-segment': { type: 'string', multiple: true },
      'forbid-ext': { type: 'string', multiple: true },
    },
  });
  const cfg = await loadConfig(values.config);
  const dir = positionals[0] || cfg.dist;
  const opts = { ...cfg.checkDist };
  if (values['max-bytes'] !== undefined) {
    const n = Number(values['max-bytes']);
    if (!Number.isFinite(n) || n <= 0) return { code: 2, lines: [`check-dist: --max-bytes must be a positive number`] };
    opts.maxBytes = n;
  }
  if (values['forbid-segment']) opts.forbiddenSegments = values['forbid-segment'];
  if (values['forbid-ext']) opts.forbiddenExtensions = values['forbid-ext'];

  if (!existsSync(dir) || !lstatSync(dir).isDirectory()) {
    return { code: 2, lines: [`check-dist: no such folder: ${dir} (build the site first, or pass the folder)`] };
  }
  const { files, hits } = checkDist(dir, opts);
  const lines = hits.map((h) => `check-dist: ${h.path}  ${h.reason}`);
  lines.push(`check-dist: ${files} file(s) scanned, ${hits.length} problem(s)${hits.length ? '' : ', all clear'}`);
  return { code: hits.length ? 1 : 0, lines };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const { code, lines } = await main(process.argv.slice(2));
    for (const l of lines) console.log(l);
    process.exitCode = code;
  } catch (e) {
    console.error(`check-dist: ${e.message}`);
    process.exitCode = 2;
  }
}
