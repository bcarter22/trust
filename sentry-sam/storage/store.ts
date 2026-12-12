// SPDX-License-Identifier: FSL-1.1-MIT
/**
 * Everything Sam keeps, in chrome.storage.local only. The background service worker is
 * the only writer. See PRIVACY.md for the plain-language version.
 *
 * Kept per email: a salted SHA-256 of Gmail's message id, the level, reason ids (+ a brand
 * id or bare domain), time, sender name + domain, and the subject. Never body text or links.
 */
import { senderKey } from './sender-key';
import { browser } from 'wxt/browser';
import type { HelperContact, StatusState, StoredRecord } from './types';

export const KEYS = {
  salt: 'sam.salt',
  records: 'sam.records',
  senders: 'sam.senders',
  helper: 'sam.helper',
  status: 'sam.status',
  /** Session-only timing numbers (no email content). */
  perf: 'sam.perf',
  /** The licence key the person saved (text, as typed by the seller), or absent. */
  licenceKey: 'sam.licence.key',
  /** When the free trial started (epoch ms), recorded on first install. */
  trialStart: 'sam.licence.trialStart',
  /**
   * Written only by the free early-access build: `{ since: <epoch ms>, version: '0.9.0' }`, the
   * first time that build ran. A later paid build reads it to start its free trial fairly (at the
   * update, not at the early-access install). See src/storage/trial-start.ts.
   */
  earlyAccess: 'sam.earlyAccess',
  /** Written once by a paid build when it applied that fair start: `{ appliedAt, earlyAccessSince }`. Never applied twice. */
  fairStart: 'sam.licence.fairStart',
  /**
   * SESSION storage (memory only, gone when the browser closes): which email each Gmail tab has open,
   * as salted hashes, plus that tab's account. Lets the report follow the email on screen. See ViewState.
   */
  view: 'sam.view',
  /** The person's own decisions on flagged emails: hashed id -> "I checked it" / "Sam got this wrong". */
  decisions: 'sam.decisions',
  /** Private tally of "Sam got this wrong": hashed id, rule ids, level and time only. Never sent anywhere. */
  wrong: 'sam.wrong',
} as const;

/**
 * Kept by "Forget everything": the saved key, the trial start date, and the early-access and
 * fair-start markers (no email data in any of them). Dropping the markers could restart the trial.
 */
export const LICENCE_KEYS: readonly string[] = [KEYS.licenceKey, KEYS.trialStart, KEYS.earlyAccess, KEYS.fairStart];

export const RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
export const FIRST_SEEN_GRACE_MS = 24 * 60 * 60 * 1000;
const MAX_RECORDS = 3000;
const MAX_SENDERS = 5000;
/** A sender not seen for this long is forgotten (owner's decision on audit A9-1, 2026-12-12). */
export const SENDER_RETENTION_MS = 365 * 24 * 60 * 60 * 1000;

/** When Sam first and last saw mail from one sender (ms since 1970). */
export interface SenderSeen {
  f: number;
  l: number;
}
/**
 * The sender list: "d:<salted SHA-256 of a domain>" or "a:<salted SHA-256 of a free-mailbox
 * address>" -> first and last seen. No domain or address is kept in clear.
 */
export type SenderMap = Record<string, SenderSeen>;
const HASHED_SENDER = /^[ad]:[0-9a-f]{64}$/;
const PLAIN_DOMAIN = /^(?=.{1,253}$)[a-z0-9-]+(?:\.[a-z0-9-]+)+$/;

const hex = (buf: ArrayBuffer): string =>
  Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');

export async function getSalt(): Promise<string> {
  const got = await browser.storage.local.get(KEYS.salt);
  const existing = got[KEYS.salt];
  if (typeof existing === 'string' && existing.length >= 32) return existing;
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  const salt = hex(bytes.buffer);
  await browser.storage.local.set({ [KEYS.salt]: salt });
  return salt;
}

export async function hashId(messageId: string, salt: string): Promise<string> {
  const data = new TextEncoder().encode(`${messageId}\u0000${salt}`);
  return hex(await crypto.subtle.digest('SHA-256', data));
}

export function purgeOld<T extends { ts: number }>(list: T[], now: number): T[] {
  return list.filter((r) => now - r.ts < RETENTION_MS);
}

/**
 * Unicode direction controls (LRE/RLE/PDF/LRO/RLO, the isolates, LRM/RLM, ALM). Email text could use them to
 * reorder a subject on screen ("Invoice <RLO>fdp.exe" shows as "Invoice exe.pdf"). Audit 2026-12-12 A2-1.
 */
const BIDI = /[\u202A-\u202E\u2066-\u2069\u200E\u200F\u061C]/g;
/** Text from an email as Sam stores and shows it: direction controls removed, so it reads in logical order. */
export const oneLine = (s: string): string => s.replace(BIDI, '');

