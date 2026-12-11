// SPDX-License-Identifier: MIT
// The rendered-page check, browser mode: for pages whose text is written by JavaScript. Loads each page in
// headless Chromium (Playwright, a devDependency), reads every visible text node that is not inside
// [data-claim] / [data-claim-exempt], and applies the same figure rules as the static mode.
// A folder is served from 127.0.0.1 by a tiny built-in server; any request to another origin is blocked
// and counted, so the check itself never reaches the internet.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { statSync } from 'node:fs';
import { compileIgnore, findFigures } from './figures.mjs';
import { htmlFiles } from './rendered.mjs';

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };

/** serve a folder on 127.0.0.1 (random port); paths outside the folder are refused */
export async function serveDir(dir) {
  const root = resolve(dir);
  const server = createServer(async (req, res) => {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (p.endsWith('/')) p += 'index.html';
    const file = normalize(join(root, p));
    if (file !== root && !file.startsWith(root + sep)) { res.writeHead(403).end(); return; }
    try { const body = await readFile(file); res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' }).end(body); } catch { res.writeHead(404).end(); }
  });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  return { origin: `http://127.0.0.1:${server.address().port}`, close: () => new Promise((ok) => server.close(ok)) };
}

/**
 * @param {string} target a built folder or an http(s) URL
 * @param {{ ignore?: string[], ledgerKeys?: Set<string> | null, pages?: string[] }} [opts]
 * @returns {Promise<{ findings: Array<{ file: string, where: string, rule: string, text: string }>, outsideRequests: number }>}
 */
export async function checkBrowser(target, { ignore, ledgerKeys = null, pages } = {}) {
  let chromium;
  try { ({ chromium } = await import('@playwright/test')); } catch { throw new Error('browser mode needs Playwright: npm install, then npx playwright install chromium'); }
  const re = compileIgnore(ignore);
  const isUrl = /^https?:\/\//i.test(target);
  const served = isUrl ? null : await serveDir(statSync(target).isDirectory() ? target : resolve(target, '..'));
  const list = isUrl ? [target] : (pages ?? (statSync(target).isDirectory() ? htmlFiles(target) : [target.split(/[\\/]/).pop()])).map((p) => `${served.origin}/${p}`);
  const browser = await chromium.launch();
  const findings = []; let outsideRequests = 0;
  try {
    const context = await browser.newContext();
    if (served) await context.route('**/*', (route) => (route.request().url().startsWith(`${served.origin}/`) ? route.continue() : (outsideRequests++, route.abort())));
    for (const url of list) {
      const page = await context.newPage();
      await page.goto(url, { waitUntil: 'load' });
      await page.waitForLoadState('networkidle').catch(() => {});
      const { texts, claims } = await page.evaluate(() => {
        const path = (el) => { const parts = []; for (let e = el; e && e !== document.body; e = e.parentElement) parts.unshift(e.id ? `${e.localName}#${e.id}` : e.localName); return parts.join(' > ') || 'body'; };
        const texts = [];
        const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        for (let n = walker.nextNode(); n; n = walker.nextNode()) {
          const el = n.parentElement;
          if (!el || !n.nodeValue.trim() || el.closest('[data-claim],[data-claim-exempt],script,style,noscript,template,textarea')) continue;
          if (el.checkVisibility && !el.checkVisibility()) continue;
          texts.push({ text: n.nodeValue, where: path(el) });
        }
        return { texts, claims: [...document.querySelectorAll('[data-claim]')].map((e) => ({ key: e.getAttribute('data-claim'), where: path(e) })) };
      });
      const file = served ? url.slice(served.origin.length + 1) : url;
      for (const t of texts) for (const f of findFigures(t.text, re)) findings.push({ file, where: t.where, rule: 'unsourced-figure', text: f.text });
      if (ledgerKeys) for (const c of claims) if (!ledgerKeys.has(c.key)) findings.push({ file, where: c.where, rule: 'unknown-claim', text: c.key });
      await page.close();
    }
  } finally {
    await browser.close();
    if (served) await served.close();
  }
  return { findings, outsideRequests };
}
