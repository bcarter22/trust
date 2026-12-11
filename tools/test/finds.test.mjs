// SPDX-License-Identifier: MIT
// Found in the wild: schema, flag rules, offline behaviour, deterministic and escaped cards.
// Every test uses a throwaway folder and a fake fetch: no network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fetchRepoStats, flagsFor, lastPage, loadFinds, refresh, repoFromFile, statsJson, validateFind } from '../finds.mjs';
import { check, compact, generate, renderFindCard, write, MARK_END, MARK_START } from '../depot.mjs';

for (const k of Object.keys(process.env)) if (/^GIT_/i.test(k)) delete process.env[k];

const MIT = 'MIT License\n\nCopyright (c) 2026 Test Maker\n';
const ITEM = { id: 'kit', name: 'Kit', path: 'projects/kit', type: 'guide', maker: 'Test Maker', licence: 'MIT', pitch: 'A kit.', who: 'Testers', grab: true };
const FIND = { url: 'https://github.com/acme/widget', category: 'workflow', note: 'Makes widgets.', pairs_with: ['kit'] };
const STATS = { fetchedAt: '2026-06-30', repos: { 'acme/widget': { stars: 1200, contributors: 12, pushedAt: '2026-06-01', licence: 'MIT', archived: false } } };

// Fixture makers: the two the footer credits, plus the fixtures' own maker.
const MAKERS_JSON = JSON.stringify([
  { name: 'Brandon Carter', url: 'https://brandoncarter.dev/', tagline: 'AI developer / engineer', rel: 'me author' },
  { name: 'UpStartWebs L.L.C.', url: 'https://upstartwebs.com/', tagline: 'Websites and AI tools for small businesses', rel: 'author' },
  { name: 'Test Maker', url: 'https://maker.example/', tagline: 'Makes test kits', rel: 'author' },
]);

function repo(over = {}) {
  const root = mkdtempSync(join(tmpdir(), 'finds-'));
  const files = {
    'README.md': `# T\n\n${MARK_START}\n${MARK_END}\n`,
    'projects/README.md': `${MARK_START}\n${MARK_END}\n`,
    'projects/kit/LICENSE': MIT,
    'projects/kit/GUIDE.md': '# g\n',
    'depot/makers.json': MAKERS_JSON,
    'depot/items/kit.json': JSON.stringify(ITEM),
    'depot/finds/acme__widget.json': JSON.stringify(FIND),
    'depot/finds/_stats.json': statsJson(STATS),
    ...over,
  };
  for (const [rel, body] of Object.entries(files)) {
    if (body === null) continue;
    mkdirSync(dirname(join(root, rel)), { recursive: true });
    writeFileSync(join(root, rel), body);
  }
  return { root, cleanup: () => rmSync(root, { recursive: true, force: true }) };
}

/** A fake fetch for the GitHub API. */
function fakeFetch(repos, calls = []) {
  return async (url) => {
    calls.push(url);
    const m = /repos\/([^/]+\/[^/?]+)(\/contributors)?/.exec(url);
    const r = repos[m[1]];
    if (!r) return { ok: false, status: 404, headers: new Map(), json: async () => ({}) };
    if (m[2]) {
      if (r.contributorsStatus === 403) return { ok: false, status: 403, headers: new Map(), json: async () => ({}) };
      const headers = new Map(r.link ? [['link', r.link]] : []);
      return { ok: true, status: 200, headers, json: async () => Array.from({ length: r.list || 0 }, () => ({})) };
    }
    return { ok: true, status: 200, headers: new Map(), json: async () => r.repo };
  };
}

// ---------------------------------------------------------------- schema

