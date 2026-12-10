// SPDX-License-Identifier: MIT
// Four browser checks for a static site, for use inside @playwright/test.
//
// The two listeners must be attached BEFORE page.goto(), so they see every request and message:
//
//   const requests = thirdPartyRequests(page, baseURL);   // start listening
//   const errors = consoleErrors(page);                   // start listening
//   await page.goto('/', { waitUntil: 'networkidle' });
//   expect(requests.found()).toEqual([]);
//   expect(await cookiesSet(context)).toEqual([]);
//   expect(await axeViolations(page)).toEqual([]);
//   expect(errors.found()).toEqual([]);
//
// Every check returns a list of problems; an empty list means the check passed.

import { AxeBuilder } from '@axe-core/playwright';

/** URL schemes that never leave the browser, so they are never "third-party". */
const LOCAL_SCHEMES = new Set(['data:', 'blob:', 'about:', 'chrome-extension:']);

/** The origin of a URL, or null for local schemes. */
export function originOf(url) {
  const u = new URL(url);
  return LOCAL_SCHEMES.has(u.protocol) ? null : u.origin;
}

/**
 * Pure decision: is this request third-party for a site at baseURL?
 * allow lists extra origins (scheme + host + port), e.g. 'https://fonts.example'.
 */
export function isThirdParty(url, baseURL, allow = []) {
  const origin = originOf(url);
  if (origin === null) return false;
  const own = new URL(baseURL).origin;
  const allowed = new Set(allow.map((a) => new URL(a).origin));
  return origin !== own && !allowed.has(origin);
}

/**
 * Start recording requests to any origin other than the site's own.
 * Returns { found() } -> [{ url, type }]. The allow list is empty by default.
 */
export function thirdPartyRequests(page, baseURL, { allow = [] } = {}) {
  if (!baseURL) throw new Error('thirdPartyRequests needs the site baseURL');
  const seen = [];
  page.on('request', (req) => {
    if (isThirdParty(req.url(), baseURL, allow)) seen.push({ url: req.url(), type: req.resourceType() });
  });
  return { found: () => [...seen] };
}

/**
 * Cookies the browser context holds. Should be zero.
 * Returns [{ name, domain, path }]: names only, never values.
 */
export async function cookiesSet(context) {
  return (await context.cookies()).map((c) => ({ name: c.name, domain: c.domain, path: c.path }));
}

/**
 * axe-core violations for the current page, limited to the given rule tags.
 * Returns [{ id, impact, help, targets }].
 */
export async function axeViolations(page, { tags = ['wcag2a', 'wcag2aa'] } = {}) {
  const result = await new AxeBuilder({ page }).withTags(tags).analyze();
  return result.violations.map((v) => ({
    id: v.id,
    impact: v.impact,
    help: v.help,
    targets: v.nodes.map((n) => n.target.join(' ')),
  }));
}

/**
 * Start recording console.error() calls and uncaught page errors.
 * Returns { found() } -> [string].
 */
export function consoleErrors(page) {
  const seen = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') seen.push(`console.error: ${msg.text()}`);
  });
  page.on('pageerror', (err) => seen.push(`uncaught: ${err.message}`));
  return { found: () => [...seen] };
}
