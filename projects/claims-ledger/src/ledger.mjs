// SPDX-License-Identifier: MIT
// The ledger: claims.json maps each key to { value, source, date, note? }. Strict: unknown fields fail.

export const KEY = /^[A-Za-z0-9][\w.-]*$/;
const FIELDS = new Set(['value', 'source', 'date', 'note']);

/** @param {string} s */
export function isDate(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

/**
 * @param {unknown} ledger parsed claims.json
 * @returns {string[]} problems; empty when valid
 */
export function validateLedger(ledger) {
  if (!ledger || typeof ledger !== 'object' || Array.isArray(ledger)) return ['the ledger must be a JSON object of key → entry'];
  const out = [];
  for (const [key, e] of Object.entries(ledger)) {
    if (!KEY.test(key)) { out.push(`${key}: keys are letters, digits, ".", "_" and "-"`); continue; }
    if (!e || typeof e !== 'object' || Array.isArray(e)) { out.push(`${key}: an entry must be an object`); continue; }
    for (const f of Object.keys(e)) if (!FIELDS.has(f)) out.push(`${key}: unknown field "${f}"`);
    if (typeof e.value !== 'number' || !Number.isFinite(e.value)) out.push(`${key}: value must be a number`);
    if (typeof e.source !== 'string' || !e.source.trim()) out.push(`${key}: source must be a non-empty string (a URL, a command, a document)`);
    if (!isDate(e.date)) out.push(`${key}: date must be a real date written YYYY-MM-DD`);
    if ('note' in e && typeof e.note !== 'string') out.push(`${key}: note must be a string`);
  }
  return out;
}

/** line of a key in the ledger's own text, for file:line output */
export function keyLine(ledgerText, key) {
  const i = ledgerText.indexOf(JSON.stringify(key));
  return i < 0 ? 1 : ledgerText.slice(0, i).split('\n').length;
}
