// SPDX-License-Identifier: FSL-1.1-MIT
/**
 * Licence gating for Sam's own pages (side panel, options). The ONE place the UI asks "are the
 * extras on?". It is presentation only: the detection engine, its inputs and its verdicts never
 * depend on this, and the Gmail content script never loads it.
 *
 * Policy when anything goes wrong (storage error, bad data, licence code throwing):
 *   - safety features fail OPEN: "Do not open" is always shown in full (it never consults this);
 *   - extras fail CLOSED: extras are hidden.
 * A licence problem is never shown as "Sam couldn't check" and never hides a verdict.
 *
 * Checking a key is local: Ed25519 signature check on this computer. No network, ever.
 */
import { browser } from 'wxt/browser';
import { FAIR_START_TRIAL_DAYS, TRIAL_DAYS, verify, type LicenceStatus } from '../src/verify';
import { KEYS } from '../../storage/store';
import { isFairStartMark, planTrialStart } from '../../storage/trial-start';

export interface Gate {
  /** Extras (explanations for "Be careful", first-time-sender notes, future extras) are on. */
  extras: boolean;
  /** The full licence status, or null when it could not be worked out (extras then off). */
  status: LicenceStatus | null;
  /** The saved key text ('' when none). */
  key: string;
  /** The recorded trial start (epoch ms), when known. */
  trialStart?: number;
  /** The trial's length in days: FAIR_START_TRIAL_DAYS after an early-access fair start, else TRIAL_DAYS. */
  trialDays?: number;
}

/** 30 days for an install that had its early-access fair start, 14 for everyone else. */
export function trialDaysFor(fairStart: unknown): number {
  return isFairStartMark(fairStart) ? FAIR_START_TRIAL_DAYS : TRIAL_DAYS;
}

/** What every error turns into: extras closed. ("Do not open" does not consult the gate at all.) */
export const FAIL_CLOSED_GATE: Gate = Object.freeze({ extras: false, status: null, key: '' }) as Gate;

/**
 * The free early-access build (__SAM_EARLY_ACCESS__): every feature on for everyone. No key is read
 * or checked, no trial is counted; the licence code is not used at all in that build.
 */
export const EARLY_ACCESS_GATE: Gate = Object.freeze({ extras: true, status: null, key: '' }) as Gate;

export interface GateOptions {
  now?: number;
  publicKey?: string;
  buildDate?: string;
  /** Trial length in days (default TRIAL_DAYS). */
  trialDays?: number;
}

/** Check a key (typed or saved) on this computer. Never throws. */
export async function checkKey(key: string, trialStart: number | undefined, opts: GateOptions = {}): Promise<LicenceStatus | null> {
  try {
    return await verify(key, opts.publicKey ?? __SAM_LICENSE_PUBLIC_KEY__, opts.now ?? Date.now(), opts.buildDate ?? __SAM_BUILD_DATE__, trialStart, opts.trialDays);
  } catch {
    return null;
  }
}

/** Read the saved key and trial start. Never throws: on any error, extras are off. */
export async function readGate(opts: GateOptions = {}): Promise<Gate> {
  if (__SAM_EARLY_ACCESS__) return EARLY_ACCESS_GATE;
  try {
    const got = await browser.storage.local.get([KEYS.licenceKey, KEYS.trialStart, KEYS.earlyAccess, KEYS.fairStart]);
    const rawKey = got[KEYS.licenceKey];
    const key = typeof rawKey === 'string' ? rawKey : '';
    const rawStart = got[KEYS.trialStart];
    let trialStart = typeof rawStart === 'number' && Number.isFinite(rawStart) ? rawStart : undefined;
    const now = opts.now ?? Date.now();
    // The same decision the background makes (src/storage/trial-start.ts): a missing start, or an
    // early-access install that has not had its fair start yet, starts now.
    const plan = planTrialStart({ trialStart: rawStart, earlyAccess: got[KEYS.earlyAccess], fairStart: got[KEYS.fairStart] }, now);
    if (plan.trialStart !== undefined || trialStart === undefined) {
      // Normally recorded at install or update: ask the background to record it, and count from now.
      void browser.runtime.sendMessage({ type: 'sam/ensure-trial' }).catch(() => undefined);
      trialStart = plan.trialStart ?? now;
    }
    const trialDays = trialDaysFor(plan.fairStart ?? got[KEYS.fairStart]);
    const status = await checkKey(key, trialStart, { ...opts, now, trialDays });
    if (!status) return { ...FAIL_CLOSED_GATE, key, trialStart, trialDays };
    return { extras: status.extras === true, status, key, trialStart, trialDays };
  } catch {
    return FAIL_CLOSED_GATE;
  }
}
