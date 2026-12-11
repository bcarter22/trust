#!/usr/bin/env node
// SPDX-License-Identifier: MIT
// calibrate [calibrate.config.mjs] [--out calibration.json] [--min-catch-rate 1] [--repeats 3] [--json]
// The config module's default export is { check, goods, mutants, repeats?, timeoutMs?, minCatchRate? }
// (or a function, possibly async, that returns it). Prints a table and writes calibration.json.
// Exit codes: 0 trusted, 1 blind, 2 over-strict, 3 flaky, 4 config error.
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { calibrate, validateInput } from '../src/calibrate.mjs';

export const EXIT = Object.freeze({ trusted: 0, blind: 1, 'over-strict': 2, flaky: 3, config: 4 });
const USAGE = 'usage: calibrate [calibrate.config.mjs] [--out calibration.json] [--min-catch-rate 0..1] [--repeats n] [--json]';

/** @param {import('../index.d.ts').Report} r */
export function formatTable(r) {
  const rows = r.results.map((x) => [x.kind, x.id, x.verdicts.join(' '), x.kind === 'good' ? (x.result === 'pass' ? 'ok' : x.result === 'fail' ? 'FALSE REJECT' : x.result.toUpperCase()) : (x.result === 'fail' ? 'caught' : x.result === 'pass' ? 'MISSED' : x.result.toUpperCase()), x.why ?? '']);
  const head = ['kind', 'id', 'runs', 'result', 'what was broken'];
  const w = head.map((h, i) => Math.max(h.length, ...rows.map((row) => row[i].length)));
  const line = (cells) => cells.map((c, i) => (i === cells.length - 1 ? c : c.padEnd(w[i]))).join('  ').trimEnd();
  return [
    line(head), line(w.map((n) => '-'.repeat(n))), ...rows.map(line), '',
    `catch rate ${(r.catchRate * 100).toFixed(1)}% (${r.caught}/${r.mutants} mutants failed; required ${(r.minCatchRate * 100).toFixed(1)}%)`,
    `false rejects ${r.falseRejects.length}/${r.goods}${r.falseRejects.length ? `: ${r.falseRejects.join(', ')}` : ''}`,
    ...(r.blind.length ? [`blind to: ${r.blind.join(', ')}`] : []),
    ...(r.flaky.length ? [`flaky on: ${r.flaky.join(', ')}`] : []),
    ...(r.timeouts.length ? [`timed out on: ${r.timeouts.join(', ')}`] : []),
    `status: ${r.status.toUpperCase()}`,
  ].join('\n');
}

/**
 * @param {string[]} argv
 * @param {{ log?: (s: string) => void, cwd?: string }} [io]
 * @returns {Promise<number>}
 */
export async function main(argv, { log = console.log, cwd = process.cwd() } = {}) {
  const pos = []; const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--json') flags.json = true;
    else if (['--out', '--min-catch-rate', '--repeats'].includes(a)) {
      if (argv[i + 1] === undefined) { log(`calibrate: ${a} needs a value\n${USAGE}`); return EXIT.config; }
      flags[a.slice(2)] = argv[++i];
    } else if (a.startsWith('--')) { log(`calibrate: unknown option ${a}\n${USAGE}`); return EXIT.config; } else pos.push(a);
  }
  if (pos.length > 1) { log(USAGE); return EXIT.config; }
  const configPath = resolve(cwd, pos[0] ?? 'calibrate.config.mjs');
  let input;
  try {
    const mod = await import(pathToFileURL(configPath).href);
    input = typeof mod.default === 'function' ? await mod.default() : mod.default;
  } catch (e) { log(`calibrate: cannot load ${configPath}: ${e.message}`); return EXIT.config; }
  if (!input || typeof input !== 'object') { log('calibrate: the config must export default { check, goods, mutants }'); return EXIT.config; }
  input = { ...input };
  if (flags['min-catch-rate'] !== undefined) input.minCatchRate = Number(flags['min-catch-rate'].replace(/%$/, '')) / (flags['min-catch-rate'].endsWith('%') ? 100 : 1);
  if (flags.repeats !== undefined) input.repeats = Number(flags.repeats);
  const problems = validateInput(input);
  if (problems.length) { log(problems.map((p) => `calibrate: config: ${p}`).join('\n')); return EXIT.config; }
  let report;
  try { report = await calibrate(input); } catch (e) { log(`calibrate: ${e.message}`); return EXIT.config; }
  const out = resolve(cwd, flags.out ?? 'calibration.json');
  writeFileSync(out, `${JSON.stringify(report, null, 2)}\n`);
  log(flags.json ? JSON.stringify(report, null, 2) : `${formatTable(report)}\nwrote ${flags.out ?? 'calibration.json'}`);
  return EXIT[report.status];
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv.slice(2)).then((c) => { process.exitCode = c; });
