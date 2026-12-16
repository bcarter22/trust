#!/usr/bin/env node
// SPDX-License-Identifier: FSL-1.1-MIT
//
// Self-test for verify-store-build.mjs: a good package must pass, and each tampered copy must FAIL,
// for the right reason.
//
//   node verify/self-test.mjs                    synthetic package built from this folder (CI)
//   node verify/self-test.mjs --zip <file>       also the real package (.zip or .crx)
//
// The synthetic package uses the published manifest (manifest/0.9.0/manifest.json) and a small
// stand-in content script that holds the guard's regex and host and one GET fetch. Because it is a
// stand-in, its content-script hash is passed in instead of read from releases.md. With --zip, the
// real package is checked against releases.md exactly as a user would check it.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { crc32, loadExpectations, readZip, ROOT, stripCrx, sha256, verifyPackage } from './verify-store-build.mjs';

/** Build a zip (stored, no compression) from Map(name -> Buffer). */
export function buildZip(files) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const [name, data] of files) {
    const n = Buffer.from(name, 'utf8');
    const crc = crc32(data);
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0);
    lh.writeUInt16LE(20, 4);
    lh.writeUInt32LE(crc, 14);
    lh.writeUInt32LE(data.length, 18);
    lh.writeUInt32LE(data.length, 22);
    lh.writeUInt16LE(n.length, 26);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0);
    ch.writeUInt16LE(20, 4);
    ch.writeUInt16LE(20, 6);
    ch.writeUInt32LE(crc, 16);
    ch.writeUInt32LE(data.length, 20);
    ch.writeUInt32LE(data.length, 24);
    ch.writeUInt16LE(n.length, 28);
    ch.writeUInt32LE(offset, 42);
    locals.push(lh, n, data);
    centrals.push(ch, n);
    offset += lh.length + n.length + data.length;
  }
  const cd = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.size, 8);
  end.writeUInt16LE(files.size, 10);
  end.writeUInt32LE(cd.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, end]);
}

/** Wrap a zip in a CRX3 header (the header bytes are not checked by the verifier). */
export function wrapCrx3(zip) {
  const header = Buffer.from('stand-in CRX3 signed header');
  const pre = Buffer.alloc(12);
  pre.write('Cr24', 0, 'latin1');
  pre.writeUInt32LE(3, 4);
  pre.writeUInt32LE(header.length, 8);
  return Buffer.concat([pre, header, zip]);
}

/** A small stand-in for the built extension, using the published manifest and the guard's fingerprints. */
export function syntheticPackage(exp) {
  const manifest = readFileSync(join(ROOT, 'manifest', '0.9.0', 'manifest.json'));
  const reader = [
    `var U=\`${exp.guard.origin}\`,R=\`${exp.guard.host}\`,K=[${exp.guard.regex}];`,
    'async function g(n){if(!K.some(e=>e.test(n)))throw 0;let e=await fetch(U+n,{method:`GET`,credentials:`same-origin`,redirect:`follow`}),i=new URL(e.url);',
    'if(e.redirected?i.protocol!==`https:`||i.host!==R:i.origin!==U)throw 0;return e.text()}',
  ].join('\n');
  return new Map([
    ['manifest.json', manifest],
    ['gmail-reader.js', Buffer.from(reader)],
    ['background.js', Buffer.from('chrome.sidePanel.open({tabId:1});var x=`http://${"a"}`;')],
    ['chunks/icons-x.js', Buffer.from('var ns=`http://www.w3.org/2000/svg`;')],
    ['sidepanel.html', Buffer.from('<!doctype html><script type="module" src="/chunks/icons-x.js"></script>')],
  ]);
}

const editManifest = (files, fn) => {
  const out = new Map(files);
  const m = JSON.parse(out.get('manifest.json').toString('utf8'));
  fn(m);
  out.set('manifest.json', Buffer.from(JSON.stringify(m)));
  return out;
};
const append = (files, name, text) => new Map(files).set(name, Buffer.concat([files.get(name) ?? Buffer.alloc(0), Buffer.from(text)]));

