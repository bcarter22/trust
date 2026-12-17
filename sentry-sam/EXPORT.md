# Export manifest: Sentry Sam (trust subset)

Written by `scripts/export-trust.mjs` in the private Sentry Sam repository. Do not edit by hand:
the next export replaces this file and the exported folders.

- Private repository commit: `c2cd74aa386ef7f786d288ad6bf1082e633086ee`
- Sources that differed from that commit at export time: none
- Secrets scan: gitleaks 8.30.1 (gitleaks detect --no-git): no leaks found
- Built-in scan: path denylist, secret patterns, 64-hex strings, e-mail addresses, phone numbers, imports: 29 files, 0 problems
- Fresh export: no git history from the private repository.

SHA-256 is of the file exactly as it is in this folder (after the changes listed).
Code files have one line added at the top, the SPDX licence identifier; nothing else changes
unless the last column says so.

| File (in sentry-sam/) | Source (private repository) | SHA-256 | Changes from the source |
| --- | --- | --- | --- |
| `guard/src/readonly-get.ts` | `apps/extension/src/gmail/readonly-get.ts` | `25dbce30a6ab56a6aeb2819b01aa503b7de1608387e10729b37998fdd5c47ee1` | SPDX header line added |
| `guard/src/raw-headers.ts` | `apps/extension/src/gmail/raw-headers.ts` | `ea6be0d2a04c9137b3ff26ba56934915ef47568f2b48e65d0b7ffe3bb3c5744b` | SPDX header line added; selectors.ts is not exported; its RAW_HEADERS part is exported as raw-headers-config.ts |
| `guard/src/raw-headers-config.ts` | `apps/extension/src/gmail/selectors.ts` | `139fbc00af2aa697b97e56b903d805c3ee653c882a74830a146ca0540499b0a9` | SPDX header line added; extract: only the raw-header part of selectors.ts (RAW_ENABLED, RAW_HEADERS: the read path, id shapes, rate limits); the Gmail page selectors above it are not part of the guard |
| `guard/lint/eslint.config.js` | `eslint.config.js` | `bb8d937d34a6a4306c193443e00791a54bf34d0014a02778d03849ed47aecf02` | SPDX header line added; the private ignore list names private folders; only node_modules is ignored here; file globs pointed at this folder layout (same rules); Layer 1 globs pointed at the exported Gmail-side files; Layer 2 glob pointed at the exported wrapper; tooling globs pointed at this folder layout |
| `guard/scripts/bundle-grep.mjs` | `apps/extension/scripts/bundle-grep.mjs` | `18b10e4b36c7ac0b3aebcaed996e444078791840fc29c05b43948de3ccb98600` | SPDX header line added |
| `guard/scripts/bundle-allowlist.json` | `apps/extension/scripts/bundle-allowlist.json` | `b687380026c70d6213ce5768812f250151ab6ebc7f13f4704a8a8df6d9e98192` | line endings CRLF -> LF |
| `guard/scripts/check-no-beta.mjs` | `apps/extension/scripts/check-no-beta.mjs` | `a6b4e40bb86d46ca60cafc7a0dfe305af1ff578cd210f90bf23fe0b745b459c8` | SPDX header line added |
| `guard/scripts/check-early-access.mjs` | `apps/extension/scripts/check-early-access.mjs` | `bf2ff0daf193ffdd9200d5d140f42a9429b881113a89d947f03869499f4dee6b` | SPDX header line added |
| `license-verify/src/base32.ts` | `packages/license/src/base32.ts` | `24508abdddf026804a3fbb309fd8a17fdb3a40c6eb36eaf9f23748d7601291fb` | SPDX header line added |
| `license-verify/src/dates.ts` | `packages/license/src/dates.ts` | `387c303a692cf68547b1e4762199b9ee963a9991b1014a10b1a5b58834304396` | SPDX header line added |
| `license-verify/src/format.ts` | `packages/license/src/format.ts` | `a54064c3fac8b7e2d1717bc7da516753c49c304fb37d91aae06a42e158a97f79` | SPDX header line added |
| `license-verify/src/plans.ts` | `packages/license/src/plans.ts` | `5c8a97bf8969907ff6d4380b48a89ec212da7d5c47b10aa00a4ff53f56163cb2` | SPDX header line added |
| `license-verify/src/verify.ts` | `packages/license/src/verify.ts` | `2f6655d2b166c46a2ed7a583924714be0ec718023443dabd0ee354c20af64a41` | SPDX header line added |
| `license-verify/src/public-key-file.ts` | `packages/license/src/public-key-file.ts` | `54d9f20b2e98302e7ca906b9b92eb589568c9b3891a3daf496df12600d247fc1` | SPDX header line added |
| `license-verify/public-key.txt` | `packages/license/public-key.txt` | `0a961e4b93abb4ad0770dfbf1290bc0963e26abbc2081a0a5cab89091ac493b0` | line endings CRLF -> LF |
| `license-verify/extension/gate.ts` | `apps/extension/src/license/gate.ts` | `6226ca05ea730da504d5a832e21ee4e269f342ef1a8f1a27a53829376c305c85` | SPDX header line added; workspace package path -> exported file; folder layout; folder layout |
| `license-verify/extension/activate.ts` | `apps/extension/src/license/activate.ts` | `d5aa8f02e2c40e4cb02828c6caba22bf735ef0688cd81631a4141e50fd6c4705` | SPDX header line added; workspace package path -> exported file; workspace package path -> exported file |
| `license-verify/extension/words.ts` | `apps/extension/src/license/words.ts` | `876704dab982fff9483a5e69c743285650785735d9e4952b65cc85e58f2fbf1b` | SPDX header line added; workspace package path -> exported file; workspace package path -> exported file |
| `license-verify/extension/globals.d.ts` | `apps/extension/src/globals.d.ts` | `4a681d4fa27123e451adc560d28069898f2edc3b46bfc6b0b13c6a4fb2588228` | SPDX header line added; extract: only the build constants the exported licence and storage code use (early-access flag, build date, public key) |
| `storage/store.ts` | `apps/extension/src/storage/store.ts` | `a63bdc772494a20f74040d73ac39792f3c7f032eab8ec29caf9072b73eb5878f` | SPDX header line added; senderKey uses the detection lists, which are not published; sender-key.d.ts states its contract; workspace package path -> exported file |
| `storage/trial-start.ts` | `apps/extension/src/storage/trial-start.ts` | `201217f1d5ed16e41b889a503e769e894e45501ded8c897fc40d034c8fb9d203` | SPDX header line added |
| `storage/types.ts` | `packages/core/src/shared/types.ts` | `5cb077bf7d68368a855244581e1164e449b4b4af619f3740608637954f68492d` | SPDX header line added |
| `storage/sender-key.d.ts` | `scripts/export-trust/sender-key.d.ts` | `507b586c3cf5862710c01ad442f6d2bd4a3d342c80c19c29ad32171fd89c0847` | SPDX header line added |
| `license-verify/extension/activate-page/index.html` | `apps/extension/entrypoints/activate/index.html` | `1250fb9764700f3c7fe3c8d82fe31a2627d8c6ed2d06d36d4e52a8a2e457d9b0` | unchanged |
| `license-verify/extension/activate-page/main.tsx` | `apps/extension/entrypoints/activate/main.tsx` | `e2a4960a2f3910e24efa5f95b6e21b95d6799cf4801bd4556a4e003d64cc3315` | SPDX header line added; the shared stylesheet is look only, not part of what the page does; it is not exported; folder layout; folder layout |
| `license-verify/extension/activate-page/Activate.tsx` | `apps/extension/src/ui/Activate.tsx` | `3dc973fc877f92ca02680f0050503780e4e34a4dda6d38d986a1b088479b265a` | SPDX header line added; workspace package path -> exported file; folder layout; folder layout; folder layout; folder layout |
| `manifest/0.9.0/manifest.json` | `store/sentry-sam-0.9.0-early-access.zip (entry manifest.json)` | `2761113f2f96f4f6060f58320930109c97d740c934eba8381f589bcc11c5903a` | "manifest.json" read out of the shipped package (zip SHA-256 f067d7194a2af62b6010eec21f1163d238cc4e032b9d1eeb8b9ab74231d605c8), unchanged |
| `manifest/0.9.1/manifest.json` | `store/sentry-sam-0.9.1-early-access.zip (entry manifest.json)` | `82055c488b05097a6ab4cff50528c4041fbe3d95f685f9a9b501b22313fc39b2` | "manifest.json" read out of the shipped package (zip SHA-256 b9c16e5cbdfa1e32b4e3bec5f42763f203c2f9aacba4bd41c09b2a8d66c14827), unchanged |
| `manifest/1.0.0/manifest.json` | `store/sentry-sam-1.0.0-chrome.zip (entry manifest.json)` | `991f55f4713eb934169adcfea04999cef81ddee981bd3823ae987af409d68ca8` | "manifest.json" read out of the shipped package (zip SHA-256 3d4f94b43975a54bed7753f1f5276921a58953c60a14570f4e03de8791a4ba38), unchanged |