const LEVELS: ReadonlySet<string> = new Set(['SAFE', 'CAREFUL', 'DANGER', 'UNCHECKED']);

/**
 * Only well-formed records (64-hex hash, a known level, a numeric time); anything else in storage is dropped,
 * never thrown on (audit 2026-12-12 B3-1). Text fields are cleaned of direction controls (A2-1), also for
 * records saved before that fix.
 */
export function validRecords(v: unknown): StoredRecord[] {
  if (!Array.isArray(v)) return [];
  const out: StoredRecord[] = [];
  for (const x of v as unknown[]) {
    if (x === null || typeof x !== 'object') continue;
    const r = x as StoredRecord;
    if (typeof r.h !== 'string' || !HASH_RE.test(r.h) || !LEVELS.has(r.level) || typeof r.ts !== 'number' || !Number.isFinite(r.ts)) continue;
    out.push({ ...r, subject: typeof r.subject === 'string' ? oneLine(r.subject) : '', fromName: typeof r.fromName === 'string' ? oneLine(r.fromName) : '', reasons: Array.isArray(r.reasons) ? r.reasons : [] });
  }
  return out;
}

export async function readRecords(): Promise<StoredRecord[]> {
  const got = await browser.storage.local.get(KEYS.records);
  return validRecords(got[KEYS.records]);
}

/** Rank so a fuller look at the same email replaces a shallower one, never the reverse. */
export const coverageRank = (c: StoredRecord['coverage']): number => (c === 'preview' ? 0 : c === 'full' ? 1 : 2);

/** Merge new records in (by hash), purge anything older than 30 days, cap the size. */
export function mergeRecords(existing: StoredRecord[], incoming: StoredRecord[], now: number): StoredRecord[] {
  const byHash = new Map<string, StoredRecord>();
  for (const r of purgeOld(existing, now)) byHash.set(r.h, r);
  for (const r of incoming) {
    const prev = byHash.get(r.h);
    if (prev && coverageRank(prev.coverage) > coverageRank(r.coverage)) continue;
    // Keep the first time Sam saw this email so "checked today" counts stay stable, but record that
    // Sam just checked it again: an opened email must move "Last check" even when its level is the same.
    const merged: StoredRecord = prev ? { ...r, ts: prev.ts, checkedAt: r.checkedAt ?? now } : r;
    // A check that could not see the account never drops the account an earlier check recorded.
    if (prev?.acct && !merged.acct) merged.acct = prev.acct;
    byHash.set(r.h, merged);
  }
  const all = [...byHash.values()].sort((a, b) => a.ts - b.ts);
  return all.length > MAX_RECORDS ? all.slice(all.length - MAX_RECORDS) : all;
}

/** Short salted hash of a Gmail account address (16 hex). The address itself is never stored in local storage. */
export async function accountHash(address: string, salt: string): Promise<string> {
  const a = address.trim().toLowerCase();
  return a.includes('@') ? (await hashId(`account:${a}`, salt)).slice(0, 16) : '';
}

/**
 * The sender list as stored, migrated and purged (see migrateSenders). If that changed anything, the
 * cleaned list is written back at once, so a 0.9.0 list with plain domains does not stay on disk.
 */
export async function readSenders(now: number = Date.now()): Promise<SenderMap> {
  const got = await browser.storage.local.get(KEYS.senders);
  const raw = got[KEYS.senders];
  if (!raw || typeof raw !== 'object') return {};
  const salt = await getSalt();
  const clean = await migrateSenders(raw, salt, now);
  if (JSON.stringify(clean) !== JSON.stringify(raw)) await browser.storage.local.set({ [KEYS.senders]: clean });
  return clean;
}

/**
 * The key a sender is remembered under, always a salted SHA-256: a company by its registrable domain
 * ("d:<hash>"), a free-mailbox sender (dana at gmail.com) by the address ("a:<hash>"), since "gmail.com"
 * alone says nothing about who wrote. '' if the address cannot be read.
 */
export async function senderStoreKey(fromAddress: string, salt: string): Promise<string> {
  const key = senderKey(fromAddress);
  if (!key) return '';
  return key.includes('@') ? `a:${await hashId(`sender:${key}`, salt)}` : `d:${await hashId(`sender-domain:${key}`, salt)}`;
}

const seen = (v: unknown): v is SenderSeen =>
  !!v && typeof v === 'object' && Number.isFinite((v as SenderSeen).f) && Number.isFinite((v as SenderSeen).l);

/**
 * Bring a stored sender list to the current form. 0.9.0 kept "example.com" -> first-seen time (and
 * "a:<hash>" for free-mailbox addresses). Plain domains become "d:<hash>"; a bare time becomes
 * { f: that time, l: now }: when the old list last saw a sender is unknown, and counting it as seen
 * now keeps regular senders from turning "new" on the update. Anything else is dropped. Idempotent.
 */
