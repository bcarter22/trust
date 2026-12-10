# The depot

<!-- depot:start -->
<p align="center"><img src="depot/hero.svg" width="840" alt="The depot: a comic-style warehouse with shelves of crates under a big sign that reads THE DEPOT"></p>

**A personally curated warehouse of things I've built. Every item is audited, tested where there's code, and free to take under its own licence.**

## Grab an item

Copy one item into a folder of its own, without the rest of the repo or its history:

```sh
npx degit bcarter22/trust/projects/<name> <name>
```

[degit](https://github.com/Rich-Harris/degit) is a third-party tool, not part of this repo; `npx` downloads and runs it from npm.

No npm? Git's sparse checkout fetches only the folder you ask for:

```sh
git clone --depth 1 --filter=blob:none --sparse https://github.com/bcarter22/trust.git
cd trust
git sparse-checkout set projects/<name>
```

Last resort: **Code → Download ZIP** on GitHub gives you the whole repo; keep the folder you want.

Items marked **audit only** are here to be read and checked, not taken. Their README says how to verify them.

## Rarity

Rarity is computed from evidence by `tools/depot.mjs`, never set by hand. An item missing the evidence for its tier drops to the tier below.

| Rarity | Rule |
|---|---|
| ⬜ Common | No code (a guide or template). |
| 🟩 Uncommon | Code + tests. |
| 🟦 Rare | Uncommon + the CI workflow covers it + pinned dependencies, or none. |
| 🟪 Epic | Rare + at least one claim whose test file exists. |
| 🟧 Legendary | Epic + `flagship: true`. |

## The shelves

<p>
<a href="sentry-sam/"><img src="depot/cards/sentry-sam.svg" width="420" alt="Sentry Sam (trust subset), Legendary: The audit-only source for the Sentry Sam product: read-only Gmail guard, offline licence check, storage."></a>
<a href="projects/ai-handoff-kit/"><img src="depot/cards/ai-handoff-kit.svg" width="420" alt="ai-handoff-kit, Epic: Write the brief, verify the evidence, gate the commit: a guide, templates and tools for AI coding agents."></a>
<a href="projects/offline-license-keys/"><img src="depot/cards/offline-license-keys.svg" width="420" alt="offline-license-keys, Epic: Signed licence keys that verify offline, can&#39;t be forged, and say which group holds a typo."></a>
<a href="projects/static-site-guardrails/"><img src="depot/cards/static-site-guardrails.svg" width="420" alt="static-site-guardrails, Epic: Proves a static site sends no third-party requests, sets no cookies, passes axe and ships no source files."></a>
</p>

| Item | Rarity | Evidence | Get it |
|---|---|---|---|
| [Sentry Sam (trust subset)](sentry-sam/) | 🟧 Legendary | code with 43 test cases · CI: ci.yml · 3 pinned dependencies + lockfile · 3 tested claims · flagship | Audit only |
| [ai-handoff-kit](projects/ai-handoff-kit/) | 🟪 Epic | code with 31 test cases · CI: verify.yml · no dependencies · 2 tested claims | `npx degit bcarter22/trust/projects/ai-handoff-kit ai-handoff-kit` |
| [offline-license-keys](projects/offline-license-keys/) | 🟪 Epic | code with 29 test cases · CI: verify.yml · 1 pinned dependencies + lockfile · 3 tested claims | `npx degit bcarter22/trust/projects/offline-license-keys offline-license-keys` |
| [static-site-guardrails](projects/static-site-guardrails/) | 🟪 Epic | code with 31 test cases · CI: verify.yml · 4 pinned dependencies + lockfile · 2 tested claims | `npx degit bcarter22/trust/projects/static-site-guardrails static-site-guardrails` |

**Claims, and the tests that prove them**

Sentry Sam (trust subset):
- Gmail is read with exactly one body-less GET to the one allowlisted path; anything else makes no request ([test](sentry-sam/guard/tests/readonly-get.test.mjs))
- With no account key on the page it stays silent: zero requests ([test](sentry-sam/guard/tests/raw-headers.test.mjs))
- Licence keys are checked offline: verify() makes no network request, and a mistyped key is caught before any signature work ([test](sentry-sam/tests/license-verify.test.mjs))

ai-handoff-kit:
- gated-push commits only what you staged, never runs git add, and stops on failing tests or a secret-scan hit ([test](projects/ai-handoff-kit/test/gated-push.test.mjs))
- A plan row marked done with no verify command is red: done needs evidence ([test](projects/ai-handoff-kit/test/plan-board.test.mjs))

offline-license-keys:
- Keys verify fully offline ([test](projects/offline-license-keys/test/offline.test.mjs))
- Every single-character typo is caught and located ([test](projects/offline-license-keys/test/typos.test.mjs))
- Forged or tampered keys are rejected ([test](projects/offline-license-keys/test/roundtrip.test.mjs))

static-site-guardrails:
- A script from another origin fails the check, with its URL; the allow list is empty by default ([test](projects/static-site-guardrails/test/browser/checks.spec.mjs))
- A build with source folders, source maps or oversized files fails, once per problem, with the reason ([test](projects/static-site-guardrails/test/unit/check-dist.test.mjs))

## Why trust it

Every item passes the same gate before it can be committed or pushed, and again in CI on every push (`node tools/gate.mjs`):

1. **Tests.** Each item's own tests, plus the tests for the repo's tools.
2. **Licence headers.** Every source file carries an SPDX licence line that matches the item's `LICENSE`.
3. **Secrets scan.** [gitleaks](https://github.com/gitleaks/gitleaks) scans the files and the staged changes.
4. **Export manifest.** Each item lists its files with sizes and SHA-256 hashes, so you can check nothing was slipped in.
5. **Forbidden terms.** A private list of client names and personal details, kept outside the repo, must not appear anywhere.
6. **The depot is current.** `node tools/depot.mjs --check` fails if a card, its rarity or this page is out of date.

Details are under [Technical: the gate](#technical-the-gate).

## What you won't find here

- **Client work.** Nothing I've built for a client or an employer, and no client names.
- **Secrets.** No keys, tokens, passwords or credentials. The gate is there to keep it that way.
- **User data.** No personal data, messages, logs or databases from real people.
- **Product cores.** The parts that make a product a product (detection rules, prompts, pricing, core engines) stay private. What you will find is the code that handles your data and the checks that prove the privacy claims.

## Contact

Email **hello@brandoncarter.dev**. To report a security problem, see [SECURITY.md](SECURITY.md) and please don't open a public issue.
<!-- depot:end -->


## What this is

This repo holds the source for the parts of my products where privacy and security matter most,
so anyone can read it and check it. It also holds small tools and guides that other people may
find useful.

## Why it exists

- **Trust.** If a product says "nothing leaves your device" or "your licence key is checked
  offline", you should be able to read the code that makes that true, not just take my word for it.
- **Showing my work.** This is how I build: small pieces, tests for each one, and checks that run
  before anything is published.
- **Being useful.** Some of these pieces solve common problems. You are welcome to reuse them under
  the licence each one carries.

## Licences, in short

- No single licence covers everything here. **Each project's own `LICENSE` file decides** how you
  can use that project.
- Utilities, examples, templates and guides are **MIT**.
- Code tied to a product I sell is **FSL-1.1-MIT**: you can read it, run it and change it for
  most purposes, but you can't use it to build a competing product. Two years after each release,
  that release becomes MIT.
- The repo's own tooling (`tools/`, `.githooks/`, `.github/`, `templates/`) is MIT. See
  [LICENSE](LICENSE).
- Product names, logos and artwork are not licensed at all. See [NOTICE](NOTICE).

Full details are in [LICENSING.md](LICENSING.md).

---

## Technical: the gate

One command runs every check:

```sh
node tools/gate.mjs
```

It needs Node 20 or later and [gitleaks](https://github.com/gitleaks/gitleaks) on your `PATH`.
The tools use only Node built-ins; there are no npm dependencies. The gate runs these steps in
order. Each one runs even if an earlier one fails, and any failure makes the exit code non-zero:

| # | Step | What it checks |
|---|---|---|
| 1 | tools tests | `node --test` over `tools/test/*.test.mjs` |
| 2 | project tests | `npm test` in each `projects/<name>` whose `package.json` has a `test` script. A project with a `package-lock.json` but no `node_modules` fails with "run npm ci in projects/<name>" rather than being skipped |
| 3 | `tools/check-spdx.mjs` | Every source file under `tools/` and `projects/*` has an `SPDX-License-Identifier` in its first 5 lines that matches its licence (`MIT` or `FSL-1.1-MIT`) |
| 4 | `tools/check-structure.mjs` | Every project has a `LICENSE` and a `README.md` with the headings from `templates/PROJECT_README.md`, and is listed on the shelves above |
| 5 | `tools/check-forbidden.mjs` | Tracked and staged content holds none of the terms in a local denylist kept **outside** the repo (`%USERPROFILE%\.trust\denylist.txt`). It prints `path:line` only, never the term. Without a denylist it fails locally and is skipped, with a warning, in CI |
| 6 | `tools/depot.mjs --check` | Every `projects/*` and `sentry-sam/` has a valid item file in `depot/items/`, every claim points at a test file that exists, and the cards, hero and README blocks match what the tool generates (rarity included) |
| 7 | gitleaks | `gitleaks dir --redact` over the working tree, and `gitleaks git --staged --redact` over staged changes, using `.gitleaks.toml` (the default rules, with no allowlists) |

**Where it runs**

- `.githooks/pre-commit` and `.githooks/pre-push` both run the gate. After cloning, turn them on
  with `git config core.hooksPath .githooks`.
- `.github/workflows/verify.yml` runs the gate on every push and pull request. The actions are
  pinned to commit SHAs, the token is read-only, and gitleaks is downloaded from its release with a
  fixed SHA-256 check.

**Where Sentry Sam lives**

Sentry Sam sits in `sentry-sam/` at the top level rather than in `projects/`. It comes in through
its own export pipeline (in the private Sentry Sam repository) with its own export manifest
(`sentry-sam/EXPORT.md`) instead of `tools/export.mjs`, its tests and package checker run in
`.github/workflows/ci.yml`, and the gate's per-project checks skip it for now. To check the
store's Sentry Sam yourself, see [sentry-sam/README.md](sentry-sam/README.md#verify-it).

**Adding a project**

```sh
node tools/export.mjs --src <folder> --allow <allowlist.txt> --dest projects/<name> --dry-run
node tools/export.mjs --src <folder> --allow <allowlist.txt> --dest projects/<name>
```

The allowlist holds one path or glob per line (`*`, `**`, `?`). Only files that match are copied.
Some files are refused even if they match, and any refusal stops the whole export: `.env*`,
`*.pem`, `*.key`, `*.p12`, `*.jks`, `keystore*`, anything with `credential` or `secret` in its
name, `*.db`, `*.sqlite`, `*.eml`, anything inside `.git/`, files over 1 MB, symbolic links, and
binary files unless the allowlist names them by exact path. The manifest records only the source
folder's name, never its full path. Then copy `templates/PROJECT_README.md` into the project, fill
it in, and add the project's `LICENSE`. To put it on the shelves, follow
[depot/ADDING.md](depot/ADDING.md).
