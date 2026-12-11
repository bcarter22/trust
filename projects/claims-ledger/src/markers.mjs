// SPDX-License-Identifier: MIT
// Marker syntax:
//   [[293|tests.total]]            show "293"; the ledger entry tests.total must hold the value 293
//   [[~290|tests.total|approx]]    a format flag: approx, floor, compact (see figures.mjs)
//   [[#2026]]                      an escape: this is not a claim (a year, a version, a model number)
// A marker key is letters, digits, ".", "_" and "-", starting with a letter or digit.

export const MARKER = /\[\[(?:#([^[\]|\n]+)|([^[\]|\n]+)\|([A-Za-z0-9][\w.-]*)(?:\|([a-z]+))?)\]\]/g;

/**
 * @param {string} text
 * @returns {Array<{ index: number, length: number, shown: string, key: string | null, format: string | null }>}
 *   key null = an escape
 */
export function findMarkers(text) {
  return [...text.matchAll(MARKER)].map((m) => ({
    index: m.index,
    length: m[0].length,
    shown: m[1] ?? m[2],
    key: m[1] !== undefined ? null : m[3],
    format: m[4] ?? null,
  }));
}

/** 1-based line and column of an offset */
export function position(text, index) {
  let line = 1; let last = -1;
  for (let i = text.indexOf('\n'); i !== -1 && i < index; i = text.indexOf('\n', i + 1)) { line++; last = i; }
  return { line, col: index - last };
}
