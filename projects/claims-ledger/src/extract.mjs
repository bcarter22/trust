// SPDX-License-Identifier: MIT
// Which parts of a content file are text a reader sees. Each file gives two views, same length as the file:
//   markerText  everything except "skip" regions (code samples, comments, scripts): markers here are processed
//   text        only the visible prose: figures here are checked, markers here become <span data-claim> in HTML
// Regions outside `text` but inside `markerText` are "quiet": attribute values, front matter, link targets,
// JSON keys, JS code around its strings. A marker there turns into plain text; figures there are not checked.
import { blank } from './figures.mjs';

export const TYPES = Object.freeze({
  '.md': 'markdown', '.mdx': 'markdown', '.markdown': 'markdown',
  '.html': 'html', '.htm': 'html', '.astro': 'astro',
  '.json': 'json',
  '.js': 'js', '.mjs': 'js', '.cjs': 'js', '.jsx': 'js', '.ts': 'js', '.tsx': 'js', '.mts': 'js', '.cts': 'js',
  '.txt': 'text',
});

/** @param {string} path */
export function typeOf(path) {
  const m = /\.[A-Za-z]+$/.exec(path);
  return m ? TYPES[m[0].toLowerCase()] ?? null : null;
}

const each = (text, re, fn) => { for (const m of text.matchAll(re)) fn(m.index, m.index + m[0].length, m); };

/** HTML: comments and script/style bodies are skipped; tags (with their attributes) are quiet */
function html(text, skip, quiet) {
  each(text, /<!--[\s\S]*?-->/g, skip);
  each(text, /<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, (s, e, m) => { quiet(s, s + m[0].indexOf('>') + 1); skip(s + m[0].indexOf('>') + 1, e); });
}
function htmlTags(view, quiet) { each(view, /<\/?[A-Za-z!][^>]*>/g, quiet); }

function markdown(text, skip, quiet) {
  each(text, /^---\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/g, quiet);
  each(text, /^ {0,3}(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:^ {0,3}\1[^\n]*$|(?![\s\S]))/gm, skip);
  each(text, /<!--[\s\S]*?-->/g, skip);
}
function markdownInline(view, skip, quiet) {
  each(view, /(`+)[^`\n][\s\S]*?\1/g, skip);
  each(view, /\]\((?:[^()\s]|\([^()\s]*\))*(?:\s+"[^"]*")?\)/g, quiet);
  each(view, /^ {0,3}\[[^\]\n]+\]:[ \t]*\S+.*$/gm, quiet);
}

/** .astro: the --- code fence is quiet, then HTML; {expressions} in the template are quiet */
function astro(text, skip, quiet) {
  each(text, /^---\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/g, quiet);
  html(text, skip, quiet);
}
function braces(view, quiet) {
  let depth = 0; let start = -1; let q = null;
  for (let i = 0; i < view.length; i++) {
    const c = view[i];
    if (depth > 0 && q) { if (c === '\\') i++; else if (c === q) q = null; continue; }
    if (depth > 0 && (c === '"' || c === "'" || c === '`')) { q = c; continue; }
    if (c === '{') { if (depth++ === 0) start = i; } else if (c === '}' && depth > 0 && --depth === 0) quiet(start, i + 1);
  }
}

/** JSON: string values are text; keys and everything else are quiet */
function json(text, skip, quiet) {
  let last = 0;
  const re = /"(?:[^"\\\n]|\\.)*"/g;
  for (const m of text.matchAll(re)) {
    const end = m.index + m[0].length;
    quiet(last, m.index + 1);
    const isKey = /^\s*:/.test(text.slice(end, end + 20));
    if (isKey) quiet(m.index + 1, end - 1);
    last = end - 1;
  }
  quiet(last, text.length);
}

/**
 * JS/TS: string and template-literal text is text; comments are skipped; code, ${...} and module specifiers
 * ('./a1', require('x2')) are quiet. JSX text between tags is NOT read: keep figures in strings or content files.
 */
function js(text, skip, quiet) {
  let i = 0; let codeStart = 0; let prev = '';
  const n = text.length;
  const significant = () => { for (let j = i - 1; j >= 0; j--) if (!/\s/.test(text[j])) return text[j]; return ''; };
  const closeCode = (to) => { if (to > codeStart) quiet(codeStart, to); };
  const str = (q) => {
    const s = i; i++;
    while (i < n && text[i] !== q && text[i] !== '\n') i += text[i] === '\\' ? 2 : 1;
    const before = text.slice(Math.max(0, s - 40), s);
    closeCode(s + 1);
    if (/\b(?:from|import)\s*$|\b(?:require|import)\s*\(\s*$/.test(before)) quiet(s + 1, i);
    i++; codeStart = i - 1;
  };
  const template = () => {
    closeCode(i + 1); i++;
    while (i < n && text[i] !== '`') {
      if (text[i] === '\\') { i += 2; continue; }
      if (text[i] === '$' && text[i + 1] === '{') {
        const s = i; let depth = 0;
        for (; i < n; i++) { if (text[i] === '{') depth++; else if (text[i] === '}' && --depth === 0) { i++; break; } }
        quiet(s, i); continue;
      }
      i++;
    }
    codeStart = i; i++;
  };
  while (i < n) {
    const c = text[i];
    if (c === '/' && text[i + 1] === '/') { closeCode(i); const e = text.indexOf('\n', i); const end = e < 0 ? n : e; skip(i, end); i = end; codeStart = i; continue; }
    if (c === '/' && text[i + 1] === '*') { closeCode(i); const e = text.indexOf('*/', i + 2); const end = e < 0 ? n : e + 2; skip(i, end); i = end; codeStart = i; continue; }
    if (c === '"' || c === "'") { str(c); continue; }
    if (c === '`') { template(); continue; }
    if (c === '/') {
      prev = significant();
      if (prev === '' || '(,=:[!&|?{};+-*%<>~^'.includes(prev) || /\b(?:return|typeof|case|do|else|in|of|void|yield|await)\s*$/.test(text.slice(Math.max(0, i - 8), i))) {
        let j = i + 1; let cls = false;
        while (j < n && text[j] !== '\n') { if (text[j] === '\\') j++; else if (text[j] === '[') cls = true; else if (text[j] === ']') cls = false; else if (text[j] === '/' && !cls) break; j++; }
        i = j + 1; continue;
      }
    }
    i++;
  }
  closeCode(n);
}

/**
 * @param {string} text
 * @param {string} type one of the TYPES values
 * @returns {{ markerText: string, text: string }}
 */
export function views(text, type) {
  const markerChars = text.split('');
  const textChars = text.split('');
  const skip = (s, e) => { blank(markerChars, s, e); blank(textChars, s, e); };
  const quiet = (s, e) => blank(textChars, s, e);
  switch (type) {
    case 'html': html(text, skip, quiet); htmlTags(markerChars.join(''), quiet); break;
    case 'astro': { astro(text, skip, quiet); const v = markerChars.join(''); htmlTags(v, quiet); braces(textChars.join(''), quiet); break; }
    case 'markdown': {
      markdown(text, skip, quiet);
      markdownInline(markerChars.join(''), skip, quiet);
      htmlTags(markerChars.join(''), quiet);
      break;
    }
    case 'json': json(text, skip, quiet); break;
    case 'js': js(text, skip, quiet); break;
    case 'text': break;
    default: throw new TypeError(`unsupported content type: ${type}`);
  }
  return { markerText: markerChars.join(''), text: textChars.join('') };
}
