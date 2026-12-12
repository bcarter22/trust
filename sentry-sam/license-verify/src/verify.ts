// SPDX-License-Identifier: FSL-1.1-MIT
/**
 * verify(): pure and deterministic. No clock, no storage, no network: the caller passes the time,
 * the build date and the recorded trial start. docs/LICENSING.md explains every state.
 *
 * Precedence:
 *   1. A key was given:
 *        unreadable (bad check, bad characters, bad length)  -> 'invalid', reason 'typo'
 *        no usable public key in this build                  -> 'invalid', reason 'no_public_key'
 *        bad signature / unknown version / bad fields        -> 'invalid', reason 'bad_signature' | 'unsupported_version' | 'malformed'
 *        issued more than CLOCK_SKEW_DAYS after "today"      -> 'invalid', reason 'clock'
 *        yearly key past its expiresAt day                   -> 'expired', reason 'key_expired'
 *        this build's date is after updatesUntil             -> 'updates_ended'
 *        otherwise                                           -> 'licensed'
 *   2. No key:
 *        within TRIAL_DAYS of the recorded trial start       -> 'trial' (trialDaysLeft 1..TRIAL_DAYS)
 *        otherwise (no recorded start counts as over)        -> 'expired', reason 'trial_over' (or 'trial_clock')
 *
 * `extras` is the one gating answer: true when the key is 'licensed', or while the free trial is
 * still running (a bad or expired key never takes away the trial). The "Do not open" warning
 * never depends on any of this.
 */
import { verifyAsync } from '@noble/ed25519';
import { DAY_MS, dayFromIso, dayOf } from './dates.ts';
import { decodePayload, parseKey, signedMessage, type LicencePayload } from './format.ts';
import { FAIR_START_TRIAL_DAYS, TRIAL_DAYS, type PlanId } from './plans.ts';

/** The two trial lengths, re-exported so the extension's gate needs only this module. */
export { FAIR_START_TRIAL_DAYS, TRIAL_DAYS };

export type LicenceState = 'trial' | 'licensed' | 'updates_ended' | 'expired' | 'invalid';
export type LicenceReason =
  | 'no_key'
  | 'typo'
  | 'no_public_key'
  | 'bad_signature'
  | 'unsupported_version'
  | 'malformed'
  | 'clock'
  | 'key_expired'
  | 'trial_over'
  | 'trial_clock'
  | 'bad_build_date';

export interface LicenceStatus {
  state: LicenceState;
  reason?: LicenceReason;
  /** Extras (explanations for "Be careful", first-time-sender notes, future extras) are on. */
  extras: boolean;
  plan?: PlanId;
  seats?: number;
  keyId?: string;
  issuedAt?: string;
  updatesUntil?: string;
  expiresAt?: string;
  buyerLabel?: string;
  /** Whole days of free trial left (1..30) while it runs, 0 after. Absent when not worked out. */
  trialDaysLeft?: number;
  /** When the trial ends (epoch ms), when a trial start was given. */
  trialEndsAt?: number;
}

/** How far the computer's clock may lag the key's issue date (a key bought "tomorrow" in another time zone). */
export const CLOCK_SKEW_DAYS = 2;
const CLOCK_SKEW_MS = CLOCK_SKEW_DAYS * DAY_MS;

/** 64 hex characters -> 32 bytes; anything else (the placeholder included) -> null. */
export function parsePublicKey(pk: string | Uint8Array): Uint8Array | null {
  if (pk instanceof Uint8Array) return pk.length === 32 ? pk : null;
  const s = String(pk ?? '').trim();
  if (!/^[0-9a-fA-F]{64}$/.test(s)) return null;
  const out = new Uint8Array(32);
  for (let i = 0; i < 32; i++) out[i] = parseInt(s.slice(i * 2, i * 2 + 2), 16);
  return out;
}

/**
 * The trial length to use: TRIAL_DAYS unless the caller asks for another whole number of days, which
 * is kept between 1 and FAIR_START_TRIAL_DAYS (so no input can make a trial longer than that).
 */
export function trialLength(trialDays?: number): number {
  if (typeof trialDays !== 'number' || !Number.isFinite(trialDays)) return TRIAL_DAYS;
  return Math.min(FAIR_START_TRIAL_DAYS, Math.max(1, Math.floor(trialDays)));
}

/**
 * The free trial on its own. No recorded start means no trial (fail closed for extras): callers
 * record the start on first install and pass it in. `trialDays` defaults to TRIAL_DAYS (see trialLength).
 */
