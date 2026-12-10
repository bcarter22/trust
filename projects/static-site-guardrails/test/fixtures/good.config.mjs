// SPDX-License-Identifier: MIT
// Config for the good example site. The ready-to-copy spec and the Lighthouse runner read this.
export default {
  dist: '../../example/good',
  pages: ['/', '/about.html'],
  widths: [375, 1280],
  lighthouse: {
    port: 4420,
    thresholds: { performance: 0.9, accessibility: 1, 'best-practices': 1, seo: 0.9 },
  },
};
