# agent-approval-gate

A person signs off on the exact change an AI agent wants to ship, with a key the agent never holds.
Nothing gets pushed or merged without a matching approval, and every check lands in a log that
shows any later tampering.

## What it is

When you let an AI agent commit code or open pull requests, "the agent said it's done" is not an
approval. This package makes approval something a machine can check:

1. **The agent asks.** `aag request` takes the agent's change (a git diff) and works out its
   fingerprint: a SHA-256 hash of the diff. It writes a request file with the diff in it.
2. **You approve, somewhere else.** On a different device or user account, one the agent cannot
   reach, you read the diff and run `aag approve`. Your private key signs a small statement:
   *this repo, this base commit, this exact diff, allowed for push and/or merge, until this time,
   once*. That is the approval file, `.approvals/<diffHash>.json`.
3. **The change is checked against the approval.** Before a commit, before a push, and (the part
   that matters) on GitHub before a merge, the diff is computed again from git itself and compared
   with what you signed. Change one character after you approved, and it fails.
4. **Everything is logged.** Each check can be appended to an audit log where every entry carries
   the hash of the one before. Edit, delete, reorder or insert a line and `aag log-verify` points
   to it. Signed checkpoints, kept apart from the log, also catch a rewritten or shortened log.

The diff fingerprint ignores line endings (CRLF or LF) and the order git listed the files in, so
the same change always gets the same hash. Every other byte counts.

```js
import { createApproval, verifyApproval, parseAllowlist, diffHash } from 'agent-approval-gate';

const approval = await createApproval(
  { repo: 'example/recipe-box', baseCommit, diffText, scope: ['push', 'merge'] },
  approverPrivateKey, // on the approver's device only
);

const result = await verifyApproval(approval.envelope, approval.signature, parseAllowlist(allowlistJson), {
  diffText,     // the diff actually being shipped
  baseCommit,   // the commit it is against
  repo: 'example/recipe-box',
  action: 'merge',
});
// { ok: true, approver: 'Robin', ... }
// or { ok: false, reason: 'malformed' | 'unknown-key' | 'bad-signature' | 'repo-mismatch' |
//      'base-mismatch' | 'diff-mismatch' | 'scope-mismatch' | 'expired' | 'replayed' }
```

`verifyApproval` never throws because of what it is given. The exact formats (canonical JSON, the
signed bytes, the diff normalisation, the log) are in [FORMAT.md](FORMAT.md).

## Who it's for

Anyone letting AI agents commit code or open pull requests: solo developers running coding agents
overnight, teams that want a human sign-off that a bot cannot fake, and people who direct agents
without reading every line themselves but still want the final say on what ships.

## Run it

Node 20 or later. One dependency, `@noble/ed25519`, pinned to an exact version with a lockfile.

```sh
cd projects/agent-approval-gate
npm ci

# Once, on the APPROVER's device (keep the key outside every repo):
node bin/aag.mjs keygen --out ~/keys/approver.key
#   publicKey 3f…   ← put this in .github/approval-keys.json in the protected repo
#   keyId     9c…

# Where the agent works: describe the change for the human
node bin/aag.mjs request --base origin/main --repo you/your-repo --out request.json

# On the approver's device: read the diff in request.json, then sign it
node bin/aag.mjs approve --key ~/keys/approver.key --request request.json --out-dir .approvals --yes

# Anywhere: check a change against its approval
node bin/aag.mjs verify --pr --base origin/main --head HEAD --repo you/your-repo
```

The allowlist, `.github/approval-keys.json`, is committed in the protected repo:

```json
{ "approvers": [{ "name": "Robin", "publicKey": "<64 hex characters>" }] }
```

### Enforcement, from weakest to strongest

| Where | How | Can the agent skip it? |
|---|---|---|
| Before a commit | ai-handoff-kit's `gated-push --require-approval <dir>` runs `aag verify --staged` | **Yes**, if it runs git itself. It keeps an honest agent honest. |
| Before a push | [`templates/pre-push`](templates/pre-push), a git hook | **Yes**: `git push --no-verify`, or deleting the hook. Advisory only. |
| Before a merge | [`templates/approval-check.yml`](templates/approval-check.yml), a GitHub Actions workflow | **No**, once branch protection (or a ruleset) on `main` *requires* the `approval-check / approval` check. |

The server-side check is the one that counts. It:

- runs from the **target** branch (`pull_request_target`), so a pull request cannot edit the
  workflow, the verifier or the allowlist that judge it;
- reads the approver allowlist from the target branch, so an agent that adds its own key in the
  pull request gets `unknown-key`;
