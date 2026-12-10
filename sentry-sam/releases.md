# Sentry Sam releases

SHA-256 hashes of what was shipped. `verify/verify-store-build.mjs` reads the rows of the tables
below (the format of each row matters: version, file name in backticks, hash in backticks).

| Version | File | SHA-256 | What it is |
| --- | --- | --- | --- |
| 0.9.0 | `sentry-sam-0.9.0-early-access.zip` | `f067d7194a2af62b6010eec21f1163d238cc4e032b9d1eeb8b9ab74231d605c8` | The package uploaded to the Chrome Web Store (free early access, Unlisted). |
| 0.9.0 | `gmail-reader.js` | `c004ea86842b9c03fa98549ad19295d1e4c3cef93c5070c7ff2dfe2e0608ce99` | The Gmail content script inside that package: the built form of `guard/src/` plus the rest of the read-only page reader. Building changes bytes, so this is the hash of the built file, not of the source. |
| 0.9.0 | `manifest.json` | `2761113f2f96f4f6060f58320930109c97d740c934eba8381f589bcc11c5903a` | The manifest inside that package; the same file as `manifest/0.9.0/manifest.json`. (The store may add `update_url`, so check (a) compares its contents, not this hash.) |

## 0.9.0 (early access)

- Permissions: `storage`, `offscreen`, `sidePanel`. Host permission: `https://mail.google.com/*`.
  One content script, `gmail-reader.js`, on `https://mail.google.com/mail/*`, isolated world, top
  frame only. No `web_accessible_resources`.
- Free for everyone: no licence key is read or checked in this build (`license-verify/extension/gate.ts`,
  `EARLY_ACCESS_GATE`). It records one date, `sam.earlyAccess`, so a later paid version can start
  its free trial at the update (`storage/trial-start.ts`).
- The Chrome Web Store serves the upload as a signed `.crx`, so the `.crx` as a whole has a
  different SHA-256 from the zip above. The files inside it are checked one by one (check (e)).

### Every other file in the 0.9.0 package

Check (e) of the verifier requires every file in the package (apart from `manifest.json` and the
store's own `_metadata/` folder) to be listed here or above with the same SHA-256, and every listed
file to be present.

| Version | File | SHA-256 |
| --- | --- | --- |
| 0.9.0 | `assets/icons-CVqgu7XX.css` | `35527f4465e026e5aef4669b308692296dc6413e8f89b2640f21c4d528666e1f` |
| 0.9.0 | `background.js` | `e72b8c311247627eb04f3044f6c6f0ec3d04cea66d9b1e46b4b18c6dd49e5024` |
| 0.9.0 | `chunks/icons-C8_gtwzm.js` | `c178369303f913507279959a66df65296ff1bafe8582e27b5117fdf5e5025a03` |
| 0.9.0 | `chunks/offscreen-42G197F3.js` | `48c0de386d9fc1d73cbf2e4a14aa746b0335340b0b73b41989fd5ed4604b4dbf` |
| 0.9.0 | `chunks/options-CYdbYlrC.js` | `3bcf1ae5ffce6ff7a0fb234b8c291ddaec9e233965d433b1845483b2065b9e6f` |
| 0.9.0 | `chunks/sender-SvIodNnh.js` | `9af4029611aa5ff18f25d54022e69fa7174a5b87a8af341bba2370ac44b1e892` |
| 0.9.0 | `chunks/sidepanel-BNTNYmAQ.js` | `87e0a2218e8a05ec79b2d409c6f2894eca77093ff1a67c43ceaa17ea832aafbb` |
| 0.9.0 | `fonts/atkinson-hyperlegible-LICENSE.txt` | `e137caeef2ff7c04fbf87078ad09cf3dcba8a3a58a4aa4e2f399d42c50bc4b18` |
| 0.9.0 | `fonts/atkinson-hyperlegible-latin-400-normal.woff2` | `d64ba838ef5472bba248620ec4fd8b5aa7cf0db2908e0bb230600caf279ba7bc` |
| 0.9.0 | `fonts/atkinson-hyperlegible-latin-700-normal.woff2` | `140e2bd25a7315c8a062508391426b0d8c3297400c947b8d847be28f73a199f0` |
| 0.9.0 | `fonts/nunito-LICENSE.txt` | `40991bfa02ac620aae16dc527f3c47765a25e43f270d4c301ee6ab663a8d9015` |
| 0.9.0 | `fonts/nunito-latin-700-normal.woff2` | `fa89300b9bbb3bd0f60d6991aa055965d98e2ccca27bf8688fe0c39cdc796846` |
| 0.9.0 | `fonts/nunito-latin-800-normal.woff2` | `2363d3ed037283ebb961e8c4b4917e40a8bc8853cf9965cf1ea7b4daa1df630a` |
| 0.9.0 | `fonts/nunito-latin-900-normal.woff2` | `9ca32f5d8334579387361096944286df451272a557bb09bd906254a623aba99e` |
| 0.9.0 | `icons/icon-128.png` | `d229032d05c2e32eba6e6edcab83309fc2360261b621d3a7880b73a1f25ce3bd` |
| 0.9.0 | `icons/icon-16.png` | `050f7a77ea162d77602437daf44d44c7d551f4fdbeaa173d8fee5c50246fe090` |
| 0.9.0 | `icons/icon-32.png` | `457abca5077efa5f9ea944e1f94f400307236b224182b33eb1f8c3136104206c` |
| 0.9.0 | `icons/icon-48.png` | `f1f231669569c389eb2cb453a6a4d12c2fdaf5c1ce816ec80101db5ecbad2349` |
| 0.9.0 | `img/mark.svg` | `7193dfd195fd2c32987f009ca458914bf9d5d2edcc9fa93d173e7a659b17bb26` |
| 0.9.0 | `img/sam.svg` | `65c52da64ba173defc8477fc857edb4c0862bd844d06120ca51b6da4b076a7be` |
| 0.9.0 | `offscreen.html` | `dcf20bf625728cc24bfb8665da05f65f58032174e083acb2ee92f9591466e1ed` |
| 0.9.0 | `options.html` | `ed410e2d006d9f2f36091442f439b9efa148717d2ce5cf195c43109fffaf2f2d` |
| 0.9.0 | `sidepanel.html` | `ebbda3df9c8007c40244d9af662d8f937b523eee4b1bd2143c5f7fe76f4e9ea2` |
