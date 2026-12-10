# Report checklist

Go through this before you accept an agent's "done". Every box should be answered by something
in the report, not by your memory of what you asked for.

## What changed
- [ ] There is a list of every file added, changed or deleted (not "various files").
- [ ] Sizes or line counts are given, so a huge or empty file stands out.
- [ ] Nothing outside the folders the brief allowed was touched.
- [ ] Files that should have been written fresh say "rewritten", and none say "copied".

## Evidence
- [ ] Test results come as numbers: passed, failed, skipped.
- [ ] The test count went up when new code was added (new code, new tests).
- [ ] Every check in the brief's GATE has its own result.
- [ ] If anything was committed: the commit id is given.
- [ ] If anything was pushed: a CI run link is given, and its status is green.

## Honesty
- [ ] There is a "skipped / couldn't do" section, even if it says "nothing".
- [ ] Every skip has a reason.
- [ ] Any failure is shown as a failure, not described as "mostly working".
- [ ] No extra work was done that the brief didn't ask for (suggestions are listed, not done).

## Safety
- [ ] Risks are reported as path + type only. No secret values appear anywhere in the report.
- [ ] No secrets, tokens or passwords were written into notes, handoff files or commits.
- [ ] Nothing was deployed, deleted or pushed that the brief didn't explicitly allow.

## If a box is empty
Ask for the missing piece before moving on. A short follow-up works:

> Before I accept this: list every file you changed with its size, give the test counts, and tell
> me what you skipped and why.
