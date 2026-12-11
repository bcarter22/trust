# Licensing

## No repo-wide licence for project code

No single licence covers this whole repository. Each project in `projects/<name>/` has its own
`LICENSE` file, and **that file governs that project**. The root [LICENSE](LICENSE) does not
apply to anything under `projects/`.

## Which licence a project gets

| Kind of code | Licence | SPDX id |
|---|---|---|
| Utilities, examples, templates and guides | MIT | `MIT` |
| Code tied to a product I sell | Functional Source License 1.1, MIT Future License | `FSL-1.1-MIT` |

FSL-1.1-MIT lets you use, copy, change and share the code for any purpose except a competing use
(roughly: offering a product or service that competes with the one the code comes from). Two
years after a version is released, that version also becomes available under MIT. The full text
is in [templates/LICENSE-FSL-1.1-MIT](templates/LICENSE-FSL-1.1-MIT), taken unchanged from
<https://fsl.software>.

Every source file carries an `SPDX-License-Identifier` line that matches its project's licence.
The gate (`tools/check-spdx.mjs`) checks this.

## Per-folder licences

| Folder | Licence | SPDX id in its files | Licensor |
|---|---|---|---|
| `sentry-sam/` | FSL-1.1-MIT ([sentry-sam/LICENSE](sentry-sam/LICENSE)) | `FSL-1.1-MIT` | UpStartWebs L.L.C. |
| `projects/<name>/` | that project's own `LICENSE` | `MIT` or `FSL-1.1-MIT` | named in that `LICENSE` |
| `tools/`, `site/`, `.githooks/`, `.github/`, `templates/` | MIT ([LICENSE](LICENSE)) | `MIT` | Brandon Carter |

`sentry-sam/SPDX.md` lists the licence of every exported Sentry Sam file, including the ones whose
format cannot hold a comment (JSON, the public-key file). The Sentry Sam name, logo and cat artwork
are not licensed: see [sentry-sam/NOTICE](sentry-sam/NOTICE) and [NOTICE](NOTICE).

## Not legal advice

The summaries in this repository (here, in the READMEs and in the NOTICE files) are plain-language
descriptions, not legal advice; the licence texts decide. The licensing of this repository is
pending legal review and may be clarified for future releases.

## Licensors

Each project's `LICENSE` names its licensor. The licensor is one of:

- **Brandon Carter**
- **UpStartWebs L.L.C.**
- **PlanetWard L.L.C.**

## Repo tooling

The repository's own tooling is MIT-licensed, copyright Brandon Carter (see [LICENSE](LICENSE)):

- `tools/`
- `site/` (the walk-in depot site's settings; the site itself is built by `tools/build-site.mjs`)
- `.githooks/`
- `.github/`
- `templates/`

The one exception is `templates/LICENSE-FSL-1.1-MIT`. It is the unmodified FSL-1.1-MIT licence
text from fsl.software and keeps its own terms. The MIT licence does not cover it.

## Names, logos and artwork

Product names, logos and artwork are not licensed under any licence in this repository. See
[NOTICE](NOTICE).
