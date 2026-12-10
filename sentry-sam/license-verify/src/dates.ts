// SPDX-License-Identifier: FSL-1.1-MIT
/**
 * Dates in keys are UTC day numbers: whole days since 1970-01-01 (UTC), stored as 16 bits
 * (good until 2149). The API speaks ISO dates (YYYY-MM-DD); times are passed in as epoch ms.
 */

export const DAY_MS = 24 * 60 * 60 * 1000;
export const MAX_DAY = 0xffff;

const ISO = /^(\d{4})-(\d{2})-(\d{2})$/;

/** 'YYYY-MM-DD' -> day number, or null if it is not a real calendar date. */
export function dayFromIso(iso: string): number | null {
  const m = ISO.exec(iso);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const ms = Date.UTC(y, mo - 1, d);
  const back = new Date(ms);
  if (back.getUTCFullYear() !== y || back.getUTCMonth() !== mo - 1 || back.getUTCDate() !== d) return null;
  return Math.floor(ms / DAY_MS);
}

/** day number -> 'YYYY-MM-DD'. */
export function isoFromDay(day: number): string {
  return new Date(day * DAY_MS).toISOString().slice(0, 10);
}

/** epoch ms -> UTC day number. */
export const dayOf = (ms: number): number => Math.floor(ms / DAY_MS);

/** epoch ms -> 'YYYY-MM-DD' (UTC). */
export const isoOf = (ms: number): string => isoFromDay(dayOf(ms));

/**
 * Add whole calendar years to an ISO date (UTC). 29 February rolls to 1 March in a year
 * without one, as Date.UTC does.
 */
export function addYears(iso: string, years: number): string {
  const day = dayFromIso(iso);
  if (day === null) throw new Error(`not a date: ${iso}`);
  const d = new Date(day * DAY_MS);
  return isoOf(Date.UTC(d.getUTCFullYear() + years, d.getUTCMonth(), d.getUTCDate()));
}
