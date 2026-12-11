# Adding an item to the depot

Every item on the shelves is a folder with its own licence, README and tests, plus one small JSON
file that describes it. The cards, rarity and README listings are generated from those, so adding
an item is the same five steps every time.

## 1. Put the item in `projects/<name>`

Either export it from another folder with `tools/export.mjs` (it copies only the files your
allowlist names, and refuses secrets, large files and stray binaries), or write it fresh in place.
Then:

- add a `LICENSE` (start from `templates/LICENSE-MIT` or `templates/LICENSE-FSL-1.1-MIT`);
- add a `README.md` from `templates/PROJECT_README.md`, keeping every `##` heading;
- give every source file an `SPDX-License-Identifier` line that matches the licence;
- add `EXPORT-MANIFEST.json` (`tools/export.mjs` writes it for you).

## 2. Add `depot/items/<name>.json`

```json
{
  "id": "<name>",
  "name": "<display name, up to 40 characters>",
  "path": "projects/<name>",
  "type": "tool",
  "maker": "<the licensor, exactly as in the LICENSE copyright line>",
  "licence": "MIT",
  "pitch": "<one line, up to 112 characters>",
  "who": "<who it's for>",
  "grab": true,
  "claims": [
    { "text": "<something the item promises>", "test": "projects/<name>/test/<file that proves it>" }
  ]
}
```

- `type` is one of `guide`, `tool`, `library`, `template`, `audit`.
- `grab: false` means audit only: it's there to be read and checked, not taken.
- `claims` and `flagship` are optional. Each claim's `test` must be a test file inside the item
  that exists. `flagship: true` is for the one or two items that matter most.
- Any other field is an error, and so is a `maker` or `licence` that doesn't match the item's
  `LICENSE`.
- The `maker` must also be listed in [`depot/makers.json`](makers.json) (name, https link,
  tagline, `rel`). Cards, panels and the README link the maker from there. A new licensor needs a
  new entry first, with a plain link: no query string or tracking parameters, and `rel` of `author`
  (or `me author` for your own site).

You never set rarity. The tool works it out from evidence:

| Rarity | Rule |
|---|---|
| Common | No code (a guide or template). |
| Uncommon | Code + tests. |
| Rare | Uncommon + the CI workflow covers it + pinned dependencies, or none. |
| Epic | Rare + at least one claim whose test file exists. |
| Legendary | Epic + `flagship: true`. |

An item missing the evidence for its tier drops to the tier below.

## 3. Generate the shelves

```sh
node tools/depot.mjs
```

This writes `depot/cards/<name>.svg`, refreshes `depot/hero.svg`, and rewrites the parts of
`README.md` and `projects/README.md` between the `<!-- depot:start -->` and `<!-- depot:end -->`
markers. It prints each item's rarity and the evidence behind it. Anything outside the markers is
left alone.

## 4. Run the gate

```sh
git add projects/<name> depot README.md projects/README.md
node tools/gate.mjs
```

Stage first: some checks read what is staged. The gate includes `node tools/depot.mjs --check`,
which fails if a card or README block is out of date, if a claim points at a missing test, or if a
folder in `projects/` has no item file.

## 5. Commit and push

Commit with a message that names the item, then push. The `pre-commit` and `pre-push` hooks run the
gate again, and CI runs it on GitHub.

The walk-in site at <https://depot.brandoncarter.dev/> rebuilds itself: once the push reaches `main`,
`.github/workflows/pages.yml` builds it from `depot/items`, `depot/finds` and the cards, checks it with static-site-guardrails and deploys
it. To preview it first, run `node tools/build-site.mjs` and open `site/dist/index.html`, or run
`node tools/site-check.mjs` for the full check.

## Adding a find (someone else's project)

Finds are link cards only: nothing from the other project is copied into this repo.

1. Add `depot/finds/<owner>__<repo>.json` with `url` (`https://github.com/<owner>/<repo>`),
   `category` (`workflow`, `design`, `content`, `agents`, `security`, `scraping` or `reference`),
   and a one-line `note`. Optional: `pairs_with` (ids of items in `depot/items/`), `caution`, and
   `licence_note` (a short label such as `per-skill`, for a repo that licenses each folder separately
   so GitHub reports no single licence; it turns off the "no licence" flag, so say in `caution` what to check).
2. Run `node tools/finds.mjs` to fetch its stats into `depot/finds/_stats.json` (set `GITHUB_TOKEN`
   to avoid the API's low anonymous rate limit). The gate itself never uses the network.
3. Run `node tools/depot.mjs`, then the gate, then commit and push.

Every Monday `.github/workflows/finds-refresh.yml` refreshes the stats and opens a pull request when
they change. Merging that pull request redeploys the walk-in site with the new numbers.
