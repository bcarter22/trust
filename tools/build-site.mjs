#!/usr/bin/env node
// SPDX-License-Identifier: MIT
// The walk-in depot: a small static site built from depot/items, depot/finds and _stats.json.
//
//   node tools/build-site.mjs [outDir]     default outDir: site/dist
//
// Output: three HTML pages (one per view), one stylesheet, one small script, and the depot's own
// SVG art (hero, item cards, find cards, plus a rarity ladder drawn here). No frameworks, CDNs,
// web fonts, analytics, cookies or storage. Every link and asset path is relative, so the site
// works under /trust/ on GitHub Pages and at the root of a custom domain.
// The pages work without JavaScript: tabs are links and the inspect panels open with #anchors.
// The script only adds filtering, focus handling and the copy button.
// Same input, byte-identical output: nothing here reads the clock.

import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { REPO_ROOT, isMain } from './lib.mjs';
import {
  FIND_CATEGORIES,
  flagsFor,
  licenceLabel,
} from './finds.mjs';
import {
  CURATOR,
  RARITIES,
  RARITY_COLOUR,
  RARITY_LABEL,
  RARITY_RULES,
  STUDIO,
  TYPES,
  creditLine,
  esc,
  evidenceLine,
  findCardPath,
  findShelf,
  formatBytes,
  loadItems,
  shelf,
} from './depot.mjs';

const REPO = 'bcarter22/trust';
const GH = `https://github.com/${REPO}`;
export const PAGES = { shelves: 'index.html', wild: 'wild.html', how: 'how.html' };

const CSP = "default-src 'self'; img-src 'self' data:; script-src 'self'; style-src 'self'; base-uri 'none'; form-action 'none'; object-src 'none'";
const PERMISSIONS = [
  'accelerometer', 'autoplay', 'camera', 'display-capture', 'encrypted-media', 'fullscreen', 'geolocation', 'gyroscope',
  'magnetometer', 'microphone', 'midi', 'payment', 'picture-in-picture', 'publickey-credentials-get', 'screen-wake-lock',
  'sync-xhr', 'usb', 'xr-spatial-tracking', 'interest-cohort', 'browsing-topics',
].map((p) => `${p}=()`).join(', ');

const CATEGORY_LABEL = { workflow: 'Workflow', design: 'Design', content: 'Content', agents: 'Agents', security: 'Security', scraping: 'Scraping', reference: 'Reference' };

/** Flag -> [icon, short label]. Icons are decorative; the label carries the meaning. */
export const FLAG_ICON = {
  "no licence: look, don't copy": ['⛔', "no licence: look, don't copy"],
  copyleft: ['↺', 'copyleft (AGPL/GPL)'],
  stale: ['⏳', 'stale: no push in 180+ days'],
  archived: ['📦', 'archived'],
  'thin team': ['👤', 'thin team: 5,000+ stars per contributor'],
};

const findSlug = (repo) => repo.replace('/', '__');
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

// ---------------------------------------------------------------- page frame

/** A maker's name as a link to their site, with the rel from depot/makers.json. Plain text if unknown. */
function makerLink(makers, name, label = name) {
  const m = makers.get(name);
  return m ? `<a href="${esc(m.url)}" rel="${esc(m.rel)}">${esc(label)}</a>` : esc(label);
}

