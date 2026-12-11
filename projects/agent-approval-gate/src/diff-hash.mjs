// SPDX-License-Identifier: MIT
// A content hash for a unified diff (as git diff prints it).
//
// Normalisation, and nothing else:
//   1. CRLF and lone CR become LF, so a diff that went through Windows or a JSON round trip hashes
//      the same.
//   2. The diff is split into file sections (each starts with a "diff --git " line) and the
//      sections are sorted by path, so the order git happened to print them in does not matter.
//      Text before the first section (rare) stays first.
//   3. Every section ends with exactly the newline git always prints.
// Then SHA-256 over the UTF-8 bytes, as lowercase hex. Any change to a line's content, a path, a
// mode or a blob id changes the hash.

import { createHash } from 'node:crypto';

/** Line endings normalised to LF. */
export function normalizeEol(text) {
  return String(text).replace(/\r\n?/g, '\n');
}

/** The path a section is sorted by: its b/ path, then its a/ path. */
function sectionKey(section) {
  const first = section.slice(0, section.indexOf('\n') === -1 ? undefined : section.indexOf('\n'));
  const m = /^diff --git (?:"?a\/(.*?)"?) (?:"?b\/(.*?)"?)$/.exec(first);
  return m ? `${m[2]}\u0000${m[1]}` : first;
}

/** Split normalised diff text into [preamble, ...fileSections]. */
export function splitSections(text) {
  const lines = normalizeEol(text).split('\n');
  const out = [[]];
  for (const line of lines) {
    if (line.startsWith('diff --git ')) out.push([]);
    out[out.length - 1].push(line);
  }
  return out.map((ls) => ls.join('\n'));
}

/** The canonical text that diffHash hashes. */
export function canonicalDiff(diffText) {
  const [pre, ...sections] = splitSections(diffText);
  const tidy = (s) => (s === '' ? '' : s.replace(/\n*$/, '\n'));
  const sorted = sections
    .map((s) => ({ key: sectionKey(s), s: tidy(s) }))
    .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : a.s < b.s ? -1 : a.s > b.s ? 1 : 0));
  return tidy(pre) + sorted.map((x) => x.s).join('');
}

/** SHA-256 (hex) of the canonical diff. */
export function diffHash(diffText) {
  return createHash('sha256').update(canonicalDiff(diffText), 'utf8').digest('hex');
}
