#!/usr/bin/env node
// SPDX-License-Identifier: MIT
// The depot: item cards and the README shelves, generated from depot/items/*.json and the repo.
//
//   node tools/depot.mjs            regenerate depot/cards/*.svg, depot/hero.svg and the marked
//                                   blocks of README.md and projects/README.md
//   node tools/depot.mjs --check    regenerate in memory; fail if anything on disk differs, or if
//                                   any projects/* or sentry-sam/ has no item file
//
// Rarity is computed from evidence, never set by hand (see RARITY_RULES). Output is deterministic:
// no timestamps, sorted inputs, sizes counted with LF line endings on every platform.

import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { REPO_ROOT, isBinaryBuffer, isMain, projectNames, toPosix } from './lib.mjs';
import { FIND_CATEGORIES, flagsFor, licenceLabel, loadFinds, loadStats, statsProblems } from './finds.mjs';

// ---------------------------------------------------------------- schema

export const TYPES = ['guide', 'tool', 'library', 'template', 'audit'];
const REQUIRED = { id: 'string', name: 'string', path: 'string', type: 'string', maker: 'string', licence: 'string', pitch: 'string', who: 'string', grab: 'boolean' };
const OPTIONAL = { claims: 'array', flagship: 'boolean', pairs_with: 'array' };
const LIMITS = { name: 40, pitch: 112, who: 160 };

/** Folders that must each have an item: every projects/<name>, plus sentry-sam/ if present. */
export function itemFolders(root = REPO_ROOT) {
  const out = projectNames(root).map((n) => `projects/${n}`);
  if (existsSync(join(root, 'sentry-sam'))) out.push('sentry-sam');
  return out.sort();
}

/** The licence id and maker (copyright holder) stated by a LICENSE file. */
export function readLicense(text) {
  const licence = /FSL-1\.1-MIT/.test(text) ? 'FSL-1.1-MIT' : /^\s*MIT License/.test(text) ? 'MIT' : null;
  const m = /^Copyright (?:\(c\) )?\d{4}(?:-\d{4})? (.+?)\s*$/m.exec(text);
  return { licence, maker: m ? m[1] : null };
}

/** Validate one parsed item. Returns a list of problems (empty = valid). */
export function validateItem(item, { root = REPO_ROOT, file = '' } = {}) {
  const p = [];
  const at = file || `item ${item && item.id}`;
  if (!item || typeof item !== 'object' || Array.isArray(item)) return [`${at}: not a JSON object`];
  for (const k of Object.keys(item)) {
    if (!(k in REQUIRED) && !(k in OPTIONAL)) p.push(`${at}: unknown field "${k}"`);
  }
  for (const [k, t] of Object.entries(REQUIRED)) {
    if (!(k in item)) p.push(`${at}: missing field "${k}"`);
    else if (typeof item[k] !== t) p.push(`${at}: "${k}" must be a ${t}`);
    else if (t === 'string' && !item[k].trim()) p.push(`${at}: "${k}" is empty`);
  }
  for (const [k, t] of Object.entries(OPTIONAL)) {
    if (!(k in item)) continue;
    if (t === 'array' ? !Array.isArray(item[k]) : typeof item[k] !== t) p.push(`${at}: "${k}" must be a${t === 'array' ? 'n array' : ` ${t}`}`);
  }
  if (p.length) return p;
  for (const [k, max] of Object.entries(LIMITS)) if (item[k].length > max) p.push(`${at}: "${k}" is longer than ${max} characters`);
  if (!/^[a-z0-9][a-z0-9-]*$/.test(item.id)) p.push(`${at}: "id" must be lowercase letters, digits and dashes`);
  if (file && basename(file) !== `${item.id}.json`) p.push(`${at}: file name must be ${item.id}.json`);
  if (!TYPES.includes(item.type)) p.push(`${at}: "type" must be one of ${TYPES.join(', ')}`);
  if (item.path.includes('..') || item.path.startsWith('/') || item.path.includes('\\')) p.push(`${at}: "path" must be a plain repo-relative folder`);
  const dir = join(root, item.path);
  if (!existsSync(dir) || !statSync(dir).isDirectory()) {
    p.push(`${at}: path ${item.path} is not a folder in this repo`);
    return p;
  }
  const lic = existsSync(join(dir, 'LICENSE')) ? readLicense(readFileSync(join(dir, 'LICENSE'), 'utf8')) : null;
  if (!lic) p.push(`${at}: ${item.path} has no LICENSE`);
  else {
    if (lic.licence !== item.licence) p.push(`${at}: "licence" is ${item.licence} but ${item.path}/LICENSE says ${lic.licence}`);
    if (lic.maker !== item.maker) p.push(`${at}: "maker" is ${item.maker} but the licensor in ${item.path}/LICENSE is ${lic.maker}`);
  }
  if ('pairs_with' in item) {
    const ids = item.pairs_with;
    if (!ids.length || !ids.every((x) => typeof x === 'string' && /^[a-z0-9][a-z0-9-]*$/.test(x))) p.push(`${at}: "pairs_with" must be a non-empty list of item ids`);
    else if (new Set(ids).size !== ids.length) p.push(`${at}: "pairs_with" names an item twice`);
    else if (ids.includes(item.id)) p.push(`${at}: "pairs_with" cannot name the item itself`);
  }
  for (const [n, c] of (item.claims || []).entries()) {
    const ca = `${at}: claims[${n}]`;
    if (!c || typeof c !== 'object' || Array.isArray(c)) { p.push(`${ca} must be an object`); continue; }
    for (const k of Object.keys(c)) if (k !== 'text' && k !== 'test') p.push(`${ca}: unknown field "${k}"`);
    if (typeof c.text !== 'string' || !c.text.trim()) p.push(`${ca}: "text" must be a non-empty string`);
    if (typeof c.test !== 'string' || !c.test.trim()) { p.push(`${ca}: "test" must be a path`); continue; }
    if (!c.test.startsWith(`${item.path}/`)) p.push(`${ca}: test ${c.test} is not inside ${item.path}/`);
    else if (!existsSync(join(root, c.test)) || !statSync(join(root, c.test)).isFile()) p.push(`${ca}: test file ${c.test} does not exist`);
    else if (!isTestFile(c.test.slice(item.path.length + 1))) p.push(`${ca}: ${c.test} is not a test file`);
  }
  return p;
}

