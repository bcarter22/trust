# Sentry Sam releases

SHA-256 hashes of what was shipped. `verify/verify-store-build.mjs` reads the rows of the tables
below (the format of each row matters: version, file name in backticks, hash in backticks).

| Version | File | SHA-256 | What it is |
| --- | --- | --- | --- |
| 0.9.0 | `sentry-sam-0.9.0-early-access.zip` | `f067d7194a2af62b6010eec21f1163d238cc4e032b9d1eeb8b9ab74231d605c8` | The package uploaded to the Chrome Web Store (free early access, Unlisted). |
| 0.9.0 | `gmail-reader.js` | `c004ea86842b9c03fa98549ad19295d1e4c3cef93c5070c7ff2dfe2e0608ce99` | The Gmail content script inside that package: the built form of `guard/src/` plus the rest of the read-only page reader. Building changes bytes, so this is the hash of the built file, not of the source. |
| 0.9.0 | `manifest.json` | `2761113f2f96f4f6060f58320930109c97d740c934eba8381f589bcc11c5903a` | The manifest inside that package; the same file as `manifest/0.9.0/manifest.json`. (The store may add `update_url`, so check (a) compares its contents, not this hash.) |
| 0.9.1 | `sentry-sam-0.9.1-early-access.zip` | `b9c16e5cbdfa1e32b4e3bec5f42763f203c2f9aacba4bd41c09b2a8d66c14827` | The package for the Chrome Web Store (free early access, Unlisted). |
| 0.9.1 | `gmail-reader.js` | `6b2c1963d4e3b24edaade4db8e802aa4cb9876072082112c7e0414885d3f1dda` | The Gmail content script inside that package (built file). |
| 0.9.1 | `manifest.json` | `82055c488b05097a6ab4cff50528c4041fbe3d95f685f9a9b501b22313fc39b2` | The manifest inside that package; the same file as `manifest/0.9.1/manifest.json`. |
| 1.0.0 | `sentry-sam-1.0.0-chrome.zip` | `3d4f94b43975a54bed7753f1f5276921a58953c60a14570f4e03de8791a4ba38` | The paid package for the Chrome Web Store (not uploaded yet). |
| 1.0.0 | `sentry-sam-1.0.0-edge.zip` | `3d4f94b43975a54bed7753f1f5276921a58953c60a14570f4e03de8791a4ba38` | The paid package for Edge Add-ons: the same bytes as the Chrome package. |
| 1.0.0 | `gmail-reader.js` | `6b2c1963d4e3b24edaade4db8e802aa4cb9876072082112c7e0414885d3f1dda` | The Gmail content script inside that package (built file). |
| 1.0.0 | `manifest.json` | `991f55f4713eb934169adcfea04999cef81ddee981bd3823ae987af409d68ca8` | The manifest inside that package; the same file as `manifest/1.0.0/manifest.json`. |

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

## 0.9.1 (early access)

- Same permissions as 0.9.0: `storage`, `offscreen`, `sidePanel`; host permission `https://mail.google.com/*`;
  one content script, `gmail-reader.js`, top frame only. No `web_accessible_resources` (the activation page
  is in the paid build only).
- Still free: no licence key is read. New on Sam's own pages: a plain "What Sam shows you" link to
  `https://www.sentrysam.com/guide`, which you click to open a tab (check (c) allows it there, never in the
  content script). The sender list keeps only salted hashes with first and last seen, forgotten after
  12 months (`storage/store.ts`).
- Built and checked; the owner uploads it. Until the store serves it, compare the `.crx`'s files with the
  rows below (check (e)).

### Every other file in the 0.9.1 package

Every file in the package except `manifest.json` (check (a)) and `gmail-reader.js` (listed above).

