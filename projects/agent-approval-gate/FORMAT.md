# Formats

Everything a second implementation needs to produce byte-identical hashes and signatures.

## Canonical JSON

RFC 8785 (JSON Canonicalization Scheme): object members sorted by key (UTF-16 code units), no
whitespace, numbers in ECMAScript shortest round-trip form (`1e+30`, `0.002`, `-0` → `0`), strings
escaped only where JSON requires (`"`, `\`, U+0000–U+001F as `\b \t \n \f \r` or `\u00xx`
lowercase). NaN, Infinity, lone surrogates, `undefined` and non-plain objects are refused.

## Diff hash

Input: a unified diff as git prints it. In this package it is always produced by:

```
git -c core.quotepath=false -c diff.noprefix=false -c diff.mnemonicPrefix=false \
    -c diff.relative=false -c diff.external= \
    diff [--cached] --no-ext-diff --no-textconv --no-color --no-renames --binary --full-index \
    --src-prefix=a/ --dst-prefix=b/ <base> [<head>] -- . ':(exclude).approvals'
```

Approval files under `.approvals/` are left out, because they are added after the change they
approve.

Normalisation:

1. Replace CRLF, then any lone CR, with LF.
2. Split into sections: each line starting `diff --git ` begins a new section. Text before the
   first section is the preamble.
3. Make each non-empty piece end with exactly one LF (git always ends a section with one).
4. Sort sections by the `b/` path, then the `a/` path, then the whole section text.
5. Concatenate: preamble, then sections.

`diffHash` = lowercase hex SHA-256 of the UTF-8 bytes of the result.

## Approval

```json
{
  "envelope": {
    "v": 1,
    "repo": "owner/name",
    "baseCommit": "<40 or 64 lowercase hex: the commit the diff is against>",
    "diffHash": "<64 lowercase hex>",
    "scope": ["merge", "push"],
    "nonce": "<32 lowercase hex, random>",
    "issuedAt": "YYYY-MM-DDTHH:MM:SSZ",
    "expiresAt": "YYYY-MM-DDTHH:MM:SSZ"
  },
  "signature": { "keyId": "<16 hex>", "value": "<128 hex>" }
}
```

- No other fields are allowed. `scope` is a non-empty subset of `push`, `merge`, without
  repeats. `expiresAt` is after `issuedAt` and at most 30 days later.
- Signed bytes: the ASCII text `agent-approval-gate/approval/v1` and a LF, followed by the
  canonical JSON of the envelope (UTF-8).
- `signature.value`: Ed25519 (RFC 8032) over those bytes. `keyId` is the first 16 hex characters
  of SHA-256 over the 32-byte public key.
- For a pull request or push, `baseCommit` is the merge base of the target branch and the head;
  for a staged change, it is `HEAD`.
- A check passes when, in this order: the envelope is well formed, the key id is on the allowlist,
  the signature verifies, the repo matches (if the checker names one), the base commit matches,
  the recomputed diff hash matches, the action is in scope (if the checker names one), the time is
  within `[issuedAt − 5 minutes, expiresAt]`, and the nonce is unused (if the checker keeps a
  list).

## Approver allowlist

`.github/approval-keys.json`, read from the target branch (or from `HEAD` for staged changes):

```json
{ "approvers": [{ "name": "Robin", "publicKey": "<64 hex>" }] }
```

## Audit log

JSON Lines. Entry *n* (from 1):

```json
{ "seq": 1, "at": "YYYY-MM-DDTHH:MM:SSZ", "event": { }, "prevHash": "<64 hex>", "hash": "<64 hex>" }
```

- `prevHash` of entry 1 is 64 zeros; after that it is the previous entry's `hash`.
- `hash` = SHA-256 hex of `agent-approval-gate/log/v1` + LF + canonical JSON of
  `{ seq, at, event, prevHash }`.

Checkpoints (a separate JSON Lines file, signed by a key that is not kept with the log):

```json
{ "count": 8, "head": "<hash of entry 8>", "at": "…", "keyId": "<16 hex>", "sig": "<128 hex>" }
```

- `sig` is Ed25519 over `agent-approval-gate/checkpoint/v1` + LF + canonical JSON of
  `{ count, head, at }`.
- A checkpoint fails the log if its signature is bad, the log has fewer than `count` entries, or
  entry `count`'s hash is not `head`.
