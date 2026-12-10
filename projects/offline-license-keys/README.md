# offline-license-keys

Licence keys that your app can check without the internet, that can't be forged without your
private key, and that tell the user exactly where they made a typo.

## What it is

A small JavaScript library (Node 20+ and modern browsers) plus a command-line tool.

- **Minting:** you sign a short description of the licence (which product, which features, when it
  was issued, when it expires, and your order id) with a private key only you hold. The result is a
  key like `8D9GW-QH2PA-…`.
- **Checking:** your app holds the matching public key and checks the signature on the user's own
  device, with no server and no network.
- **Typos:** every group of five characters ends with a check character. If someone types `B`
  instead of `8`, or swaps two neighbouring characters, the app says "check group 3" before it does
  anything else. Typing is forgiving: lower case is fine, `O` counts as zero, `I` and `L` count as
  one, and spaces or extra dashes are ignored.

```js
import { generateKeyPair, mint, verify } from 'offline-license-keys';

const { publicKey, privateKey } = await generateKeyPair();    // once; keep privateKey safe
const key = await mint({
  privateKey,
  payload: { v: 1, product: 'recipe-box', features: ['sync'], issued: '2026-03-01', expires: '2027-02-28', id: 'ORDER-1042' },
});

const result = await verify(key, publicKey, { product: 'recipe-box' });
// { ok: true, payload: {...} }
// or { ok: false, reason: 'malformed' | 'typo' | 'bad-signature' | 'wrong-product' | 'expired', group? }
```

`verify` never throws because of what a user typed. `normalize(key)` gives the tidy form of what
they typed, or `null` if it can't be a key. The exact byte format is in [FORMAT.md](FORMAT.md).

## Who it's for

Indie developers selling desktop apps, browser extensions or offline tools who want real licence
keys without running a licence server.

## Run it

```sh
cd projects/offline-license-keys
npm ci

# 1. make a key pair: the private key goes to a file OUTSIDE any git repo, the public key to stdout
node bin/olk.mjs keygen --out ~/licence-keys/recipe-box.key

# 2. mint a key for a customer
node bin/olk.mjs mint --private ~/licence-keys/recipe-box.key --product recipe-box \
  --id ORDER-1042 --features sync,export --expires 2027-02-28

# 3. check one
node bin/olk.mjs verify <key> --public <public key hex> --product recipe-box
```

`keygen` refuses to overwrite a file, and refuses to write inside a git working tree unless you
pass `--force`. On macOS and Linux the file is created readable by you only; Windows ignores those
permissions, so keep it in a folder only you can read.

**Key length.** Ed25519 signatures are 64 bytes, which is 103 Base32 characters on their own. Add
the payload, a check character per four data characters and the dashes, and real keys come out at
roughly **200-270 characters** (the test vectors are 201, 249 and 271). That's longer than a
typical serial number: these keys are meant to be pasted, with the typo check there for the times
they get retyped. A shorter key would need a shorter (weaker) signature or a server to look keys
up, which is exactly what this library avoids.

## Verify it

```sh
npm test
```

- **Round trip:** mint → verify gives back the payload; hex and byte public keys both work.
- **Every typo:** every single-character substitution in a sample key (209 characters × 31
  alternatives = 6,479 keys) is reported as `typo` in the right group, and so is every swap of two
  different neighbouring characters inside a group.
- **Forgery:** a changed product, feature list, expiry or id with freshly computed check characters
  is `bad-signature`, and so is a flipped signature bit or the wrong public key.
- **Rules:** `wrong-product`; `expired` with an injected clock (valid through the expiry date);
  normalisation; 5,000 random strings never throw and never pass.
- **Fixed vectors:** `test/vectors.json` holds the exact keys for three payloads. The test key pair
  is derived at test time from the SHA-256 of a public phrase. No private key, seed or PEM file is
  stored here, and that test key must never be used for anything real.
- **Offline:** `fetch`, WebSocket, `http`, `https`, `net`, `tls`, `dgram` and DNS are all rigged to
  throw, and `verify` still succeeds with zero network attempts.
- **CLI:** `keygen` refuses a path inside a temporary git repo without `--force` (with `GIT_*`
  variables cleared), refuses to overwrite, and `mint` and `verify` work end to end.

## Threat model

What it does:

- **Stops forged keys.** Without your private key, nobody can make a key your app accepts or change
  what an existing key says.
- **Catches typos** and says which group to recheck.

What it does not do:

- **It doesn't stop sharing.** A valid key works for anyone who has it. Offline checks can't tell
  who is typing it.
- **No revocation.** Once a key is out, you can't switch it off without an online check, which this
  library deliberately doesn't do. Use `expires` if you need keys to lapse.
- **Client-side checks can be patched out.** Anyone who controls the computer your software runs on
  can modify it to skip the check. This raises the effort of piracy; it doesn't make it impossible.
- **The private key is everything.** Anyone who gets it can mint unlimited valid keys. Keep it out of
  repos, chats and notes, back it up offline, and if it leaks, ship a new public key.

## What it deliberately leaves out

- **No activation server**, and no online checks of any kind.
- **No hardware binding:** keys aren't tied to a machine.
- **No obfuscation** of the check in your app.

## Licence

MIT, copyright Brandon Carter. See [LICENSE](LICENSE). Its one dependency,
[@noble/ed25519](https://github.com/paulmillr/noble-ed25519), is MIT licensed too.

## Provenance

Generic rewrite of the approach used in Sentry Sam's licensing; no product code or data.
