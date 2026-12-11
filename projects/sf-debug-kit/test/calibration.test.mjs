// SPDX-License-Identifier: MIT
// Calibrate the diagnoser with projects/check-calibrator: it must find nothing in the clean logs and
// find a problem in every clean log broken on purpose. (Inside the trust repo only; skipped if this
// project is copied out on its own.)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parse } from '../src/parse.mjs';
import { diagnose } from '../src/diagnose.mjs';
import { fixture, ROOT } from './helpers.mjs';

const CALIBRATOR = join(ROOT, '..', 'check-calibrator', 'src', 'index.mjs');
const skip = existsSync(CALIBRATOR) ? false : 'needs projects/check-calibrator (part of the trust repo)';

const lines = (t) => t.split('\n');
const ts = (ns) => `10:00:00.500 (${ns})`;
/** insert lines just before the first line matching `re` */
const before = (t, re, add) => { const l = lines(t); const i = l.findIndex((x) => re.test(x)); l.splice(i, 0, ...add); return l.join('\n'); };

/* the mutations, each a real problem the diagnoser must notice */
const MUTATIONS = {
  'inject-exception': {
    why: 'an uncaught exception thrown inside the last method',
    apply: (t) => before(t, /\|METHOD_EXIT\||\|FLOW_START_INTERVIEW_END\|/, [`${ts(9000001)}|EXCEPTION_THROWN|[33]|System.ListException: List index out of bounds: 2`, `${ts(9000002)}|FATAL_ERROR|System.ListException: List index out of bounds: 2`]),
  },
  'soql-150x': {
    why: 'one SOQL statement repeated 150 times in the same method',
    apply: (t) => {
      const l = lines(t);
      const i = l.findIndex((x) => /\|SOQL_EXECUTE_BEGIN\|/.test(x));
      const pair = i >= 0 ? [l[i], l[i + 1]] : [`${ts(9000003)}|SOQL_EXECUTE_BEGIN|[12]|Aggregations:0|SELECT Id FROM Invoice__c WHERE Id = :recordId`, `${ts(9000004)}|SOQL_EXECUTE_END|[12]|Rows:1`];
      const at = i >= 0 ? i : l.findIndex((x) => /\|DML_BEGIN\|/.test(x));
      l.splice(at, 0, ...Array.from({ length: 150 }, () => pair).flat());
      return l.join('\n');
    },
  },
  'remove-limit-line': {
    why: 'the LIMIT_USAGE_FOR_NS line removed, so the log no longer reports limit usage',
    apply: (t) => lines(t).filter((x) => !/\|LIMIT_USAGE_FOR_NS\|/.test(x)).join('\n'),
  },
  'cpu-near-limit': {
    why: 'CPU time pushed to 9600 of 10000',
    apply: (t) => t.replace(/Maximum CPU time: \d+ out of 10000/, 'Maximum CPU time: 9600 out of 10000'),
  },
  'validation-fails': {
    why: 'a validation rule that fails',
    apply: (t) => before(t, /\|CUMULATIVE_LIMIT_USAGE$/, [`${ts(9000005)}|VALIDATION_RULE|fAkV00000000Rul|Due_Date_Required`, `${ts(9000006)}|VALIDATION_FAIL`, `${ts(9000007)}|VALIDATION_ERROR|Due date is required.`]),
  },
};
const CLEAN = ['clean-trigger', 'clean-flow'];

test('calibration: the diagnoser passes every clean log and catches every injected problem (trusted)', { skip }, async () => {
  const { calibrate, functionCheck } = await import(pathToFileURL(CALIBRATOR).href);
  const goods = CLEAN.map((name) => ({ id: name, candidate: fixture(name) }));
  const mutants = CLEAN.flatMap((name) => Object.entries(MUTATIONS).map(([key, m]) => ({ id: `${name}+${key}`, candidate: m.apply(fixture(name)), why: `${m.why} (${name})` })));
  for (const m of mutants) assert.notEqual(m.candidate, fixture(m.id.split('+')[0]), `${m.id} changed the log`);
  /* the check under calibration: "this log is healthy" = the diagnoser reports nothing */
  const check = functionCheck((log) => {
    const findings = diagnose(parse(log));
    return { pass: findings.length === 0, detail: findings.map((f) => f.type).join(', ') || 'no findings' };
  });
  const report = await calibrate({ check, goods, mutants, repeats: 2 });
  assert.equal(report.status, 'trusted', `blind to: ${report.blind.join(', ')}; over-strict on: ${report.falseRejects.join(', ')}`);
  assert.equal(report.catchRate, 1);
  assert.equal(report.mutants, 10);
  assert.deepEqual(report.falseRejects, []);
  /* and each mutant was caught for the right reason */
  const reason = Object.fromEntries(report.results.map((r) => [r.id, r.detail]));
  for (const name of CLEAN) {
    assert.match(reason[`${name}+inject-exception`], /uncaught-exception/);
    assert.match(reason[`${name}+soql-150x`], /soql-in-loop/);
    assert.match(reason[`${name}+remove-limit-line`], /limits-missing/);
    assert.match(reason[`${name}+cpu-near-limit`], /limit-near/);
    assert.match(reason[`${name}+validation-fails`], /validation-failure/);
  }
});

test('calibration also proves the check can fail: a diagnoser that ignores SOQL loops is flagged blind', { skip }, async () => {
  const { calibrate, functionCheck } = await import(pathToFileURL(CALIBRATOR).href);
  const weak = functionCheck((log) => diagnose(parse(log), { loopRepeats: 1000 }).length === 0);
  const report = await calibrate({ check: weak, goods: CLEAN.map((n) => ({ id: n, candidate: fixture(n) })), mutants: CLEAN.map((n) => ({ id: `${n}+soql-150x`, candidate: MUTATIONS['soql-150x'].apply(fixture(n)), why: 'soql 150x' })), repeats: 1 });
  assert.equal(report.status, 'blind');
  assert.deepEqual(report.blind, ['clean-trigger+soql-150x', 'clean-flow+soql-150x']);
});