- computes the pull request's diff with git and looks for `.approvals/<thatHash>.json` committed in
  the pull request; any other file under `.approvals/` fails the check;
- never installs or runs code from the pull request: its commits are only fetched and diffed.

Any new commit changes the diff, so it needs a new approval. That is the point.

### With ai-handoff-kit

[ai-handoff-kit](../ai-handoff-kit/)'s `gated-push` commits only what you staged, after tests and a
secret scan. Add `--require-approval <dir>` and it also refuses to commit unless `<dir>` holds a
valid approval for the staged diff (it runs `aag verify --staged --approvals <dir>`; put `aag` on
your PATH, or set `GATED_PUSH_AAG` to this folder's `bin/aag.mjs`). No verifier found means no
commit.

```sh
node bin/gated-push.mjs --test "npm test" -m "Search by title" --require-approval ../approvals
```

## Verify it

```sh
cd projects/agent-approval-gate
npm ci
npm test
```

49 tests, all offline (46 below, plus 3 that check `EXPORT-MANIFEST.json`). Keys are derived at test time from a public phrase; no key is committed.

- **Canonical JSON (6):** RFC 8785 vectors for key order, numbers, escapes and unicode, and
  refusal of values JSON can't carry exactly.
- **Diff hash (5):** CRLF/LF and file-order invariance, and every single byte of a sample diff
  changed one at a time, each giving a different hash.
- **Approvals (10):** diff A's approval refused on diff B, wrong base, expired and not yet valid,
  replayed nonce, unknown key, every envelope field tampered, repo and scope, malformed input, and
  "never throws".
- **Audit log (9):** edit, delete, reorder, insert, an insert or edit with the whole chain
  rebuilt (caught by checkpoints), truncation below a checkpoint, and forged checkpoints.
- **Enforcement (9):** real temp repos with a local bare remote standing in for GitHub. Covered:
  the pull-request check (approved, missing, a commit added after approval, a renamed approval
  file, an agent that trusts its own key, stray files under `.approvals/`), the CLI as the
  workflow runs it, and the pre-push hook template (blocks, allows, and is skippable with
  `--no-verify`, which is why the server-side check exists).
- **CLI (6):** keygen refuses inside a git repo, request → approve → verify, `--yes` required, a
  doctored request refused, replay with `--seen`, and the audit log written and then tampered.
- **gated-push (1):** the real `gated-push --require-approval` blocks without an approval and
  commits and pushes with one. It is skipped when this folder is copied out without ai-handoff-kit
  next to it.

`test/manifest.test.mjs` checks every file against `EXPORT-MANIFEST.json` (size and SHA-256): 3 tests.

### Threat model

- **It protects against** an agent shipping a change you didn't approve, **as long as** the agent
  can't reach the approver key **and** the server-side check is required by branch protection.
- **It does not judge whether the change is good.** You approve what you read. If you approve a
  bad diff, it ships with a valid signature.
- **A compromised approver device defeats it.** Whoever holds the approver key can approve
  anything. Keep the key on a device the agent never touches, and replace it if in doubt (remove
  the old public key from the allowlist).
- **The local hook alone is advisory.** An agent that controls the machine can skip hooks and
  `gated-push`. Only the required server-side check binds it.
- **Replay** is blocked by the binding: an approval names one base commit and one diff, so it
  can't be reused for anything else, and it expires. `--seen` adds one-use nonces on a single
  machine.
- **The audit log detects tampering; it doesn't prevent it.** It is an ordinary file. Without
  checkpoints kept somewhere the agent can't write, a log cut short after the last checkpoint, or
  rewritten from scratch, goes unnoticed.

## What it deliberately leaves out

- **The phone app, relay or transport.** How the request reaches the approver and the approval
  comes back (a USB stick, a chat message, a pull-request comment) is up to you. Only the signed
  file matters.
- **Key escrow and recovery.** Lose the approver key and you generate a new one and update the
  allowlist; nothing here stores keys for you.
- **Judging code.** No review, linting or AI opinion of the diff.
- **Making GitHub require the check.** You turn on branch protection or a ruleset yourself; until
  you do, the workflow reports but cannot block.

## Licence

MIT, Brandon Carter. See [LICENSE](LICENSE). Product names and artwork are not licensed: see the
root [NOTICE](../../NOTICE).

## Provenance

Clean rewrite of the approval core from my private Phone-Handoff system; no code, keys or
infrastructure details copied. Not exported with history; the files are listed with their sizes
and hashes in `EXPORT-MANIFEST.json`.
