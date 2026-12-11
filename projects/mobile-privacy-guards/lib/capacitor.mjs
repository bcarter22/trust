// SPDX-License-Identifier: MIT
// Capacitor release config: a release build must not load its UI from a server (server.url), allow
// cleartext HTTP (server.cleartext) or let the web view navigate to outside hosts (server.allowNavigation),
// unless each is allowlisted with a reason. Reads capacitor.config.json directly. For capacitor.config.ts/.js
// it reads the `server: { … }` object literal without running the file; a value it cannot read as a literal
// (a variable, a ternary, a function call) is reported as "dynamic" and fails unless allowlisted, because a
// release build could not be proved safe.
import { fields } from './allow.mjs';
import { lex } from './lex.mjs';

export const KEYS = ['server', 'server.url', 'server.cleartext', 'server.allowNavigation'];

/** @typedef {{ kind: 'absent' } | { kind: 'literal', value: unknown } | { kind: 'dynamic', text: string }} Value */

/** Read the server settings. Returns { server: Value, url: Value, cleartext: Value, allowNavigation: Value }. */
export function readServer(text, file) {
  const absent = { kind: 'absent' };
  if (/\.json$/i.test(file)) {
    const cfg = JSON.parse(text);
    const s = cfg.server;
    if (s === undefined || s === null) return { server: absent, url: absent, cleartext: absent, allowNavigation: absent };
    const lit = (v) => (v === undefined || v === null ? absent : { kind: 'literal', value: v });
    return { server: { kind: 'literal', value: s }, url: lit(s.url), cleartext: lit(s.cleartext), allowNavigation: lit(s.allowNavigation) };
  }
  const { code, strings } = lex(text, 'js');
  const byStart = new Map(strings.map((s) => [s.start, s]));
  const none = { server: absent, url: absent, cleartext: absent, allowNavigation: absent };
  const key = /(?:^|[{,\s])(?:server|(['"])\s*\1)\s*(:|,|})/g;
  let found = null;
  for (const m of code.matchAll(key)) {
    const qStart = m[1] ? m.index + m[0].indexOf(m[1]) : -1;
    if (qStart >= 0 && byStart.get(qStart)?.value !== 'server') continue;
    found = { at: m.index + m[0].length - 1, sep: m[2] };
    break;
  }
  if (!found) return none;
  const dyn = (t) => ({ kind: 'dynamic', text: t.replace(/\s+/g, ' ').trim().slice(0, 80) });
  if (found.sep !== ':') return { server: dyn('server (shorthand)'), url: absent, cleartext: absent, allowNavigation: absent };
  let i = found.at + 1;
  while (/\s/.test(code[i])) i++;
  if (code[i] !== '{') {
    const end = topLevelEnd(code, i);
    return { server: dyn(text.slice(i, end)), url: absent, cleartext: absent, allowNavigation: absent };
  }
  const close = matching(code, i);
  const props = splitTop(code, i + 1, close);
  const out = { server: { kind: 'literal', value: '{…}' }, url: absent, cleartext: absent, allowNavigation: absent };
  for (const [a, b] of props) {
    const colon = indexTop(code, ':', a, b);
    if (colon < 0) continue;
    const rawKey = code.slice(a, colon).trim();
    const keyStart = a + code.slice(a, colon).indexOf(rawKey);
    const name = /^['"]/.test(rawKey) ? byStart.get(keyStart)?.value : rawKey;
    if (!['url', 'cleartext', 'allowNavigation'].includes(name)) continue;
    out[name] = valueOf(text, code, byStart, colon + 1, b);
  }
  return out;
}

function valueOf(text, code, byStart, a, b) {
  while (a < b && /\s/.test(code[a])) a++;
  while (b > a && /\s/.test(code[b - 1])) b--;
  const t = code.slice(a, b);
  const raw = text.slice(a, b);
  if (t === 'undefined' || t === 'null') return { kind: 'absent' };
  if (t === 'true' || t === 'false') return { kind: 'literal', value: t === 'true' };
  const s = byStart.get(a);
  if (s && s.end === b && !/\$\{/.test(raw)) return { kind: 'literal', value: s.value };
  if (code[a] === '[' && matching(code, a) === b - 1) {
    const items = [];
    for (const [x, y] of splitTop(code, a + 1, b - 1)) {
      const v = valueOf(text, code, byStart, x, y);
      if (v.kind !== 'literal' || typeof v.value !== 'string') return { kind: 'dynamic', text: raw.replace(/\s+/g, ' ').slice(0, 80) };
      items.push(v.value);
    }
    return { kind: 'literal', value: items };
  }
  return { kind: 'dynamic', text: raw.replace(/\s+/g, ' ').trim().slice(0, 80) };
}

const OPEN = { '{': '}', '[': ']', '(': ')' };
function matching(code, i) {
  const stack = [];
  for (let k = i; k < code.length; k++) {
    const c = code[k];
    if (OPEN[c]) stack.push(OPEN[c]);
    else if (c === stack[stack.length - 1]) { stack.pop(); if (!stack.length) return k; }
  }
  return code.length;
}
function splitTop(code, a, b) {
  const parts = [];
  let depth = 0;
  let start = a;
  for (let k = a; k < b; k++) {
    const c = code[k];
    if (OPEN[c]) depth++;
    else if (c === '}' || c === ']' || c === ')') depth--;
    else if (c === ',' && depth === 0) { parts.push([start, k]); start = k + 1; }
  }
  if (code.slice(start, b).trim()) parts.push([start, b]);
  return parts;
}
function indexTop(code, ch, a, b) {
  let depth = 0;
  for (let k = a; k < b; k++) {
    const c = code[k];
    if (OPEN[c]) depth++;
    else if (c === '}' || c === ']' || c === ')') depth--;
    else if (c === ch && depth === 0) return k;
  }
  return -1;
}
function topLevelEnd(code, a) {
  let depth = 0;
  for (let k = a; k < code.length; k++) {
    const c = code[k];
    if (OPEN[c]) depth++;
    else if (c === '}' || c === ']' || c === ')') { if (depth === 0) return k; depth--; }
    else if (c === ',' && depth === 0) return k;
  }
  return code.length;
}

/** Validate capacitor.allow.json. */
export function readCapacitorAllow(json, where = 'capacitor.allow.json') {
  const problems = fields(json, where, { allow: 'array' });
  const entries = [];
  if (problems.length) return { problems, entries };
  json.allow.forEach((e, k) => {
    const at = `${where}: allow[${k}]`;
    const p = fields(e, at, { key: 'string', value: 'string?', reason: 'string' });
    if (p.length) { problems.push(...p); return; }
    if (!KEYS.includes(e.key)) { problems.push(`${at}: unknown key "${e.key}" (known: ${KEYS.join(', ')})`); return; }
    entries.push(e);
  });
  return { problems, entries };
}

/** @returns {{ ok: boolean, failures: string[], notes: string[] }} */
export function checkCapacitor(text, file, allowJson = { allow: [] }, { allowName } = {}) {
  const allow = readCapacitorAllow(allowJson, allowName);
  if (allow.problems.length) return { ok: false, config: true, failures: allow.problems, notes: [] };
  let s;
  try { s = readServer(text, file); } catch (e) { return { ok: false, failures: [`${file}: cannot read (${e.message})`], notes: [] }; }
  const used = new Set();
  const excused = (key, value) => {
    const k = allow.entries.findIndex((e) => e.key === key && (e.value === undefined || e.value === value));
    if (k >= 0) used.add(k);
    return k >= 0;
  };
  const failures = [];
  const dynamic = (key, v) => { if (!excused(key)) failures.push(`${file}: ${key} is set by code (${v.text}); a release build cannot be proved safe. Make it a literal, or allowlist "${key}" with a reason.`); };
  if (s.server.kind === 'dynamic') dynamic('server', s.server);
  if (s.url.kind === 'dynamic') dynamic('server.url', s.url);
  else if (s.url.kind === 'literal' && s.url.value !== '' && !excused('server.url', String(s.url.value))) failures.push(`${file}: server.url is "${s.url.value}": the app would load its UI from that server instead of the bundled files`);
  if (s.cleartext.kind === 'dynamic') dynamic('server.cleartext', s.cleartext);
  else if (s.cleartext.kind === 'literal' && s.cleartext.value === true && !excused('server.cleartext')) failures.push(`${file}: server.cleartext is true: the web view may load unencrypted HTTP`);
  if (s.allowNavigation.kind === 'dynamic') dynamic('server.allowNavigation', s.allowNavigation);
  else if (s.allowNavigation.kind === 'literal') {
    const hosts = Array.isArray(s.allowNavigation.value) ? s.allowNavigation.value : [s.allowNavigation.value];
    for (const h of hosts) if (!excused('server.allowNavigation', String(h))) failures.push(`${file}: server.allowNavigation includes "${h}": the web view may navigate there`);
  }
  const notes = allow.entries.filter((_, k) => !used.has(k)).map((e) => `allowlist entry ${e.key}${e.value ? ` = ${e.value}` : ''} matches nothing (you can drop it)`);
  return { ok: failures.length === 0, failures, notes };
}