test('schema: a good find passes; unknown fields, bad values and bad file names fail', () => {
  const v = (find, file = 'acme__widget.json') => validateFind(find, { file, knownIds: ['kit'] }).join('\n');
  assert.equal(v(FIND), '');
  assert.match(v({ ...FIND, stars: 5 }), /unknown field "stars"/);
  assert.match(v({ ...FIND, category: 'games' }), /category must be one of/);
  assert.match(v({ ...FIND, url: 'https://github.com/acme/other' }), /url must be https:\/\/github\.com\/acme\/widget/);
  assert.match(v({ ...FIND, url: 'https://evil.example/acme/widget' }), /url must be/);
  assert.match(v({ ...FIND, note: 'two\nlines' }), /one line/);
  assert.match(v({ ...FIND, note: 'x'.repeat(113) }), /one line of 1-112/);
  assert.match(v({ ...FIND, pairs_with: ['nope'] }), /not one of my depot items/);
  assert.match(v({ ...FIND, pairs_with: [] }), /non-empty array/);
  assert.match(v({ ...FIND, caution: '' }), /caution must be/);
  const { note, ...noNote } = FIND;
  assert.match(v(noNote), /missing field "note"/);
  assert.match(v(FIND, 'acme-widget.json'), /<owner>__<repo>\.json/);
  assert.match(v([], 'acme__widget.json'), /not a JSON object/);
  assert.equal(repoFromFile('D4Vinci__Scrapling.json'), 'D4Vinci/Scrapling');
  assert.equal(repoFromFile('ACE-Music__ACE-Step-1.5.json'), 'ACE-Music/ACE-Step-1.5');
});

test('loadFinds skips _stats.json and reports bad files', () => {
  const r = repo({ 'depot/finds/bad__one.json': '{not json' });
  try {
    const { finds, problems } = loadFinds(r.root, ['kit']);
    assert.deepEqual(finds.map((f) => f.repo), ['acme/widget']);
    assert.match(problems.join('\n'), /bad__one\.json: does not parse/);
  } finally {
    r.cleanup();
  }
});

// ---------------------------------------------------------------- flags

const base = { stars: 1000, contributors: 10, pushedAt: '2026-06-01', licence: 'MIT', archived: false };

test('flags: none for a healthy, licensed, active project', () => {
  assert.deepEqual(flagsFor(base, '2026-06-30'), []);
});

test('flag: no licence (missing or NOASSERTION)', () => {
  assert.deepEqual(flagsFor({ ...base, licence: null }, '2026-06-30'), ["no licence: look, don't copy"]);
  assert.deepEqual(flagsFor({ ...base, licence: 'NOASSERTION' }, '2026-06-30'), ["no licence: look, don't copy"]);
});

test('licence_note: a find that licenses per folder skips "no licence", shows its note, and must be a short label', () => {
  const noLicence = { ...base, licence: null };
  assert.deepEqual(flagsFor(noLicence, '2026-06-30', { licence_note: 'per-skill' }), []);
  assert.deepEqual(flagsFor({ ...noLicence, stars: 900_000 }, '2026-06-30', { licence_note: 'per-skill' }), ['thin team'], 'other flags still apply');
  assert.deepEqual(flagsFor(noLicence, '2026-06-30', {}), ["no licence: look, don't copy"], 'without the note the flag fires');
  const file = 'acme__widget.json';
  assert.deepEqual(validateFind({ ...FIND, licence_note: 'per-skill' }, { file, knownIds: ['kit'] }), []);
  for (const bad of ['', 'Per Skill', 'x'.repeat(25), 3]) assert.equal(validateFind({ ...FIND, licence_note: bad }, { file, knownIds: ['kit'] }).length, 1, String(bad));
  const svg = renderFindCard({ ...FIND, repo: 'acme/widget', licence_note: 'per-skill' }, noLicence, '2026-06-30');
  assert.match(svg, /per-skill/);
  assert.doesNotMatch(svg, /no licence/);
});

test('flag: copyleft for AGPL and GPL only', () => {
  for (const l of ['AGPL-3.0', 'GPL-3.0', 'GPL-2.0']) assert.deepEqual(flagsFor({ ...base, licence: l }, '2026-06-30'), ['copyleft'], l);
  for (const l of ['MIT', 'Apache-2.0', 'BSD-3-Clause', 'LGPL-3.0']) assert.deepEqual(flagsFor({ ...base, licence: l }, '2026-06-30'), [], l);
});

test('flag: stale after more than 180 days without a push, judged from fetchedAt', () => {
  assert.deepEqual(flagsFor({ ...base, pushedAt: '2026-01-01' }, '2026-06-30'), [], 'exactly 180 days: not stale');
  assert.deepEqual(flagsFor({ ...base, pushedAt: '2025-12-31' }, '2026-06-30'), ['stale'], '181 days');
});

test('flag: archived', () => {
  assert.deepEqual(flagsFor({ ...base, archived: true }, '2026-06-30'), ['archived']);
});

