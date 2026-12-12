// SPDX-License-Identifier: FSL-1.1-MIT
/** Shared data shapes. No runtime code here so every bundle can import it cheaply. */

export type Level = 'SAFE' | 'CAREFUL' | 'DANGER' | 'UNCHECKED';

/** How much of the email Sam could actually see. */
export type Coverage =
  /** Inbox row only: sender, subject and the short preview. No links, no body. */
  | 'preview'
  /** The opened email: body text, links and attachment names. */
  | 'full'
  /** The opened email plus raw headers (SPF/DKIM/DMARC). */
  | 'full+headers';

export interface ExtractedLink {
  /** The href exactly as found (never visited, never resolved). */
  href: string;
  /** The visible text of the link. */
  text: string;
}

/** What the GmailAdapter (or the .eml loader in the eval harness) hands to the engine. */
export interface ExtractedMessage {
  /** Gmail's stable message id. Never stored in clear; hashed with a per-install salt. */
  messageId: string;
  threadId: string;
  fromName: string;
  fromAddress: string;
  subject: string;
  /** Inbox snippet (preview coverage) or full body text (full coverage). */
  bodyText: string;
  links: ExtractedLink[];
  attachmentNames: string[];
  /** Text of Gmail's own red/yellow warning banner, if one is shown. */
  gmailWarning: string | null;
  /**
   * Raw RFC 5322 header block, when the optional read-only fetch is enabled and returned a raw
   * message. null means the sender-authentication signal is UNAVAILABLE (never "passed").
   */
  rawHeaders: string | null;
  coverage: Coverage;
  /**
   * True when the reader had to stop before the end of the email (a size or node limit), so part
   * of it was never seen. Such an email is never "Looks safe" (audit 2026-12-12, finding 3).
   */
  truncated?: boolean;
}

export interface RuleHit {
  /** Stable rule id, e.g. "brand.mismatch". */
  id: string;
  weight: number;
  /** Technical evidence for logs/eval. May contain domains; never rendered as a link. */
  evidence: string;
  /** <= 12 words, 6th-grade reading level. */
  plainReason: string;
  /**
   * Small, non-sensitive argument kept with the stored reason: a brand id or a
   * registrable domain. Never body text, never a full link.
   */
  arg?: string;
}

export interface Verdict {
  level: Level;
  /** 0..100 */
  score: number;
  reasons: RuleHit[];
  coverage: Coverage;
  /** Whether SPF/DKIM/DMARC results could be read for this email. 'unavailable' is not a pass. */
  auth: 'checked' | 'unavailable';
  /** ML phishing probability 0..1 when the classifier ran, else null. */
  ml: number | null;
  /** Time spent analysing, in ms. */
  ms: number;
  /** Set when level is UNCHECKED. */
  failure?: string;
  /**
   * Warning signs taken out of `reasons` by the warning-sign floor in 'notice' mode (signs.ts): the
   * level stayed SAFE, so they are shown only as "Things Sam noticed", never as chips.
   */
  noticed?: RuleHit[];
}

export interface StoredReason {
  id: string;
  arg?: string;
}

/** Exactly what is persisted per message. See PRIVACY.md. */
export interface StoredRecord {
  /** SHA-256(messageId + per-install salt), hex. */
  h: string;
  level: Level;
  reasons: StoredReason[];
  /** When Sam FIRST saw this email (kept stable, so "today" counts don't change on a re-check). */
  ts: number;
  /** When Sam LAST checked this email (an opened email re-checks a list row). Shown as "Last check". */
  checkedAt?: number;
  fromName: string;
  fromDomain: string;
  subject: string;
  coverage: Coverage;
  /** "Things Sam noticed" on a SAFE verdict (same shape as reasons; see Verdict.noticed). */
  noticed?: StoredReason[];
  /**
   * Which Gmail account the email was in: a short salted SHA-256 of the address (16 hex), never the
   * address. Absent on records written before 0.9.1 and when Gmail did not show the account.
   */
  acct?: string;
}

export type SamStatus =
  /** Model / engine still loading. */
  | 'getting-ready'
  | 'ready'
  /** GmailAdapter self-test failed: Gmail changed. Nothing is analysed. */
  | 'needs-update'
  /** No Gmail tab is talking to Sam right now. */
  | 'idle';

export interface StatusState {
  status: SamStatus;
  /** Which selector version the adapter is running. */
  selectorVersion: string;
  /** Detail for the caregiver, e.g. which self-test check failed. */
  detail: string;
  ts: number;
}

export interface HelperContact {
  name: string;
  phone: string;
}
