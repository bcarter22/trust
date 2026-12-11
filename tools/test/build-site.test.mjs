// SPDX-License-Identifier: MIT
// The walk-in depot site: byte-identical builds, escaping, relative paths, strict page policy.
// Every test builds from data on disk; nothing touches the network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, sep } from 'node:path';
import { REPO_ROOT } from '../lib.mjs';
import { PAGES, buildSite, renderLadder, viewWeights, writeSite } from '../build-site.mjs';
import { MARK_END, MARK_START, loadItems, loadMakers, write } from '../depot.mjs';
import { statsJson } from '../finds.mjs';

for (const k of Object.keys(process.env)) if (/^GIT_/i.test(k)) delete process.env[k];

// Fixture makers: the two the footer credits, plus the fixtures' own makers.
const MAKERS_JSON = JSON.stringify([
  { name: 'Brandon Carter', url: 'https://brandoncarter.dev/', tagline: 'AI developer / engineer', rel: 'me author' },
  { name: 'UpStartWebs L.L.C.', url: 'https://upstartwebs.com/', tagline: 'Websites and AI tools for small businesses', rel: 'author' },
  { name: 'Test Maker', url: 'https://maker.example/', tagline: 'Makes test kits', rel: 'author' },
  { name: 'Test "Maker" <b>', url: 'https://maker.example/"quoted"', tagline: 'Tagline <i>"quoted"</i>', rel: 'author' },
]);

function tree(dir) {
  const out = {};
  const walk = (d) => {
    for (const n of readdirSync(d).sort()) {
      const f = join(d, n);
      if (statSync(f).isDirectory()) walk(f);
      else out[relative(dir, f).split(sep).join('/')] = readFileSync(f);
    }
  };
  walk(dir);
  return out;
}

test('determinism: two builds of this repo are byte-identical', () => {
  const a = mkdtempSync(join(tmpdir(), 'site-a-'));
  const b = mkdtempSync(join(tmpdir(), 'site-b-'));
  try {
    const ra = writeSite(a, REPO_ROOT);
    const rb = writeSite(b, REPO_ROOT);
    assert.deepEqual(ra.problems, []);
    assert.deepEqual(rb.problems, []);
    const ta = tree(a);
    const tb = tree(b);
    assert.deepEqual(Object.keys(ta), Object.keys(tb));
    assert.ok(Object.keys(ta).length > 10);
    for (const k of Object.keys(ta)) assert.ok(ta[k].equals(tb[k]), `${k} differs between builds`);
  } finally {
    rmSync(a, { recursive: true, force: true });
    rmSync(b, { recursive: true, force: true });
  }
});

