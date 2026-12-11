// SPDX-License-Identifier: MIT
// A small lexer for JS/TS, Kotlin, Java and Swift. It does not parse; it only separates code from comments
// and string contents, so a scanner can match API names in code without being fooled by `// fetch(` or
// "call fetch later". Comments and string contents are replaced with spaces (newlines kept, so offsets and
// line numbers stay true); quote characters stay. Code inside string interpolation (`${…}` in JS and
// Kotlin, `\(…)` in Swift) is kept as code. Every string literal is also returned with its value.
//
// Known limits: JS regex literals are treated as code (a quote inside one can confuse the lexer until the
// end of that line); Swift raw-string interpolation (`\#(…)`) is treated as text.

/** @typedef {'js' | 'kotlin' | 'java' | 'swift'} Lang */

/** The language of a file, by extension, or null if it is not scanned. */
export function langOf(file) {
  const m = /\.([a-z]+)$/i.exec(file);
  if (!m) return null;
  const ext = m[1].toLowerCase();
  if (['js', 'mjs', 'cjs', 'jsx', 'ts', 'mts', 'cts', 'tsx'].includes(ext)) return 'js';
  if (['kt', 'kts'].includes(ext)) return 'kotlin';
  if (ext === 'java') return 'java';
  if (ext === 'swift') return 'swift';
  return null;
}

/**
 * @param {string} src
 * @param {Lang} lang
 * @returns {{ code: string, strings: { start: number, end: number, value: string }[] }}
 *   `start` is the index of the opening quote; `end` is just past the closing quote.
 */
export function lex(src, lang) {
  const out = src.split('');
  const blank = (i) => { if (out[i] !== '\n' && out[i] !== '\r') out[i] = ' '; };
  const strings = [];
  const nested = lang === 'kotlin' || lang === 'swift';
  /** frames: { t: 'code', open?, close?, depth } | { t: 'str', delim, interp, multi, start, value } */
  const stack = [{ t: 'code', depth: 0 }];
  const n = src.length;
  let i = 0;
  while (i < n) {
    const top = stack[stack.length - 1];
    const c = src[i];
    if (top.t === 'code') {
      if (src.startsWith('//', i)) {
        while (i < n && src[i] !== '\n') blank(i++);
        continue;
      }
      if (src.startsWith('/*', i)) {
        let depth = 0;
        while (i < n) {
          if (src.startsWith('/*', i)) { depth++; blank(i); blank(i + 1); i += 2; continue; }
          if (src.startsWith('*/', i)) { depth--; blank(i); blank(i + 1); i += 2; if (depth === 0 || !nested) break; continue; }
          blank(i++);
        }
        continue;
      }
      if (top.close) {
        if (c === top.open) top.depth++;
        else if (c === top.close) {
          if (top.depth === 0) { stack.pop(); i++; continue; }
          top.depth--;
        }
      }
      const open = stringOpen(src, i, lang);
      if (open) {
        stack.push({ t: 'str', ...open, start: i, value: '' });
        i += open.openLen ?? open.delim.length;
        continue;
      }
      i++;
      continue;
    }
    // inside a string
    if (src.startsWith(top.delim, i)) {
      strings.push({ start: top.start, end: i + top.delim.length, value: top.value });
      stack.pop();
      i += top.delim.length;
      continue;
    }
    if (top.interp === '${' && src.startsWith('${', i)) {
      blank(i); blank(i + 1);
      stack.push({ t: 'code', open: '{', close: '}', depth: 0 });
      i += 2;
      continue;
    }
    if (top.interp === '\\(' && src.startsWith('\\(', i)) {
      blank(i); blank(i + 1);
      stack.push({ t: 'code', open: '(', close: ')', depth: 0 });
      i += 2;
      continue;
    }
    if (c === '\\' && !top.raw) {
      top.value += src.slice(i, i + 2);
      blank(i); blank(i + 1);
      i += 2;
      continue;
    }
    if (c === '\n' && !top.multi) {
      // unterminated single-line string: end it here and carry on
      strings.push({ start: top.start, end: i, value: top.value });
      stack.pop();
      continue;
    }
    top.value += c;
    blank(i++);
  }
  return { code: out.join(''), strings };
}

function stringOpen(src, i, lang) {
  const c = src[i];
  if (lang === 'js') {
    if (c === '`') return { delim: '`', interp: '${', multi: true };
    if (c === '"' || c === "'") return { delim: c, interp: null, multi: false };
    return null;
  }
  if (lang === 'swift') {
    const raw = /^(#+)("""|")/.exec(src.slice(i, i + 12));
    if (raw) return { delim: raw[2] + raw[1], openLen: raw[0].length, interp: null, multi: raw[2] === '"""', raw: true };
    if (src.startsWith('"""', i)) return { delim: '"""', interp: '\\(', multi: true };
    if (c === '"') return { delim: '"', interp: '\\(', multi: false };
    return null;
  }
  // kotlin / java
  if (src.startsWith('"""', i)) return { delim: '"""', interp: lang === 'kotlin' ? '${' : null, multi: true, raw: lang === 'kotlin' };
  if (c === '"') return { delim: '"', interp: lang === 'kotlin' ? '${' : null, multi: false };
  if (c === "'") return { delim: "'", interp: null, multi: false };
  return null;
}

/** 1-based line number of an offset. */
export function lineAt(src, index) {
  let line = 1;
  for (let k = 0; k < index && k < src.length; k++) if (src[k] === '\n') line++;
  return line;
}
