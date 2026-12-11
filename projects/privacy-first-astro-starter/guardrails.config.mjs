// SPDX-License-Identifier: MIT
// static-site-guardrails settings for the built site (dist/). Run with `npm run guardrails`.
export default {
  dist: 'dist',
  pages: ['/', '/about/', '/services/', '/privacy/', '/contact/', '/404.html'],
  widths: [360, 1280],
  allow: [], // no third-party origins, ever
  axeTags: ['wcag2a', 'wcag2aa'],
  checkDist: { maxBytes: 300 * 1024 },
};
