// SPDX-License-Identifier: MIT
// The build rules. Every problem carries file:line:col.
//   figure-outside-marker  a number in visible text that is not inside a marker (or an ignore pattern)
//   unknown-key            a marker names a key the ledger doesn't have
//   stale-entry            a ledger entry no marker uses
//   shown-mismatch         the shown text disagrees with the ledger value (or uses an unknown format)
//   old-entry (warning)    an entry's date is older than maxAgeDays
import { compileIgnore, findFigures, mismatch } from './figures.mjs';
import { typeOf, views } from './extract.mjs';
import { findMarkers, position } from './markers.mjs';
import { keyLine, validateLedger } from './ledger.mjs';

/**
 * @typedef {{ file: string, line: number, col: number, rule: string, message: string }} Problem
 * @typedef {{ ignore?: string[], tolerance?: number, maxAgeDays?: number }} Config
 */

export const CONFIG_FIELDS = new Set(['ignore', 'tolerance', 'maxAgeDays']);

/** @param {unknown} c @returns {string[]} */
export function validateConfig(c) {
  if (c === undefined) return [];
  if (!c || typeof c !== 'object' || Array.isArray(c)) return ['config must be an object'];
  const out = [];
  for (const k of Object.keys(c)) if (!CONFIG_FIELDS.has(k)) out.push(`unknown config field "${k}"`);
  if ('tolerance' in c && !(typeof c.tolerance === 'number' && c.tolerance >= 0 && c.tolerance < 1)) out.push('tolerance must be a number from 0 to below 1');
  if ('maxAgeDays' in c && !(Number.isInteger(c.maxAgeDays) && c.maxAgeDays > 0)) out.push('maxAgeDays must be a whole number above 0');
  if ('ignore' in c) { try { compileIgnore(c.ignore); } catch (e) { out.push(e.message); } }
  return out;
}

/**
 * Scan one file: its markers (with where each sits) and its unmarked figures.
 * @param {string} path
 * @param {string} text
 * @param {RegExp[]} ignore
 * @param {string | null} [type] defaults to the type the file extension names
 */
export function scanFile(path, text, ignore, type = typeOf(path)) {
  if (!type) throw new TypeError(`${path}: unsupported file type (markdown, html, astro, json, js/ts or txt)`);
  const v = views(text, type);
  const markers = findMarkers(v.markerText).map((m) => ({ ...m, inText: v.text.slice(m.index, m.index + m.length) === v.markerText.slice(m.index, m.index + m.length), ...position(text, m.index) }));
  const chars = v.text.split('');
  for (const m of markers) for (let i = m.index; i < m.index + m.length; i++) if (chars[i] !== '\n') chars[i] = ' ';
  const figures = findFigures(chars.join(''), ignore).map((f) => ({ ...f, ...position(text, f.index) }));
  return { type, markers, figures };
}

/**
 * @param {{ files: Array<{ path: string, text: string }>, ledger: unknown, ledgerPath?: string, ledgerText?: string, config?: Config, now?: Date }} input
 * @returns {{ errors: Problem[], warnings: Problem[], uses: Map<string, Array<{ file: string, line: number, shown: string }>> }}
 */
export function check({ files, ledger, ledgerPath = 'claims.json', ledgerText = '', config = {}, now = new Date() }) {
  const errors = []; const warnings = [];
  const uses = new Map();
  const at = (file, line, col, rule, message) => ({ file, line, col, rule, message });
  const bad = [...validateLedger(ledger), ...validateConfig(config)];
  if (bad.length) return { errors: bad.map((m) => at(ledgerPath, 1, 1, 'ledger-invalid', m)), warnings, uses };
  const ignore = compileIgnore(config.ignore);
  const tolerance = config.tolerance ?? 0.1;

  for (const f of files) {
    const s = scanFile(f.path, f.text, ignore);
    for (const fig of s.figures) errors.push(at(f.path, fig.line, fig.col, 'figure-outside-marker', `"${fig.text}" has no ledger marker (write [[${fig.text}|some.key]], or [[#${fig.text}]] if it is not a claim)`));
    for (const m of s.markers) {
      if (m.key === null) continue;
      const entry = ledger[m.key];
      if (!entry) { errors.push(at(f.path, m.line, m.col, 'unknown-key', `marker key "${m.key}" is not in the ledger`)); continue; }
      const why = mismatch(m.shown, entry.value, m.format ?? 'exact', tolerance);
      if (why) errors.push(at(f.path, m.line, m.col, 'shown-mismatch', `${m.key}: ${why}`));
      if (!uses.has(m.key)) uses.set(m.key, []);
      uses.get(m.key).push({ file: f.path, line: m.line, shown: m.shown });
    }
  }
  for (const [key, e] of Object.entries(ledger)) {
    const line = keyLine(ledgerText, key);
    if (!uses.has(key)) errors.push(at(ledgerPath, line, 1, 'stale-entry', `ledger entry "${key}" is not used by any marker`));
    if (config.maxAgeDays) {
      const age = Math.floor((now.getTime() - Date.parse(`${e.date}T00:00:00Z`)) / 86400000);
      if (age > config.maxAgeDays) warnings.push(at(ledgerPath, line, 1, 'old-entry', `"${key}" was last sourced ${age} days ago (limit ${config.maxAgeDays})`));
    }
  }
  const order = (a, b) => a.file.localeCompare(b.file) || a.line - b.line || a.col - b.col;
  return { errors: errors.sort(order), warnings: warnings.sort(order), uses };
}

/** @param {Problem} p */
export const formatProblem = (p) => `${p.file}:${p.line}:${p.col}  ${p.rule}  ${p.message}`;
