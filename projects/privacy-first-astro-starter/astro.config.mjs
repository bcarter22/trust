// SPDX-License-Identifier: MIT
import { defineConfig } from 'astro/config';
import site from './site.config.mjs';
import { validateSiteConfig } from './scripts/site-config.mjs';

const problems = validateSiteConfig(site);
if (problems.length) throw new Error(`site.config.mjs needs fixing:\n  ${problems.join('\n  ')}`);

export default defineConfig({
  site: site.url,
  output: 'static',
  trailingSlash: 'ignore',
  build: {
    format: 'directory',
    // The CSP allows only same-origin stylesheets (style-src 'self'), so never inline CSS.
    inlineStylesheets: 'never',
  },
  devToolbar: { enabled: false },
});
