// SPDX-License-Identifier: MIT
// The fixtures are synthetic, and this test keeps them that way: every ID-shaped value uses the fake
// "fAk" prefix, every email and IP address is in a reserved example range, every class is in the
// invented "acme" namespace, and nothing in this project is a .log file.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fixture, fixtureNames, ROOT } from './helpers.mjs';

const ID = /(?<![A-Za-z0-9_.\-/@])(?=[A-Za-z0-9]*\d[A-Za-z0-9]*\d)(?=[A-Za-z0-9]*[A-Za-z])(?:[A-Za-z0-9]{18}|[A-Za-z0-9]{15})(?![A-Za-z0-9_@])/g;

test('there are at least 10 hand-written fixture logs', () => {
  assert.ok(fixtureNames().length >= 10);
});

test('every ID-shaped value in the fixtures is a fake "fAk" ID', () => {
  for (const name of fixtureNames()) for (const id of fixture(name).match(ID) ?? []) assert.match(id, /^fAk/, `${name}: ${id}`);
});

test('emails use reserved example domains; IPs use documentation ranges', () => {
  for (const name of fixtureNames()) {
    const t = fixture(name);
    for (const e of t.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+/g) ?? []) assert.match(e, /@example\.(invalid|com)$/, `${name}: ${e}`);
    for (const ip of t.match(/\b\d{1,3}(?:\.\d{1,3}){3}\b/g) ?? []) assert.match(ip, /^(192\.0\.2|198\.51\.100|203\.0\.113)\./, `${name}: ${ip}`);
    for (const ip of t.match(/\b[0-9a-f]{1,4}(?::[0-9a-f]{0,4}){3,7}\b/gi) ?? []) assert.match(ip, /^2001:db8:/i, `${name}: ${ip}`);
    for (const host of t.match(/https?:\/\/[^/\s,\]]+/g) ?? []) assert.match(host, /\.example\.invalid$/, `${name}: ${host}`);
  }
});

test('Apex classes in the fixtures are all in the invented "acme" namespace', () => {
  for (const name of fixtureNames()) {
    for (const m of fixture(name).matchAll(/\|(?:METHOD_ENTRY|METHOD_EXIT)\|\[[^\]]+\]\|[^|]*\|([^|(]+)\(/g)) assert.match(m[1], /^acme\./, `${name}: ${m[1]}`);
  }
});

test('nothing in this project is a .log file', () => {
  const walk = (d, out = []) => { for (const n of readdirSync(d)) { if (n === 'node_modules') continue; const p = join(d, n); if (statSync(p).isDirectory()) walk(p, out); else out.push(relative(ROOT, p)); } return out; };
  assert.deepEqual(walk(ROOT).filter((p) => /\.log$/i.test(p)), []);
});
