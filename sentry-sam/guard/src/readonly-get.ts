// SPDX-License-Identifier: FSL-1.1-MIT
/**
 * READ-ONLY GUARD, LAYER 2.
 *
 * This is the ONLY place in Sentry Sam's own code that is allowed to make a network
 * request. ESLint (eslint.config.js) and the post-build bundle scan
 * (scripts/bundle-grep.mjs) both fail if `fetch`, XMLHttpRequest, WebSocket,
 * EventSource or sendBeacon appear anywhere else.
 *
 * It can only do one thing: a body-less GET that STARTS at an allowlisted mail.google.com
 * path and may be redirected by Gmail to exactly one other host
 * (mail-attachment.googleusercontent.com, where Google serves the user's own message),
 * read back as text, capped at 2 MB and 10 s. It downloads; it never sends anything.
 */

export const GMAIL_ORIGIN = 'https://mail.google.com';
/** The only host a redirect from the allowlisted Gmail path may end on (approved 2026-12-09). */
export const REDIRECT_HOST = 'mail-attachment.googleusercontent.com';
export const MAX_BYTES = 2 * 1024 * 1024;
export const TIMEOUT_MS = 10_000;

/**
 * Explicit allowlist. One entry: the raw source of one message.
 *   /mail/u/<n>/?ik=<hex>&view=att&th=<hex message id>&attid=0&disp=comp&safe=1&zw
 * Parameters must appear in exactly this order with exactly these shapes. No other Gmail
 * URL (and in particular nothing with an `act=` parameter) can pass.
 */
export const PATH_ALLOWLIST: readonly RegExp[] = [
  /^\/mail\/u\/\d{1,2}\/\?ik=[0-9a-f]{6,16}&view=att&th=[0-9a-f]{12,20}&attid=0&disp=comp&safe=1&zw$/,
];

export class ReadOnlyGetError extends Error {
  constructor(
    public readonly code: 'bad-path' | 'bad-origin' | 'http' | 'redirected' | 'too-large' | 'timeout' | 'network',
    message: string,
  ) {
    super(message);
    this.name = 'ReadOnlyGetError';
  }
}

/** Pure check, exported for unit tests. Returns the absolute URL or throws. */
export function assertAllowedPath(path: string): string {
  if (typeof path !== 'string' || path.length > 300) {
    throw new ReadOnlyGetError('bad-path', 'path is not an allowlisted Gmail read path');
  }
  // Reject anything that could re-root the URL or smuggle characters.
  if (!path.startsWith('/') || path.startsWith('//') || /[\s\\#@]/.test(path)) {
    throw new ReadOnlyGetError('bad-path', 'path is not an allowlisted Gmail read path');
  }
  if (!PATH_ALLOWLIST.some((re) => re.test(path))) {
    throw new ReadOnlyGetError('bad-path', 'path is not an allowlisted Gmail read path');
  }
  const url = new URL(path, GMAIL_ORIGIN);
  if (url.origin !== GMAIL_ORIGIN || url.username !== '' || url.password !== '' || url.hash !== '') {
    throw new ReadOnlyGetError('bad-origin', 'resolved URL left mail.google.com');
  }
  if (url.pathname + url.search !== path) {
    throw new ReadOnlyGetError('bad-path', 'path changed during URL normalisation');
  }
  return url.href;
}

export interface ReadOptions {
  /**
   * Stop reading (and cancel the download) once this many bytes have arrived or the first
   * blank line has been seen, whichever comes first. Used to read only a header block.
   */
  headerOnlyBytes?: number;
}

/** Read a response body as text, never buffering more than `cap` bytes. */
async function readCapped(res: Response, cap: number, opts: ReadOptions): Promise<string> {
  const headerOnly = opts.headerOnlyBytes !== undefined;
  const limit = headerOnly ? Math.min(cap, opts.headerOnlyBytes ?? cap) : cap;
  const declared = Number(res.headers.get('content-length') ?? '0');
  if (!headerOnly && declared > cap) throw new ReadOnlyGetError('too-large', 'response larger than 2 MB');
  const reader = res.body?.getReader();
  if (!reader) return '';
  const decoder = new TextDecoder('utf-8', { fatal: false });
  let text = '';
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (!headerOnly && total > cap) {
      await reader.cancel();
      throw new ReadOnlyGetError('too-large', 'response larger than 2 MB');
    }
    text += decoder.decode(value, { stream: true });
    if (headerOnly) {
      const end = text.search(/\r?\n\r?\n/);
      if (end >= 0 || total >= limit) {
        await reader.cancel();
        return end >= 0 ? text.slice(0, end) : text.slice(0, limit);
      }
    }
  }
  return text + decoder.decode();
}

/**
 * The single network call in the codebase.
 * @param path Path + query on mail.google.com. Must match PATH_ALLOWLIST.
 */
export async function gmailReadOnlyGet(path: string, opts: ReadOptions = {}): Promise<string> {
  const href = assertAllowedPath(path);
  if (globalThis.location?.origin !== GMAIL_ORIGIN) {
    throw new ReadOnlyGetError('bad-origin', 'not running on mail.google.com');
  }
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
  try {
    // eslint-disable-next-line no-restricted-syntax -- the one allowed network call (see file header)
    const res = await fetch(href, {
      method: 'GET',
      // Cookies go to mail.google.com only. The redirect target is another origin, so the browser
      // sends it no credentials; it identifies the download by the one-time address Gmail issues.
      credentials: 'same-origin',
      mode: 'cors',
      redirect: 'follow',
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
      signal: ctl.signal,
    });
    // Gmail serves a message's raw source by redirecting to its attachment host. That one host,
    // exactly, over https, is the only place a redirect may end. Anything else is refused.
    const final = new URL(res.url);
    const endedOk = res.redirected
      ? final.protocol === 'https:' && final.host === REDIRECT_HOST && final.username === '' && final.password === ''
      : final.origin === GMAIL_ORIGIN;
    if (!endedOk) {
      await res.body?.cancel().catch(() => undefined);
      throw new ReadOnlyGetError('redirected', 'response came from somewhere else');
    }
    if (!res.ok) throw new ReadOnlyGetError('http', `HTTP ${res.status}`);
    return await readCapped(res, MAX_BYTES, opts);
  } catch (err) {
    if (err instanceof ReadOnlyGetError) throw err;
    if (ctl.signal.aborted) throw new ReadOnlyGetError('timeout', 'timed out after 10 s');
    throw new ReadOnlyGetError('network', 'request failed');
  } finally {
    clearTimeout(timer);
  }
}
