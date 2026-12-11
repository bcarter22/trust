// SPDX-License-Identifier: MIT
// /theme.css: the colours from site.config.mjs as CSS custom properties, light and dark.
// Built as a file (not an inline <style>) because the CSP allows only same-origin stylesheets.
import type { APIRoute } from 'astro';
import site from '../../site.config.mjs';

type Scheme = { background: string; text: string; muted: string; accent: string };
const vars = (c: Scheme) =>
  `--bg: ${c.background}; --text: ${c.text}; --muted: ${c.muted}; --accent: ${c.accent}; --line: color-mix(in srgb, ${c.text} 18%, ${c.background});`;

export const GET: APIRoute = () =>
  new Response(
    `:root { ${vars(site.colours.light)} }\n@media (prefers-color-scheme: dark) {\n  :root { ${vars(site.colours.dark)} }\n}\n`,
    { headers: { 'Content-Type': 'text/css; charset=utf-8' } },
  );
