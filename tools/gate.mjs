#!/usr/bin/env node
// SPDX-License-Identifier: MIT
// The one gate for this repo:  node tools/gate.mjs
//   1. tools tests (node:test, tools/test/*.test.mjs)
//   2. each projects/<name> "test" script, if its package.json has one (a project with a
//      package-lock.json but no node_modules fails: run npm ci in it first)
//   3. check-spdx
//   4. check-structure
//   5. check-forbidden (skipped with a warning in CI when no denylist exists)
//   6. depot --check (items, cards and README blocks are current)
//   7. site guardrails: build the walk-in site and hold it to static-site-guardrails
//      (tools/site-check.mjs: check-dist + the browser checks at 360 and 1280 px)
//   8. gitleaks dir --redact over the working tree, and gitleaks git --staged --redact
// Every step runs; any failure gives a non-zero exit.
//   node tools/gate.mjs --only=tests   runs step 1 only (used by npm test)

import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { REPO_ROOT, isMain, projectNames } from './lib.mjs';

const node = process.execPath;
const isWin = process.platform === 'win32';

/**
 * The environment without git's per-repository variables (GIT_DIR, GIT_INDEX_FILE, GIT_WORK_TREE,
 * ...). Git sets these while a hook runs; a test that creates its own temporary repo would
 * otherwise act on THIS repo instead. Test steps always run with this environment.
 */
export function envWithoutGit(env = process.env) {
  return Object.fromEntries(Object.entries(env).filter(([k]) => !/^GIT_/i.test(k)));
}

function run(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { cwd: REPO_ROOT, stdio: 'inherit', ...opts });
  if (r.error) {
    console.log(`gate: could not start ${cmd}: ${r.error.code || r.error.message}`);
    return false;
  }
  return r.status === 0;
}

export function testFiles(root = REPO_ROOT) {
  const dir = join(root, 'tools', 'test');
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.endsWith('.test.mjs'))
    .sort()
    .map((f) => join('tools', 'test', f));
}

export function steps(root = REPO_ROOT) {
  const list = [];
  list.push({
    name: 'tools tests',
    run: () => {
      const files = testFiles(root);
      if (!files.length) {
        console.log('gate: no tools tests found');
        return false;
      }
      return run(node, ['--test', ...files], { env: envWithoutGit() });
    },
  });
  for (const name of projectNames(root)) {
    const pkg = join(root, 'projects', name, 'package.json');
    if (!existsSync(pkg)) continue;
    let scripts = {};
    try {
      scripts = JSON.parse(readFileSync(pkg, 'utf8')).scripts || {};
    } catch {
      list.push({ name: `projects/${name} tests`, run: () => (console.log(`gate: projects/${name}/package.json does not parse`), false) });
      continue;
    }
    if (existsSync(join(root, 'projects', name, 'package-lock.json')) && !existsSync(join(root, 'projects', name, 'node_modules'))) {
      // Never skip a project's tests just because its dependencies aren't installed.
      list.push({
        name: `projects/${name} tests`,
        run: () => (console.log(`gate: projects/${name} has a package-lock.json but no node_modules: run npm ci in projects/${name}`), false),
      });
      continue;
    }
    if (!scripts.test) continue;
    list.push({
      name: `projects/${name} tests`,
      run: () => run('npm', ['test'], { cwd: join(root, 'projects', name), shell: isWin, env: envWithoutGit() }),
    });
  }
  list.push({ name: 'check-spdx', run: () => run(node, ['tools/check-spdx.mjs']) });
  list.push({ name: 'check-structure', run: () => run(node, ['tools/check-structure.mjs']) });
  list.push({ name: 'check-forbidden', run: () => run(node, ['tools/check-forbidden.mjs']) });
  list.push({ name: 'depot --check', run: () => run(node, ['tools/depot.mjs', '--check']) });
  list.push({ name: 'site guardrails', run: () => run(node, ['tools/site-check.mjs'], { env: envWithoutGit() }) });
  list.push({
    name: 'gitleaks dir (working tree)',
    run: () => run('gitleaks', ['dir', '--redact', '--no-banner', '--config', '.gitleaks.toml', '.']),
  });
  list.push({
    name: 'gitleaks git --staged',
    run: () => run('gitleaks', ['git', '--staged', '--redact', '--no-banner', '--config', '.gitleaks.toml', '.']),
  });
  return list;
}

export function runGate({ only } = {}) {
  let list = steps();
  if (only === 'tests') list = list.filter((s) => s.name === 'tools tests');
  const results = [];
  for (const s of list) {
    console.log(`\n=== gate: ${s.name}`);
    results.push({ name: s.name, ok: Boolean(s.run()) });
  }
  console.log('\n=== gate summary');
  for (const r of results) console.log(`  ${r.ok ? 'PASS' : 'FAIL'}  ${r.name}`);
  const failed = results.filter((r) => !r.ok).length;
  console.log(failed ? `gate: RED (${failed} step(s) failed)` : 'gate: GREEN');
  return failed ? 1 : 0;
}

if (isMain(import.meta.url)) {
  const only = process.argv.find((a) => a.startsWith('--only='))?.slice('--only='.length);
  process.exitCode = runGate({ only });
}
