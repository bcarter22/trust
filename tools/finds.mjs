#!/usr/bin/env node
// SPDX-License-Identifier: MIT
// "Found in the wild": external projects I recommend, as link cards only. Nothing is copied.
//
//   node tools/finds.mjs             fetch fresh stats from the GitHub API (uses GITHUB_TOKEN if
//                                    set) and write depot/finds/_stats.json if anything changed
//   node tools/finds.mjs --offline   no network: validate the finds against the cached stats and
//                                    print the table (this is all the gate ever needs)
//
// Each find is depot/finds/<owner>__<repo>.json. Flags are computed from the stats and the date
// they were fetched, never from today's date, so the output is the same on every run.

import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { REPO_ROOT, isMain } from './lib.mjs';

export const FIND_CATEGORIES = ['workflow', 'design', 'content', 'agents', 'security', 'scraping', 'reference'];
export const STATS_FILE = 'depot/finds/_stats.json';
const FIELDS = { url: true, category: true, note: true, pairs_with: false, caution: false, licence_note: false };
const NAME = /^[A-Za-z0-9_.-]+$/;
export const STALE_DAYS = 180;
export const THIN_TEAM_RATIO = 5000;

/** owner/repo for a find file name (owner__repo.json), or null. */
export function repoFromFile(file) {
  const m = /^([A-Za-z0-9_.-]+?)__([A-Za-z0-9_.-]+)\.json$/.exec(file);
  return m && NAME.test(m[1]) && NAME.test(m[2]) ? `${m[1]}/${m[2]}` : null;
}

/** Problems with one find (empty = valid). knownIds: ids pairs_with may name. */
export function validateFind(find, { file, knownIds = [] }) {
  const at = `depot/finds/${file}`;
  const repo = repoFromFile(file);
  if (!repo) return [`${at}: file name must be <owner>__<repo>.json`];
  if (!find || typeof find !== 'object' || Array.isArray(find)) return [`${at}: not a JSON object`];
  const p = [];
  for (const k of Object.keys(find)) if (!(k in FIELDS)) p.push(`${at}: unknown field "${k}"`);
  for (const [k, required] of Object.entries(FIELDS)) if (required && !(k in find)) p.push(`${at}: missing field "${k}"`);
  if (p.length) return p;
  if (find.url !== `https://github.com/${repo}`) p.push(`${at}: url must be https://github.com/${repo}`);
  if (!FIND_CATEGORIES.includes(find.category)) p.push(`${at}: category must be one of ${FIND_CATEGORIES.join(', ')}`);
  if (typeof find.note !== 'string' || !find.note.trim() || find.note.length > 112 || /\n/.test(find.note)) p.push(`${at}: note must be one line of 1-112 characters`);
  if ('caution' in find && (typeof find.caution !== 'string' || !find.caution.trim() || find.caution.length > 80)) p.push(`${at}: caution must be 1-80 characters`);
  if ('licence_note' in find && (typeof find.licence_note !== 'string' || !/^[a-z0-9][a-z0-9 -]{0,23}$/.test(find.licence_note))) p.push(`${at}: licence_note must be a short lowercase label (1-24 characters), e.g. "per-skill"`);
  if ('pairs_with' in find) {
    if (!Array.isArray(find.pairs_with) || !find.pairs_with.length || !find.pairs_with.every((x) => typeof x === 'string')) p.push(`${at}: pairs_with must be a non-empty array of ids`);
    else for (const id of find.pairs_with) if (!knownIds.includes(id)) p.push(`${at}: pairs_with names "${id}", which is not one of my depot items`);
  }
  return p;
}

/** Read every find. Returns { finds: [{ repo, ...find }], problems }. */
export function loadFinds(root = REPO_ROOT, knownIds = []) {
  const dir = join(root, 'depot', 'finds');
  if (!existsSync(dir)) return { finds: [], problems: [] };
  const finds = [];
  const problems = [];
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.json') && !f.startsWith('_')).sort()) {
    let find;
    try {
      find = JSON.parse(readFileSync(join(dir, file), 'utf8'));
    } catch (e) {
      problems.push(`depot/finds/${file}: does not parse (${e.message})`);
      continue;
    }
    const p = validateFind(find, { file, knownIds });
    if (p.length) problems.push(...p);
    else finds.push({ repo: repoFromFile(file), ...find });
  }
  return { finds, problems };
}

/** The cached stats file, or null. */
export function loadStats(root = REPO_ROOT) {
  const f = join(root, STATS_FILE);
  return existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : null;
}

/** Problems with the stats for a set of finds (missing, wrong shape). */
export function statsProblems(stats, finds) {
  if (!stats) return finds.length ? [`${STATS_FILE}: missing (run node tools/finds.mjs)`] : [];
  const p = [];
  if (!/^\d{4}-\d{2}-\d{2}$/.test(stats.fetchedAt || '')) p.push(`${STATS_FILE}: fetchedAt must be YYYY-MM-DD`);
  for (const f of finds) {
    const s = stats.repos && stats.repos[f.repo];
    if (!s) p.push(`${f.repo}: no stats in ${STATS_FILE} (run node tools/finds.mjs)`);
    else if (typeof s.stars !== 'number' || typeof s.archived !== 'boolean' || !/^\d{4}-\d{2}-\d{2}$/.test(s.pushedAt || '')) p.push(`${f.repo}: stats are incomplete`);
  }
  return p;
}

