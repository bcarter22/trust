// SPDX-License-Identifier: MIT
// static-site-guardrails settings for the connect page: the raw template (placeholders and all) and the
// page generated from example/profile.json, both at a phone and a desktop width. Run: npm run guardrails
export default {
  dist: 'dist-guardrails',
  pages: ['/connect.html', '/connect-template.html'],
  widths: [360, 1280],
  allow: [], // no third-party origins, ever
  axeTags: ['wcag2a', 'wcag2aa'],
  checkDist: { maxBytes: 300 * 1024 },
};
