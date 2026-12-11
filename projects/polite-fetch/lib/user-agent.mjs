// SPDX-License-Identifier: MIT
// polite-fetch only speaks as itself: a named crawler with a way to contact its operator.
import { PRODUCT_TOKEN } from './robots.mjs';
import { PoliteFetchConfigError } from './errors.mjs';

// Names that belong to browsers or to other people's crawlers. A product token that starts with one
// of them would pass the crawler off as something it is not, so it is refused. (Whole-token prefixes,
// not substrings, so honest names such as "KnowledgeBot" or "CooperativeBot" are fine.)
export const IMPERSONATION = [
  'mozilla', 'chrome', 'chromium', 'safari', 'applewebkit', 'gecko', 'firefox', 'edge', 'opera',
  'msie', 'trident', 'headlesschrome', 'googlebot', 'google-extended', 'bingbot', 'adidxbot', 'slurp', 'duckduckbot',
  'baiduspider', 'yandex', 'applebot', 'facebookexternalhit', 'twitterbot', 'gptbot', 'chatgpt-user', 'claudebot',
  'claude-user', 'anthropic-ai', 'ccbot', 'perplexitybot', 'bytespider', 'amazonbot',
];

/**
 * Check the crawler's identity and build its User-Agent header.
 * @param {string} userAgent  "Token" or "Token/version", e.g. "RecipeBot/1.2"
 * @param {string} contactUrl https:, http: or mailto: address where site owners can reach you
 * @returns {{ token: string, header: string }}
 */
export function buildUserAgent(userAgent, contactUrl) {
  if (typeof userAgent !== 'string' || !userAgent.trim()) throw new PoliteFetchConfigError('userAgent is required, e.g. "RecipeBot/1.0"');
  const ua = userAgent.trim();
  const m = /^([^/\s]+)(?:\/([^\s]+))?$/.exec(ua);
  if (!m || !PRODUCT_TOKEN.test(m[1])) {
    throw new PoliteFetchConfigError(`userAgent must be "Token" or "Token/version", where Token is letters, "_" and "-" only (RFC 9309), got "${ua}"`);
  }
  const lower = m[1].toLowerCase();
  const hit = IMPERSONATION.find((name) => lower.startsWith(name));
  if (hit) throw new PoliteFetchConfigError(`userAgent "${ua}" looks like a browser or another crawler ("${hit}"); identify as your own crawler`);
  let contact;
  try { contact = new URL(contactUrl); } catch { /* reported below */ }
  if (!contact || !['https:', 'http:', 'mailto:'].includes(contact.protocol)) {
    throw new PoliteFetchConfigError('contactUrl is required: an https:// page (or mailto:) where site owners can reach you');
  }
  return { token: m[1], header: `${ua} (+${contact.href})` };
}
