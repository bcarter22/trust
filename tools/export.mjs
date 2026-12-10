#!/usr/bin/env node
// SPDX-License-Identifier: MIT
// Copy an allowlisted part of a source folder into projects/<name>.
//
//   node tools/export.mjs --src <dir> --allow <allowlist file> --dest projects/<name> [--dry-run]
//
// Deny by default: only files matched by a line of the allowlist are copied.
// Some files are refused even when allowlisted (see REFUSE_RULES). Any refusal stops the whole
// export: nothing is written and the exit code is 1.
// Binary files are refused unless the allowlist names them by exact path (no glob).
// Writes projects/<name>/EXPORT-MANIFEST.json with { path, bytes, sha256 } for each file, and
// records only the basename of the source folder, never the full local path.

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync, copyFileSync } from 'node:fs';
import { basename, dirname, join, relative, resolve, isAbsolute } from 'node:path';
import { parseArgs } from 'node:util';
import { REPO_ROOT, globToRegExp, isGlob, isBinaryBuffer, isMain, walk } from './lib.mjs';

export const MAX_BYTES = 1024 * 1024;
export const MANIFEST = 'EXPORT-MANIFEST.json';

// Checked against the file name (case-insensitive) or, for .git, any folder in the path.
export const REFUSE_RULES = [
  { why: '.env file', test: (name) => /^\.env/i.test(name) },
  { why: 'private key or certificate (.pem)', test: (name) => /\.pem$/i.test(name) },
  { why: 'key file (.key)', test: (name) => /\.key$/i.test(name) },
  { why: 'PKCS#12 bundle (.p12)', test: (name) => /\.p12$/i.test(name) },
  { why: 'Java keystore (.jks)', test: (name) => /\.jks$/i.test(name) },
  { why: 'keystore file', test: (name) => /^keystore/i.test(name) },
  { why: 'credential file', test: (name) => /credential/i.test(name) },
  { why: 'secret file', test: (name) => /secret/i.test(name) },
  { why: 'database file (.db)', test: (name) => /\.db$/i.test(name) },
  { why: 'database file (.sqlite)', test: (name) => /\.sqlite$/i.test(name) },
  { why: 'email message (.eml)', test: (name) => /\.eml$/i.test(name) },
];

/** Read an allowlist: one path or glob per line; blank lines and # comments are ignored. */
export function parseAllowlist(text) {
  const exact = new Set();
  const globs = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const p = line.replace(/^\.\//, '');
    if (isGlob(p)) globs.push({ glob: p, re: globToRegExp(p) });
    else exact.add(p);
  }
  return { exact, globs };
}

/** Reason a file must be refused whatever the allowlist says, or null. */
export function refusalFor(relPath) {
  if (relPath.split('/').includes('.git')) return '.git folder';
  const name = basename(relPath);
  for (const r of REFUSE_RULES) if (r.test(name)) return r.why;
  return null;
}

/**
 * Work out what an export would do. Pure apart from reading the source.
 * Returns { files: [{ path, bytes, sha256 }], refusals: [{ path, why }] }.
 */
export function planExport(srcDir, allowText) {
  const allow = parseAllowlist(allowText);
  const { files: all, links } = walk(srcDir);
  const files = [];
  const refusals = [];
  const allowed = (p) => allow.exact.has(p) || allow.globs.some((g) => g.re.test(p));

  for (const link of links) {
    if (allowed(link)) refusals.push({ path: link, why: 'symbolic link' });
  }
  for (const p of all) {
    if (!allowed(p)) continue; // deny by default
    const why = refusalFor(p);
    if (why) {
      refusals.push({ path: p, why });
      continue;
    }
    const abs = join(srcDir, p);
    const bytes = statSync(abs).size;
    if (bytes > MAX_BYTES) {
      refusals.push({ path: p, why: `over 1 MB (${bytes} bytes)` });
      continue;
    }
    const buf = readFileSync(abs);
    if (isBinaryBuffer(buf) && !allow.exact.has(p)) {
      refusals.push({ path: p, why: 'binary file not allowlisted by exact path' });
      continue;
    }
    files.push({ path: p, bytes, sha256: createHash('sha256').update(buf).digest('hex') });
  }
  return { files, refusals };
}

/** Check that dest is <root>/projects/<name> and return its absolute path. */
export function resolveDest(dest, root = REPO_ROOT) {
  const abs = isAbsolute(dest) ? resolve(dest) : resolve(root, dest);
  const rel = relative(join(root, 'projects'), abs);
  if (!rel || rel.startsWith('..') || isAbsolute(rel) || rel.includes('/') || rel.includes('\\')) {
    throw new Error(`--dest must be projects/<name> inside the repo (got ${dest})`);
  }
  return abs;
}

/** Run an export. Returns an exit code; out(line) receives every line of output. */
export function runExport({ src, allow, dest, dryRun = false, root = REPO_ROOT, out = console.log }) {
  if (!src || !allow || !dest) {
    out('usage: node tools/export.mjs --src <dir> --allow <allowlist file> --dest projects/<name> [--dry-run]');
    return 2;
  }
  const srcAbs = resolve(src);
  if (!existsSync(srcAbs) || !statSync(srcAbs).isDirectory()) {
    out(`export: source folder not found: ${src}`);
    return 2;
  }
  let destAbs;
  try {
    destAbs = resolveDest(dest, root);
  } catch (e) {
    out(`export: ${e.message}`);
    return 2;
  }
  if (!dryRun && existsSync(destAbs) && readdirSync(destAbs).length > 0) {
    out(`export: ${dest} already exists and is not empty. Remove it first, then export again.`);
    return 2;
  }

  const { files, refusals } = planExport(srcAbs, readFileSync(allow, 'utf8'));
  out(`export: ${files.length} file(s) from ${basename(srcAbs)}${dryRun ? ' (dry run, nothing written)' : ''}`);
  for (const f of files) out(`  ${f.path}  ${f.bytes} B`);
  if (refusals.length) {
    out(`export: REFUSED ${refusals.length} allowlisted file(s); nothing was written:`);
    for (const r of refusals) out(`  ${r.path}  (${r.why})`);
    return 1;
  }
  if (dryRun) return 0;

  for (const f of files) {
    const to = join(destAbs, f.path);
    mkdirSync(dirname(to), { recursive: true });
    copyFileSync(join(srcAbs, f.path), to);
  }
  mkdirSync(destAbs, { recursive: true });
  const manifest = { source: basename(srcAbs), files };
  writeFileSync(join(destAbs, MANIFEST), JSON.stringify(manifest, null, 2) + '\n');
  out(`export: wrote ${files.length} file(s) and ${MANIFEST} to ${dest}`);
  return 0;
}

if (isMain(import.meta.url)) {
  const { values } = parseArgs({
    options: {
      src: { type: 'string' },
      allow: { type: 'string' },
      dest: { type: 'string' },
      'dry-run': { type: 'boolean', default: false },
    },
  });
  process.exitCode = runExport({ src: values.src, allow: values.allow, dest: values.dest, dryRun: values['dry-run'] });
}
