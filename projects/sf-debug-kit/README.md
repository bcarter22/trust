# sf-debug-kit

Give it a Salesforce Apex or Flow debug log and it tells you, in plain English, what went wrong,
where, and what usually fixes it. It can also turn the log into a **redacted** diagnosis packet:
record IDs, emails, usernames, IP addresses, debug values and query values are taken out, so you can
ask an AI assistant about the log without pasting your org's data into it.

## What it is

A small library and command-line tool (Node 20 or later, no dependencies). It works on a log file you
already have. It doesn't connect to Salesforce (except the optional `fetch` wrapper below).

```sh
node bin/sfdk.mjs diagnose my-transaction.txt          # findings, in plain English
node bin/sfdk.mjs packet my-transaction.txt > ask.md   # a redacted packet to paste into an assistant
node bin/sfdk.mjs redact my-transaction.txt            # the whole log, redacted
node bin/sfdk.mjs diagnose my-transaction.txt --json
```

It looks for:

| Finding | What it means |
|---|---|
| `uncaught-exception` | An exception stopped the transaction. It reports the class, method and line where it was thrown, and the call path from the trigger down. |
| `limit-exception`, `limit-exceeded` | A governor limit was exceeded (SOQL queries, DML statements, CPU time, heap, callouts). |
| `limit-near` | Usage reached 80% of a limit. Limits are read from the usage lines in the log itself, not hard-coded. |
| `soql-in-loop`, `dml-in-loop` | The same query or DML statement ran many times from one place: usually a loop. |
| `recursive-trigger` | A trigger started again while it was still running. |
| `flow-element-error`, `flow-fault-path` | A Flow element failed, or failed and took its fault path. |
| `validation-failure` | A validation rule blocked the save, with its name and message. |
| `mixed-dml` | Setup records (like User) and ordinary records were changed in one transaction. |
| `callout-failure`, `callout-slow` | A callout failed or timed out, got no response, or ran long. |
| `long-running` | The slowest methods, when any take more than a second. |
| `truncated`, `limits-missing` | The log was cut off, or has no limit usage to check. |

`diagnose` exits 1 when any finding is an error, so you can use it in a script.

The **packet** has a summary, the findings with their evidence lines, the limit usage table, the
slowest units, an outline of the execution, and a question for the assistant. Everything in it is
redacted. Placeholders are stable, so `«ID-1»` means the same record everywhere it appears. To
produce a packet without redaction you must pass `--unsafe-no-redact`; it prints a warning, and the
packet carries the same warning at the top.

Optional, for your own org: `node bin/sfdk.mjs fetch --log-id <id> [--target-org <alias>] [--packet]`
runs the Salesforce CLI's `sf apex get log` and prints the log, redacted (or its packet). It never
writes files. You need the `sf` CLI installed and logged in to your org. It isn't run by the tests.

## Who it's for

- Salesforce developers and admins debugging Apex and Flow.
- Anyone who wants to ask an AI assistant about a debug log without leaking org data.

## Run it

From a fresh clone of this repo:

```sh
cd projects/sf-debug-kit
node bin/sfdk.mjs diagnose test/fixtures/fatal-exception.apexlog
node bin/sfdk.mjs packet test/fixtures/sensitive.apexlog
```

The logs in `test/fixtures/` are synthetic, written for this project.

## Verify it

```sh
cd projects/sf-debug-kit
npm test
```

The tests run offline on 15 hand-written logs:

- The parser: header, nesting, timings, limits, cut-off logs, unknown events and malformed lines. A
  fuzz test cuts every fixture at many points to check it never throws.
- Each finding fires on its own fixture with the right "where", and on no other. The clean logs
  produce nothing.
- Redaction of each kind of value. A canary test plants fake sensitive values everywhere and checks
  that none reach the packet.
- The diagnoser is calibrated with [check-calibrator](../check-calibrator/). The clean logs are
  broken five ways: an injected exception, one query repeated 150 times, a removed limit line, CPU
  time pushed near the limit, and a failing validation rule. The diagnoser must catch all ten
  mutants and pass both clean logs (status: trusted). A weakened diagnoser is shown to be blind.
- A clean-room test keeps the fixtures synthetic: fake IDs only, reserved example domains and IP
  ranges, invented class names, and no `.log` files in the project.

## What it deliberately leaves out

- **It isn't a replacement for the Developer Console or the Apex Replay Debugger.** It reads one log
  and points at likely problems; it doesn't step through code.
- **The checks are heuristics and can miss things.** "Inside a loop" means the same statement
  repeated from one place. A log at low log levels has fewer events to go on, and a cut-off log loses
  its end.
- **It never connects to an org itself**, except the optional `fetch` wrapper, which only runs the
  Salesforce CLI command you would run by hand.
- **Redaction is pattern-based.** It removes ID-shaped values, emails, IPs and the documented value
  fields. Free text, such as an exception message that quotes a customer's name, can still get
  through. Read a packet before you share it.

## Licence

MIT. See [LICENSE](LICENSE).

## Provenance

Written clean-room from Salesforce's public documentation and synthetic logs. Contains no code, data
or logs from any real org. The documentation pages used are listed in [SOURCES.md](SOURCES.md).
