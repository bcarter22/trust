// SPDX-License-Identifier: MIT
// /sitemap.xml: every .astro page except the 404, built from the files in src/pages.
import type { APIRoute } from 'astro';
import site from '../../site.config.mjs';

const pages = Object.keys(import.meta.glob('./**/*.astro'))
  .map((f) => f.replace(/^\.\//, '').replace(/\.astro$/, ''))
  .filter((p) => p !== '404' && !p.split('/').some((s) => s.startsWith('_') || s.startsWith('[')))
  .map((p) => (p === 'index' ? '/' : `/${p.replace(/\/index$/, '')}/`))
  .sort();

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');

export const GET: APIRoute = () =>
  new Response(
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${pages
      .map((p) => `  <url><loc>${esc(new URL(p, site.url).href)}</loc></url>`)
      .join('\n')}\n</urlset>\n`,
    { headers: { 'Content-Type': 'application/xml; charset=utf-8' } },
  );
