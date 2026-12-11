// SPDX-License-Identifier: MIT
// diagnose(): each kind of finding fires on its own fixture, with the right where/what, and not on clean logs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parse } from '../src/parse.mjs';
import { diagnose } from '../src/diagnose.mjs';
import { fixture, fixtureNames } from './helpers.mjs';

const run = (name, opts) => diagnose(parse(fixture(name)), opts);
const only = (name, type) => run(name).filter((f) => f.type === type);
const CLEAN = ['clean-trigger', 'clean-flow'];

test('clean logs produce no findings at all', () => {
  for (const name of CLEAN) assert.deepEqual(run(name), [], name);
});

test('every finding has a severity, what, where, fix and evidence', () => {
  for (const name of fixtureNames()) {
    for (const f of run(name)) {
      assert.ok(['error', 'warning', 'info'].includes(f.severity), `${name} ${f.type}`);
      for (const k of ['what', 'where', 'fix']) assert.ok(typeof f[k] === 'string' && f[k].length > 3, `${name} ${f.type} ${k}`);
      assert.ok(Array.isArray(f.evidence));
    }
  }
});

test('uncaught exception: traced to class, method and line, with the call path and the stack as evidence', () => {
  const [f] = only('fatal-exception', 'uncaught-exception');
  assert.equal(f.severity, 'error');
  assert.equal(f.where, 'acme.InvoiceService.applyDiscount:57');
  assert.match(f.what, /System\.NullPointerException: Attempt to de-reference a null object/);
  assert.match(f.what, /call path: OrderTrigger on Order__c trigger event BeforeInsert → acme\.OrderTriggerHandler\.beforeInsert → acme\.InvoiceService\.applyDiscount/);
  assert.ok(f.evidence.some((e) => /EXCEPTION_THROWN\|\[57\]/.test(e.text)));
  assert.ok(f.evidence.some((e) => /Class\.acme\.InvoiceService\.applyDiscount: line 57/.test(e.text)));
  assert.equal(run('fatal-exception').length, 1, 'nothing else fires');
});

test('governor limits: exceeded is an error, near is a warning, both from the values the log reports', () => {
  const soql = run('soql-limit');
  assert.ok(soql.some((f) => f.type === 'limit-exception' && f.where === 'acme.InvoiceService.linkCustomers:29' && /Too many SOQL queries: 101/.test(f.what)));
  const over = soql.find((f) => f.type === 'limit-exceeded');
  assert.match(over.what, /Number of SOQL queries went over its limit: 101 of 100/);
  const near = only('near-limits', 'limit-near');
  assert.deepEqual(near.map((f) => f.key).sort(), ['cpuTime', 'heapSize', 'soqlQueries']);
  assert.ok(near.every((f) => f.severity === 'warning'));
  assert.equal(diagnose(parse(fixture('near-limits')), { nearLimit: 0.95 }).length, 0, 'threshold is configurable');
  /* the limit comes from the log, not from this tool: a log reporting a max of 200 is not near at 85 */
  const custom = parse(fixture('near-limits').replace('85 out of 100', '85 out of 200'));
  assert.ok(!diagnose(custom).some((f) => f.key === 'soqlQueries'));
});

test('SOQL in a loop: the same query from one place 101 times, located; literals do not split the group', () => {
  const [f] = only('soql-limit', 'soql-in-loop');
  assert.equal(f.count, 101);
  assert.equal(f.where, 'acme.InvoiceService.linkCustomers:29');
  assert.equal(f.evidence.length, 3);
});

test('DML in a loop: the same DML statement 25 times in one method', () => {
  const [f] = only('dml-in-loop', 'dml-in-loop');
  assert.equal(f.count, 25);
  assert.equal(f.where, 'acme.InvoiceService.postLines:48');
  assert.equal(diagnose(parse(fixture('dml-in-loop')), { loopRepeats: 30 }).filter((x) => x.type === 'dml-in-loop').length, 0);
});