function page({ file, title, description, main, makers }) {
  const curator = makers.get(CURATOR);
  const studio = makers.get(STUDIO);
  const tab = (key, label) => {
    const href = PAGES[key];
    return `<li><a href="${href}"${href === file ? ' aria-current="page"' : ''}>${label}</a></li>`;
  };
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="${CSP}">
<meta name="referrer" content="no-referrer">
<meta http-equiv="Permissions-Policy" content="${PERMISSIONS}">
<meta name="color-scheme" content="light dark">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<link rel="icon" href="assets/favicon.svg" type="image/svg+xml">
<link rel="stylesheet" href="assets/site.css">
${curator ? `<link rel="me" href="${esc(curator.url)}">\n` : ''}<script src="assets/site.js" defer></script>
</head>
<body>
<a class="skip" href="#main">Skip to content</a>
<header class="top">
<a class="hero" href="index.html"><img src="assets/hero.svg" width="840" height="260" alt="The depot: a comic-style warehouse with shelves of crates under a big sign that reads THE DEPOT"></a>
<p class="pitch">A personally curated warehouse of things I've built. Every item is audited, tested where there's code, and free to take under its own licence.</p>
<nav aria-label="Depot views"><ul class="tabs">
${tab('shelves', 'Shelves')}
${tab('wild', 'Found in the wild')}
${tab('how', 'How it works')}
</ul></nav>
</header>
<main id="main" tabindex="-1">
${main}
</main>
<footer class="foot">
${curator && studio ? `<p class="credits">${creditLine(curator, studio, (m, label) => makerLink(makers, m.name, label))}</p>\n` : ''}<p>Source, tests and the gate: <a href="${GH}">github.com/${REPO}</a>. Contact: hello@brandoncarter.dev. No cookies, no trackers, no third-party requests.</p>
</footer>
</body>
</html>
`;
}

// ---------------------------------------------------------------- shelves

function itemPanel(e, findsByItem, itemNames, makers) {
  const { item, ev, rarity } = e;
  const s = ev.stats;
  const id = `i-${item.id}`;
  const L = [];
  L.push(`<section class="inspect" id="${esc(id)}" aria-labelledby="${esc(id)}-h">`);
  L.push(`<div class="panel r-${rarity}">`);
  L.push(`<a class="close" href="#main" aria-label="Close ${esc(item.name)}">✕</a>`);
  L.push(`<p class="kicker"><span class="chip r-${rarity}">${RARITY_LABEL[rarity]}</span> ${esc(item.type)} · by ${makerLink(makers, item.maker)}</p>`);
  L.push(`<h3 id="${esc(id)}-h" tabindex="-1">${esc(item.name)}</h3>`);
  L.push(`<p>${esc(item.pitch)}</p>`);
  L.push(`<p class="who"><strong>For:</strong> ${esc(item.who)}</p>`);
  L.push('<dl class="stats">');
  L.push(`<div><dt>Tests</dt><dd>${s.tests}</dd></div>`);
  L.push(`<div><dt>Dependencies</dt><dd>${s.deps}</dd></div>`);
  L.push(`<div><dt>Files</dt><dd>${s.files}</dd></div>`);
  L.push(`<div><dt>Size</dt><dd>${esc(formatBytes(s.bytes))}</dd></div>`);
  L.push(`<div><dt>Licence</dt><dd>${esc(item.licence)}</dd></div>`);
  L.push('</dl>');
  L.push(`<p class="evidence"><strong>Why ${RARITY_LABEL[rarity]}:</strong> ${esc(evidenceLine(ev))}</p>`);
  if ((item.claims || []).length) {
    L.push('<h4>Claims, and the tests that prove them</h4><ul class="claims">');
    for (const c of item.claims) L.push(`<li>${esc(c.text)} <a href="${esc(`${GH}/blob/main/${c.test}`)}">test file</a></li>`);
    L.push('</ul>');
  }
  const pairs = findsByItem.get(item.id) || [];
  const mine = item.pairs_with || [];
  if (pairs.length || mine.length) {
    L.push('<h4>Pairs with</h4><ul class="pairs">');
    for (const id of mine) L.push(`<li><a href="#i-${esc(id)}">${esc(itemNames.get(id) || id)}</a> (on these shelves)</li>`);
    for (const f of pairs) L.push(`<li><a href="${PAGES.wild}#f-${esc(findSlug(f.repo))}">${esc(f.repo)}</a></li>`);
    L.push('</ul>');
  }
  L.push('<h4>Get it</h4>');
  if (item.grab) {
    const cmd = `npx degit ${REPO}/${item.path} ${item.id}`;
    L.push(`<div class="grab"><code>${esc(cmd)}</code><button type="button" class="copy" data-copy="${esc(cmd)}" hidden>Copy grab command</button></div>`);
    L.push('<p class="copy-msg" role="status"></p>');
  } else {
    L.push('<p><strong>Audit only.</strong> Read it and check it; it is not offered for reuse.</p>');
  }
  L.push(`<p><a href="${esc(`${GH}/tree/main/${item.path}`)}">Open the folder on GitHub</a></p>`);
  L.push('</div></section>');
  return L.join('\n');
}

function shelvesMain(entries, findsByItem, itemNames, makers) {
  const makerNames = [...new Set(entries.map((e) => e.item.maker))].sort((a, b) => a.localeCompare(b, 'en'));
  const types = TYPES.filter((t) => entries.some((e) => e.item.type === t));
  const rarities = [...RARITIES].reverse().filter((r) => entries.some((e) => e.rarity === r));
  const opt = (v, label) => `<option value="${esc(v)}">${esc(label)}</option>`;
  const L = [];
  L.push('<h1>The shelves</h1>');
  L.push(`<p class="lead">Things I've built, highest rarity first. Pick a card to inspect it.</p>`);
  L.push('<form class="filters" data-filter="shelf" hidden aria-label="Filter the shelves">');
  L.push(`<label>Rarity <select name="rarity">${opt('', 'All')}${rarities.map((r) => opt(r, RARITY_LABEL[r])).join('')}</select></label>`);
  L.push(`<label>Type <select name="type">${opt('', 'All')}${types.map((t) => opt(t, t)).join('')}</select></label>`);
  L.push(`<label>Maker <select name="maker">${opt('', 'All')}${makerNames.map((m) => opt(m, m)).join('')}</select></label>`);
  L.push('<p class="count" role="status"></p>');
  L.push('</form>');
  L.push('<ul class="grid" data-list="shelf">');
  for (const e of entries) {
    L.push(`<li data-rarity="${e.rarity}" data-type="${esc(e.item.type)}" data-maker="${esc(e.item.maker)}"><a class="card r-${e.rarity}" href="#i-${esc(e.item.id)}"><img src="assets/cards/${esc(e.item.id)}.svg" width="420" height="240" alt="${esc(`${e.item.name}, ${RARITY_LABEL[e.rarity]}: ${e.item.pitch}`)}"></a><p class="by">by ${makerLink(makers, e.item.maker)}</p></li>`);
  }
  L.push('</ul>');
  for (const e of entries) L.push(itemPanel(e, findsByItem, itemNames, makers));
  return L.join('\n');
}

