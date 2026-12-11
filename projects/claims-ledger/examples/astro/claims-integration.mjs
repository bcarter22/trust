// SPDX-License-Identifier: MIT
// A minimal Astro integration (copy it into your project). It
//   1. checks your content before the build (astro:build:start): unsourced figures, unknown keys,
//      stale entries and mismatches stop the build
//   2. strips markers while Vite loads .astro and .md files, wrapping sourced figures in
//      <span data-claim> (a Vite transform, so dev mode shows clean text too)
//   3. checks the built pages (astro:build:done) for any figure that slipped through without data-claim
//   4. writes claims.html and claims.json into the build output
// In your project, import from 'claims-ledger' wherever this file imports from '../../src/...'.
import { readFileSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { check, formatProblem } from '../../src/check.mjs';
import { ledgerPage, publicLedger, transform } from '../../src/build.mjs';
import { checkRendered } from '../../src/rendered.mjs';
import { glob } from '../../src/glob.mjs';

/**
 * @param {{ ledger?: string, include?: string[], config?: object, root?: string }} [opts]
 */
export default function claimsLedger({ ledger = 'claims.json', include = ['src/**/*.{astro,md,mdx}'], config = {}, root = process.cwd() } = {}) {
  let uses = new Map(); let entries = {};
  const load = () => { const text = readFileSync(join(root, ledger), 'utf8'); return { text, value: JSON.parse(text) }; };
  return {
    name: 'claims-ledger',
    hooks: {
      'astro:config:setup': ({ updateConfig }) => {
        updateConfig({ vite: { plugins: [{
          name: 'claims-ledger:strip-markers',
          enforce: 'pre',
          transform(code, id) {
            const file = id.split('?')[0];
            if (!/\.(astro|md|mdx)$/.test(file)) return null;
            return { code: transform(code, { path: file }), map: null };
          },
        }] } });
      },
      'astro:build:start': () => {
        const l = load();
        const files = glob(include, root).map((p) => ({ path: p, text: readFileSync(join(root, p), 'utf8') }));
        const r = check({ files, ledger: l.value, ledgerPath: ledger, ledgerText: l.text, config });
        if (r.errors.length) throw new Error(`claims-ledger: ${r.errors.length} problem(s)\n${r.errors.map(formatProblem).join('\n')}`);
        uses = r.uses; entries = l.value;
      },
      'astro:build:done': async ({ dir }) => {
        const out = fileURLToPath(dir);
        const findings = await checkRendered(out, { ignore: config.ignore, ledgerKeys: new Set(Object.keys(entries)) });
        if (findings.length) throw new Error(`claims-ledger: unsourced figures in the built site\n${findings.map((f) => `${relative(root, join(out, f.file))}:${f.line}:${f.col}  ${f.rule}  "${f.text}"`).join('\n')}`);
        const pub = publicLedger(entries, uses);
        writeFileSync(join(out, 'claims.json'), `${JSON.stringify(pub, null, 2)}\n`);
        writeFileSync(join(out, 'claims.html'), ledgerPage(pub));
      },
    },
  };
}
