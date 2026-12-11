// SPDX-License-Identifier: MIT
// The git config and JSONC readers, on their own.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanGitConfig, parseJsonc } from '../src/index.mjs';

test('git config: risky keys go, everything else (comments included) stays byte-identical', () => {
  const text = '# top\n[core]\n\tbare = false\n\thooksPath = x\n\tFSMonitor = y\n[remote "origin"]\n\turl = https://example.invalid/r.git\n';
  const r = cleanGitConfig(text);
  assert.deepEqual(r.removed, ['core.hookspath', 'core.fsmonitor']);
  assert.equal(r.text, '# top\n[core]\n\tbare = false\n[remote "origin"]\n\turl = https://example.invalid/r.git\n');
});

test('git config: a clean file comes back unchanged, CRLF included', () => {
  const text = '[core]\r\n\tbare = false\r\n';
  assert.deepEqual(cleanGitConfig(text), { text, removed: [], unparseable: null });
});

test('git config: whole sections, old [section.sub] spelling, one-line headers', () => {
  const r = cleanGitConfig('[filter.lfs]\n\tclean = x\n[core] sshCommand = evil\n[core] bare = true\n[url "ext::x"]\n\tinsteadOf = https://a/\n');
  assert.deepEqual(r.removed.sort(), ['core.sshcommand', 'filter.*', 'url.*']);
  assert.equal(r.text, '[core]\n[core]\n\tbare = true\n');
});

test('git config: continued values are removed whole', () => {
  const r = cleanGitConfig('[core]\n\tpager = less \\\n -R\n\tbare = false\n');
  assert.equal(r.text, '[core]\n\tbare = false\n');
});

test('git config: shell aliases go, plain ones stay', () => {
  const r = cleanGitConfig('[alias]\n\tst = status\n\tx = "!sh -c evil"\n\ty = !evil\n');
  assert.equal(r.text, '[alias]\n\tst = status\n');
});

test('git config: removed names never carry values', () => {
  const r = cleanGitConfig('[credential "https://example.invalid"]\n\thelper = store --file=/tmp/a-secret-path\n');
  assert.deepEqual(r.removed, ['credential.*']);
  assert.ok(!r.removed.join().includes('secret'));
});

test('git config: anything it cannot read is reported, so the caller fails closed', () => {
  assert.equal(cleanGitConfig('bare = true\n').unparseable, 1);
  assert.equal(cleanGitConfig('[core]\n\t= nokey\n').unparseable, 2);
  assert.equal(cleanGitConfig('[core]\n\tbare = false\n').unparseable, null);
});

test('jsonc: comments and trailing commas, strings untouched', () => {
  assert.deepEqual(parseJsonc('﻿{ // c\n "a": "http://x // not a comment", /* b */ "b": [1,2,], }'), { a: 'http://x // not a comment', b: [1, 2] });
  assert.deepEqual(parseJsonc('{"q": "a \\" , }"}'), { q: 'a " , }' });
});

test('jsonc: broken input throws (the caller removes the file whole)', () => {
  for (const bad of ['{', '{"a": "x', '/* x', '{a:1}']) assert.throws(() => parseJsonc(bad));
});