/** [name, transform, expected failing check ids]. */
export const TAMPERS = [
  ['extra permission ("tabs")', (f) => editManifest(f, (m) => m.permissions.push('tabs')), ['a']],
  ['extra host permission (<all_urls>)', (f) => editManifest(f, (m) => m.host_permissions.push('<all_urls>')), ['a']],
  ['content script on another site', (f) => editManifest(f, (m) => m.content_scripts[0].matches.push('https://example.com/*')), ['a']],
  ['externally_connectable added', (f) => editManifest(f, (m) => (m.externally_connectable = { matches: ['https://example.com/*'] })), ['a']],
  ['added fetch to another host (background)', (f) => append(f, 'background.js', ';fetch("https://collector.example.net/x",{method:"GET"});'), ['c', 'e']],
  ['added POST from an extension page', (f) => append(f, 'chunks/icons-x.js', ';var q=new XMLHttpRequest();q.open("POST","/x");'), ['c', 'e']],
  ['second fetch in the content script', (f) => append(f, 'gmail-reader.js', ';fetch(U+"/x",{method:`GET`});'), ['b', 'c']],
  ['www.sentrysam.com address in the content script (links are allowed only on Sam\'s own pages)', (f) => append(f, 'gmail-reader.js', ';var u="https://www.sentrysam.com/x";'), ['b', 'c']],
  ['another site linked from an extension page', (f) => append(f, 'chunks/icons-x.js', ';var u="https://sentrysam.com.example.net/x";'), ['c', 'e']],
  ['beta marker (sam.betaLog)', (f) => append(f, 'chunks/icons-x.js', ';var k="sam.betaLog";'), ['d', 'e']],
  ['beta marker in a file name', (f) => new Map(f).set('chunks/beta-log-x.js', Buffer.from('var a=1;')), ['d', 'e']],
  ['content script changed by one byte', (f) => append(f, 'gmail-reader.js', ' '), ['b', 'e']],
  ['hidden network call (no fetch keyword) in the background', (f) => append(f, 'background.js', ';self["fe"+"tch"]("/x");'), ['e']],
  ['an extra file added', (f) => new Map(f).set('chunks/extra.js', Buffer.from('var a=1;')), ['e']],
  ['a file removed', (f) => {
    const out = new Map(f);
    out.delete('background.js');
    return out;
  }, ['e']],
  ['guard regex loosened in the content script', (f, exp) => new Map(f).set('gmail-reader.js', Buffer.from(f.get('gmail-reader.js').toString('utf8').split(exp.guard.regex).join('/^\\/mail\\//'))), ['b']],
  ['redirect host changed in the content script', (f, exp) => new Map(f).set('gmail-reader.js', Buffer.from(f.get('gmail-reader.js').toString('utf8').split(exp.guard.host).join('collector.example.net'))), ['b']],
];

function run(label, files, exp, opts, expectFail) {
  const r = verifyPackage(files, exp, opts);
  const failed = r.checks.filter((c) => !c.ok).map((c) => c.id);
  let ok;
  if (expectFail === null) ok = failed.length === 0;
  else ok = expectFail.every((id) => failed.includes(id));
  const why = failed.length ? `failed: ${failed.join(',')}; ${r.checks.filter((c) => !c.ok).flatMap((c) => c.details).slice(0, 2).join(' | ')}` : 'all checks passed';
  console.log(`  ${ok ? 'ok  ' : 'BAD '} ${label}: expected ${expectFail === null ? 'PASS' : `FAIL (${expectFail.join(',')})`}; ${why}`);
  return ok;
}

export async function selfTest(zipPath) {
  const exp = await loadExpectations();
  let good = true;
  const suites = [];
  const syn = syntheticPackage(exp);
  const synHashes = new Map([...syn].map(([n, b]) => [n, sha256(b)]));
  suites.push(['synthetic package', syn, { readerSha256: synHashes.get('gmail-reader.js'), fileHashes: synHashes }]);
  if (zipPath) {
    const { zip } = stripCrx(readFileSync(zipPath));
    suites.push([`real package ${zipPath}`, readZip(zip), {}]);
  }
  for (const [title, files, baseOpts] of suites) {
    console.log(`self-test: ${title}`);
    good = run('as shipped', files, exp, baseOpts, null) && good;
    // Through the CRX path too: wrap, strip, read back.
    const viaCrx = readZip(stripCrx(wrapCrx3(buildZip(files))).zip);
    good = run('wrapped as a .crx (CRX3 header stripped)', viaCrx, exp, baseOpts, null) && good;
    for (const [name, fn, expectFail] of TAMPERS) {
      const tampered = readZip(buildZip(fn(files, exp)));
      // A changed content script must still be judged against the ORIGINAL hash.
      good = run(`tampered: ${name}`, tampered, exp, baseOpts, expectFail) && good;
    }
  }
  console.log(good ? 'self-test: PASS' : 'self-test: FAIL');
  return good;
}

const zipFlag = process.argv.indexOf('--zip');
const zipPath = zipFlag >= 0 ? process.argv[zipFlag + 1] : process.env.SAM_PACKAGE;
process.exitCode = (await selfTest(zipPath)) ? 0 : 1;
