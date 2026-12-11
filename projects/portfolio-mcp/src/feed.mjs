// SPDX-License-Identifier: MIT
// The optional item feed: a public JSON file (a blog index, a shop, a list of open-source work) that
// list_items reads at request time. Any failure falls back to the snapshot you ship with the server.

export const DEFAULT_TIMEOUT_MS = 4000;
const MAX_ITEMS = 200;
const str = (v, max) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);

/**
 * Turn a feed body into items. Accepts `[...]` or `{ items: [...] }`; each item needs `name`.
 * Throws when the body is not that shape, so the caller falls back.
 * @param {unknown} body
 * @returns {import('../index.d.ts').FeedItem[]}
 */
export function normaliseItems(body) {
  const list = Array.isArray(body) ? body : body && typeof body === 'object' && Array.isArray(body.items) ? body.items : null;
  if (!list) throw new Error('feed has no items array');
  return list.slice(0, MAX_ITEMS).map((raw, k) => {
    if (!raw || typeof raw !== 'object') throw new Error(`feed item ${k} is not an object`);
    const name = str(raw.name, 120);
    if (!name) throw new Error(`feed item ${k} has no name`);
    const url = str(raw.url, 500);
    return {
      id: str(raw.id, 80) ?? `item-${k + 1}`,
      name,
      summary: str(raw.summary, 300) ?? '',
      type: str(raw.type, 40),
      tags: Array.isArray(raw.tags) ? raw.tags.map((t) => str(t, 40)).filter(Boolean).slice(0, 12) : [],
      url: url && /^https:\/\//.test(url) ? url : null,
    };
  });
}

/**
 * Read the feed with a timeout. Network errors, timeouts, non-2xx answers and malformed JSON all fall
 * back to the snapshot; with no snapshot the answer is empty and says so.
 * @param {import('../index.d.ts').FeedOptions & { fetchImpl?: typeof fetch }} feed
 * @returns {Promise<{ source: 'live' | 'snapshot' | 'unavailable', items: import('../index.d.ts').FeedItem[] }>}
 */
export async function loadFeed({ url, timeoutMs = DEFAULT_TIMEOUT_MS, snapshot, fetchImpl = globalThis.fetch }) {
  const ctl = new AbortController();
  let timer;
  const attempt = (async () => {
    const res = await fetchImpl(url, { signal: ctl.signal, headers: { accept: 'application/json' } });
    if (!res.ok) throw new Error(`feed answered ${res.status}`);
    return { source: /** @type {const} */ ('live'), items: normaliseItems(await res.json()) };
  })();
  /* the timer covers the whole read (headers and body), and wins even if a fetch ignores its signal */
  const timeout = new Promise((_, reject) => { timer = setTimeout(() => { ctl.abort(); reject(new Error('feed timed out')); }, timeoutMs); });
  try {
    return await Promise.race([attempt, timeout]);
  } catch {
    attempt.catch(() => {});
    if (snapshot === undefined) return { source: 'unavailable', items: [] };
    try {
      return { source: 'snapshot', items: normaliseItems(snapshot) };
    } catch {
      return { source: 'unavailable', items: [] };
    }
  } finally {
    clearTimeout(timer);
  }
}
