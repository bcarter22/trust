# check-calibrator

Before you trust an automated check (a test, a verify script, a lint gate, an AI "judge"), prove it
can fail. Give it answers you know are good and answers you broke on purpose ("mutants"). A
trustworthy check passes every good one and fails every broken one, and says the same thing every
time. If it lets a mutant through, it is **blind**. If it rejects a good answer, it is
**over-strict**. If it changes its mind between runs, it is **flaky**.

## What it is

A small library and command-line tool (Node 20 or later, no dependencies). It has three parts:

- **`calibrate()`** runs your check on every good answer and every mutant, a few times each, and
  returns a report: the catch rate, which mutants got through, which good answers were rejected,
  which verdicts changed between runs, and what timed out.
- **Mutant generators** break a good answer for you, in small, specific ways. Each one is seeded,
  so the same seed always gives the same mutants, and each mutant says exactly what was changed:
  - text and code: flip a comparison, change a number, negate a boolean, drop a line, swap two
    lines, empty a function body
  - JSON: drop a key, change a type, add one to a number
  - file trees: delete a file, truncate a file, apply a unified diff
- **Adapters** turn the thing you want to calibrate into a check:
  - `functionCheck`: any JavaScript function
  - `shellCheck`: a command run in a fresh temp folder holding the candidate; exit code 0 means
    pass. Use it for a test or a verify script.
  - `judgeCheck`: wraps a grader you supply, such as a call to an AI model that scores an answer
    against a rubric. This package never calls an AI service itself.

```js
import { calibrate, mutateText, shellCheck } from './check-calibrator/src/index.mjs';

const good = readFileSync('src/slugify.mjs', 'utf8');
const report = await calibrate({
  check: shellCheck({ command: 'node', args: ['--test', 'test/slugify.test.mjs'], files: { 'test/slugify.test.mjs': testSource }, candidateFile: 'src/slugify.mjs' }),
  goods: [{ id: 'slugify', candidate: good }],
  mutants: mutateText(good, { seed: 7 }),
});
report.status;   // 'trusted' | 'blind' | 'over-strict' | 'flaky'
report.blind;    // ids of the mutants the check let through
```

The command-line tool reads `calibrate.config.mjs` (its default export is the same object),
prints a table and writes `calibration.json`:

```sh
node bin/calibrate.mjs [calibrate.config.mjs] [--min-catch-rate 100%] [--repeats 3] [--out calibration.json] [--json]
```

| Exit code | Status | Meaning |
|---|---|---|
| 0 | trusted | every mutant caught, every good answer passed, every run agreed |
| 1 | blind | at least one mutant got through (or fewer than `--min-catch-rate`) |
| 2 | over-strict | a good answer was rejected |
| 3 | flaky | a verdict changed between runs, or a run timed out |
| 4 | config error | the config is missing, broken or invalid |

When there is more than one problem, the status is the worst one (blind, then over-strict, then
flaky), and `problems` lists them all.

## Who it's for

Anyone relying on automated checks, and especially anyone using checks to grade work written by
an AI. A coding agent that "passes the tests" has only proved something if the tests could have
failed. The same goes for an AI judge: if it scores a wrong answer as good, every score it gives
is suspect.

## Run it

From a fresh clone of this repo:

```sh
cd projects/check-calibrator/examples/plan-board
node ../../bin/calibrate.mjs calibrate.config.mjs        # the strong verify test: TRUSTED, exit 0
node ../../bin/calibrate.mjs calibrate.weak.config.mjs   # the weak verify test: BLIND, exit 1
```

The example is a small "recipe-box" plan board in the style of
[ai-handoff-kit](../ai-handoff-kit/)'s `plan-board`: each row of `PLAN.md` has a verify command.
Both commands pass on the good `slugify` function, so either looks fine on its own. Calibration
runs both against 17 generated mutants. The strong test fails all 17. The weak one, which only
checks that `slugify` returns a string, lets 8 of them through.

Some tips:

- **Repeats.** Use at least 2 (the default is 3): a check that changes its mind can only be caught
  by asking it twice.
- **Hangs.** Give `shellCheck` a `timeoutMs` so a mutant that makes the code loop forever is
  killed and counted as a fail, the way a verify step should treat a hang. Without one, a hang
  hits the calibrator's own `timeoutMs` and is reported as flaky.
- **Equivalent mutants.** Some mutants change the code without changing what it does, for
  example two independent `if` guards swapped. No check can catch them. Read each one that gets
  through; if it is equivalent, leave it out of the mutant list with a note, rather than lowering
  `--min-catch-rate` for everything.

## Verify it

```sh
cd projects/check-calibrator
npm test
```

The tests run offline and cover:

- the four statuses, each from a check built to have exactly that fault
- timeouts, thrown errors, the catch-rate floor and input checks
- every generator: deterministic for a seed, never a no-op, and each `why` checked against the
  change actually made
- the shell adapter against a real test script, good and mutated files in temp folders, with
  `GIT_*` variables cleared
- a lenient mocked judge flagged blind, and a careful one trusted
- every CLI exit code, 0 to 4
- the example above

## What it deliberately leaves out

- **It doesn't write your check.** It tells you whether the check you have can tell good from
  broken.
- **It only proves blindness to the mutants you try.** A trusted result means the check caught
  every mutant it was shown, not every possible mistake. More kinds of mutant give more
  confidence, never certainty.
- **It doesn't call any AI service.** `judgeCheck` wraps a grader you supply; the tests use a
  mocked judge with no network and no keys.
- **The text mutations are pattern-based, not a parser.** They suit code and config, but a
  "number" inside a string is changed like any other. Every mutant records exactly what it
  changed, so you can read and drop any that don't make sense for your case.

## Licence

MIT. See [LICENSE](LICENSE).

## Provenance

Built from a technique I use to make sure my AI-agent checks can actually fail. Written from
scratch for this repo; not exported with history.