test('flag: thin team above 5,000 stars per contributor; unknown contributors never flag', () => {
  assert.deepEqual(flagsFor({ ...base, stars: 50_000, contributors: 10 }, '2026-06-30'), [], 'exactly 5,000');
  assert.deepEqual(flagsFor({ ...base, stars: 50_001, contributors: 10 }, '2026-06-30'), ['thin team']);
  assert.deepEqual(flagsFor({ ...base, stars: 900_000, contributors: null }, '2026-06-30'), []);
});

test('flags combine in a fixed order', () => {
  assert.deepEqual(flagsFor({ stars: 90_000, contributors: 2, pushedAt: '2020-01-01', licence: 'AGPL-3.0', archived: true }, '2026-06-30'), ['copyleft', 'stale', 'archived', 'thin team']);
});

// ---------------------------------------------------------------- fetching (fake)

test('fetchRepoStats: contributors from the Link header, a short list, or unknown when GitHub refuses', async () => {
  const repoJson = { stargazers_count: 77, pushed_at: '2026-05-04T10:00:00Z', license: { spdx_id: 'Apache-2.0' }, archived: false };
  const f = fakeFetch({
    'a/linked': { repo: repoJson, link: '<https://api.github.com/repositories/1/contributors?per_page=1&anon=true&page=2>; rel="next", <https://api.github.com/repositories/1/contributors?per_page=1&anon=true&page=318>; rel="last"' },
    'a/small': { repo: { ...repoJson, license: null, archived: true }, list: 1 },
    'a/huge': { repo: repoJson, contributorsStatus: 403 },
  });
  assert.deepEqual(await fetchRepoStats('a/linked', { fetchImpl: f }), { stars: 77, contributors: 318, pushedAt: '2026-05-04', licence: 'Apache-2.0', archived: false });
  assert.deepEqual(await fetchRepoStats('a/small', { fetchImpl: f }), { stars: 77, contributors: 1, pushedAt: '2026-05-04', licence: null, archived: true });
  assert.equal((await fetchRepoStats('a/huge', { fetchImpl: f })).contributors, null);
  await assert.rejects(fetchRepoStats('a/missing', { fetchImpl: f }), /404/);
  assert.equal(lastPage('<x?page=3>; rel="next"'), null);
});

test('fetchRepoStats sends the token only when one is given', async () => {
  const seen = [];
  const f = async (url, opts) => {
    seen.push(opts.headers.authorization);
    return url.includes('contributors')
      ? { ok: true, status: 200, headers: new Map(), json: async () => [] }
      : { ok: true, status: 200, headers: new Map(), json: async () => ({ stargazers_count: 1, pushed_at: '2026-01-01T00:00:00Z', license: null, archived: false }) };
  };
  await fetchRepoStats('a/b', { fetchImpl: f });
  await fetchRepoStats('a/b', { fetchImpl: f, token: 'test-token-value' });
  assert.deepEqual(seen, [undefined, undefined, 'Bearer test-token-value', 'Bearer test-token-value']);
});

test('refresh: writes when the numbers change, leaves the cache (and its date) alone when they don\'t', async () => {
  const r = repo();
  try {
    const same = fakeFetch({ 'acme/widget': { repo: { stargazers_count: 1200, pushed_at: '2026-06-01T00:00:00Z', license: { spdx_id: 'MIT' }, archived: false }, list: 12 } });
    // 12 contributors as a plain list of 12
    const r1 = await refresh(r.root, { fetchImpl: same, today: '2026-07-07' });
    assert.equal(r1.changed, false);
    assert.equal(JSON.parse(readFileSync(join(r.root, 'depot/finds/_stats.json'), 'utf8')).fetchedAt, '2026-06-30');
    const more = fakeFetch({ 'acme/widget': { repo: { stargazers_count: 1300, pushed_at: '2026-07-01T00:00:00Z', license: { spdx_id: 'MIT' }, archived: false }, list: 12 } });
    const r2 = await refresh(r.root, { fetchImpl: more, today: '2026-07-07' });
    assert.equal(r2.changed, true);
    const saved = JSON.parse(readFileSync(join(r.root, 'depot/finds/_stats.json'), 'utf8'));
    assert.equal(saved.fetchedAt, '2026-07-07');
    assert.equal(saved.repos['acme/widget'].stars, 1300);
  } finally {
    r.cleanup();
  }
});

// ---------------------------------------------------------------- offline + depot

test('offline: generating and checking the depot never touches the network', () => {
  const r = repo();
  const original = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = () => {
    calls++;
    throw new Error('network blocked');
  };
  try {
    assert.deepEqual(write(r.root).problems, []);
    assert.deepEqual(check(r.root), []);
    assert.equal(calls, 0);
  } finally {
    globalThis.fetch = original;
    r.cleanup();
  }
});

