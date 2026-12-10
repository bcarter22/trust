# The handoff folder

`.ai-handoff/` holds the paper trail between you, the planning chat and the coding agent. Every
brief and every report is a file, so nothing important lives only in a chat window.

```
.ai-handoff/
  OUTBOX/        briefs going OUT to the coding agent
  INBOX/         reports coming back IN from the coding agent
  CURRENT.md     where things stand right now
  AGENT-RULES.md standing rules for the agent
```

"In" and "out" are from your side of the desk: you send briefs out and receive reports in.

## Naming

`YYYY-MM-DD-HHMM-short-topic.md`, for example `2026-03-14-0930-recipe-search.md`.

- The date first makes the folder sort in time order.
- The report for a brief uses the **same topic** as the brief, with the time it was written:
  `OUTBOX/2026-03-14-0930-recipe-search.md` gets the answer `INBOX/2026-03-14-1105-recipe-search.md`.
- Old files can move to an `ARCHIVE/` folder. Don't delete them: they're the history.

## Never put secrets in here

These files get read, copied into chats and often committed. Never paste a key, token, password
or private certificate into a brief, a report or CURRENT.md. Describe it instead ("the payment
test key from the password manager"). If one slips in: rotate the secret first, then remove it
from the file and from git history.

## Example brief (OUTBOX/2026-03-14-0930-recipe-search.md)

```
TASK: Add a search box to the recipe-box app that filters recipes by title.

RULES
- Work only in the worktree ../recipe-box-search on branch feat/search.
- Don't touch src/storage/ or any data files.
- Never print secret values. Report risks as path + type only.
- Do only what this brief asks; list anything else under "Suggestions (optional)".

SOURCES (reference only)
- src/components/RecipeList.jsx: how the list renders today.

STEPS
1. Add a SearchBox component with a labelled text input.
2. Filter the list by title, case-insensitive, as the user types.
3. Add tests: empty search shows all; "soup" matches "Tomato Soup"; no match shows a message.

GATE
- npm test: all pass
- gitleaks git --staged: no findings

REPORT
- Files changed with sizes; test counts; gate results; commit id + CI link;
  skipped items and why; risks as path + type; suggestions (optional).
```

## Example report (INBOX/2026-03-14-1105-recipe-search.md)

```
REPORT: recipe search (brief 2026-03-14-0930-recipe-search.md)

Files changed (all written fresh; nothing copied)
- src/components/SearchBox.jsx (added, 1.2 KB)
- src/components/RecipeList.jsx (changed, +18 / -3 lines)
- src/components/SearchBox.test.jsx (added, 2.0 KB)

Evidence
- npm test: 41 passed, 0 failed, 0 skipped (was 38)
- gitleaks git --staged: no leaks found

Commit 3f2a91c on feat/search; CI run: <link>, green.

Skipped: nothing.
Risks: none found.

Suggestions (optional, NOT done)
- The recipe list re-renders on every keystroke; a short debounce would help with long lists.
```
