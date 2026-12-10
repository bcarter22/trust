// SPDX-License-Identifier: MIT
// Shared helpers for the ai-handoff-kit tools. Node built-ins only.

import { spawn, spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

/** True when the module with this import.meta.url is the script node was started with. */
export const isMain = (metaUrl) => Boolean(process.argv[1]) && metaUrl === pathToFileURL(process.argv[1]).href;

/**
 * The environment without git's per-repository variables (GIT_DIR, GIT_INDEX_FILE, GIT_WORK_TREE,
 * ...). Git sets these while a hook runs. A test command that creates its own temporary repo would
 * otherwise act on the real one, so every command these tools start gets this environment.
 */
export function envWithoutGit(env = process.env) {
  return Object.fromEntries(Object.entries(env).filter(([k]) => !/^GIT_/i.test(k)));
}

/** Kill a process and everything it started. */
function killTree(child) {
  if (process.platform === 'win32') {
    spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
  } else {
    try {
      process.kill(-child.pid, 'SIGKILL'); // the whole process group (spawned detached)
    } catch {
      child.kill('SIGKILL');
    }
  }
}

/**
 * Run a shell command. Resolves to { code, timedOut, ms, output }.
 * output is stdout and stderr together (the last ~64 KB). With timeoutMs, the command and all its
 * children are killed when time runs out.
 */
export function runCommand(cmd, { cwd, timeoutMs, env = envWithoutGit(), echo = false } = {}) {
  return new Promise((resolve) => {
    const started = Date.now();
    const child = spawn(cmd, {
      cwd,
      env,
      shell: true,
      windowsHide: true,
      detached: process.platform !== 'win32',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let output = '';
    const take = (chunk) => {
      const text = chunk.toString();
      if (echo) process.stdout.write(text);
      output = (output + text).slice(-65536);
    };
    child.stdout.on('data', take);
    child.stderr.on('data', take);
    let timedOut = false;
    const timer = timeoutMs
      ? setTimeout(() => {
          timedOut = true;
          killTree(child);
        }, timeoutMs)
      : null;
    child.on('error', (e) => {
      output += String(e.message);
    });
    child.on('close', (code) => {
      if (timer) clearTimeout(timer);
      resolve({ code: timedOut ? null : code, timedOut, ms: Date.now() - started, output });
    });
  });
}

/** Run git synchronously in cwd. Returns { status, stdout, stderr }. Never uses a shell. */
export function git(cwd, args, extra = {}) {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8', ...extra });
  return { status: r.status, stdout: r.stdout || '', stderr: r.stderr || '', error: r.error };
}
