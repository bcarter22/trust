// SPDX-License-Identifier: MIT
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { cli as run } from '../bin/check-android-permissions.mjs';
import { checkPermissions, readManifest } from '../lib/android.mjs';
import { FIX, capture, tree } from './helpers.mjs';

const CLEAN = readFileSync(join(FIX, 'android', 'clean.xml'), 'utf8');
const ALLOW = JSON.parse(readFileSync(join(FIX, 'android', 'permissions.allow.json'), 'utf8'));
const withPerm = (name) => CLEAN.replace('<application', `<uses-permission android:name="${name}" />\n    <application`);

test('a clean merged manifest passes; a commented-out permission is not a request', async () => {
  const r = checkPermissions(CLEAN, ALLOW);
  assert.deepEqual(r.failures, []);
  assert.deepEqual(r.requested.sort(), ['android.permission.CAMERA', 'android.permission.VIBRATE']);
  const c = capture();
  assert.equal(await run(['--manifest', join(FIX, 'android', 'clean.xml'), '--allow', join(FIX, 'android', 'permissions.allow.json')], c.out), 0);
  assert.match(c.text(), /ok \(2 permission/);
});

test('an extra permission fails, naming it and its line', async () => {
  const r = checkPermissions(withPerm('android.permission.INTERNET'), ALLOW, { manifestName: 'merged.xml' });
  assert.equal(r.ok, false);
  assert.deepEqual(r.failures, ['merged.xml:7: android.permission.INTERNET is not in the allowlist']);
  const sdk23 = checkPermissions(CLEAN.replace('<application', '<uses-permission-sdk-23 android:name="android.permission.ACCESS_NETWORK_STATE" />\n<application'), ALLOW);
  assert.match(sdk23.failures.join('\n'), /ACCESS_NETWORK_STATE is not in the allowlist/);
  const t = tree({ 'm.xml': withPerm('com.google.android.gms.permission.AD_ID'), 'a.json': ALLOW });
  try {
    const c = capture();
    assert.equal(await run(['--manifest', t.path('m.xml'), '--allow', t.path('a.json')], c.out), 1);
    assert.match(c.text(), /AD_ID is not in the allowlist/);
  } finally { t.cleanup(); }
});

test('a source manifest that strips a library permission with tools:node="remove" does not request it', () => {
  const xml = CLEAN.replace('<application', '<uses-permission android:name="android.permission.INTERNET" tools:node="remove" />\n<application');
  assert.deepEqual(checkPermissions(xml, ALLOW).failures, []);
  assert.deepEqual(readManifest(xml).permissions.map((p) => p.name).sort(), ['android.permission.CAMERA', 'android.permission.VIBRATE']);
});

test('the allowlist is strict: every permission needs a reason, unknown fields fail (exit 2 from the CLI)', async () => {
  const bad = (allow) => checkPermissions(CLEAN, allow).failures.join('\n');
  assert.match(bad({ permissions: [{ name: 'android.permission.CAMERA' }, { name: 'android.permission.VIBRATE', reason: 'timer' }] }), /permissions\[0\]: missing "reason"/);
  assert.match(bad({ permissions: [{ name: 'android.permission.CAMERA', reason: '  ' }] }), /"reason" is empty/);
  assert.match(bad({ permissions: [], extra: 1 }), /unknown field "extra"/);
  assert.match(bad({ permissions: [], application: { debuggable: { reason: 'x' } } }), /unknown setting "debuggable"/);
  assert.match(bad({ permissions: [{ name: 'a', reason: 'x' }, { name: 'a', reason: 'y' }] }), /listed twice/);
  const t = tree({ 'a.json': { permissions: [{ name: 'android.permission.CAMERA' }] } });
  try {
    const c = capture();
    assert.equal(await run(['--manifest', join(FIX, 'android', 'clean.xml'), '--allow', t.path('a.json')], c.out), 2);
    assert.equal(await run(['--manifest', join(FIX, 'android', 'clean.xml')], capture().out), 2, '--allow is required');
  } finally { t.cleanup(); }
});

test('usesCleartextTraffic="true" and allowBackup (true, or not set) are flagged unless allowlisted', () => {
  const clear = CLEAN.replace('android:usesCleartextTraffic="false"', 'android:usesCleartextTraffic="true"');
  assert.match(checkPermissions(clear, ALLOW).failures.join('\n'), /usesCleartextTraffic="true" lets the app send unencrypted HTTP/);
  const backup = CLEAN.replace('android:allowBackup="false"', 'android:allowBackup="true"');
  assert.match(checkPermissions(backup, ALLOW).failures.join('\n'), /allowBackup="true" lets app data be copied off the device/);
  const unset = CLEAN.replace(' android:allowBackup="false"', '');
  assert.match(checkPermissions(unset, ALLOW).failures.join('\n'), /allowBackup is not set, and Android treats that as "true"/);
  const excused = { ...ALLOW, application: { allowBackup: { reason: 'Recipes restore to a new phone; nothing sensitive is stored' }, usesCleartextTraffic: { reason: 'fixture' } } };
  assert.deepEqual(checkPermissions(clear.replace('android:allowBackup="false"', 'android:allowBackup="true"'), excused).failures, []);
});

test('an allowed permission that is no longer requested is a note, not a failure', () => {
  const r = checkPermissions(CLEAN, { permissions: [...ALLOW.permissions, { name: 'android.permission.RECORD_AUDIO', reason: 'old feature' }] });
  assert.equal(r.ok, true);
  assert.match(r.notes.join('\n'), /RECORD_AUDIO is allowed but not requested/);
});
