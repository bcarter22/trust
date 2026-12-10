# Directing AI coding agents safely

A practical guide for people who are good at directing AI but aren't engineers. Engineers should
find it useful too: it's the same discipline, written down.

The idea in one line: **write a complete brief, demand evidence, and only commit what passed the
checks.**

## 1. The loop

Most good AI-assisted work follows the same loop. There are three roles, and you only play one of
them.

1. **The planning chat writes the brief.** This is a conversation with an AI (in a chat window)
   where you work out what you want. Its job is to turn your goal into a precise set of
   instructions: the brief.
2. **The coding agent implements it.** This is an AI that can read and change files in your
   project and run commands (for example Claude Code or Cursor). It follows the brief and writes
   a report.
3. **You relay and judge.** You carry the brief from the planning chat to the agent, and the
   report back. You decide whether the report is good enough. You are the only one who can say
   "yes, ship it".
4. **Verify, then a gated commit.** The work is saved into the project's history (committed) only
   after automatic checks pass: the tests, plus a scan for secrets. A *commit* is a saved snapshot
   of the project. A *gate* is a check that must pass before that snapshot is allowed.

Why split the roles? The planning chat sees the big picture but can't see your files. The agent
sees your files but tends to drift from the goal. You see both and hold the line.

Then the loop repeats: the report goes back to the planning chat, which writes the next brief.

**Copy this** (to the planning chat):

> You're my planner. I'll describe what I want; ask me questions until it's clear. Then write ONE
> complete brief for a coding agent with these sections: TASK, RULES, SOURCES, STEPS, GATE,
> REPORT. I'll paste it to the agent and bring you its report.

## 2. How to write a brief

A brief is the single message the coding agent works from. Most problems with agents come from
briefs that are vague, split up, or missing the rules.

**Send it as one complete block.** Paste the whole brief in one message. If you send part one,
then part two, the agent may start work before it has read the rules in part two.

**Rules first.** Put the limits at the top, before any steps: where it may work, what it must not
touch, what it must never do (print secrets, push without permission, delete things). Rules that
arrive after the work has started are too late.

**Numbered steps.** One action per step, in order. "Add a search box" is a step. "Add search and
tidy up the styles and maybe fix the footer" is three steps, and the last two shouldn't be there.

**Ask for a REPORT with evidence.** Say exactly what the agent must hand back: the list of files
changed, the test counts, the result of each check, the commit id, a link to the automatic checks
online, and what it skipped. If you don't ask for evidence, you'll get a cheerful summary instead.

**Give it inline, never as a file path you can't open.** Sometimes a planning chat says "the brief
is in /tmp/brief.md". That file is on a computer you can't see. Ask for the full text in the chat,
so you can read it and paste it yourself.

**Name a gate.** List the checks that must pass before anything is committed, with the exact
commands. The `templates/BRIEF.md` file in this kit has all six sections ready to fill in.

**Copy this** (to the planning chat, when a brief comes back incomplete):

> Please give me the complete brief as one block of text in this chat, not a file path. Rules
> first, then numbered steps, then the GATE and a REPORT section that asks for files changed with
> sizes, test counts, check results, commit id, CI link, and what was skipped and why.

## 3. Verification habits

The agent will often say it's done. Your job is to check that "done" is backed by evidence. Use
`templates/REPORT-CHECKLIST.md` until these habits are second nature.

**Never accept "done" without file lists, test counts and CI links.**
- *File list:* every file added, changed or deleted, with sizes. A size of zero, or a file you
  didn't expect, is a warning sign.
- *Test counts:* numbers, like "41 passed, 0 failed". "All tests pass" with no numbers is not
  evidence. If new code was added, the count should go up.
- *CI link:* CI (continuous integration) means the project's automatic checks, run on a clean
  computer online whenever code is pushed. A link to a green run is strong evidence, because the
  agent can't fake it.

**Risks are reported by path and type, never values.** If the agent finds a password in a file, the
report should say "config/settings.json: password". It should never repeat the password itself.
A report is something you'll paste into other chats. A secret in a report is a leaked secret.

**Ask what was skipped and why.** Agents tend to skip steps quietly when something gets hard. A
"Skipped" section that says "nothing" is fine. A missing one is not.

**Check whether files were copied or rewritten.** If you asked for something written fresh (for
example, because the original belongs to someone else), ask the agent to confirm each file was
rewritten, and to mark any that were copied. Copied files can bring along licences, names and
details you didn't intend to publish.

**Copy this** (to the agent, when a report is thin):

> Before I accept this, please give me: every file you changed with its size; test counts as
> numbers (passed/failed/skipped); the result of each gate check; the commit id and CI link if
> you pushed; anything you skipped and why; and confirm each file was written fresh, not copied.
> Report risks as path + type only.

## 4. Failure modes and fixes

