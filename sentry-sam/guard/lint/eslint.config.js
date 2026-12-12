// SPDX-License-Identifier: FSL-1.1-MIT
// READ-ONLY GUARD, LAYER 3 (lint half). The bundle scan (apps/extension/scripts/bundle-grep.mjs) is the other half.
import tseslint from 'typescript-eslint';

const msg = (what) => `${what} is forbidden: Sentry Sam is read-only and local-only. See SECURITY.md.`;

/** Network + dynamic code: forbidden everywhere in Sam's own code. */
const everywhere = [
  { selector: "CallExpression[callee.name='fetch']", message: msg('fetch() outside gmailReadOnlyGet') },
  { selector: "CallExpression[callee.property.name='fetch']", message: msg('fetch() outside gmailReadOnlyGet') },
  { selector: "NewExpression[callee.name=/^(XMLHttpRequest|WebSocket|EventSource|WebTransport|RTCPeerConnection|Worker|SharedWorker)$/]", message: msg('Opening a network channel or worker') },
  { selector: "Identifier[name=/^(XMLHttpRequest|WebSocket|EventSource|WebTransport)$/]", message: msg('This network API') },
  { selector: "MemberExpression[property.name='sendBeacon']", message: msg('navigator.sendBeacon') },
  { selector: "CallExpression[callee.name='eval']", message: msg('eval') },
  { selector: "NewExpression[callee.name='Function']", message: msg('new Function') },
  { selector: "CallExpression[callee.name='Function']", message: msg('Function()') },
  { selector: "CallExpression[callee.name='importScripts']", message: msg('importScripts') },
  { selector: "ImportExpression[source.type!='Literal']", message: msg('Dynamic import of a computed path') },
  { selector: "ImportExpression[source.value=/^(https?:)?\\/\\//i]", message: msg('Importing code from a web address') },
  { selector: "JSXAttribute[name.name='dangerouslySetInnerHTML']", message: msg('dangerouslySetInnerHTML (email text must be rendered as text)') },
  { selector: "AssignmentExpression[left.property.name=/^(innerHTML|outerHTML)$/]", message: msg('Assigning innerHTML/outerHTML') },
  { selector: "CallExpression[callee.property.name=/^(insertAdjacentHTML|write|writeln|setHTMLUnsafe)$/]", message: msg('Writing HTML strings into a page') },
];

/** Everything the Gmail content script must never do to the page (LAYER 1). */
const inGmail = [
  { selector: "CallExpression[callee.property.name=/^(click|focus|blur|submit|requestSubmit|dispatchEvent|execCommand|select|scrollIntoView|scrollTo|scrollBy|showModal|setSelectionRange|setRangeText)$/]", message: msg('Driving the Gmail page') },
  { selector: "NewExpression[callee.name=/^(Event|CustomEvent|UIEvent|MouseEvent|KeyboardEvent|InputEvent|PointerEvent|TouchEvent|FocusEvent|WheelEvent|DragEvent|ClipboardEvent|CompositionEvent|SubmitEvent)$/]", message: msg('Creating input events') },
  { selector: "CallExpression[callee.property.name=/^(createEvent|initEvent|initMouseEvent|initKeyboardEvent)$/]", message: msg('Creating input events') },
  { selector: "CallExpression[callee.property.name=/^(pushState|replaceState|assign|reload|go|back|forward|postMessage)$/]", message: msg('Navigation / history / postMessage') },
  { selector: "CallExpression[callee.object.name='window'][callee.property.name='open']", message: msg('window.open') },
  { selector: "CallExpression[callee.name='open']", message: msg('open()') },
  { selector: "AssignmentExpression[left.type='MemberExpression'][left.property.name=/^(href|location|hash|search|pathname|src|action|value|checked|selected|textContent|innerText|className|id|title|cookie|designMode|contentEditable)$/]", message: msg('Writing to page properties (Sam only writes to its own badge nodes; add a justified disable there)') },
  { selector: "AssignmentExpression[left.name='location']", message: msg('Assigning location') },
  { selector: "MemberExpression[object.name='document'][property.name=/^(cookie|forms)$/]", message: msg('Reading cookies or forms') },
  { selector: "MemberExpression[property.name=/^(localStorage|sessionStorage|indexedDB|clipboard)$/]", message: msg("Using the page's storage or clipboard") },
  // Audit 2026-12-12 A1-1: an element Sam adds must never load anything (an image or frame address
  // built from email text would be a network request from the Gmail page).
  { selector: "CallExpression[callee.property.name=/^setAttribute(NS)?$/] > Literal.arguments[value=/^(src|srcset|href|xlink:href|action|formaction|data|poster|background|ping|codebase|archive|imagesrcset)$/i]", message: msg('Setting an address attribute (src, href, ...) on the Gmail page') },
  { selector: "CallExpression[callee.property.name=/^createElement(NS)?$/] > Literal.arguments[value=/^(img|image|picture|script|iframe|frame|frameset|link|object|embed|applet|video|audio|source|track|use|a|area|form|base|meta|portal|fencedframe)$/i]", message: msg('Creating an element that can load or navigate (img, script, iframe, link, a, ...) on the Gmail page') },
  { selector: "NewExpression[callee.name=/^(Image|Audio|Option)$/]", message: msg('Creating an Image/Audio element on the Gmail page') },
];

export default tseslint.config(
  { ignores: ['**/node_modules/**'] },
  ...tseslint.configs.recommended,
  {
    files: ['guard/src/**/*.ts', 'license-verify/**/*.ts', 'storage/**/*.ts'],
    rules: {
      'no-restricted-syntax': ['error', ...everywhere],
      'no-eval': 'error',
      'no-implied-eval': 'error',
      'no-new-func': 'error',
      'no-script-url': 'error',
      'no-restricted-globals': ['error', 'fetch', 'XMLHttpRequest', 'WebSocket', 'EventSource'],
      'no-restricted-properties': [
        'error',
        { object: 'navigator', property: 'sendBeacon', message: msg('sendBeacon') },
        { object: 'window', property: 'fetch', message: msg('fetch') },
        { object: 'globalThis', property: 'fetch', message: msg('fetch') },
        { object: 'self', property: 'fetch', message: msg('fetch') },
        { object: 'document', property: 'write', message: msg('document.write') },
      ],
      '@typescript-eslint/no-explicit-any': 'error',
    },
  },
  {
    // Layer 1: the Gmail content script and everything it is built from.
    files: ['guard/src/**/*.ts'],
    rules: {
      'no-restricted-syntax': ['error', ...everywhere, ...inGmail],
    },
  },
  {
    // Layer 2: the single allowed network call lives here.
    files: ['guard/src/readonly-get.ts'],
    rules: { 'no-restricted-globals': 'off' },
  },
  {
    files: ['guard/scripts/**', 'guard/tests/**', 'verify/**', '**/*.config.{js,ts}'],
    rules: { '@typescript-eslint/no-explicit-any': 'off' },
  },
);
