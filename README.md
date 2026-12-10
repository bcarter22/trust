# trust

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

## How each project is verified

Every project in `projects/` has to pass the same four checks before it can be committed or pushed:

1. **Tests.** The project's own tests run, along with the tests for the repo's tools.
2. **Licence headers.** Every source file starts with an SPDX licence line, and that line has to
   match the project's own `LICENSE` file.
3. **Secrets scan.** [gitleaks](https://github.com/gitleaks/gitleaks) scans the files and the
   staged changes for keys, tokens and passwords.
4. **Export manifest.** Code enters this repo only through `tools/export.mjs`, which copies an
   explicit list of files and records each file's size and SHA-256 in `EXPORT-MANIFEST.json`.
   You can check that the files here are exactly the ones listed.

## Projects

| Project | What it is | Why it's interesting | Licence |
|---|---|---|---|
| [Sentry Sam (trust subset)](sentry-sam/) | The read-only guard, offline licence check and local storage of Sentry Sam, a Chrome extension that warns about trick emails in Gmail | Shows that Sam only reads and sends nothing anywhere, with a script anyone can run against the Chrome Web Store package | FSL-1.1-MIT (UpStartWebs L.L.C.) |
| [static-site-guardrails](projects/static-site-guardrails) | Checks that a static site sends no third-party requests, sets no cookies, has zero axe violations and ships no source files | "No tracking" becomes a test that fails, not a promise | MIT |
| [ai-handoff-kit](projects/ai-handoff-kit) | A guide, templates and small tools for directing AI coding agents: write the brief, verify the evidence, gate the commit | A repeatable, testable process for AI-assisted development, written for non-engineers too | MIT |

Sentry Sam sits in `sentry-sam/` at the top level rather than in `projects/`. It comes in through
its own export pipeline (in the private Sentry Sam repository) with its own export manifest
(`sentry-sam/EXPORT.md`) instead of `tools/export.mjs`, its tests and package checker run in
`.github/workflows/ci.yml`, and the gate's per-project checks skip it for now. To check the
store's Sentry Sam yourself, see [sentry-sam/README.md](sentry-sam/README.md#verify-it).

Every other project lives under `projects/` with its own README, licence and export manifest.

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

## What you won't find here

- **Client work.** Nothing I've built for a client or an employer, and no client names.
- **Secrets.** No keys, tokens, passwords or credentials. The gate is there to keep it that way.
- **User data.** No personal data, messages, logs or databases from real people.
- **Product cores.** The parts that make a product a product (detection rules, prompts, pricing,
  core engines) stay private. What you will find is the code that handles your data and the checks
  that prove the privacy claims.

## Contact

Email **hello@brandoncarter.dev**. To report a security problem, see [SECURITY.md](SECURITY.md)
and please don't open a public issue.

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
| 4 | `tools/check-structure.mjs` | Every project has a `LICENSE` and a `README.md` with the headings from `templates/PROJECT_README.md`, and is listed in the Projects table above |
| 5 | `tools/check-forbidden.mjs` | Tracked and staged content holds none of the terms in a local denylist kept **outside** the repo (`%USERPROFILE%\.trust\denylist.txt`). It prints `path:line` only, never the term. Without a denylist it fails locally and is skipped, with a warning, in CI |
| 6 | gitleaks | `gitleaks dir --redact` over the working tree, and `gitleaks git --staged --redact` over staged changes, using `.gitleaks.toml` (the default rules, with no allowlists) |

**Where it runs**

- `.githooks/pre-commit` and `.githooks/pre-push` both run the gate. After cloning, turn them on
  with `git config core.hooksPath .githooks`.
- `.github/workflows/verify.yml` runs the gate on every push and pull request. The actions are
  pinned to commit SHAs, the token is read-only, and gitleaks is downloaded from its release with a
  fixed SHA-256 check.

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
it in, add the project's `LICENSE`, and add a row to the Projects table.
