// SPDX-License-Identifier: FSL-1.1-MIT
/**
 * When the free trial starts, and the FAIR START for people who used the free early-access build.
 * (Owner decision, docs/decisions/2026-12-10-early-access.md; docs/LICENSING.md, "Fair start".)
 *
 *   Early-access build (__SAM_EARLY_ACCESS__ true): records `sam.earlyAccess = { since, version }`
 *   the first time it runs, and never touches the trial start (it has no trial).
 *
 *   Paid build: on install, update, browser start and (lazily) when a page reads the gate:
 *     - early-access marker present and no fair start applied yet  -> trial starts NOW (the update),
 *       and `sam.licence.fairStart` records that this happened, so it is never applied twice;
 *     - otherwise, no recorded trial start                         -> trial starts now (first install);
 *     - otherwise                                                  -> nothing changes (never moved).
 *
 * The decision is the pure function planTrialStart(); the background only applies its answer.
 * Storage only: nothing here contacts anything. This file holds no licence code (the background
 * must never import licence code; tests/unit/license-gating.test.ts checks that).
 */
import { browser } from 'wxt/browser';
import { KEYS } from './store';

/** The early-access build's version (also set in wxt.config.ts). */
export const EARLY_ACCESS_VERSION = '0.9.0';

/** Written by the early-access build. */
export interface EarlyAccessMark {
  since: number;
  version: string;
}

/** Written once by a paid build when it gave an early-access install its fair start. */
export interface FairStartMark {
  appliedAt: number;
  earlyAccessSince: number;
  fromVersion: string;
}

/** What is in storage (raw, unchecked). */
export interface TrialStored {
  trialStart?: unknown;
  earlyAccess?: unknown;
  fairStart?: unknown;
}

export interface TrialPlan {
  /** Write this as the trial start (absent = leave it as it is). */
  trialStart?: number;
  /** Write this as the fair-start record (absent = leave it as it is). */
  fairStart?: FairStartMark;
  /** Why: nothing to do, a first start, the early-access fair start, or the clock could not be trusted. */
  reason: 'none' | 'first-start' | 'fair-start' | 'restored' | 'clock';
}

/** Earliest time taken as a real clock reading (2020-01-01). A computer whose clock says earlier is not trusted to start a trial. */
export const MIN_CLOCK = Date.UTC(2020, 0, 1);

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isTime = (v: unknown): v is number => finite(v) && v >= MIN_CLOCK;

/** The early-access marker, or null when absent or not one this version understands. */
export function parseEarlyAccess(v: unknown): EarlyAccessMark | null {
  if (v === null || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  if (!isTime(o.since)) return null;
  return { since: o.since, version: typeof o.version === 'string' ? o.version.slice(0, 20) : '' };
}

/**
 * True when a fair start was ever recorded. ANY value counts (even a damaged one): a fair start
 * must never be given twice, so doubt means "already given".
 */
export const fairStartApplied = (v: unknown): boolean => v !== undefined && v !== null;

/**
 * True only for a well-formed fair-start record (it earns the longer early-access trial). A damaged
 * record still counts as "applied" above (no second fair start) but earns only the normal trial.
 */
export function isFairStartMark(v: unknown): v is FairStartMark {
  if (v === null || typeof v !== 'object') return false;
  const o = v as Record<string, unknown>;
  return isTime(o.appliedAt) && isTime(o.earlyAccessSince);
}

/** PAID build: what to write, if anything. Pure. */
export function planTrialStart(s: TrialStored, now: number): TrialPlan {
  // A clock that cannot be read, or one before 2020, starts nothing: try again at the next event.
  if (!isTime(now)) return { reason: 'clock' };
  const ea = parseEarlyAccess(s.earlyAccess);
  if (ea && !fairStartApplied(s.fairStart)) {
    // The trial starts at this update, whatever was recorded before (an early-access build never
    // records one, but a start left by anything else, even one "in the future", is replaced once).
    return { trialStart: now, fairStart: { appliedAt: now, earlyAccessSince: ea.since, fromVersion: ea.version }, reason: 'fair-start' };
  }
  if (finite(s.trialStart)) return { reason: 'none' };
  // The start was deleted but the fair-start record is still there: that record holds the start it
  // wrote, so put it back instead of granting a new trial (audit 2026-12-12 A4-1).
  if (isFairStartMark(s.fairStart) && s.fairStart.appliedAt <= now) return { trialStart: s.fairStart.appliedAt, reason: 'restored' };
  return { trialStart: now, reason: 'first-start' };
}

/** EARLY-ACCESS build: the marker to write, or null when one is already there (its first date is kept). Pure. */
export function planEarlyAccessMark(existing: unknown, now: number): EarlyAccessMark | null {
  if (parseEarlyAccess(existing)) return null;
  if (!isTime(now)) return null;
  return { since: now, version: EARLY_ACCESS_VERSION };
}

/** PAID build: read, decide, write. Returns the plan that was applied. Must run inside the background's serial(). */
export async function applyTrialStart(now: number): Promise<TrialPlan> {
  const got = await browser.storage.local.get([KEYS.trialStart, KEYS.earlyAccess, KEYS.fairStart]);
  const plan = planTrialStart({ trialStart: got[KEYS.trialStart], earlyAccess: got[KEYS.earlyAccess], fairStart: got[KEYS.fairStart] }, now);
  const writes: Record<string, unknown> = {};
  if (plan.trialStart !== undefined) writes[KEYS.trialStart] = plan.trialStart;
  if (plan.fairStart !== undefined) writes[KEYS.fairStart] = plan.fairStart;
  // One write, so the trial start and its fair-start record can never be saved apart.
  if (Object.keys(writes).length > 0) await browser.storage.local.set(writes);
  return plan;
}

/** EARLY-ACCESS build: record the marker once. */
export async function recordEarlyAccess(now: number): Promise<EarlyAccessMark | null> {
  const got = await browser.storage.local.get(KEYS.earlyAccess);
  const mark = planEarlyAccessMark(got[KEYS.earlyAccess], now);
  if (mark) await browser.storage.local.set({ [KEYS.earlyAccess]: mark });
  return mark;
}

/**
 * The background's licence step on install, update, browser start and "sam/ensure-trial".
 * `earlyAccessBuild` is the build flag; it is a parameter so tests can run both builds' paths.
 */
export async function licenceStartup(now: number, earlyAccessBuild: boolean = __SAM_EARLY_ACCESS__): Promise<void> {
  if (earlyAccessBuild) await recordEarlyAccess(now);
  else await applyTrialStart(now);
}
