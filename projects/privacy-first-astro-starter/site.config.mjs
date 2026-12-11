// SPDX-License-Identifier: MIT
// Everything about the business lives here. Edit this file, then `npm run build`.
// The build stops with a clear message if anything below is missing or unsafe (scripts/site-config.mjs).
export default {
  name: 'Example Bakery',
  tagline: 'Fresh bread, baked every morning.',
  description: 'A neighbourhood bakery. Bread, pastries and cakes to order.',
  // The address the site will live at: https, no path. Used for canonical links, Open Graph and the sitemap.
  url: 'https://www.example.com',
  lang: 'en',
  email: 'hello@example.com',
  nav: [
    { label: 'Home', href: '/' },
    { label: 'About', href: '/about/' },
    { label: 'Services', href: '/services/' },
    { label: 'Contact', href: '/contact/' },
  ],
  // Text and accent colours must reach 4.5:1 contrast on the background, in both schemes.
  colours: {
    light: { background: '#fbfaf7', text: '#1d1d1b', muted: '#565650', accent: '#1f5f8b' },
    dark: { background: '#151513', text: '#eeede8', muted: '#b4b3ac', accent: '#8cc4ec' },
  },
  // Plain links only: no embeds, widgets or share buttons (those load third-party code and set cookies).
  // Example: { label: 'Instagram', href: 'https://www.instagram.com/yourbusiness' }
  socials: [],
  // Optional. A local image for link previews, e.g. '/og.png' placed in public/ (1200x630 PNG or JPEG).
  ogImage: null,
};
