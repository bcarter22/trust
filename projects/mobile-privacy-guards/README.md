# mobile-privacy-guards

Checks that turn "this app doesn't phone home" into something a build can fail on: the app asks only
for the Android permissions you listed, calls the network only where you listed, ships a Capacitor
config that loads nothing remote, and (with the test templates) leaves no files behind.

## What it is

Three small command-line checks (Node 20 or later, no dependencies) and three templates.

| Check | Fails when |
|---|---|
| `check-android-permissions` | The **merged** Android manifest asks for any permission that isn't in your allowlist, or an allowlisted permission has no reason. Also when `android:usesCleartextTraffic="true"`, or `android:allowBackup` isn't `"false"`, unless you allow it with a reason. |
| `check-network-calls` | Your JS/TS, Kotlin/Java or Swift source uses a network API that isn't listed (with a reason) for that file. Also when a listed entry no longer matches anything, so the list can't go stale. |
| `check-capacitor-config` | A release `capacitor.config.(ts\|js\|json)` sets `server.url` (the app would load its UI from a server), `server.cleartext: true`, or a non-empty `server.allowNavigation`, unless each is allowlisted with a reason. A value chosen by code (`live ? url : undefined`) also fails, because the release value can't be proved. |

The network scan knows these APIs:

| Language | APIs |
|---|---|
| JS / TS | `fetch`, `XMLHttpRequest`, `WebSocket`, `EventSource`, `sendBeacon`, imports or requires of `axios`, `ky`, `got` |
| Kotlin / Java | `HttpURLConnection` (and `HttpsURLConnection`, `.openConnection()`), OkHttp, Retrofit |
| Swift | `URLSession`, `NWConnection` |

Mentions in comments and strings don't count: `// fetch(` and `"call fetch later"` are ignored.
Code inside string interpolation (`${…}`, Swift `\(…)`) is still scanned.

The templates:

- [`templates/ios/LeavesNoFilesTests.swift`](templates/ios/LeavesNoFilesTests.swift) and
  [`templates/android/LeavesNoFilesTest.kt`](templates/android/LeavesNoFilesTest.kt) are instrumented
  tests. Each lists every file in the app's storage, runs one action (scan a photo, handle a shared
  item), lists again, and fails on anything new or changed. They fail on purpose until you fill in
  the action. Each file opens with "how to wire this in".
- [`templates/github-actions/mobile-privacy.yml`](templates/github-actions/mobile-privacy.yml) is an
  example workflow that runs all three checks, with every action pinned to a commit SHA.

## Who it's for

Anyone shipping a mobile or Capacitor app that promises "no tracking" or "works offline", and wants
that promise checked on every build instead of re-read by hand before each release.

## Run it

```sh
npx degit bcarter22/trust/projects/mobile-privacy-guards tools/mobile-privacy-guards
M=tools/mobile-privacy-guards/bin

node $M/check-network-calls.mjs --src src,android/app/src/main,ios/App --allow privacy/network.allow.json
node $M/check-capacitor-config.mjs --config capacitor.config.ts --allow privacy/capacitor.allow.json
node $M/check-android-permissions.mjs --manifest <merged manifest, see below> --allow privacy/permissions.allow.json
```

Exit codes: `0` passed, `1` the check found something, `2` usage or allowlist error.
Paths in `network.allow.json` are relative to the folder you run the command from; `*` matches
inside one folder and `**` across folders.

### The allowlists

```json
// permissions.allow.json
{
  "permissions": [
    { "name": "android.permission.CAMERA", "reason": "Scan a recipe card; the photo stays on the device" }
  ],
  "application": {
    "allowBackup": { "reason": "Only recipes are stored; restoring them to a new phone is the point" }
  }
}
```

```json
// network.allow.json
{
  "allow": [
    { "file": "src/sync/client.ts", "api": "fetch", "reason": "Optional sync to the user's own server, off by default" }
  ]
}
```

```json
// capacitor.allow.json (usually empty: { "allow": [] })
{
  "allow": [
    { "key": "server.allowNavigation", "value": "help.example.com", "reason": "Opens the help pages inside the app" }
  ]
}
```

Every entry needs a non-empty `reason`, and unknown fields are errors, so a typo can't quietly allow
something. (The `//` lines above are labels for this page; JSON has no comments.)

### Check the merged manifest, not your own

