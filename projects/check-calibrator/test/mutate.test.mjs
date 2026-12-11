// SPDX-License-Identifier: MIT
// Mutant generators: deterministic for a seed, never a no-op, and each `why` describes the change made.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyUnifiedDiff, mutateJson, mutateText, mutateTree, TEXT_OPERATORS } from '../src/mutate.mjs';
import './helpers.mjs';

const SRC = [
  '// a recipe-box helper',
  'export function servings(people, perPerson = 2) {',
  '  if (people <= 0) return 0;',
  '  const strict = true;',
  '  return people * perPerson;',
  '}',
  '',
].join('\n');

/** the single changed line range between two texts */
function changed(a, b) {
  const x = a.split('\n'); const y = b.split('\n');
  let s = 0; while (s < x.length && x[s] === y[s]) s++;
  let e = 0; while (e < x.length - s && e < y.length - s && x[x.length - 1 - e] === y[y.length - 1 - e]) e++;
  return { from: x.slice(s, x.length - e), to: y.slice(s, y.length - e), line: s + 1 };
}

test('text: every operator produces mutants, none is a no-op, and comment lines are left alone', () => {
  const ms = mutateText(SRC);
  assert.deepEqual([...new Set(ms.map((m) => m.op))].sort(), [...TEXT_OPERATORS].sort());
  for (const m of ms) {
    assert.notEqual(m.candidate, SRC, m.id);
    assert.ok(!m.candidate.startsWith('a recipe-box') && m.candidate.includes('// a recipe-box helper') || m.op === 'swap-lines' || m.op === 'drop-line', m.id);
  }
  assert.ok(ms.every((m) => !/line 1:/.test(m.why)), 'line 1 is a comment');
  assert.equal(new Set(ms.map((m) => m.id)).size, ms.length, 'ids are unique');
});

