// SPDX-License-Identifier: MIT
// Mutant generators: break a known-good answer in small, specific ways, so you don't write every mutant
// by hand. Deterministic: the same input, seed and count always give the same mutants. Every mutant says
// exactly what was changed in `why`, and a mutation that changes nothing is never produced.

/** small seeded PRNG (mulberry32) */
export function rng(seed = 1) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** pick `count` items, in a seeded order; all of them when count is undefined (original order) */
function pick(all, seed, count) {
  if (count === undefined || count >= all.length) return all;
  const r = rng(seed);
  const a = [...all];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a.slice(0, count).sort((x, y) => all.indexOf(x) - all.indexOf(y));
}

const lineOf = (text, index) => text.slice(0, index).split('\n').length;
const show = (s) => JSON.stringify(s.length > 60 ? `${s.slice(0, 57)}...` : s);

/* ── text ─────────────────────────────────────────────────────────────────────────────────────────── */

export const TEXT_OPERATORS = Object.freeze(['flip-comparison', 'change-number', 'negate-boolean', 'drop-line', 'swap-lines', 'empty-function-body']);

const FLIP = { '===': '!==', '!==': '===', '==': '!=', '!=': '==', '<=': '>', '>=': '<', '<': '>=', '>': '<=' };
/* comparison operators, not arrows (=>), shifts (<<, >>), JSX/HTML tags or generics */
const COMPARISON = /===|!==|==|!=|<=|>=|(?<=\s)<(?=\s)|(?<=\s)>(?=\s)/g;

/** find where a {...} block that opens at `open` closes (naive: braces in strings count) */
function closeOf(text, open) {
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if (text[i] === '{') depth++;
    else if (text[i] === '}' && --depth === 0) return i;
  }
  return -1;
}

/**
 * Every possible single change to a text, in order.
 * @param {string} text
 * @param {string[]} operators
 */
