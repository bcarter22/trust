# Licensing

## No repo-wide licence for project code

No single licence covers this whole repository. Each project in `projects/<name>/` has its own
`LICENSE` file, and **that file governs that project**. The root [LICENSE](LICENSE) does not
apply to anything under `projects/`.

## Which licence a project gets

| Kind of code | Licence | SPDX id |
|---|---|---|
| Utilities, examples, templates and guides | MIT | `MIT` |
| Code tied to a product I sell | Functional Source License 1.1, MIT Future License | `LicenseRef-FSL-1.1-MIT` |

FSL-1.1-MIT lets you use, copy, change and share the code for any purpose except a competing use
(roughly: offering a product or service that competes with the one the code comes from). Two
years after a version is released, that version also becomes available under MIT. The full text
is in [templates/LICENSE-FSL-1.1-MIT](templates/LICENSE-FSL-1.1-MIT), taken unchanged from
<https://fsl.software>.

Every source file carries an `SPDX-License-Identifier` line that matches its project's licence.
The gate (`tools/check-spdx.mjs`) checks this.

## Licensors

Each project's `LICENSE` names its licensor. The licensor is one of:

- **Brandon Carter**
- **UpStartWebs L.L.C.**
- **PlanetWard L.L.C.**

## Repo tooling

The repository's own tooling is MIT-licensed, copyright Brandon Carter (see [LICENSE](LICENSE)):

- `tools/`
- `.githooks/`
- `.github/`
- `templates/`

The one exception is `templates/LICENSE-FSL-1.1-MIT`. It is the unmodified FSL-1.1-MIT licence
text from fsl.software and keeps its own terms. The MIT licence does not cover it.

## Names, logos and artwork

Product names, logos and artwork are not licensed under any licence in this repository. See
[NOTICE](NOTICE).
