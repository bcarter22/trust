# clone-sanitizer

Before an AI agent, a CI job or any tool works inside a repository you didn't write, run this on it.
It removes or switches off everything in the repo that could run code by itself or quietly
reconfigure the agent: git hooks, hook-like git settings, agent and editor config, dev-container
start-up commands, direnv files. It flags what it shouldn't delete (install scripts, instruction
files). If it meets something it can't handle safely, it stops and changes nothing.

## What it is

A small library and command-line tool (Node 20 or later, no dependencies).

```sh
node bin/clone-sanitize.mjs check path/to/clone     # change nothing; list what fix would do
node bin/clone-sanitize.mjs fix path/to/clone       # remove and neutralise
node bin/clone-sanitize.mjs fix path/to/clone --json
```

```js
import { sanitize, SanitizeError } from './clone-sanitizer/src/index.mjs';

try {
  const report = sanitize('work/untrusted-clone');   // { removed, neutralised, flagged, refused, advice }
} catch (e) {
  if (e instanceof SanitizeError) { /* refused or failed: do not let the agent in */ }
  throw e;
}
```

It works in three steps, so it fails closed:

1. **Plan.** Walk the tree without following a single symlink and decide every change. Nothing is touched.
2. **Refuse.** If anything can't be handled safely, stop here. Nothing has changed.
3. **Apply, then check again.** Make the changes, then plan again. Anything still found is an error.

It never runs anything from the repository: no git, no npm, no shell. It reads git's config file
itself, so a planted `fsmonitor` or filter can't fire while it looks.

### What it handles

| Vector | What happens |
|---|---|
| `.git/hooks/*` (every hook; `*.sample` files git never runs are left) | removed |
| git config: `core.hooksPath`, `core.fsmonitor`, `core.sshCommand`, `core.editor`, `core.pager`, `core.askPass`, `core.gitProxy` | key removed |
| git config: `credential.*`, `filter.*` (clean, smudge, process), `include.*`, `includeIf.*`, `url.*` (`insteadOf`), `pager.*`, `submodule.*`, `sendemail.*`, `trace2.*` | section removed |
| git config: `diff.*.textconv` and `command`, merge drivers, difftool and mergetool commands, `gpg.program`, `sequence.editor`, shell (`!`) aliases, `remote.*.uploadpack`, `receivepack` and `proxy`, `protocol.*.allow` | key removed |
| Submodules | `.git/modules` and each submodule's `.git` link removed (de-initialised); `.gitmodules` flagged |
| A git config it can't parse | refused |
| `.claude/`, `.claude.json`, `.mcp.json`, `.cursor/`, `.windsurf/`, `.continue/`, `.roo/`, `.kiro/`, `.gemini/`, `.codex/`, `.opencode/`, `opencode.json`, `.amazonq/`, `.aider.conf.yml`, `.zed/` (at any depth) | removed |
| `.vscode/tasks.json` (including `runOn: folderOpen` tasks), `.vscode/mcp.json` | removed |
| `.vscode/settings.json` and `*.code-workspace` | terminal, task, workspace-trust and interpreter/executable-path settings removed, tasks and launch removed; other settings kept |
| `.vscode/launch.json` | flagged |
| `.devcontainer/devcontainer.json`, `.devcontainer.json` | `initializeCommand` (runs on the host), `onCreate`, `updateContent`, `postCreate`, `postStart` and `postAttach` commands removed; a repo Dockerfile, compose file or features are flagged |
| `.envrc` (direnv) | removed |
| Shell start-up files, `.env*` (never opened), `.npmrc`, `.yarnrc.yml`, `.pnpmfile.cjs`, `bunfig.toml`, version files | flagged |
| `package.json` install-time scripts (`preinstall`, `install`, `postinstall`, `prepare`, ...), Composer install scripts, `setup.py`, `build.rs`, `binding.gyp`, `Gemfile`, `gradlew` | flagged, file left as is; advice to install with `--ignore-scripts` |
| Symlinks that resolve outside the repo, or dangling ones that could | refused |
| Symlinked `.git`, hooks folder or git config; a `.git` file or worktree pointing outside the repo | refused |
| `CLAUDE.md`, `AGENTS.md`, `GEMINI.md`, `.cursorrules`, `.windsurfrules`, `.clinerules`, `.github/copilot-instructions.md`, `.github/instructions/`, `.junie/guidelines.md` | flagged as a prompt-injection surface; removed only with `--strip-instructions` |

A config file it can't parse (a broken `settings.json`, say) is removed whole rather than guessed at.

The report never prints a config value: credential helpers and URLs can hold secrets, so it names keys only.

## Who it's for

Anyone who lets an AI agent, a CI job or another tool work inside repositories they didn't write:
agent platforms that clone a user's repo, review bots, people trying out a project from the internet.

## Run it

```sh
npx degit bcarter22/trust/projects/clone-sanitizer clone-sanitizer
node clone-sanitizer/bin/clone-sanitize.mjs check some-clone
node clone-sanitizer/bin/clone-sanitize.mjs fix some-clone
```

Exit codes: `0` done or clean; `1` check found something; `2` refused or failed (fail closed); `3` usage.
`check` counts flagged items as findings; add `--allow-flagged` to only fail on things `fix` would change.

Run it right after cloning and before anything else opens the folder. Install dependencies
afterwards with `npm ci --ignore-scripts` (or your package manager's equivalent).

## Verify it

```sh
cd projects/clone-sanitizer
npm test
```

The tests build real git repositories at test time, with every `GIT_*` variable cleared first. Each
git test first proves the planted program really runs (a control), then sanitises and proves it no
longer does: a pre-commit hook, a `core.hooksPath` hook, an `fsmonitor` program, a clean filter and a
`textconv` driver. Other tests cover the agent and editor files, refusal on escaping symlinks with
the tree left byte-for-byte unchanged, benign files byte-identical afterwards, running twice, the
command line and both parsers. File-symlink cases are skipped on systems that refuse to create
file symlinks (Windows without the privilege); they run in CI on Linux.

## Threat model

- **It removes** the ways a repository can run code or hijack an agent just by being opened,
  committed to or worked on: hooks, hook-like git settings, agent and editor config, dev-container
  commands, direnv.
- **It does not** make the repository's own code safe to run. Tests, builds and install steps
  still run whatever the repo contains. Do that in a sandbox with no secrets and no network.
- **Instruction files** (`CLAUDE.md`, `AGENTS.md`, ...) are plain text an agent reads as guidance,
  so they can carry prompt injection. They're flagged by default because many repos rely on them;
  strip them if you don't need them.
- **The list ages.** New tools add new config files. Keep `src/rules.mjs` up to date; each kind of
  risk is one list there.
- Matching is by name and known keys. A tool that reads config from an unusual place won't be caught.

## What it deliberately leaves out

- The sandbox. No container, VM or process isolation.
- Network egress control.
- Scanning the repository's actual code for malware or secrets.
- Rewriting install scripts: they're flagged, never edited.

## Licence

MIT. See [LICENSE](LICENSE).

## Provenance

Generic rewrite of the sanitiser from my private agent-handoff system. Written from scratch for this
repo; not exported with history.
