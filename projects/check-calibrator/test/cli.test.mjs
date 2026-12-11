// SPDX-License-Identifier: MIT
// The CLI: one exit code per status, a config error is 4, and calibration.json is written.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { EXIT, main } from '../bin/calibrate.mjs';
import { ROOT } from './helpers.mjs';

const lib = pathToFileURL(join(ROOT, 'src', 'index.mjs')).href;
const config = (check, extra = '') => `import { functionCheck } from '${lib}';
export default {
  check: functionCheck(${check}),
  goods: [{ id: 'two', candidate: 2 }, { id: 'four', candidate: 4 }],
  mutants: [{ id: 'three', candidate: 3, why: 'odd' }, { id: 'minus', candidate: -2, why: 'negative' }],
  repeats: 2,${extra}
};
`;
const CASES = {
  trusted: config('(n) => n > 0 && n % 2 === 0'),
  blind: config('(n) => n % 2 === 0'),
  'over-strict': config('(n) => n > 2 && n % 2 === 0'),
  flaky: config('(() => { let i = 0; return (n) => n > 0 && n % 2 === 0 && i++ % 2 === 0; })()'),
};

async function inTemp(fn) {
  const dir = mkdtempSync(join(tmpdir(), 'calib-cli-'));
  try { return await fn(dir); } finally { rmSync(dir, { recursive: true, force: true }); }
}

test('exit codes: 0 trusted, 1 blind, 2 over-strict, 3 flaky; calibration.json is written each time', async () => {
  for (const [status, src] of Object.entries(CASES)) {
    await inTemp(async (dir) => {
      writeFileSync(join(dir, 'calibrate.config.mjs'), src);
      const lines = [];
      const code = await main([], { cwd: dir, log: (s) => lines.push(s) });
      assert.equal(code, EXIT[status], status);
      const report = JSON.parse(readFileSync(join(dir, 'calibration.json'), 'utf8'));
      assert.equal(report.status, status);
      assert.match(lines.join('\n'), new RegExp(`status: ${status.toUpperCase()}`));
    });
  }
  assert.deepEqual(Object.values(EXIT), [0, 1, 2, 3, 4]);
});

test('exit code 4: missing config, a broken config, bad options, a bad value', async () => {
  await inTemp(async (dir) => {
    const log = () => {};
    assert.equal(await main([], { cwd: dir, log }), 4, 'no config file');
    writeFileSync(join(dir, 'bad.mjs'), 'export default { check: 1, goods: [], mutants: [] };\n');
    assert.equal(await main(['bad.mjs'], { cwd: dir, log }), 4, 'invalid config');
    writeFileSync(join(dir, 'syntax.mjs'), 'export default {\n');
    assert.equal(await main(['syntax.mjs'], { cwd: dir, log }), 4, 'does not parse');
    writeFileSync(join(dir, 'calibrate.config.mjs'), CASES.trusted);
    assert.equal(await main(['--nope'], { cwd: dir, log }), 4, 'unknown option');
    assert.equal(await main(['--repeats'], { cwd: dir, log }), 4, 'option without a value');
    assert.equal(await main(['--min-catch-rate', '150%'], { cwd: dir, log }), 4, 'rate over 100%');
    assert.equal(existsSync(join(dir, 'calibration.json')), false, 'nothing written on a config error');
  });
});

test('--min-catch-rate: a check that misses one of two mutants passes at 50% and is blind at 100%', async () => {
  await inTemp(async (dir) => {
    writeFileSync(join(dir, 'calibrate.config.mjs'), config('(n) => n % 2 === 0 && n !== 3'));
    const log = () => {};
    assert.equal(await main(['--min-catch-rate', '50%'], { cwd: dir, log }), 0);
    assert.equal(await main(['--min-catch-rate', '1'], { cwd: dir, log }), 1);
    assert.equal(await main(['--min-catch-rate', '0.5', '--out', 'r.json', '--json'], { cwd: dir, log }), 0);
    assert.equal(JSON.parse(readFileSync(join(dir, 'r.json'), 'utf8')).minCatchRate, 0.5);
  });
});

test('the bin runs as a program and prints the table', async () => {
  await inTemp((dir) => {
    writeFileSync(join(dir, 'calibrate.config.mjs'), CASES.blind);
    const r = spawnSync(process.execPath, [join(ROOT, 'bin', 'calibrate.mjs')], { cwd: dir, encoding: 'utf8' });
    assert.equal(r.status, 1, r.stderr);
    assert.match(r.stdout, /mutant\s+minus\s+pass pass\s+MISSED\s+negative/);
    assert.match(r.stdout, /blind to: minus/);
    assert.match(r.stdout, /catch rate 50\.0% \(1\/2 mutants failed; required 100\.0%\)/);
  });
});
