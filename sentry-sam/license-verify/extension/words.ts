// SPDX-License-Identifier: FSL-1.1-MIT
/** Plain-English licence messages for the options page. Pure. */
import { PLANS, UPDATE_REFRESH } from '../src/plans';
import type { LicenceStatus } from '../src/verify';

export const STILL_WARNS = 'Sam still warns you about dangerous emails.';

/** "10 December 2026" style, for a YYYY-MM-DD (UTC) date. */
export function longDate(iso: string | undefined): string {
  if (!iso) return '';
  const ms = Date.parse(`${iso}T00:00:00Z`);
  if (!Number.isFinite(ms)) return iso;
  return new Date(ms).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' });
}

/** "Refresh for $15" (the price in plans.ts); "Refresh your updates" if that price is ever emptied (never a made-up price). */
export function refreshWords(): string {
  return UPDATE_REFRESH.displayPrice ? `Refresh for ${UPDATE_REFRESH.displayPrice}` : 'Refresh your updates';
}

/** The status line for a saved state (or for the trial when no key is saved). */
export function statusWords(s: LicenceStatus | null): string {
  if (!s) return `Sam could not read the key details just now. ${STILL_WARNS}`;
  switch (s.state) {
    case 'licensed':
      return `Sam is fully on until ${longDate(s.expiresAt ?? s.updatesUntil)}.`;
    case 'trial': {
      const n = s.trialDaysLeft ?? 0;
      return `Your free trial has ${n} ${n === 1 ? 'day' : 'days'} left.`;
    }
    case 'updates_ended':
      return `Your updates ended on ${longDate(s.updatesUntil)}. ${STILL_WARNS} ${refreshWords()} to turn the extras back on.`;
    case 'expired':
      if (s.reason === 'key_expired') return `This key has expired. ${STILL_WARNS}`;
      return `Your free trial has ended. ${STILL_WARNS} Add a key to turn the extras back on.`;
    case 'invalid':
      return keyProblemWords(s);
    default:
      return '';
  }
}

/** Why a typed key was not accepted. */
export function keyProblemWords(s: LicenceStatus | null): string {
  if (!s) return 'Sam could not check that key just now. Please try again.';
  if (s.reason === 'typo') return "That key doesn't look right. Check for a typo.";
  if (s.reason === 'clock') return "That key isn't valid yet. Check the date on this computer.";
  if (s.state === 'expired' && s.reason === 'key_expired') return `This key has expired. ${STILL_WARNS}`;
  return "That key isn't valid.";
}

/** One extra line for one-time keys: the version on this computer keeps working after the date. */
export function licensedDetail(s: LicenceStatus | null): string {
  if (!s || s.state !== 'licensed' || !s.plan) return '';
  const plan = PLANS[s.plan];
  const who = s.buyerLabel ? ` for ${s.buyerLabel}` : '';
  const seats = `${s.seats ?? plan.seats ?? 1} ${(s.seats ?? 1) === 1 ? 'computer' : 'computers'}`;
  if (plan.kind === 'one-time') return `${plan.name}${who}, ${seats}. Updates are included until that date.`;
  return `${plan.name}${who}, ${seats}.`;
}
