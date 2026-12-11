// SPDX-License-Identifier: MIT
// What counts as a figure, what is ignored, and whether a shown figure matches its ledger value.

/**
 * A figure is a number standing on its own: "293", "1,200", "4.5", "40%", "3x", "1.2k", "250 ms".
 * A digit glued to a word is an identifier, not a figure: h1, v2, mt-4, 3D, #2, /2024/, a1b2.
 * Prices count ("$5" is a figure). A number followed by "-" counts ("10-15" fails on the 10).
 */
export const FIGURE = /(?<![\p{L}\p{N}_.\-/#:@])\d[\d,]*(?:\.\d+)?(?:\s?(?:%|x|k|K|M|B|ms|s|h|min|KB|MB|GB|TB)(?![\p{L}\p{N}_]))?(?![\p{L}\p{N}_])/gu;

/**
 * Built-in ignore patterns, all on by default. Each one hides matching text from the figure check.
 * Turn them off or add your own with the `ignore` config list (names or regular-expression strings).
 */
export const PRESETS = Object.freeze({
  /** 2026-12-11, 2026-12-11T09:30Z */
  'iso-date': /\b\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?\b/g,
  /** v2, v1.4, v1.4.2-beta, 1.4.2 (three parts; "1.4" alone is a figure) */
  version: /\bv\d+(?:\.\d+){0,3}(?:-[\w.]+)?\b|\b\d+\.\d+\.\d+(?:-[\w.]+)?\b/g,
  /** Markdown ordered-list markers at the start of a line: "1. ", "2) " */
  'list-marker': /^[ \t]*\d{1,3}[.)](?=[ \t])/gm,
  /** a year with a word that says it's a date: "© 2026", "since 2019", "in 2024", "2019–2026", "2021 to present" */
  'year-in-context': /(?:©|&copy;|&#169;|&#xa9;|\(c\)|\bcopyright|\bsince|\buntil|\bin|\bfrom|\bcirca|\best\.?)\s+(?:19|20)\d{2}\b|\b(?:19|20)\d{2}\s*(?:–|—|-|to)\s*(?:(?:19|20)\d{2}|present|now|today)\b/giu,
});
export const DEFAULT_IGNORE = Object.freeze(Object.keys(PRESETS));

/**
 * @param {string[]} list preset names or regular-expression source strings
 * @returns {RegExp[]}
 */
export function compileIgnore(list = DEFAULT_IGNORE) {
  if (!Array.isArray(list)) throw new TypeError('ignore must be a list');
  return list.map((x) => {
    if (typeof x !== 'string' || !x) throw new TypeError('each ignore entry must be a preset name or a regular-expression string');
    if (Object.hasOwn(PRESETS, x)) return PRESETS[x];
    try { return new RegExp(x, 'gmu'); } catch (e) { throw new TypeError(`ignore pattern ${JSON.stringify(x)} is not a valid regular expression: ${e.message}`); }
  });
}

/** replace [start, end) with spaces, keeping newlines so line numbers stay right */
export function blank(chars, start, end) {
  for (let i = start; i < end; i++) if (chars[i] !== '\n' && chars[i] !== '\r') chars[i] = ' ';
}

/**
 * Figures in text that is not hidden by an ignore pattern.
 * @param {string} text
 * @param {RegExp[]} ignore
 * @returns {Array<{ index: number, text: string }>}
 */
export function findFigures(text, ignore) {
  const chars = text.split('');
  for (const re of ignore) for (const m of text.matchAll(new RegExp(re.source, re.flags.includes('g') ? re.flags : `${re.flags}g`))) blank(chars, m.index, m.index + m[0].length);
  const masked = chars.join('');
  return [...masked.matchAll(FIGURE)].map((m) => ({ index: m.index, text: m[0].replace(/,$/, '') }));
}

const APPROX = /(?:~|≈|\babout|\baround|\bapprox(?:\.|imately)?|\bnearly|\balmost)\s*$/iu;
const FLOOR_BEFORE = /(?:\bover|\bmore than|\bat least)\s*$/iu;
const MULT = { k: 1e3, K: 1e3, M: 1e6, B: 1e9 };
export const FORMATS = Object.freeze(['exact', 'approx', 'floor', 'compact']);

/**
 * Read the one number a marker shows.
 * @param {string} shown
 * @returns {{ n: number, decimals: number, unit: string, approx: boolean, plus: boolean } | null}
 */
export function parseShown(shown) {
  const found = [...shown.matchAll(FIGURE)];
  if (found.length !== 1) return null;
  const m = found[0];
  const raw = m[0].replace(/,$/, '');
  const num = /^\d[\d,]*(?:\.\d+)?/.exec(raw)[0];
  if (/,/.test(num) && !/^\d{1,3}(?:,\d{3})+(?:\.\d+)?$/.test(num)) return null;
  const unit = raw.slice(num.length).trim();
  const before = shown.slice(0, m.index);
  const after = shown.slice(m.index + raw.length);
  return {
    n: Number(num.replace(/,/g, '')),
    decimals: num.includes('.') ? num.split('.')[1].length : 0,
    unit,
    approx: APPROX.test(before),
    plus: /^\s*\+/.test(after) || FLOOR_BEFORE.test(before),
  };
}

/**
 * Does the shown text agree with the ledger value? null when it does, otherwise the reason.
 * exact (default): the shown number equals the value ("293", "1,200", "40%", "3x").
 * approx: "~290", "about 290": within the tolerance (default 10%).
 * floor: "290+", "over 290": the value is at least the shown number, and within the tolerance of it.
 * compact: "1.2k", "3M": the value rounded to the shown precision.
 * @param {string} shown
 * @param {number} value
 * @param {string} [format]
 * @param {number} [tolerance]
 * @returns {string | null}
 */
export function mismatch(shown, value, format = 'exact', tolerance = 0.1) {
  if (!FORMATS.includes(format)) return `unknown format "${format}" (use ${FORMATS.join(', ')})`;
  const p = parseShown(shown);
  if (!p) return `the shown text must contain exactly one number, written plainly ("${shown}")`;
  const mult = MULT[p.unit] ?? 1;
  const target = p.n * mult;
  const tol = Math.abs(value) * tolerance;
  switch (format) {
    case 'exact':
      if (p.approx) return `"${shown}" reads as approximate: add the approx format ([[${shown}|key|approx]])`;
      if (p.plus) return `"${shown}" reads as a lower bound: add the floor format`;
      if (MULT[p.unit]) return `"${shown}" is abbreviated: add the compact format`;
      return p.n === value ? null : `shows ${p.n} but the ledger value is ${value}`;
    case 'approx':
      return Math.abs(target - value) <= tol ? null : `shows about ${target} but the ledger value is ${value} (outside ±${tolerance * 100}%)`;
    case 'floor':
      if (value < target) return `shows at least ${target} but the ledger value is only ${value}`;
      return value - target <= tol ? null : `shows at least ${target}, too far below the ledger value ${value} (more than ${tolerance * 100}%)`;
    case 'compact': {
      if (!MULT[p.unit]) return `the compact format needs a k, M or B suffix ("${shown}")`;
      const f = 10 ** p.decimals;
      return Math.round((value / mult) * f) / f === p.n ? null : `shows ${p.n}${p.unit} but the ledger value ${value} rounds to ${Math.round((value / mult) * f) / f}${p.unit}`;
    }
    default: return null;
  }
}
