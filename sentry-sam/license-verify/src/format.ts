// SPDX-License-Identifier: FSL-1.1-MIT
/**
 * The key format. docs/LICENSING.md has the full spec and a worked example.
 *
 *   text  = "SAM1-" + groups of 5 of: base32(payload || signature) + 2 check characters
 *   payload (15 bytes + label), big-endian:
 *     [0]      version (high 4 bits, = 1) | plan code (low 4 bits)
 *     [1..2]   seats            uint16
 *     [3..4]   issuedAt         uint16 UTC day number
 *     [5..6]   updatesUntil     uint16 UTC day number
 *     [7..8]   expiresAt        uint16 UTC day number, 0 = none
 *     [9..14]  keyId            6 bytes
 *     [15..]   buyerLabel       0..12 ASCII bytes (first name), no length byte: it runs to the end
 *   signature = Ed25519 over (SIGN_CONTEXT || payload), 64 bytes
 */
import { bytesToSymbols, checkSymbols, symbolsToBytes, symbolsToText, textToSymbols } from './base32.ts';
import { dayFromIso, isoFromDay, MAX_DAY } from './dates.ts';
import { isPlanId, planByCode, PLANS, type PlanId } from './plans.ts';

export const KEY_VERSION = 1;
export const KEY_PREFIX = 'SAM1';
export const FIXED_LEN = 15;
export const SIG_LEN = 64;
export const LABEL_MAX = 12;
/** Domain separation: a signature over a key payload can never be reused as anything else. */
export const SIGN_CONTEXT = 'sentry-sam licence v1:';

