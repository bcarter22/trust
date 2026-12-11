// SPDX-License-Identifier: MIT
// Scan a profile for personal data that should never be served to anyone's AI assistant:
// phone numbers, street addresses, postal codes, salary or rates, and email addresses other than the
// one contact address. Results name the FIELD and the RULE only, never the text that matched, so the
// output is safe to paste into a CI log or an issue.

/** @typedef {'phone' | 'street-address' | 'postal-code' | 'salary' | 'extra-email' | 'denylist'} Rule */

const URLS = /\bhttps?:\/\/\S+/gi;
const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
/* a run of digits with phone punctuation, counted by digits so years and year ranges never match */
const PHONE_RUN = /\+?\(?\d[\d\s().-]{6,}\d/g;
const STREET = /\b\d{1,6}[A-Z]?\s+(?:[A-Z][\w.'-]*\s+){0,4}(?:street|st|avenue|ave|road|rd|boulevard|blvd|lane|ln|drive|dr|court|ct|way|place|pl|terrace|parkway|pkwy|highway|hwy|square|sq)\b\.?/i;
const UNIT_OR_BOX = /\b(?:apt|apartment|suite|ste|unit)\s*#?\s*\d+|\bp\.?\s?o\.?\s?box\s+\d+/i;
const POSTAL = [
  /\b\d{5}-\d{4}\b/, // US ZIP+4
  /(?:^|[\s,])[A-Z]{2}\s+\d{5}\b/, // "NJ 08540"
  /\bzip(?:\s*code)?\s*:?\s*\d{5}\b/i,
  /\b[A-Z]{1,2}\d[A-Z\d]?\s+\d[A-Z]{2}\b/, // UK postcode
  /\b[ABCEGHJ-NPRSTVXY]\d[ABCEGHJ-NPRSTV-Z]\s?\d[ABCEGHJ-NPRSTV-Z]\d\b/, // Canadian postal code
];
const SALARY_WORDS = /\b(?:salary|salaries|compensation|pay rate|hourly rate|day rate|daily rate|per hour|per annum|per year|\/\s?(?:hr|hour|yr|year|day)\b|k\s?\/\s?yr|ote)\b/i;
const MONEY = /(?:[$€£¥₹]\s?\d|\b\d[\d,.]*\s?(?:usd|eur|gbp|k\s?(?:usd|eur|gbp)))/i;
const SALARY_KEYS = /salary|compensation|wage|income|^pay|rate$/i;

/** @param {string} s */
const digitsIn = (s) => (s.match(/\d/g) ?? []).length;

/**
 * Every string value in a profile, with its field path (skills[0].items[2]).
 * @param {unknown} value
 * @param {string} [path]
 * @returns {Array<[string, string]>}
 */
export function strings(value, path = '') {
  if (typeof value === 'string') return [[path || '(root)', value]];
  if (Array.isArray(value)) return value.flatMap((v, k) => strings(v, `${path}[${k}]`));
  if (value && typeof value === 'object') return Object.entries(value).flatMap(([k, v]) => strings(v, path ? `${path}.${k}` : k).concat(SALARY_KEYS.test(k) ? [[path ? `${path}.${k}` : k, '\u0000salary-key']] : []));
  return [];
}

/**
 * Read a denylist file's text: one term per line; blank lines and lines starting with # are ignored.
 * @param {string} text
 */
export function parseDenylist(text) {
  return text.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
}

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * @param {unknown} profile
 * @param {{ denylist?: string[], allowEmail?: string }} [opts] allowEmail defaults to profile.contact.email
 * @returns {Array<{ field: string, rule: Rule }>}
 */
export function scanProfile(profile, { denylist = [], allowEmail } = {}) {
  const allowed = (allowEmail ?? /** @type {any} */ (profile)?.contact?.email ?? '').toLowerCase();
  const deny = denylist.map((t) => new RegExp(`(?:^|[^\\p{L}\\p{N}])${escapeRe(t)}(?:$|[^\\p{L}\\p{N}])`, 'iu'));
  /** @type {Array<{ field: string, rule: Rule }>} */
  const hits = [];
  const add = (field, rule) => { if (!hits.some((h) => h.field === field && h.rule === rule)) hits.push({ field, rule }); };

  for (const [field, raw] of strings(profile)) {
    if (field.endsWith('$schema')) continue;
    if (raw === '\u0000salary-key') { add(field, 'salary'); continue; }
    for (const re of deny) if (re.test(raw)) add(field, 'denylist');
    for (const m of raw.match(EMAIL) ?? []) if (m.toLowerCase() !== allowed) add(field, 'extra-email');
    /* URLs and the allowed address carry digits and dots that are not personal data */
    const s = raw.replace(URLS, ' ').replace(EMAIL, ' ');
    for (const m of s.match(PHONE_RUN) ?? []) {
      const d = digitsIn(m);
      const t = m.trim();
      /* years, year ranges, dates and grouped counts (1,000,000) are not phone numbers */
      const notPhone = /^\(?\d{4}\)?\s*[-–—]\s*\(?\d{4}\)?$/.test(t) || /^\d{4}(-\d{2}){0,2}$/.test(t) || /^\d{1,3}(,\d{3})+(\.\d+)?$/.test(t);
      if (d >= 7 && d <= 15 && !notPhone) { add(field, 'phone'); break; }
    }
    if (STREET.test(s) || UNIT_OR_BOX.test(s)) add(field, 'street-address');
    if (POSTAL.some((re) => re.test(s))) add(field, 'postal-code');
    if (SALARY_WORDS.test(s) || MONEY.test(s)) add(field, 'salary');
  }
  return hits;
}
