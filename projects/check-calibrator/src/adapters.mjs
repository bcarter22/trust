// SPDX-License-Identifier: MIT
// Adapters turn the thing you want to calibrate into a check(candidate) → { pass, detail }.
//   functionCheck  any JS function returning true/false or { pass, detail }
//   shellCheck     a command (a test script, a verify command) run in a fresh temp folder holding the candidate
//   judgeCheck     a grader you supply (for example a call to an AI model) that returns a score or a verdict
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join, normalize, sep } from 'node:path';

/** @param {(candidate: any) => unknown} fn */
export function functionCheck(fn) {
  if (typeof fn !== 'function') throw new TypeError('functionCheck needs a function');
  return async (candidate) => {
    const v = await fn(candidate);
    if (typeof v === 'boolean') return { pass: v };
    if (v && typeof v === 'object' && typeof v.pass === 'boolean') return v;
    throw new TypeError('a check must return true/false or { pass: boolean, detail? }');
  };
}

/**
 * The environment for a checked command, without variables that would change what it does:
 * GIT_* (set by hooks and parent git commands, they point git at the wrong repo) and NODE_TEST_CONTEXT
 * (set inside a node --test run, it makes a child `node --test` report to a parent that isn't listening,
 * so every run looks like a pass).
 */
export function cleanEnv(extra = {}) {
  const env = {};
  for (const [k, v] of Object.entries(process.env)) if (!k.startsWith('GIT_') && k !== 'NODE_TEST_CONTEXT') env[k] = v;
  return { ...env, ...extra };
}

function writeTree(root, tree) {
  for (const [rel, text] of Object.entries(tree)) {
    if (isAbsolute(rel) || normalize(rel).split(sep).includes('..')) throw new Error(`refusing to write outside the temp folder: ${rel}`);
    const p = join(root, rel);
    mkdirSync(dirname(p), { recursive: true });
    writeFileSync(p, text);
  }
}

/**
 * Run a command in a fresh temp folder that holds the candidate. Exit code 0 = pass.
 * @param {{
 *   command: string,
 *   args?: string[],
 *   files?: Record<string, string>,
 *   candidateFile?: string,
 *   env?: Record<string, string>,
 *   shell?: boolean,
 *   keep?: boolean,
 *   timeoutMs?: number,
 * }} opts
 *   files: written first (the test script, fixtures). The candidate is then written on top: a tree
 *   ({ path: text }) as is, or a string to `candidateFile`.
 *   shell: run `command` through the shell (default false: command + args, no shell parsing).
 *   timeoutMs: kill the command after this long and count it as a FAIL, the way a verify step should treat
 *   a hang. Without it, a hang becomes a calibrator timeout (reported as flaky).
 */
export function shellCheck({ command, args = [], files = {}, candidateFile, env = {}, shell = false, keep = false, timeoutMs }) {
  if (typeof command !== 'string' || !command) throw new TypeError('shellCheck needs a command');
  return (candidate, { signal } = {}) => new Promise((resolve, reject) => {
    const dir = mkdtempSync(join(tmpdir(), 'calib-'));
    const done = (v, err) => { if (!keep) rmSync(dir, { recursive: true, force: true }); if (err) reject(err); else resolve(v); };
    try {
      writeTree(dir, files);
      if (typeof candidate === 'string') {
        if (!candidateFile) throw new TypeError('a string candidate needs shellCheck({ candidateFile })');
        writeTree(dir, { [candidateFile]: candidate });
      } else if (candidate && typeof candidate === 'object') writeTree(dir, candidate);
      else throw new TypeError('a shell candidate is a string (with candidateFile) or a { path: text } tree');
    } catch (e) { done(null, e); return; }
    const child = spawn(command, args, { cwd: dir, env: cleanEnv(env), shell, windowsHide: true });
    let out = '';
    const keepTail = (b) => { out = (out + b).slice(-2000); };
    child.stdout.on('data', keepTail);
    child.stderr.on('data', keepTail);
    const stop = () => { child.kill('SIGKILL'); };
    signal?.addEventListener('abort', stop, { once: true });
    let killed = false;
    const limit = timeoutMs ? setTimeout(() => { killed = true; stop(); }, timeoutMs) : null;
    child.on('error', (e) => { clearTimeout(limit); signal?.removeEventListener('abort', stop); done(null, e); });
    child.on('close', (code) => {
      clearTimeout(limit);
      signal?.removeEventListener('abort', stop);
      if (killed) { done({ pass: false, detail: `killed after ${timeoutMs} ms (counted as a fail)` }); return; }
      const tail = out.trim().split('\n').slice(-3).join(' | ');
      done({ pass: code === 0, detail: `exit ${code}${tail ? `: ${tail}` : ''}` });
    });
  });
}

/**
 * Wrap a grader, such as an AI model asked "does this answer meet the rubric?". You supply `judge`;
 * this package never calls any AI service itself.
 * @param {{
 *   judge: (candidate: any, ctx: { rubric?: string, signal?: AbortSignal }) => unknown,
 *   rubric?: string,
 *   threshold?: number,
 * }} opts
 *   judge returns a score from 0 to 1, a boolean, or { pass } / { score, reason }.
 *   threshold: the lowest passing score (default 0.5).
 */
export function judgeCheck({ judge, rubric, threshold = 0.5 }) {
  if (typeof judge !== 'function') throw new TypeError('judgeCheck needs a judge function');
  if (!(threshold >= 0 && threshold <= 1)) throw new TypeError('threshold must be between 0 and 1');
  return async (candidate, { signal } = {}) => {
    const v = await judge(candidate, { rubric, signal });
    if (typeof v === 'boolean') return { pass: v };
    if (typeof v === 'number') return { pass: v >= threshold, detail: `score ${v}` };
    if (v && typeof v === 'object') {
      if (typeof v.pass === 'boolean') return { pass: v.pass, ...(v.reason ? { detail: String(v.reason) } : {}) };
      if (typeof v.score === 'number') return { pass: v.score >= threshold, detail: `score ${v.score}${v.reason ? `: ${v.reason}` : ''}` };
    }
    throw new TypeError('a judge must return a score (0 to 1), a boolean, { pass } or { score }');
  };
}
