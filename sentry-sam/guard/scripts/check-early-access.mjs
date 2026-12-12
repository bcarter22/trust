// SPDX-License-Identifier: FSL-1.1-MIT
// RELEASE CHECK for the FREE EARLY-ACCESS build (npm run release:early-access).
//
// The early-access build is free for everyone: it must hold no Buy link, no key entry, no trial
// countdown and no purchase or price wording (docs/decisions/2026-12-10-early-access.md). This
// script reads EVERY file of a built extension (code, html, css, manifest.json, and the bytes of
// fonts and images too) and fails on any of the phrases below, and checks the manifest is the
// early-access one (version 0.9.0, name "Sentry Sam", description ending "(early access)").
//
//   node scripts/check-early-access.mjs [.output-early-access/chrome-mv3]   exit 0 = clean, 1 = found something
//
// Bare words such as "buy" or "purchase" are NOT listed: the detection rules rightly contain them
// ("It asks you to buy gift cards"). These are the phrases only the licence screens use.
// scripts/bundle-grep.mjs runs this on any build whose manifest says "(early access)".
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';

/**
 * The version the early-access store package carries: the ONE place it is set (wxt.config.ts and the
 * release script import it). Bump it for each early-access store upload. The paid build that follows
 * must be higher (scripts/release.mjs refuses otherwise), so Chrome installs it as an update.
 */
export const EARLY_ACCESS_VERSION = '0.9.1';
export const EARLY_ACCESS_SUFFIX = '(early access)';

/** Purchase and trial wording that must never be in the early-access build. Matched without regard to capitals. */
export const PURCHASE_MARKERS = [
  // the Buy link
  'sentrysam.com/buy',
  'Buy a key',
  'Buy Sentry Sam',
  // key entry and status (src/ui/LicenceSection.tsx, src/license/words.ts)
  'Your Sentry Sam key',
  'Paste your key',
  'Save key',
  'Remove this key',
  'Add a key',
  'Your key is saved',
  'fully on until',
  'Updates are included until',
  // trial countdown
  'free trial',
  'trial has',
  'trial has ended',
  'days left',
  // updates window and the paid refresh
  'updates ended',
  'Refresh for',
  'Refresh your updates',
  'Update refresh',
  // the extras note (src/license/present.ts)
  'one of the extras',
  'extras back on',
  // plan names that are only shown to buyers
  'Sentry Sam Family',
  'Sentry Sam for Organisations',
  'Sam House Call',
];

/**
 * Display prices, as quoted strings ("$39", '$15', `$49`): two or more digits, because a quoted
 * "$1" is a regular-expression back-reference in ordinary code, and a bare "$39" could be a minified name.
 */
const PRICE_RE = /["'`]\$\d{2,}(?:\.\d\d)?["'`]/g;

function* walk(dir) {
  for (const name of readdirSync(dir).sort()) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) yield* walk(p);
    else yield p;
  }
}

/** True when a manifest is the early-access build's. */
export const isEarlyAccessManifest = (m) => typeof m?.description === 'string' && m.description.trimEnd().endsWith(EARLY_ACCESS_SUFFIX);

/** Scan one built extension folder. Returns { files, hits: [{ file, marker, count }], manifestProblems: string[] }. */
export function scanEarlyAccess(dir) {
  const hits = [];
  let files = 0;
  const needles = PURCHASE_MARKERS.map((m) => [m, m.toLowerCase()]);
  for (const path of walk(dir)) {
    files++;
    const file = relative(dir, path).split(sep).join('/');
    // latin1 keeps every byte, so text inside any kind of file is found.
    const raw = readFileSync(path, 'latin1');
    const text = raw.toLowerCase();
    for (const [marker, needle] of needles) {
      let count = 0;
      for (let i = text.indexOf(needle); i >= 0; i = text.indexOf(needle, i + needle.length)) count++;
      if (count > 0) hits.push({ file, marker, count });
    }
    const prices = raw.match(PRICE_RE) ?? [];
    if (prices.length > 0) hits.push({ file, marker: `price ${[...new Set(prices)].join(' ')}`, count: prices.length });
  }
  const manifestProblems = [];
  const manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'));
  if (manifest.name !== 'Sentry Sam') manifestProblems.push(`name is "${manifest.name}", expected "Sentry Sam"`);
  if (manifest.version !== EARLY_ACCESS_VERSION) manifestProblems.push(`version is "${manifest.version}", expected "${EARLY_ACCESS_VERSION}"`);
  if (manifest.version_name !== undefined) manifestProblems.push(`has a version_name ("${manifest.version_name}")`);
  if (!isEarlyAccessManifest(manifest)) manifestProblems.push(`description does not end with "${EARLY_ACCESS_SUFFIX}"`);
  if ([...String(manifest.description ?? '')].length > 132) manifestProblems.push(`description is ${[...manifest.description].length} characters; the store limit is 132`);
  return { files, hits, manifestProblems };
}

const isMain = process.argv[1] !== undefined && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (isMain) {
  const dir = process.argv.slice(2).find((a) => !a.startsWith('--')) ?? '.output-early-access/chrome-mv3';
  if (!existsSync(join(dir, 'manifest.json'))) {
    console.error(`check-early-access: no built extension at ${dir} (manifest.json is missing). Build first.`);
    process.exit(1);
  }
  const { files, hits, manifestProblems } = scanEarlyAccess(dir);
  if (hits.length > 0 || manifestProblems.length > 0) {
    console.error(`\nEARLY-ACCESS CHECK FAILED: ${dir} is not a clean free early-access build.`);
    for (const p of manifestProblems) console.error(`  manifest.json: ${p}`);
    for (const h of hits) console.error(`  ${h.file}: "${h.marker}" x${h.count}`);
    process.exit(1);
  }
  console.log(`check-early-access: OK (${files} files in ${dir}; none of ${PURCHASE_MARKERS.length} purchase/trial phrases or a quoted price found; manifest is the 0.9.0 early-access one)`);
}
