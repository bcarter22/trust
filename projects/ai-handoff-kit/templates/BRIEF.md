# Brief template

Fill this in and paste the WHOLE thing into the coding agent as one message. Don't send it in parts,
and don't send a file path instead: the agent should get every rule before it starts.
Delete these instruction lines before you send it.

---

TASK: <one or two sentences: what should exist when this is done>

RULES (apply to every step)
- Work only inside: <folder or worktree>.
- Don't touch: <folders, files or branches that are off limits>.
- Never print secret values. Report risks as file path + type only (for example "API key pattern").
- Don't install packages, run deploys or push unless a step below says so.
- If something looks wrong or unsafe, STOP and report. Don't work around it.
- Do only what this brief asks. If you think something else needs doing, list it under
  "Suggestions (optional)" in your report and don't do it.

SOURCES (read for reference only; copy nothing unless a step says so)
- <file or folder, and what to look at in it>

STEPS
1. <first concrete step>
2. <next step: one action per step, in the order they should happen>
3. <...>

GATE (all must pass before anything is committed)
- <test command>: all tests pass
- <secret scan command>: no findings
- <any other check>

REPORT (reply with this, in this order)
- What you changed: every file added, changed or deleted, with its size.
- Evidence: test counts (passed / failed / skipped) and the command output summary.
- Gate result for each check above.
- Commit id and CI run link, if you committed or pushed.
- Anything you skipped or couldn't do, and why.
- Risks found, as path + type only.
- Suggestions (optional): things you noticed but did NOT do.
