// SPDX-License-Identifier: MIT
// The built site against static-site-guardrails: check-dist, then every page at 360 and 1280 px with
// zero third-party requests, zero cookies, zero axe (WCAG 2 A/AA) violations and zero console errors.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import config from '../guardrails.config.mjs';
import { FETCH_COMMAND } from '../scripts/guardrails.mjs';
import { ROOT } from './helpers.mjs';

const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^GIT_/i.test(k)));
const runScript = (extra = {}) => spawnSync(process.execPath, [join(ROOT, 'scripts', 'guardrails.mjs')], { cwd: ROOT, env: { ...env, ...extra }, encoding: 'utf8' });

test('the guardrails cover every page at 360 and 1280 px, with no third-party origins allowed', () => {
  assert.deepEqual(config.widths, [360, 1280]);
  assert.deepEqual(config.allow, []);
  assert.deepEqual(config.pages, ['/', '/about/', '/services/', '/privacy/', '/contact/', '/404.html']);
});

test('the built site passes check-dist and every browser check (third-party requests, cookies, axe, console errors)', { timeout: 300_000 }, () => {
  const r = runScript();
  const out = `${r.stdout}${r.stderr}`;
  assert.equal(r.status, 0, out);
  assert.match(out, /check-dist: \d+ file\(s\) scanned, 0 problem\(s\)/);
  assert.match(out, new RegExp(`${config.pages.length * config.widths.length} passed`));
  assert.match(out, /guardrails: GREEN/);
});

test('copied out without static-site-guardrails, it fails and says how to fetch it (never skips)', () => {
  const empty = mkdtempSync(join(tmpdir(), 'no-guardrails-'));
  try {
    const r = runScript({ GUARDRAILS_DIR: join(empty, 'static-site-guardrails') });
    assert.equal(r.status, 1);
    assert.ok(r.stdout.includes(FETCH_COMMAND), r.stdout);
    assert.doesNotMatch(r.stdout, /GREEN|skip/i);
  } finally {
    rmSync(empty, { recursive: true, force: true });
  }
});
