// SPDX-License-Identifier: MIT
// The build rules, each with a pass and a fail case, and file:line in the output.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { check, validateLedger } from '../src/index.mjs';
import { cleanup, cli, entry, LEDGER, put, tempDir } from './helpers.mjs';

after(cleanup);

const run = (files, ledger = LEDGER, config = {}) => check({ files: Object.entries(files).map(([path, text]) => ({ path, text })), ledger, ledgerText: JSON.stringify(ledger, null, 2), config, now: new Date('2026-12-11T00:00:00Z') });
const rules = (r) => r.errors.map((e) => `${e.file}:${e.line}:${e.col} ${e.rule}`);
const USES_BOTH = '[[1,234|users.monthly]] people a month';

test('a figure outside a marker fails, with file:line:col', () => {
  const r = run({ 'page.md': `# Home\n\nWe ran [[293|tests.total]] tests for ${USES_BOTH}.\nAnd 41 more.\n` });
  assert.deepEqual(rules(r), ['page.md:4:5 figure-outside-marker']);
  assert.match(r.errors[0].message, /"41" has no ledger marker/);
});

test('the same text with every figure marked passes', () => {
  assert.deepEqual(run({ 'page.md': `We ran [[293|tests.total]] tests for ${USES_BOTH}.\n` }).errors, []);
});

test('a marker key with no ledger entry fails', () => {
  const r = run({ 'page.html': `<p>[[293|tests.total]] ${USES_BOTH}</p>\n<p>[[7|tests.flaky]] flaky</p>` });
  assert.deepEqual(rules(r), ['page.html:2:4 unknown-key']);
  assert.match(r.errors[0].message, /tests\.flaky/);
});

test('a ledger entry no marker uses fails as stale, pointing at its line in the ledger', () => {
  const ledger = { ...LEDGER, 'old.metric': entry(5) };
  const r = run({ 'page.md': `[[293|tests.total]] for ${USES_BOTH}` }, ledger);
  assert.deepEqual(rules(r), [`claims.json:${JSON.stringify(ledger, null, 2).split('\n').findIndex((l) => l.includes('"old.metric"')) + 1}:1 stale-entry`]);
});

test('shown text must agree with the value: exact by default', () => {
  assert.deepEqual(rules(run({ 'a.md': `[[290|tests.total]] for ${USES_BOTH}` })), ['a.md:1:1 shown-mismatch']);
  assert.deepEqual(rules(run({ 'a.md': `[[~290|tests.total]] for ${USES_BOTH}` })), ['a.md:1:1 shown-mismatch'], '"~" needs the approx flag');
  assert.deepEqual(rules(run({ 'a.md': `[[290+|tests.total]] for ${USES_BOTH}` })), ['a.md:1:1 shown-mismatch'], '"+" needs the floor flag');
  assert.deepEqual(rules(run({ 'a.md': `[[293 tests|tests.total]] for ${USES_BOTH}` })), [], 'words around the number are fine');
});

test('format flags: approx, floor and compact pass within their rules and fail outside them', () => {
  const ok = (shown, format) => run({ 'a.md': `[[${shown}|tests.total|${format}]] [[1,234|users.monthly]]` }).errors;
  assert.deepEqual(ok('~290', 'approx'), []);
  assert.deepEqual(ok('about 300', 'approx'), []);
  assert.equal(ok('~250', 'approx').length, 1, 'more than 10% off');
  assert.deepEqual(ok('290+', 'floor'), []);
  assert.deepEqual(ok('over 280', 'floor'), []);
  assert.equal(ok('300+', 'floor').length, 1, 'the value is below the floor');
  assert.equal(ok('100+', 'floor').length, 1, 'a floor far below the value misleads too');
  const users = (shown) => run({ 'a.md': `[[293|tests.total]] [[${shown}|users.monthly|compact]]` }).errors;
  assert.deepEqual(users('1.2k'), []);
  assert.equal(users('1.3k').length, 1);
  assert.equal(users('1,234').length, 1, 'compact needs a suffix');
  assert.match(ok('290', 'rough')[0].message, /unknown format "rough"/);
});

test('the tolerance is configurable', () => {
  const r = (tolerance) => run({ 'a.md': `[[~280|tests.total|approx]] [[1,234|users.monthly]]` }, LEDGER, { tolerance }).errors.length;
  assert.equal(r(0.1), 0);
  assert.equal(r(0.02), 1);
});

test('a shown text with no number, or two, fails', () => {
  assert.match(run({ 'a.md': `[[lots|tests.total]] [[1,234|users.monthly]]` }).errors[0].message, /exactly one number/);
  assert.match(run({ 'a.md': `[[293 of 300|tests.total]] [[1,234|users.monthly]]` }).errors[0].message, /exactly one number/);
});

test('the ledger schema is strict', () => {
  assert.deepEqual(validateLedger(LEDGER), []);
  assert.deepEqual(validateLedger({ k: { value: 1, source: 's', date: '2026-12-01', owner: 'x' } }), ['k: unknown field "owner"']);
  assert.deepEqual(validateLedger({ k: { value: '293', source: 's', date: '2026-12-01' } }), ['k: value must be a number']);
  assert.deepEqual(validateLedger({ k: { value: 1, source: ' ', date: '2026-12-01' } }), ['k: source must be a non-empty string (a URL, a command, a document)']);
  assert.deepEqual(validateLedger({ k: { value: 1, source: 's', date: '2026-02-30' } }), ['k: date must be a real date written YYYY-MM-DD']);
  assert.deepEqual(validateLedger({ 'bad key': entry(1) }), ['bad key: keys are letters, digits, ".", "_" and "-"']);
  assert.deepEqual(validateLedger([]), ['the ledger must be a JSON object of key → entry']);
  const r = run({ 'a.md': 'x' }, { k: { value: 1 } });
  assert.ok(r.errors.every((e) => e.rule === 'ledger-invalid'));
});

test('an entry older than maxAgeDays is a warning, not an error', () => {
  const ledger = { ...LEDGER, 'tests.total': { ...LEDGER['tests.total'], date: '2025-01-01' } };
  const r = run({ 'a.md': `[[293|tests.total]] ${USES_BOTH}` }, ledger, { maxAgeDays: 180 });
  assert.deepEqual(r.errors, []);
  assert.equal(r.warnings.length, 1);
  assert.match(r.warnings[0].message, /tests\.total" was last sourced 709 days ago \(limit 180\)/);
});

test('the CLI prints file:line:col for every rule and exits 1', async () => {
  const d = put(tempDir(), {
    'content/a.md': `# A\n\n[[293|tests.total]] and 12 more\n[[9|nope]]\n`,
    'claims.json': { ...LEDGER, unused: entry(4) },
  });
  const r = await cli(d, 'check', 'content/**/*.md', '--ledger', 'claims.json');
  assert.equal(r.code, 1);
  assert.match(r.out, /^content\/a\.md:3:25 {2}figure-outside-marker/m);
  assert.match(r.out, /^content\/a\.md:4:1 {2}unknown-key/m);
  assert.match(r.out, /^claims\.json:\d+:1 {2}stale-entry .*users\.monthly/m);
  assert.match(r.out, /^claims\.json:\d+:1 {2}stale-entry .*unused/m);
  assert.match(r.out, /claims check: 1 file\(s\), 1 ledger key\(s\) used, 4 problem\(s\)/);
});
