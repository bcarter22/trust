#!/usr/bin/env node
// SPDX-License-Identifier: MIT
// Check a profile for personal data before you publish it.
//
//   node bin/pii-check.mjs <profile.json> [--denylist <file>]
//
// Fails (exit 1) on a phone number, street address, postal code, salary or rate, any email address
// other than contact.email, or a term from your denylist. Prints the FIELD and the RULE only: never
// the text that matched, so it's safe in CI logs. Exit 2 means the command itself was wrong.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseDenylist, scanProfile } from '../src/pii.mjs';

const RULES = {
  phone: 'looks like a phone number',
  'street-address': 'looks like a street address',
  'postal-code': 'looks like a ZIP or postal code',
  salary: 'mentions salary, rates or a money amount',
  'extra-email': 'has an email address other than contact.email',
  denylist: 'contains a term from your denylist',
};

/**
 * @param {string[]} argv
 * @param {{ log?: (s: string) => void }} [io]
 * @returns {number} exit code
 */
export function main(argv, { log = console.log } = {}) {
  let file = null; let denyFile = null;
  for (let k = 0; k < argv.length; k++) {
    if (argv[k] === '--denylist') denyFile = argv[++k];
    else if (argv[k] === '-h' || argv[k] === '--help') { log('usage: pii-check <profile.json> [--denylist <file>]'); return 0; }
    else if (!file) file = argv[k];
    else { log(`pii-check: unexpected argument ${argv[k]}`); return 2; }
  }
  if (!file || (denyFile === undefined)) { log('usage: pii-check <profile.json> [--denylist <file>]'); return 2; }
  let profile; let denylist = [];
  try { profile = JSON.parse(readFileSync(resolve(file), 'utf8')); } catch (e) { log(`pii-check: can't read ${file} as JSON`); return 2; }
  if (denyFile) {
    try { denylist = parseDenylist(readFileSync(resolve(denyFile), 'utf8')); } catch { log(`pii-check: can't read the denylist file`); return 2; }
  }
  const hits = scanProfile(profile, { denylist });
  for (const h of hits) log(`  ${h.field}: ${RULES[h.rule]}`);
  log(hits.length
    ? `pii-check: FAIL, ${hits.length} finding(s)${denyFile ? `, ${denylist.length} denylist term(s) checked` : ''}`
    : `pii-check: clean${denyFile ? ` (${denylist.length} denylist term(s) checked)` : ''}`);
  return hits.length ? 1 : 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv.slice(2));
