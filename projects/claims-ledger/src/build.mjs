// SPDX-License-Identifier: MIT
// Turn marked content into publishable content, and publish the ledger.
//   transform()     markers → shown text. In HTML-like files a marker in visible text becomes
//                   <span data-claim="key">shown</span> (escapes: <span data-claim-exempt>…</span>) so the
//                   rendered check can tell sourced figures from unsourced ones. Elsewhere: plain text.
//   ledgerPage()    claims.html: every figure, where it's used, its source and date
//   publicLedger()  claims.json: the same as data
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, relative, resolve, sep } from 'node:path';
import { typeOf } from './extract.mjs';
import { scanFile } from './check.mjs';
import { compileIgnore } from './figures.mjs';

export const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** elements whose content can't hold a <span> */
const RAW_TEXT = /<(title|textarea|option)\b[^>]*>[^<]*$/i;

/**
 * @param {string} text
 * @param {{ path?: string, type?: string, html?: boolean }} [opts] html defaults to true for markdown, html and astro
 * @returns {string}
 */
export function transform(text, { path = 'content.html', type, html } = {}) {
  const t = type ?? typeOf(path);
  const wrap = html ?? ['markdown', 'html', 'astro'].includes(t);
  const { markers } = scanFile(path, text, compileIgnore([]), t);
  let out = ''; let last = 0;
  for (const m of markers) {
    out += text.slice(last, m.index);
    const span = wrap && m.inText && !RAW_TEXT.test(out.slice(-300));
    if (!span) out += m.shown;
    else if (m.key === null) out += `<span data-claim-exempt>${m.shown}</span>`;
    else out += `<span data-claim="${esc(m.key)}">${m.shown}</span>`;
    last = m.index + m.length;
  }
  return out + text.slice(last);
}

/**
 * @param {Record<string, { value: number, source: string, date: string, note?: string }>} ledger
 * @param {Map<string, Array<{ file: string, line: number, shown: string }>>} uses
 */
export function publicLedger(ledger, uses) {
  return {
    claims: Object.keys(ledger).sort().map((key) => ({
      key,
      value: ledger[key].value,
      shown: [...new Set((uses.get(key) ?? []).map((u) => u.shown))],
      usedIn: (uses.get(key) ?? []).map((u) => `${u.file}:${u.line}`),
      source: ledger[key].source,
      date: ledger[key].date,
      ...(ledger[key].note ? { note: ledger[key].note } : {}),
    })),
  };
}

const link = (s) => (/^https:\/\/[^\s<>"]+$/.test(s) ? `<a href="${esc(s)}">${esc(s)}</a>` : `<code>${esc(s)}</code>`);

/**
 * A self-contained page (no scripts, no outside requests). The table is marked data-claim-exempt: its
 * numbers are the ledger itself.
 * @param {ReturnType<typeof publicLedger>} pub
 * @param {{ title?: string, lang?: string }} [opts]
 */
export function ledgerPage(pub, { title = 'Claims ledger', lang = 'en' } = {}) {
  const rows = pub.claims.map((c) => `      <tr id="${esc(c.key)}">
        <th scope="row"><code>${esc(c.key)}</code></th>
        <td>${esc(c.value)}</td>
        <td>${c.shown.map((s) => esc(s)).join('<br>')}</td>
        <td>${c.usedIn.map((u) => `<code>${esc(u)}</code>`).join('<br>')}</td>
        <td>${link(c.source)}${c.note ? `<br><small>${esc(c.note)}</small>` : ''}</td>
        <td>${esc(c.date)}</td>
      </tr>`).join('\n');
  return `<!doctype html>
<html lang="${esc(lang)}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<style>
  :root { color-scheme: light dark; font-family: system-ui, sans-serif; }
  body { margin: 0 auto; padding: 1.5rem; max-width: 72rem; line-height: 1.5; }
  .wrap { overflow-x: auto; }
  table { border-collapse: collapse; width: 100%; }
  th, td { text-align: left; vertical-align: top; padding: .5rem .75rem; border-bottom: 1px solid #8884; }
  code { font-size: .9em; overflow-wrap: anywhere; }
  a { color: LinkText; }
</style>
</head>
<body>
<main data-claim-exempt>
  <h1>${esc(title)}</h1>
  <p>Every figure on this site comes from an entry below: its value, where it is shown, where the value comes from and when it was recorded.</p>
  <div class="wrap">
    <table>
      <thead><tr><th scope="col">Key</th><th scope="col">Value</th><th scope="col">Shown as</th><th scope="col">Used in</th><th scope="col">Source</th><th scope="col">Date</th></tr></thead>
      <tbody>
${rows}
      </tbody>
    </table>
  </div>
</main>
</body>
</html>
`;
}

/**
 * Write a build: every content file with its markers stripped (paths kept relative to `base`), then
 * claims.html and claims.json next to them. Call only after check() found no errors.
 * @param {{ files: Array<{ path: string, text: string }>, ledger: object, uses: Map<string, any[]>, outDir: string, base?: string, title?: string, lang?: string }} input
 * @returns {string[]} written paths, relative to outDir
 */
export function writeBuild({ files, ledger, uses, outDir, base = '.', title, lang }) {
  const written = [];
  const root = resolve(outDir);
  const put = (rel, text) => {
    const p = resolve(root, rel);
    if (p !== root && !p.startsWith(root + sep)) throw new Error(`${rel}: would be written outside the output folder`);
    mkdirSync(dirname(p), { recursive: true });
    writeFileSync(p, text);
    written.push(rel.split(sep).join('/'));
  };
  for (const f of files) put(relative(resolve(base), resolve(f.path)), transform(f.text, { path: f.path }));
  const pub = publicLedger(ledger, uses);
  put('claims.json', `${JSON.stringify(pub, null, 2)}\n`);
  put('claims.html', ledgerPage(pub, { title, lang }));
  return written;
}
