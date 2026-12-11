// SPDX-License-Identifier: MIT
// Render headers.config.mjs for each host. Pure functions: the tests compare their output with the
// committed files, so the three hosts and the <meta> fallback cannot drift apart.
import { csp as CSP, headers as HEADERS } from '../headers.config.mjs';

// Browsers ignore these directives in a <meta> CSP (and log a console error for some), so the
// fallback leaves them out. Only real headers can stop framing.
export const META_IGNORED = ['frame-ancestors', 'report-uri', 'report-to', 'sandbox'];

export function metaCsp(csp = CSP) {
  return Object.entries(csp).filter(([k]) => !META_IGNORED.includes(k)).map(([k, v]) => `${k} ${v.join(' ')}`).join('; ');
}

export function vercelJson(headers = HEADERS) {
  const doc = { headers: [{ source: '/(.*)', headers: headers.map(([key, value]) => ({ key, value })) }] };
  return `${JSON.stringify(doc, null, 2)}\n`;
}

export function netlifyHeaders(headers = HEADERS) {
  return `# Generated from headers.config.mjs by \`npm run headers\`. Do not edit.\n/*\n${headers.map(([k, v]) => `  ${k}: ${v}`).join('\n')}\n`;
}

export function nginxSnippet(headers = HEADERS) {
  const esc = (v) => v.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  return [
    '# Generated from headers.config.mjs by `npm run headers`. Do not edit.',
    '# Include it inside your `server { ... }` block:   include /etc/nginx/snippets/site-headers.conf;',
    '# nginx drops inherited add_header lines in any `location` that has its own add_header, so include',
    '# this file in those locations too. `always` sends the headers on error pages as well.',
    ...headers.map(([k, v]) => `add_header ${k} "${esc(v)}" always;`),
    '',
  ].join('\n');
}

export const OUTPUTS = {
  'vercel.json': vercelJson,
  'public/_headers': netlifyHeaders,
  'deploy/nginx-headers.conf': nginxSnippet,
};