test('depot --check fails for a find without stats, a missing stats file, or an orphan find card', () => {
  const noStats = repo({ 'depot/finds/other__thing.json': JSON.stringify({ ...FIND, url: 'https://github.com/other/thing' }) });
  const noFile = repo({ 'depot/finds/_stats.json': null });
  const orphan = repo();
  try {
    assert.match(check(noStats.root).join('\n'), /other\/thing: no stats/);
    assert.match(check(noFile.root).join('\n'), /_stats\.json: missing/);
    write(orphan.root);
    writeFileSync(join(orphan.root, 'depot/finds/cards/gone__repo.svg'), '<svg/>');
    assert.match(check(orphan.root).join('\n'), /gone__repo\.svg: no item or find for this card/);
  } finally {
    for (const x of [noStats, noFile, orphan]) x.cleanup();
  }
});

test('README: "Found in the wild" comes after the shelves, grouped by category, with the links-only line', () => {
  const r = repo({
    'depot/finds/zed__tool.json': JSON.stringify({ url: 'https://github.com/zed/tool', category: 'reference', note: 'A list.' }),
    'depot/finds/_stats.json': statsJson({ fetchedAt: '2026-06-30', repos: { ...STATS.repos, 'zed/tool': { ...base, licence: null } } }),
  });
  try {
    const { files, problems } = generate(r.root);
    assert.deepEqual(problems, []);
    const md = files['README.md'];
    const at = (s) => md.indexOf(s);
    assert.ok(at('## The shelves') < at('## Found in the wild'));
    assert.ok(at('## Found in the wild') < at('### Workflow'));
    assert.ok(at('### Workflow') < at('### Reference'));
    assert.ok(at('### Reference') < at('## Why trust it'));
    assert.match(md, /Links only\. Each project keeps its own licence; nothing here is copied or endorsed beyond my note\./);
    assert.match(md, /<a href="https:\/\/github\.com\/acme\/widget"><img src="depot\/finds\/cards\/acme__widget\.svg"/);
    assert.match(md, /- \[zed\/tool\]\(https:\/\/github\.com\/zed\/tool\): A list\. \*\(no licence: look, don&#39;t copy\)\*/);
  } finally {
    r.cleanup();
  }
});

// ---------------------------------------------------------------- cards

test('find cards are deterministic, never use a rarity colour, and are dashed', () => {
  const s = STATS.repos['acme/widget'];
  const find = { repo: 'acme/widget', ...FIND };
  const a = renderFindCard(find, s, STATS.fetchedAt);
  assert.equal(a, renderFindCard(find, s, STATS.fetchedAt));
  for (const c of ['#c3c7cf', '#3cbf4f', '#2f7fe6', '#9a4fe3', '#f58a1f']) assert.ok(!a.includes(c), `rarity colour ${c}`);
  assert.match(a, /stroke-dasharray/);
  assert.match(a, /FOUND IN THE WILD/);
  assert.match(a, /Pairs with my kit/);
  assert.match(a, /★ 1,200 · 12 contributors · MIT/);
  assert.doesNotMatch(a, /feGaussianBlur|<image|url\(http/);
});

test('escaping: a note or caution with markup renders inert', () => {
  const find = { repo: 'acme/widget', ...FIND, note: '<script>alert(1)</script> & "more"', caution: '<b>careful</b>' };
  const card = renderFindCard(find, STATS.repos['acme/widget'], STATS.fetchedAt);
  assert.doesNotMatch(card, /<script|<b>/);
  assert.match(card, /&lt;script&gt;alert\(1\)&lt;\/script&gt; &amp; &quot;more&quot;/);
  const r = repo({ 'depot/finds/acme__widget.json': JSON.stringify({ ...FIND, note: '<img src=x onerror=alert(1)>' }) });
  try {
    const md = generate(r.root).files['README.md'];
    assert.doesNotMatch(md, /<img src=x/);
    assert.match(md, /&lt;img src=x onerror=alert\(1\)&gt;/);
  } finally {
    r.cleanup();
  }
});

test('compact numbers', () => {
  assert.equal(compact(0), '0');
  assert.equal(compact(1200), '1,200');
  assert.equal(compact(15744), '15.7k');
  assert.equal(compact(335968), '336k');
  assert.equal(compact(null), '?');
});
