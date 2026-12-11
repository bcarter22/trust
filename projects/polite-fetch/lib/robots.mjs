// SPDX-License-Identifier: MIT
// robots.txt parsing and matching, following RFC 9309 (Robots Exclusion Protocol).
//
//   parseRobots(text)               -> { groups, sitemaps, truncated }
//   matchRobots(parsed, token, url) -> { allowed, rule }
//
// Section numbers in comments refer to RFC 9309.

/** 2.5: crawlers must parse at least 500 kibibytes; anything after that is ignored. */
export const MAX_ROBOTS_BYTES = 500 * 1024;

/** 2.2.1: a product token is letters, "_" and "-" only. */
export const PRODUCT_TOKEN = /^[A-Za-z_-]+$/;

const UNRESERVED = /[A-Za-z0-9\-._~]/;

/**
 * Normalise a path (or a rule's path pattern) for comparison (2.2.2):
 *  - characters outside US-ASCII are UTF-8 percent-encoded
 *  - a percent-encoded unreserved character (letters, digits, - . _ ~) is decoded
 *  - every other percent-encoding keeps its meaning, with its hex in upper case
 * "*" and "$" pass through unchanged, so patterns keep their special characters.
 * @param {string} s
 * @returns {string}
 */
export function normalizePath(s) {
  let out = '';
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '%' && /^[0-9A-Fa-f]{2}$/.test(s.slice(i + 1, i + 3))) {
      const ch = String.fromCharCode(parseInt(s.slice(i + 1, i + 3), 16));
      out += UNRESERVED.test(ch) ? ch : `%${s.slice(i + 1, i + 3).toUpperCase()}`;
      i += 2;
    } else if (c.charCodeAt(0) > 0x7e || c.charCodeAt(0) < 0x21) {
      const cp = s.codePointAt(i);
      const char = String.fromCodePoint(cp);
      for (const b of new TextEncoder().encode(char)) out += `%${b.toString(16).toUpperCase().padStart(2, '0')}`;
      i += char.length - 1;
    } else {
      out += c;
    }
  }
  return out;
}

/**
 * Parse robots.txt text. Only the first MAX_ROBOTS_BYTES bytes are read (2.5); a line cut in half
 * by that limit is dropped.
 * A group starts at a user-agent line that follows a rule (or the start of the file) and lists the
 * user-agents of all the consecutive user-agent lines (2.1). Blank lines and comments are ignored and
 * do not end a group. Rules before the first user-agent line belong to no group and are ignored.
 * Lines with other keys (sitemap, crawl-delay, anything unknown) never end a group.
 * @param {string | Uint8Array} input
 */
export function parseRobots(input) {
  let bytes = typeof input === 'string' ? new TextEncoder().encode(input) : input;
  let truncated = false;
  if (bytes.length > MAX_ROBOTS_BYTES) {
    truncated = true;
    bytes = bytes.subarray(0, MAX_ROBOTS_BYTES);
    const lastBreak = Math.max(bytes.lastIndexOf(0x0a), bytes.lastIndexOf(0x0d));
    bytes = bytes.subarray(0, lastBreak + 1);
  }
  let text = new TextDecoder().decode(bytes);
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);

  /** @type {{ agents: string[], rules: { allow: boolean, path: string, line: number }[], crawlDelay: number | null }[]} */
  const groups = [];
  const sitemaps = [];
  let current = null;
  let lastWasAgent = false;
  text.split(/\r\n|\r|\n/).forEach((raw, idx) => {
    const line = raw.replace(/#.*$/, '').trim();
    if (!line) return;
    const colon = line.indexOf(':');
    if (colon < 0) return;
    const key = line.slice(0, colon).trim().toLowerCase();
    const value = line.slice(colon + 1).trim();
    if (key === 'user-agent') {
      if (!lastWasAgent || !current) {
        current = { agents: [], rules: [], crawlDelay: null };
        groups.push(current);
      }
      // The value is a product token; "Bot/1.0" is read as "Bot".
      current.agents.push(value.split('/')[0].trim().toLowerCase());
      lastWasAgent = true;
      return;
    }
    lastWasAgent = false;
    if (key === 'sitemap') { if (value) sitemaps.push(value); return; }
    if (!current) return;
    if (key === 'allow' || key === 'disallow') {
      // 2.2.2: an empty path matches nothing, so "Disallow:" alone allows everything.
      if (value) current.rules.push({ allow: key === 'allow', path: value, line: idx + 1 });
    } else if (key === 'crawl-delay') {
      const n = Number(value);
      if (Number.isFinite(n) && n >= 0) current.crawlDelay = Math.max(current.crawlDelay ?? 0, n);
    }
  });
  return { groups, sitemaps, truncated };
}

/**
 * The rules that apply to a product token (2.2.1): every group naming the token (case-insensitive)
 * merged into one; otherwise every "*" group merged; otherwise none.
 * @param {ReturnType<typeof parseRobots>} parsed
 * @param {string} token
 */
export function selectGroup(parsed, token) {
  const t = token.toLowerCase();
  let picked = parsed.groups.filter((g) => g.agents.includes(t));
  let agent = token;
  if (!picked.length) {
    picked = parsed.groups.filter((g) => g.agents.includes('*'));
    agent = '*';
  }
  if (!picked.length) return { agent: null, rules: [], crawlDelay: null };
  const delays = picked.map((g) => g.crawlDelay).filter((d) => d != null);
  return { agent, rules: picked.flatMap((g) => g.rules), crawlDelay: delays.length ? Math.max(...delays) : null };
}

/** Does a normalised rule pattern match a normalised path? "*" is any run of characters; a final "$" anchors the end. */
export function patternMatches(pattern, path) {
  const anchored = pattern.endsWith('$');
  const body = anchored ? pattern.slice(0, -1) : pattern;
  const re = body.split('*').map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*');
  return new RegExp(`^${re}${anchored ? '$' : ''}`, 's').test(path);
}

/** The path RFC 9309 matches against: the URL's path and query, normalised. */
export function pathOf(url) {
  const u = typeof url === 'string' ? new URL(url) : url;
  return normalizePath(`${u.pathname || '/'}${u.search}`);
}

/**
 * Is the URL allowed for this product token?
 * 2.2.2: the most specific match (the rule with the most octets) wins; on a tie, allow wins.
 * No matching rule means allowed. /robots.txt itself is always allowed.
 * @returns {{ allowed: boolean, rule: string | null, agent: string | null }}
 */
export function matchRobots(parsed, token, url) {
  const path = pathOf(url);
  const group = selectGroup(parsed, token);
  if (path === '/robots.txt') return { allowed: true, rule: null, agent: group.agent };
  let best = null;
  let bestLen = -1;
  for (const r of group.rules) {
    const pattern = normalizePath(r.path);
    if (!patternMatches(pattern, path)) continue;
    const len = new TextEncoder().encode(pattern).length;
    if (len > bestLen || (len === bestLen && r.allow && !best.allow)) {
      best = r;
      bestLen = len;
    }
  }
  if (!best) return { allowed: true, rule: null, agent: group.agent };
  return { allowed: best.allow, rule: `${best.allow ? 'Allow' : 'Disallow'}: ${best.path} (line ${best.line})`, agent: group.agent };
}
