# Sentry Sam (trust subset)

The parts of Sentry Sam that keep its privacy and safety promises, published so you can read them
and check the version in the Chrome Web Store against them.

## What it is

Sentry Sam is a Chrome extension that looks at the Gmail you have open and warns you about trick
emails, in plain words. It is made by UpStartWebs L.L.C. (Brandon Carter).

**What Sam can do**

- Read the Gmail page you have open in Chrome: who an email says it is from, the subject, the words,
  where links point (it reads the address, it never opens the link) and the names of attachments.
- Ask Google for the technical header of an email (what Gmail shows under "Show original"), to check
  who really sent it. It reads only the top part and stops the download there. This is the only
  thing Sam ever downloads, and it only comes from `mail.google.com` and
  `mail-attachment.googleusercontent.com`.
- Keep a small list on your computer so it can show you its report (see `storage/`). It forgets
  each email after 30 days, and **Forget everything** in Sam's settings clears the list at once.

**What Sam cannot do**

- It cannot click, type, send, reply, delete, move, or open anything in Gmail. It only reads.
- It cannot send anything anywhere: not your emails, not your results, not to us, not to anyone.
  There is no account, no sign-in, no tracking and no analytics.
- It cannot see other websites: its only site permission is `https://mail.google.com/*`.
- It does not check a licence key over the internet: keys are checked on your computer
  (`license-verify/`). The free early-access version (0.9.0) does not read a key at all.
- **One exception, in the paid build only (from version 1.0.0):** one page, `activate.html`, can be opened
  by `https://www.sentrysam.com/*` and no other site. It lets the "Activate Sam" button on the
  thank-you page hand your key to Sam. The page wipes the key from the address bar first, checks it on
  your computer, and saves it only if it is genuine (`license-verify/extension/activate.ts`; the page itself is in
  `license-verify/extension/activate-page/`). It
  cannot remove a key, read your email, or reach the internet. **Side effect:** sentrysam.com, and
  only sentrysam.com, could tell whether Sam is installed in your browser. The free early-access
  version has no such page.

## Who it's for

- **People using Sam** (or setting it up for someone) who want to know these promises are real.
- **Reviewers and security people** who want to read the code that enforces them, and check that
  the store's package matches it.
- **Developers** who want the technique: a read-only browser extension with one tightly fenced
  network call, plus lint rules, a bundle scan and tests that keep it that way.

## Run it

Requirements: Node.js 24 or later. No account, key or secret is needed.

```sh
cd sentry-sam
npm ci --ignore-scripts      # the pinned dev dependencies (ESLint, typescript-eslint, @noble/ed25519)
npm test                     # guard, licence and lint-rule tests (100 tests)
node verify/self-test.mjs    # the store-package checker, against a good package and tampered copies
```

`verify/verify-store-build.mjs` itself needs no install: it uses only Node's own modules.

## Verify it

### Check it yourself: is the store's Sentry Sam built from this?

1. **Get the package Chrome installs.** Any one of these:
   - **From your own Chrome, after installing Sam.** Open `chrome://extensions`, turn on
     *Developer mode*, and note Sam's **ID** (32 letters). Chrome keeps the unpacked extension in
     its profile folder, under `Extensions/<ID>/<version>_0/`:
     - Windows: `%LOCALAPPDATA%\Google\Chrome\User Data\Default\Extensions\<ID>\`
     - macOS: `~/Library/Application Support/Google/Chrome/Default/Extensions/<ID>/`
     - Linux: `~/.config/google-chrome/Default/Extensions/<ID>/`

     The checker accepts that folder as it is.
   - **Straight from the store.** The store serves the package to Chrome from its update address.
     Put Sam's ID (also the last part of its store page address) into this address and open it; it
     downloads a `.crx` file:
     `https://clients2.google.com/service/update2/crx?response=redirect&prodversion=131.0&acceptformat=crx2,crx3&x=id%3D<ID>%26uc`
   - **A CRX downloader** (a website or extension that does the same as the address above). Use one
     you trust; the checker below does not trust the file either way.

   A `.crx` is a zip file with a signature header in front. The checker strips the header itself; you
   do not need to unpack anything.