export async function migrateSenders(raw: unknown, salt: string, now: number): Promise<SenderMap> {
  const out: SenderMap = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const value: SenderSeen | null = seen(v) ? { f: v.f, l: v.l } : typeof v === 'number' && Number.isFinite(v) ? { f: v, l: now } : null;
    if (!value) continue;
    let key = '';
    if (HASHED_SENDER.test(k)) key = k;
    else if (PLAIN_DOMAIN.test(k)) key = `d:${await hashId(`sender-domain:${k}`, salt)}`;
    if (!key) continue;
    const prev = out[key];
    out[key] = prev ? { f: Math.min(prev.f, value.f), l: Math.max(prev.l, value.l) } : value;
  }
  return purgeSenders(out, now);
}

/** Forget senders not seen for SENDER_RETENTION_MS, and keep at most MAX_SENDERS (most recently seen). */
export function purgeSenders(senders: SenderMap, now: number): SenderMap {
  const keys = Object.keys(senders).filter((k) => now - (senders[k]?.l ?? 0) <= SENDER_RETENTION_MS);
  keys.sort((a, b) => (senders[b]?.l ?? 0) - (senders[a]?.l ?? 0));
  const out: SenderMap = {};
  for (const k of keys.slice(0, MAX_SENDERS).sort()) out[k] = senders[k] as SenderSeen;
  return out;
}

/** Senders first seen more than a day ago, and seen within the last 12 months, count as "known". */
export function knownSenderList(senders: SenderMap, now: number): string[] {
  return Object.keys(senders).filter((k) => {
    const s = senders[k];
    return !!s && now - s.f > FIRST_SEEN_GRACE_MS && now - s.l <= SENDER_RETENTION_MS;
  });
}

/** Note that these senders wrote now: new ones get first = last = now, known ones a new last seen. */
export function mergeSenders(senders: SenderMap, keys: string[], now: number): SenderMap {
  const out: SenderMap = { ...senders };
  for (const k of keys) {
    if (!k) continue;
    const prev = out[k];
    out[k] = prev ? { f: prev.f, l: Math.max(prev.l, now) } : { f: now, l: now };
  }
  return purgeSenders(out, now);
}

// ---------- the person's own decisions ----------

/** "I checked it - it's OK" or "Sam got this wrong". The person's decision, never Sam's verdict. */
export type DecisionKind = 'ok' | 'wrong';
export interface Decision {
  d: DecisionKind;
  ts: number;
}
export type Decisions = Record<string, Decision>;
/** One "Sam got this wrong" note: hashed id + rule ids + level + time, like the records. Nothing else. */
export interface WrongNote {
  h: string;
  level: StoredRecord['level'];
  rules: string[];
  ts: number;
}
const MAX_WRONG = 1000;
export const HASH_RE = /^[0-9a-f]{64}$/;

export async function readDecisions(): Promise<Decisions> {
  const got = await browser.storage.local.get(KEYS.decisions);
  const v = got[KEYS.decisions];
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Decisions) : {};
}

export async function readWrong(): Promise<WrongNote[]> {
  const got = await browser.storage.local.get(KEYS.wrong);
  const v = got[KEYS.wrong];
  return Array.isArray(v) ? (v as WrongNote[]) : [];
}

/**
 * Pure: record the person's decision on one flagged email. "wrong" also adds a note to the private
 * tally (rule ids from Sam's own record, never from the page that asked). Unknown email: no change.
 */
export function applyDecision(
  records: StoredRecord[],
  decisions: Decisions,
  wrong: WrongNote[],
  h: string,
  d: DecisionKind,
  now: number,
): { decisions: Decisions; wrong: WrongNote[] } | null {
  const r = records.find((x) => x.h === h);
  if (!r) return null;
  const nextWrong = wrong.filter((w) => w.h !== h);
  if (d === 'wrong') nextWrong.push({ h, level: r.level, rules: r.reasons.slice(0, 6).map((x) => x.id), ts: now });
  return { decisions: { ...decisions, [h]: { d, ts: now } }, wrong: nextWrong.slice(-MAX_WRONG) };
}

/** Pure: undo the decision on one email (and its "got this wrong" note). */
export function undoDecision(decisions: Decisions, wrong: WrongNote[], h: string): { decisions: Decisions; wrong: WrongNote[] } {
  const next = { ...decisions };
  delete next[h];
  return { decisions: next, wrong: wrong.filter((w) => w.h !== h) };
}

/** Pure: forget decisions and notes older than the 30-day retention, like the records. */
export function purgeDecisions(decisions: Decisions, wrong: WrongNote[], now: number): { decisions: Decisions; wrong: WrongNote[] } {
  const kept: Decisions = {};
  for (const [h, v] of Object.entries(decisions)) if (v && now - v.ts < RETENTION_MS) kept[h] = v;
  return { decisions: kept, wrong: purgeOld(wrong, now) };
}

