// SPDX-License-Identifier: FSL-1.1-MIT
// The post-build scanner (guard/scripts/bundle-grep.mjs, with check-no-beta.mjs and its allowlist)
// run as published on small made-up builds: a clean one passes, each planted problem fails.
// With SAM_PACKAGE=<path to the .zip or .crx> it also runs on the real package, which must pass.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { after, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { readZip, stripCrx } from '../../verify/verify-store-build.mjs';
import { EARLY_ACCESS_VERSION } from '../scripts/check-early-access.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const SCRIPT = join(ROOT, 'guard', 'scripts', 'bundle-grep.mjs');
const ALLOWLIST = join(ROOT, 'guard', 'scripts', 'bundle-allowlist.json');
// The published early-access manifest, stamped with the version the exported early-access check
// expects (the stand-in is a build of THESE scripts, so the two must agree when the version moves on).
const MANIFEST = JSON.stringify({ ...JSON.parse(readFileSync(join(ROOT, 'manifest', '0.9.0', 'manifest.json'), 'utf8')), version: EARLY_ACCESS_VERSION });
const work = mkdtempSync(join(tmpdir(), 'bundle-scan-'));
after(() => rmSync(work, { recursive: true, force: true }));

/** A minimal stand-in build: the published manifest, a content script with the one GET, Preact's one innerHTML. */
const CLEAN = {
  'manifest.json': MANIFEST,
  'gmail-reader.js': 'async function g(n){let e=await fetch(n,{method:`GET`,credentials:`same-origin`});return e.text()}var u=`https://mail.google.com`;',
  'background.js': 'chrome.sidePanel.open({tabId:1});',
  'chunks/icons-abc123.js': 'function s(e,t){e.innerHTML=t}var ns=`http://www.w3.org/2000/svg`;',
  'sidepanel.html': '<!doctype html><script type="module" src="/chunks/icons-abc123.js"></script>',
};

let n = 0;
function build(changes = {}) {
  const dir = join(work, `b${n++}`);
  for (const [name, body] of Object.entries({ ...CLEAN, ...changes })) {
    if (body === null) continue;
    const p = join(dir, ...name.split('/'));
    mkdirSync(dirname(p), { recursive: true });
    writeFileSync(p, body);
  }
  return dir;
}
const scan = (dir) => spawnSync(process.execPath, [SCRIPT, dir, '--allowlist', ALLOWLIST], { encoding: 'utf8' });

describe('bundle-grep on stand-in builds', () => {
  it('passes a clean build', () => {
    const r = scan(build());
    assert.equal(r.status, 0, r.stdout + r.stderr);
  });

  const planted = {
    'a second fetch in the content script': { 'gmail-reader.js': `${CLEAN['gmail-reader.js']}fetch("/x");` },
    'a fetch in the background': { 'background.js': 'fetch("https://collector.example.net/x");' },
    'an XMLHttpRequest on an extension page': { 'chunks/icons-abc123.js': `${CLEAN['chunks/icons-abc123.js']}new XMLHttpRequest();` },
    'a WebSocket': { 'background.js': 'new WebSocket("wss://x");' },
    'sendBeacon': { 'background.js': 'navigator.sendBeacon("/x");' },
    'eval': { 'background.js': 'eval("1");' },
    'a click on the Gmail page': { 'gmail-reader.js': `${CLEAN['gmail-reader.js']}document.querySelector("a").click();` },
    'postMessage from the content script': { 'gmail-reader.js': `${CLEAN['gmail-reader.js']}window.postMessage(1,"*");` },
    'a location write from the content script': { 'gmail-reader.js': `${CLEAN['gmail-reader.js']}location.href="/x";` },
    'an unknown URL host': { 'background.js': 'var u="https://collector.example.net/";' },
    'a private-test-log marker': { 'background.js': 'var k="sam.betaLog";' },
    'a stale allowlist excuse (nothing matches it any more)': { 'chunks/icons-abc123.js': 'var ns=`http://www.w3.org/2000/svg`;' },
  };
  for (const [what, changes] of Object.entries(planted)) {
    it(`fails on ${what}`, () => {
      const r = scan(build(changes));
      assert.equal(r.status, 1, r.stdout + r.stderr);
      assert.match(r.stderr, /BUNDLE CHECK FAILED/);
    });
  }
});

describe('bundle-grep on the real package', { skip: process.env.SAM_PACKAGE ? false : 'set SAM_PACKAGE=<path to the .zip or .crx> to run' }, () => {
  it('passes, exactly as in the release', () => {
    const files = readZip(stripCrx(readFileSync(process.env.SAM_PACKAGE)).zip);
    const dir = join(work, 'real');
    for (const [name, data] of files) {
      if (name.startsWith('_metadata/')) continue;
      const p = join(dir, ...name.split('/'));
      mkdirSync(dirname(p), { recursive: true });
      writeFileSync(p, data);
    }
    const r = scan(dir);
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.match(r.stdout, /allowed {2}gmail-reader\.js {2}fetch x1/);
  });
});