Your `AndroidManifest.xml` is not what ships. Gradle merges in every library's manifest, and
libraries add permissions: `INTERNET`, `ACCESS_NETWORK_STATE`, `AD_ID`, `WAKE_LOCK`, telemetry
receivers. Check the merged one:

```sh
cd android && ./gradlew :app:processReleaseMainManifest
find app/build/intermediates -path '*merged_manifest*' -path '*release*' -name AndroidManifest.xml
# Android Gradle Plugin 8: app/build/intermediates/merged_manifest/release/processReleaseMainManifest/AndroidManifest.xml
```

Android Studio shows the same result in the **Merged Manifest** tab of `AndroidManifest.xml`, with
the library each line came from.

To strip a permission a library adds, remove it in **your** manifest:

```xml
<manifest xmlns:android="http://schemas.android.com/apk/res/android"
          xmlns:tools="http://schemas.android.com/tools">
    <uses-permission android:name="android.permission.INTERNET" tools:node="remove" />
</manifest>
```

Then run the check again: it reads the merged result, so it proves the removal still holds after a
library upgrade. (If you point it at a source manifest, `tools:node="remove"` lines are skipped
rather than counted.)

## Verify it

```sh
cd projects/mobile-privacy-guards
npm test        # node --test test/*.test.mjs, offline, fixtures only
```

- **Permissions (6 tests):**
  - a clean merged manifest passes, and a commented-out permission doesn't count
  - an extra permission fails with its line (including `uses-permission-sdk-23`)
  - `tools:node="remove"` is respected
  - a missing or empty reason, an unknown field or a duplicate is an error
  - cleartext, `allowBackup="true"` and an unset `allowBackup` are flagged, and pass once allowed
- **Network calls (9 tests):**
  - every API is found in the JS/TS, Kotlin, Java and Swift fixtures, which together cover every
    API the scanner knows
  - lines marked "trap" (names in comments, strings, raw strings, nested comments, a `store.fetch()`
    method, `prefetch()`) are never flagged
  - code inside interpolation is found
  - allowlisted hits pass, including globs
  - an unlisted hit fails with `file:line`
  - a stale entry fails
  - a bad allowlist exits 2
  - `node_modules` is skipped
- **Capacitor (6 tests):**
  - a safe config passes, even with a commented-out live-reload URL
  - `server.url`, `cleartext` and each `allowNavigation` host fail, in TS and JSON
  - values set by code fail until allowlisted
  - allowlisting works per key and per value
- **Templates (2 tests):** each says it is a template, fails until filled in and has wiring notes;
  the workflow runs all three checks and pins every action to a full SHA.
- **Manifest (3 tests):** every file matches `EXPORT-MANIFEST.json` (size and SHA-256).

## What it deliberately leaves out

- **It reads code; it doesn't watch traffic.** These are static checks plus test templates, not a
  runtime network monitor. A proxy or packet capture on a test device is the complement.
- **A static scan can be dodged.** It won't see:
  - calls made by reflection, `eval`, or code that is obfuscated, generated or downloaded
  - an API reached through an alias: `globalThis.fetch` / `window.fetch` are found even without a
    call, but a bare `const f = fetch` or `const { fetch: f } = globalThis` is not
  - any HTTP library not in the table above (Ktor, Alamofire, Volley, `java.net.Socket`)
  - network calls inside compiled dependencies

  The lexer also treats JS regex literals as code, so a quote inside one can confuse the rest of
  that line.
- **For a real guarantee on Android, ship without `INTERNET`.** If the merged manifest has no
  `INTERNET` permission (strip it with `tools:node="remove"`), the system refuses the app every
  socket, whatever the code does. `check-android-permissions` then proves the permission stays
  gone. iOS has no such switch, so there the code scan carries more weight.
- **Not covered:**
  - `network_security_config.xml` (cleartext per domain)
  - iOS App Transport Security exceptions
  - privacy manifests (`PrivacyInfo.xcprivacy`)
  - data-extraction rules for backups

  These are worth checking too; they're app-specific.
- **The templates aren't run here.** This repo's CI has no emulator or simulator, so the Swift and
  Kotlin templates are checked for shape only.

## Licence

MIT, Brandon Carter. See [LICENSE](LICENSE). Product names and artwork are not licensed: see the
root [NOTICE](../../NOTICE).

## Provenance

Generic rewrite of the release checks I built for Sentry Sam's mobile apps; no product code. Not
exported with history; the files are listed with their sizes and hashes in `EXPORT-MANIFEST.json`.
