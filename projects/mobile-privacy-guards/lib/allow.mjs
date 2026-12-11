// SPDX-License-Identifier: MIT
// Reading allowlist files strictly: unknown fields and missing reasons are errors, not warnings.
import { readFileSync } from 'node:fs';

export class ConfigError extends Error {}

/** Parse a JSON file, or throw ConfigError naming the file. */
export function readJson(file) {
  let text;
  try { text = readFileSync(file, 'utf8'); } catch (e) { throw new ConfigError(`${file}: cannot read (${e.code || e.message})`); }
  try { return JSON.parse(text); } catch (e) { throw new ConfigError(`${file}: not valid JSON (${e.message})`); }
}

/**
 * Check one object's fields. Returns problems (strings).
 * @param {unknown} obj
 * @param {string} where
 * @param {Record<string, 'string' | 'string?' | 'object' | 'object?' | 'array' | 'array?'>} shape
 */
export function fields(obj, where, shape) {
  const p = [];
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return [`${where}: must be an object`];
  for (const k of Object.keys(obj)) if (!(k in shape) && k !== '_readme') p.push(`${where}: unknown field "${k}"`);
  for (const [k, t] of Object.entries(shape)) {
    const optional = t.endsWith('?');
    const type = optional ? t.slice(0, -1) : t;
    if (!(k in obj)) { if (!optional) p.push(`${where}: missing "${k}"`); continue; }
    const v = obj[k];
    const ok = type === 'array' ? Array.isArray(v) : type === 'object' ? v && typeof v === 'object' && !Array.isArray(v) : typeof v === type;
    if (!ok) p.push(`${where}: "${k}" must be ${type === 'array' ? 'an array' : `a ${type}`}`);
    else if (type === 'string' && !v.trim()) p.push(`${where}: "${k}" is empty`);
  }
  return p;
}

/** A path glob: `*` matches within one folder, `**` across folders. Paths use forward slashes. */
export function globToRegExp(glob) {
  let re = '';
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === '*' && glob[i + 1] === '*') { re += '.*'; i++; if (glob[i + 1] === '/') i++; }
    else if (c === '*') re += '[^/]*';
    else if (c === '?') re += '[^/]';
    else re += c.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`^${re}$`);
}

export const toPosix = (p) => p.split('\\').join('/');