// ---------------------------------------------------------------- found in the wild

function flagList(flags, caution) {
  if (!flags.length && !caution) return '';
  const li = flags.map((f) => {
    const [icon, label] = FLAG_ICON[f] || ['•', f];
    return `<li><span class="ico" aria-hidden="true">${icon}</span> ${esc(label)}</li>`;
  });
  if (caution) li.push(`<li class="caution"><span class="ico" aria-hidden="true">⚠</span> ${esc(caution)}</li>`);
  return `<ul class="flags">${li.join('')}</ul>`;
}

function findPanel(f, fetchedAt, itemNames) {
  const s = f.stats;
  const flags = flagsFor(s, fetchedAt, f);
  const id = `f-${findSlug(f.repo)}`;
  const L = [];
  L.push(`<section class="inspect" id="${esc(id)}" aria-labelledby="${esc(id)}-h">`);
  L.push('<div class="panel wild">');
  L.push(`<a class="close" href="#main" aria-label="Close ${esc(f.repo)}">✕</a>`);
  L.push(`<p class="kicker"><span class="chip wild">Found in the wild</span> ${esc(CATEGORY_LABEL[f.category])}</p>`);
  L.push(`<h3 id="${esc(id)}-h" tabindex="-1">${esc(f.repo)}</h3>`);
  L.push(`<p>${esc(f.note)}</p>`);
  L.push('<dl class="stats">');
  L.push(`<div><dt>Stars</dt><dd>${s.stars.toLocaleString('en-US')}</dd></div>`);
  L.push(`<div><dt>Contributors</dt><dd>${s.contributors === null ? 'unknown' : s.contributors.toLocaleString('en-US')}</dd></div>`);
  L.push(`<div><dt>Licence</dt><dd>${esc(licenceLabel(s, f))}</dd></div>`);
  L.push(`<div><dt>Last push</dt><dd>${esc(s.pushedAt)}</dd></div>`);
  L.push('</dl>');
  L.push(flagList(flags, f.caution));
  if (f.pairs_with) {
    L.push('<h4>Pairs with my</h4><ul class="pairs">');
    for (const p of f.pairs_with) L.push(`<li><a href="${PAGES.shelves}#i-${esc(p)}">${esc(itemNames.get(p) || p)}</a></li>`);
    L.push('</ul>');
  }
  L.push(`<p class="small">Stats from the GitHub API as of ${esc(fetchedAt)}. Links only: nothing from this project is copied here.</p>`);
  L.push(`<p><a href="${esc(f.url)}">Visit ${esc(f.repo)} on GitHub</a></p>`);
  L.push('</div></section>');
  return L.join('\n');
}

function wildMain(fs, itemNames) {
  const L = [];
  L.push('<h1>Found in the wild</h1>');
  L.push("<p class=\"lead\">Other people's projects I use or recommend. Links only. Each project keeps its own licence; nothing here is copied or endorsed beyond my note.</p>");
  const cats = fs.groups.map((g) => g.category);
  L.push('<form class="filters" data-filter="wild" hidden aria-label="Filter the finds">');
  L.push(`<label>Category <select name="category"><option value="">All</option>${cats.map((c) => `<option value="${c}">${CATEGORY_LABEL[c]}</option>`).join('')}</select></label>`);
  L.push('<p class="count" role="status"></p>');
  L.push('</form>');
  for (const g of fs.groups) {
    L.push(`<section class="group" data-group="${g.category}" aria-labelledby="g-${g.category}">`);
    L.push(`<h2 id="g-${g.category}">${CATEGORY_LABEL[g.category]}</h2>`);
    L.push('<ul class="grid" data-list="wild">');
    for (const f of g.finds) {
      const flags = flagsFor(f.stats, fs.fetchedAt, f);
      L.push(`<li data-category="${g.category}"><a class="card wild" href="#f-${esc(findSlug(f.repo))}"><img src="assets/finds/${esc(findSlug(f.repo))}.svg" width="420" height="240" alt="${esc(`${f.repo} (found in the wild, ${g.category}): ${f.note}`)}"></a>${flagList(flags, f.caution)}</li>`);
    }
    L.push('</ul></section>');
  }
  for (const g of fs.groups) for (const f of g.finds) L.push(findPanel(f, fs.fetchedAt, itemNames));
  return L.join('\n');
}

