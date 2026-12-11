#!/usr/bin/env node
// SPDX-License-Identifier: MIT
// Hold the connect page to static-site-guardrails:
//   1. build dist-guardrails/: connect.html generated from example/profile.json, plus the raw template
//   2. check-dist: no source files, nothing over 300 KB
//   3. both pages at 360 and 1280 px: zero third-party requests, cookies, axe violations, console errors
// Inside the trust repo the guardrails project sits next to this one. Copied out on its own, this
// script says how to fetch it and FAILS; it never skips quietly. Set GUARDRAILS_DIR to use another copy.
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderConnectHtml, TEMPLATE_PATH } from '../src/connect.mjs';
import { validateProfile } from '../src/profile.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
export const FETCH_COMMAND = 'npx degit bcarter22/trust/projects/static-site-guardrails ../static-site-guardrails';
export const OUT = join(ROOT, 'dist-guardrails');

/** Build the two pages the guardrails check. */
export function buildPages() {
  rmSync(OUT, { recursive: true, force: true });
  mkdirSync(OUT, { recursive: true });
  const profile = validateProfile(JSON.parse(readFileSync(join(ROOT, 'example', 'profile.json'), 'utf8')));
  writeFileSync(join(OUT, 'connect.html'), renderConnectHtml(profile));
  copyFileSync(TEMPLATE_PATH, join(OUT, 'connect-template.html'));
}

export function guardrails({ dir = process.env.GUARDRAILS_DIR || join(ROOT, '..', 'static-site-guardrails'), log = console.log } = {}) {
  const g = resolve(dir);
  if (!existsSync(join(g, 'bin', 'check-dist.mjs')) || !existsSync(join(g, 'templates', 'guardrails.spec.mjs'))) {
    log(`guardrails: static-site-guardrails not found at ${g}. Fetch it, then install it:`);
    log(`  ${FETCH_COMMAND}`);
    log('  cd ../static-site-guardrails && npm ci && npx playwright install chromium');
    return 1;
  }
  const cli = join(g, 'node_modules', '@playwright', 'test', 'cli.js');
  if (!existsSync(cli)) {
    log(`guardrails: static-site-guardrails is not installed: run npm ci (and npx playwright install chromium) in ${g}`);
    return 1;
  }
  buildPages();
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^GIT_/i.test(k)));
  env.GUARDRAILS_DIR = g;
  const run = (args) => spawnSync(process.execPath, args, { cwd: ROOT, env, stdio: 'inherit' }).status === 0;
  let ok = run([join(g, 'bin', 'check-dist.mjs'), '--config', join(ROOT, 'guardrails.config.mjs')]);
  ok = run([cli, 'test', '--config', join(ROOT, 'playwright.config.mjs')]) && ok;
  log(ok ? 'guardrails: GREEN' : 'guardrails: RED');
  return ok ? 0 : 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = guardrails();
