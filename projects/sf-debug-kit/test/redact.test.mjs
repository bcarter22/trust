// SPDX-License-Identifier: MIT
// redact() and packet(): org data out before a log leaves the machine, and a canary that proves it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRedactor, redact } from '../src/redact.mjs';
import { parse } from '../src/parse.mjs';
import { diagnose } from '../src/diagnose.mjs';
import { packet, UNSAFE_WARNING } from '../src/packet.mjs';
import { fixture, fixtureNames } from './helpers.mjs';

const E = (type, rest = '') => `10:00:00.001 (1000)|${type}${rest}`;

test('record and org IDs (15 and 18 characters) become stable placeholders', () => {
  const out = redact([E('EXCEPTION_THROWN', '|[3]|no row fAkA00000000Cst and fAkA00000000CstAAA, again fAkA00000000Cst'), E('METHOD_ENTRY', '|[4]|fAkC00000000Svc|acme.InvoiceService.post()')].join('\n'));
  assert.match(out, /no row «ID-1» and «ID-2», again «ID-1»/);
  assert.match(out, /\|\[4\]\|«ID-3»\|acme\.InvoiceService\.post\(\)/);
  assert.doesNotMatch(out, /fAk/);
});

test('ID-shaped redaction leaves code alone: class names, timestamps, nanoseconds and version numbers', () => {
  const line = '10:00:00.001 (123456789012345)|METHOD_ENTRY|[4]|acme.OrderTriggerHandlerTest.beforeInsertBulk(List<Order__c>)';
  assert.equal(redact(line), line);
  assert.equal(redact('60.0 APEX_CODE,FINEST;DB,INFO'), '60.0 APEX_CODE,FINEST;DB,INFO');
});

test('emails, usernames and IP addresses (v4 and v6)', () => {
  const out = redact(E('EXCEPTION_THROWN', '|[1]|owner alex@example.invalid user ops.bot@example.com from 198.51.100.7 and 2001:db8:0:0:0:0:0:9 and 2001:db8::9'));
  assert.doesNotMatch(out, /@|198\.51|2001:db8/);
  assert.match(out, /«EMAIL-1».*«EMAIL-2»/);
  assert.equal(new Set(out.match(/«IP-\d»/g)).size, 3, "three different addresses, three placeholders");
  assert.equal(redact(E('USER_INFO', '|[EXTERNAL]|fAkU00000000Usr|alex@example.invalid|(GMT-05:00) Eastern|GMT-05:00')), E('USER_INFO', '|[EXTERNAL]|«USER»'));
});

test('USER_DEBUG text and VARIABLE_ASSIGNMENT values, including multi-line debug output', () => {
  const out = redact([E('USER_DEBUG', '|[9]|DEBUG|card ending 4242'), 'and a second line', '', E('VARIABLE_ASSIGNMENT', '|[10]|total|1250.75|0x7f3a'), E('DML_BEGIN', '|[11]|Op:Insert|Type:Invoice__c|Rows:1')].join('\n'));
  assert.equal(out, [E('USER_DEBUG', '|[9]|DEBUG|«DEBUG VALUE»'), '«DEBUG VALUE»', '', E('VARIABLE_ASSIGNMENT', '|[10]|total|«VALUE»|0x7f3a'), E('DML_BEGIN', '|[11]|Op:Insert|Type:Invoice__c|Rows:1')].join('\n'));
});

test('SOQL literals: strings, numbers and dates go; field names, LIMIT and bind variables stay', () => {
  const out = redact(E('SOQL_EXECUTE_BEGIN', "|[7]|Aggregations:0|SELECT Id FROM Invoice__c WHERE Name = 'Northwind' AND Amount__c >= 1200 AND Due__c < 2030-01-31 AND Region__c IN ('North','South') AND Owner__c = :ownerId LIMIT 5"));
  assert.equal(out, E('SOQL_EXECUTE_BEGIN', "|[7]|Aggregations:0|SELECT Id FROM Invoice__c WHERE Name = '«LITERAL»' AND Amount__c >= «LITERAL» AND Due__c < «LITERAL» AND Region__c IN ('«LITERAL»','«LITERAL»') AND Owner__c = :ownerId LIMIT 5"));
});

