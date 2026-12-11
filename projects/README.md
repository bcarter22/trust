# Projects

Each project in this folder has its own `LICENSE` file, and that file governs the project:

- **MIT** for utilities and examples;
- **FSL-1.1-MIT** for code from commercial products.

<!-- depot:start -->
- [`agent-approval-gate/`](agent-approval-gate/) (MIT, Epic): A person signs off on the exact diff with a key the agent never holds; CI refuses to merge anything else.
- [`ai-handoff-kit/`](ai-handoff-kit/) (MIT, Epic): Write the brief, verify the evidence, gate the commit: a guide, templates and tools for AI coding agents.
- [`check-calibrator/`](check-calibrator/) (MIT, Epic): Proves a test, verify script or AI judge can fail: it must pass good answers and catch broken ones.
- [`claims-ledger/`](claims-ledger/) (MIT, Epic): Fails the build when a number on your site has no sourced ledger entry, then publishes the ledger.
- [`clone-sanitizer/`](clone-sanitizer/) (MIT, Epic): Strips git hooks, hook-like git settings and agent config from an untrusted clone before an agent opens it.
- [`mobile-privacy-guards/`](mobile-privacy-guards/) (MIT, Epic): Build checks that fail on unlisted Android permissions, network calls or remote Capacitor config.
- [`offline-license-keys/`](offline-license-keys/) (MIT, Epic): Signed licence keys that verify offline, can&#39;t be forged, and say which group holds a typo.
- [`polite-fetch/`](polite-fetch/) (MIT, Epic): A fetch() that obeys robots.txt (RFC 9309) on every redirect hop, paces each host and says who it is.
- [`portfolio-mcp/`](portfolio-mcp/) (MIT, Epic): A read-only MCP server for your portfolio: AI assistants answer questions about your work from one JSON file.
- [`privacy-first-astro-starter/`](privacy-first-astro-starter/) (MIT, Epic): Static Astro starter for small-business sites: no trackers, no cookies, strict headers, accessible from day one.
- [`sf-debug-kit/`](sf-debug-kit/) (MIT, Epic): Explains a Salesforce Apex/Flow debug log in plain English and redacts it before you ask an AI about it.
- [`static-site-guardrails/`](static-site-guardrails/) (MIT, Epic): Proves a static site sends no third-party requests, sets no cookies, passes axe and ships no source files.
<!-- depot:end -->

Each entry's rarity is computed by `tools/depot.mjs` (see the [root README](../README.md#rarity)).
Sentry Sam's published code lives in [`../sentry-sam/`](../sentry-sam/).
See [LICENSING.md](../LICENSING.md) for the details.