| Version | File | SHA-256 |
| --- | --- | --- |
| 0.9.1 | `assets/icons-DNctTnQc.css` | `bb3ce3d734014ca8f96a909bb6c83f6ebbe88cd4b27e178ff697adea48010d2c` |
| 0.9.1 | `background.js` | `2b0322f544166ca281996cacbda335fb528e3966aa8e32038e26923bfd172e2d` |
| 0.9.1 | `chunks/icons-CX12bncJ.js` | `bedc6a82e53aa5ecb09598f84dcd02fb5085c49647e8c0ab52d76f770a03fbb5` |
| 0.9.1 | `chunks/offscreen-DVR6aNtR.js` | `e1803a49b0757482722dd493f1947dfb3f4db820021022e10dd3681391af11a9` |
| 0.9.1 | `chunks/options-BHyiIxgW.js` | `7b5e545fd011aa5e07479c6889b5fd60828f6ab8ba6d073cbb3fd52afb69732d` |
| 0.9.1 | `chunks/sidepanel-xWf_8SOV.js` | `0efdc8d6018deb8232f0f89bb176bc57b3372c288b9d1ba791393c30073cd849` |
| 0.9.1 | `chunks/signs-wbHoe5kO.js` | `588597780edab5aca4804549b380609424729eaf4f574231a7ef251a8928e3d5` |
| 0.9.1 | `fonts/atkinson-hyperlegible-LICENSE.txt` | `e137caeef2ff7c04fbf87078ad09cf3dcba8a3a58a4aa4e2f399d42c50bc4b18` |
| 0.9.1 | `fonts/atkinson-hyperlegible-latin-400-normal.woff2` | `d64ba838ef5472bba248620ec4fd8b5aa7cf0db2908e0bb230600caf279ba7bc` |
| 0.9.1 | `fonts/atkinson-hyperlegible-latin-700-normal.woff2` | `140e2bd25a7315c8a062508391426b0d8c3297400c947b8d847be28f73a199f0` |
| 0.9.1 | `fonts/nunito-LICENSE.txt` | `40991bfa02ac620aae16dc527f3c47765a25e43f270d4c301ee6ab663a8d9015` |
| 0.9.1 | `fonts/nunito-latin-700-normal.woff2` | `fa89300b9bbb3bd0f60d6991aa055965d98e2ccca27bf8688fe0c39cdc796846` |
| 0.9.1 | `fonts/nunito-latin-800-normal.woff2` | `2363d3ed037283ebb961e8c4b4917e40a8bc8853cf9965cf1ea7b4daa1df630a` |
| 0.9.1 | `fonts/nunito-latin-900-normal.woff2` | `9ca32f5d8334579387361096944286df451272a557bb09bd906254a623aba99e` |
| 0.9.1 | `icons/icon-128.png` | `65f1ea8bacbb6e6fe68b88114723c3792d3b8182ee1f29cb8d5ef0a914d5bc37` |
| 0.9.1 | `icons/icon-16.png` | `f6b4826a9478dfd99995f086af9f652bef892c0d32d921375cecb879e70a1216` |
| 0.9.1 | `icons/icon-32.png` | `6634064167905e0bb23a1f65badc2e6dbb187ecb2ecf34feb84fd9079d0e3dd7` |
| 0.9.1 | `icons/icon-48.png` | `bdccadc2c8f0e3f828e55caa67d7c0dfb95eec3b38c89cc8e35d020c534203fb` |
| 0.9.1 | `img/mark.svg` | `7193dfd195fd2c32987f009ca458914bf9d5d2edcc9fa93d173e7a659b17bb26` |
| 0.9.1 | `img/sam.svg` | `3cc7ecf80035c99bf3be2638409a116a3e3108105507d7455ef842df56da2139` |
| 0.9.1 | `offscreen.html` | `365ea4ac388238f9f1894b19c33578add649bf81ea4c3de8d4cf034236b6f25d` |
| 0.9.1 | `options.html` | `e6a3dbd0c1f070eadf9f7c92b8e13ce37bdad0ee3680ff3fc5677bd68947ecc1` |
| 0.9.1 | `sidepanel.html` | `25c29b44ec94cce71c8733d9d6ca5729d8de129e80efe518afe2641bd3808f90` |

## 1.0.0 (paid)

- Same permissions as 0.9.x: `storage`, `offscreen`, `sidePanel`; host permission `https://mail.google.com/*`;
  one content script, `gmail-reader.js`, top frame only. The same detection engine as early access 0.9.1.
- One `web_accessible_resources` entry: `activate.html`, matching only `https://www.sentrysam.com/*` (the
  "Activate Sam" page, `license-verify/extension/activate-page/`; its decision is `license-verify/extension/activate.ts`).
- Reads a licence key, checked on the computer (`license-verify/`). Free trial: 30 days for people updating
  from early access, 14 days for new installs (`license-verify/src/plans.ts`).
- Built and checked; the owner uploads it. Until the store serves it, compare the `.crx`'s files with the
  rows below (check (e)).

### Every other file in the 1.0.0 package

Every file in the package except `manifest.json` (check (a)) and `gmail-reader.js` (listed above).

