// SPDX-License-Identifier: FSL-1.1-MIT
/**
 * Sentry Sam plans: the ONE place plan rules and display prices live.
 *
 * Sold now: one plan, "Sentry Sam" (id `home`, 1 computer, one-time, 3 years of updates).
 * Family and org stay defined (keys for them verify) but are not sold or shown yet
 * (`available: false`). Display prices are set by the owner here; an empty price means "not
 * decided", and every screen that would show it words itself without a price. The real charge
 * amounts live in Stripe and are looked up by the website's server; the extension never needs them.
 *
 * `code` is what a key stores (4 bits). Never renumber a plan: keys already sold carry the code.
 */

export type PlanId = 'home' | 'family' | 'org';

export interface PlanDef {
  /** Stored in the key. Stable forever. 0..15. */
  code: number;
  /** Shown to people. */
  name: string;
  /** Fixed seats for one-time plans; null means "set per key" (org deals). */
  seats: number | null;
  /** one-time: pay once, updates for `updatesYears`. yearly: the key itself expires after `termYears`. */
  kind: 'one-time' | 'yearly';
  /** One-time plans: updates window after purchase, in years. */
  updatesYears: number;
  /** Yearly plans: how long a key works, in years. 0 for one-time plans. */
  termYears: number;
  /** Display price, e.g. "$39". Empty when not decided. */
  displayPrice: string;
  /** Sold and shown now. A key for an unavailable plan still verifies (support, reissues). */
  available: boolean;
}

export const PLANS: Readonly<Record<PlanId, PlanDef>> = {
  home: { code: 0, name: 'Sentry Sam', seats: 1, kind: 'one-time', updatesYears: 3, termYears: 0, displayPrice: '$39', available: true },
  family: { code: 1, name: 'Sentry Sam Family', seats: 5, kind: 'one-time', updatesYears: 3, termYears: 0, displayPrice: '', available: false },
  org: { code: 2, name: 'Sentry Sam for Organisations', seats: null, kind: 'yearly', updatesYears: 0, termYears: 1, displayPrice: '', available: false },
};

/**
 * The optional "update refresh" ($15): a new key (same plan and seats) whose updatesUntil is
 * `years` after the LATER of the refresh date and the current updatesUntil, so a refresh bought
 * early never loses time and one bought late never starts in the past. Issued by hand with
 * scripts/license-issue.mjs (`--refresh-from <current updatesUntil>`) for now; there is no Stripe
 * product for it yet.
 */
export const UPDATE_REFRESH = { name: 'Update refresh', years: 2, displayPrice: '$15' } as const;

/**
 * Products that are NOT licences: they never mint a key and the extension never checks them.
 * Listed here only so the docs and the website read prices from one place.
 */
export const ADD_ONS = {
  houseCall: { name: 'Sam House Call', kind: 'one-time setup service', displayPrice: '$49', mintsKey: false },
} as const;

/** Free trial: full features from first install, no card, nothing converts on its own. */
export const TRIAL_DAYS = 14;

/**
 * The longer trial for people who used the free early-access build (owner decision 2026-12-11,
 * option D): their trial starts at the update to a paid build and runs this many days. New installs
 * keep TRIAL_DAYS. It is also the longest trial verify() accepts.
 */
export const FAIR_START_TRIAL_DAYS = 30;

/** Where the "Buy" link goes. A plain link the person clicks; Sam itself never contacts it. */
export const BUY_URL = 'https://www.sentrysam.com/buy';

export const PLAN_IDS = Object.keys(PLANS) as PlanId[];

export function planByCode(code: number): PlanId | null {
  for (const id of PLAN_IDS) if (PLANS[id].code === code) return id;
  return null;
}

export function isPlanId(x: unknown): x is PlanId {
  return typeof x === 'string' && (PLAN_IDS as string[]).includes(x);
}