These are the problems that come up again and again. Each has a simple fix.

### Partial or segmented instructions

**What happens:** you send the brief in pieces, or the planning chat produces it in two halves.
The agent starts on the first half. By the time the rules arrive, it has already done something
they forbid.

**Fix:** one complete block, rules first. If a brief is too long for one message, it's too big for
one task. Split the *work* into two briefs, not one brief into two messages.

**Copy this:**

> Don't start yet. I'll send the complete brief in one message. Reply "ready" and wait.

### The agent invents extra "cleanup" tasks

**What happens:** while doing the task, the agent decides to rename some files, "tidy" the styles
or upgrade a library. Now the change is bigger, harder to check and riskier than what you asked
for.

**Fix:** put a rule in every brief and in the agent's standing rules: extra ideas go in a
"Suggestions (optional)" list at the end of the report, and the agent does not do them. If it
already did, ask it to undo the extras and keep only the task.

**Copy this:**

> Only do what the brief asks. If you think something else should be done, list it under
> "Suggestions (optional)" in your report and stop there. Don't do it.

### Secrets pasted into handoff or notes files

**What happens:** this one is a real lesson. A password or access key gets pasted into a notes file
or a handoff file "just for now", so the agent can use it. Later, that file is committed along with
everything else and pushed. Now the secret is in the project's history, and anyone with access to
the repository can read it, even after the file is deleted.

**Fix:**
- Never put secrets in briefs, reports, notes or CURRENT.md. Describe them instead ("the test key
  from the password manager").
- Stage files by name, never "everything". The `gated-push` tool in this kit refuses to stage for
  you, and runs a secret scanner (gitleaks) on exactly what you staged.
- If a secret was committed: **rotate it first** (make a new one and switch off the old one at the
  service that issued it), then clean it out of the files and the history. Deleting the file is
  not enough on its own.

**Copy this:**

> Scan the project for secrets and report any by path + type only, never the value. Check notes,
> handoff and docs files too. Don't change anything yet.

### Two agent sessions sharing one checkout

**What happens:** you run two agents at once in the same project folder. One switches branches or
stages files, and the other suddenly sees changes it didn't make. Work gets mixed into the wrong
commit, or one agent "fixes" the other's half-finished work.

**Fix:** give each session its own *worktree*: a second working copy of the same project, on its
own branch, in its own folder. Changes in one don't appear in the other until you merge them.

**Copy this:**

> Before you start, create your own git worktree for this task (a new folder, on a new branch from
> the latest main) and work only there. Don't touch the main project folder: another session may
> be using it.

### Git hooks leaking settings into tests

**What happens:** a *git hook* is a script that runs automatically, for example just before each
commit, often to run the tests. While a hook runs, git sets environment variables whose names
start with `GIT_` (like `GIT_DIR`) that point at your real project. If a test creates its own
temporary practice repository, its git commands quietly obey those variables and act on your real
project instead. That can create stray commits or scramble what was staged.

**Fix:** any test or tool that runs git in a temporary repository should first remove every
variable starting with `GIT_` from its environment. The tools in this kit do this, and their tests
check it.

**Copy this:**

> Check every test that runs git in a temporary folder: it must remove all GIT_* environment
> variables before running git. Add a test that proves a GIT_DIR set by a hook can't leak through.

### Scope creep

**What happens:** the task grows while it's being done. "Add search" becomes "add search, filters,
saved searches and a new layout". Each addition seems small. Together they make a change nobody
can review properly.

**Fix:** one goal per brief. When a new idea comes up, write it down for a later brief. A good
question to ask: "Could I check this whole change in ten minutes?" If not, split it.

**Copy this:**

> That's a good idea, but not for this brief. Add it to the "Next" list in CURRENT.md and finish
> only the original task.

## 5. The tools in this kit

Three small scripts make the habits above easier to keep. They need Node 20 or later and nothing
else.

- **`init-handoff`** sets up a `.ai-handoff/` folder: OUTBOX for briefs going out, INBOX for
  reports coming back, plus CURRENT.md and a starter rules file. It never overwrites anything.
- **`gated-push`** commits only what you staged, and only after your tests pass and a secret scan
  comes back clean. Then it pushes. Each kind of failure has its own exit code, so you (or an
  agent) can tell exactly what stopped it.
- **`plan-board`** reads a PLAN.md table of tasks, runs each task's check command, and shows a
  green/red board. A task marked "done" without a check counts as red: done needs evidence.

These are guardrails, not locks. An agent with full access to your computer can get around a local
script. The checks that really can't be skipped are the ones that run in CI, on a computer the
agent doesn't control.

**Copy this:**

> Commit with: node bin/gated-push.mjs --test "npm test" -m "<message>". Stage the files by name
> first. If it stops, tell me the exit code and the last lines of output. Don't work around it.
