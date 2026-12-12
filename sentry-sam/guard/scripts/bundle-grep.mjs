// SPDX-License-Identifier: FSL-1.1-MIT
// READ-ONLY GUARD, LAYER 3 (build half). Scans the BUILT extension for identifiers that
// would let it act on Gmail or talk to the network. Fails on any hit that is not excused,
// with a reason, in scripts/bundle-allowlist.json.
//   node scripts/bundle-grep.mjs [.output/chrome-mv3]
//
// It also runs the no-beta check (scripts/check-no-beta.mjs): a public build must hold no trace of
// the private test log. Pass --beta-build to scan a private beta build (.output-beta/chrome-mv3)
// instead; then the folder must be the beta (by its manifest name) and can never pass as public.
//
// A free early-access build (manifest description ends "(early access)"; pass --early-access to
// require one) is also scanned by scripts/check-early-access.mjs: no Buy link, no purchase or trial wording.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { BETA_MARKERS, scanForBeta } from './check-no-beta.mjs';
import { isEarlyAccessManifest, PURCHASE_MARKERS, scanEarlyAccess } from './check-early-access.mjs';

const args = process.argv.slice(2);
const listFlag = args.indexOf('--allowlist');
const allowlistFile = listFlag >= 0 ? args[listFlag + 1] : 'scripts/bundle-allowlist.json';
const dir = args.find((a, i) => !a.startsWith('--') && (listFlag < 0 || i !== listFlag + 1)) ?? '.output/chrome-mv3';
const betaBuild = args.includes('--beta-build');
// The free early-access build (SAM_EARLY_ACCESS=1). Recognised by its manifest whatever the flags,
// so it is always scanned for purchase and trial wording; --early-access also requires that it IS one.
const earlyAccessFlag = args.includes('--early-access');
const cfg = JSON.parse(readFileSync(allowlistFile, 'utf8'));
const manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'));
const contentScripts = new Set((manifest.content_scripts ?? []).flatMap((c) => c.js ?? []));

