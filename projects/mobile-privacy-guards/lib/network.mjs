// SPDX-License-Identifier: MIT
// A static scan for network APIs in JS/TS, Kotlin/Java and Swift source. Every hit must be excused by an
// allowlist entry { file, api, reason }; an entry that no longer matches anything is also a failure, so the
// list cannot rot. Comments and string contents are ignored (see lex.mjs), so `// fetch(` and "fetch" do
// not count. This reads source text: it cannot see calls made by reflection, by obfuscated or generated
// code, or inside compiled dependencies.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fields, globToRegExp, toPosix } from './allow.mjs';
import { langOf, lex, lineAt } from './lex.mjs';

const JS_LIBS = ['axios', 'ky', 'got'];

/** API name → per-language patterns, matched against code with comments and strings blanked. */
export const APIS = {
  fetch: { js: /(?<![\w$.])fetch\s*\(|\b(?:globalThis|window|self)\s*\.\s*fetch\b/g },
  XMLHttpRequest: { js: /\bXMLHttpRequest\b/g },
  WebSocket: { js: /\bWebSocket\b/g },
  EventSource: { js: /\bEventSource\b/g },
  sendBeacon: { js: /\bsendBeacon\b/g },
  axios: {}, ky: {}, got: {}, // found through imports, below
  HttpURLConnection: { kotlin: /\bHttpsURLConnection\b|\bHttpURLConnection\b|\.openConnection\s*\(/g, java: /\bHttpsURLConnection\b|\bHttpURLConnection\b|\.openConnection\s*\(/g },
  OkHttp: { kotlin: /\bokhttp3\b|\bOkHttpClient\b/g, java: /\bokhttp3\b|\bOkHttpClient\b/g },
  Retrofit: { kotlin: /\bretrofit2\b|\bRetrofit\b/g, java: /\bretrofit2\b|\bRetrofit\b/g },
  URLSession: { swift: /\bURLSession\b/g },
  NWConnection: { swift: /\bNWConnection\b/g },
};
export const API_NAMES = Object.keys(APIS);
const SKIP_DIRS = new Set(['node_modules', '.git', '.gradle', 'Pods', 'DerivedData']);

/** Hits in one file's text: [{ api, line, text }], one per api per line. */
export function scanText(src, lang) {
  if (!lang) return [];
  const { code, strings } = lex(src, lang);
  const lines = src.split('\n');
  const hits = new Map();
  const add = (api, index) => {
    const line = lineAt(src, index);
    const key = `${api}:${line}`;
    if (!hits.has(key)) hits.set(key, { api, line, text: (lines[line - 1] || '').trim().slice(0, 160) });
  };
  for (const [api, per] of Object.entries(APIS)) {
    const re = per[lang];
    if (!re) continue;
    re.lastIndex = 0;
    for (const m of code.matchAll(re)) add(api, m.index);
  }
  if (lang === 'js') {
    const byStart = new Map(strings.map((s) => [s.start, s]));
    for (const re of [/\bfrom\s*(['"])/g, /\bimport\s*(['"])/g, /\brequire\s*\(\s*(['"`])/g, /\bimport\s*\(\s*(['"`])/g]) {
      for (const m of code.matchAll(re)) {
        const s = byStart.get(m.index + m[0].length - 1);
        const lib = s && JS_LIBS.find((l) => s.value === l || s.value.startsWith(`${l}/`));
        if (lib) add(lib, m.index);
      }
    }
  }
  return [...hits.values()].sort((a, b) => a.line - b.line || a.api.localeCompare(b.api));
}

/** Every scannable file under the given folders (or files). Paths are returned relative to `base`, with forward slashes. */
export function listFiles(srcs, base = process.cwd()) {
  const out = [];
  const walk = (abs) => {
    const st = statSync(abs);
    if (st.isDirectory()) {
      for (const n of readdirSync(abs).sort()) if (!SKIP_DIRS.has(n)) walk(join(abs, n));
    } else if (langOf(abs)) out.push(toPosix(relative(base, abs)));
  };
  for (const s of srcs) walk(join(base, s));
  return [...new Set(out)].sort();
}

/** Validate network.allow.json. Returns { problems, entries: [{ file, api, reason, re }] }. */
export function readNetworkAllow(json, where = 'network.allow.json') {
  const problems = fields(json, where, { allow: 'array' });
  const entries = [];
  if (problems.length) return { problems, entries };
  json.allow.forEach((e, k) => {
    const at = `${where}: allow[${k}]`;
    const p = fields(e, at, { file: 'string', api: 'string', reason: 'string' });
    if (p.length) { problems.push(...p); return; }
    if (!API_NAMES.includes(e.api)) { problems.push(`${at}: unknown api "${e.api}" (known: ${API_NAMES.join(', ')})`); return; }
    entries.push({ ...e, re: globToRegExp(toPosix(e.file)) });
  });
  return { problems, entries };
}

/**
 * Scan and compare with the allowlist.
 * @returns {{ ok: boolean, problems: string[], unlisted: object[], stale: object[], allowed: object[], files: number }}
 */
export function checkNetwork({ srcs, allowJson, base = process.cwd(), allowName }) {
  const allow = readNetworkAllow(allowJson, allowName);
  if (allow.problems.length) return { ok: false, problems: allow.problems, unlisted: [], stale: [], allowed: [], files: 0 };
  const files = listFiles(srcs, base);
  const used = new Set();
  const unlisted = [];
  const allowed = [];
  for (const file of files) {
    for (const h of scanText(readFileSync(join(base, file), 'utf8'), langOf(file))) {
      const k = allow.entries.findIndex((e) => e.api === h.api && e.re.test(file));
      const hit = { file, ...h };
      if (k < 0) unlisted.push(hit);
      else { used.add(k); allowed.push({ ...hit, reason: allow.entries[k].reason }); }
    }
  }
  const stale = allow.entries.filter((_, k) => !used.has(k)).map(({ file, api, reason }) => ({ file, api, reason }));
  return { ok: !unlisted.length && !stale.length, problems: [], unlisted, stale, allowed, files: files.length };
}
