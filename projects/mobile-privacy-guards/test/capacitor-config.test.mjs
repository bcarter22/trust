// SPDX-License-Identifier: MIT
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { cli as run } from '../bin/check-capacitor-config.mjs';
import { checkCapacitor, readServer } from '../lib/capacitor.mjs';
import { FIX, capture, tree } from './helpers.mjs';

const CAP = join(FIX, 'capacitor');
const read = (f) => readFileSync(join(CAP, f), 'utf8');
const check = (f, allow) => checkCapacitor(read(f), f, allow);

test('a release-safe config passes (the commented-out live-reload url does not count)', async () => {
  assert.deepEqual(check('clean.config.ts').failures, []);
  const c = capture();
  assert.equal(await run(['--config', join(CAP, 'clean.config.ts')], c.out), 0);
  assert.match(c.text(), /no remote server, no cleartext, no outside navigation/);
});

test('server.url, cleartext: true and each allowNavigation host fail (TS, quoted keys too)', () => {
  const f = check('dev.config.ts').failures.join('\n');
  assert.match(f, /server\.url is "http:\/\/192\.168\.0\.10:5173"/);
  assert.match(f, /server\.cleartext is true/);
  assert.match(f, /allowNavigation includes "recipes\.example\.invalid"/);
  assert.match(f, /allowNavigation includes "\*\.cdn\.example\.invalid"/);
});

test('the same settings in capacitor.config.json fail; none at all passes', () => {
  const json = JSON.stringify({ appId: 'example.recipes', webDir: 'dist', server: { url: 'https://example.invalid', cleartext: true, allowNavigation: ['a.example.invalid'] } });
  assert.equal(checkCapacitor(json, 'capacitor.config.json').failures.length, 3);
  assert.deepEqual(checkCapacitor(JSON.stringify({ appId: 'x', webDir: 'dist' }), 'capacitor.config.json').failures, []);
  assert.deepEqual(checkCapacitor(JSON.stringify({ server: { androidScheme: 'https', cleartext: false, allowNavigation: [] } }), 'capacitor.config.json').failures, []);
});

test('values set by code are unsafe until allowlisted', () => {
  const f = check('dynamic.config.ts').failures.join('\n');
  assert.match(f, /server\.url is set by code \(live \? 'http:\/\/192\.168\.0\.10:5173' : undefined\)/);
  assert.match(f, /server\.cleartext is set by code \(live\)/);
  const whole = checkCapacitor('export default { server: process.env.DEV ? { url: "http://x" } : undefined };', 'capacitor.config.ts').failures.join('\n');
  assert.match(whole, /server is set by code/);
  const short = checkCapacitor('const server = {}; export default { appId: "x", server };', 'capacitor.config.ts').failures.join('\n');
  assert.match(short, /server is set by code \(server \(shorthand\)\)/);
  const allowed = check('dynamic.config.ts', { allow: [
    { key: 'server.url', reason: 'LIVE_RELOAD is never set in the release pipeline' },
    { key: 'server.cleartext', reason: 'same switch' },
  ] });
  assert.deepEqual(allowed.failures, []);
});

test('allowlisting is per key and, when a value is given, per value; stale entries are notes', () => {
  const one = check('dev.config.ts', { allow: [
    { key: 'server.url', value: 'http://192.168.0.10:5173', reason: 'internal kiosk build' },
    { key: 'server.cleartext', reason: 'kiosk LAN' },
    { key: 'server.allowNavigation', value: 'recipes.example.invalid', reason: 'help pages' },
  ] });
  assert.deepEqual(one.failures.map((f) => f.replace(/^.*: /, '')), ['the web view may navigate there']);
  assert.match(one.failures[0], /\*\.cdn\.example\.invalid/);
  const stale = check('clean.config.ts', { allow: [{ key: 'server.url', reason: 'old' }] });
  assert.equal(stale.ok, true);
  assert.match(stale.notes.join('\n'), /server\.url matches nothing/);
  assert.match(check('clean.config.ts', { allow: [{ key: 'server.url' }] }).failures.join('\n'), /missing "reason"/);
  assert.match(check('clean.config.ts', { allow: [{ key: 'android.allowMixedContent', reason: 'x' }] }).failures.join('\n'), /unknown key/);
});

test('readServer leaves unrelated keys alone and the CLI finds the config in the folder', async () => {
  assert.equal(readServer(read('clean.config.ts'), 'c.ts').url.kind, 'absent');
  const t = tree({ 'capacitor.config.json': { appId: 'x', server: { url: 'http://10.0.2.2:5173' } } });
  try {
    const c = capture();
    assert.equal(await run([], c.out, t.root), 1);
    assert.match(c.text(), /server\.url is "http:\/\/10\.0\.2\.2:5173"/);
    const empty = tree({});
    try { assert.equal(await run([], capture().out, empty.root), 2, 'no config found'); } finally { empty.cleanup(); }
  } finally { t.cleanup(); }
});
