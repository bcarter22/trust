// SPDX-License-Identifier: MIT
// The rendered-page check, static mode (built-ins only): read built HTML and fail on any figure in visible
// text that is not inside an element carrying data-claim (or data-claim-exempt). The build adds those.
// Skipped as not visible: <head>, script, style, template, noscript, textarea, and anything with `hidden`.
// Attribute text (alt, title, aria-label) is not read: it can't hold a data-claim element.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { compileIgnore, findFigures } from './figures.mjs';
import { position } from './markers.mjs';

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);
const SKIP = new Set(['head', 'script', 'style', 'template', 'noscript', 'textarea']);
const TOKEN = /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<![^>]*>|<\/([A-Za-z][\w:-]*)\s*>|<([A-Za-z][\w:-]*)((?:\s+[^\s"'>/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?)*)\s*\/?>/g;
const attr = (attrs, name) => {
  const m = new RegExp(`(?:^|\\s)${name}(?:\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'=<>\`]+)))?(?=\\s|$)`, 'i').exec(attrs);
  return m ? (m[1] ?? m[2] ?? m[3] ?? '') : null;
};

/**
 * @param {string} html
 * @param {{ ignore?: string[], ledgerKeys?: Set<string> | null }} [opts]
 * @returns {Array<{ line: number, col: number, rule: 'unsourced-figure' | 'unknown-claim', text: string }>}
 */
export function checkHtml(html, { ignore, ledgerKeys = null } = {}) {
  const re = compileIgnore(ignore);
  const out = [];
  /** @type {Array<{ name: string, quiet: boolean }>} */
  const stack = [];
  const quiet = () => stack.some((e) => e.quiet);
  const text = (from, to) => {
    if (to <= from || quiet()) return;
    const chunk = html.slice(from, to);
    for (const f of findFigures(chunk, re)) out.push({ ...position(html, from + f.index), rule: 'unsourced-figure', text: f.text });
  };
  let last = 0;
  const token = new RegExp(TOKEN.source, 'g'); /* local: no state shared between calls */
  for (let m = token.exec(html); m; m = token.exec(html)) {
    text(last, m.index);
    last = m.index + m[0].length;
    if (m[1]) { /* closing tag: pop to the matching open element */
      const name = m[1].toLowerCase();
      const i = stack.map((e) => e.name).lastIndexOf(name);
      if (i >= 0) stack.length = i;
    } else if (m[2]) {
      const name = m[2].toLowerCase();
      if (VOID.has(name) || m[0].endsWith('/>')) continue;
      const attrs = m[3] ?? '';
      const claim = attr(attrs, 'data-claim');
      if (claim !== null && ledgerKeys && !ledgerKeys.has(claim)) out.push({ ...position(html, m.index), rule: 'unknown-claim', text: claim });
      const isQuiet = SKIP.has(name) || claim !== null || attr(attrs, 'data-claim-exempt') !== null || attr(attrs, 'hidden') !== null;
      if (['script', 'style', 'textarea'].includes(name)) { /* raw text: jump to the close tag */
        const close = html.slice(last).search(new RegExp(`</${name}\\s*>`, 'i'));
        last = close < 0 ? html.length : last + close;
        token.lastIndex = last;
        continue;
      }
      stack.push({ name, quiet: isQuiet });
    }
  }
  text(last, html.length);
  return out;
}

/** every .html file under dir, as posix paths relative to dir */
export function htmlFiles(dir) {
  const out = [];
  const walk = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const p = join(d, e.name);
      if (e.isDirectory()) { if (e.name !== 'node_modules' && !e.name.startsWith('.')) walk(p); } else if (/\.html?$/i.test(e.name)) out.push(relative(dir, p).split(sep).join('/'));
    }
  };
  walk(dir);
  return out;
}

/**
 * @param {string} target a built site folder, a single .html file, or an http(s) URL
 * @param {{ ignore?: string[], ledgerKeys?: Set<string> | null, fetchImpl?: typeof fetch }} [opts]
 * @returns {Promise<Array<{ file: string, line: number, col: number, rule: string, text: string }>>}
 */
export async function checkRendered(target, opts = {}) {
  if (/^https?:\/\//i.test(target)) {
    const res = await (opts.fetchImpl ?? fetch)(target, { redirect: 'follow' });
    if (!res.ok) throw new Error(`${target}: HTTP ${res.status}`);
    return checkHtml(await res.text(), opts).map((f) => ({ file: target, ...f }));
  }
  const files = statSync(target).isDirectory() ? htmlFiles(target).map((f) => [f, join(target, f)]) : [[target, target]];
  return files.flatMap(([name, p]) => checkHtml(readFileSync(p, 'utf8'), opts).map((f) => ({ file: name, ...f })));
}
