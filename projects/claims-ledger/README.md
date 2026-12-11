# claims-ledger

A build check that fails when a number on your site has no source. You write each figure as a small
marker, `[[293|tests.total]]`, and keep a ledger file that says where every figure comes from. The
build fails on any number without a marker, any marker without a ledger entry, any entry nobody uses,
and any figure that doesn't match its recorded value. Then it publishes the ledger as a page, so
readers can check the figures too.

"Every figure traces to a source" stops being a promise and becomes a rule the build enforces.

## What it is

A command-line tool and a small library (Node 20 or later; the core uses only Node's built-ins).
Playwright is an optional dev dependency, used only for pages whose text is written by JavaScript.

**In your content** (Markdown, HTML, Astro, JSON strings, JS/TS string literals):

```md
The recipe box holds [[1,240|recipes.total]] recipes and about
[[~3.1k|cooks.monthly|approx]] cooks use it each month. Our [[#3]]-step pantry check is a name.
```

**In `claims.json`:**

```json
{
  "recipes.total": { "value": 1240, "source": "https://example.com/stats/recipes", "date": "2026-12-01" },
  "cooks.monthly": { "value": 3140, "source": "analytics export, November 2026", "date": "2026-12-01", "note": "Signed-in accounts only." }
}
```

Every entry needs a number `value`, a non-empty `source` (a URL, a command, a document) and a real
`date`; `note` is optional. Any other field fails.

### Markers

| Write | Means |
|---|---|
| `[[293\|tests.total]]` | show "293"; the ledger value must be exactly 293 ("1,240", "40%" and "3x" read as 1240, 40 and 3) |
| `[[~290\|tests.total\|approx]]` | approximate: within the tolerance (default 10%) |
| `[[290+\|tests.total\|floor]]` | at least: the value is at or above 290, and within the tolerance of it |
| `[[1.2k\|users.total\|compact]]` | abbreviated: the value rounded to the shown precision (k, M, B) |
| `[[#2026]]` | an escape: this number is not a claim (a year, a model number, a name) |

Without a format flag, "~290", "290+" or "1.2k" fail, so a rounded figure can't pass as exact.

### The build rules

`claims check <globs...> --ledger claims.json` fails, with `file:line:col` for each problem, on:

- **figure-outside-marker**: a number in visible text that isn't in a marker
- **unknown-key**: a marker whose key isn't in the ledger
- **stale-entry**: a ledger entry no marker uses (it points at the entry's line in the ledger)
- **shown-mismatch**: shown text that disagrees with the value, or uses an unknown format

With `maxAgeDays` in the config, entries recorded longer ago than that produce a warning.

### What counts as a number

A number standing on its own: `293`, `1,240`, `4.5`, `40%`, `3x`, `1.2k`, `250 ms`, `$5`.
A digit that's part of a word isn't one: `h1`, `v2`, `mt-4`, `3D`, `#12`, `/2024/`, `base64`.

Not read at all: code samples and inline code, comments, `<script>` and `<style>`, HTML tags and their
attributes, front matter, link targets, JSON keys and number values, JS/TS code outside strings, and
Astro `{expressions}`. A marker in one of the quiet places (an `alt` text, a `<title>`, a JSON string)
is still checked against the ledger and turns into plain text.

### Ignore patterns

Some numbers are never claims. These presets are on by default:

| Preset | Ignores | Still fails |
|---|---|---|
| `iso-date` | `2026-12-11`, `2026-12-11T09:30Z` | |
| `version` | `v2`, `v1.4.2-beta`, `3.0.1` | `1.4` (two parts read as a decimal) |
| `list-marker` | `1. ` and `2) ` at the start of a Markdown line | the numbers inside the item |
| `year-in-context` | `© 2026`, `&copy; 2026`, `since 2019`, `in 2024`, `2019–2026`, `2021 to present` | `2048 users`, `2026 tests pass` |

Replace or extend the list in a config file (preset names or regular expressions):

```json
{ "ignore": ["iso-date", "version", "\\bRFC \\d+\\b"], "tolerance": 0.05, "maxAgeDays": 180 }
```

`"ignore": []` turns every preset off, so only `[[#...]]` escapes remain.

### Build and the public ledger

`claims build <globs...> --ledger claims.json --out dist [--base src]` runs the check first and writes
nothing if it fails. Otherwise it copies each file with its markers stripped:

- In HTML, Markdown and Astro, a marker in visible text becomes `<span data-claim="tests.total">293</span>`
  and an escape becomes `<span data-claim-exempt>2026</span>`.
- Everywhere else (attributes, `<title>`, JSON, JS strings) it becomes the plain shown text.

It also writes `claims.html`, a self-contained page with no scripts listing every figure, where it
is shown, its source and date, plus `claims.json` with the same data. Frameworks can call
`transform()` directly; see `examples/astro`.

### The rendered check

`claims rendered dist [--ledger claims.json]` reads the built HTML and fails on any number in visible
text that isn't inside an element with `data-claim` or `data-claim-exempt`. It catches figures that
appear after the source check: template expressions, a CMS, a hand edit to the output. With
`--ledger`, every `data-claim` key must exist in the ledger. It skips `<head>`, scripts, styles,
`<template>`, `<noscript>` and `hidden` elements. It also takes a single file or an `https://` URL.

`claims rendered dist --browser` does the same in headless Chromium, for text that JavaScript writes
after load. A folder is served from `127.0.0.1`, and any request to another origin is blocked and
counted, so the check never reaches the internet.

### Examples

- `examples/markdown`: content files, a ledger and the build.
- `examples/html`: one page, including a marker inside `alt` and `<title>`.
- `examples/astro`: `claims-integration.mjs`, a minimal Astro integration. It checks the source at
  `astro:build:start`, strips markers in a Vite transform, checks the built pages at
  `astro:build:done`, and writes `claims.html`. It fits the
  [privacy-first-astro-starter](../privacy-first-astro-starter/) as one more line in
  `astro.config.mjs`.

## Who it's for

Anyone publishing numbers about their work who wants each figure to be traceable: portfolios,
product pages, case studies, reports, release notes.

## Run it

```sh
npx degit bcarter22/trust/projects/claims-ledger claims-ledger
node claims-ledger/bin/claims.mjs check "content/**/*.md" --ledger claims.json
node claims-ledger/bin/claims.mjs build "content/**/*.md" --ledger claims.json --out dist --base content
node claims-ledger/bin/claims.mjs rendered dist --ledger claims.json
```

Exit codes: `0` clean; `1` problems found (a build writes nothing); `2` bad input or usage.
Add `--json` for machine-readable output and `--config claims.config.json` for settings.

For `--browser`, install the dev dependency and Chromium first:

```sh
npm ci
npx playwright install chromium
```

## Verify it

```sh
cd projects/claims-ledger
npm ci
npx playwright install chromium
npm test
```

The tests use only fictional numbers and sources, written to temporary folders at test time:

- every build rule, passing and failing, with `file:line:col`
- every escape and ignore preset, including a real number dressed up as a year
- each file type
- the build output, the ledger page and byte-identical rebuilds
- the static rendered check catching a number added after the build
- browser mode catching a script-written number with zero outside requests
- the CLI, the shipped examples and the Astro integration's hooks

## What it deliberately leaves out

- **It checks that a source is recorded, not that the source is true.** A ledger entry is only as
  honest as the person who writes it. Publishing `claims.html` lets readers check.
- **No fetching of sources.** It never visits your source URLs or re-runs your commands to confirm a
  value. Refresh the ledger yourself, and use `maxAgeDays` as a reminder.
- **Human judgement still decides what counts as a claim.** The `[[#...]]` escape and the ignore
  patterns can wave any number through. Reviewers should read them like any other exception.
- **Number words** ("three times faster", "a dozen") aren't detected.
- In JS/TS only string literals are read, not JSX text between tags. Keep figures in strings or
  content files, or let the rendered check catch them.
- Numbers in attributes (`alt`, `aria-label`, `title="..."`) aren't checked, at the source or in the
  rendered page. A marker placed there is still checked against the ledger.

## Licence

MIT. See [LICENSE](LICENSE).

## Provenance

Generic rewrite of the claims check that guards the numbers on my portfolio. Written from scratch for
this repo; not exported with history.
