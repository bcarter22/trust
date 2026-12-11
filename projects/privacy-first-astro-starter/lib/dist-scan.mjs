// SPDX-License-Identifier: MIT
// Find URLs in built files that point anywhere but this site.

// XML namespace names look like http:// URLs but are identifiers: browsers never fetch them.
export const NAMESPACES = ['http://www.sitemaps.org/schemas/sitemap/0.9', 'http://www.w3.org/2000/svg', 'http://www.w3.org/1999/xlink'];

/**
 * Problems in one built file's text:
 *  - any http:// URL (namespace names excepted)
 *  - any absolute or protocol-relative URL whose origin is not the site's own, except an <a href>
 *    that exactly matches one of `links` (the plain social links from site.config).
 * Returns [{ line, url, why }].
 */
export function foreignUrls(text, { siteOrigin, links = [] }) {
  const out = [];
  const lineOf = (i) => text.slice(0, i).split('\n').length;
  for (const m of text.matchAll(/http:\/\/[^\s"'<>)]+/gi)) {
    if (!NAMESPACES.includes(m[0])) out.push({ line: lineOf(m.index), url: m[0], why: 'plain http:// URL' });
  }
  const linkHref = /<a\b[^>]*\bhref\s*=\s*["']?$/i;
  for (const m of text.matchAll(/(?:https:)?\/\/[a-z0-9.-]+\.[a-z]{2,}(?::\d+)?[^\s"'<>)]*/gi)) {
    const raw = m[0];
    if (/^http:/i.test(text.slice(m.index - 5, m.index))) continue; // reported above
    let origin;
    try { origin = new URL(raw.startsWith('//') ? `https:${raw}` : raw).origin; } catch { continue; }
    if (origin === siteOrigin) continue;
    const before = text.slice(Math.max(0, m.index - 300), m.index);
    if (links.includes(raw) && linkHref.test(before)) continue;
    out.push({ line: lineOf(m.index), url: raw, why: raw.startsWith('//') ? 'protocol-relative URL to another host' : 'URL on another host' });
  }
  return out;
}
