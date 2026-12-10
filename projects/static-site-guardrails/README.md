# static-site-guardrails

Three checks that stop a static site from quietly shipping trackers, inaccessible pages, or its own
source files.

## What it is

If your site says "no tracking", the simplest proof is a test that fails the moment that stops
being true. This project gives you three such tests:

1. **Build folder check** (`bin/check-dist.mjs`). Before you deploy, it looks through your build
   folder and fails if it finds source artwork or other files that should never go live: folders
   like `source/` or `originals/`, file types like `.psd`, `.map` or `.env`, or any file over a size
   limit (300 KB by default). It needs nothing but Node.
2. **Browser checks** (`lib/checks.mjs` plus a ready-to-copy test, `templates/guardrails.spec.mjs`).
   They open each page in a real browser, at each screen width you choose, and fail if:
   - the page requests anything from another website (a "third-party request"),
   - any cookie gets set,
   - [axe](https://github.com/dequelabs/axe-core) finds an accessibility problem (WCAG 2 A and AA
     rules by default),
   - anything is written to the console as an error, or the page throws one.
3. **Lighthouse scores** (`bin/lighthouse.mjs`). It runs Lighthouse on each page in mobile and
   desktop modes, prints each page's weight, and fails if performance, accessibility,
   best-practices or SEO scores drop below the limits you set.

Every failure says what was wrong and where: the file path, the outside URL, the cookie name, or
the axe rule and the element.

## Who it's for

Anyone shipping a static site who promises "no tracking": web developers, agencies, and anyone who
wants that promise checked on every build instead of trusted.

## Run it

You need Node 20 or later.

```sh
cd projects/static-site-guardrails
npm ci
npx playwright install chromium        # the browser for the checks (one-time download)
```

**1. Check a build folder**

```sh
node bin/check-dist.mjs path/to/dist
node bin/check-dist.mjs path/to/dist --max-bytes 500000 --forbid-ext .psd --forbid-ext .map
```

Exit code 0 means clean, 1 means problems were found (each one is listed with its reason), and 2
means a usage error, such as a folder that doesn't exist. A flag you repeat replaces that whole
list from the config; it doesn't add to it.

**2. Add the browser checks to your own site**

Copy `templates/guardrails.spec.mjs` into your Playwright tests, point its two imports at
`lib/config.mjs` and `lib/checks.mjs`, set `use.baseURL` to wherever your built site is served,
and add a `guardrails.config.mjs`:

```js
export default {
  dist: 'dist',                     // build folder, relative to this file
  pages: ['/', '/about/'],          // pages for the browser checks and Lighthouse
  widths: [375, 1280],              // viewport widths for the browser checks
  allow: [],                        // origins you knowingly load from, e.g. 'https://cdn.example'
  axeTags: ['wcag2a', 'wcag2aa'],
  checkDist: {
    forbiddenSegments: ['source', 'originals', '.git'],
    forbiddenExtensions: ['.psd', '.ai', '.sketch', '.fig', '.map', '.env', '.pem', '.key'],
    maxBytes: 300 * 1024,
  },
  lighthouse: {
    port: 4173,
    thresholds: { performance: 0.9, accessibility: 1, 'best-practices': 1, seo: 0.9 },
  },
};
```

Every key is optional; the values above are the defaults, apart from `pages` (default `['/']`).
To keep the config file somewhere else, set `GUARDRAILS_CONFIG` to its path.

You can also call the checks yourself in any Playwright test. Start the two listeners before
`page.goto()`:

```js
import { thirdPartyRequests, consoleErrors, cookiesSet, axeViolations } from './lib/checks.mjs';

const requests = thirdPartyRequests(page, baseURL, { allow: [] });
const errors = consoleErrors(page);
await page.goto('/', { waitUntil: 'networkidle' });
expect(requests.found()).toEqual([]);
expect(await cookiesSet(context)).toEqual([]);         // names only, never values
expect(await axeViolations(page)).toEqual([]);
expect(errors.found()).toEqual([]);
```

**3. Lighthouse (manual, or an optional CI step)**

```sh
node bin/lighthouse.mjs --config guardrails.config.mjs
```

This serves your built `dist` folder on `127.0.0.1` and runs Lighthouse in Playwright's Chromium.
It isn't part of `npm test`, because it's slow and performance scores vary from machine to
machine. Run it before a release, or as its own CI job.

## Verify it

```sh
npm test            # unit tests (node:test), then browser tests (@playwright/test, Chromium)
```

- **Unit tests** (`test/unit/`) cover the build-folder check (each kind of problem, the config
  file and the flags, exit codes), the Lighthouse threshold logic as a pure function, config
  loading, the local file server (including attempts to escape its folder), the third-party rule,
  and this folder's `EXPORT-MANIFEST.json`.
- **Browser tests** run the ready-to-copy spec on `example/good/` (two pages, two widths: all
  checks pass). Then each page in `example/bad/` must fail **exactly** the one check it was built
  to break, with the expected reason, and pass the other three:
  - `third-party.html` loads a script from a second local server on another port (a different
    origin), never from a real outside website,
  - `cookie.html` sets a cookie from a script,
  - `no-alt.html` has an image with no alt text (axe rule `image-alt`),
  - `console-error.html` calls `console.error`.
- The build-folder tests copy `example/bad/built-site/` (which holds an `originals/` folder and a
  `.map` file) to a temp folder and generate a 301 KB file there, so the oversized file is never
  committed.
- **Everything runs offline.** All servers listen on `127.0.0.1`, and every browser test also
  fails if any request leaves `127.0.0.1`.
- `EXPORT-MANIFEST.json` lists every file in this folder with its size and SHA-256, and a unit
  test checks that the files on disk still match.

## What it deliberately leaves out

- **Security headers and Content-Security-Policy.** These depend on your host (its config files,
  CDN or server), so a check on the built files can't see them. Check them on your deployed site.
- **Server-side logging.** A static site can be tracking-free while the server or CDN in front of
  it still logs visitors. That's outside what a browser test can observe.
- **Anything that needs the network.** All checks run against a local copy. They don't fetch your
  live site, call outside APIs, or download anything at test time (apart from the one-time
  browser install).
- **A full privacy audit.** Passing these checks means the pages you listed sent no third-party
  requests and set no cookies during a page load. It doesn't cover pages you didn't list, code
  that only runs after user actions, forms that post data elsewhere, or what you do with
  server-side data.

## Licence

MIT, copyright Brandon Carter. See [LICENSE](LICENSE). Product names and artwork are not licensed:
see the root [NOTICE](../../NOTICE).

## Provenance

Rewritten from scratch for this repo, based on the checks used on the Sentry Sam website. Not
exported with history.