// ---------- which email is open, per Gmail tab (session storage only) ----------

export interface ViewTab {
  /** Salted hashes of the messages open (expanded) in this tab. Empty = no email open. */
  hs: string[];
  /** Short salted hash of the account (see accountHash), '' when Gmail did not show it. */
  acct: string;
  /** The account address as Gmail shows it. Session storage only (memory), never in local storage. */
  account: string;
  /** When this tab last told Sam what it shows. */
  at: number;
  windowId?: number;
}
export interface ViewState {
  tabs: Record<string, ViewTab>;
  /** The Gmail tab the person looked at last (any window). */
  active: number | null;
  /** The same, per browser window: a side panel follows the Gmail tab in its own window. */
  activeByWindow: Record<string, number>;
}
export const EMPTY_VIEW: ViewState = { tabs: {}, active: null, activeByWindow: {} };

export async function readView(): Promise<ViewState> {
  const got = await browser.storage.session.get(KEYS.view);
  const v = got[KEYS.view] as Partial<ViewState> | undefined;
  return { tabs: v?.tabs ?? {}, active: v?.active ?? null, activeByWindow: v?.activeByWindow ?? {} };
}

/** Pure: a Gmail tab reported what it shows. A visible tab becomes the one the report follows. */
export function viewReported(view: ViewState, tabId: number, tab: ViewTab, visible: boolean): ViewState {
  const next: ViewState = { tabs: { ...view.tabs, [String(tabId)]: tab }, active: view.active, activeByWindow: { ...view.activeByWindow } };
  if (visible || view.active === null) {
    next.active = tabId;
    if (tab.windowId !== undefined) next.activeByWindow[String(tab.windowId)] = tabId;
  }
  return next;
}

/** Pure: the person switched to a tab. Only a Gmail tab Sam knows moves the report. */
export function viewActivated(view: ViewState, tabId: number, windowId: number): ViewState {
  if (!view.tabs[String(tabId)]) return view;
  return { tabs: view.tabs, active: tabId, activeByWindow: { ...view.activeByWindow, [String(windowId)]: tabId } };
}

/** Pure: a tab was closed. */
export function viewRemoved(view: ViewState, tabId: number): ViewState {
  const key = String(tabId);
  if (!view.tabs[key]) return view;
  const tabs = { ...view.tabs };
  delete tabs[key];
  const activeByWindow: Record<string, number> = {};
  for (const [w, t] of Object.entries(view.activeByWindow)) if (t !== tabId) activeByWindow[w] = t;
  let active = view.active;
  if (active === tabId) {
    const latest = Object.entries(tabs).sort((a, b) => b[1].at - a[1].at)[0];
    active = latest ? Number(latest[0]) : null;
  }
  return { tabs, active, activeByWindow };
}

/** Pure: the tab a report in `windowId` should follow (its own window first, then the last one used). */
export function followedTab(view: ViewState, windowId: number | undefined): ViewTab | null {
  const inWindow = windowId !== undefined ? view.activeByWindow[String(windowId)] : undefined;
  const id = inWindow ?? view.active;
  return id === null || id === undefined ? null : (view.tabs[String(id)] ?? null);
}

export async function readHelper(): Promise<HelperContact> {
  const got = await browser.storage.local.get(KEYS.helper);
  const v = got[KEYS.helper] as Partial<HelperContact> | undefined;
  return { name: typeof v?.name === 'string' ? v.name : '', phone: typeof v?.phone === 'string' ? v.phone : '' };
}

export async function readStatus(): Promise<StatusState | null> {
  const got = await browser.storage.session.get(KEYS.status);
  return (got[KEYS.status] as StatusState | undefined) ?? null;
}

/**
 * "Forget everything": wipes all stored data, including the salt, the helper contact, the private
 * test log and its on/off setting. It KEEPS the licence key (a purchase, not email data; "Remove
 * this key" on the options page removes it) and the trial start date (otherwise forgetting would
 * restart the free trial). The options page says so.
 */
export async function forgetEverything(): Promise<void> {
  const keep = await browser.storage.local.get([...LICENCE_KEYS]);
  await browser.storage.local.clear();
  await browser.storage.session.clear();
  if (Object.keys(keep).length > 0) await browser.storage.local.set(keep);
}

// The trial start (and the early-access fair start) is recorded by src/storage/trial-start.ts.

/** Save (or with '' remove) the licence key. Only the text is kept; it is checked again every time it is read. */
export async function writeLicenceKey(key: string): Promise<void> {
  const k = String(key ?? '').trim().slice(0, 400);
  if (k === '') await browser.storage.local.remove(KEYS.licenceKey);
  else await browser.storage.local.set({ [KEYS.licenceKey]: k });
}