test('recursive trigger: re-entry while still running, with its depth', () => {
  const [f] = only('recursive-trigger', 'recursive-trigger');
  assert.equal(f.trigger, 'OrderTrigger');
  assert.equal(f.depth, 3);
  assert.equal(f.severity, 'warning');
  assert.match(f.what, /started again while it was still running \(3 levels deep\)/);
  assert.equal(diagnose(parse(fixture('recursive-trigger')), { triggerDepthLimit: 3 }).find((x) => x.type === 'recursive-trigger').severity, 'error');
});

test('Flow: an element error (message, element, flow) and a fault path', () => {
  const [err] = only('flow-error', 'flow-element-error');
  assert.equal(err.where, 'Invoice_Approval → Get_Approver (FlowRecordLookup)');
  assert.match(err.what, /No approver is set up for region North/);
  const [fault] = only('flow-error', 'flow-fault-path');
  assert.equal(fault.where, 'Invoice_Approval → Assign_Default_Approver');
});

test('validation rule failure: the rule name and its message', () => {
  const [f] = only('validation-fail', 'validation-failure');
  assert.equal(f.where, 'Amount_Must_Be_Positive');
  assert.match(f.what, /Invoice amount must be greater than zero/);
  assert.equal(f.evidence.length, 3);
});

test('mixed DML: recognised from the exception, with the DML statements that led to it', () => {
  const [f] = only('mixed-dml', 'mixed-dml');
  assert.equal(f.where, 'acme.OnboardingService.activate:15');
  assert.ok(f.evidence.some((e) => /Type:User/.test(e.text)) && f.evidence.some((e) => /Type:Invoice__c/.test(e.text)));
  assert.match(f.fix, /separate transaction/);
});

test('callout failure: a timed-out callout is reported once, where it was made', () => {
  const fails = only('callout-timeout', 'callout-failure');
  assert.equal(fails.length, 1);
  assert.equal(fails[0].where, 'acme.RateClient.fetchRates:21');
  assert.match(fails[0].what, /Read timed out/);
  /* without the exception, a request with no response is still reported */
  const noFatal = fixture('callout-timeout').split('\n').filter((l) => !/EXCEPTION_THROWN|FATAL_ERROR/.test(l)).join('\n');
  assert.ok(diagnose(parse(noFatal)).some((x) => x.type === 'callout-failure' && /no response was logged/.test(x.what)));
});

test('long-running methods: the slowest ones over the threshold, in order', () => {
  const [f] = only('slow-methods', 'long-running');
  assert.deepEqual(f.methods.map((m) => [m.name.replace(/\(.*$/, ''), m.ms]), [['acme.OrderTriggerHandler.beforeInsert', 5501], ['acme.InvoiceService.rebuildTotals', 4200], ['acme.InvoiceService.formatNotes', 1300]]);
  assert.equal(diagnose(parse(fixture('slow-methods')), { slowMs: 5000 }).find((x) => x.type === 'long-running').methods.length, 1);
});

test('a cut-off log says so, and that its limit summary is missing', () => {
  const types = run('truncated').map((f) => f.type).sort();
  assert.deepEqual(types, ['limits-missing', 'truncated']);
  assert.equal(run('truncated').find((f) => f.type === 'truncated').where, 'acme.InvoiceService.draftInvoices');
});

test('each finding type fires only on the fixture built for it', () => {
  const expect = {
    'uncaught-exception': ['fatal-exception'], 'limit-exception': ['soql-limit'], 'limit-exceeded': ['soql-limit'],
    'limit-near': ['near-limits'], 'soql-in-loop': ['soql-limit'], 'dml-in-loop': ['dml-in-loop'],
    'recursive-trigger': ['recursive-trigger'], 'flow-element-error': ['flow-error'], 'flow-fault-path': ['flow-error'],
    'validation-failure': ['validation-fail'], 'mixed-dml': ['mixed-dml'], 'callout-failure': ['callout-timeout'],
    'long-running': ['callout-timeout', 'slow-methods'], truncated: ['truncated'], 'limits-missing': ['truncated'],
  };
  const seen = {};
  for (const name of fixtureNames()) for (const f of run(name)) (seen[f.type] ??= new Set()).add(name);
  for (const [type, names] of Object.entries(expect)) assert.deepEqual([...(seen[type] ?? [])].sort(), names, type);
  assert.deepEqual(Object.keys(seen).sort(), Object.keys(expect).sort());
});