// ---------------------------------------------------------------- how it works

/** The rarity ladder: five comic steps, Common at the bottom left, Legendary at the top right. */
export function renderLadder() {
  const W = 640;
  const H = 300;
  const step = 112;
  const rise = 44;
  const parts = RARITIES.map((r, i) => {
    const x = 20 + i * (step + 10);
    const h = 70 + i * rise;
    const y = H - 24 - h;
    return `<g>
  <rect x="${x + 6}" y="${y + 6}" width="${step}" height="${h}" class="shadow"/>
  <rect x="${x}" y="${y}" width="${step}" height="${h}" fill="${RARITY_COLOUR[r]}" class="ink" stroke-width="4"/>
  <rect x="${x}" y="${y}" width="${step}" height="${h}" fill="url(#dots)"/>
  <rect x="${x + 8}" y="${y + 10}" width="${step - 16}" height="26" rx="4" class="plate ink" stroke-width="3"/>
  <text x="${x + step / 2}" y="${y + 28}" text-anchor="middle" font-size="14" font-weight="900" class="txt">${RARITY_LABEL[r].toUpperCase()}</text>
</g>`;
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-labelledby="t d">
<title id="t">The rarity ladder</title>
<desc id="d">Five steps rising left to right: Common, Uncommon, Rare, Epic, Legendary. Each step needs all the evidence of the steps below it.</desc>
<style>
  text { font-family: system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif; }
  .ink { stroke: #14161b; } .shadow { fill: #14161b; } .plate { fill: #fffaf0; } .txt { fill: #14161b; } .floor { stroke: #14161b; }
  @media (prefers-color-scheme: dark) { .ink { stroke: #0b0c10; } .shadow { fill: #000; } .plate { fill: #1d2230; } .txt { fill: #f3efe6; } .floor { stroke: #8a90a0; } }
</style>
<defs><pattern id="dots" width="7" height="7" patternUnits="userSpaceOnUse"><circle cx="3.5" cy="3.5" r="1.5" fill="#14161b" fill-opacity="0.18"/></pattern></defs>
${parts.join('\n')}
<line x1="8" y1="${H - 18}" x2="${W - 8}" y2="${H - 18}" class="floor" stroke-width="5" stroke-linecap="round"/>
</svg>
`;
}

// A small crate mark in the cards' ink style, with initials. Decorative: the name is in the text.
const crateMark = (initials, fill) => `<svg class="mark" viewBox="0 0 64 64" width="56" height="56" aria-hidden="true" focusable="false"><rect x="9" y="9" width="52" height="52" rx="4" fill="#14161b"/><rect x="3" y="3" width="52" height="52" rx="4" fill="${fill}" stroke="#14161b" stroke-width="4"/><path d="M3 18h52M3 40h52" stroke="#14161b" stroke-width="3"/><text x="29" y="35" text-anchor="middle" font-family="system-ui, sans-serif" font-size="17" font-weight="900" fill="#14161b">${initials}</text></svg>`;

function whoRuns(makers) {
  const runners = [
    [makers.get(CURATOR), 'BC', RARITY_COLOUR.legendary, 'See my portfolio →'],
    [makers.get(STUDIO), 'USW', '#6fa8f0', 'Visit UpStartWebs →'],
  ].filter(([m]) => m);
  if (!runners.length) return '';
  const L = ['<section aria-labelledby="h-who"><h2 id="h-who">Who runs the depot</h2>', '<ul class="runs">'];
  for (const [m, initials, fill, label] of runners) {
    L.push(`<li class="runner">${crateMark(initials, fill)}<div><p class="runner-name">${esc(m.name)}</p><p class="runner-tag">${esc(m.tagline)}</p>${makerLink(makers, m.name, label)}</div></li>`);
  }
  L.push('</ul></section>');
  return L.join('\n');
}

function howMain(makers) {
  const rule = (s) => esc(s).replace(/`([^`]+)`/g, '<code>$1</code>');
  const L = [];
  L.push('<h1>How it works</h1>');
  L.push('<section aria-labelledby="h-ladder"><h2 id="h-ladder">The rarity ladder</h2>');
  L.push('<p>Rarity is computed from evidence, never set by hand. Missing evidence drops an item a step.</p>');
  L.push('<img class="ladder" src="assets/ladder.svg" width="640" height="300" alt="The rarity ladder: five steps rising from Common to Legendary">');
  L.push('<ol class="rules">');
  for (const [r, text] of RARITY_RULES) L.push(`<li><span class="chip r-${r}">${RARITY_LABEL[r]}</span> ${rule(text)}</li>`);
  L.push('</ol></section>');
  L.push('<section aria-labelledby="h-grab"><h2 id="h-grab">Grab an item</h2>');
  L.push(`<ol class="steps"><li>Copy one folder: <code>npx degit ${REPO}/projects/&lt;name&gt; &lt;name&gt;</code> (degit is a third-party tool from npm).</li>`);
  L.push(`<li>No npm? <code>git clone --depth 1 --filter=blob:none --sparse ${GH}.git</code>, then <code>git sparse-checkout set projects/&lt;name&gt;</code>.</li>`);
  L.push('<li>Last resort: <strong>Code → Download ZIP</strong> on GitHub, and keep the folder you want.</li></ol></section>');
  L.push('<section aria-labelledby="h-trust"><h2 id="h-trust">Why trust it</h2>');
  L.push('<ul class="trust">');
  L.push('<li><span class="ico" aria-hidden="true">✔</span> <strong>Tests</strong> run on every commit, push and CI run.</li>');
  L.push('<li><span class="ico" aria-hidden="true">§</span> <strong>Licence headers</strong> on every source file match its LICENSE.</li>');
  L.push('<li><span class="ico" aria-hidden="true">🔒</span> <strong>Secrets scan</strong> with gitleaks.</li>');
  L.push('<li><span class="ico" aria-hidden="true">#</span> <strong>Export manifests</strong> list every file with its SHA-256.</li>');
  L.push('<li><span class="ico" aria-hidden="true">🚫</span> <strong>Forbidden terms</strong>: no client names or personal details.</li>');
  L.push('<li><span class="ico" aria-hidden="true">🛡</span> <strong>This site</strong> is checked by my own static-site-guardrails: no third-party requests, no cookies, no axe violations.</li>');
  L.push('</ul>');
  L.push(`<p><a href="${GH}#technical-the-gate">The gate, in detail</a></p></section>`);
  L.push(whoRuns(makers));
  return L.join('\n');
}

// ---------------------------------------------------------------- assets

const FAVICON = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect x="5" y="5" width="24" height="24" fill="#14161b"/><rect x="2" y="2" width="24" height="24" fill="#f58a1f" stroke="#14161b" stroke-width="3"/><path d="M8 9h12M8 14h12M8 19h12" stroke="#14161b" stroke-width="2.5"/></svg>
`;

const CSS = `/* SPDX-License-Identifier: MIT */
/* The walk-in depot. Comic ink outlines, flat offset shadows, no blur. Light by default, dark via prefers-color-scheme. */
:root {
  --ink: #14161b; --paper: #fffaf0; --bg: #f3eee2; --text: #14161b; --mute: #4a4f5c; --link: #1d5fbf; --wild: #5d6478;
  --common: ${RARITY_COLOUR.common}; --uncommon: ${RARITY_COLOUR.uncommon}; --rare: ${RARITY_COLOUR.rare}; --epic: ${RARITY_COLOUR.epic}; --legendary: ${RARITY_COLOUR.legendary};
  --font: system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;
  color-scheme: light dark;
}
@media (prefers-color-scheme: dark) {
  :root { --ink: #0b0c10; --paper: #1d2230; --bg: #12151d; --text: #f3efe6; --mute: #b9bfcc; --link: #8fb8ff; --wild: #8a90a0; }
}
* { box-sizing: border-box; }
html { background: var(--bg); color: var(--text); font: 16px/1.5 var(--font); }
body { margin: 0 auto; max-width: 1360px; padding: 0 16px 32px; background-image: radial-gradient(rgba(20, 22, 27, 0.07) 1px, transparent 1.4px); background-size: 8px 8px; }
img { max-width: 100%; height: auto; display: block; }
a { color: var(--link); text-underline-offset: 2px; }
code { font-family: ui-monospace, 'Cascadia Mono', Consolas, Menlo, monospace; font-size: 0.9em; overflow-wrap: anywhere; }
:focus-visible { outline: 4px solid var(--legendary); outline-offset: 3px; }
.skip { position: absolute; left: -9999px; top: 8px; background: var(--paper); color: var(--text); padding: 8px 12px; border: 3px solid var(--text); z-index: 20; }
.skip:focus { left: 8px; }
.top { padding-top: 16px; }
.hero { display: block; max-width: 840px; margin: 0 auto; }
.pitch { max-width: 720px; margin: 12px auto; text-align: center; font-weight: 700; }
.tabs { list-style: none; display: flex; flex-wrap: wrap; justify-content: center; gap: 10px; padding: 0; margin: 16px 0 8px; }
.tabs a { display: inline-block; padding: 8px 16px; font-weight: 900; text-decoration: none; color: var(--text); background: var(--paper); border: 3px solid var(--text); box-shadow: 4px 4px 0 var(--text); border-radius: 6px; }
.tabs a[aria-current="page"] { background: var(--legendary); color: #14161b; }
main { outline: none; }
h1 { font-size: clamp(1.6rem, 4vw, 2.4rem); font-weight: 900; margin: 20px 0 4px; letter-spacing: 0.5px; }
h2 { font-weight: 900; margin: 28px 0 8px; }
.lead { color: var(--mute); margin-top: 0; }
.filters { display: flex; flex-wrap: wrap; gap: 12px; align-items: end; margin: 12px 0; padding: 12px; background: var(--paper); border: 3px solid var(--text); box-shadow: 4px 4px 0 var(--text); border-radius: 8px; }
.filters label { display: flex; flex-direction: column; font-weight: 800; font-size: 0.9rem; }
.filters select { font: inherit; min-height: 40px; padding: 4px 8px; border: 2px solid var(--text); border-radius: 4px; background: var(--paper); color: var(--text); }
.filters .count { margin: 0 0 0 auto; font-weight: 700; color: var(--mute); }
.filters[hidden] { display: none; }
.grid { list-style: none; padding: 0; margin: 12px 0; display: grid; gap: 24px; grid-template-columns: repeat(auto-fill, minmax(min(100%, 320px), 1fr)); }
.grid li[hidden] { display: none; }
.card { display: block; border-radius: 12px; }
.flags { list-style: none; padding: 0; margin: 8px 0 0; display: flex; flex-wrap: wrap; gap: 6px; }
.flags li { font-size: 0.85rem; font-weight: 700; padding: 2px 10px; border: 2px solid var(--text); border-radius: 999px; background: var(--paper); }
.flags .caution { border-style: dashed; }
.ico { display: inline-block; min-width: 1.1em; text-align: center; }
.inspect { display: none; }
.inspect:target { display: flex; position: fixed; inset: 0; z-index: 10; align-items: center; justify-content: center; padding: 16px; background: rgba(11, 12, 16, 0.6); }
.panel { position: relative; width: min(640px, 100%); max-height: calc(100vh - 32px); overflow: auto; padding: 20px 20px 16px; background: var(--paper); border: 4px solid var(--text); box-shadow: 8px 8px 0 var(--ink); border-radius: 12px; border-top-width: 14px; }
.panel.wild { border-style: dashed; border-top-style: solid; border-top-color: var(--wild); }
.panel.r-common { border-top-color: var(--common); } .panel.r-uncommon { border-top-color: var(--uncommon); } .panel.r-rare { border-top-color: var(--rare); }
.panel.r-epic { border-top-color: var(--epic); } .panel.r-legendary { border-top-color: var(--legendary); }
.panel h3 { font-size: 1.5rem; font-weight: 900; margin: 4px 0 8px; outline: none; }
.panel h4 { margin: 16px 0 4px; }
.close { position: absolute; top: 8px; right: 10px; font-size: 1.4rem; font-weight: 900; text-decoration: none; color: var(--text); padding: 2px 10px; }
.kicker { margin: 0 40px 0 0; font-weight: 700; color: var(--mute); }
.chip { display: inline-block; padding: 1px 10px; font-weight: 900; font-size: 0.85rem; color: #14161b; border: 2px solid var(--text); border-radius: 4px; }
.chip.r-common { background: var(--common); } .chip.r-uncommon { background: var(--uncommon); } .chip.r-rare { background: #6fa8f0; }
.chip.r-epic { background: #c39af0; } .chip.r-legendary { background: var(--legendary); } .chip.wild { background: #c3c7cf; }
.stats { display: grid; grid-template-columns: repeat(auto-fit, minmax(110px, 1fr)); gap: 8px; margin: 12px 0; }
.stats div { border: 2px solid var(--text); border-radius: 6px; padding: 6px 10px; }
.stats dt { font-size: 0.8rem; font-weight: 800; color: var(--mute); }
.stats dd { margin: 0; font-size: 1.2rem; font-weight: 900; overflow-wrap: anywhere; }
.grab { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.grab code { flex: 1 1 240px; padding: 8px 10px; border: 2px dashed var(--text); border-radius: 6px; }
.copy { font: inherit; font-weight: 900; min-height: 44px; padding: 6px 14px; color: #14161b; background: var(--legendary); border: 3px solid var(--text); border-radius: 6px; box-shadow: 3px 3px 0 var(--text); cursor: pointer; }
.copy[hidden] { display: none; }
.copy-msg { min-height: 1.5em; font-weight: 700; margin: 6px 0 0; }
.small { font-size: 0.85rem; color: var(--mute); }
.ladder { margin: 12px 0; }
.rules, .steps, .trust { padding-left: 1.2em; }
.rules li, .steps li, .trust li { margin: 6px 0; }
.trust { list-style: none; padding-left: 0; }
.by { margin: 6px 4px 0; font-size: 0.9rem; font-weight: 700; color: var(--mute); }
.runs { list-style: none; padding: 0; margin: 12px 0; display: grid; gap: 20px; grid-template-columns: repeat(auto-fit, minmax(min(100%, 300px), 1fr)); }
.runner { display: flex; gap: 14px; align-items: center; padding: 14px 16px; background: var(--paper); border: 3px solid var(--text); box-shadow: 5px 5px 0 var(--text); border-radius: 10px; }
.mark { flex: 0 0 56px; }
.runner-name { margin: 0; font-weight: 900; font-size: 1.15rem; }
.runner-tag { margin: 2px 0 6px; color: var(--mute); }
.runner a { font-weight: 800; }
.credits { font-weight: 700; }
.foot { margin-top: 40px; padding-top: 12px; border-top: 3px solid var(--text); color: var(--mute); font-size: 0.9rem; }
@media (prefers-reduced-motion: no-preference) {
  .card, .tabs a, .copy { transition: transform 120ms ease-out; }
  .card:hover, .tabs a:hover, .copy:hover { transform: translate(-2px, -2px); }
}
`;

const JS = `// SPDX-License-Identifier: MIT
// The walk-in depot: filters, inspect-panel focus, Escape to close, and the copy button.
// The pages work without this file. No storage, no cookies, no network.
(() => {
  'use strict';
  const each = (sel, fn, root = document) => root.querySelectorAll(sel).forEach(fn);

  // Filters: show the form, then hide cards that do not match every chosen value.
  each('form.filters', (form) => {
    form.hidden = false;
    form.addEventListener('submit', (e) => e.preventDefault());
    const kind = form.dataset.filter;
    const count = form.querySelector('.count');
    const apply = () => {
      const want = {};
      each('select', (s) => { if (s.value) want[s.name] = s.value; }, form);
      let shown = 0;
      let total = 0;
      each('[data-list="' + kind + '"] > li', (li) => {
        total++;
        const ok = Object.keys(want).every((k) => li.dataset[k] === want[k]);
        li.hidden = !ok;
        if (ok) shown++;
      });
      each('section.group', (g) => { g.hidden = !g.querySelector('li:not([hidden])'); });
      count.textContent = 'Showing ' + shown + ' of ' + total;
    };
    form.addEventListener('change', apply);
    apply();
  });

  // Inspect panels open by #anchor (CSS :target). Move focus into the panel and back again.
  let opener = null;
  const focusPanel = () => {
    const id = decodeURIComponent(location.hash.slice(1));
    const panel = id && document.getElementById(id);
    if (panel && panel.classList.contains('inspect')) {
      const h = panel.querySelector('h3');
      if (h) h.focus();
    } else if (opener) {
      opener.focus();
      opener = null;
    }
  };
  document.addEventListener('click', (e) => {
    const a = e.target.closest && e.target.closest('a.card');
    if (a) opener = a;
  });
  window.addEventListener('hashchange', focusPanel);
  if (location.hash) focusPanel();
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    const id = location.hash.slice(1);
    const panel = id && document.getElementById(id);
    if (panel && panel.classList.contains('inspect')) location.hash = 'main';
  });
  // A click on the dimmed backdrop (outside the panel) closes it too.
  each('.inspect', (s) => s.addEventListener('click', (e) => { if (e.target === s) location.hash = 'main'; }));

  // Copy grab command: the clipboard when allowed, otherwise select the text and say how to copy.
  each('button.copy', (btn) => {
    btn.hidden = false;
    const box = btn.closest('.panel');
    const msg = box.querySelector('.copy-msg');
    const code = box.querySelector('.grab code');
    btn.addEventListener('click', async () => {
      try {
        if (!navigator.clipboard) throw new Error('no clipboard');
        await navigator.clipboard.writeText(btn.dataset.copy);
        msg.textContent = 'Copied. Paste it into a terminal.';
      } catch {
        const range = document.createRange();
        range.selectNodeContents(code);
        const sel = window.getSelection();
        sel.removeAllRanges();
        sel.addRange(range);
        msg.textContent = 'Copying is blocked here: the command is selected, press Ctrl+C (or Cmd+C).';
      }
    });
  });
})();
`;

// ---------------------------------------------------------------- build

/** Build every file of the site in memory. Returns { files: { path: string }, problems }. */
export function buildSite(root = REPO_ROOT) {
  const { items, problems, makers } = loadItems(root);
  if (problems.length) return { files: {}, problems };
  const entries = shelf(root, items);
  const fs = findShelf(root, items.map((i) => i.id));
  if (fs.problems.length) return { files: {}, problems: fs.problems };

  const missing = [];
  const read = (rel) => {
    const abs = join(root, rel);
    if (!existsSync(abs)) { missing.push(`${rel}: missing (run node tools/depot.mjs)`); return ''; }
    return readFileSync(abs, 'utf8').replace(/\r\n/g, '\n');
  };

  const findsByItem = new Map();
  for (const g of fs.groups) for (const f of g.finds) for (const id of f.pairs_with || []) {
    if (!findsByItem.has(id)) findsByItem.set(id, []);
    findsByItem.get(id).push(f);
  }
  const itemNames = new Map(items.map((i) => [i.id, i.name]));

  const files = {};
  files[PAGES.shelves] = page({ file: PAGES.shelves, title: 'The depot: shelves', description: "A personally curated warehouse of things I've built, audited and tested.", main: shelvesMain(entries, findsByItem, itemNames, makers), makers });
  files[PAGES.wild] = page({ file: PAGES.wild, title: 'The depot: found in the wild', description: "Other people's projects I use or recommend, as link cards with verified stats.", main: wildMain(fs, itemNames), makers });
  files[PAGES.how] = page({ file: PAGES.how, title: 'The depot: how it works', description: 'How rarity is computed, how to grab an item, and why to trust it.', main: howMain(makers), makers });
  files['depot.json'] = depotFeed(entries, fs, makers);
  files['assets/site.css'] = CSS;
  files['assets/site.js'] = JS;
  files['assets/favicon.svg'] = FAVICON;
  files['assets/ladder.svg'] = renderLadder();
  files['assets/hero.svg'] = read('depot/hero.svg');
  for (const e of entries) files[`assets/cards/${e.item.id}.svg`] = read(`depot/cards/${e.item.id}.svg`);
  for (const g of fs.groups) for (const f of g.finds) files[`assets/finds/${findSlug(f.repo)}.svg`] = read(findCardPath(f.repo));
  return { files, problems: missing };
}

/**
 * depot.json: a machine-readable copy of the shelves for other sites and AI assistants.
 * Same data as the pages, no timestamps beyond the finds' own stats date, so it is deterministic.
 */
export function depotFeed(entries, fs, makers = new Map()) {
  const feed = {
    v: 1,
    source: `https://github.com/${REPO}`,
    site: 'https://depot.brandoncarter.dev/',
    makers: Object.fromEntries([...makers.values()].map((m) => [m.name, { url: m.url, tagline: m.tagline, rel: m.rel }])),
    items: entries.map(({ item, rarity }) => ({
      id: item.id,
      name: item.name,
      type: item.type,
      maker: item.maker,
      licence: item.licence,
      rarity,
      pitch: item.pitch,
      path: item.path,
      grab: item.grab ? `npx degit ${REPO}/${item.path} ${item.id}` : null,
      pairs_with: item.pairs_with || [],
    })),
    finds: {
      statsFetchedAt: fs.fetchedAt,
      list: fs.groups.flatMap((g) => g.finds.map((f) => ({
        name: f.repo,
        url: f.url,
        category: f.category,
        note: f.note,
        flags: flagsFor(f.stats, fs.fetchedAt, f).map((k) => (FLAG_ICON[k] || [null, k])[1]),
      }))),
    },
  };
  return JSON.stringify(feed, null, 2) + '\n';
}

/** Bytes each view downloads: the HTML plus every asset it references. */
export function viewWeights(files) {
  const out = {};
  for (const [key, html] of Object.entries(PAGES)) {
    const refs = new Set([...files[html].matchAll(/(?:src|href)="(assets\/[^"#?]+)"/g)].map((m) => m[1]));
    let bytes = Buffer.byteLength(files[html]);
    for (const r of refs) bytes += Buffer.byteLength(files[r] || '');
    out[key] = { page: html, assets: refs.size, bytes };
  }
  return out;
}

/** Build and write to outDir (emptied first). Returns { written, weights, problems }. */
export function writeSite(outDir = join(REPO_ROOT, 'site', 'dist'), root = REPO_ROOT) {
  const { files, problems } = buildSite(root);
  if (problems.length) return { written: [], weights: {}, problems };
  rmSync(outDir, { recursive: true, force: true });
  const written = [];
  for (const rel of Object.keys(files).sort()) {
    const abs = join(outDir, rel);
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, files[rel]);
    written.push(rel);
  }
  return { written, weights: viewWeights(files), problems };
}

if (isMain(import.meta.url)) {
  const out = resolve(process.argv[2] || join(REPO_ROOT, 'site', 'dist'));
  const { written, weights, problems } = writeSite(out);
  for (const p of problems) console.log(`build-site: ${p}`);
  if (problems.length) process.exitCode = 1;
  else {
    console.log(`build-site: wrote ${written.length} files to ${out.startsWith(REPO_ROOT) ? out.slice(REPO_ROOT.length + 1).replace(/\\/g, '/') : out}`);
    for (const [k, w] of Object.entries(weights)) console.log(`build-site: ${w.page.padEnd(11)} ${formatBytes(w.bytes).padStart(9)} (${w.assets} assets)  [${k}]`);
  }
}