function textSites(text, operators) {
  const sites = [];
  const at = (op, index, length, replacement, why) => sites.push({ op, index, length, replacement, why: `${op} at line ${lineOf(text, index)}${/^(flip|change|negate)/.test(op) ? `, column ${index - text.lastIndexOf('\n', index - 1)}` : ''}: ${why}` });
  if (operators.includes('flip-comparison')) for (const m of text.matchAll(COMPARISON)) at('flip-comparison', m.index, m[0].length, FLIP[m[0]], `${show(m[0])} → ${show(FLIP[m[0]])}`);
  if (operators.includes('change-number')) {
    for (const m of text.matchAll(/(?<![\w.$])\d+(?:\.\d+)?(?![\w.])/g)) {
      const n = Number(m[0]);
      const next = m[0].includes('.') ? String(Number((n + 1).toFixed(m[0].split('.')[1].length))) : String(n + 1);
      at('change-number', m.index, m[0].length, next, `${m[0]} → ${next}`);
    }
  }
  if (operators.includes('negate-boolean')) for (const m of text.matchAll(/\b(true|false)\b/g)) at('negate-boolean', m.index, m[0].length, m[0] === 'true' ? 'false' : 'true', `${m[0]} → ${m[0] === 'true' ? 'false' : 'true'}`);
  const lines = text.split('\n');
  const starts = []; { let o = 0; for (const l of lines) { starts.push(o); o += l.length + 1; } }
  const real = (l) => l.trim() && !/^[\s{}()[\];,]*$/.test(l);
  if (operators.includes('drop-line')) lines.forEach((l, i) => { if (real(l)) at('drop-line', starts[i], l.length + (i < lines.length - 1 ? 1 : 0), '', `removed ${show(l.trim())}`); });
  if (operators.includes('swap-lines')) {
    for (let i = 0; i + 1 < lines.length; i++) {
      if (!real(lines[i]) || !real(lines[i + 1]) || lines[i] === lines[i + 1]) continue;
      at('swap-lines', starts[i], lines[i].length + 1 + lines[i + 1].length, `${lines[i + 1]}\n${lines[i]}`, `swapped lines ${i + 1} and ${i + 2}`);
    }
  }
  if (operators.includes('empty-function-body')) {
    for (const m of text.matchAll(/\bfunction\b[^{;]*?\)\s*(?::[^{;=]+)?\{|=>\s*\{|^\s*(?:async\s+)?[A-Za-z_$][\w$]*\s*\([^)]*\)\s*\{/gm)) {
      const open = m.index + m[0].length - 1;
      const close = closeOf(text, open);
      if (close < 0 || !text.slice(open + 1, close).trim()) continue;
      at('empty-function-body', open, close - open + 1, '{}', `emptied the body of ${show(m[0].trim().replace(/\s*\{$/, ''))}`);
    }
  }
  /* comment lines (//, #, /* and * continuation lines) are never mutated: a change there can't be seen by any check */
  const comment = new Set(lines.map((l, i) => (/^\s*(?:\/\/|#|\/\*|\*)/.test(l) ? i + 1 : 0)).filter(Boolean));
  return sites.filter((s) => !comment.has(lineOf(text, s.index)) && !(s.op === 'swap-lines' && comment.has(lineOf(text, s.index) + 1)));
}

/**
 * @param {string} text a known-good answer (source code, a config, prose)
 * @param {{ seed?: number, count?: number, operators?: string[], prefix?: string }} [opts]
 * @returns {Array<{ id: string, candidate: string, why: string, op: string }>}
 */
export function mutateText(text, { seed = 1, count, operators = [...TEXT_OPERATORS], prefix = 'text' } = {}) {
  for (const o of operators) if (!TEXT_OPERATORS.includes(o)) throw new TypeError(`unknown text operator "${o}" (use ${TEXT_OPERATORS.join(', ')})`);
  const sites = textSites(text, operators)
    .map((s) => ({ ...s, candidate: text.slice(0, s.index) + s.replacement + text.slice(s.index + s.length) }))
    .filter((s) => s.candidate !== text);
  return pick(sites, seed, count).map((s, i) => ({ id: `${prefix}-${String(i + 1).padStart(3, '0')}-${s.op}`, candidate: s.candidate, why: s.why, op: s.op }));
}

/* ── JSON ─────────────────────────────────────────────────────────────────────────────────────────── */

export const JSON_OPERATORS = Object.freeze(['drop-key', 'change-type', 'off-by-one']);

const typeName = (v) => (v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v);
const OTHER = { number: (v) => String(v), string: (v) => (v === '' ? 0 : 0), boolean: (v) => String(v), null: () => 0, array: () => ({}), object: () => [] };
const pathText = (path) => `$${path.map((p) => (typeof p === 'number' ? `[${p}]` : /^[A-Za-z_$][\w$]*$/.test(p) ? `.${p}` : `[${JSON.stringify(p)}]`)).join('')}`;
const clone = (v) => JSON.parse(JSON.stringify(v));
function setAt(root, path, fn) {
  if (!path.length) return fn(root);
  const parent = path.slice(0, -1).reduce((o, k) => o[k], root);
  fn(parent, path[path.length - 1]);
  return root;
}

/**
 * @param {unknown} value a known-good JSON value, or JSON text (mutants are then JSON text, 2-space indented)
 * @param {{ seed?: number, count?: number, operators?: string[], prefix?: string }} [opts]
 * @returns {Array<{ id: string, candidate: unknown, why: string, op: string }>}
 */
export function mutateJson(value, { seed = 1, count, operators = [...JSON_OPERATORS], prefix = 'json' } = {}) {
  for (const o of operators) if (!JSON_OPERATORS.includes(o)) throw new TypeError(`unknown JSON operator "${o}" (use ${JSON_OPERATORS.join(', ')})`);
  const asText = typeof value === 'string';
  const root = asText ? JSON.parse(value) : clone(value);
  const sites = [];
  const walk = (v, path) => {
    if (path.length && operators.includes('change-type')) {
      const to = OTHER[typeName(v)](v);
      sites.push({ op: 'change-type', why: `change-type ${pathText(path)}: ${typeName(v)} → ${typeName(to)}`, apply: (r) => setAt(r, path, (p, k) => { p[k] = clone(to); }) });
    }
    if (typeof v === 'number' && operators.includes('off-by-one')) sites.push({ op: 'off-by-one', why: `off-by-one ${pathText(path)}: ${v} → ${v + 1}`, apply: (r) => setAt(r, path, (p, k) => { p[k] = v + 1; }) });
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      for (const k of Object.keys(v)) {
        if (operators.includes('drop-key')) sites.push({ op: 'drop-key', why: `drop-key ${pathText([...path, k])}`, apply: (r) => setAt(r, [...path, k], (p, key) => { delete p[key]; }) });
        walk(v[k], [...path, k]);
      }
    } else if (Array.isArray(v)) v.forEach((x, i) => walk(x, [...path, i]));
  };
  walk(root, []);
  return pick(sites, seed, count).map((s, i) => {
    const out = s.apply(clone(root));
    return { id: `${prefix}-${String(i + 1).padStart(3, '0')}-${s.op}`, candidate: asText ? `${JSON.stringify(out, null, 2)}\n` : out, why: s.why, op: s.op };
  });
}

/* ── file trees ───────────────────────────────────────────────────────────────────────────────────── */

export const TREE_OPERATORS = Object.freeze(['delete-file', 'truncate-file', 'text']);

/**
 * Apply a unified diff (git diff / diff -u) to a file tree. Context lines must match exactly.
 * @param {Record<string, string>} tree
 * @param {string} diff
 * @returns {Record<string, string>} a new tree
 */
export function applyUnifiedDiff(tree, diff) {
  const out = { ...tree };
  const lines = diff.replace(/\r\n/g, '\n').split('\n');
  let i = 0;
  const strip = (p) => (p === '/dev/null' ? null : p.replace(/^[ab]\//, '').replace(/\t.*$/, ''));
  while (i < lines.length) {
    if (!lines[i].startsWith('--- ')) { i++; continue; }
    const from = strip(lines[i].slice(4)); const to = strip(lines[i + 1]?.startsWith('+++ ') ? lines[i + 1].slice(4) : '');
    if (lines[i + 1] === undefined || !lines[i + 1].startsWith('+++ ')) throw new Error(`diff: "--- " without "+++ " at line ${i + 1}`);
    i += 2;
    if (from !== null && !(from in out)) throw new Error(`diff: ${from} is not in the tree`);
    const src = from === null ? [] : out[from].split('\n');
    const result = []; let cursor = 0;
    while (i < lines.length && lines[i].startsWith('@@')) {
      const h = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(lines[i]);
      if (!h) throw new Error(`diff: bad hunk header at line ${i + 1}`);
      const start = Math.max(0, Number(h[1]) - (h[2] === '0' ? 0 : 1));
      if (start < cursor) throw new Error(`diff: overlapping hunks at line ${i + 1}`);
      result.push(...src.slice(cursor, start)); cursor = start; i++;
      while (i < lines.length && /^[ +\-\\]/.test(lines[i]) && !lines[i].startsWith('--- ')) {
        const l = lines[i]; const body = l.slice(1);
        if (l[0] === '\\') { i++; continue; }
        if (l[0] === '+') result.push(body);
        else {
          if (src[cursor] !== body) throw new Error(`diff: context does not match ${from} line ${cursor + 1}`);
          if (l[0] === ' ') result.push(body);
          cursor++;
        }
        i++;
      }
    }
    result.push(...src.slice(cursor));
    if (from !== null && from !== to) delete out[from];
    if (to !== null) out[to] = result.join('\n');
  }
  return out;
}

/**
 * @param {Record<string, string>} tree a known-good set of files: { 'src/a.js': '...' }
 * @param {{ seed?: number, count?: number, operators?: string[], diffs?: Array<{ id?: string, diff: string, why?: string }>, prefix?: string }} [opts]
 *   `text` mutates the content of each file with the text operators; `diffs` adds one mutant per diff
 * @returns {Array<{ id: string, candidate: Record<string, string>, why: string, op: string }>}
 */
export function mutateTree(tree, { seed = 1, count, operators = ['delete-file', 'truncate-file'], diffs = [], prefix = 'tree' } = {}) {
  for (const o of operators) if (!TREE_OPERATORS.includes(o)) throw new TypeError(`unknown tree operator "${o}" (use ${TREE_OPERATORS.join(', ')})`);
  const files = Object.keys(tree).sort();
  const sites = [];
  for (const f of files) {
    if (operators.includes('delete-file')) sites.push({ op: 'delete-file', why: `delete-file ${f}`, make: () => { const t = { ...tree }; delete t[f]; return t; } });
    if (operators.includes('truncate-file') && tree[f].length) {
      const keep = Math.floor(tree[f].length / 2);
      sites.push({ op: 'truncate-file', why: `truncate-file ${f}: ${tree[f].length} → ${keep} characters`, make: () => ({ ...tree, [f]: tree[f].slice(0, keep) }) });
    }
    if (operators.includes('text')) for (const m of mutateText(tree[f])) sites.push({ op: m.op, why: `${f}: ${m.why}`, make: () => ({ ...tree, [f]: m.candidate }) });
  }
  diffs.forEach((d, k) => sites.push({ op: 'apply-diff', why: d.why ? `apply-diff: ${d.why}` : `apply-diff #${k + 1}`, make: () => applyUnifiedDiff(tree, d.diff) }));
  return pick(sites, seed, count).map((s, i) => ({ id: `${prefix}-${String(i + 1).padStart(3, '0')}-${s.op}`, candidate: s.make(), why: s.why, op: s.op }));
}
