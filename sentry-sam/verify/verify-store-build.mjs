#!/usr/bin/env node
// SPDX-License-Identifier: FSL-1.1-MIT
//
// Check an official Sentry Sam package against the source published in this folder.
//
//   node verify/verify-store-build.mjs <package.crx | package.zip | unpacked extension folder>
//
// Works on the .crx the Chrome Web Store serves (a zip with a "Cr24" header in front, which is
// stripped here), on a plain .zip, or on the folder Chrome unpacks an installed extension into. Node 20 or later, no dependencies, nothing is written to disk
// and nothing is fetched: the package is read into memory and checked.
//
//   (a) manifest.json: permissions, host_permissions and content_scripts (and every other key,
//       except the few the store adds) exactly equal manifest/<version>/manifest.json, the version
//       being read from the package;
//   (b) the Gmail content script is byte-for-byte the release's (SHA-256 in releases.md) and holds
//       the read-only guard: the path-allowlist regex and the one redirect host, taken from
//       guard/src/readonly-get.ts;
//   (c) static scan of the code: no network call other than ONE fetch, in the content script, with
//       method GET and no body; no other method anywhere; no URL other than mail.google.com,
//       mail-attachment.googleusercontent.com, the extension's own chrome-extension:// pages and a
//       fixed list of XML namespace names (identifiers, never requested);
//   (d) none of the private-test-log markers (guard/scripts/check-no-beta.mjs) in any file or name;
//   (e) every other file is byte-for-byte the released one (SHA-256 list in releases.md), and no
//       file was added or removed. (The store's own _metadata/ folder is skipped by every check.)
//
// Exit code 0 = every check passed, 1 = something failed (or the file could not be read).
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { inflateRawSync } from 'node:zlib';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** Keys the store (or Chrome) may add to manifest.json; ignored in (a) and listed in the output. */
export const STORE_ADDED_KEYS = ['update_url', 'key', 'differential_fingerprint'];
/** The update address the Chrome Web Store writes into update_url. */
export const STORE_UPDATE_URL = 'https://clients2.google.com/service/update2/crx';
/** The hosts Sam may talk to. */
export const ALLOWED_HTTPS_HOSTS = ['mail.google.com', 'mail-attachment.googleusercontent.com'];
/**
 * Plain links on Sam's own pages (from 0.9.1: "What Sam shows you" -> www.sentrysam.com/guide; the paid
 * build's "Buy a key"). An <a> the person clicks opens a normal tab; Sam never requests them. Allowed in
 * Sam's own pages only, never in the content script, and every network channel is still checked above.
 */
