# privacy-first-astro-starter

A static website starter for small businesses. It sets no cookies, runs no analytics, loads nothing
from other companies, sends strict security headers, and passes accessibility checks from the first
build. Every page weighs about 5–7 KB.

## What it is

An [Astro](https://astro.build) project that builds plain HTML and CSS: six pages (home, about,
services, privacy, contact, 404), a sitemap and a robots.txt. There is no client-side framework. The
only JavaScript is a 1 KB "Copy address" button on the contact page, and the page works without it.

- **One file for the business:** `site.config.mjs` holds the name, tagline, address of the site,
  navigation, colours, contact email and social links. The build stops with a plain message if
  something is missing or unsafe, for example:
  - a colour pair under 4.5:1 contrast
  - a social link that isn't https
  - an image hosted somewhere else
- **One file for the security headers:** `headers.config.mjs`. `npm run headers` writes it out for
  each host:

  | Host | File |
  |---|---|
  | Vercel | `vercel.json` |
  | Netlify, Cloudflare Pages | `public/_headers` |
  | nginx | `deploy/nginx-headers.conf` (include it in your `server` block; comments inside explain) |
  | Hosts that can't send headers (GitHub Pages) | a `<meta>` CSP in every page, derived from the same list |

  The headers:
  - `Content-Security-Policy: default-src 'self'; img-src 'self' data:; script-src 'self'; style-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'`
  - `Referrer-Policy: no-referrer`
  - `Permissions-Policy` denying camera, microphone, geolocation, browsing-topics, payment, USB
    and the rest. (No `interest-cohort`: Chrome dropped that feature and warns about it in the console.)
  - `X-Content-Type-Options: nosniff`
  - `Cross-Origin-Opener-Policy: same-origin`
  - `Strict-Transport-Security: max-age=63072000; includeSubDomains`. Add `preload` only once every
    subdomain serves HTTPS, then submit the domain at hstspreload.org. Domains under `.dev` and
    `.app` are preloaded for HTTPS already, so browsers never try plain http there.

  The `<meta>` version leaves out `frame-ancestors`, because browsers ignore it in a `<meta>` tag.
  Only a real header stops other sites framing yours.
- **Accessible by default:** landmarks, a skip link, a visible focus ring, one `h1` per page,
  `prefers-reduced-motion` and `prefers-color-scheme` respected, and a layout that works down to
  360 px wide.
- **Fonts:** the system font stack, so there's no font download. To use your own typeface, put the
  `.woff2` file and its licence (for example `OFL.txt`) in `public/fonts/`, then add an `@font-face`
  rule to `src/styles/global.css`. Never link a hosted font service: it would break the CSP and send
  every visitor's IP address to that service.
- **Link previews:** Open Graph tags come from `site.config.mjs`. `ogImage` must be a local `.png`
  or `.jpg` (1200×630) in `public/`.

## Who it's for

Small businesses, and the developers or agencies who build sites for them, who want a site that
can honestly say "no tracking" and keep saying it after the next edit.

## Run it

Node 22.23.4 or later (Astro's minimum).

```sh
npx degit bcarter22/trust/projects/privacy-first-astro-starter my-site
cd my-site
npm ci
# edit site.config.mjs (and the placeholder copy in src/pages/)
npm run build        # writes the header files, then builds dist/
npm run preview      # look at it locally
```

Deploy `dist/` to any static host:

- Vercel and Netlify pick up `vercel.json` / `_headers` automatically.
- On nginx, include `deploy/nginx-headers.conf`.
- Anywhere else, the `<meta>` fallback still applies the CSP.

Astro's telemetry is switched off in every script (`scripts/astro.mjs`), so building makes no
network calls.

## Verify it

```sh
npm test             # builds, then runs every node:test suite below
npm run guardrails   # just the browser checks, on the current dist/
```

`npm test` runs 27 tests:

| Suite | What it proves |
|---|---|
| `test/guardrails.test.mjs` (3) | The built site passes [static-site-guardrails](../static-site-guardrails): `check-dist` (no source files, nothing over 300 KB), then all six pages at 360 and 1280 px with zero third-party requests, zero cookies, zero axe (WCAG 2 A/AA) violations and zero console errors. |
| `test/headers.test.mjs` (5) | `vercel.json`, `_headers` and the nginx snippet are exactly what `headers.config.mjs` renders. Parsed back, they carry the same headers in the same order. The `<meta>` CSP in every built page is the header CSP minus only `frame-ancestors`. |
| `test/pages.test.mjs` (6) | Every page has exactly one `h1`, a `lang` and a title. It has the skip link, landmarks and canonical link, and no inline style, inline script or `on…=` handler. Only the contact page loads a script. The sitemap lists every page but the 404. |
| `test/urls.test.mjs` (2) | Nothing in `dist/` uses `http://` or points at another host. The only exceptions are the social links from `site.config.mjs`, and only as `<a href>`, plus XML namespace names. A second test shows the scan catches each kind of mistake. |
| `test/site-config.test.mjs` (8) | The config validation rejects each kind of mistake. |
| `test/manifest.test.mjs` (3) | Every file matches `EXPORT-MANIFEST.json`. |

The browser checks use static-site-guardrails from the folder next to this one. Copied out on its
own, `npm test` **fails** (it doesn't skip) and prints how to fetch it:

```sh
npx degit bcarter22/trust/projects/static-site-guardrails ../static-site-guardrails
cd ../static-site-guardrails && npm ci && npx playwright install chromium
```

(`GUARDRAILS_DIR=/path/to/static-site-guardrails` points at a copy somewhere else.)

## What it deliberately leaves out

- **Analytics.** If you need visitor numbers, read your host's server logs or its built-in
  log-based stats. They count requests without cookies or scripts in the visitor's browser.
- **A contact-form backend.** Forms need a server or a third-party service, and both collect data.
  The contact page uses a `mailto:` link and a copy button instead.
- **A CMS.** Content lives in `.astro` files and `site.config.mjs`.
- **Client-side JavaScript frameworks**, islands and view transitions.
- **A cookie banner.** Nothing on the site sets a cookie, so there is nothing to ask consent for.
  If you add something that does, you will need one, and the guardrails will fail until you deal
  with it.
- **Legal advice.** `src/pages/privacy.astro` is a template with `[bracketed]` placeholders: fill
  them in and have it checked for your jurisdiction.
- **Type checking.** The project is TypeScript-ready (`tsconfig.json`), but `astro check` needs
  extra packages, so it isn't installed by default.

## Licence

MIT, UpStartWebs L.L.C. See [LICENSE](LICENSE). Product names and artwork are not licensed: see the
root [NOTICE](../../NOTICE).

## Provenance

Written from scratch for UpStartWebs client sites. Not exported with history; the files are listed
with their sizes and hashes in `EXPORT-MANIFEST.json`.
