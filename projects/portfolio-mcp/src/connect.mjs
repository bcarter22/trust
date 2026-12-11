// SPDX-License-Identifier: MIT
// Fill templates/connect.html from a profile. Every value is HTML-escaped; unknown placeholders fail.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const TEMPLATE_PATH = fileURLToPath(new URL('../templates/connect.html', import.meta.url));

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'portfolio';

/**
 * @param {import('../index.d.ts').Profile} profile
 * @param {string} [template] defaults to templates/connect.html
 * @returns {string}
 */
export function renderConnectHtml(profile, template = readFileSync(TEMPLATE_PATH, 'utf8')) {
  const values = {
    NAME: profile.name,
    MCP_URL: profile.server.url,
    SLUG: `${slug(profile.name)}-portfolio`,
    EMAIL: profile.contact.email,
    CONTACT_PAGE: profile.contact.page,
  };
  return template.replace(/\{\{([A-Z_]+)\}\}/g, (_, key) => {
    if (!(key in values)) throw new Error(`connect.html: unknown placeholder {{${key}}}`);
    return esc(values[key]);
  });
}
