# Rules for the coding agent

These rules apply to every task in this project, on top of whatever the brief says. If a brief
and these rules disagree, stop and ask.

## Where this file goes

Coding agents read standing rules from a file in the project. The name depends on the tool:

- **Claude Code** reads `CLAUDE.md` in the project root (and in sub-folders it works in).
- **Cursor** reads rule files in `.cursor/rules/` (for example `.cursor/rules/agent-rules.mdc`).
  Older setups use a `.cursorrules` file in the project root.
- Many other agents read `AGENTS.md` in the project root.

Copy these rules into the file your tool reads. Tools change, so check your tool's documentation
if the rules don't seem to be picked up.

## Scope
- Do exactly what the brief asks. Nothing more.
- If you notice something else worth doing, list it as "Suggestions (optional)" at the end of your
  report. Don't do it.
- Work only in the folder, branch or worktree the brief names.
- Don't refactor, rename or "clean up" code the task doesn't need.

## Safety
- Never print, log, copy or commit secrets (keys, tokens, passwords, private certificates).
- When you find a risk, report it as file path + type only, never the value.
- Never write secrets into notes, handoff files, CURRENT.md or commit messages.
- Don't install packages, deploy, delete data or push unless the brief says so.
- Stage files by name. Never stage everything at once (`git add -A` or `git add .`).
- If something looks unsafe or unexpected, stop and report. Don't work around a failing check.

## Evidence
- Every report lists the files changed, the test counts, the result of each check, and what was
  skipped and why.
- "Done" means tests ran and passed. Say so with numbers.
- If you wrote something fresh, say "rewritten". If you copied a file, say "copied" and where from.

## Shared machines
- Another agent session may be using the same folder. If you see changes you didn't make, stop
  and ask. Don't revert them.
- Prefer your own git worktree for each task.