const LABEL_RE = /^[A-Za-z][A-Za-z' -]{0,11}$/;
const KEY_ID_RE = /^[0-9a-f]{12}$/;

export interface LicencePayload {
  v: number;
  /** 12 lower-case hex characters (6 bytes). */
  keyId: string;
  plan: PlanId;
  seats: number;
  /** YYYY-MM-DD (UTC). */
  issuedAt: string;
  /** YYYY-MM-DD (UTC): the last build date this key turns the extras on for. */
  updatesUntil: string;
  /** YYYY-MM-DD (UTC): yearly (org) keys only. The last day the key works. */
  expiresAt?: string;
  /** First name only, ASCII letters, space, hyphen or apostrophe, up to 12. */
  buyerLabel?: string;
}

/** Why a payload cannot be put in a key, or '' when it can. */
export function payloadProblem(p: LicencePayload): string {
  if (p.v !== KEY_VERSION) return `v must be ${KEY_VERSION}`;
  if (!isPlanId(p.plan)) return 'unknown plan';
  const plan = PLANS[p.plan];
  if (!Number.isInteger(p.seats) || p.seats < 1 || p.seats > 0xffff) return 'seats must be 1..65535';
  if (plan.seats !== null && p.seats !== plan.seats) return `plan ${p.plan} has ${plan.seats} seat(s)`;
  if (!KEY_ID_RE.test(p.keyId)) return 'keyId must be 12 lower-case hex characters';
  const issued = dayFromIso(p.issuedAt);
  const updates = dayFromIso(p.updatesUntil);
  if (issued === null || issued < 1 || issued > MAX_DAY) return 'bad issuedAt';
  if (updates === null || updates > MAX_DAY) return 'bad updatesUntil';
  if (updates < issued) return 'updatesUntil is before issuedAt';
  if (plan.kind === 'yearly') {
    if (p.expiresAt === undefined) return `plan ${p.plan} needs expiresAt`;
    const exp = dayFromIso(p.expiresAt);
    if (exp === null || exp > MAX_DAY || exp < issued) return 'bad expiresAt';
  } else if (p.expiresAt !== undefined) {
    return `plan ${p.plan} keys do not expire`;
  }
  if (p.buyerLabel !== undefined && p.buyerLabel !== '' && !LABEL_RE.test(p.buyerLabel)) return 'buyerLabel must be a short first name (ASCII letters)';
  return '';
}

/** Canonical bytes of a payload. Throws on a payload that payloadProblem() rejects. */
export function encodePayload(p: LicencePayload): Uint8Array {
  const problem = payloadProblem(p);
  if (problem) throw new Error(`bad licence payload: ${problem}`);
  const label = p.buyerLabel ?? '';
  const out = new Uint8Array(FIXED_LEN + label.length);
  const u16 = (at: number, n: number): void => {
    out[at] = (n >> 8) & 0xff;
    out[at + 1] = n & 0xff;
  };
  out[0] = (p.v << 4) | PLANS[p.plan].code;
  u16(1, p.seats);
  u16(3, dayFromIso(p.issuedAt) ?? 0);
  u16(5, dayFromIso(p.updatesUntil) ?? 0);
  u16(7, p.expiresAt === undefined ? 0 : (dayFromIso(p.expiresAt) ?? 0));
  for (let i = 0; i < 6; i++) out[9 + i] = parseInt(p.keyId.slice(i * 2, i * 2 + 2), 16);
  for (let i = 0; i < label.length; i++) out[FIXED_LEN + i] = label.charCodeAt(i);
  return out;
}

/** Payload bytes -> payload, or a reason it is not one. */
export function decodePayload(b: Uint8Array): { ok: true; payload: LicencePayload } | { ok: false; reason: 'unsupported_version' | 'malformed' } {
  if (b.length < FIXED_LEN || b.length > FIXED_LEN + LABEL_MAX) return { ok: false, reason: 'malformed' };
  const v = (b[0] ?? 0) >> 4;
  if (v !== KEY_VERSION) return { ok: false, reason: 'unsupported_version' };
  const plan = planByCode((b[0] ?? 0) & 15);
  if (!plan) return { ok: false, reason: 'malformed' };
  const u16 = (at: number): number => ((b[at] ?? 0) << 8) | (b[at + 1] ?? 0);
  const exp = u16(7);
  let keyId = '';
  for (let i = 9; i < FIXED_LEN; i++) keyId += (b[i] ?? 0).toString(16).padStart(2, '0');
  let label = '';
  for (let i = FIXED_LEN; i < b.length; i++) label += String.fromCharCode(b[i] ?? 0);
  const payload: LicencePayload = {
    v,
    keyId,
    plan,
    seats: u16(1),
    issuedAt: isoFromDay(u16(3)),
    updatesUntil: isoFromDay(u16(5)),
    ...(exp ? { expiresAt: isoFromDay(exp) } : {}),
    ...(label ? { buyerLabel: label } : {}),
  };
  if (payloadProblem(payload)) return { ok: false, reason: 'malformed' };
  return { ok: true, payload };
}

/** The exact bytes that are signed. */
export function signedMessage(payloadBytes: Uint8Array): Uint8Array {
  const ctx = new TextEncoder().encode(SIGN_CONTEXT);
  const m = new Uint8Array(ctx.length + payloadBytes.length);
  m.set(ctx, 0);
  m.set(payloadBytes, ctx.length);
  return m;
}

/** payload bytes + signature -> the key as people see it ("SAM1-XXXXX-XXXXX-..."). */
export function formatKey(payloadBytes: Uint8Array, signature: Uint8Array): string {
  const all = new Uint8Array(payloadBytes.length + signature.length);
  all.set(payloadBytes, 0);
  all.set(signature, payloadBytes.length);
  const data = bytesToSymbols(all);
  const body = symbolsToText([...data, ...checkSymbols(data)]);
  const groups = body.match(/.{1,5}/g) ?? [];
  return [KEY_PREFIX, ...groups].join('-');
}

export type ParsedKey =
  | { ok: true; payloadBytes: Uint8Array; signature: Uint8Array }
  | { ok: false; reason: 'empty' | 'typo' };

/**
 * Forgiving read of a typed or pasted key: any case; spaces, dashes, dots, underscores and line
 * breaks ignored; I/L read as 1 and O as 0; the "SAM1" prefix optional. A wrong check, a
 * character that is not base32, or a length no key can have is a "typo", caught before any
 * signature work.
 */
export function parseKey(text: string): ParsedKey {
  let s = String(text ?? '').replace(/[\s._-]+/g, '').toUpperCase();
  if (s === '') return { ok: false, reason: 'empty' };
  // Prefix: "SAM1" (also "SAMI"/"SAML", the 1 mistyped). A v1 body always starts with "2", so this is unambiguous.
  if (/^SAM[1IL]/.test(s)) s = s.slice(4);
  if (s.length > 200) return { ok: false, reason: 'typo' };
  const symbols = textToSymbols(s);
  if (!symbols || symbols.length < 3) return { ok: false, reason: 'typo' };
  const data = symbols.slice(0, -2);
  const [c0, c1] = checkSymbols(data);
  if (symbols[symbols.length - 2] !== c0 || symbols[symbols.length - 1] !== c1) return { ok: false, reason: 'typo' };
  const bytes = symbolsToBytes(data);
  if (!bytes || bytes.length < FIXED_LEN + SIG_LEN || bytes.length > FIXED_LEN + LABEL_MAX + SIG_LEN) return { ok: false, reason: 'typo' };
  return { ok: true, payloadBytes: bytes.slice(0, bytes.length - SIG_LEN), signature: bytes.slice(bytes.length - SIG_LEN) };
}

/** The canonical spelling of a key (for storing): same as formatKey of what it parses to. */
export function normalizeKey(text: string): string | null {
  const p = parseKey(text);
  return p.ok ? formatKey(p.payloadBytes, p.signature) : null;
}
