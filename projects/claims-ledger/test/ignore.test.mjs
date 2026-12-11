// SPDX-License-Identifier: MIT
// Escapes and ignore patterns: years, versions, dates and list numbers don't false-positive, but a real
// number dressed up as one still fails. Per file type: code, comments, tags and keys are not prose.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { check } from '../src/index.mjs';

const ledger = { 'users.monthly': { value: 1234, source: 'fixture', date: '2026-12-01' } };
const USE = '[[1,234|users.monthly]]';
const figures = (path, text, config = {}) => check({ files: [{ path, text: `${text}\n${USE}` }], ledger, config }).errors.filter((e) => e.rule === 'figure-outside-marker').map((e) => e.message.match(/"([^"]+)"/)[1]);

test('the [[#...]] escape marks a number that is not a claim', () => {
  assert.deepEqual(figures('a.md', 'Our [[#2026]] edition, model [[#42]].'), []);
});

test('years in context are ignored: ©, since, in, ranges', () => {
  assert.deepEqual(figures('a.md', '© 2026 Example. Running since 2019, rebuilt in 2024, 2019–2026, 2021 to present.'), []);
  assert.deepEqual(figures('a.html', '<p>&copy; 2026 Example</p>'), []);
});

test('a real number disguised as a year still fails without the escape', () => {
  assert.deepEqual(figures('a.md', 'We served 2048 users last week.'), ['2048']);
  assert.deepEqual(figures('a.md', '2026 tests pass.'), ['2026']);
});

test('versions and ISO dates are ignored; a two-part decimal is still a figure', () => {
  assert.deepEqual(figures('a.md', 'Shipped v2, then v1.4.2-beta and 3.0.1 on 2026-11-30 (2026-11-30T09:30Z).'), []);
  assert.deepEqual(figures('a.md', 'Load time fell to 1.4 seconds.'), ['1.4']);
});

test('ordered-list markers are ignored; the numbers in the list item are not', () => {
  assert.deepEqual(figures('a.md', '1. First step\n2) Second step\n10. Tenth step'), []);
  assert.deepEqual(figures('a.md', '1. Cut 30 carrots'), ['30']);
});

test('digits that are part of a word are identifiers, not figures', () => {
  assert.deepEqual(figures('a.md', 'h1 headings, a 3D shelf, class mt-4, issue #12, base64, 2FA, path /2024/notes, &#8212; and a1b2.'), []);
});

test('units and prices count as figures', () => {
  assert.deepEqual(figures('a.md', 'Builds take 250 ms, 40% fewer steps, 3x faster, $5 a month, 10-15 minutes.'), ['250 ms', '40%', '3x', '5', '10']);
});

test('presets can be switched off, and custom patterns added', () => {
  assert.deepEqual(figures('a.md', 'Running since 2019.', { ignore: [] }), ['2019']);
  assert.deepEqual(figures('a.md', 'See RFC 9309 and room 12.', { ignore: ['\\bRFC \\d+\\b'] }), ['12']);
  assert.match(check({ files: [], ledger, config: { ignore: ['('] } }).errors[0].message, /not a valid regular expression/);
});

test('markdown: front matter, code, link targets and HTML tags are not prose', () => {
  const md = '---\ntitle: Issue 7\n---\nSee `npm i 42` and [notes](https://example.com/2024/12/notes "v 3").\n\n```js\nconst n = 99;\n```\n<img src="a.png" width="640" alt="x">\n[ref]: https://example.com/88';
  assert.deepEqual(figures('a.md', md), []);
  assert.deepEqual(figures('a.md', '[12 tips](https://example.com)'), ['12'], 'link text is prose');
});

test('html: tags, attributes, comments, scripts and styles are not prose; <title> is', () => {
  const html = '<!-- 5 --><html><head><title>Top 10</title><style>a{width:3px}</style></head><body data-n="4"><script>var x = 8</script><p>Text</p></body></html>';
  assert.deepEqual(figures('a.html', html), ['10']);
});

test('json: string values are prose, keys and numbers are not', () => {
  assert.deepEqual(figures('a.json', '{ "item2": { "count": 12, "label": "Top 5 picks", "id": "v2" } }'), ['5']);
});

test('js/ts: strings and template text are prose; comments, imports, code and ${} are not', () => {
  const js = "import a from './a1.js';\nconst b = require('lib2');\n// 77 in a comment\n/* 88 */\nconst re = /\\d{3}/g;\nconst n = 4 * 2;\nconst t = `${n + 3} items`;\nconst s = 'Saves 6 hours';\nconst cls = 'mt-4 grid-cols-3';";
  assert.deepEqual(figures('a.ts', js), ['6']);
});

test('astro: the code fence and {expressions} are not prose; the template text is', () => {
  const astro = "---\nconst cols = 3;\n---\n<p class=\"c-2\">{cols * 4} shelves, 9 cooks</p>";
  assert.deepEqual(figures('a.astro', astro), ['9']);
});