| Version | File | SHA-256 |
| --- | --- | --- |
| 1.0.0 | `activate.html` | `2ff4228b90f473d751322619932b2bf006bd28ee047280f28f7cfce614edce5d` |
| 1.0.0 | `assets/jsxRuntime-DNctTnQc.css` | `bb3ce3d734014ca8f96a909bb6c83f6ebbe88cd4b27e178ff697adea48010d2c` |
| 1.0.0 | `background.js` | `4749a1bc32dd441cc298ac05049e2bae4e110aca8cf26a9c074a86009a76094c` |
| 1.0.0 | `chunks/activate-G0w3TH9I.js` | `e6687998dc41e8b3dcac969ec7dc1ff330d216c3cbe972b59905e998b8309e2a` |
| 1.0.0 | `chunks/icons-C0W28w9f.js` | `be43e8d5ca7eee2a20a0222a99b9215d28d9192075722a376aebe4b7714492fa` |
| 1.0.0 | `chunks/jsxRuntime-DXApYuNW.js` | `bd705c2cc12079c28bc61c13ce6dc65abc1f077ac174538f839b5b12ae0ca3e7` |
| 1.0.0 | `chunks/offscreen-BgATrYu7.js` | `bc2965fb328ee4c078037805c3e1c5728cc3990bcc2f087212cc6e9f3451a341` |
| 1.0.0 | `chunks/options-BhgbXqLs.js` | `2682107065a0418354e3c913feb54a0717b436620c930624193e86ac028c6abc` |
| 1.0.0 | `chunks/sender-CWRQIVRj.js` | `9b72c1ae76f9ea5e7261f3a15a62acdf4b7b05e07a63a5af22800808e81faf1d` |
| 1.0.0 | `chunks/sidepanel-BMefhrUc.js` | `3ca81a6ad8955a9d62afe5bd85278c557fc4e786e866b3f5c42e09a270040f3c` |
| 1.0.0 | `chunks/signs-DwZqcTW0.js` | `114104c8302ddf0d5c11cccd95d6067fb703e55e38c2934d65e0b984ece7e527` |
| 1.0.0 | `chunks/words-B_AzObw4.js` | `c80851ae3cec6e099ffb81749a4a84140d42339997d29986e8761b6fa1e56b20` |
| 1.0.0 | `fonts/atkinson-hyperlegible-LICENSE.txt` | `e137caeef2ff7c04fbf87078ad09cf3dcba8a3a58a4aa4e2f399d42c50bc4b18` |
| 1.0.0 | `fonts/atkinson-hyperlegible-latin-400-normal.woff2` | `d64ba838ef5472bba248620ec4fd8b5aa7cf0db2908e0bb230600caf279ba7bc` |
| 1.0.0 | `fonts/atkinson-hyperlegible-latin-700-normal.woff2` | `140e2bd25a7315c8a062508391426b0d8c3297400c947b8d847be28f73a199f0` |
| 1.0.0 | `fonts/nunito-LICENSE.txt` | `40991bfa02ac620aae16dc527f3c47765a25e43f270d4c301ee6ab663a8d9015` |
| 1.0.0 | `fonts/nunito-latin-700-normal.woff2` | `fa89300b9bbb3bd0f60d6991aa055965d98e2ccca27bf8688fe0c39cdc796846` |
| 1.0.0 | `fonts/nunito-latin-800-normal.woff2` | `2363d3ed037283ebb961e8c4b4917e40a8bc8853cf9965cf1ea7b4daa1df630a` |
| 1.0.0 | `fonts/nunito-latin-900-normal.woff2` | `9ca32f5d8334579387361096944286df451272a557bb09bd906254a623aba99e` |
| 1.0.0 | `icons/icon-128.png` | `65f1ea8bacbb6e6fe68b88114723c3792d3b8182ee1f29cb8d5ef0a914d5bc37` |
| 1.0.0 | `icons/icon-16.png` | `f6b4826a9478dfd99995f086af9f652bef892c0d32d921375cecb879e70a1216` |
| 1.0.0 | `icons/icon-32.png` | `6634064167905e0bb23a1f65badc2e6dbb187ecb2ecf34feb84fd9079d0e3dd7` |
| 1.0.0 | `icons/icon-48.png` | `bdccadc2c8f0e3f828e55caa67d7c0dfb95eec3b38c89cc8e35d020c534203fb` |
| 1.0.0 | `img/mark.svg` | `7193dfd195fd2c32987f009ca458914bf9d5d2edcc9fa93d173e7a659b17bb26` |
| 1.0.0 | `img/sam.svg` | `3cc7ecf80035c99bf3be2638409a116a3e3108105507d7455ef842df56da2139` |
| 1.0.0 | `offscreen.html` | `939fd456ce5e8f214c68903824c46dbc331f0fcd6eeee0be14a86c92c45a8da1` |
| 1.0.0 | `options.html` | `f1a49b27b6ddf584ea6f73e02b13b2cba5a1269571d5b52ccbf97619a8e57bb7` |
| 1.0.0 | `sidepanel.html` | `212ce00af0e2d1c72a106e84c0feaa50cc8880a1a9b9bf58f33786f7ce2e88bb` |