/** Forbidden in the Gmail content script: anything that acts on the page. */
const PAGE = {
  'click-call': /\.click\s*\(/g,
  'focus-call': /\.focus\s*\(/g,
  'blur-call': /\.blur\s*\(/g,
  'submit-call': /\.(?:submit|requestSubmit)\s*\(/g,
  dispatchEvent: /dispatchEvent/g,
  'event-ctor': /\b(?:MouseEvent|KeyboardEvent|InputEvent|PointerEvent|TouchEvent|CustomEvent|UIEvent|createEvent|initEvent)\b/g,
  'new-Event': /new\s+Event\s*\(/g,
  execCommand: /execCommand/g,
  'window-open': /window\.open\s*\(|\bopen\s*\(\s*["'`]http/g,
  history: /\b(?:pushState|replaceState)\b/g,
  // Audit 2026-12-12 A1-1: nothing Sam adds may make the Gmail page load an address.
  'resource-attr': /setAttribute(?:NS)?\(\s*(?:[^,()]*,\s*)?["'`](?:src|srcset|href|xlink:href|action|formaction|data|poster|background|ping|codebase|archive|imagesrcset)["'`]/gi,
  'resource-element': /createElement(?:NS)?\([^)]*["'`](?:img|image|picture|script|iframe|frame|frameset|link|object|embed|applet|video|audio|source|track|use|a|area|form|base|meta|portal|fencedframe)["'`]\s*\)/gi,
  'resource-prop': /\bnew\s+(?:Image|Audio)\s*\(|\.(?:src|srcset|poster)\s*=[^=]/g,
  'location-write': /location\s*(?:\.(?:href|hash|search|pathname))?\s*=[^=]|location\.(?:assign|replace|reload)\s*\(/g,
  'innerHTML-assign': /\.(?:innerHTML|outerHTML)\s*=[^=]/g,
  insertAdjacentHTML: /insertAdjacentHTML|document\.write/g,
  postMessage: /postMessage/g,
  cookie: /document\.cookie/g,
  'page-storage': /\b(?:localStorage|sessionStorage|indexedDB)\b/g,
  clipboard: /navigator\.clipboard/g,
};
/** Forbidden everywhere: network channels and dynamic code. */
const NET = {
  fetch: /\bfetch\s*\(/g,
  XMLHttpRequest: /XMLHttpRequest/g,
  WebSocket: /\bWebSocket\b/g,
  EventSource: /\bEventSource\b/g,
  sendBeacon: /sendBeacon/g,
  WebTransport: /\bWebTransport\b/g,
  RTCPeerConnection: /RTCPeerConnection/g,
  eval: /\beval\s*\(/g,
  'new-Function': /new\s+Function\s*\(|\bFunction\s*\(\s*["'`]/g,
  importScripts: /importScripts/g,
  'remote-import': /import\s*\(\s*["'`]https?:/g,
};
/** In extension pages (not the content script) these PAGE patterns still deserve a reason. */
const PAGE_ON_OWN_PAGES = ['innerHTML-assign', 'insertAdjacentHTML', 'dispatchEvent', 'focus-call', 'click-call', 'window-open', 'postMessage'];

function* walk(d) {
  for (const n of readdirSync(d)) {
    const p = join(d, n);
    if (statSync(p).isDirectory()) yield* walk(p);
    else yield p;
  }
}

const used = new Set();
const allowed = (file, pattern, count) => {
  const i = cfg.allow.findIndex((a) => a.pattern === pattern && new RegExp(a.file).test(file));
  if (i < 0) return false;
  used.add(i);
  // An excuse covers a fixed number of hits; one more than that fails the build.
  return count <= (cfg.allow[i].max ?? 1);
};
const allowedHosts = new Map(cfg.allowedUrlHosts.map((h) => [h.host, h]));
const usedHosts = new Set();

const failures = [];
const report = [];
let scanned = 0;
for (const path of walk(dir)) {
  if (!/\.(js|mjs|html|css|json)$/.test(path)) continue;
  const file = relative(dir, path).split(sep).join('/');
  const src = readFileSync(path, 'utf8');
  scanned++;
  const isContent = contentScripts.has(file);
  const isCode = /\.(js|mjs|html)$/.test(file);

  if (isCode) {
    const sets = isContent
      ? [...Object.entries(PAGE), ...Object.entries(NET)]
      : [...Object.entries(NET), ...PAGE_ON_OWN_PAGES.map((k) => [k, PAGE[k]])];
    for (const [name, re] of sets) {
      const n = (src.match(re) ?? []).length;
      if (n === 0) continue;
      // In the Gmail content script the ONLY thing that can ever be excused is the single wrapped GET
      // (pattern "fetch", exactly once, in an allowlist entry marked contentScript: true).
      const entry = cfg.allow.find((a) => a.pattern === name && new RegExp(a.file).test(file));
      const ok = isContent ? name === 'fetch' && entry?.contentScript === true && allowed(file, name, n) : allowed(file, name, n);
      report.push(`${ok ? 'allowed' : 'FORBIDDEN'}  ${file}  ${name} x${n}`);
      if (!ok) failures.push(`${file}: ${name} x${n}`);
    }
  }
  // Any URL host baked into the bundle must be known.
  for (const m of src.matchAll(/https?:\/\/([a-z0-9.-]+\.[a-z]{2,})/gi)) {
    const host = m[1].toLowerCase();
    if (allowedHosts.has(host)) usedHosts.add(host);
    else failures.push(`${file}: unexpected URL host "${host}"`);
  }
}
cfg.allow.forEach((a, i) => {
  if (!used.has(i)) failures.push(`stale allowlist entry (matches nothing): ${a.file} / ${a.pattern}`);
});

// Public build: no private-test-log code or text anywhere. Beta build: it must say that it is one.
const BETA_NAME = 'Sentry Sam (private beta)';
if (betaBuild) {
  if (manifest.name !== BETA_NAME || !/beta/i.test(String(manifest.version_name ?? ''))) {
    failures.push(`--beta-build given, but manifest.json is not the beta's (name "${manifest.name}", version_name "${manifest.version_name ?? ''}")`);
  }
  report.push('beta build: the no-beta check is skipped on purpose; this folder must never be released');
} else {
  const beta = scanForBeta(dir);
  for (const h of beta.hits) failures.push(`${h.file}: private-test-log marker "${h.marker}" x${h.count} (${h.where}); this is not a public build`);
  report.push(`no-beta check: ${beta.files} files, ${BETA_MARKERS.length} markers, ${beta.hits.length} hit(s)`);
}

// Early-access build: no Buy link, no key entry, no trial or purchase wording, and the 0.9.0 manifest.
if (earlyAccessFlag && !isEarlyAccessManifest(manifest)) failures.push(`--early-access given, but manifest.json is not the early-access build's (description "${manifest.description}")`);
if (earlyAccessFlag || isEarlyAccessManifest(manifest)) {
  const ea = scanEarlyAccess(dir);
  for (const p of ea.manifestProblems) failures.push(`manifest.json: ${p} (early-access build)`);
  for (const h of ea.hits) failures.push(`${h.file}: purchase/trial wording "${h.marker}" x${h.count}; the early-access build is free and must not mention buying or a trial`);
  report.push(`early-access check: ${ea.files} files, ${PURCHASE_MARKERS.length} phrases + quoted prices, ${ea.hits.length} hit(s), ${ea.manifestProblems.length} manifest problem(s)`);
}

console.log(`bundle-grep: scanned ${scanned} files in ${dir}; content scripts: ${[...contentScripts].join(', ')}`);
for (const r of report) console.log('  ' + r);
if (failures.length) {
  console.error('\nBUNDLE CHECK FAILED:');
  for (const f of [...new Set(failures)]) console.error('  ' + f);
  process.exit(1);
}
console.log('bundle-grep: OK (no unexcused page-driving, network or dynamic-code identifiers)');
