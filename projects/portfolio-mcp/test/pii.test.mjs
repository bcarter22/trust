// SPDX-License-Identifier: MIT
// The PII check: each kind of leak is caught in a fixture, the denylist works, and the matched text is never printed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { scanProfile, parseDenylist } from '../src/pii.mjs';
import { profile, ROOT } from './helpers.mjs';

/** the example profile with one field changed */
const leak = (mutate) => { const p = profile(); mutate(p); return p; };
const rules = (p, opts) => scanProfile(p, opts).map((h) => `${h.field}:${h.rule}`);

test('the example profile is clean', () => {
  assert.deepEqual(scanProfile(profile()), []);
});

const CASES = [
  ['phone (US style)', (p) => { p.summary += ' Call me on (555) 010-0199.'; }, 'summary:phone'],
  ['phone (international)', (p) => { p.experience[0].summary = 'Reach me at +44 20 7946 0958 any weekday.'; }, 'experience[0].summary:phone'],
  ['phone (dotted)', (p) => { p.availability.note = 'Text 555.010.0142 to book.'; }, 'availability.note:phone'],
  ['street address', (p) => { p.location = '42 Sample Street, Springfield'; }, 'location:street-address'],
  ['street address (abbreviated, with unit)', (p) => { p.summary = 'Studio at 7 Example Ave, Suite 210.'; }, 'summary:street-address'],
  ['PO box', (p) => { p.location = 'PO Box 123'; }, 'location:street-address'],
  ['ZIP+4', (p) => { p.location = 'Springfield 12345-6789'; }, 'location:postal-code'],
  ['state + ZIP', (p) => { p.location = 'Springfield, NJ 08540'; }, 'location:postal-code'],
  ['UK postcode', (p) => { p.location = 'London SW1A 1AA'; }, 'location:postal-code'],
  ['salary words', (p) => { p.availability.note = 'Looking for a salary around the market median.'; }, 'availability.note:salary'],
  ['day rate', (p) => { p.availability.note = 'My day rate is on request.'; }, 'availability.note:salary'],
  ['money amount', (p) => { p.availability.note = 'Projects from €4,000.'; }, 'availability.note:salary'],
  ['per-hour figure', (p) => { p.availability.note = 'Usually 95/hr for audits.'; }, 'availability.note:salary'],
  ['a salary field', (p) => { p.availability.salary = 'ask'; }, 'availability.salary:salary'],
  ['extra email', (p) => { p.summary += ' Personal: alex.private@example.net'; }, 'summary:extra-email'],
  ['extra email in a link label', (p) => { p.links.push({ label: 'alex@example.org', url: 'https://example.org/' }); }, 'links[2].label:extra-email'],
];
for (const [name, mutate, expected] of CASES) {
  test(`catches ${name}`, () => {
    assert.ok(rules(leak(mutate)).includes(expected), `${expected} in ${JSON.stringify(rules(leak(mutate)))}`);
  });
}

test('does not flag years, date ranges, counts, version numbers or the contact address', () => {
  const p = leak((x) => {
    x.summary = 'Since 2016 I have shipped work used by 1,200,000 people; v2.14.3 of the linter ran 2019-2023, and 2021-04 was busy.';
    x.experience[0].summary = 'Grew a design system from 12 to 340 components between 2018 and 2022.';
  });
  assert.deepEqual(scanProfile(p), []);
});

test('the denylist matches whole words, case-insensitively, and ignores comments and blanks', () => {
  const p = leak((x) => { x.experience[1].company = 'Initech Holdings'; x.summary += ' Also: secretproject.'; });
  const deny = parseDenylist('# private names\n\ninitech\nsecret\n');
  assert.deepEqual(deny, ['initech', 'secret']);
  const hits = rules(p, { denylist: deny });
  assert.ok(hits.includes('experience[1].company:denylist'));
  assert.ok(!hits.includes('summary:denylist'), '"secret" does not match inside "secretproject"');
});

test('the CLI fails on leaks, honours --denylist and prints field names only, never the matched text', () => {
  const dir = mkdtempSync(join(tmpdir(), 'pmcp-pii-'));
  try {
    const TERMS = { phone: '(555) 010-0199', street: '42 Sample Street', zip: 'NJ 08540', pay: '$120k', mail: 'alex.private@example.net', deny: 'Initech' };
    const p = leak((x) => {
      x.summary = `Call ${TERMS.phone}.`; x.location = `${TERMS.street}, ${TERMS.zip}`;
      x.availability.note = `Salary ${TERMS.pay}.`; x.links[0].label = TERMS.mail; x.experience[1].company = TERMS.deny;
    });
    writeFileSync(join(dir, 'profile.json'), JSON.stringify(p));
    writeFileSync(join(dir, 'deny.txt'), 'initech\n');
    const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^GIT_/i.test(k)));
    const run = (...args) => spawnSync(process.execPath, [join(ROOT, 'bin', 'pii-check.mjs'), ...args], { encoding: 'utf8', env });

    const r = run(join(dir, 'profile.json'), '--denylist', join(dir, 'deny.txt'));
    const out = r.stdout + r.stderr;
    assert.equal(r.status, 1, out);
    for (const line of ['summary: looks like a phone number', 'location: looks like a street address', 'location: looks like a ZIP or postal code',
      'availability.note: mentions salary', 'links[0].label: has an email address other than contact.email', 'experience[1].company: contains a term from your denylist']) {
      assert.ok(out.includes(line), `${line}\n${out}`);
    }
    assert.match(out, /1 denylist term\(s\) checked/);
    for (const t of [...Object.values(TERMS), 'initech', '0199', '08540', 'private@']) assert.ok(!out.toLowerCase().includes(t.toLowerCase()), `the output never contains "${t}"`);

    assert.equal(run(join(ROOT, 'example', 'profile.json')).status, 0);
    assert.equal(run().status, 2);
    assert.equal(run(join(dir, 'profile.json'), '--denylist', join(dir, 'missing.txt')).status, 2);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
