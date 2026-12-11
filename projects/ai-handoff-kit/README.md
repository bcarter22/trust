# ai-handoff-kit

A guide, templates and three small tools for directing AI coding agents: write the brief, verify
the evidence, gate the commit.

## What it is

- **[GUIDE.md](GUIDE.md)**: a plain-English guide to the loop that makes AI-assisted work
  dependable. A planning chat writes the brief, a coding agent does the work, you relay and judge,
  and nothing is committed until the checks pass. It covers how to write a brief, how to check a
  report, and the failure modes that keep coming up, each with a prompt you can copy.
- **[templates/](templates/)**: ready-to-fill files.
  - `BRIEF.md`: TASK, RULES, SOURCES, STEPS, GATE, REPORT.
  - `REPORT-CHECKLIST.md`: what to check before you accept "done".
  - `AGENT-RULES.md`: standing rules for the coding agent, with where Claude Code and Cursor look
    for them.
  - `CURRENT.md`: a one-page "where things stand" file.
  - `handoff/README.md`: the INBOX/OUTBOX folder convention, with a fictional example brief and
    report.
- **[bin/](bin/)**: three tools. They need Node 20 or later, have no dependencies, and work on
  Windows, macOS and Linux.
  - `init-handoff.mjs [dir]` sets up `.ai-handoff/` (INBOX, OUTBOX, README, CURRENT.md,
    AGENT-RULES.md). It never overwrites a file and reports what it skipped.
  - `gated-push.mjs --test "<cmd>" -m "<msg>"` commits only what you staged, after the tests pass
    and a gitleaks secret scan is clean, then pushes the branch. It refuses `main`/`master` unless
    you pass `--allow-branch`. With `--require-approval <dir>` it also needs a person's signed
    approval of the exact staged diff (see [agent-approval-gate](../agent-approval-gate/)).
  - `plan-board.mjs [PLAN.md]` runs the check command in each row of a PLAN.md table and prints a
    green/red board.

## Who it's for

Anyone directing AI coding agents, including people who aren't engineers. If you can describe what
you want and judge whether you got it, the guide and templates are enough. The tools help once
you're working in a git repository.

## Run it

```sh
cd projects/ai-handoff-kit

# set up a handoff folder in your project (never overwrites)
node bin/init-handoff.mjs path/to/your-project

# stage the files you mean to commit, by name, then:
node bin/gated-push.mjs --test "npm test" -m "Add recipe search"
node bin/gated-push.mjs --test "npm test" -m "WIP" --no-push --require-secret-scan

# only commit if a person signed off on this exact staged diff (needs agent-approval-gate's aag
# on PATH, or GATED_PUSH_AAG=path/to/agent-approval-gate/bin/aag.mjs)
node bin/gated-push.mjs --test "npm test" -m "Add recipe search" --require-approval ../approvals

# show a green/red board for a plan
node bin/plan-board.mjs path/to/PLAN.md
node bin/plan-board.mjs path/to/PLAN.md --json --timeout 120000
```

`gated-push` exit codes, one per reason:

| Code | Meaning |
|---|---|
| 0 | committed (and pushed, unless `--no-push`) |
| 2 | usage error |
| 3 | not a git repository, or a detached HEAD |
| 4 | on `main`/`master` without `--allow-branch` |
| 5 | nothing staged |
| 6 | tests failed |
| 7 | the secret scan found something |
| 8 | gitleaks missing and `--require-secret-scan` set |
| 9 | `git commit` failed (for example, a hook rejected it) |
| 10 | push failed (the commit stays local) |
| 11 | the secret scanner itself failed to run |
| 12 | `--require-approval`: no valid approval for the staged diff |
| 13 | `--require-approval`: the approval verifier (`aag`) was not found, so nothing was committed |

`plan-board` expects a table with the columns `id`, `title`, `status` and `verify`. A row with a
command is green if the command exits 0, and red if it fails or times out (60 seconds by default).
A row marked `done` with no command is red, because "done" needs evidence. Exit code 1 means at
least one red row; 2 means the file or table is malformed.

## Verify it

```sh
npm test      # node --test test/*.test.mjs
```

- **init-handoff:** creates every item from the templates; never overwrites; a second run skips
  everything; a missing folder is an error.
- **gated-push:** runs in throwaway repositories with a local bare "remote" in a temp folder, so
  there's no network. It covers the happy path (only staged files committed, branch pushed),
  `--no-push`, nothing staged, failing tests, secrets found, scanner missing (warn vs.
  `--require-secret-scan`), scanner error, protected branch, commit rejected by a hook, push
  failure, usage errors, and that every exit code is different. `--require-approval` passes with
  an approved change, blocks a rejected one, fails closed when the verifier is missing, and is
  never consulted without the flag (stand-in verifier here; agent-approval-gate's own tests run the
  real `gated-push` with a real signed approval). The tests clear all `GIT_*`
  environment variables first, and one test proves the test command never sees them.
- **plan-board:** fixtures for a good plan, a failing row, a malformed table and a hanging command
  (killed at the timeout, with its child processes). Also missing separators, duplicate ids,
  `--json`, and that checks run in the plan's folder without `GIT_*` variables.
- **manifest:** `EXPORT-MANIFEST.json` lists every file with its size and SHA-256; a test checks
  that the files on disk still match.

## What it deliberately leaves out

- **No agent runtime or hosted service.** It doesn't run agents, call AI services or store
  anything online. You bring your own planning chat and coding agent.
- **Guardrails, not enforcement.** Hooks and scripts on your own computer can be skipped by
  anyone, or any agent, with access to that computer. For checks that truly can't be bypassed, run
  them in CI and protect your main branch.
- **No phone or remote approval system.** You approve work by reading the report, in person.
- **Not tied to one AI vendor.** Claude Code and Cursor are mentioned only to say where each looks
  for its rules file; the process works with any capable agent.

## Licence

MIT, copyright Brandon Carter. See [LICENSE](LICENSE). Product names and artwork are not licensed:
see the root [NOTICE](../../NOTICE).

## Provenance

Rewritten from scratch from the workflow I use daily. Not exported with history.