/**
 * Flags for one repo's stats, judged as of the day they were fetched.
 * A find that sets licence_note (e.g. "per-skill": the repo licenses each folder separately, so
 * GitHub reports no single licence) does not get the "no licence" flag; its caution says what to check.
 * @param {{ stars: number, contributors: number|null, pushedAt: string, licence: string|null, archived: boolean }} s
 * @param {string} fetchedAt YYYY-MM-DD
 * @param {{ licence_note?: string }} [find]
 */
export function flagsFor(s, fetchedAt, find = {}) {
  const flags = [];
  if ((!s.licence || s.licence === 'NOASSERTION') && !find.licence_note) flags.push("no licence: look, don't copy");
  else if (/^(AGPL|GPL)-/i.test(s.licence)) flags.push('copyleft');
  const days = (Date.parse(`${fetchedAt}T00:00:00Z`) - Date.parse(`${s.pushedAt}T00:00:00Z`)) / 86_400_000;
  if (days > STALE_DAYS) flags.push('stale');
  if (s.archived) flags.push('archived');
  if (s.contributors && s.stars / s.contributors > THIN_TEAM_RATIO) flags.push('thin team');
  return flags;
}

/** What to show as a find's licence: the SPDX id, else its licence_note, else "none". */
export function licenceLabel(s, find = {}) {
  if (s.licence && s.licence !== 'NOASSERTION') return s.licence;
  return find.licence_note || 'none';
}

/** The page count in a GitHub Link header's rel="last", or null. */
export function lastPage(link) {
  const m = /<[^>]*[?&]page=(\d+)[^>]*>;\s*rel="last"/.exec(link || '');
  return m ? Number(m[1]) : null;
}

/**
 * Fetch one repo's stats. fetchImpl is injectable for tests.
 * @returns {Promise<{ stars, contributors, pushedAt, licence, archived }>}
 */
export async function fetchRepoStats(repo, { token, fetchImpl = globalThis.fetch } = {}) {
  const headers = { accept: 'application/vnd.github+json', 'user-agent': 'trust-depot-finds', 'x-github-api-version': '2022-11-28' };
  if (token) headers.authorization = `Bearer ${token}`;
  const r = await fetchImpl(`https://api.github.com/repos/${repo}`, { headers });
  if (!r.ok) throw new Error(`${repo}: GitHub API answered ${r.status}`);
  const j = await r.json();
  let contributors = null;
  const c = await fetchImpl(`https://api.github.com/repos/${repo}/contributors?per_page=1&anon=true`, { headers });
  if (c.status === 200) {
    contributors = lastPage(c.headers.get('link'));
    if (contributors === null) contributors = (await c.json()).length;
  }
  // Very large repos answer 403 ("too large to list"); then the count is unknown (null).
  return {
    stars: j.stargazers_count,
    contributors,
    pushedAt: String(j.pushed_at || '').slice(0, 10),
    licence: (j.license && j.license.spdx_id) || null,
    archived: Boolean(j.archived),
  };
}

/** Stable JSON: keys sorted, so the file only changes when the numbers do. */
export function statsJson(stats) {
  const repos = Object.fromEntries(Object.keys(stats.repos).sort().map((k) => [k, stats.repos[k]]));
  return JSON.stringify({ fetchedAt: stats.fetchedAt, repos }, null, 2) + '\n';
}

/** Fetch every find's stats and write the cache when they changed. Returns { changed, stats }. */
export async function refresh(root = REPO_ROOT, { token = process.env.GITHUB_TOKEN, fetchImpl, today = new Date().toISOString().slice(0, 10) } = {}) {
  const { finds, problems } = loadFinds(root, knownItemIds(root));
  if (problems.length) throw new Error(problems.join('\n'));
  const repos = {};
  for (const f of finds) repos[f.repo] = await fetchRepoStats(f.repo, { token, fetchImpl });
  const old = loadStats(root);
  const same = old && JSON.stringify(statsJson({ fetchedAt: '', repos: old.repos || {} })) === JSON.stringify(statsJson({ fetchedAt: '', repos }));
  if (same) return { changed: false, stats: old };
  const stats = { fetchedAt: today, repos };
  writeFileSync(join(root, STATS_FILE), statsJson(stats));
  return { changed: true, stats };
}

/** Ids pairs_with may name: my depot items. */
export function knownItemIds(root = REPO_ROOT) {
  const dir = join(root, 'depot', 'items');
  return existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5)).sort() : [];
}

function table(root) {
  const { finds, problems } = loadFinds(root, knownItemIds(root));
  const stats = loadStats(root);
  problems.push(...statsProblems(stats, finds));
  if (problems.length) return { problems, lines: [] };
  const lines = [`finds: stats as of ${stats.fetchedAt}`];
  for (const f of finds) {
    const s = stats.repos[f.repo];
    lines.push(`${f.category.padEnd(9)} ${f.repo.padEnd(38)} ★${String(s.stars).padStart(7)}  ${String(s.contributors ?? '?').padStart(5)} contrib  ${licenceLabel(s, f).padEnd(12)} ${flagsFor(s, stats.fetchedAt, f).join(', ')}`);
  }
  return { problems, lines };
}

if (isMain(import.meta.url)) {
  try {
    if (!process.argv.includes('--offline')) {
      const { changed } = await refresh();
      console.log(changed ? `finds: wrote ${STATS_FILE}` : 'finds: stats unchanged; cache left as it is');
    }
    const { problems, lines } = table(REPO_ROOT);
    for (const p of problems) console.log(`finds: ${p}`);
    for (const l of lines) console.log(l);
    process.exitCode = problems.length ? 1 : 0;
  } catch (e) {
    console.log(`finds: ${e.message}`);
    process.exitCode = 1;
  }
}