test('callout requests and responses lose their content but keep their line numbers', () => {
  const out = redact([E('CALLOUT_REQUEST', '|[21]|System.HttpRequest[Endpoint=https://x.example.invalid/?k=1, Method=GET]'), E('CALLOUT_RESPONSE', '|[21]|{"a":1}')].join('\n'));
  assert.equal(out, [E('CALLOUT_REQUEST', '|[21]|«CALLOUT CONTENT»'), E('CALLOUT_RESPONSE', '|[21]|«CALLOUT CONTENT»')].join('\n'));
});

test('keep-lists: exact values and patterns are left as they are', () => {
  const t = E('EXCEPTION_THROWN', '|[1]|fAkA00000000Cst and fAkB00000000Cst by support@example.invalid');
  assert.match(redact(t, { keep: ['fAkA00000000Cst'] }), /fAkA00000000Cst and «ID-1» by «EMAIL-1»/);
  assert.match(redact(t, { keepPatterns: [/@example\.invalid$/] }), /support@example\.invalid/);
});

test('CANARY: planted values in every sensitive place never reach the packet (Markdown or JSON)', () => {
  const planted = ['CANARY-NAME-7731', '4417', '2031-04-09', 'CANARY-DEBUG-0042', 'CANARY-DEBUG-0043', 'CANARY-VAR-5512', 'CANARY-URL-9', 'CANARY-HEADER-77', 'CANARY-BODY-31', 'canary.user@example.invalid', 'other.person@example.invalid', 'fAkU00000000Usr', 'fAkA00000000Cst', 'fAkA00000000CstAAA', '203.0.113.45', '2001:db8:0:0:0:0:0:42'];
  const text = fixture('sensitive');
  for (const v of planted) assert.ok(text.includes(v), `the fixture plants ${v}`);
  const parsed = parse(text);
  const p = packet(parsed, diagnose(parsed));
  const everything = p.markdown + JSON.stringify(p.json);
  for (const v of planted) assert.ok(!everything.includes(v), `leaked: ${v}`);
  assert.equal(p.redacted, true);
  const whole = redact(text);
  for (const v of planted) assert.ok(!whole.includes(v), `redact() leaked: ${v}`);
});

test('every fixture: the packet contains no fake ID prefix and no email address', () => {
  for (const name of fixtureNames()) {
    const parsed = parse(fixture(name));
    const p = packet(parsed, diagnose(parsed));
    const all = p.markdown + JSON.stringify(p.json);
    assert.doesNotMatch(all, /fAk[A-Z]/, name);
    assert.doesNotMatch(all, /@example\./, name);
  }
});

test('the packet keeps what an assistant needs: findings, where, limits, outline and a question', () => {
  const parsed = parse(fixture('fatal-exception'));
  const p = packet(parsed, diagnose(parsed));
  assert.match(p.markdown, /## Findings[\s\S]*\[error\] uncaught-exception[\s\S]*Where: acme\.InvoiceService\.applyDiscount:57/);
  assert.match(p.markdown, /\| \(default\) \| Number of SOQL queries \| 1 \| 100 \|/);
  assert.match(p.markdown, /- method: acme\.InvoiceService\.applyDiscount\(Invoice__c, Decimal\) \[22\]/);
  assert.equal(p.json.findings[0].where, 'acme.InvoiceService.applyDiscount:57');
  assert.equal(p.json.redacted, true);
});

test('turning redaction off needs the explicit flag, and the packet then carries the warning', () => {
  const parsed = parse(fixture('sensitive'));
  assert.equal(packet(parsed, [], { unsafeNoRedact: 'yes' }).redacted, true, 'only true turns it off');
  const p = packet(parsed, [], { unsafeNoRedact: true });
  assert.equal(p.redacted, false);
  assert.equal(p.warning, UNSAFE_WARNING);
  assert.ok(p.markdown.includes(UNSAFE_WARNING));
  assert.equal(p.json.warning, UNSAFE_WARNING);
  assert.match(p.markdown, /CANARY-URL-9/, 'and the content really is unredacted');
});

test('a redactor counts what it replaced', () => {
  const r = createRedactor();
  r.text(fixture('sensitive'));
  const s = r.summary();
  assert.equal(s.LITERAL, 3);
  assert.equal(s['DEBUG VALUE'], 3);
  assert.equal(s['CALLOUT CONTENT'], 2);
});