/** Read and validate every depot/items/*.json. Returns { items, problems }. */
// ---------------------------------------------------------------- makers

/** The depot's curator and studio: the footer and the "Who runs the depot" strip credit them. */
export const CURATOR = 'Brandon Carter';
export const STUDIO = 'UpStartWebs L.L.C.';
const MAKER_FIELDS = ['name', 'url', 'tagline', 'rel'];
const REL_TOKENS = ['me', 'author'];

/**
 * Validate depot/makers.json: a list of { name, url, tagline, rel }. URLs are plain https links with
 * no query or fragment (so no tracking parameters), and rel uses only "me" and "author".
 * Returns a list of problems.
 */
export function validateMakers(list, file = 'depot/makers.json') {
  if (!Array.isArray(list) || !list.length) return [`${file}: must be a non-empty list of makers`];
  const p = [];
  const names = new Set();
  list.forEach((m, i) => {
    const at = `${file}: maker ${i + 1}`;
    if (!m || typeof m !== 'object' || Array.isArray(m)) { p.push(`${at}: not an object`); return; }
    for (const k of Object.keys(m)) if (!MAKER_FIELDS.includes(k)) p.push(`${at}: unknown field "${k}"`);
    for (const k of MAKER_FIELDS) if (typeof m[k] !== 'string' || !m[k].trim()) p.push(`${at}: "${k}" must be a non-empty string`);
    if (p.length) return;
    if (names.has(m.name)) p.push(`${at}: "${m.name}" is listed twice`);
    names.add(m.name);
    let u;
    try { u = new URL(m.url); } catch { /* reported below */ }
    if (!u || u.protocol !== 'https:' || u.search || u.hash || u.username || u.password) p.push(`${at}: "url" must be a plain https:// link with no query or fragment`);
    if (m.tagline.length > 80) p.push(`${at}: "tagline" is longer than 80 characters`);
    const rel = m.rel.split(/\s+/);
    if (!rel.every((r) => REL_TOKENS.includes(r)) || new Set(rel).size !== rel.length) p.push(`${at}: "rel" may only use ${REL_TOKENS.join(' and ')}, once each`);
  });
  for (const need of [CURATOR, STUDIO]) if (!p.length && !names.has(need)) p.push(`${file}: must list "${need}" (the depot's footer credits them)`);
  return p;
}

/** depot/makers.json as a Map of name -> { name, url, tagline, rel }, plus problems. */
export function loadMakers(root = REPO_ROOT) {
  const rel = 'depot/makers.json';
  const abs = join(root, rel);
  if (!existsSync(abs)) return { makers: new Map(), problems: [`${rel}: missing`] };
  let list;
  try {
    list = JSON.parse(readFileSync(abs, 'utf8'));
  } catch (e) {
    return { makers: new Map(), problems: [`${rel}: does not parse (${e.message})`] };
  }
  const problems = validateMakers(list, rel);
  return { makers: problems.length ? new Map() : new Map(list.map((m) => [m.name, m])), problems };
}

export function loadItems(root = REPO_ROOT) {
  const dir = join(root, 'depot', 'items');
  const { makers, problems } = loadMakers(root);
  const items = [];
  const files = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.json')).sort() : [];
  for (const f of files) {
    const rel = `depot/items/${f}`;
    let item;
    try {
      item = JSON.parse(readFileSync(join(dir, f), 'utf8'));
    } catch (e) {
      problems.push(`${rel}: does not parse (${e.message})`);
      continue;
    }
    const p = validateItem(item, { root, file: rel });
    if (!p.length && makers.size && !makers.has(item.maker)) p.push(`${rel}: maker "${item.maker}" is not in depot/makers.json`);
    if (p.length) problems.push(...p);
    else items.push(item);
  }
  const ids = new Set(items.map((it) => it.id));
  for (const it of items) for (const id of it.pairs_with || []) if (!ids.has(id)) problems.push(`depot/items/${it.id}.json: pairs_with names "${id}", which is not an item`);
  const seen = new Map();
  for (const it of items) {
    if (seen.has(it.path)) problems.push(`depot/items: ${it.id} and ${seen.get(it.path)} both point at ${it.path}`);
    seen.set(it.path, it.id);
  }
  for (const folder of itemFolders(root)) {
    if (![...seen.keys()].includes(folder)) problems.push(`${folder}: no item file in depot/items/`);
  }
  return { items, problems, makers };
}

// ---------------------------------------------------------------- evidence

const CODE_EXT = /\.(m?js|cjs|ts|tsx|jsx|sh|ps1|py|swift|kt)$/i;
const SKIP_DIRS = new Set(['node_modules', '.git', 'test-results', 'playwright-report', 'coverage', '.vercel']);
const EXACT = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;

/** A path (relative to the item) is a test file: code under test/ or tests/, or named *.test.* / *.spec.*. Templates and fixtures don't count. */
export function isTestFile(rel) {
  const parts = rel.split('/');
  if (!CODE_EXT.test(rel) || parts.includes('templates') || parts.includes('fixtures')) return false;
  return parts.slice(0, -1).some((d) => d === 'test' || d === 'tests') || /\.(test|spec)\.[a-z]+$/i.test(parts.at(-1));
}

/** Files of a folder, repo-relative to it, sorted. Prefers git (tracked + untracked-not-ignored); falls back to a walk. */
export function listFiles(root, relDir) {
  const g = spawnSync('git', ['ls-files', '-co', '--exclude-standard', '--', relDir], { cwd: root, encoding: 'utf8' });
  const top = spawnSync('git', ['rev-parse', '--show-toplevel'], { cwd: root, encoding: 'utf8' });
  const sameRepo = top.status === 0 && toPosix(top.stdout.trim()).toLowerCase() === toPosix(root).replace(/\/$/, '').toLowerCase();
  if (g.status === 0 && sameRepo) {
    return g.stdout.split('\n').filter(Boolean)
      .filter((p) => existsSync(join(root, p)))
      .map((p) => p.slice(relDir.length + 1))
      .sort();
  }
  const out = [];
  const walk = (abs, rel) => {
    for (const name of readdirSync(abs).sort()) {
      if (SKIP_DIRS.has(name)) continue;
      const a = join(abs, name);
      const r = rel ? `${rel}/${name}` : name;
      if (statSync(a).isDirectory()) walk(a, r);
      else out.push(r);
    }
  };
  walk(join(root, relDir), '');
  return out.sort();
}

