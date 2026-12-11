// SPDX-License-Identifier: MIT
// The CLI: diagnose, packet and redact on fixtures; the unsafe warning; usage errors. (fetch is not run.)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { main, USAGE } from '../bin/sfdk.mjs';
import { UNSAFE_WARNING } from '../src/packet.mjs';
import { FIXTURES, ROOT } from './helpers.mjs';

const f = (name) => join(FIXTURES, `${name}.apexlog`);
function cli(...argv) {
  const out = []; const err = [];
  const code = main(argv, { out: (s) => out.push(s), err: (s) => err.push(s) });
  return { code, out: out.join('\n'), err: err.join('\n') };
}

test('diagnose: readable findings, exit 1 when any is an error and 0 when clean; --json gives the list', () => {
  const bad = cli('diagnose', f('fatal-exception'));
  assert.equal(bad.code, 1);
  assert.match(bad.out, /1\. \[ERROR\] uncaught-exception\n {3}What happened: .*\n {3}Where: acme\.InvoiceService\.applyDiscount:57/);
  const clean = cli('diagnose', f('clean-trigger'));
  assert.equal(clean.code, 0);
  assert.equal(clean.out, 'No problems found by the built-in checks.');
  const warn = cli('diagnose', f('dml-in-loop'), '--json');
  assert.equal(warn.code, 0, 'warnings alone do not fail');
  assert.equal(JSON.parse(warn.out)[0].type, 'dml-in-loop');
});

test('packet and redact are redacted by default', () => {
  const p = cli('packet', f('sensitive'));
  assert.equal(p.code, 0);
  assert.doesNotMatch(p.out, /CANARY|example\.invalid|fAk/);
  assert.equal(p.err, '');
  assert.equal(JSON.parse(cli('packet', f('sensitive'), '--json').out).redacted, true);
  const r = cli('redact', f('sensitive'));
  assert.doesNotMatch(r.out, /CANARY|example\.invalid|fAk/);
  assert.match(cli('redact', f('sensitive'), '--keep', 'fAkA00000000Cst').out, /fAkA00000000Cst/);
});

test('--unsafe-no-redact prints the warning (to stderr) and in the packet itself', () => {
  for (const cmd of ['packet', 'redact']) {
    const r = cli(cmd, f('sensitive'), '--unsafe-no-redact');
    assert.equal(r.err, UNSAFE_WARNING, cmd);
    assert.match(r.out, /CANARY-URL-9/, cmd);
  }
  assert.ok(cli('packet', f('sensitive'), '--unsafe-no-redact').out.includes(UNSAFE_WARNING));
});

test('usage errors exit 2: no command, unknown command or option, missing file, flag without value', () => {
  for (const argv of [[], ['explain', f('clean-trigger')], ['diagnose'], ['diagnose', f('clean-trigger'), '--nope'], ['packet', f('clean-trigger'), '--keep'], ['diagnose', join(ROOT, 'no-such.apexlog')]]) {
    const r = cli(...argv);
    assert.equal(r.code, 2, argv.join(' '));
    assert.ok(r.err.length > 0);
  }
  assert.match(cli().err, /sfdk fetch/);
  assert.ok(USAGE.includes('--unsafe-no-redact'));
});

test('the bin runs as a program', () => {
  const r = spawnSync(process.execPath, [join(ROOT, 'bin', 'sfdk.mjs'), 'diagnose', f('validation-fail')], { encoding: 'utf8' });
  assert.equal(r.status, 1, r.stderr);
  assert.match(r.stdout, /validation-failure/);
});
