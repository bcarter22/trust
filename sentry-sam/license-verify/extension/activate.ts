// SPDX-License-Identifier: FSL-1.1-MIT
/**
 * One-click activation (paid build only; owner decision 2026-12-11, with conditions).
 *
 * www.sentrysam.com/thanks has an "Activate Sam" button that opens
 *   chrome-extension://<id>/activate.html#<key>
 * activate.html is the ONE web-accessible file of the paid build, reachable only from
 * https://www.sentrysam.com/* (wxt.config.ts). The page:
 *   1. erases the key from the address bar (history.replaceState) before anything renders;
 *   2. checks the key on this computer (Ed25519, same check as the options page): no network;
 *   3. saves it only if it passes (licensed, or licensed with updates ended), through the background,
 *      exactly as the options page does;
 *   4. if a DIFFERENT valid key is already saved, asks before replacing it; the same key just says so.
 * It reads only the saved licence key from storage, never logs the key, and never touches Gmail.
 *
 * This file is the pure part (parsing and the decision); src/ui/Activate.tsx draws it.
 */
import { normalizeKey } from '../src/format';
import type { LicenceStatus } from '../src/verify';

/** The longest text taken from the address bar (a real key is far shorter). */
export const MAX_HASH_CHARS = 400;

/** The key text from the URL fragment: "#SAM1-..." or "#key=SAM1-..."; '' when there is none. */
export function keyFromHash(hash: string): string {
  let s = String(hash ?? '');
  if (s.startsWith('#')) s = s.slice(1);
  if (s.length > MAX_HASH_CHARS) return '';
  if (s.startsWith('key=')) s = s.slice(4);
  try {
    s = decodeURIComponent(s);
  } catch {
    return '';
  }
  return s.trim();
}

/** A key that can be saved: it checks out on this computer (as on the options page). */
export const isUsable = (s: LicenceStatus | null): boolean => s !== null && (s.state === 'licensed' || s.state === 'updates_ended');

export type Activation =
  /** Empty, mistyped, wrong signature, expired...: nothing is saved. */
  | { kind: 'bad' }
  /** This exact key is already saved. Nothing changes. */
  | { kind: 'same'; status: LicenceStatus }
  /** A different working key is saved: ask first. `key` is the new one, canonical. */
  | { kind: 'ask-replace'; key: string; status: LicenceStatus }
  /** Nothing usable saved: save the new one. */
  | { kind: 'save'; key: string; status: LicenceStatus };

/**
 * Decide what to do. `check` is the offline key check (gate.checkKey). `saved` is the key already
 * stored ('' when none). Never throws: anything odd becomes 'bad' (and nothing is saved).
 */
export async function planActivation(fromHash: string, saved: string, check: (key: string) => Promise<LicenceStatus | null>): Promise<Activation> {
  try {
    const canonical = normalizeKey(fromHash);
    if (!canonical) return { kind: 'bad' };
    const status = await check(canonical);
    if (!status || !isUsable(status)) return { kind: 'bad' };
    const current = saved ? normalizeKey(saved) : null;
    if (current === canonical) return { kind: 'same', status };
    if (current && isUsable(await check(current))) return { kind: 'ask-replace', key: canonical, status };
    return { kind: 'save', key: canonical, status };
  } catch {
    return { kind: 'bad' };
  }
}
