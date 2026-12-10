// SPDX-License-Identifier: FSL-1.1-MIT
/**
 * Raw-header reader for the Gmail content script. Compiled in only when RAW_HEADERS.enabled.
 *
 * READ-ONLY: finds the account key by reading inline script TEXT (no code is run in the page),
 * then asks gmailReadOnlyGet for one message's raw source and keeps only the header block.
 * One request per second at most, each message at most once, and anything that does not look
 * like a raw message is dropped silently: the auth signal is then "unavailable", never "pass".
 */
import { gmailReadOnlyGet } from './readonly-get';
import { RAW_HEADERS } from './raw-headers-config';

/**
 * Read the account key out of the page's start-up data without executing anything:
 * scan inline <script> text for the marker and walk to the wanted array position.
 */
export function findAccountKey(doc: Document = document): string | null {
  for (const s of Array.from(doc.scripts)) {
    if (s.src) continue;
    const text = s.textContent ?? '';
    const at = text.indexOf(RAW_HEADERS.globalsMarker);
    if (at < 0) continue;
    const value = nthArrayItem(text, at + RAW_HEADERS.globalsMarker.length, RAW_HEADERS.globalsIkIndex);
    if (value !== null && RAW_HEADERS.ikRe.test(value)) return value;
  }
  return null;
}

/**
 * Tiny tokenizer: starting just inside an array literal, return the n-th top-level item when
 * it is a plain string. Handles nested brackets and quoted strings; gives up (null) on anything odd.
 */
export function nthArrayItem(src: string, start: number, n: number): string | null {
  let depth = 0;
  let index = 0;
  let itemStart = start;
  const max = Math.min(src.length, start + 200_000);
  for (let i = start; i < max; i++) {
    const ch = src[i];
    if (ch === '"' || ch === "'") {
      // skip the quoted string
      const quote = ch;
      for (i++; i < max && src[i] !== quote; i++) if (src[i] === '\\') i++;
      continue;
    }
    if (ch === '[' || ch === '{' || ch === '(') depth++;
    else if (ch === ']' || ch === '}' || ch === ')') {
      if (depth === 0) return index === n ? unquote(src.slice(itemStart, i)) : null;
      depth--;
    } else if (ch === ',' && depth === 0) {
      if (index === n) return unquote(src.slice(itemStart, i));
      index++;
      itemStart = i + 1;
    }
  }
  return null;
}

function unquote(raw: string): string | null {
  const t = raw.trim();
  const m = /^(["'])([^"'\\]*)\1$/.exec(t);
  return m ? (m[2] ?? null) : null;
}

/** Does this text look like the header block of a raw email (and not an HTML page or an error)? */
export function looksLikeRawHeaders(text: string): boolean {
  if (!text || /^\s*<(?:!doctype|html|head|body|script)/i.test(text)) return false;
  const lines = text.split(/\r?\n/);
  if (!/^[A-Za-z][A-Za-z0-9-]{1,40}:\s?/.test(lines[0] ?? '')) return false;
  let known = 0;
  for (const l of lines) if (/^(?:received|delivered-to|authentication-results|message-id|from|date|mime-version|return-path|subject|to):/i.test(l)) known++;
  return known >= 3;
}

export type RawResult = { ok: true; headers: string } | { ok: false; why: string };

export interface RawReader {
  /** Queue a message; resolves when its turn has come and gone. Each id is fetched at most once. */
  read(legacyMessageId: string): Promise<RawResult>;
  readonly available: boolean;
}

export function createRawReader(doc: Document = document, loc: Location = location): RawReader {
  const ik = findAccountKey(doc);
  const account = Number(RAW_HEADERS.accountIndexRe.exec(loc.pathname)?.[1] ?? NaN);
  const available = ik !== null && Number.isInteger(account);
  const cache = new Map<string, Promise<RawResult>>();
  let chain: Promise<unknown> = Promise.resolve();
  let lastAt = 0;
  let count = 0;

  const fetchOne = async (id: string): Promise<RawResult> => {
    if (count >= RAW_HEADERS.maxPerPage) return { ok: false, why: 'page limit reached' };
    count++;
    const wait = lastAt + RAW_HEADERS.minIntervalMs - Date.now();
    if (wait > 0) await new Promise<void>((r) => setTimeout(r, wait));
    lastAt = Date.now();
    try {
      const text = await gmailReadOnlyGet(RAW_HEADERS.path(account, ik ?? '', id), { headerOnlyBytes: RAW_HEADERS.maxHeaderBytes });
      return looksLikeRawHeaders(text) ? { ok: true, headers: text } : { ok: false, why: 'response is not a raw message' };
    } catch (err) {
      return { ok: false, why: err instanceof Error ? err.message : 'request failed' };
    }
  };

  return {
    available,
    read(id: string): Promise<RawResult> {
      if (!available) return Promise.resolve({ ok: false, why: 'account key not found' });
      if (!RAW_HEADERS.idRe.test(id)) return Promise.resolve({ ok: false, why: 'unexpected message id shape' });
      const hit = cache.get(id);
      if (hit) return hit;
      // One at a time, in order: never two requests in flight.
      const p = chain.then(() => fetchOne(id));
      chain = p.catch(() => undefined);
      cache.set(id, p);
      return p;
    },
  };
}
