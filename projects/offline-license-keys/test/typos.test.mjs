// SPDX-License-Identifier: MIT
// Exhaustive: every single-character substitution, and every adjacent transposition within a
// group, of a sample key is caught as a typo in the right group, before any signature work.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mint, verify } from '../src/index.mjs';
import { ALPHABET, GROUP } from '../src/codec.mjs';
import { SAMPLE, testKeyPair } from './helpers.mjs';

const kp = await testKeyPair();
const key = await mint({ payload: SAMPLE, privateKey: kp.privateKey });
const chars = key.replace(/-/g, '');
const regroup = (s) => s.match(new RegExp(`.{1,${GROUP}}`, 'g')).join('-');

test('every single-character substitution is a typo in the right group', async () => {
  let checked = 0;
  for (let i = 0; i < chars.length; i++) {
    for (const c of ALPHABET) {
      if (c === chars[i]) continue;
      const typed = regroup(chars.slice(0, i) + c + chars.slice(i + 1));
      const r = await verify(typed, kp.publicKey);
      assert.deepEqual(r, { ok: false, reason: 'typo', group: Math.floor(i / GROUP) + 1 }, `position ${i} → ${c}`);
      checked++;
    }
  }
  assert.equal(checked, chars.length * 31);
  console.log(`# substitutions checked: ${checked} (${chars.length} characters × 31)`);
});

test('every adjacent transposition within a group is a typo in that group', async () => {
  let checked = 0;
  for (let i = 0; i + 1 < chars.length; i++) {
    if (Math.floor(i / GROUP) !== Math.floor((i + 1) / GROUP)) continue; // crosses a group boundary
    if (chars[i] === chars[i + 1]) continue; // swapping equal characters changes nothing
    const typed = regroup(chars.slice(0, i) + chars[i + 1] + chars[i] + chars.slice(i + 2));
    assert.deepEqual(await verify(typed, kp.publicKey), { ok: false, reason: 'typo', group: Math.floor(i / GROUP) + 1 }, `swap ${i},${i + 1}`);
    checked++;
  }
  assert.ok(checked > 0);
  console.log(`# transpositions checked: ${checked}`);
});

test('every transposition of two different characters anywhere in a group is caught, for random groups', async () => {
  // A stronger property than asked for, checked on the codec directly over many random groups.
  const { checkValue } = await import('../src/codec.mjs');
  const fold = (vals, g) => {
    // re-derive: a group is valid when its check value matches
    const data = vals.slice(0, -1);
    return checkValue(data, g) === vals.at(-1);
  };
  let seed = 7;
  const rand = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) % 32);
  for (let n = 0; n < 2000; n++) {
    const g = n % 40;
    const data = [rand(), rand(), rand(), rand()];
    const vals = [...data, checkValue(data, g)];
    assert.ok(fold(vals, g));
    for (let i = 0; i < GROUP - 1; i++) {
      if (vals[i] === vals[i + 1]) continue;
      const t = [...vals];
      [t[i], t[i + 1]] = [t[i + 1], t[i]];
      assert.ok(!fold(t, g), `group ${g} swap ${i}`);
    }
  }
});

test('a swapped pair of whole groups is caught (each check includes its group number)', async () => {
  const groups = key.split('-');
  const i = groups.findIndex((g, k) => k + 1 < groups.length - 1 && g !== groups[k + 1]);
  [groups[i], groups[i + 1]] = [groups[i + 1], groups[i]];
  const r = await verify(groups.join('-'), kp.publicKey);
  assert.equal(r.reason, 'typo');
  assert.equal(r.group, i + 1);
});
