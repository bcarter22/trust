#!/usr/bin/env node
// SPDX-License-Identifier: MIT
// claims check <globs...> --ledger claims.json [--config claims.config.json] [--json]
// claims build <globs...> --ledger claims.json --out dist [--base .] [--config ...] [--title "..."]
// claims rendered <folder|file.html|https://url> [--ledger claims.json] [--browser] [--config ...] [--json]
// Exit codes: 0 clean; 1 problems found (build writes nothing); 2 bad input or usage.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { check, formatProblem, validateConfig } from '../src/check.mjs';
import { writeBuild } from '../src/build.mjs';
import { checkRendered } from '../src/rendered.mjs';
import { glob } from '../src/glob.mjs';

const USAGE = 'usage: claims check|build <globs...> --ledger claims.json [--out dir] [--base dir] [--config file] [--json]\n       claims rendered <folder|file|url> [--ledger claims.json] [--browser] [--config file] [--json]';
const VALUE_FLAGS = new Set(['--ledger', '--config', '--out', '--base', '--title', '--lang']);
const BOOL_FLAGS = new Set(['--json', '--browser']);

/** @param {string[]} argv */
export function parseArgs(argv) {
  const flags = {}; const rest = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (VALUE_FLAGS.has(a)) { if (argv[i + 1] === undefined) throw new Error(`${a} needs a value`); flags[a.slice(2)] = argv[++i]; } else if (BOOL_FLAGS.has(a)) flags[a.slice(2)] = true;
    else if (a.startsWith('--')) throw new Error(`unknown option ${a}`);
    else rest.push(a);
  }
  return { cmd: rest[0], args: rest.slice(1), flags };
}

const readJson = (p, what) => {
  let text;
  try { text = readFileSync(p, 'utf8'); } catch { throw new Error(`${what} not found: ${p}`); }
  try { return { text, value: JSON.parse(text) }; } catch (e) { throw new Error(`${what} is not valid JSON: ${e.message}`); }
};

/**
 * @param {string[]} argv
 * @param {{ log?: (s: string) => void, cwd?: string, now?: Date }} [io]
 * @returns {Promise<number>}
 */
export async function main(argv, { log = console.log, cwd = process.cwd(), now = new Date() } = {}) {
  let a;
  try { a = parseArgs(argv); } catch (e) { log(`claims: ${e.message}\n${USAGE}`); return 2; }
  const { cmd, args, flags } = a;
  try {
    const config = flags.config ? readJson(resolve(cwd, flags.config), 'config').value : {};
    const cfgErrors = validateConfig(config);
    if (cfgErrors.length) { log(cfgErrors.map((m) => `claims: config: ${m}`).join('\n')); return 2; }

    if (cmd === 'check' || cmd === 'build') {
      if (!args.length || !flags.ledger || (cmd === 'build' && !flags.out)) { log(USAGE); return 2; }
      const ledgerFile = readJson(resolve(cwd, flags.ledger), 'ledger');
      const paths = glob(args, cwd);
      if (!paths.length) { log(`claims: no files match ${args.join(' ')}`); return 2; }
      const files = paths.map((p) => { try { return { path: p, text: readFileSync(resolve(cwd, p), 'utf8') }; } catch { throw new Error(`cannot read ${p}`); } });
      const r = check({ files, ledger: ledgerFile.value, ledgerPath: flags.ledger, ledgerText: ledgerFile.text, config, now });
      if (flags.json) log(JSON.stringify({ errors: r.errors, warnings: r.warnings, files: paths.length }, null, 2));
      else {
        for (const p of r.errors) log(formatProblem(p));
        for (const p of r.warnings) log(`warning ${formatProblem(p)}`);
        log(`claims ${cmd}: ${paths.length} file(s), ${r.uses.size} ledger key(s) used, ${r.errors.length} problem(s), ${r.warnings.length} warning(s)`);
      }
      if (r.errors.length) { if (cmd === 'build') log('claims build: nothing written'); return 1; }
      if (cmd === 'build') {
        const written = writeBuild({ files: files.map((f) => ({ ...f, path: resolve(cwd, f.path) })), ledger: ledgerFile.value, uses: r.uses, outDir: resolve(cwd, flags.out), base: resolve(cwd, flags.base ?? '.'), title: flags.title, lang: flags.lang });
        if (!flags.json) log(`claims build: wrote ${written.length} file(s) to ${flags.out} (including claims.html and claims.json)`);
      }
      return 0;
    }

    if (cmd === 'rendered') {
      if (args.length !== 1) { log(USAGE); return 2; }
      const ledgerKeys = flags.ledger ? new Set(Object.keys(readJson(resolve(cwd, flags.ledger), 'ledger').value)) : null;
      const target = /^https?:\/\//i.test(args[0]) ? args[0] : resolve(cwd, args[0]);
      let findings; let outside = 0;
      if (flags.browser) {
        const { checkBrowser } = await import('../src/browser.mjs');
        const r = await checkBrowser(target, { ignore: config.ignore, ledgerKeys });
        findings = r.findings.map((f) => ({ ...f, at: `${f.file} (${f.where})` }));
        outside = r.outsideRequests;
      } else {
        findings = (await checkRendered(target, { ignore: config.ignore, ledgerKeys })).map((f) => ({ ...f, at: `${f.file}:${f.line}:${f.col}` }));
      }
      if (flags.json) log(JSON.stringify({ findings, outsideRequests: outside }, null, 2));
      else {
        for (const f of findings) log(`${f.at}  ${f.rule}  "${f.text}"`);
        log(`claims rendered${flags.browser ? ' --browser' : ''}: ${findings.length} problem(s)${flags.browser ? `, ${outside} outside request(s) blocked` : ''}`);
      }
      return findings.length ? 1 : 0;
    }
    log(USAGE);
    return 2;
  } catch (e) {
    log(`claims: ${e.message}`);
    return 2;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv.slice(2)).then((c) => { process.exitCode = c; });
