// SPDX-License-Identifier: FSL-1.1-MIT
// Offline licence verification (license-verify/src/verify.ts), run as published. No network, no private key.
//
// The positive case uses the PUBLIC THROWAWAY TEST KEY that Sentry Sam publishes for exactly this
// purpose, and one licence key signed with it. Its private half is a published test value that is
// never used in production; it is NOT in this repository and is not needed here: checking a
// signature needs only the public key. The production public key (license-verify/public-key.txt) must
// reject that test key.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

let lic = null;
try {
  lic = {
    ...(await import('../license-verify/src/verify.ts')),
    ...(await import('../license-verify/src/public-key-file.ts')),
    ...(await import('../license-verify/src/format.ts')),
    ...(await import('../license-verify/src/plans.ts')),
  };
} catch (err) {
  if (!/@noble\/ed25519/.test(String(err?.message))) throw err;
}
const skip = lic ? false : '@noble/ed25519 is not installed (run npm ci in sentry-sam/)';

/** Public half of the published throwaway TEST key (never used in production). */
const TEST_PUBLIC_KEY = '312dc7e4b5589c6c8ab3a258973918cc0f7233139888b0a2a284b26a9ea9c7dc';
/** A "home" licence key (issued 2026-12-17, updates until 2029-12-17) signed with that test key. */
const TEST_KEY = 'SAM1-20002-MA4AP-60005-YB0SS-AK260-KHKVY-AP6X7-07XJN-E2T4Z-J2K8R-Q58ZZ-E6238-Z5M4Z-M48XE-3Q2QZ-CSG59-MGHHY-1VX9G-448H4-5PHPG-ADG9B-DE380-5WV04-B2DSF-AQXBT-3RT7';
const NOW = Date.UTC(2027, 0, 15);
const DAY = 24 * 60 * 60 * 1000;

describe('offline licence verification', { skip }, () => {
  const prod = () => lic.publicKeyFromFile(readFileSync(new URL('../license-verify/public-key.txt', import.meta.url), 'utf8'));

  it('the production public key is a real 32-byte Ed25519 key, not the placeholder or the test key', () => {
    const pk = prod();
    assert.equal(lic.isRealPublicKey(pk), true);
    assert.equal(lic.parsePublicKey(pk)?.length, 32);
    assert.notEqual(pk.toLowerCase(), TEST_PUBLIC_KEY);
  });

  it('a key signed with the matching private key verifies, on this computer', async () => {
    const s = await lic.verify(TEST_KEY, TEST_PUBLIC_KEY, NOW, '2026-12-10');
    assert.equal(s.state, 'licensed');
    assert.equal(s.plan, 'home');
    assert.equal(s.extras, true);
  });

  it('the production public key rejects a key signed with the test key', async () => {
    const s = await lic.verify(TEST_KEY, prod(), NOW, '2026-12-10');
    assert.equal(s.state, 'invalid');
    assert.equal(s.reason, 'bad_signature');
    assert.equal(s.extras, false);
  });

  it('changing any part of the payload breaks the signature (or the check characters)', async () => {
    const parsed = lic.parseKey(TEST_KEY);
    assert.equal(parsed.ok, true);
    for (let i = 0; i < parsed.payloadBytes.length; i++) {
      const p = parsed.payloadBytes.slice();
      p[i] ^= 1;
      const forged = lic.formatKey(p, parsed.signature);
      const s = await lic.verify(forged, TEST_PUBLIC_KEY, NOW, '2026-12-10');
      assert.notEqual(s.state, 'licensed', `payload byte ${i}`);
    }
  });

  it('a mistyped key is a typo, caught before any signature work', async () => {
    const s = await lic.verify(TEST_KEY.slice(0, -1) + (TEST_KEY.endsWith('7') ? '8' : '7'), TEST_PUBLIC_KEY, NOW, '2026-12-10');
    assert.equal(s.reason, 'typo');
  });

  it('a build dated after the updates window turns extras off; the key stays a real key', async () => {
    const s = await lic.verify(TEST_KEY, TEST_PUBLIC_KEY, NOW, '2030-01-01');
    assert.equal(s.state, 'updates_ended');
    assert.equal(s.extras, false);
  });

  it('no key: 14-day trial from the recorded start, never longer; no recorded start means no trial', async () => {
    assert.equal(lic.TRIAL_DAYS, 14);
    assert.equal((await lic.verify('', prod(), NOW, '2026-12-10', NOW - 13 * DAY)).state, 'trial');
    assert.equal((await lic.verify('', prod(), NOW, '2026-12-10', NOW - 14 * DAY)).state, 'expired');
    assert.equal((await lic.verify('', prod(), NOW, '2026-12-10', undefined)).extras, false);
    // Clock moved back more than 2 days before the start: no trial.
    assert.equal((await lic.verify('', prod(), NOW - 5 * DAY, '2026-12-10', NOW)).reason, 'trial_clock');
  });

  it('verify() makes no network request', async () => {
    const saved = globalThis.fetch;
    globalThis.fetch = () => {
      throw new Error('network used');
    };
    try {
      await lic.verify(TEST_KEY, TEST_PUBLIC_KEY, NOW, '2026-12-10');
      await lic.verify(TEST_KEY, prod(), NOW, '2026-12-10');
    } finally {
      globalThis.fetch = saved;
    }
  });
});
