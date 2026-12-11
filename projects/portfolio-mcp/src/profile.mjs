// SPDX-License-Identifier: MIT
// The profile: one JSON file drives the MCP tools, llms.txt, server.json and the connect page.
// profile.schema.json describes the same shape for editors; validateProfile() is what the code trusts.
import * as z from 'zod';

const text = (max) => z.string().trim().min(1).max(max);
const https = z.string().url().refine((u) => u.startsWith('https://'), 'must be an https:// URL');
const year = z.string().regex(/^(\d{4}(-\d{2})?|present)$/, 'a year (2021), a month (2021-04) or "present"');

/** Project and availability statuses a profile may use. */
export const PROJECT_STATUSES = ['live', 'in progress', 'archived', 'private'];

export const profileSchema = z.object({
  $schema: z.string().optional(),
  name: text(80),
  headline: text(120),
  summary: text(600),
  location: text(80).optional(),
  skills: z.array(z.object({ group: text(40), items: z.array(text(60)).min(1).max(30) }).strict()).max(12),
  experience: z.array(z.object({ role: text(80), company: text(80), start: year, end: year, summary: text(240) }).strict()).max(20),
  projects: z.array(z.object({ name: text(80), summary: text(240), url: https.nullable(), status: z.enum(PROJECT_STATUSES) }).strict()).max(40),
  links: z.array(z.object({ label: text(40), url: https }).strict()).max(12),
  availability: z.object({ open: z.boolean(), note: text(200) }).strict(),
  contact: z.object({ email: z.string().email(), page: https }).strict(),
  server: z.object({ url: https, connectPage: https, registryName: z.string().regex(/^[a-z0-9.-]+\/[a-z0-9._-]+$/).optional() }).strict(),
}).strict();

/**
 * Check a profile and return it typed. Throws one Error that lists every problem as `field: message`.
 * @param {unknown} value
 * @returns {import('../index.d.ts').Profile}
 */
export function validateProfile(value) {
  const r = profileSchema.safeParse(value);
  if (r.success) return r.data;
  const lines = r.error.issues.map((i) => `${i.path.length ? i.path.join('.') : '(root)'}: ${i.message}`);
  throw new Error(`profile is not valid:\n  ${lines.join('\n  ')}`);
}

/**
 * The MCP registry name for a server URL: reverse DNS of its host, then "/portfolio".
 * https://alex.example.com/api/mcp → com.example.alex/portfolio. A profile can set server.registryName instead.
 * @param {import('../index.d.ts').Profile} profile
 */
export function registryName(profile) {
  if (profile.server.registryName) return profile.server.registryName;
  const host = new URL(profile.server.url).hostname.replace(/^www\./, '');
  return `${host.split('.').reverse().join('.')}/portfolio`;
}
