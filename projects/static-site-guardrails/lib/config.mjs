// SPDX-License-Identifier: MIT
// Load guardrails.config.mjs and fill in defaults.
//
// A config file is an ES module whose default export is a plain object. Every key is optional:
//
//   export default {
//     dist: 'dist',                     // build folder, relative to the config file
//     checkDist: {
//       forbiddenSegments: ['source', 'originals', '.git'],
//       forbiddenExtensions: ['.psd', '.ai', '.sketch', '.fig', '.map', '.env', '.pem', '.key'],
//       maxBytes: 300 * 1024,
//     },
//     pages: ['/'],                     // paths to open in the browser checks and Lighthouse
//     widths: [375, 1280],              // viewport widths for the browser checks
//     allow: [],                        // extra origins the site may request, e.g. 'https://cdn.example'
//     axeTags: ['wcag2a', 'wcag2aa'],
//     lighthouse: {
//       port: 4173,
//       thresholds: { performance: 0.9, accessibility: 1, 'best-practices': 1, seo: 0.9 },
//     },
//   };

import { existsSync } from 'node:fs';
import { dirname, isAbsolute, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export const CONFIG_FILE = 'guardrails.config.mjs';

export const DEFAULTS = Object.freeze({
  dist: 'dist',
  checkDist: {
    forbiddenSegments: ['source', 'originals', '.git'],
    forbiddenExtensions: ['.psd', '.ai', '.sketch', '.fig', '.map', '.env', '.pem', '.key'],
    maxBytes: 300 * 1024,
  },
  pages: ['/'],
  widths: [375, 1280],
  allow: [],
  axeTags: ['wcag2a', 'wcag2aa'],
  lighthouse: {
    port: 4173,
    thresholds: { performance: 0.9, accessibility: 1, 'best-practices': 1, seo: 0.9 },
  },
});

/** Merge a user config over the defaults (one level deep for the nested objects). */
export function mergeConfig(user = {}, baseDir = process.cwd()) {
  const d = structuredClone(DEFAULTS);
  const cfg = {
    ...d,
    ...user,
    checkDist: { ...d.checkDist, ...(user.checkDist || {}) },
    lighthouse: {
      ...d.lighthouse,
      ...(user.lighthouse || {}),
      thresholds: { ...d.lighthouse.thresholds, ...(user.lighthouse?.thresholds || {}) },
    },
  };
  cfg.dist = isAbsolute(cfg.dist) ? cfg.dist : resolve(baseDir, cfg.dist);
  return cfg;
}

/**
 * Load a config file. With no path, uses ./guardrails.config.mjs if it exists, otherwise the
 * defaults (with dist resolved against the current folder).
 */
export async function loadConfig(path) {
  const file = path ? resolve(path) : resolve(CONFIG_FILE);
  if (!existsSync(file)) {
    if (path) throw new Error(`config file not found: ${path}`);
    return mergeConfig({}, process.cwd());
  }
  const mod = await import(pathToFileURL(file).href);
  return mergeConfig(mod.default || {}, dirname(file));
}
