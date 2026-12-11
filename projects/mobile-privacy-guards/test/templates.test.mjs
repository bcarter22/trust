// SPDX-License-Identifier: MIT
// The templates are not compiled here (no Xcode, no emulator). These tests only keep them honest:
// marked as templates, failing until filled in, with wiring notes, and the workflow pinned to commit SHAs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const read = (p) => readFileSync(fileURLToPath(new URL(`../templates/${p}`, import.meta.url)), 'utf8');

test('the no-files templates say they are templates, explain the wiring, and fail until filled in', () => {
  for (const p of ['ios/LeavesNoFilesTests.swift', 'android/LeavesNoFilesTest.kt']) {
    const t = read(p);
    assert.match(t.split('\n')[1], /^\/\/ TEMPLATE: not compiled or run in this repo's CI/, p);
    assert.match(t, /How to wire this in:/, p);
    assert.match(t, /fail\("TEMPLATE: put the action under test|XCTFail\("TEMPLATE: put the action under test/, `${p} fails until the action is filled in`);
    assert.match(t, /Files persist after the action/, p);
  }
});

test('the example workflow runs all three checks, is read-only and pins every action to a full SHA', () => {
  const y = read('github-actions/mobile-privacy.yml');
  for (const bin of ['check-network-calls.mjs', 'check-capacitor-config.mjs', 'check-android-permissions.mjs']) assert.ok(y.includes(bin), bin);
  assert.match(y, /^permissions:\n {2}contents: read$/m);
  const uses = [...y.matchAll(/uses:\s*(\S+)/g)].map((m) => m[1]);
  assert.ok(uses.length >= 3);
  for (const u of uses) assert.match(u, /^[\w.-]+\/[\w.-]+@[0-9a-f]{40}$/, u);
});