/** Bytes with CRLF counted as LF, so a Windows checkout and CI agree. */
function lfBytes(buf) {
  if (isBinaryBuffer(buf)) return buf.length;
  let n = buf.length;
  for (let i = 0; i < buf.length - 1; i++) if (buf[i] === 13 && buf[i + 1] === 10) n--;
  return n;
}

/** Count test cases: test(...) / it(...) calls with a string title. */
export function countTestCases(src) {
  return (src.match(/(?:^|[^\w.$])(?:test|it)(?:\.(?:only|skip|todo|concurrent))?\s*\(\s*['"`]/g) || []).length;
}

/** Text of every CI workflow, keyed by file name. */
function workflows(root) {
  const dir = join(root, '.github', 'workflows');
  if (!existsSync(dir)) return {};
  return Object.fromEntries(readdirSync(dir).filter((f) => /\.ya?ml$/.test(f)).sort().map((f) => [f, readFileSync(join(dir, f), 'utf8')]));
}

/** Gather the evidence and stats for one (valid) item. */
export function evidenceFor(root, item) {
  const files = listFiles(root, item.path);
  let bytes = 0;
  let tests = 0;
  let code = false;
  for (const f of files) {
    const buf = readFileSync(join(root, item.path, f));
    bytes += lfBytes(buf);
    if (CODE_EXT.test(f) && !f.split('/').includes('templates')) code = true;
    if (isTestFile(f)) tests += countTestCases(buf.toString('utf8'));
  }

  const pkgPath = join(root, item.path, 'package.json');
  const pkg = existsSync(pkgPath) ? JSON.parse(readFileSync(pkgPath, 'utf8')) : null;
  const deps = pkg ? { ...pkg.dependencies, ...pkg.devDependencies, ...pkg.optionalDependencies } : {};
  const depNames = Object.keys(deps).sort();
  const unpinned = depNames.filter((d) => !EXACT.test(String(deps[d])));
  const hasLock = existsSync(join(root, item.path, 'package-lock.json'));
  const pinned = depNames.length === 0 || (unpinned.length === 0 && hasLock);

  // CI: a workflow names the folder, or (for projects/*) runs the gate, which runs its npm test.
  const wf = workflows(root);
  const esc = item.path.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const names = new RegExp(`(^|[\\s/'"])${esc}(/|[\\s'"]|$)`, 'm');
  let ci = Object.keys(wf).filter((f) => names.test(wf[f]));
  if (!ci.length && item.path.startsWith('projects/') && pkg && pkg.scripts && pkg.scripts.test) {
    ci = Object.keys(wf).filter((f) => /node tools\/gate\.mjs/.test(wf[f]));
  }

  const claims = (item.claims || []).filter((c) => existsSync(join(root, c.test)));
  return {
    code,
    tests,
    ci,
    pinned,
    unpinned,
    hasLock,
    claims: claims.length,
    flagship: item.flagship === true,
    stats: { tests, deps: depNames.length, files: files.length, bytes, licence: item.licence, maker: item.maker },
  };
}

// ---------------------------------------------------------------- rarity

export const RARITIES = ['common', 'uncommon', 'rare', 'epic', 'legendary'];
export const RARITY_LABEL = { common: 'Common', uncommon: 'Uncommon', rare: 'Rare', epic: 'Epic', legendary: 'Legendary' };
export const RARITY_COLOUR = { common: '#c3c7cf', uncommon: '#3cbf4f', rare: '#2f7fe6', epic: '#9a4fe3', legendary: '#f58a1f' };
export const RARITY_RULES = [
  ['common', 'No code (a guide or template).'],
  ['uncommon', 'Code + tests.'],
  ['rare', 'Uncommon + the CI workflow covers it + pinned dependencies, or none.'],
  ['epic', 'Rare + at least one claim whose test file exists.'],
  ['legendary', 'Epic + `flagship: true`.'],
];

/**
 * The highest tier whose evidence is all present. Each tier needs every lower tier's evidence, so
 * an item missing evidence for its tier drops to the tier below.
 */
export function rarityOf(ev) {
  let r = 'common';
  if (!(ev.code && ev.tests > 0)) return r;
  r = 'uncommon';
  if (!(ev.ci && ev.ci.length > 0 && ev.pinned)) return r;
  r = 'rare';
  if (!(ev.claims > 0)) return r;
  r = 'epic';
  if (!ev.flagship) return r;
  return 'legendary';
}

/** One line of plain-English evidence for the README. */
export function evidenceLine(ev) {
  const parts = [];
  parts.push(ev.code ? `code with ${ev.tests} test case${ev.tests === 1 ? '' : 's'}` : 'no code');
  if (ev.code) parts.push(ev.ci.length ? `CI: ${ev.ci.join(', ')}` : 'not covered by CI');
  if (ev.code) parts.push(ev.stats.deps === 0 ? 'no dependencies' : ev.pinned ? `${ev.stats.deps} pinned dependencies + lockfile` : `dependencies not pinned`);
  if (ev.claims) parts.push(`${ev.claims} tested claim${ev.claims === 1 ? '' : 's'}`);
  if (ev.flagship) parts.push('flagship');
  return parts.join(' · ');
}

// ---------------------------------------------------------------- rendering helpers

/** Escape text for XML/HTML content and attributes. */
export function esc(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/** Escape text for a markdown table cell. */
const cell = (s) => esc(s).replace(/\|/g, '\\|');

/** Greedy word wrap to at most maxLines lines of width chars; the last line gets an ellipsis if cut. */
export function wrap(text, width, maxLines) {
  const words = String(text).split(/\s+/).filter(Boolean);
  const lines = [];
  let cur = '';
  for (const w of words) {
    if (!cur) cur = w;
    else if ((cur + ' ' + w).length <= width) cur += ' ' + w;
    else { lines.push(cur); cur = w; }
  }
  if (cur) lines.push(cur);
  if (lines.length > maxLines) {
    const kept = lines.slice(0, maxLines);
    let last = kept[maxLines - 1];
    while (last.length > width - 1) last = last.slice(0, -1);
    kept[maxLines - 1] = last.replace(/[\s,.;:]+$/, '') + '…';
    return kept;
  }
  return lines.map((l) => (l.length > width ? l.slice(0, width - 1) + '…' : l));
}

export function formatBytes(n) {
  return n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`;
}

const FONT = `system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif`;
const INK = '#14161b';

/** Shared CSS: light by default, dark via prefers-color-scheme. */
function style(extra = '') {
  return `<style>
  text { font-family: ${FONT}; }
  .paper { fill: #fffaf0; } .txt { fill: ${INK}; } .mute { fill: #4b5160; } .shadow { fill: ${INK}; }
  .seg-off { fill: #e6e1d4; } .ink { stroke: ${INK}; } .ink-fill { fill: ${INK}; }${extra}
  @media (prefers-color-scheme: dark) {
    .paper { fill: #242a3a; } .txt { fill: #f5f1e8; } .mute { fill: #b8bfce; } .shadow { fill: #3d4660; }
    .seg-off { fill: #3a4256; } .ink { stroke: #05070b; } .ink-fill { fill: #05070b; }
  }
</style>`;
}

function halftone(id, dot = 1.4, gap = 6, opacity = 0.22) {
  return `<pattern id="${id}" width="${gap}" height="${gap}" patternUnits="userSpaceOnUse"><circle cx="${gap / 2}" cy="${gap / 2}" r="${dot}" fill="${INK}" fill-opacity="${opacity}"/></pattern>`;
}

/** A chunky 10-segment bar. */
function segBar(x, y, filled, colour) {
  let s = '';
  for (let i = 0; i < 10; i++) {
    const on = i < filled;
    s += `<rect x="${x + i * 19}" y="${y}" width="16" height="12" rx="2"${on ? ` fill="${colour}"` : ''} class="${on ? '' : 'seg-off '}ink" stroke-width="2"/>`;
  }
  return s;
}

// ---------------------------------------------------------------- card

export const CARD = { width: 420, height: 240 };

/** The SVG card for one item. */
export function renderCard(item, ev) {
  const rarity = rarityOf(ev);
  const colour = RARITY_COLOUR[rarity];
  const label = RARITY_LABEL[rarity].toUpperCase();
  const s = ev.stats;
  const pitch = wrap(item.pitch, 54, 2);
  const name = wrap(item.name, 30, 1)[0];
  const testSegs = Math.min(10, Math.ceil(s.tests / 5));
  const depSegs = Math.min(10, s.deps);
  const stamp = item.grab ? 'FREE TO TAKE' : 'AUDIT ONLY';
  const typeLabel = item.type.toUpperCase();
  const title = `${item.name}: ${RARITY_LABEL[rarity]} ${item.type}`;
  const desc = `${item.pitch} Made by ${item.maker}, ${item.licence} licence. ${s.tests} test cases, ${s.deps} direct dependencies, ${s.files} files, ${formatBytes(s.bytes)}. ${item.grab ? 'Free to take.' : 'Audit only.'}`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${CARD.width}" height="${CARD.height}" viewBox="0 0 ${CARD.width} ${CARD.height}" role="img" aria-labelledby="t d">
<title id="t">${esc(title)}</title>
<desc id="d">${esc(desc)}</desc>
${style()}
<defs>
${halftone('dots')}
<clipPath id="card"><rect x="6" y="6" width="400" height="220" rx="12"/></clipPath>
</defs>
<rect x="14" y="14" width="400" height="220" rx="12" class="shadow"/>
<g clip-path="url(#card)">
  <rect x="6" y="6" width="400" height="220" class="paper"/>
  <rect x="6" y="6" width="400" height="50" fill="${colour}"/>
  <rect x="6" y="6" width="400" height="50" fill="url(#dots)"/>
  <line x1="6" y1="56" x2="406" y2="56" class="ink" stroke-width="4"/>
  <rect x="6" y="212" width="400" height="14" fill="${colour}"/>
  <line x1="6" y1="212" x2="406" y2="212" class="ink" stroke-width="4"/>
</g>
<rect x="6" y="6" width="400" height="220" rx="12" fill="none" class="ink" stroke-width="5"/>
<g transform="rotate(-4 66 31)">
  <rect x="20" y="17" width="${label.length * 11 + 26}" height="28" rx="4" fill="#fffaf0" class="ink" stroke-width="3"/>
  <text x="33" y="37" font-size="16" font-weight="900" letter-spacing="1.5" fill="${INK}">${esc(label)}</text>
</g>
<text x="392" y="38" text-anchor="end" font-size="13" font-weight="800" letter-spacing="2" fill="${INK}">${esc(typeLabel)}</text>
<text x="22" y="86" font-size="22" font-weight="900" class="txt">${esc(name)}</text>
<text x="22" y="106" font-size="12" font-weight="600" class="mute">${esc(`${item.type} · by ${item.maker} · ${item.licence}`)}</text>
${pitch.map((l, i) => `<text x="22" y="${130 + i * 17}" font-size="13" class="txt">${esc(l)}</text>`).join('\n')}
<text x="22" y="178" font-size="11" font-weight="800" letter-spacing="1" class="txt">TESTS</text>
${segBar(74, 168, testSegs, colour)}
<text x="22" y="198" font-size="11" font-weight="800" letter-spacing="1" class="txt">DEPS</text>
${segBar(74, 188, depSegs, '#8a90a0')}
<text x="270" y="178" font-size="12" font-weight="800" class="txt">${s.tests}</text>
<text x="270" y="198" font-size="12" font-weight="800" class="txt">${s.deps}</text>
<g transform="rotate(-6 345 194)">
  <rect x="${345 - (stamp.length * 3.6 + 10)}" y="182" width="${stamp.length * 7.2 + 20}" height="24" rx="3" fill="none" class="ink" stroke-width="2.5"/>
  <text x="345" y="199" text-anchor="middle" font-size="11" font-weight="900" letter-spacing="1" class="txt">${esc(stamp)}</text>
</g>
<text x="392" y="172" text-anchor="end" font-size="11" font-weight="600" class="mute">${esc(`${s.files} files · ${formatBytes(s.bytes)}`)}</text>
</svg>
`;
}

// ---------------------------------------------------------------- hero

/** The banner: warehouse shelves with crates, under a big sign. All shapes, no imported art. */
export function renderHero() {
  const W = 840;
  const H = 260;
  const colours = RARITIES.map((r) => RARITY_COLOUR[r]);
  const crate = (x, y, w, h, c) => `<g>
  <rect x="${x + 4}" y="${y + 4}" width="${w}" height="${h}" class="shadow"/>
  <rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${c}" class="ink" stroke-width="3"/>
  <rect x="${x}" y="${y}" width="${w}" height="${h}" fill="url(#dots)"/>
  <path d="M${x} ${y} L${x + w} ${y + h} M${x + w} ${y} L${x} ${y + h}" class="ink" stroke-width="2" fill="none"/>
  <rect x="${x + 5}" y="${y + 5}" width="${w - 10}" height="${h - 10}" fill="none" class="ink" stroke-width="2"/>
</g>`;
  const shelf = (x0, ci) => {
    let s = '';
    for (const px of [x0, x0 + 190]) s += `<rect x="${px}" y="70" width="12" height="170" class="ink-fill"/>`;
    const planks = [128, 184, 240];
    for (const py of planks) s += `<rect x="${x0 - 6}" y="${py}" width="214" height="10" fill="#b77b3f" class="ink" stroke-width="3"/>`;
    const rows = [[128, [[0, 46], [56, 40], [110, 52]]], [184, [[6, 40], [60, 48], [122, 44]]], [240, [[20, 44], [100, 50]]]];
    let k = ci;
    for (const [py, boxes] of rows) {
      for (const [dx, size] of boxes) {
        s += crate(x0 + 14 + dx, py - size, size, size, colours[k % colours.length]);
        k++;
      }
    }
    return s;
  };
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-labelledby="t d">
<title id="t">The depot</title>
<desc id="d">A comic-style warehouse: two shelving units stacked with crates in the five rarity colours, under a big hanging sign that reads THE DEPOT.</desc>
${style(`
  .wall { fill: #f2e6cf; } .floor { fill: #d9c6a3; } .sign { fill: #ffd23f; }`)}
<style>@media (prefers-color-scheme: dark) { .wall { fill: #1b2030; } .floor { fill: #2b3142; } .sign { fill: #f5b82e; } }</style>
<defs>
${halftone('dots')}
${halftone('wall-dots', 1.6, 9, 0.12)}
</defs>
<rect x="0" y="0" width="${W}" height="${H}" class="wall"/>
<rect x="0" y="0" width="${W}" height="${H}" fill="url(#wall-dots)"/>
<rect x="0" y="244" width="${W}" height="16" class="floor"/>
<line x1="0" y1="244" x2="${W}" y2="244" class="ink" stroke-width="4"/>
${shelf(22, 0)}
${shelf(616, 2)}
<line x1="290" y1="0" x2="300" y2="40" class="ink" stroke-width="4"/>
<line x1="550" y1="0" x2="540" y2="40" class="ink" stroke-width="4"/>
<g transform="rotate(-2 420 100)">
  <rect x="246" y="44" width="348" height="116" rx="10" class="shadow" transform="translate(8 8)"/>
  <rect x="246" y="44" width="348" height="116" rx="10" class="sign ink" stroke-width="5"/>
  <rect x="246" y="44" width="348" height="116" rx="10" fill="url(#dots)"/>
  <rect x="258" y="56" width="324" height="92" rx="6" fill="none" class="ink" stroke-width="3"/>
  <circle cx="300" cy="44" r="6" class="ink-fill"/><circle cx="540" cy="44" r="6" class="ink-fill"/>
  <text x="420" y="106" text-anchor="middle" font-size="46" font-weight="900" letter-spacing="2" fill="#fffaf0" stroke="${INK}" stroke-width="7" stroke-linejoin="round" paint-order="stroke">THE DEPOT</text>
  <text x="420" y="134" text-anchor="middle" font-size="12" font-weight="800" letter-spacing="2" fill="${INK}">AUDITED · TESTED · FREE TO TAKE</text>
</g>
</svg>
`;
}

// ---------------------------------------------------------------- find cards

/** 1234 -> "1,234"; 123456 -> "123k". Plain arithmetic, so every platform agrees. */
export function compact(n) {
  if (n === null || n === undefined) return '?';
  if (n >= 100_000) return `${Math.round(n / 1000)}k`;
  if (n >= 10_000) return `${(n / 1000).toFixed(1)}k`;
  return String(n).replace(/\B(?=(\d{3})+$)/g, ',');
}

const FIND_GRAY = '#8a90a0';

/**
 * A "found in the wild" card: dashed outline, gray tag, never a rarity colour.
 * @param {{ repo: string, url: string, category: string, note: string, pairs_with?: string[], caution?: string, licence_note?: string }} find
 * @param {{ stars: number, contributors: number|null, pushedAt: string, licence: string|null, archived: boolean }} s
 * @param {string} fetchedAt
 */
export function renderFindCard(find, s, fetchedAt) {
  const [owner, name] = find.repo.split('/');
  const flags = flagsFor(s, fetchedAt, find);
  const lic = licenceLabel(s, find);
  const note = wrap(find.note, 54, 2);
  const title = `${find.repo}: found in the wild (${find.category})`;
  const statLine = `by ${owner} · ★ ${compact(s.stars)} · ${compact(s.contributors)} contributors · ${lic === 'none' ? 'no licence' : lic}`;
  const desc = `${find.note} ${s.stars} stars, ${s.contributors ?? 'unknown'} contributors, licence ${lic}, last push ${s.pushedAt} (stats as of ${fetchedAt}).${flags.length ? ` Flags: ${flags.join('; ')}.` : ''}${find.caution ? ` Caution: ${find.caution}.` : ''}${find.pairs_with ? ` Pairs with: ${find.pairs_with.join(', ')}.` : ''} An external project, linked only.`;
  let x = 22;
  const pills = flags.map((fl) => {
    const w = Math.round(fl.length * 6.1 + 16);
    const g = `<rect x="${x}" y="162" width="${w}" height="18" rx="9" fill="none" class="ink" stroke-width="2"/><text x="${x + w / 2}" y="175" text-anchor="middle" font-size="10" font-weight="800" class="txt">${esc(fl)}</text>`;
    x += w + 6;
    return g;
  });
  const lines = [];
  if (find.caution) lines.push(`<text x="22" y="${flags.length ? 198 : 176}" font-size="11" font-weight="700" font-style="italic" class="txt">${esc(wrap(`Caution: ${find.caution}`, 74, 1)[0])}</text>`);
  if (find.pairs_with) lines.push(`<text x="22" y="216" font-size="11" font-weight="600" class="mute">${esc(wrap(`Pairs with my ${find.pairs_with.join(', ')}`, 62, 1)[0])}</text>`);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${CARD.width}" height="${CARD.height}" viewBox="0 0 ${CARD.width} ${CARD.height}" role="img" aria-labelledby="t d">
<title id="t">${esc(title)}</title>
<desc id="d">${esc(desc)}</desc>
${style(`
  .band { fill: #ebe6da; } .tag { fill: ${FIND_GRAY}; }`)}
<style>@media (prefers-color-scheme: dark) { .band { fill: #2f3647; } .tag { fill: #5d6478; } .ink { stroke: #8a90a0; } }</style>
<defs>
${halftone('dots', 1.3, 6, 0.16)}
<clipPath id="card"><rect x="6" y="6" width="400" height="220" rx="12"/></clipPath>
</defs>
<rect x="14" y="14" width="400" height="220" rx="12" class="shadow" fill-opacity="0.35"/>
<g clip-path="url(#card)">
  <rect x="6" y="6" width="400" height="220" class="paper"/>
  <rect x="6" y="6" width="400" height="50" class="band"/>
  <rect x="6" y="6" width="400" height="50" fill="url(#dots)"/>
  <line x1="6" y1="56" x2="406" y2="56" class="ink" stroke-width="3" stroke-dasharray="10 6"/>
</g>
<rect x="6" y="6" width="400" height="220" rx="12" fill="none" class="ink" stroke-width="4" stroke-dasharray="14 8"/>
<g transform="rotate(-3 90 31)">
  <rect x="20" y="17" width="168" height="28" rx="4" class="tag ink" stroke-width="3"/>
  <text x="104" y="36" text-anchor="middle" font-size="13" font-weight="900" letter-spacing="1.5" fill="#fffaf0">FOUND IN THE WILD</text>
</g>
<text x="392" y="38" text-anchor="end" font-size="13" font-weight="800" letter-spacing="2" class="txt">${esc(find.category.toUpperCase())}</text>
<text x="22" y="84" font-size="20" font-weight="900" class="txt">${esc(wrap(name, 32, 1)[0])}</text>
<text x="22" y="103" font-size="11" font-weight="600" class="mute">${esc(wrap(statLine, 66, 1)[0])}</text>
${note.map((l, i) => `<text x="22" y="${126 + i * 17}" font-size="13" class="txt">${esc(l)}</text>`).join('\n')}
${pills.join('\n')}
${lines.join('\n')}
</svg>
`;
}

/** Card path for a find. */
export const findCardPath = (repo) => `depot/finds/cards/${repo.replace('/', '__')}.svg`;

/** Finds with stats, grouped by category in FIND_CATEGORIES order. Returns { groups, fetchedAt, problems }. */
export function findShelf(root, knownIds) {
  const { finds, problems } = loadFinds(root, knownIds);
  const stats = loadStats(root);
  problems.push(...statsProblems(stats, finds));
  if (problems.length) return { groups: [], fetchedAt: null, problems };
  const groups = FIND_CATEGORIES.map((c) => ({
    category: c,
    finds: finds.filter((f) => f.category === c).sort((a, b) => a.repo.toLowerCase().localeCompare(b.repo.toLowerCase(), 'en')).map((f) => ({ ...f, stats: stats.repos[f.repo] })),
  })).filter((g) => g.finds.length);
  return { groups, fetchedAt: stats ? stats.fetchedAt : null, problems };
}

const CATEGORY_LABEL = { workflow: 'Workflow', design: 'Design', content: 'Content', agents: 'Agents', security: 'Security', scraping: 'Scraping', reference: 'Reference' };

/** The README section for finds. */
export function findsBlock(fs) {
  if (!fs.groups.length) return [];
  const L = ['## Found in the wild', ''];
  L.push("Links only. Each project keeps its own licence; nothing here is copied or endorsed beyond my note.");
  L.push('');
  L.push(`These are other people's projects that I use or recommend. Stars, contributors, licence and last push come from the GitHub API (as of ${fs.fetchedAt}) and are refreshed weekly through a pull request. Flags are worked out from those numbers: *no licence* (look, don't copy), *copyleft* (AGPL/GPL), *stale* (no push for 180 days), *archived*, and *thin team* (more than 5,000 stars per contributor).`);
  for (const g of fs.groups) {
    L.push('');
    L.push(`### ${CATEGORY_LABEL[g.category]}`);
    L.push('');
    L.push('<p>');
    for (const f of g.finds) {
      const flags = flagsFor(f.stats, fs.fetchedAt, f);
      const alt = `${f.repo} (found in the wild, ${g.category}): ${f.note}${flags.length ? ` Flags: ${flags.join('; ')}.` : ''}`;
      L.push(`<a href="${esc(f.url)}"><img src="${findCardPath(f.repo)}" width="420" alt="${esc(alt)}"></a>`);
    }
    L.push('</p>');
    L.push('');
    for (const f of g.finds) {
      const flags = flagsFor(f.stats, fs.fetchedAt, f);
      const extra = [...flags, ...(f.caution ? [`caution: ${f.caution}`] : [])];
      L.push(`- [${cell(f.repo)}](${f.url}): ${cell(f.note)}${extra.length ? ` *(${cell(extra.join('; '))})*` : ''}`);
    }
  }
  L.push('');
  return L;
}

// ---------------------------------------------------------------- README blocks

export const MARK_START = '<!-- depot:start -->';
export const MARK_END = '<!-- depot:end -->';

/** Replace what is between the markers; everything outside stays as it is. Throws if the markers are missing or repeated. */
export function replaceBlock(text, block, file = 'README.md') {
  const a = text.split(MARK_START).length - 1;
  const b = text.split(MARK_END).length - 1;
  if (a !== 1 || b !== 1) throw new Error(`${file}: needs exactly one ${MARK_START} and one ${MARK_END} (found ${a} and ${b})`);
  const i = text.indexOf(MARK_START);
  const j = text.indexOf(MARK_END);
  if (j < i) throw new Error(`${file}: ${MARK_END} comes before ${MARK_START}`);
  return text.slice(0, i + MARK_START.length) + '\n' + block.trim() + '\n' + text.slice(j);
}

const RARITY_SWATCH = { common: '⬜', uncommon: '🟩', rare: '🟦', epic: '🟪', legendary: '🟧' };
const REPO = 'bcarter22/trust';
/** Where the walk-in site is deployed: GitHub Pages, on a custom domain (https://bcarter22.github.io/trust/ redirects here). */
export const SITE_URL = 'https://depot.brandoncarter.dev/';

/** Items with their evidence, highest rarity first, then by name. */
export function shelf(root, items) {
  return items
    .map((item) => {
      const ev = evidenceFor(root, item);
      return { item, ev, rarity: rarityOf(ev) };
    })
    .sort((x, y) => RARITIES.indexOf(y.rarity) - RARITIES.indexOf(x.rarity) || x.item.name.localeCompare(y.item.name, 'en') || x.item.id.localeCompare(y.item.id, 'en'));
}

const altFor = (e) => `${e.item.name}, ${RARITY_LABEL[e.rarity]}: ${e.item.pitch}`;

/** The generated part of the root README. */
export function rootBlock(entries, finds = { groups: [] }, makers = new Map()) {
  const L = [];
  L.push(`<p align="center"><strong><a href="${SITE_URL}">🚪 Walk in: browse the depot</a></strong></p>`);
  L.push('');
  L.push('<p align="center"><img src="depot/hero.svg" width="840" alt="The depot: a comic-style warehouse with shelves of crates under a big sign that reads THE DEPOT"></p>');
  L.push('');
  L.push("**A personally curated warehouse of things I've built. Every item is audited, tested where there's code, and free to take under its own licence.**");
  L.push('');
  L.push('## Grab an item');
  L.push('');
  L.push('Copy one item into a folder of its own, without the rest of the repo or its history:');
  L.push('');
  L.push('```sh');
  L.push(`npx degit ${REPO}/projects/<name> <name>`);
  L.push('```');
  L.push('');
  L.push('[degit](https://github.com/Rich-Harris/degit) is a third-party tool, not part of this repo; `npx` downloads and runs it from npm.');
  L.push('');
  L.push("No npm? Git's sparse checkout fetches only the folder you ask for:");
  L.push('');
  L.push('```sh');
  L.push(`git clone --depth 1 --filter=blob:none --sparse https://github.com/${REPO}.git`);
  L.push('cd trust');
  L.push('git sparse-checkout set projects/<name>');
  L.push('```');
  L.push('');
  L.push('Last resort: **Code → Download ZIP** on GitHub gives you the whole repo; keep the folder you want.');
  L.push('');
  L.push('Items marked **audit only** are here to be read and checked, not taken. Their README says how to verify them.');
  L.push('');
  L.push('## Rarity');
  L.push('');
  L.push('Rarity is computed from evidence by `tools/depot.mjs`, never set by hand. An item missing the evidence for its tier drops to the tier below.');
  L.push('');
  L.push('| Rarity | Rule |');
  L.push('|---|---|');
  for (const [r, rule] of RARITY_RULES) L.push(`| ${RARITY_SWATCH[r]} ${RARITY_LABEL[r]} | ${rule} |`);
  L.push('');
  L.push('## The shelves');
  L.push('');
  L.push('<p>');
  for (const e of entries) {
    L.push(`<a href="${esc(e.item.path)}/"><img src="depot/cards/${esc(e.item.id)}.svg" width="420" alt="${esc(altFor(e))}"></a>`);
  }
  L.push('</p>');
  L.push('');
  L.push('| Item | Rarity | Maker | Evidence | Get it |');
  L.push('|---|---|---|---|---|');
  for (const e of entries) {
    const get = e.item.grab ? `\`npx degit ${REPO}/${e.item.path} ${e.item.id}\`` : 'Audit only';
    const m = makers.get(e.item.maker);
    const maker = m ? `[${cell(m.name)}](${m.url})` : cell(e.item.maker);
    L.push(`| [${cell(e.item.name)}](${e.item.path}/) | ${RARITY_SWATCH[e.rarity]} ${RARITY_LABEL[e.rarity]} | ${maker} | ${cell(evidenceLine(e.ev))} | ${get} |`);
  }
  const withClaims = entries.filter((e) => (e.item.claims || []).length);
  if (withClaims.length) {
    L.push('');
    L.push('**Claims, and the tests that prove them**');
    for (const e of withClaims) {
      L.push('');
      L.push(`${cell(e.item.name)}:`);
      for (const c of e.item.claims) L.push(`- ${cell(c.text)} ([test](${c.test}))`);
    }
  }
  L.push('');
  L.push(...findsBlock(finds));
  L.push('## Why trust it');
  L.push('');
  L.push('Every item passes the same gate before it can be committed or pushed, and again in CI on every push (`node tools/gate.mjs`):');
  L.push('');
  L.push("1. **Tests.** Each item's own tests, plus the tests for the repo's tools.");
  L.push("2. **Licence headers.** Every source file carries an SPDX licence line that matches the item's `LICENSE`.");
  L.push('3. **Secrets scan.** [gitleaks](https://github.com/gitleaks/gitleaks) scans the files and the staged changes.');
  L.push('4. **Export manifest.** Each item lists its files with sizes and SHA-256 hashes, so you can check nothing was slipped in.');
  L.push('5. **Forbidden terms.** A private list of client names and personal details, kept outside the repo, must not appear anywhere.');
  L.push('6. **The depot is current.** `node tools/depot.mjs --check` fails if a card, its rarity or this page is out of date.');
  L.push('');
  L.push('Details are under [Technical: the gate](#technical-the-gate).');
  L.push('');
  L.push("## What you won't find here");
  L.push('');
  L.push("- **Client work.** Nothing I've built for a client or an employer, and no client names.");
  L.push('- **Secrets.** No keys, tokens, passwords or credentials. The gate is there to keep it that way.');
  L.push('- **User data.** No personal data, messages, logs or databases from real people.');
  L.push('- **Product cores.** The parts that make a product a product (detection rules, prompts, pricing, core engines) stay private. What you will find is the code that handles your data and the checks that prove the privacy claims.');
  L.push('');
  L.push('## Contact');
  L.push('');
  L.push("Email **hello@brandoncarter.dev**. To report a security problem, see [SECURITY.md](SECURITY.md) and please don't open a public issue.");
  const curator = makers.get(CURATOR);
  const studio = makers.get(STUDIO);
  if (curator && studio) {
    L.push('');
    L.push(`<sub>${creditLine(curator, studio, (m, label) => `[${label}](${m.url})`)}</sub>`);
  }
  return L.join('\n');
}

/** "The depot is curated by Brandon Carter · brandoncarter.dev · UpStartWebs", with `link(maker, label)` for the links. */
export function creditLine(curator, studio, link) {
  return `The depot is curated by ${curator.name} · ${link(curator, new URL(curator.url).host)} · ${link(studio, 'UpStartWebs')}`;
}

/** The generated list in projects/README.md. */
export function projectsBlock(entries) {
  const L = [];
  for (const e of entries.filter((x) => x.item.path.startsWith('projects/'))) {
    const rel = e.item.path.slice('projects/'.length);
    L.push(`- [\`${rel}/\`](${rel}/) (${e.item.licence}, ${RARITY_LABEL[e.rarity]}): ${cell(e.item.pitch)}`);
  }
  return L.join('\n');
}

// ---------------------------------------------------------------- generate / check

/** Everything the depot writes, as { path: content }, plus problems. */
export function generate(root = REPO_ROOT) {
  const { items, problems, makers } = loadItems(root);
  if (problems.length) return { files: {}, problems, entries: [] };
  const entries = shelf(root, items);
  const finds = findShelf(root, items.map((i) => i.id));
  if (finds.problems.length) return { files: {}, problems: finds.problems, entries: [] };
  const files = {};
  for (const e of entries) files[`depot/cards/${e.item.id}.svg`] = renderCard(e.item, e.ev);
  for (const g of finds.groups) for (const f of g.finds) files[findCardPath(f.repo)] = renderFindCard(f, f.stats, finds.fetchedAt);
  files['depot/hero.svg'] = renderHero();
  for (const [rel, block] of [['README.md', rootBlock(entries, finds, makers)], ['projects/README.md', projectsBlock(entries)]]) {
    const abs = join(root, rel);
    if (!existsSync(abs)) { problems.push(`${rel}: missing`); continue; }
    try {
      files[rel] = replaceBlock(readFileSync(abs, 'utf8').replace(/\r\n/g, '\n'), block, rel);
    } catch (e) {
      problems.push(e.message);
    }
  }
  return { files, problems, entries };
}

/** Compare generated output with disk. Returns a list of differences (empty = in sync). */
export function check(root = REPO_ROOT) {
  const { files, problems } = generate(root);
  if (problems.length) return problems;
  const diffs = [];
  for (const [rel, content] of Object.entries(files)) {
    const abs = join(root, rel);
    if (!existsSync(abs)) diffs.push(`${rel}: missing (run node tools/depot.mjs)`);
    else if (readFileSync(abs, 'utf8').replace(/\r\n/g, '\n') !== content) diffs.push(`${rel}: out of date (run node tools/depot.mjs)`);
  }
  for (const dir of ['depot/cards', 'depot/finds/cards']) {
    if (!existsSync(join(root, dir))) continue;
    for (const f of readdirSync(join(root, dir)).sort()) {
      if (!files[`${dir}/${f}`]) diffs.push(`${dir}/${f}: no item or find for this card (delete it, or run node tools/depot.mjs)`);
    }
  }
  return diffs;
}

/** Write everything; remove cards whose item is gone. Returns { written, problems }. */
export function write(root = REPO_ROOT) {
  const { files, problems, entries } = generate(root);
  if (problems.length) return { written: [], problems, entries };
  const written = [];
  for (const [rel, content] of Object.entries(files)) {
    const abs = join(root, rel);
    if (existsSync(abs) && readFileSync(abs, 'utf8').replace(/\r\n/g, '\n') === content) continue;
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, content);
    written.push(rel);
  }
  return { written, problems, entries };
}

if (isMain(import.meta.url)) {
  if (process.argv.includes('--check')) {
    const diffs = check();
    for (const d of diffs) console.log(`depot: ${d}`);
    console.log(diffs.length ? `depot: RED (${diffs.length} problem(s))` : 'depot: every item, card and README block is current');
    process.exitCode = diffs.length ? 1 : 0;
  } else {
    const { written, problems, entries } = write();
    for (const p of problems) console.log(`depot: ${p}`);
    if (problems.length) process.exitCode = 1;
    else {
      for (const e of entries) console.log(`depot: ${RARITY_LABEL[e.rarity].padEnd(9)} ${e.item.id}  (${evidenceLine(e.ev)})`);
      console.log(written.length ? `depot: wrote ${written.join(', ')}` : 'depot: nothing changed');
    }
  }
}