test('every page: strict CSP, no-referrer, permissions off, relative assets only, no inline script or style', () => {
  const { files, problems } = buildSite(REPO_ROOT);
  const makerUrls = new Set([...loadMakers(REPO_ROOT).makers.values()].map((m) => m.url));
  assert.deepEqual(problems, []);
  for (const page of Object.values(PAGES)) {
    const html = files[page];
    assert.match(html, /<meta http-equiv="Content-Security-Policy" content="default-src 'self'; img-src 'self' data:; script-src 'self'; style-src 'self'[^"]*">/, page);
    assert.match(html, /<meta name="referrer" content="no-referrer">/, page);
    assert.match(html, /<meta http-equiv="Permissions-Policy" content="[^"]*camera=\(\)[^"]*geolocation=\(\)[^"]*">/, page);
    for (const tag of html.matchAll(/<([a-z]+)\b([^>]*)>/g)) {
      const url = /\b(?:src|href)="([^"]*)"/.exec(tag[2])?.[1];
      if (url === undefined) continue;
      // Links out are allowed only where nothing is loaded: an <a> to GitHub or to a maker's site, and
      // the one <link rel="me"> (browsers never fetch it). Everything loaded must be a relative path.
      if (tag[1] === 'a' && (/^https:\/\/github\.com\//.test(url) || makerUrls.has(url))) continue;
      if (tag[1] === 'link' && /\brel="me"/.test(tag[2]) && url === 'https://brandoncarter.dev/') continue;
      assert.ok(!/^(?:[a-z]+:|\/)/i.test(url), `${page}: <${tag[1]}> ${url} is not a relative path`);
      const target = url.split('#')[0];
      if (target) assert.ok(target in files, `${page}: ${url} points at a file the build does not make`);
    }
    assert.doesNotMatch(html, /<style|style="|<script(?![^>]*src="assets\/site\.js")/, page);
    assert.doesNotMatch(html, /document\.cookie|localStorage|sessionStorage/, page);
  }
  assert.doesNotMatch(files['assets/site.js'], /document\.cookie|localStorage|sessionStorage|indexedDB|fetch\(|XMLHttpRequest|sendBeacon|WebSocket/);
});

test('every view lists what it should: all items, all finds, the ladder', () => {
  const { files } = buildSite(REPO_ROOT);
  for (const f of readdirSync(join(REPO_ROOT, 'depot', 'items'))) {
    const id = f.slice(0, -5);
    assert.ok(files[PAGES.shelves].includes(`href="#i-${id}"`), id);
    assert.ok(files[PAGES.shelves].includes(`id="i-${id}"`), id);
  }
  for (const f of readdirSync(join(REPO_ROOT, 'depot', 'finds')).filter((x) => x.endsWith('.json') && !x.startsWith('_'))) {
    assert.ok(files[PAGES.wild].includes(`id="f-${f.slice(0, -5)}"`), f);
  }
  assert.ok(files[PAGES.how].includes('src="assets/ladder.svg"'));
  assert.match(renderLadder(), /<title id="t">The rarity ladder<\/title>/);
  const w = viewWeights(files);
  assert.deepEqual(Object.keys(w), Object.keys(PAGES));
  for (const v of Object.values(w)) assert.ok(v.bytes > 0 && v.assets > 0);
});

test('escaping: hostile text from the JSON renders inert on every page', () => {
  const root = mkdtempSync(join(tmpdir(), 'site-esc-'));
  try {
    const evil = '<script>alert(1)</script>';
    const files = {
      'README.md': `# T\n\n${MARK_START}\n${MARK_END}\n`,
      'projects/README.md': `${MARK_START}\n${MARK_END}\n`,
      'projects/kit/LICENSE': 'MIT License\n\nCopyright (c) 2026 Test "Maker" <b>\n',
      'projects/kit/GUIDE.md': '# g\n',
      'depot/makers.json': MAKERS_JSON,
      'depot/items/kit.json': JSON.stringify({ id: 'kit', name: `Kit ${evil}`, path: 'projects/kit', type: 'guide', maker: 'Test "Maker" <b>', licence: 'MIT', pitch: `Pitch ${evil}`, who: `Who "${evil}"`, grab: true }),
      'depot/finds/acme__widget.json': JSON.stringify({ url: 'https://github.com/acme/widget', category: 'workflow', note: `Note ${evil}`, caution: `Careful ${evil}`, pairs_with: ['kit'] }),
      'depot/finds/_stats.json': statsJson({ fetchedAt: '2026-06-30', repos: { 'acme/widget': { stars: 5, contributors: 1, pushedAt: '2026-06-01', licence: null, archived: false } } }),
    };
    for (const [rel, body] of Object.entries(files)) {
      mkdirSync(dirname(join(root, rel)), { recursive: true });
      writeFileSync(join(root, rel), body);
    }
    const w = write(root);
    assert.deepEqual(w.problems, []);
    const { files: out, problems } = buildSite(root);
    assert.deepEqual(problems, []);
    for (const page of Object.values(PAGES)) {
      assert.ok(!out[page].includes(evil), `${page} contains a raw <script>`);
      assert.equal((out[page].match(/<script/g) || []).length, 1, `${page}: only the site's own script tag`);
    }
    assert.ok(out[PAGES.shelves].includes('Kit &lt;script&gt;alert(1)&lt;/script&gt;'));
    assert.ok(out[PAGES.wild].includes('Careful &lt;script&gt;'));
    assert.ok(out[PAGES.wild].includes("no licence: look, don&#39;t copy"));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('a missing card is reported, not silently re-drawn', () => {
  const root = mkdtempSync(join(tmpdir(), 'site-miss-'));
  try {
    const files = {
      'README.md': `# T\n\n${MARK_START}\n${MARK_END}\n`,
      'projects/README.md': `${MARK_START}\n${MARK_END}\n`,
      'projects/kit/LICENSE': 'MIT License\n\nCopyright (c) 2026 Test Maker\n',
      'projects/kit/GUIDE.md': '# g\n',
      'depot/makers.json': MAKERS_JSON,
      'depot/items/kit.json': JSON.stringify({ id: 'kit', name: 'Kit', path: 'projects/kit', type: 'guide', maker: 'Test Maker', licence: 'MIT', pitch: 'A kit.', who: 'Testers', grab: true }),
    };
    for (const [rel, body] of Object.entries(files)) {
      mkdirSync(dirname(join(root, rel)), { recursive: true });
      writeFileSync(join(root, rel), body);
    }
    const { problems } = buildSite(root);
    assert.ok(problems.some((p) => p.startsWith('depot/cards/kit.svg: missing')), problems.join('\n'));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('depot.json lists every item and find with the fields other sites rely on', () => {
  const { files, problems } = buildSite(REPO_ROOT);
  assert.deepEqual(problems, []);
  const feed = JSON.parse(files['depot.json']);
  const ids = loadItems(REPO_ROOT).items.map((i) => i.id).sort();
  assert.deepEqual(feed.items.map((i) => i.id).sort(), ids);
  const RANK = ['common', 'uncommon', 'rare', 'epic', 'legendary'];
  for (const it of feed.items) {
    assert.deepEqual(Object.keys(it).sort(), ['grab', 'id', 'licence', 'maker', 'name', 'pairs_with', 'path', 'pitch', 'rarity', 'type']);
    assert.ok(RANK.includes(it.rarity), it.rarity);
    assert.ok(it.grab === null || it.grab === `npx degit bcarter22/trust/${it.path} ${it.id}`, it.grab);
    for (const p of it.pairs_with) assert.ok(ids.includes(p), p);
  }
  const ranks = feed.items.map((i) => RANK.indexOf(i.rarity));
  assert.deepEqual(ranks, [...ranks].sort((a, b) => b - a), 'highest rarity first');
  assert.ok(feed.finds.list.length > 0);
  for (const f of feed.finds.list) {
    assert.deepEqual(Object.keys(f).sort(), ['category', 'flags', 'name', 'note', 'url']);
    assert.match(f.url, /^https:\/\/github\.com\//);
    assert.ok(Array.isArray(f.flags) && f.flags.every((x) => typeof x === 'string'));
  }
  assert.equal(buildSite(REPO_ROOT).files['depot.json'], files['depot.json'], 'deterministic');
});

test('maker credits: every card, panel, strip card and footer links to depot/makers.json with its rel', () => {
  const { files, problems } = buildSite(REPO_ROOT);
  assert.deepEqual(problems, []);
  const { makers } = loadMakers(REPO_ROOT);
  const link = (m, label = m.name) => `<a href="${m.url}" rel="${m.rel}">${label}</a>`;
  const shelves = files[PAGES.shelves];
  for (const it of loadItems(REPO_ROOT).items) {
    const m = makers.get(it.maker);
    assert.ok(m, `${it.id}: maker in makers.json`);
    assert.ok(shelves.includes(`<p class="by">by ${link(m)}</p></li>`), `${it.id}: card caption links its maker`);
    const panel = shelves.slice(shelves.indexOf(`id="i-${it.id}"`));
    assert.ok(panel.slice(0, panel.indexOf('</section>')).includes(`· by ${link(m)}</p>`), `${it.id}: panel links its maker`);
  }
  const curator = makers.get('Brandon Carter');
  const studio = makers.get('UpStartWebs L.L.C.');
  assert.equal(curator.rel, 'me author');
  assert.equal(studio.rel, 'author');
  const how = files[PAGES.how];
  const strip = how.slice(how.indexOf('<section aria-labelledby="h-who">'));
  assert.match(strip, /<h2 id="h-who">Who runs the depot<\/h2>/);
  assert.ok(strip.includes(`<p class="runner-name">Brandon Carter</p><p class="runner-tag">AI developer / engineer</p>${link(curator, 'See my portfolio →')}`));
  assert.ok(strip.includes(`<p class="runner-name">UpStartWebs L.L.C.</p><p class="runner-tag">Websites and AI tools for small businesses</p>${link(studio, 'Visit UpStartWebs →')}`));
  assert.match(strip, /<svg class="mark"[^>]*aria-hidden="true"/, 'the crate mark is decorative');
  for (const page of Object.values(PAGES)) {
    assert.ok(files[page].includes(`<p class="credits">The depot is curated by Brandon Carter · ${link(curator, 'brandoncarter.dev')} · ${link(studio, 'UpStartWebs')}</p>`), `${page}: footer credit`);
    assert.ok(files[page].includes('<link rel="me" href="https://brandoncarter.dev/">'), `${page}: rel=me`);
  }
});

test('depot.json carries the makers from depot/makers.json', () => {
  const feed = JSON.parse(buildSite(REPO_ROOT).files['depot.json']);
  const list = JSON.parse(readFileSync(join(REPO_ROOT, 'depot', 'makers.json'), 'utf8'));
  assert.deepEqual(feed.makers, Object.fromEntries(list.map((m) => [m.name, { url: m.url, tagline: m.tagline, rel: m.rel }])));
  for (const it of feed.items) assert.ok(it.maker in feed.makers, it.id);
});

test('no tracking parameters, target=_blank or nofollow anywhere in the built site', () => {
  const { files } = buildSite(REPO_ROOT);
  const TRACKING = /[?&](?:utm_[a-z]+|fbclid|gclid|dclid|msclkid|mc_cid|mc_eid|igshid|_hs[a-z]+|ref|ref_src|source)=/i;
  for (const [name, body] of Object.entries(files)) {
    if (!/\.(html|json|js|css|svg)$/.test(name)) continue;
    const text = String(body);
    assert.doesNotMatch(text, TRACKING, `${name}: tracking parameter`);
    assert.doesNotMatch(text, /target\s*=\s*["']?_blank/i, `${name}: target=_blank`);
    assert.doesNotMatch(text, /nofollow|noreferrer opener/i, `${name}: nofollow`);
  }
  assert.doesNotMatch(readFileSync(join(REPO_ROOT, 'README.md'), 'utf8'), TRACKING, 'README.md');
});
