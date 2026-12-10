// SPDX-License-Identifier: FSL-1.1-MIT
// RELEASE CHECK: the private test log must not be in the public build.
//
// The private test log, its export and the code lookup are compiled in only when SAM_BETA=1
// (`npm run build:beta`, written to .output-beta/). This script reads EVERY file of a built
// extension (code, html, css, manifest.json, and the bytes of fonts and images too) and every
// file name, and fails if any trace of the test log is there.
//
//   node scripts/check-no-beta.mjs [.output/chrome-mv3]     exit 0 = clean, exit 1 = found something
//
// It is part of `npm run check:bundle` (scripts/bundle-grep.mjs calls it) and of `npm run release`.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';

/**
 * What must never appear in a public build. Matched without regard to capitals.
 * Keep this list in step with SECURITY.md ("Private test log").
 */
export const BETA_MARKERS = [
  // storage keys
  'sam.betaLog',
  // export format string and file name
  'sentry-sam-beta-log',
  // message types the background answers in a beta build
  'sam/set-beta-log',
  'sam/clear-beta-log',
  // options-page words
  'Private test log',
  'Keep a private test log',
  'Save the log as a file',
  'Show the log as text',
  'Clear the log',
  'The log is empty',
  'Find an email from its code',
  'Nothing is added to the test log',
  'Sam no longer has that email in its list',
  // the beta build's own name and label
  'Sentry Sam (private beta)',
  'Private beta build',
  'private beta',
  // the build flag itself, and any identifier or id that survived minifying
  '__SAM_BETA__',
  'betaLog',
  'beta-log',
  'BetaEntry',
  'betaEntries',
  'test log',
  // class names from the beta-only stylesheet (src/ui/beta.css)
  'betanote',
  'logtext',
  'codebox',
];

function* walk(dir) {
  for (const name of readdirSync(dir).sort()) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) yield* walk(p);
    else yield p;
  }
}

/** Scan one built extension folder. Returns { files, hits: [{ file, marker, count, where }] }. */
export function scanForBeta(dir) {
  const hits = [];
  let files = 0;
  const needles = BETA_MARKERS.map((m) => [m, m.toLowerCase()]);
  for (const path of walk(dir)) {
    files++;
    const file = relative(dir, path).split(sep).join('/');
    // latin1 keeps every byte, so text inside any kind of file is found.
    const haystacks = [
      ['content', readFileSync(path, 'latin1').toLowerCase()],
      ['file name', file.toLowerCase()],
    ];
    for (const [where, text] of haystacks) {
      for (const [marker, needle] of needles) {
        let count = 0;
        for (let i = text.indexOf(needle); i >= 0; i = text.indexOf(needle, i + needle.length)) count++;
        if (count > 0) hits.push({ file, marker, count, where });
      }
    }
  }
  return { files, hits };
}

const isMain = process.argv[1] !== undefined && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (isMain) {
  const dir = process.argv.slice(2).find((a) => !a.startsWith('--')) ?? '.output/chrome-mv3';
  if (!existsSync(join(dir, 'manifest.json'))) {
    console.error(`check-no-beta: no built extension at ${dir} (manifest.json is missing). Build first.`);
    process.exit(1);
  }
  const { files, hits } = scanForBeta(dir);
  if (hits.length > 0) {
    console.error(`\nNO-BETA CHECK FAILED: ${dir} contains private-test-log code or text. This is not a public build.`);
    for (const h of hits) console.error(`  ${h.file}: "${h.marker}" x${h.count} (${h.where})`);
    process.exit(1);
  }
  console.log(`check-no-beta: OK (${files} files in ${dir}; none of ${BETA_MARKERS.length} private-test-log markers found)`);
}
