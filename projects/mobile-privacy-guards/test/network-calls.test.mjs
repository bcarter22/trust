// SPDX-License-Identifier: MIT
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { cli as run } from '../bin/check-network-calls.mjs';
import { lex, langOf } from '../lib/lex.mjs';
import { API_NAMES, checkNetwork, scanText } from '../lib/network.mjs';
import { FIX, capture, tree } from './helpers.mjs';

const NET = join(FIX, 'net');
const ALLOW = JSON.parse(readFileSync(join(NET, 'allow.good.json'), 'utf8'));
const scan = (rel) => scanText(readFileSync(join(NET, rel), 'utf8'), langOf(rel));
const apis = (hits) => [...new Set(hits.map((h) => h.api))].sort();

test('every API is detected in each language fixture', () => {
  assert.deepEqual(apis(scan('web/client.ts')), ['EventSource', 'WebSocket', 'XMLHttpRequest', 'axios', 'fetch', 'got', 'ky', 'sendBeacon']);
  assert.deepEqual(apis(scan('android/Net.kt')), ['HttpURLConnection', 'OkHttp', 'Retrofit']);
  assert.deepEqual(apis(scan('android/Legacy.java')), ['HttpURLConnection', 'OkHttp', 'Retrofit']);
  assert.deepEqual(apis(scan('ios/Net.swift')), ['NWConnection', 'URLSession']);
  const all = new Set(['web/client.ts', 'android/Net.kt', 'android/Legacy.java', 'ios/Net.swift'].flatMap((f) => apis(scan(f))));
  assert.deepEqual([...all].sort(), [...API_NAMES].sort(), 'the fixtures cover every API the scanner knows');
});

test('comments, strings, a string "axios", store.fetch() and prefetch() are not network calls', () => {
  for (const f of ['web/client.ts', 'android/Net.kt', 'android/Legacy.java', 'ios/Net.swift']) {
    const src = readFileSync(join(NET, f), 'utf8').split('\n');
    for (const h of scan(f)) assert.ok(!src[h.line - 1].includes('trap'), `${f}:${h.line} is a trap line but was flagged as ${h.api}`);
  }
});

test('code inside string interpolation is still scanned (JS ${}, Swift \\()), and fetch referenced without a call is found', () => {
  const web = scan('web/client.ts');
  assert.ok(web.some((h) => h.api === 'fetch' && h.text.startsWith('const label')), 'template ${fetch()}');
  assert.ok(web.some((h) => h.api === 'fetch' && h.text.startsWith('const g = globalThis.fetch')), 'globalThis.fetch');
  assert.ok(scan('ios/Net.swift').some((h) => h.api === 'URLSession' && h.text.startsWith('let size')), 'Swift \\(URLSession…)');
});

test('the lexer keeps offsets and line numbers, and blanks comments and string contents', () => {
  const src = 'a("x // y");\n// fetch()\nb(`t ${c("d")} e`);';
  const { code, strings } = lex(src, 'js');
  assert.equal(code.length, src.length);
  assert.equal(code.split('\n').length, 3);
  assert.ok(!code.includes('fetch') && !code.includes('//'));
  assert.deepEqual(strings.map((s) => s.value), ['x // y', 'd', 't  e']);
  assert.ok(code.includes('c("')); // code in the interpolation survives
  const kt = lex('/* a /* b */ still */ x', 'kotlin').code;
  assert.equal(kt.trim(), 'x', 'Kotlin block comments nest');
});

test('allowlisted hits pass (globs work); the CLI prints each one with its reason', async () => {
  const r = checkNetwork({ srcs: ['web', 'android', 'ios'], allowJson: ALLOW, base: NET });
  assert.equal(r.ok, true, JSON.stringify(r.unlisted.concat(r.stale)));
  assert.equal(r.files, 4);
  assert.equal(r.unlisted.length, 0);
  const c = capture();
  assert.equal(await run(['--src', 'web,android', '--src', 'ios', '--allow', join(NET, 'allow.good.json')], c.out, NET), 0);
  assert.match(c.text(), /ok {4}web\/client\.ts:7 {2}fetch {2}\(Recipe sync with the user's own server\)/);
});

test('an unlisted hit fails with file:line', async () => {
  const t = tree({ 'src/a.ts': '// SPDX-License-Identifier: MIT\nexport const ok = 1;\nexport async function ping() {\n  return fetch("/ping");\n}\n', 'allow.json': { allow: [] } });
  try {
    const r = checkNetwork({ srcs: ['src'], allowJson: { allow: [] }, base: t.root });
    assert.deepEqual(r.unlisted.map((h) => `${h.file}:${h.line} ${h.api}`), ['src/a.ts:4 fetch']);
    const c = capture();
    assert.equal(await run(['--src', 'src', '--allow', t.path('allow.json')], c.out, t.root), 1);
    assert.match(c.text(), /FAIL {2}src\/a\.ts:4 {2}fetch {2}not in the allowlist {2}\| return fetch\("\/ping"\);/);
    // allowed for another file only: still unlisted
    assert.equal(checkNetwork({ srcs: ['src'], allowJson: { allow: [{ file: 'src/b.ts', api: 'fetch', reason: 'x' }] }, base: t.root }).unlisted.length, 1);
  } finally { t.cleanup(); }
});

test('a stale allowlist entry fails', () => {
  const t = tree({ 'src/a.ts': 'export const nothing = 1;\n' });
  try {
    const r = checkNetwork({ srcs: ['src'], allowJson: { allow: [{ file: 'src/a.ts', api: 'fetch', reason: 'removed last month' }] }, base: t.root });
    assert.equal(r.ok, false);
    assert.deepEqual(r.stale, [{ file: 'src/a.ts', api: 'fetch', reason: 'removed last month' }]);
  } finally { t.cleanup(); }
});

test('the allowlist is strict: a missing reason, an unknown api or field is a config error (exit 2)', async () => {
  const bad = (allow) => checkNetwork({ srcs: ['web'], allowJson: allow, base: NET }).problems.join('\n');
  assert.match(bad({ allow: [{ file: 'web/client.ts', api: 'fetch' }] }), /missing "reason"/);
  assert.match(bad({ allow: [{ file: 'web/client.ts', api: 'carrierPigeon', reason: 'x' }] }), /unknown api "carrierPigeon"/);
  assert.match(bad({ allow: [], note: 1 }), /unknown field "note"/);
  const t = tree({ 'a.json': { allow: [{ file: 'x', api: 'fetch' }] } });
  try {
    assert.equal(await run(['--src', 'web', '--allow', t.path('a.json')], capture().out, NET), 2);
    assert.equal(await run(['--src', 'nope', '--allow', join(NET, 'allow.good.json')], capture().out, NET), 2, 'a missing --src folder');
    assert.equal(await run(['--allow', join(NET, 'allow.good.json')], capture().out, NET), 2, '--src is required');
  } finally { t.cleanup(); }
});

test('node_modules and files in other languages are not scanned', () => {
  const t = tree({ 'src/node_modules/lib/index.js': 'fetch("/x")', 'src/notes.md': 'fetch("/x")', 'src/app.py': 'requests.get("/x")' });
  try {
    assert.equal(checkNetwork({ srcs: ['src'], allowJson: { allow: [] }, base: t.root }).files, 0);
  } finally { t.cleanup(); }
});
