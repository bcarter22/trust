// SPDX-License-Identifier: MIT
// createPoliteFetcher: fetch() that asks each host's robots.txt first, on every redirect hop,
// spaces out requests per host, honours Crawl-delay and Retry-After, and always says who it is.
import { MAX_ROBOTS_BYTES, matchRobots, parseRobots, selectGroup } from './robots.mjs';
import { HostQueue } from './host-queue.mjs';
import { buildUserAgent } from './user-agent.mjs';
import { PoliteFetchBlocked, PoliteFetchConfigError } from './errors.mjs';

const DAY = 24 * 60 * 60 * 1000;

export const DEFAULTS = Object.freeze({
  minDelayMs: 1000,
  maxConcurrencyPerHost: 1,
  respectCrawlDelay: true,
  timeoutMs: 30_000,
  maxRedirects: 5,
  maxRetryAfterMs: 5 * 60 * 1000,
  robotsCacheTtlMs: DAY,
  robotsRetryBaseMs: 60_000,
  robotsRetryMaxMs: DAY,
});

// Options people sometimes look for. They do not exist, on purpose.
const REFUSED = {
  ignoreRobots: 'robots.txt is always obeyed; there is no switch to ignore it, not even for testing',
  skipRobots: 'robots.txt is always obeyed; there is no switch to ignore it, not even for testing',
  proxy: 'proxy rotation is not supported',
  proxies: 'proxy rotation is not supported',
  rotateUserAgent: 'the user-agent is fixed: polite-fetch never changes or disguises who it is',
};

const REDIRECTS = new Set([301, 302, 303, 307, 308]);
const ROBOTS_REDIRECTS = 5; // RFC 9309 2.3.1.2: follow at least five consecutive redirects

function validate(options) {
  if (!options || typeof options !== 'object') throw new PoliteFetchConfigError('options are required: { userAgent, contactUrl }');
  const known = new Set(['userAgent', 'contactUrl', ...Object.keys(DEFAULTS)]);
  for (const k of Object.keys(options)) {
    if (k in REFUSED) throw new PoliteFetchConfigError(`"${k}": ${REFUSED[k]}`);
    if (!known.has(k)) throw new PoliteFetchConfigError(`unknown option "${k}"`);
  }
  const o = { ...DEFAULTS, ...Object.fromEntries(Object.entries(options).filter(([, v]) => v !== undefined)) };
  for (const k of Object.keys(DEFAULTS)) {
    if (k === 'respectCrawlDelay') {
      if (typeof o[k] !== 'boolean') throw new PoliteFetchConfigError('respectCrawlDelay must be true or false');
    } else if (typeof o[k] !== 'number' || !Number.isFinite(o[k]) || o[k] < 0) {
      throw new PoliteFetchConfigError(`${k} must be a number of 0 or more`);
    }
  }
  if (!Number.isInteger(o.maxConcurrencyPerHost) || o.maxConcurrencyPerHost < 1) throw new PoliteFetchConfigError('maxConcurrencyPerHost must be a whole number of 1 or more');
  if (!Number.isInteger(o.maxRedirects)) throw new PoliteFetchConfigError('maxRedirects must be a whole number');
  if (o.timeoutMs === 0) throw new PoliteFetchConfigError('timeoutMs must be more than 0');
  return o;
}

/** Retry-After in ms: a number of seconds or an HTTP date. null if absent or unreadable. */
export function parseRetryAfter(value, now = Date.now()) {
  if (value == null || value === '') return null;
  const v = String(value).trim();
  if (/^\d+$/.test(v)) return Number(v) * 1000;
  const t = Date.parse(v);
  return Number.isNaN(t) ? null : Math.max(0, t - now);
}

async function readLimited(res, limit) {
  if (!res.body) return new Uint8Array();
  const reader = res.body.getReader();
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    size += value.length;
    if (size >= limit) {
      await reader.cancel().catch(() => {});
      break;
    }
  }
  const out = new Uint8Array(Math.min(size, limit));
  let at = 0;
  for (const c of chunks) {
    const take = Math.min(c.length, out.length - at);
    out.set(c.subarray(0, take), at);
    at += take;
    if (at >= out.length) break;
  }
  return out;
}