export const LINK_ONLY_HTTPS_HOSTS = ['www.sentrysam.com'];
/** XML namespace names: identifiers that look like URLs, used by DOM/SVG code, never requested. */
export const NAMESPACE_URIS = [
  'http://www.w3.org/2000/svg',
  'http://www.w3.org/1999/xhtml',
  'http://www.w3.org/1998/Math/MathML',
  'http://www.w3.org/1999/xlink',
  'http://www.w3.org/XML/1998/namespace',
  'http://www.w3.org/2000/xmlns/',
];
/** Network channels. Only `fetch` may appear, once, in the content script. */
export const NETWORK_SINKS = {
  fetch: /\bfetch\s*\(/g,
  XMLHttpRequest: /XMLHttpRequest/g,
  WebSocket: /\bWebSocket\b/g,
  EventSource: /\bEventSource\b/g,
  WebTransport: /\bWebTransport\b/g,
  RTCPeerConnection: /RTCPeerConnection/g,
  sendBeacon: /sendBeacon/g,
  importScripts: /importScripts/g,
  connectNative: /connectNative|sendNativeMessage/g,
  setUninstallURL: /setUninstallURL/g,
  'remote-import': /import\s*\(\s*["'`]https?:/g,
};
const NON_GET = '(?:POST|PUT|PATCH|DELETE|CONNECT|OPTIONS|TRACE|HEAD)';
const NON_GET_PATTERNS = [
  new RegExp(`\\bmethod\\s*:\\s*(["'\`])${NON_GET}\\1`, 'gi'),
  new RegExp(`\\.open\\s*\\(\\s*(["'\`])${NON_GET}\\1`, 'gi'),
  /<form\b[^>]*\bmethod\s*=\s*["']?post/gi,
];
const CODE_FILE = /\.(?:js|mjs|cjs|html?)$/i;
const URL_FILE = /\.(?:js|mjs|cjs|html?|css|json|svg|xml)$/i;
export const LIMITS = { entries: 5000, entryBytes: 64 * 1024 * 1024, totalBytes: 256 * 1024 * 1024 };

// ------------------------------------------------------------------ package reading

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
export function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
export const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');

/** A .crx is a zip with a header in front. Returns { zip, format }. */
export function stripCrx(buf) {
  if (buf.length >= 4 && buf.toString('latin1', 0, 4) === 'Cr24') {
    const version = buf.readUInt32LE(4);
    let start;
    if (version === 3) start = 12 + buf.readUInt32LE(8);
    else if (version === 2) start = 16 + buf.readUInt32LE(8) + buf.readUInt32LE(12);
    else throw new Error(`unknown CRX version ${version}`);
    if (start >= buf.length || buf.readUInt32LE(start) !== 0x04034b50) throw new Error('CRX header does not end at a zip');
    return { zip: buf.subarray(start), format: `crx${version}` };
  }
  if (buf.length >= 4 && buf.readUInt32LE(0) === 0x04034b50) return { zip: buf, format: 'zip' };
  throw new Error('not a .crx or .zip file');
}

/** Read every file of a zip into memory: Map(name -> Buffer). Strict: refuses anything odd. */
export function readZip(zip) {
  let eocd = -1;
  for (let i = zip.length - 22; i >= Math.max(0, zip.length - 65557); i--) {
    if (zip.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error('zip end record not found');
  const count = zip.readUInt16LE(eocd + 10);
  const cdOffset = zip.readUInt32LE(eocd + 16);
  if (count === 0xffff || cdOffset === 0xffffffff) throw new Error('zip64 is not supported');
  if (count > LIMITS.entries) throw new Error('too many files in the package');
  const files = new Map();
  let total = 0;
  let p = cdOffset;
  for (let n = 0; n < count; n++) {
    if (zip.readUInt32LE(p) !== 0x02014b50) throw new Error('bad zip central directory');
    const flags = zip.readUInt16LE(p + 8);
    const method = zip.readUInt16LE(p + 10);
    const crc = zip.readUInt32LE(p + 16);
    const csize = zip.readUInt32LE(p + 20);
    const usize = zip.readUInt32LE(p + 24);
    const nlen = zip.readUInt16LE(p + 28);
    const xlen = zip.readUInt16LE(p + 30);
    const clen = zip.readUInt16LE(p + 32);
    const local = zip.readUInt32LE(p + 42);
    const name = zip.subarray(p + 46, p + 46 + nlen).toString('utf8');
    p += 46 + nlen + xlen + clen;
    if (flags & 1) throw new Error(`${name}: encrypted entry`);
    if (name.endsWith('/')) continue;
    if (name.startsWith('/') || name.includes('\\') || name.split('/').includes('..')) throw new Error(`${name}: unsafe file name`);
    if (files.has(name)) throw new Error(`${name}: appears twice in the package`);
    if (usize > LIMITS.entryBytes || (total += usize) > LIMITS.totalBytes) throw new Error('package too large');
    if (zip.readUInt32LE(local) !== 0x04034b50) throw new Error(`${name}: bad local header`);
    const lnlen = zip.readUInt16LE(local + 26);
    const lxlen = zip.readUInt16LE(local + 28);
    if (zip.subarray(local + 30, local + 30 + lnlen).toString('utf8') !== name) throw new Error(`${name}: local and central names differ`);
    const start = local + 30 + lnlen + lxlen;
    const data = zip.subarray(start, start + csize);
    let out;
    if (method === 0) out = Buffer.from(data);
    else if (method === 8) out = inflateRawSync(data, { maxOutputLength: LIMITS.entryBytes });
    else throw new Error(`${name}: compression method ${method} not supported`);
    if (out.length !== usize) throw new Error(`${name}: wrong size`);
    if (crc32(out) !== crc) throw new Error(`${name}: CRC mismatch`);
    files.set(name, out);
  }
  return files;
}

// ------------------------------------------------------------------ what to expect

/** Hashes from releases.md: rows like | 0.9.0 | `gmail-reader.js` | `<sha-256>` | */
export function parseReleases(md) {
  const out = new Map();
  for (const m of md.matchAll(/^\|\s*(\d+\.\d+\.\d+)\s*\|\s*`([^`]+)`\s*\|\s*`([0-9a-f]{64})`\s*\|/gm)) {
    if (!out.has(m[1])) out.set(m[1], new Map());
    out.get(m[1]).set(m[2], m[3]);
  }
  return out;
}

/** The guard's fingerprints, read from the published source (guard/src/readonly-get.ts). */
export function guardFingerprints(src) {
  const host = /export const REDIRECT_HOST = '([^']+)';/.exec(src)?.[1];
  const origin = /export const GMAIL_ORIGIN = '([^']+)';/.exec(src)?.[1];
  const regex = /PATH_ALLOWLIST: readonly RegExp\[\] = \[\s*(\/\^[^\n]*\$\/),?\s*\];/.exec(src)?.[1];
  if (!host || !origin || !regex) throw new Error('guard/src/readonly-get.ts: could not find REDIRECT_HOST, GMAIL_ORIGIN or PATH_ALLOWLIST');
  return { host, origin, regex };
}

export async function loadExpectations(root = ROOT) {
  const { BETA_MARKERS } = await import(pathToFileURL(join(root, 'guard', 'scripts', 'check-no-beta.mjs')).href);
  return {
    root,
    releases: parseReleases(readFileSync(join(root, 'releases.md'), 'utf8')),
    guard: guardFingerprints(readFileSync(join(root, 'guard', 'src', 'readonly-get.ts'), 'utf8')),
    betaMarkers: BETA_MARKERS,
    manifestFor: (version) => {
      if (!/^\d+\.\d+\.\d+$/.test(version)) return null;
      const p = join(root, 'manifest', version, 'manifest.json');
      return existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : null;
    },
  };
}

// ------------------------------------------------------------------ the checks

const canon = (v) => JSON.stringify(v, (_k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, x[k]])) : x));

/** From an index just after "fetch(", the text of the call's arguments (bracket- and string-aware). */
export function callArguments(src, from) {
  let depth = 1;
  for (let i = from; i < src.length && i < from + 4000; i++) {
    const ch = src[i];
    if (ch === '"' || ch === "'" || ch === '`') {
      for (i++; i < src.length && src[i] !== ch; i++) if (src[i] === '\\') i++;
      continue;
    }
    if (ch === '(' || ch === '{' || ch === '[') depth++;
    else if (ch === ')' || ch === '}' || ch === ']') {
      depth--;
      if (depth === 0) return src.slice(from, i);
    }
  }
  return null;
}

/**
 * Check a package already read into memory. files: Map(name -> Buffer).
 * opts.readerSha256 overrides the content-script hash from releases.md (self-test fixtures only).
 * Returns { version, checks: [{ id, title, ok, details: string[] }] }.
 */
export function verifyPackage(files, exp, opts = {}) {
  const checks = [];
  const add = (id, title, details) => checks.push({ id, title, ok: details.length === 0, details });
  const scanned = [...files.keys()].filter((n) => !n.startsWith('_metadata/')).sort();

  // (a) manifest
  let manifest = null;
  const a = [];
  try {
    manifest = JSON.parse(files.get('manifest.json')?.toString('utf8') ?? 'null');
  } catch {
    manifest = null;
  }
  const version = typeof manifest?.version === 'string' ? manifest.version : '?';
  const ref = manifest ? exp.manifestFor(version) : null;
  if (!manifest) a.push('manifest.json missing or not JSON');
  else if (!ref) a.push(`no published manifest for version ${version} (manifest/${version}/manifest.json)`);
  else {
    for (const k of ['permissions', 'host_permissions', 'content_scripts']) {
      if (canon(manifest[k]) !== canon(ref[k])) a.push(`${k} differs: package ${canon(manifest[k])} vs published ${canon(ref[k])}`);
    }
    const keys = new Set([...Object.keys(manifest), ...Object.keys(ref)]);
    for (const k of [...keys].sort()) {
      if (['permissions', 'host_permissions', 'content_scripts'].includes(k) || STORE_ADDED_KEYS.includes(k)) continue;
      if (canon(manifest[k]) !== canon(ref[k])) a.push(`${k} differs: package ${canon(manifest[k])} vs published ${canon(ref[k])}`);
    }
    if (manifest.update_url !== undefined && manifest.update_url !== STORE_UPDATE_URL) a.push(`update_url is not the Chrome Web Store's: ${manifest.update_url}`);
  }
  add('a', `manifest matches manifest/${version}/manifest.json (permissions, host_permissions, content_scripts, all other keys; ignored: ${STORE_ADDED_KEYS.join(', ')})`, a);

  // (b) the content script holds the guard and is the released file
  const b = [];
  const contentScripts = (manifest?.content_scripts ?? []).flatMap((c) => c.js ?? []);
  if (contentScripts.length !== 1) b.push(`expected exactly one content script, found ${contentScripts.length}`);
  for (const cs of contentScripts) {
    const buf = files.get(cs);
    if (!buf) {
      b.push(`${cs}: listed in the manifest but not in the package`);
      continue;
    }
    const want = opts.readerSha256 ?? exp.releases.get(version)?.get(cs);
    const got = sha256(buf);
    if (!want) b.push(`${cs}: releases.md has no SHA-256 for version ${version}`);
    else if (got !== want) b.push(`${cs}: SHA-256 ${got} is not the released ${want}`);
    const text = buf.toString('utf8');
    if (!text.includes(exp.guard.regex)) b.push(`${cs}: the guard's path-allowlist regex is missing (${exp.guard.regex})`);
    if (!text.includes(exp.guard.host)) b.push(`${cs}: the guard's redirect host "${exp.guard.host}" is missing`);
    if (!text.includes(exp.guard.origin)) b.push(`${cs}: the guard's origin "${exp.guard.origin}" is missing`);
  }
  add('b', 'content script is the released file and holds the read-only guard (allowlist regex, redirect host)', b);

  // (c) network scan
  const c = [];
  let fetchCalls = 0;
  for (const name of scanned) {
    const text = files.get(name).toString('latin1');
    const isContent = contentScripts.includes(name);
    if (CODE_FILE.test(name)) {
      for (const [sink, re] of Object.entries(NETWORK_SINKS)) {
        const hits = [...text.matchAll(re)];
        if (hits.length === 0) continue;
        if (sink === 'fetch' && isContent) {
          fetchCalls += hits.length;
          for (const h of hits) {
            const args = callArguments(text, h.index + h[0].length);
            if (args === null) c.push(`${name}: a fetch call that could not be read`);
            else {
              if (!/\bmethod\s*:\s*(["'`])GET\1/.test(args)) c.push(`${name}: fetch without method GET`);
              if ((args.match(/\bmethod\s*:/g) ?? []).length !== 1) c.push(`${name}: fetch with more than one method`);
              if (/\bbody\s*:/.test(args)) c.push(`${name}: fetch with a body`);
            }
          }
        } else {
          c.push(`${name}: ${sink} x${hits.length} (not allowed here)`);
        }
      }
      for (const re of NON_GET_PATTERNS) for (const m of text.matchAll(re)) c.push(`${name}: non-GET method "${m[0].slice(0, 40)}"`);
    }
    const isContentFile = contentScripts.includes(name);
    if (URL_FILE.test(name)) {
      for (const m of text.matchAll(/\b([a-zA-Z][a-zA-Z0-9+.-]*):\/\/([^\s"'`<>()\\,;]*)/g)) {
        const [whole, scheme, rest] = m;
        const s = scheme.toLowerCase();
        const host = rest.split(/[/?#]/)[0];
        if (s === 'chrome-extension') continue;
        if (NAMESPACE_URIS.includes(whole)) continue;
        if ((s === 'http' || s === 'https') && (host === '' || host.startsWith('${'))) continue; // a scheme prefix with no host
        if (name === 'manifest.json' && whole === STORE_UPDATE_URL && manifest?.update_url === STORE_UPDATE_URL) continue;
        if (s === 'https' && ALLOWED_HTTPS_HOSTS.includes(host.toLowerCase()) && host === host.toLowerCase()) continue;
        if (s === 'https' && !isContentFile && LINK_ONLY_HTTPS_HOSTS.includes(host)) continue;
        c.push(`${name}: URL not allowed: ${whole.slice(0, 100)}`);
      }
    }
  }
  if (fetchCalls !== 1) c.push(`expected exactly one fetch call (in the content script), found ${fetchCalls}`);
  add('c', 'network: one GET-only fetch in the content script, no other channel or method, no other host', c);

  // (d) beta markers
  const d = [];
  const needles = exp.betaMarkers.map((mk) => [mk, mk.toLowerCase()]);
  for (const name of scanned) {
    const hay = [['content', files.get(name).toString('latin1').toLowerCase()], ['file name', name.toLowerCase()]];
    for (const [where, text] of hay) for (const [mk, needle] of needles) if (text.includes(needle)) d.push(`${name}: private-test-log marker "${mk}" (${where})`);
  }
  add('d', `no private-test-log markers (${exp.betaMarkers.length} markers, every file and file name)`, d);

  // (e) every file is the released file, and nothing was added or removed
  const e = [];
  const listed = opts.fileHashes ?? exp.releases.get(version);
  if (!listed) e.push(`releases.md has no file list for version ${version}`);
  else {
    const expected = new Map([...listed].filter(([n]) => !n.endsWith('.zip') && n !== 'manifest.json'));
    for (const name of scanned) {
      if (name === 'manifest.json') continue;
      const want = expected.get(name);
      if (!want) e.push(`${name}: not a file of release ${version}`);
      else if (sha256(files.get(name)) !== want) e.push(`${name}: SHA-256 differs from release ${version}`);
    }
    for (const name of expected.keys()) if (!files.has(name)) e.push(`${name}: missing from the package`);
  }
  add('e', `every file (except manifest.json, checked in (a)) has the SHA-256 listed in releases.md for ${version}; none added or missing`, e);

  return { version, checks, scannedFiles: scanned.length };
}

/** Read an unpacked extension folder (for example the one Chrome keeps in its profile): Map(name -> Buffer). */
export function readFolder(dir) {
  const files = new Map();
  let total = 0;
  const walk = (abs, rel) => {
    for (const ent of readdirSync(abs, { withFileTypes: true })) {
      const name = rel ? `${rel}/${ent.name}` : ent.name;
      if (ent.isSymbolicLink()) throw new Error(`${name}: symbolic link in the extension folder`);
      if (ent.isDirectory()) walk(join(abs, ent.name), name);
      else if (ent.isFile()) {
        if (files.size >= LIMITS.entries) throw new Error('too many files in the folder');
        const buf = readFileSync(join(abs, ent.name));
        if (buf.length > LIMITS.entryBytes || (total += buf.length) > LIMITS.totalBytes) throw new Error('folder too large');
        files.set(name, buf);
      }
    }
  };
  walk(dir, '');
  return files;
}

/** Read and check one package (.crx, .zip or an unpacked folder). Returns the verifyPackage result plus { format, sha256 }. */
export async function verifyFile(path, opts = {}) {
  const exp = opts.expectations ?? (await loadExpectations());
  if (statSync(path).isDirectory()) {
    const files = readFolder(path);
    return { ...verifyPackage(files, exp, opts), format: 'folder', sha256: null, zipSha256: null, files: files.size };
  }
  const buf = readFileSync(path);
  const { zip, format } = stripCrx(buf);
  const files = readZip(zip);
  return { ...verifyPackage(files, exp, opts), format, sha256: sha256(buf), zipSha256: sha256(zip), files: files.size };
}

export function report(path, r, exp) {
  const lines = [`verify-store-build: ${path}`, `  format ${r.format}, ${r.files} files, version ${r.version}`];
  const knownZip = r.sha256 ? [...(exp.releases.get(r.version) ?? new Map()).entries()].find(([, h]) => h === r.sha256 || h === r.zipSha256) : null;
  if (knownZip) lines.push(`  this file is the published package ${knownZip[0]} (SHA-256 matches releases.md)`);
  else lines.push('  (a store .crx or an installed folder is repacked, so the package as a whole is not expected to match releases.md; the checks below do not depend on it)');
  for (const ch of r.checks) {
    lines.push(`  ${ch.ok ? 'PASS' : 'FAIL'} (${ch.id}) ${ch.title}`);
    for (const d of ch.details.slice(0, 20)) lines.push(`         ${d}`);
    if (ch.details.length > 20) lines.push(`         ... ${ch.details.length - 20} more`);
  }
  const ok = r.checks.every((ch) => ch.ok);
  lines.push(ok ? 'RESULT: PASS' : 'RESULT: FAIL');
  return { lines, ok };
}

const isMain = process.argv[1] !== undefined && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (isMain) {
  const path = process.argv[2];
  if (!path || path.startsWith('-')) {
    console.error('usage: node verify/verify-store-build.mjs <package.crx | package.zip | unpacked extension folder>');
    process.exitCode = 1;
  } else {
    try {
      const exp = await loadExpectations();
      const r = await verifyFile(path, { expectations: exp });
      const { lines, ok } = report(path, r, exp);
      for (const l of lines) console.log(l);
      process.exitCode = ok ? 0 : 1;
    } catch (err) {
      console.error(`verify-store-build: FAIL: ${err instanceof Error ? err.message : String(err)}`);
      process.exitCode = 1;
    }
  }
}
