// SPDX-License-Identifier: MIT
// parse(): header, events, the execution tree, timings, limit usage, and logs that are cut off or odd.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parse } from '../src/parse.mjs';
import { fixture, fixtureNames } from './helpers.mjs';

const kids = (n) => n.children.map((c) => `${c.kind}:${c.name}`);

test('header: API version and every category with its level', () => {
  const p = parse(fixture('clean-trigger'));
  assert.equal(p.header.apiVersion, '60.0');
  assert.deepEqual(p.header.levels, { APEX_CODE: 'FINEST', APEX_PROFILING: 'INFO', CALLOUT: 'INFO', DB: 'INFO', SYSTEM: 'DEBUG', VALIDATION: 'INFO', VISUALFORCE: 'NONE', WORKFLOW: 'FINER' });
});

test('events: timestamp, nanoseconds, type, line number and fields', () => {
  const p = parse(fixture('clean-trigger'));
  const soql = p.events.find((e) => e.type === 'SOQL_EXECUTE_BEGIN');
  assert.equal(soql.line, 24);
  assert.match(soql.time, /^\d{2}:\d{2}:\d{2}\.\d{3}$/);
  assert.equal(typeof soql.ns, 'number');
  assert.deepEqual(soql.fields.slice(0, 1), ['Aggregations:0']);
  const unit = p.events.find((e) => e.type === 'CODE_UNIT_STARTED');
  assert.equal(unit.line, 'EXTERNAL');
  assert.ok(p.events.every((e) => e.known));
});

test('nesting: execution → trigger code unit → handler method → service method → SOQL and DML', () => {
  const p = parse(fixture('clean-trigger'));
  const exec = p.tree.children[0];
  assert.equal(exec.kind, 'execution');
  const unit = exec.children[0];
  assert.equal(unit.name, 'OrderTrigger on Order__c trigger event BeforeInsert');
  const handler = unit.children[0];
  assert.equal(handler.name, 'acme.OrderTriggerHandler.beforeInsert(List<Order__c>)');
  const service = handler.children[0];
  assert.deepEqual(kids(service).map((k) => k.split(':')[0]), ['soql', 'soql', 'soql', 'dml']);
  assert.ok(p.events.find((e) => e.type === 'USER_DEBUG').path.at(-1) === service, 'events know their enclosing node');
  assert.equal(p.truncated, false);
  assert.deepEqual(p.problems, []);
});

test('timings: total time, and units sorted slowest first with their durations', () => {
  const p = parse(fixture('slow-methods'));
  assert.ok(p.timings.totalNs > 5.5e9);
  const methods = p.timings.top.filter((t) => t.kind === 'method');
  assert.deepEqual(methods.map((t) => t.name.replace(/\(.*$/, '')), ['acme.OrderTriggerHandler.beforeInsert', 'acme.InvoiceService.rebuildTotals', 'acme.InvoiceService.formatNotes']);
  assert.equal(Math.round(methods[1].durationNs / 1e6), 4200);
  assert.equal(methods[1].line, 70);
});

test('limits: every "<name>: N out of M" line, by namespace, with the last snapshot winning', () => {
  const p = parse(fixture('soql-limit'));
  const d = p.limits.final['(default)'];
  assert.deepEqual(d.soqlQueries, { label: 'Number of SOQL queries', used: 101, max: 100, logLine: d.soqlQueries.logLine });
  assert.equal(d.cpuTime.max, 10000);
  assert.equal(d.heapSize.max, 6000000);
  assert.equal(Object.keys(d).length, 8);
  const twice = parse(`${fixture('clean-trigger')}10:00:01.000 (900000000)|LIMIT_USAGE_FOR_NS|(default)|\n  Number of SOQL queries: 7 out of 100\n`);
  assert.equal(twice.limits.final['(default)'].soqlQueries.used, 7);
  assert.equal(twice.limits.snapshots.length, 2);
});

test('a truncated log: open blocks are reported, nothing throws, durations run to the last line', () => {
  const p = parse(fixture('truncated'));
  assert.equal(p.truncated, true);
  assert.deepEqual(p.unclosed.map((n) => n.kind), ['execution', 'code-unit', 'method', 'method', 'soql']);
  assert.deepEqual(p.limits.final, {});
  const cut = fixture('clean-trigger').slice(0, 900);
  assert.doesNotThrow(() => parse(cut));
  assert.equal(parse(cut).truncated, true);
});

test('unknown event types are kept as raw events; malformed lines and stray closes are listed, not fatal', () => {
  const p = parse(fixture('unknown-events'));
  assert.deepEqual(p.unknownTypes, ['FUTURE_TELEPORT_BEGIN', 'NAMESPACE_PING']);
  const odd = p.events.find((e) => e.type === 'FUTURE_TELEPORT_BEGIN');
  assert.equal(odd.known, false);
  assert.equal(odd.line, 4);
  assert.deepEqual(p.problems.map((x) => x.problem), ['line starts like an event but does not match the event format', 'METHOD_EXIT with nothing open to close']);
  assert.ok(p.events.some((e) => e.type === 'UNPARSED'));
});

test('never throws: empty, null, binary-ish and every fixture cut at every 97th character', () => {
  for (const t of ['', null, undefined, '\u0000\u0001|||', '|', '12:00', '60.0', 'x'.repeat(10000)]) assert.doesNotThrow(() => parse(t));
  for (const name of fixtureNames()) {
    const t = fixture(name);
    for (let i = 0; i < t.length; i += 97) assert.doesNotThrow(() => parse(t.slice(0, i)), `${name} cut at ${i}`);
  }
});

test('CRLF logs parse the same as LF logs', () => {
  const lf = parse(fixture('clean-trigger'));
  const crlf = parse(fixture('clean-trigger').replace(/\n/g, '\r\n'));
  assert.deepEqual(crlf.events.map((e) => [e.type, e.line, e.fields]), lf.events.map((e) => [e.type, e.line, e.fields]));
});
