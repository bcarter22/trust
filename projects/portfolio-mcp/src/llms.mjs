// SPDX-License-Identifier: MIT
// llms.txt: a short plain-text page that tells language models who you are and where the MCP server is.
// Format follows the llms.txt proposal: an H1, a one-line blockquote, then sections of links.

const line = (s) => String(s).replace(/\s+/g, ' ').trim();

/**
 * @param {import('../index.d.ts').Profile} profile
 * @returns {string}
 */
export function renderLlmsTxt(profile) {
  const out = [`# ${line(profile.name)}`, '', `> ${line(profile.headline)}`, '', line(profile.summary), ''];
  out.push('## Ask an AI assistant', '');
  out.push(`- MCP server (read-only, no sign-in): ${profile.server.url}`);
  out.push(`- How to connect it in Claude or Cursor: ${profile.server.connectPage}`);
  out.push('');
  out.push('## Availability', '', `${profile.availability.open ? 'Open to new work.' : 'Not taking new work right now.'} ${line(profile.availability.note)}`, '');
  if (profile.projects.length) {
    out.push('## Projects', '');
    for (const p of profile.projects) out.push(`- ${p.url ? `[${line(p.name)}](${p.url})` : line(p.name)}: ${line(p.summary)}`);
    out.push('');
  }
  if (profile.links.length) {
    out.push('## Links', '');
    for (const l of profile.links) out.push(`- [${line(l.label)}](${l.url})`);
    out.push('');
  }
  out.push('## Contact', '', `- Email: ${profile.contact.email}`, `- Contact page: ${profile.contact.page}`, '');
  return out.join('\n');
}