export function trialStatus(now: number, trialStart?: number, trialDays?: number): { running: boolean; daysLeft: number; endsAt?: number; clock: boolean } {
  if (typeof trialStart !== 'number' || !Number.isFinite(trialStart)) return { running: false, daysLeft: 0, clock: false };
  const start = trialStart;
  const days = trialLength(trialDays);
  const endsAt = start + days * DAY_MS;
  // The clock was moved back to before the recorded start (beyond a small skew): no trial. This can
  // only shorten a trial, never lengthen it, and it never ends later than start + its length.
  if (now < start - CLOCK_SKEW_MS) return { running: false, daysLeft: 0, endsAt, clock: true };
  if (now >= endsAt) return { running: false, daysLeft: 0, endsAt, clock: false };
  const daysLeft = Math.min(days, Math.ceil((endsAt - now) / DAY_MS));
  return { running: true, daysLeft, endsAt, clock: false };
}

function withTrial(base: Omit<LicenceStatus, 'extras'>, now: number, trialStart?: number, trialDays?: number): LicenceStatus {
  const t = trialStatus(now, trialStart, trialDays);
  return { ...base, extras: base.state === 'licensed' || t.running, trialDaysLeft: t.daysLeft, ...(t.endsAt !== undefined ? { trialEndsAt: t.endsAt } : {}) };
}

const keyFields = (p: LicencePayload): Partial<LicenceStatus> => ({
  plan: p.plan,
  seats: p.seats,
  keyId: p.keyId,
  issuedAt: p.issuedAt,
  updatesUntil: p.updatesUntil,
  ...(p.expiresAt ? { expiresAt: p.expiresAt } : {}),
  ...(p.buyerLabel ? { buyerLabel: p.buyerLabel } : {}),
});

/**
 * Check a key. `now` and `trialStart` are epoch ms; `buildDate` is this build's date (YYYY-MM-DD).
 * Never throws for bad input: every problem becomes a state.
 */
export async function verify(
  key: string | null | undefined,
  publicKey: string | Uint8Array,
  now: number,
  buildDate: string,
  trialStart?: number,
  trialDays?: number,
): Promise<LicenceStatus> {
  const text = typeof key === 'string' ? key : '';
  const parsed = parseKey(text);
  if (!parsed.ok && parsed.reason === 'empty') {
    const t = trialStatus(now, trialStart, trialDays);
    const ends = t.endsAt !== undefined ? { trialEndsAt: t.endsAt } : {};
    if (t.running) return { state: 'trial', extras: true, trialDaysLeft: t.daysLeft, ...ends };
    return { state: 'expired', reason: t.clock ? 'trial_clock' : 'trial_over', extras: false, trialDaysLeft: 0, ...ends };
  }
  if (!parsed.ok) return withTrial({ state: 'invalid', reason: 'typo' }, now, trialStart, trialDays);

  const pub = parsePublicKey(publicKey);
  if (!pub) return withTrial({ state: 'invalid', reason: 'no_public_key' }, now, trialStart, trialDays);

  let good = false;
  try {
    good = await verifyAsync(parsed.signature, signedMessage(parsed.payloadBytes), pub, { zip215: false });
  } catch {
    good = false;
  }
  if (!good) return withTrial({ state: 'invalid', reason: 'bad_signature' }, now, trialStart, trialDays);

  const decoded = decodePayload(parsed.payloadBytes);
  if (!decoded.ok) return withTrial({ state: 'invalid', reason: decoded.reason }, now, trialStart, trialDays);
  const p = decoded.payload;
  const fields = keyFields(p);

  const today = dayOf(now);
  const issued = dayFromIso(p.issuedAt) ?? 0;
  if (issued > today + CLOCK_SKEW_DAYS) return withTrial({ state: 'invalid', reason: 'clock', ...fields }, now, trialStart, trialDays);

  if (p.expiresAt !== undefined) {
    const exp = dayFromIso(p.expiresAt) ?? 0;
    if (today > exp) return withTrial({ state: 'expired', reason: 'key_expired', ...fields }, now, trialStart, trialDays);
  }

  const build = dayFromIso(buildDate);
  if (build === null) return withTrial({ state: 'invalid', reason: 'bad_build_date', ...fields }, now, trialStart, trialDays);
  const until = dayFromIso(p.updatesUntil) ?? 0;
  if (build > until) return withTrial({ state: 'updates_ended', ...fields }, now, trialStart, trialDays);

  return { state: 'licensed', extras: true, ...fields };
}