const discard = (res) => res.body?.cancel().catch(() => {});
const isHttp = (u) => u.protocol === 'http:' || u.protocol === 'https:';

/**
 * @param {import('../index').PoliteFetcherOptions} options
 * @returns {import('../index').PoliteFetcher}
 */
export function createPoliteFetcher(options) {
  const o = validate(options);
  const { token, header: userAgent } = buildUserAgent(o.userAgent, o.contactUrl);
  const queue = new HostQueue({ maxConcurrency: o.maxConcurrencyPerHost });
  /** @type {Map<string, any>} origin -> robots entry */
  const cache = new Map();
  const inflight = new Map();
  const crawlDelay = new Map(); // host -> seconds
  const blockedUntil = new Map(); // host -> ms; Retry-After longer than maxRetryAfterMs
  const stats = { robotsFetches: 0 };

  const delayFor = (host) => Math.max(o.minDelayMs, o.respectCrawlDelay ? (crawlDelay.get(host) ?? 0) * 1000 : 0);
  const timeout = (signal) => (signal ? AbortSignal.any([signal, AbortSignal.timeout(o.timeoutMs)]) : AbortSignal.timeout(o.timeoutMs));

  function noteRetryAfter(host, res) {
    if (res.status !== 429 && res.status !== 503) return;
    const ms = parseRetryAfter(res.headers.get('retry-after'));
    if (ms == null) return;
    if (ms <= o.maxRetryAfterMs) queue.pause(host, Date.now() + ms);
    else blockedUntil.set(host, Math.max(blockedUntil.get(host) ?? 0, Date.now() + ms));
  }

  /** One request through the host queue, never following redirects. */
  async function send(url, init) {
    const host = url.host;
    const until = blockedUntil.get(host) ?? 0;
    if (until > Date.now()) {
      throw new PoliteFetchBlocked({ url: url.href, host, rule: null, reason: 'host-paused', retryAt: until });
    }
    const release = await queue.acquire(host, () => delayFor(host));
    try {
      const res = await fetch(url, { ...init, redirect: 'manual', signal: timeout(init.signal) });
      noteRetryAfter(host, res);
      return res;
    } finally {
      release();
    }
  }

  function unreachable(origin, detail) {
    const prev = cache.get(origin);
    const failures = (prev && prev.kind === 'disallow-all' ? prev.failures : 0) + 1;
    const backoff = Math.min(o.robotsRetryBaseMs * 2 ** (failures - 1), o.robotsRetryMaxMs);
    return { kind: 'disallow-all', detail, failures, expires: Date.now() + backoff };
  }

  async function loadRobots(origin) {
    stats.robotsFetches++;
    let url = new URL('/robots.txt', origin);
    for (let hop = 0; ; hop++) {
      let res;
      try {
        res = await send(url, { headers: { 'user-agent': userAgent, accept: 'text/plain, */*;q=0.1' } });
      } catch (e) {
        if (e instanceof PoliteFetchBlocked) return unreachable(origin, `robots.txt host paused (${e.host})`);
        return unreachable(origin, `robots.txt unreachable (${e.cause?.code || e.name || 'network error'})`);
      }
      const s = res.status;
      if (REDIRECTS.has(s)) {
        await discard(res);
        const loc = res.headers.get('location');
        if (!loc) return unreachable(origin, `robots.txt redirect (HTTP ${s}) without a Location`);
        if (hop >= ROBOTS_REDIRECTS) {
          // 2.3.1.2: after five consecutive redirects the file MAY be treated as unavailable.
          return { kind: 'allow-all', detail: 'robots.txt redirected more than 5 times: treated as unavailable', expires: Date.now() + o.robotsCacheTtlMs };
        }
        const next = new URL(loc, url);
        if (!isHttp(next)) return unreachable(origin, `robots.txt redirected to ${next.protocol}`);
        url = next;
        continue;
      }
      if (s >= 200 && s < 300) {
        let bytes;
        try {
          bytes = await readLimited(res, MAX_ROBOTS_BYTES + 1);
        } catch (e) {
          return unreachable(origin, `robots.txt download failed (${e.name})`);
        }
        const parsed = parseRobots(bytes);
        const group = selectGroup(parsed, token);
        if (group.crawlDelay != null) crawlDelay.set(new URL(origin).host, group.crawlDelay);
        return { kind: 'rules', parsed, detail: `robots.txt HTTP ${s}${hop ? ` via ${url.href}` : ''}`, expires: Date.now() + o.robotsCacheTtlMs };
      }
      await discard(res);
      // 429 means "slow down", not "no file": treated like a server error.
      if (s === 429 || s >= 500) return unreachable(origin, `robots.txt HTTP ${s}`);
      if (s >= 400) return { kind: 'allow-all', detail: `robots.txt HTTP ${s}: no rules`, expires: Date.now() + o.robotsCacheTtlMs };
      return unreachable(origin, `robots.txt HTTP ${s}`);
    }
  }

  async function robotsFor(origin) {
    const hit = cache.get(origin);
    if (hit && hit.expires > Date.now()) return hit;
    if (!inflight.has(origin)) {
      inflight.set(origin, loadRobots(origin).then((entry) => {
        cache.set(origin, entry);
        inflight.delete(origin);
        return entry;
      }));
    }
    return inflight.get(origin);
  }

  async function check(input) {
    const url = new URL(String(input));
    if (!isHttp(url)) return { url: url.href, host: url.host, allowed: false, reason: 'scheme', rule: null, detail: `${url.protocol} is not http(s)` };
    const entry = await robotsFor(url.origin);
    const base = { url: url.href, host: url.host, detail: entry.detail };
    if (entry.kind === 'allow-all') return { ...base, allowed: true, reason: null, rule: null };
    if (entry.kind === 'disallow-all') return { ...base, allowed: false, reason: 'robots-unreachable', rule: null };
    const m = matchRobots(entry.parsed, token, url);
    return { ...base, allowed: m.allowed, reason: m.allowed ? null : 'disallowed', rule: m.rule, agent: m.agent };
  }

  async function politeFetch(input, init = {}) {
    const headers = new Headers(init.headers);
    const asked = headers.get('user-agent');
    if (asked !== null && asked !== userAgent) throw new PoliteFetchConfigError('per-request User-Agent headers are refused: polite-fetch always identifies as itself');
    headers.set('user-agent', userAgent);
    const mode = init.redirect ?? 'follow';
    let method = (init.method ?? 'GET').toUpperCase();
    let body = init.body;
    let url = new URL(String(input));
    for (let hop = 0; ; hop++) {
      const verdict = await check(url);
      if (!verdict.allowed) throw Object.assign(new PoliteFetchBlocked({ url: verdict.url, host: verdict.host, rule: verdict.rule, reason: verdict.reason }), { detail: verdict.detail });
      const res = await send(url, { ...init, method, body, headers });
      if (!REDIRECTS.has(res.status) || !res.headers.get('location') || mode === 'manual') return res;
      await discard(res);
      if (mode === 'error') throw new TypeError(`polite-fetch: redirected from ${url.href} and redirect is "error"`);
      if (hop >= o.maxRedirects) throw new TypeError(`polite-fetch: more than ${o.maxRedirects} redirects starting at ${String(input)}`);
      const next = new URL(res.headers.get('location'), url);
      if (!isHttp(next)) throw new PoliteFetchBlocked({ url: next.href, host: next.host, rule: null, reason: 'scheme' });
      if (res.status === 303 ? method !== 'HEAD' : (res.status === 301 || res.status === 302) && method === 'POST') {
        method = 'GET';
        body = undefined;
        for (const h of ['content-type', 'content-length', 'content-encoding', 'content-language', 'content-location']) headers.delete(h);
      }
      if (next.origin !== url.origin) for (const h of ['authorization', 'cookie', 'proxy-authorization']) headers.delete(h);
      url = next;
    }
  }

  return Object.freeze({
    userAgent,
    token,
    fetch: politeFetch,
    check,
    robots: robotsFor,
    stats: () => ({ ...stats, origins: cache.size }),
  });
}
