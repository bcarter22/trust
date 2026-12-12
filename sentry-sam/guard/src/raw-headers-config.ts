// SPDX-License-Identifier: FSL-1.1-MIT
/**
 * Optional raw-header read. One same-origin, read-only GET per message returns the raw
 * message source; Sam reads only the header block (SPF / DKIM / DMARC results, Reply-To).
 *
 * ON by default since 2026-12-09, when the live unread-state proof passed (docs/LIVE-GMAIL.md).
 * Gmail answers the request with a redirect to its attachment host; the wrapper allows exactly
 * that one host. SAM_RAW=0 compiles all of this out.
 */
/** Build flag as a plain constant so the bundler can drop all raw-header code when it is off. */
declare const __SAM_RAW__: boolean | undefined;
/** Test builds can lower the per-page request cap (used by the live unread-state proof). */
declare const __SAM_RAW_MAX__: number | undefined;
export const RAW_ENABLED: boolean = typeof __SAM_RAW__ !== 'undefined' && __SAM_RAW__ === true;

export const RAW_HEADERS = {
  /**
   * The allowlisted read path for one message.
   *   ik  = Gmail's per-account key (GLOBALS[9] on the page)
   *   id  = the hex legacy message id (data-legacy-message-id / data-legacy-last-message-id)
   * Observed on 2026-12-09: HTTP 200 + raw message for 493 of 493 messages.
   */
  path: (accountIndex: number, ik: string, legacyMessageId: string): string =>
    `/mail/u/${accountIndex}/?ik=${ik}&view=att&th=${legacyMessageId}&attid=0&disp=comp&safe=1&zw`,
  /** Where the account index sits in the page URL: /mail/u/0/ */
  accountIndexRe: /^\/mail\/u\/(\d{1,2})\//,
  /** Shape of a legacy message id and of the account key. Anything else is never sent. */
  idRe: /^[0-9a-f]{12,20}$/,
  ikRe: /^[0-9a-f]{6,16}$/,
  /** The page's start-up data is an array literal assigned to this name in an inline script. */
  globalsMarker: 'GLOBALS=[',
  /** Position of the account key inside that array. */
  globalsIkIndex: 9,
  /** At most one request per second, and never more than this many per page load. */
  minIntervalMs: 1000,
  maxPerPage: typeof __SAM_RAW_MAX__ === 'number' && __SAM_RAW_MAX__ > 0 ? __SAM_RAW_MAX__ : 60,
  /** Only the header block is read; the download is cancelled after it. */
  maxHeaderBytes: 64 * 1024,
} as const;

/**
 * Which account a Gmail tab shows: Gmail ends its tab title with "<address> - Gmail"
 * ("Inbox (3) - <address> - Gmail", "<subject> - <address> - Gmail").
 * Read from the title only; nothing is clicked or opened to find it.
 */
export const ACCOUNT_TITLE = /(?:^|\s)([^\s@<>()]+@[^\s@<>()]+\.[^\s@<>()]+)\s+-\s+Gmail\s*$/;
