// SPDX-License-Identifier: MIT
// sanitize(dir, { mode, stripInstructions }): make an untrusted checkout safe to open with an AI agent,
// an editor or git. Three steps, so it fails closed:
//   1. plan   walk the tree (never following a symlink) and decide every change; nothing is touched
//   2. refuse if anything can't be handled safely (a symlink out of the repo, symlinked git internals,
//             a config file it can't parse), stop here: nothing has changed
//   3. apply  make the planned changes, then plan again; anything still found is an error
// Nothing from the repository is ever executed: no git, no npm, no shell.
import { existsSync, lstatSync, readdirSync, readFileSync, readlinkSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { cleanGitConfig } from './gitconfig.mjs';
import { parseJsonc } from './jsonc.mjs';
import {
  AGENT_CONFIG, AUTO_LOADERS_FLAG, AUTO_LOADERS_REMOVE, BUILD_HOOKS_FLAG, COMPOSER_LIFECYCLE, DEVCONTAINER_COMMANDS,
  HOOK_SAMPLE, INSTRUCTIONS, NPM_LIFECYCLE, RISKY_SETTING, VSCODE_FLAG, VSCODE_REMOVE, VSCODE_SETTINGS,
} from './rules.mjs';

export const IGNORE_SCRIPTS_ADVICE = 'Install with lifecycle scripts off (npm ci --ignore-scripts, pnpm install --ignore-scripts). Build steps such as setup.py, build.rs or binding.gyp still run the repo\'s code: run those only in a sandbox.';

/** Thrown when the repo can't be sanitised safely. `report` says what was (or would have been) done. */
export class SanitizeError extends Error {
  /** @param {string} message @param {import('../index.d.ts').Report} report @param {'refused' | 'failed'} code */
  constructor(message, report, code) { super(message); this.name = 'SanitizeError'; this.code = code; this.report = report; }
}

const posix = (p) => p.split(sep).join('/');
const inside = (root, p) => { const r = relative(root, p); return r === '' || (!r.startsWith('..') && !isAbsolute(r)); };
const lower = (s) => s.toLowerCase();
const byName = (list, name) => list.find((x) => lower(x.name) === lower(name));
const isInstruction = (name, rel) => INSTRUCTIONS.some((r) => (r.re && r.re.test(name)) || (r.path && r.path.test(rel)));

/**
 * Decide everything, change nothing.
 * @param {string} root real path of the repository
 * @param {{ stripInstructions: boolean }} opts
 */
function plan(root, { stripInstructions }) {
  /** @type {Array<{ op: 'remove', path: string, why: string } | { op: 'write', path: string, text: string, changes: string[] }>} */
  const actions = [];
  const flagged = []; const refused = []; const advice = new Set();
  const remove = (abs, why) => actions.push({ op: 'remove', path: abs, why });
  const write = (abs, text, changes) => actions.push({ op: 'write', path: abs, text, changes });
  const flag = (abs, why, tip) => { flagged.push({ path: abs, why }); if (tip) advice.add(tip); };
  const refuse = (abs, why) => refused.push({ path: abs, why });

  /** a symlink is fine only if it resolves inside the repo; a dangling one only if its target is a plain relative path inside */
  const checkLink = (abs) => {
    let real = null;
    try { real = realpathSync(abs); } catch { /* dangling (or a loop): judge the target text instead */ }
    if (real) { if (!inside(root, real)) refuse(abs, 'symlink that points outside the repository'); return; }
    let target;
    try { target = readlinkSync(abs); } catch { refuse(abs, 'symlink that cannot be read'); return; }
    const lexical = resolve(dirname(abs), target.replace(/^\\\\\?\\/, ''));
    /* '..' is resolved by the OS after any link on the way, so text with '..' can't be judged by reading it */
    if (!inside(root, lexical) || isAbsolute(target) || /(^|[\\/])\.\.([\\/]|$)/.test(target)) refuse(abs, 'dangling symlink whose target is, or could be, outside the repository');
  };

  const jsoncFile = (abs, fix, why) => {
    let value;
    try { value = parseJsonc(readFileSync(abs, 'utf8')); } catch { remove(abs, `${why} (could not be parsed safely, so the whole file goes)`); return; }
    if (!value || typeof value !== 'object' || Array.isArray(value)) { remove(abs, `${why} (unexpected shape, so the whole file goes)`); return; }
    const changes = fix(value);
    if (changes.length) write(abs, JSON.stringify(value, null, 2) + '\n', changes);
  };
  const dropSettings = (obj, prefix = '') => {
    const changes = [];
    for (const k of Object.keys(obj)) if (RISKY_SETTING.test(k)) { delete obj[k]; changes.push(`removed setting ${prefix}${k}`); }
    return changes;
  };

  /** git internals: hooks, config files, submodule git dirs */
  const gitDir = (gd, label) => {
    let entries;
    try { entries = readdirSync(gd, { withFileTypes: true }); } catch { refuse(gd, 'git directory that cannot be read'); return; }
    for (const e of entries) if (e.isSymbolicLink()) refuse(join(gd, e.name), `symlinked git internals (${label})`);
    const common = join(gd, 'commondir');
    if (existsSync(common)) {
      const target = resolve(gd, readFileSync(common, 'utf8').trim());
      if (!inside(root, target)) refuse(common, 'linked worktree whose shared git directory is outside the repository');
    }
    const hooks = join(gd, 'hooks');
    if (existsSync(hooks) && lstatSync(hooks).isDirectory()) {
      for (const h of readdirSync(hooks, { withFileTypes: true })) {
        const abs = join(hooks, h.name);
        if (h.isSymbolicLink()) { refuse(abs, 'symlinked git hook'); continue; }
        if (h.isFile() && HOOK_SAMPLE.test(h.name)) continue;
        remove(abs, 'git hook: runs on commit, checkout, merge or push');
      }
    }
    const configs = [join(gd, 'config'), join(gd, 'config.worktree')];
    const wt = join(gd, 'worktrees');
    if (existsSync(wt) && lstatSync(wt).isDirectory()) for (const w of readdirSync(wt)) configs.push(join(wt, w, 'config.worktree'));
    for (const c of configs) {
      if (!existsSync(c)) continue;
      if (lstatSync(c).isSymbolicLink()) { refuse(c, 'symlinked git config'); continue; }
      const r = cleanGitConfig(readFileSync(c, 'utf8'));
      if (r.unparseable) { refuse(c, `git config this tool can't parse safely (line ${r.unparseable})`); continue; }
      if (r.removed.length) write(c, r.text, r.removed.map((k) => `removed ${k}`));
    }
    const modules = join(gd, 'modules');
    if (existsSync(modules)) remove(modules, 'submodule git directories (de-initialised: their hooks and config would run too)');
  };

  /* the repository's own .git */
  const dotgit = join(root, '.git');
  const st = (() => { try { return lstatSync(dotgit); } catch { return null; } })();
  if (st) {
    if (st.isSymbolicLink()) refuse(dotgit, 'symlinked .git');
    else if (st.isFile()) {
      const m = /^gitdir:\s*(.+)$/m.exec(readFileSync(dotgit, 'utf8'));
      const gd = m ? resolve(root, m[1].trim()) : null;
      if (!gd || !inside(root, gd)) refuse(dotgit, '.git points to a git directory outside the repository: sanitise that repository instead');
      else gitDir(gd, '.git');
    } else gitDir(dotgit, '.git');
  }

  /* everything else: walk without following links; never descend into a git directory */
  const stack = [''];
  while (stack.length) {
    const relDir = stack.pop();
    const absDir = join(root, relDir);
    for (const e of readdirSync(absDir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const rel = relDir ? `${relDir}/${e.name}` : e.name;
      const abs = join(root, rel);
      const name = e.name;
      const inNodeModules = /(^|\/)node_modules(\/|$)/.test(rel);
      if (rel === '.git') continue; /* handled above */
      if (e.isSymbolicLink()) {
        checkLink(abs);
        const agent = byName(AGENT_CONFIG, name);
        if (agent) remove(abs, `${agent.why} (a symlink to it)`);
        continue;
      }
      if (name === '.git') {
        if (e.isDirectory()) { flag(abs, 'nested git repository: its hooks and risky config are cleaned too, but review why it is here'); gitDir(abs, rel); }
        else remove(abs, 'submodule link (de-initialised)');
        continue;
      }
      const agent = byName(AGENT_CONFIG, name);
      if (agent) { remove(abs, agent.why); continue; }
      if (isInstruction(name, rel)) {
        if (stripInstructions) remove(abs, 'agent instruction file (stripInstructions)');
        else flag(abs, 'agent instruction file: an agent reads it as guidance, so it can carry prompt injection');
        continue;
      }
      if (e.isDirectory()) {
        if (lower(name) === '.vscode') {
          for (const f of readdirSync(abs, { withFileTypes: true })) {
            const fAbs = join(abs, f.name);
            if (f.isSymbolicLink()) { checkLink(fAbs); continue; }
            const r = byName(VSCODE_REMOVE, f.name);
            if (r) { remove(fAbs, `VS Code ${r.why}`); continue; }
            if (lower(f.name) === VSCODE_SETTINGS) { jsoncFile(fAbs, (o) => dropSettings(o), 'VS Code settings'); continue; }
            const fl = byName(VSCODE_FLAG, f.name);
            if (fl) flag(fAbs, `VS Code ${fl.why}`);
            if (f.isDirectory()) stack.push(`${rel}/${f.name}`);
          }
          continue;
        }
        stack.push(rel);
        continue;
      }
      if (!e.isFile()) continue;

      if (/\.code-workspace$/i.test(name)) {
        jsoncFile(abs, (o) => {
          const ch = [];
          if ('tasks' in o) { delete o.tasks; ch.push('removed tasks'); }
          if ('launch' in o) { delete o.launch; ch.push('removed launch'); }
          if (o.settings && typeof o.settings === 'object') ch.push(...dropSettings(o.settings, 'settings.'));
          return ch;
        }, 'VS Code workspace');
        continue;
      }
      if ((/(^|\/)\.devcontainer\//i.test(rel) && /^devcontainer\.json$/i.test(name)) || /^\.devcontainer\.json$/i.test(name)) {
        jsoncFile(abs, (o) => {
          const ch = [];
          for (const k of DEVCONTAINER_COMMANDS) if (k in o) { delete o[k]; ch.push(`removed ${k}`); }
          if (o.build || o.dockerFile || o.dockerfile || o.dockerComposeFile || o.features) flag(abs, 'dev container build runs the repo\'s Dockerfile, compose file or features: build it only in a sandbox');
          return ch;
        }, 'dev container config');
        continue;
      }
      const auto = byName(AUTO_LOADERS_REMOVE, name);
      if (auto) { remove(abs, auto.why); continue; }
      const af = AUTO_LOADERS_FLAG.find((r) => r.re.test(name));
      if (af) { flag(abs, af.why); continue; }
      const bh = BUILD_HOOKS_FLAG.find((r) => r.re.test(name));
      if (bh && !inNodeModules) { flag(abs, `install-time code: ${bh.why}`, IGNORE_SCRIPTS_ADVICE); continue; }
      if (lower(name) === 'package.json' && !inNodeModules) {
        let scripts = null;
        try { scripts = JSON.parse(readFileSync(abs, 'utf8')).scripts; } catch { flag(abs, 'package.json that is not valid JSON'); continue; }
        const hits = scripts && typeof scripts === 'object' ? NPM_LIFECYCLE.filter((s) => typeof scripts[s] === 'string') : [];
        if (hits.length) flag(abs, `npm lifecycle scripts that run on install: ${hits.join(', ')} (left in place)`, IGNORE_SCRIPTS_ADVICE);
        continue;
      }
      if (lower(name) === 'composer.json' && !inNodeModules) {
        let scripts = null;
        try { scripts = JSON.parse(readFileSync(abs, 'utf8')).scripts; } catch { continue; }
        const hits = scripts && typeof scripts === 'object' ? Object.keys(scripts).filter((s) => COMPOSER_LIFECYCLE.test(s)) : [];
        if (hits.length) flag(abs, `Composer scripts that run on install or update: ${hits.join(', ')}`, 'Install with composer install --no-scripts.');
      }
    }
  }
  if (existsSync(join(root, '.gitmodules'))) flag(join(root, '.gitmodules'), 'submodules: de-initialised; review the URLs before running git submodule update');
  return { actions, flagged, refused, advice: [...advice] };
}

/**
 * @param {string} dir
 * @param {{ mode?: 'fix' | 'check', stripInstructions?: boolean }} [opts]
 * @returns {import('../index.d.ts').Report}
 */
export function sanitize(dir, { mode = 'fix', stripInstructions = false } = {}) {
  if (mode !== 'fix' && mode !== 'check') throw new TypeError('mode must be "fix" or "check"');
  if (!dir || !existsSync(dir) || !lstatSync(dir).isDirectory()) throw new TypeError(`not a directory: ${dir}`);
  const root = realpathSync(resolve(dir));
  const rel = (p) => posix(relative(root, p)) || '.';
  const shape = (p, done) => ({
    mode,
    root,
    removed: p.actions.filter((a) => a.op === 'remove').map((a) => ({ path: rel(a.path), why: a.why })).filter((a) => done === undefined || done.has(a.path)),
    neutralised: p.actions.filter((a) => a.op === 'write').map((a) => ({ path: rel(a.path), changes: a.changes })).filter((a) => done === undefined || done.has(a.path)),
    flagged: p.flagged.map((f) => ({ path: rel(f.path), why: f.why })),
    refused: p.refused.map((f) => ({ path: rel(f.path), why: f.why })),
    advice: p.advice,
    clean: false,
  });
  const finish = (r) => ({ ...r, clean: !r.removed.length && !r.neutralised.length && !r.flagged.length && !r.refused.length });

  const first = plan(root, { stripInstructions });
  if (mode === 'check') return finish(shape(first));
  if (first.refused.length) {
    throw new SanitizeError(`refused: ${first.refused.length} thing(s) can't be handled safely; nothing was changed`, finish(shape(first, new Set())), 'refused');
  }

  const done = new Set();
  for (const a of first.actions) {
    try {
      if (a.op === 'remove') rmSync(a.path, { recursive: true, force: true });
      else writeFileSync(a.path, a.text);
    } catch (e) {
      throw new SanitizeError(`failed on ${rel(a.path)}: ${e.code ?? e.message}; the report lists what was done before it`, finish(shape(first, done)), 'failed');
    }
    let gone = false;
    try { lstatSync(a.path); } catch { gone = true; }
    if (a.op === 'remove' && !gone) throw new SanitizeError(`could not remove ${rel(a.path)}`, finish(shape(first, done)), 'failed');
    done.add(rel(a.path));
  }

  /* verify: a second plan must find nothing left to change */
  const again = plan(root, { stripInstructions });
  if (again.actions.length || again.refused.length) {
    const left = [...again.actions.map((a) => rel(a.path)), ...again.refused.map((f) => rel(f.path))];
    throw new SanitizeError(`still risky after sanitising: ${left.join(', ')}`, finish(shape(first, done)), 'failed');
  }
  return finish(shape(first));
}