2. **Run the checker** (from this folder):

   ```sh
   node verify/verify-store-build.mjs <the .crx, the .zip, or the extension folder>
   ```

   It reads the package into memory and writes and downloads nothing. It checks:

   | | Check | Fails if |
   | --- | --- | --- |
   | (a) | `manifest.json` against `manifest/<version>/manifest.json` | any permission, host permission or content script differs, or any other key differs (only `update_url`, `key` and `differential_fingerprint`, which the store or Chrome add, are ignored) |
   | (b) | the Gmail content script, `gmail-reader.js` | its SHA-256 is not the one in [releases.md](releases.md), or it lacks the guard's path-allowlist regex or its one redirect host (both read from `guard/src/readonly-get.ts`) |
   | (c) | every script and page | there is any network channel other than one `fetch` in the content script (XMLHttpRequest, WebSocket, EventSource, sendBeacon, remote imports, native messaging, an uninstall address...), that `fetch` is not `GET` without a body, any other HTTP method appears, or any URL other than `mail.google.com`, `mail-attachment.googleusercontent.com`, the extension's own `chrome-extension://` pages and the standard XML namespace names; plain links to `https://www.sentrysam.com/` (from 0.9.1: the "What Sam shows you" guide link, which you click to open a tab; Sam never requests it) are allowed on Sam's own pages, never in the content script |
   | (d) | every file and file name | any of the private-test-log markers listed in `guard/scripts/check-no-beta.mjs` appears |
   | (e) | every other file | any file's SHA-256 differs from the list in [releases.md](releases.md), or a file was added or removed |

   `RESULT: PASS` (exit code 0) means all five held. (The store's own `_metadata/` folder, which
   holds Google's signatures, is skipped.)

**What a PASS tells you, and what it does not.** It tells you the package is, file for file, the
released one (e); that it asks for exactly the permissions published here (a); that its Gmail
script contains the read-only guard published here (b); that a scan of its code finds no network
channel other than the one `GET` to Google and no other address (c); and that no private-test-log
code is in it (d). The extension's own pages and its background worker are also locked to
`connect-src 'self'` by the manifest's content security policy, which (a) checks. A text scan alone
cannot rule out deliberately hidden code, which is why (e) pins every byte. A PASS does **not**
show that the package can be rebuilt from this folder: the detection rules and the user interface
are not published, so this folder is not the whole extension. The built files are minified but
readable JavaScript, and you are welcome to read them.

### The tests

`npm test` runs, without a browser or network:

- `guard/tests/readonly-get.test.mjs`: the one network call. Every path shape it must refuse
  (actions, extra or reordered parameters, other hosts, encoded tricks), what it sends (one `GET`,
  no body, no extra headers, cookies to `mail.google.com` only), the redirect rule (exactly
  `https://mail-attachment.googleusercontent.com`, nothing else), the 2 MB and 10 second limits, and
  header-only reading.
- `guard/tests/raw-headers.test.mjs`: the raw-header reader against a fixture page: it reads the
  account key from page text without running anything, never sends a badly shaped id, asks for each
  email once, one request at a time, at least a second apart, and treats anything that is not a raw
  email as "unavailable", never as "safe".
- `guard/tests/bundle-scan.test.mjs`: the post-build scanner, as published, on made-up builds: a
  clean one passes, and a second `fetch`, a click, a `postMessage`, an unknown host or a test-log
  marker each fail it. With `SAM_PACKAGE=<.zip or .crx>` it also scans the real package.
- `guard/tests/lint-rules.test.mjs`: the code-ban lint rules: the published code passes them and
  each banned call (network, `eval`, writing HTML, clicking, navigating, cookies...) is caught.
- `tests/license-verify.test.mjs`: offline licence checking, including that the production public
  key rejects keys signed with the published test key.

`node verify/self-test.mjs --zip <.zip or .crx>` runs the checker's self-test on the real package
too: the package as shipped must pass, and each tampered copy (an extra permission, a fetch to
another host, a `POST`, a test-log marker, a one-byte change to the content script, a loosened
guard, a hidden network call, an added or removed file...) must fail, for the right reason.

**The full end-to-end tests** load the built extension in Chromium against fixture Gmail pages and
record every event, page change, navigation and request. They need the whole extension (detection
rules included), so they run in the private repository before each release:
`npm run test:e2e` (and `SAM_EXT_DIR=.output-early-access/chrome-mv3` for the early-access build;
`apps/extension/tests/e2e/readonly.spec.ts` and `raw.spec.ts` are the read-only and network
invariants). They cannot be run from this folder.

### Checking the files against the export

[EXPORT.md](EXPORT.md) lists every exported file with its SHA-256, the private file it came from,
the private commit, and every change made on the way (an SPDX line at the top; a few import paths
and file globs; one comment). Check a file with `sha256sum <file>` (or
`Get-FileHash -Algorithm SHA256 <file>` in PowerShell).

## What is here

| Folder | What it holds |
| --- | --- |
| `guard/src/` | The read-only layer. `readonly-get.ts` is the only network call in Sam's code: a body-less GET to one path shape on `mail.google.com`, which may only be redirected to `mail-attachment.googleusercontent.com`. `raw-headers.ts` is its one user, and `raw-headers-config.ts` its path, id shapes and rate limits. |
| `guard/lint/` | `eslint.config.js`: the code-ban lint rules, as in the private repository, with file globs pointed at this folder. |
| `guard/scripts/` | The post-build scanner (`bundle-grep.mjs`) with its allowlist of excuses, and the release checks it runs (`check-no-beta.mjs`, `check-early-access.mjs`). |
| `guard/tests/` | Tests written for this folder (see above). |
| `license-verify/` | Offline licence verification: key format, Ed25519 signature check, trial and dates (`src/`); the production **public** key (`public-key.txt`); and the extension's gate and wording (`extension/`). No signing code and no private key. |
| `storage/` | Everything Sam keeps, in `chrome.storage.local` only (`store.ts`: the key list `KEYS`, what is kept per email, the 30-day purge, and `forgetEverything()`), and the trial-start record (`trial-start.ts`). |
| `manifest/0.9.0/` | `manifest.json` exactly as shipped in 0.9.0. |
| `manifest/0.9.1/` | `manifest.json` exactly as packaged for 0.9.1 (free early access). |
| `manifest/1.0.0/` | `manifest.json` exactly as packaged for 1.0.0 (paid). |
| `verify/` | `verify-store-build.mjs` and its self-test. |
| `releases.md` | SHA-256 of each release package and its content script. |

About removal: Sam registers no uninstall page or address (check (c) fails if one appears). When you
remove Sam, Chrome deletes everything Sam stored. **Forget everything** in Sam's settings calls
`forgetEverything()` in `storage/store.ts`; Sam's background accepts that request only from Sam's
own pages. It clears everything except the licence key and the trial and early-access dates, which
hold no email data.

## What it deliberately leaves out

- **The detection rules**, their data lists, weights and thresholds, the scoring, and the reasons
  engine. These are what make Sam work; they stay private. So this folder cannot tell you how good
  Sam is at spotting trick emails, only that it cannot misuse your mail while doing it.
- **The user interface, the background worker and the rest of the content script.** They are in
  the shipped package (minified) but not published here. Checks (a), (c) and (e) limit what that
  code can do on the network (permissions, content security policy, a scan for network calls, and
  every byte pinned), but they do not explain what it does.
- **`senderKey`**, which decides whether a sender is remembered by domain or, for free-mail
  addresses, by a salted hash of the address. It reads the free-mail list, which is part of the
  detection data. `storage/sender-key.d.ts` states exactly what it does.
- **The licence shop**: payments, key minting, signing, and the private key. Only the public key
  and the verification code are here.
- **The private test log** used by testers of private beta builds. It is compiled out of every
  public build, and check (d) shows it is not in the package.
- **Test data, real emails and any personal data.**

## Licence

`FSL-1.1-MIT`, licensor UpStartWebs L.L.C.: see [LICENSE](LICENSE) (the official template text,
with only the year and licensor filled in) and [SPDX.md](SPDX.md) for each file. In short, you may
use, copy, change and share this code for any purpose except a competing product or service; two
years after each version is released, that version is also available under the MIT licence.

The name "Sentry Sam", its logo and the cat artwork are **not** licensed: see [NOTICE](NOTICE).

This is a plain-language summary, not legal advice; the licence text decides.

## Provenance

Exported with `scripts/export-trust.mjs` from the private Sentry Sam repository: an explicit
allowlist of files, each checked for secrets, personal data and dangling imports, then scanned with
gitleaks. Fresh export, no git history. [EXPORT.md](EXPORT.md) names the private commit and the
SHA-256 of every file. Written for this repository and not exported: this README, NOTICE,
releases.md, package.json, `guard/tests/`, `tests/` and `verify/`.

Security problems: please write to **support@sentrysam.com**, or use GitHub's private
"Report a vulnerability" button on this repository. See [SECURITY.md](../SECURITY.md).
