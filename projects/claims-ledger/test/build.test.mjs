// SPDX-License-Identifier: MIT
// Build output: markers stripped, data-claim present, the public ledger page lists every figure with its
// source, and a build with problems writes nothing.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { checkHtml, transform } from '../src/index.mjs';
import { cleanup, cli, LEDGER, put, tempDir } from './helpers.mjs';

after(cleanup);

const SITE = {
  'site/index.html': '<!doctype html><html lang="en"><head><title>Kitchen: [[293|tests.total]] tests</title></head><body>\n<p>We ran [[293|tests.total]] tests.</p>\n<img src="a.png" alt="[[1,234|users.monthly]] cooks">\n<p>Our [[#2026]] edition.</p>\n</body></html>\n',
  'site/notes.md': '# Notes\n\nAbout [[~1.2k|users.monthly|approx]] cooks a month.\n',
  'site/data.json': '{ "headline": "[[293|tests.total]] tests" }\n',
  'claims.json': LEDGER,
};

async function built() {
  const d = put(tempDir(), SITE);
  const r = await cli(d, 'build', 'site/**/*.{html,md,json}', '--ledger', 'claims.json', '--out', 'dist', '--base', 'site');
  assert.equal(r.code, 0, r.out);
  return { d, out: join(d, 'dist'), read: (p) => readFileSync(join(d, 'dist', p), 'utf8') };
}

test('markers are stripped from every output file', async () => {
  const { read } = await built();
  for (const f of ['index.html', 'notes.md', 'data.json']) assert.ok(!read(f).includes('[['), `${f} has no markers left`);
});

test('visible figures get data-claim; escapes get data-claim-exempt; attributes, <title> and JSON get plain text', async () => {
  const { read } = await built();
  const html = read('index.html');
  assert.match(html, /<p>We ran <span data-claim="tests\.total">293<\/span> tests\.<\/p>/);
  assert.match(html, /<span data-claim-exempt>2026<\/span>/);
  assert.match(html, /alt="1,234 cooks"/);
  assert.match(html, /<title>Kitchen: 293 tests<\/title>/);
  assert.match(read('notes.md'), /About <span data-claim="users\.monthly">~1\.2k<\/span> cooks/);
  assert.deepEqual(JSON.parse(read('data.json')), { headline: '293 tests' });
});

test('claims.html lists every figure with its value, where it is shown and its source', async () => {
  const { read } = await built();
  const page = read('claims.html');
  for (const [key, e] of Object.entries(LEDGER)) {
    const row = page.slice(page.indexOf(`<tr id="${key}">`), page.indexOf('</tr>', page.indexOf(`<tr id="${key}">`)));
    assert.ok(row.includes(String(e.value)), `${key}: value`);
    assert.ok(row.includes(e.date), `${key}: date`);
    assert.ok(row.includes(e.source.replace(/&/g, '&amp;')), `${key}: source`);
    assert.ok(row.includes('index.html:') || row.includes('notes.md:'), `${key}: where it is used`);
  }
  assert.match(page, /<a href="https:\/\/example\.com\/stats">/, 'an https source becomes a link');
  assert.ok(!/<script/i.test(page), 'no scripts');
  assert.deepEqual(checkHtml(page), [], 'the ledger page passes the rendered check itself');
});

test('claims.json is the same ledger as data', async () => {
  const { read } = await built();
  const pub = JSON.parse(read('claims.json'));
  assert.deepEqual(pub.claims.map((c) => c.key), ['tests.total', 'users.monthly']);
  const t = pub.claims[0];
  assert.equal(t.value, 293);
  assert.deepEqual(t.shown, ['293']);
  assert.deepEqual(t.usedIn.sort(), ['site/data.json:1', 'site/index.html:1', 'site/index.html:2']);
  assert.equal(pub.claims[1].note, 'made up for tests');
});

test('the built HTML passes the rendered check', async () => {
  const { read } = await built();
  assert.deepEqual(checkHtml(read('index.html'), { ledgerKeys: new Set(Object.keys(LEDGER)) }), []);
});

test('two builds are byte-identical', async () => {
  const a = await built(); const b = await built();
  for (const f of ['index.html', 'notes.md', 'data.json', 'claims.html', 'claims.json']) assert.equal(a.read(f), b.read(f), f);
});

test('a build with any problem writes nothing', async () => {
  const d = put(tempDir(), { ...SITE, 'site/extra.md': 'And 12 more.\n' });
  const r = await cli(d, 'build', 'site/**/*.{html,md,json}', '--ledger', 'claims.json', '--out', 'dist', '--base', 'site');
  assert.equal(r.code, 1);
  assert.match(r.out, /site\/extra\.md:1:5 {2}figure-outside-marker/);
  assert.match(r.out, /nothing written/);
  assert.ok(!existsSync(join(d, 'dist')));
});

test('transform() is usable on its own by a framework', () => {
  assert.equal(transform('<p>[[293|tests.total]]</p>', { path: 'x.html' }), '<p><span data-claim="tests.total">293</span></p>');
  assert.equal(transform("const s = '[[293|tests.total]] tests';", { path: 'x.ts' }), "const s = '293 tests';");
  assert.equal(transform('<p>[[293|tests.total]]</p>', { path: 'x.html', html: false }), '<p>293</p>');
  assert.equal(transform('```\n[[293|tests.total]]\n```', { path: 'x.md' }), '```\n[[293|tests.total]]\n```', 'code samples are left exactly as written');
});
