// SPDX-License-Identifier: MIT
// Pure logic for Lighthouse results: no browser, no network, easy to test.

export const CATEGORIES = ['performance', 'accessibility', 'best-practices', 'seo'];

/**
 * Compare category scores with thresholds.
 *   results:    [{ page, mode, scores: { performance: 0..1 | null, ... } }]
 *   thresholds: { performance: 0..1, ... }  (a category left out is not checked)
 * Returns failures: [{ page, mode, category, score, min }]. A missing or null score counts as
 * a failure, because a check that could not run has not passed.
 */
export function evaluateThresholds(results, thresholds) {
  const failures = [];
  for (const [category, min] of Object.entries(thresholds)) {
    if (!CATEGORIES.includes(category)) throw new Error(`unknown Lighthouse category: ${category}`);
    if (typeof min !== 'number' || min < 0 || min > 1) throw new Error(`threshold for ${category} must be between 0 and 1`);
  }
  for (const r of results) {
    for (const [category, min] of Object.entries(thresholds)) {
      const score = r.scores?.[category];
      if (typeof score !== 'number' || score < min) {
        failures.push({ page: r.page, mode: r.mode, category, score: typeof score === 'number' ? score : null, min });
      }
    }
  }
  return failures;
}

/** Total transfer size (bytes) of Lighthouse's network-requests items, split into all and non-image. */
export function pageWeight(items) {
  const isImage = (i) => /^(Image|Media)$/i.test(i.resourceType || '') || /\.(png|jpe?g|webp|avif|gif|svg|ico|mp4|webm)(\?|$)/i.test(i.url || '');
  const sum = (list) => list.reduce((n, i) => n + (i.transferSize || 0), 0);
  return { totalBytes: sum(items), nonImageBytes: sum(items.filter((i) => !isImage(i))), requests: items.length };
}

/** One readable line per failure. */
export function formatFailure(f) {
  const pct = (x) => (x === null ? 'no score' : String(Math.round(x * 100)));
  return `${f.page} [${f.mode}] ${f.category}: ${pct(f.score)} < ${pct(f.min)}`;
}
