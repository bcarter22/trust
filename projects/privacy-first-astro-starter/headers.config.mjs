// SPDX-License-Identifier: MIT
// The ONE source for the site's security headers. `npm run headers` (also part of `npm run build`)
// writes them into vercel.json, public/_headers (Netlify, Cloudflare Pages) and deploy/nginx-headers.conf,
// and the page layout derives its <meta> CSP fallback from the same list. Never edit those files by hand:
// a test fails if any of them drifts from this one.

export const csp = {
  'default-src': ["'self'"],
  'img-src': ["'self'", 'data:'],
  'script-src': ["'self'"],
  'style-src': ["'self'"],
  'frame-ancestors': ["'none'"],
  'base-uri': ["'self'"],
  'form-action': ["'self'"],
};

// Every powerful browser feature, switched off. Add `feature=(self)` only if a page really needs one.
export const permissions = [
  'accelerometer', 'autoplay', 'bluetooth', 'browsing-topics', 'camera', 'display-capture',
  'encrypted-media', 'fullscreen', 'geolocation', 'gyroscope', 'hid', 'idle-detection',
  'interest-cohort', 'magnetometer', 'microphone', 'midi', 'payment', 'picture-in-picture',
  'publickey-credentials-get', 'screen-wake-lock', 'serial', 'usb', 'xr-spatial-tracking',
];

// HSTS: two years, subdomains included. Only add `preload` once every subdomain serves HTTPS, and
// submit the domain at hstspreload.org. Domains under .dev and .app are already preloaded for HTTPS.
export const hsts = 'max-age=63072000; includeSubDomains';

export const headers = [
  ['Content-Security-Policy', Object.entries(csp).map(([k, v]) => `${k} ${v.join(' ')}`).join('; ')],
  ['Referrer-Policy', 'no-referrer'],
  ['Permissions-Policy', permissions.map((f) => `${f}=()`).join(', ')],
  ['X-Content-Type-Options', 'nosniff'],
  ['Cross-Origin-Opener-Policy', 'same-origin'],
  ['Strict-Transport-Security', hsts],
];
