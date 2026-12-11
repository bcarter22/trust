#!/usr/bin/env node
// SPDX-License-Identifier: MIT
// Build the walk-in depot and hold it to my own static-site-guardrails:
//   1. node tools/build-site.mjs            -> site/dist
//   2. check-dist on site/dist               (no source files, nothing over 300 KB)
//   3. the guardrails browser spec           (every view at 360 and 1280 px: zero third-party
//                                             requests, cookies, axe violations, console errors)
//
//   node tools/site-check.mjs                 build + all checks (the gate and pages.yml run this)
//   node tools/site-check.mjs --install       first: npm ci + Chromium for the guardrails project (CI)
//   node tools/site-check.mjs --live <url>    browser checks against a deployed copy (no build)

import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { REPO_ROOT, isMain } from './lib.mjs';
import { writeSite } from './build-site.mjs';

export const GUARDRAILS = join(REPO_ROOT, 'projects', 'static-site-guardrails');
const isWin = process.platform === 'win32';
const envWithoutGit = () => Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^GIT_/i.test(k)));

function run(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { cwd: REPO_ROOT, stdio: 'inherit', env: envWithoutGit(), ...opts });
  if (r.error) console.log(`site-check: could not start ${cmd}: ${r.error.code || r.error.message}`);
  return r.status === 0;
}

export function siteCheck(argv = process.argv.slice(2)) {
  if (argv.includes('--install')) {
    if (!run('npm', ['ci', '--ignore-scripts', '--no-audit', '--no-fund'], { cwd: GUARDRAILS, shell: isWin })) return 1;
    if (!run('npx', ['playwright', 'install', '--with-deps', 'chromium'], { cwd: GUARDRAILS, shell: isWin })) return 1;
  }
  const cli = join(GUARDRAILS, 'node_modules', '@playwright', 'test', 'cli.js');
  if (!existsSync(cli)) {
    console.log('site-check: static-site-guardrails is not installed: run npm ci in projects/static-site-guardrails');
    return 1;
  }
  const liveAt = argv.indexOf('--live');
  const env = envWithoutGit();
  let ok = true;
  if (liveAt >= 0) {
    const url = argv[liveAt + 1];
    if (!/^https:\/\/[^\s]+\/$/.test(url || '')) {
      console.log('site-check: --live needs an https:// URL ending in /');
      return 2;
    }
    env.SITE_URL = url;
    console.log(`site-check: browser checks against ${url}`);
  } else {
    const { written, weights, problems } = writeSite();
    for (const p of problems) console.log(`site-check: ${p}`);
    if (problems.length) return 1;
    console.log(`site-check: built ${written.length} files into site/dist`);
    for (const w of Object.values(weights)) console.log(`site-check: ${w.page} weighs ${(w.bytes / 1024).toFixed(1)} KB with its ${w.assets} assets`);
    ok = run(process.execPath, [join(GUARDRAILS, 'bin', 'check-dist.mjs'), '--config', join(REPO_ROOT, 'site', 'guardrails.config.mjs')]) && ok;
  }
  ok = run(process.execPath, [cli, 'test', '--config', join(REPO_ROOT, 'site', 'playwright.config.mjs')], { env }) && ok;
  console.log(ok ? 'site-check: GREEN' : 'site-check: RED');
  return ok ? 0 : 1;
}

if (isMain(import.meta.url)) process.exitCode = siteCheck();
