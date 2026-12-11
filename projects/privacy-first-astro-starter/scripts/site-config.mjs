// SPDX-License-Identifier: MIT
// Validate site.config.mjs. Returns a list of problems; an empty list means the config is usable.
// astro.config.mjs runs this and refuses to build on any problem.

const SHAPE = {
  name: 'string', tagline: 'string', description: 'string', url: 'string', lang: 'string',
  email: 'string', nav: 'array', colours: 'object', socials: 'array', ogImage: 'string?',
};
const COLOUR_KEYS = ['background', 'text', 'muted', 'accent'];
const HEX = /^#[0-9a-f]{6}$/i;

/** WCAG relative luminance of a #rrggbb colour. */
function luminance(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio between two #rrggbb colours (1 to 21). */
export function contrast(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const isLocalPath = (s) => typeof s === 'string' && s.startsWith('/') && !s.startsWith('//');

export function validateSiteConfig(c) {
  const p = [];
  if (!c || typeof c !== 'object' || Array.isArray(c)) return ['site.config: the default export must be an object'];
  for (const k of Object.keys(c)) if (!(k in SHAPE)) p.push(`site.config: unknown field "${k}"`);
  for (const [k, type] of Object.entries(SHAPE)) {
    const v = c[k];
    const optional = type.endsWith('?');
    if (optional && v == null) continue;
    const t = type.replace('?', '');
    const ok = t === 'array' ? Array.isArray(v) : t === 'object' ? v && typeof v === 'object' && !Array.isArray(v) : typeof v === t && v.trim() !== '';
    if (!ok) p.push(`site.config: "${k}" must be ${optional ? 'null or ' : ''}a${t === 'array' || t === 'object' ? 'n' : ''} ${t === 'string' ? 'non-empty string' : t}`);
  }
  if (p.length) return p;

  let url;
  try { url = new URL(c.url); } catch { /* reported below */ }
  if (!url || url.protocol !== 'https:' || url.pathname !== '/' || url.search || url.hash) p.push('site.config: "url" must be an https:// address with no path, e.g. https://www.example.com');
  if (!/^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/.test(c.lang)) p.push('site.config: "lang" must be a language tag such as "en" or "en-GB"');
  if (!/^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(c.email)) p.push('site.config: "email" is not an email address');

  if (!c.nav.length) p.push('site.config: "nav" needs at least one link');
  c.nav.forEach((n, i) => {
    if (!n || typeof n.label !== 'string' || !n.label.trim()) p.push(`site.config: nav[${i}] needs a label`);
    if (!n || !isLocalPath(n.href)) p.push(`site.config: nav[${i}].href must be a path on this site, starting with "/"`);
    for (const k of Object.keys(n || {})) if (!['label', 'href'].includes(k)) p.push(`site.config: nav[${i}] has unknown field "${k}"`);
  });

  c.socials.forEach((s, i) => {
    if (!s || typeof s.label !== 'string' || !s.label.trim()) p.push(`site.config: socials[${i}] needs a label`);
    let u;
    try { u = new URL(s && s.href); } catch { /* reported below */ }
    if (!u || u.protocol !== 'https:') p.push(`site.config: socials[${i}].href must be an https:// link`);
    for (const k of Object.keys(s || {})) if (!['label', 'href'].includes(k)) p.push(`site.config: socials[${i}] has unknown field "${k}" (socials are plain links; embeds are not supported)`);
  });

  if (c.ogImage != null && (!isLocalPath(c.ogImage) || !/\.(png|jpe?g)$/i.test(c.ogImage))) {
    p.push('site.config: "ogImage" must be a local .png or .jpg path such as "/og.png" (no external image hosts)');
  }

  for (const scheme of ['light', 'dark']) {
    const s = c.colours[scheme];
    if (!s || typeof s !== 'object') { p.push(`site.config: colours.${scheme} is missing`); continue; }
    for (const k of Object.keys(s)) if (!COLOUR_KEYS.includes(k)) p.push(`site.config: colours.${scheme} has unknown field "${k}"`);
    const bad = COLOUR_KEYS.filter((k) => !HEX.test(s[k] || ''));
    for (const k of bad) p.push(`site.config: colours.${scheme}.${k} must be a #rrggbb colour`);
    if (bad.length) continue;
    for (const k of ['text', 'muted', 'accent']) {
      const r = contrast(s[k], s.background);
      if (r < 4.5) p.push(`site.config: colours.${scheme}.${k} has ${r.toFixed(2)}:1 contrast on the background; it needs at least 4.5:1`);
    }
  }
  return p;
}