test('text: each why names the change that was actually made', () => {
  for (const m of mutateText(SRC)) {
    const d = changed(SRC, m.candidate);
    const line = Number(/at line (\d+)/.exec(m.why)[1]);
    assert.equal(d.line, line, `${m.id}: line`);
    if (m.op === 'flip-comparison' || m.op === 'change-number' || m.op === 'negate-boolean') {
      const [, before, after] = /: "?(.+?)"? → "?(.+?)"?$/.exec(m.why);
      assert.ok(d.from[0].includes(before) && d.to[0].includes(after), `${m.id}: ${m.why}`);
      const col = Number(/column (\d+)/.exec(m.why)[1]) - 1;
      assert.equal(d.from[0].slice(col, col + before.length), before, `${m.id}: the token is at that column`);
      assert.equal(d.to[0], d.from[0].slice(0, col) + after + d.from[0].slice(col + before.length), `${m.id}: only that token changed`);
    } else if (m.op === 'drop-line') {
      assert.deepEqual(d.to, []);
      assert.ok(m.why.includes(JSON.stringify(d.from[0].trim()).slice(0, 40).replace(/"$/, '')), m.id);
    } else if (m.op === 'swap-lines') {
      assert.deepEqual(d.to, [...d.from].reverse());
    } else if (m.op === 'empty-function-body') {
      assert.match(m.candidate, /function servings\(people, perPerson = 2\) \{\}/);
    }
  }
  const specific = Object.fromEntries(mutateText(SRC).map((m) => [m.why, m.candidate]));
  assert.ok(specific['flip-comparison at line 3, column 14: "<=" → ">"'].includes('if (people > 0) return 0;'));
  assert.ok(specific['change-number at line 2, column 46: 2 → 3'].includes('perPerson = 3'));
  assert.ok(specific['negate-boolean at line 4, column 18: true → false'].includes('const strict = false;'));
});

test('text: arrows, shifts and tags are not comparisons', () => {
  const ms = mutateText('const f = (a) => a << 1;\nconst t = <b>x</b>;\n', { operators: ['flip-comparison'] });
  assert.deepEqual(ms, []);
});

test('generators are deterministic for a seed; a different seed picks a different sample', () => {
  const a = mutateText(SRC, { seed: 5, count: 4 });
  assert.deepEqual(mutateText(SRC, { seed: 5, count: 4 }), a);
  assert.equal(a.length, 4);
  assert.notDeepEqual(mutateText(SRC, { seed: 6, count: 4 }).map((m) => m.why), a.map((m) => m.why));
  const doc = { name: 'Soup', serves: 4, tags: ['hot'], vegan: true };
  assert.deepEqual(mutateJson(doc, { seed: 3, count: 3 }), mutateJson(doc, { seed: 3, count: 3 }));
  const tree = { 'a.txt': 'alpha', 'b.txt': 'beta' };
  assert.deepEqual(mutateTree(tree, { seed: 9, count: 2 }), mutateTree(tree, { seed: 9, count: 2 }));
  assert.throws(() => mutateText(SRC, { operators: ['delete-everything'] }), /unknown text operator/);
});

test('JSON: drop a key, change a type, off-by-one a number, each with its path; the input is not touched', () => {
  const doc = { name: 'Soup', serves: 4, steps: [{ minutes: 10 }], vegan: true };
  const frozen = JSON.stringify(doc);
  const byWhy = Object.fromEntries(mutateJson(doc).map((m) => [m.why, m.candidate]));
  assert.equal(JSON.stringify(doc), frozen);
  assert.deepEqual(Object.keys(byWhy['drop-key $.serves']), ['name', 'steps', 'vegan']);
  assert.equal(byWhy['off-by-one $.serves: 4 → 5'].serves, 5);
  assert.equal(byWhy['off-by-one $.steps[0].minutes: 10 → 11'].steps[0].minutes, 11);
  assert.equal(byWhy['change-type $.serves: number → string'].serves, '4');
  assert.equal(byWhy['change-type $.vegan: boolean → string'].vegan, 'true');
  assert.ok(Array.isArray(byWhy['change-type $.steps: array → object'].steps) === false);
  assert.equal(byWhy['drop-key $.steps[0].minutes'].steps[0].minutes, undefined);
  const asText = mutateJson('{"serves": 4}', { operators: ['off-by-one'] });
  assert.equal(asText[0].candidate, '{\n  "serves": 5\n}\n', 'JSON text in, JSON text out');
});

test('file tree: delete a file, truncate a file, mutate file text, apply a diff', () => {
  const tree = { 'src/total.js': 'export const total = (a, b) => a + b;\n', 'README.md': 'Adds two numbers.\n' };
  const ms = mutateTree(tree, { operators: ['delete-file', 'truncate-file', 'text'] });
  const del = ms.find((m) => m.why === 'delete-file src/total.js');
  assert.deepEqual(Object.keys(del.candidate), ['README.md']);
  const tr = ms.find((m) => m.why.startsWith('truncate-file README.md'));
  assert.equal(tr.why, 'truncate-file README.md: 18 → 9 characters');
  assert.equal(tr.candidate['README.md'], 'Adds two ');
  assert.ok(ms.some((m) => m.why.startsWith('src/total.js: drop-line at line 1')));
  const diff = ['--- a/src/total.js', '+++ b/src/total.js', '@@ -1 +1 @@', '-export const total = (a, b) => a + b;', '+export const total = (a, b) => a - b;', ''].join('\n');
  const [d] = mutateTree(tree, { operators: [], diffs: [{ diff, why: 'subtract instead of add' }] });
  assert.equal(d.why, 'apply-diff: subtract instead of add');
  assert.equal(d.candidate['src/total.js'], 'export const total = (a, b) => a - b;\n');
  assert.equal(d.candidate['README.md'], tree['README.md']);
});

test('applyUnifiedDiff: hunks with context, new and deleted files, renames, and a clear error on mismatch', () => {
  const tree = { 'list.txt': 'one\ntwo\nthree\nfour\nfive\n', 'old.txt': 'gone\n' };
  const diff = [
    'diff --git a/list.txt b/list.txt',
    '--- a/list.txt', '+++ b/list.txt',
    '@@ -1,3 +1,3 @@', ' one', '-two', '+TWO', ' three',
    '@@ -5,1 +5,2 @@', ' five', '+six',
    '--- a/old.txt', '+++ /dev/null', '@@ -1 +0,0 @@', '-gone',
    '--- /dev/null', '+++ b/new.txt', '@@ -0,0 +1 @@', '+fresh',
    '',
  ].join('\n');
  const out = applyUnifiedDiff(tree, diff);
  assert.equal(out['list.txt'], 'one\nTWO\nthree\nfour\nfive\nsix\n');
  assert.equal('old.txt' in out, false);
  assert.equal(out['new.txt'], 'fresh');
  assert.equal(tree['list.txt'], 'one\ntwo\nthree\nfour\nfive\n', 'the input tree is not changed');
  assert.throws(() => applyUnifiedDiff(tree, '--- a/list.txt\n+++ b/list.txt\n@@ -1 +1 @@\n-uno\n+one\n'), /context does not match list.txt line 1/);
  assert.throws(() => applyUnifiedDiff(tree, '--- a/nope.txt\n+++ b/nope.txt\n@@ -1 +1 @@\n-a\n+b\n'), /nope.txt is not in the tree/);
});
