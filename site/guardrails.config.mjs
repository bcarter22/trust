// SPDX-License-Identifier: MIT
// static-site-guardrails settings for the walk-in depot (site/dist). Used by tools/site-check.mjs.
export default {
  dist: 'dist',
  // Every view, plus one open inspect panel of each kind (they are part of the page, shown by #anchor).
  pages: ['index.html', 'wild.html', 'how.html', 'index.html#i-offline-license-keys', 'wild.html#f-anthropics__skills'],
  widths: [360, 1280],
  allow: [],
  axeTags: ['wcag2a', 'wcag2aa'],
  checkDist: { maxBytes: 300 * 1024 },
};
