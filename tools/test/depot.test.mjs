// SPDX-License-Identifier: MIT
// Every test builds a small throwaway repo in a temp folder (not a git repo, so files are found
// by walking the folder).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import {
  check, countTestCases, esc, evidenceFor, generate, isTestFile, loadItems, loadMakers, rarityOf, readLicense,
  renderCard, replaceBlock, validateItem, validateMakers, wrap, write, MARK_END, MARK_START,
} from '../depot.mjs';

for (const k of Object.keys(process.env)) if (/^GIT_/i.test(k)) delete process.env[k];

const MIT = (who) => `MIT License\n\nCopyright (c) 2026 ${who}\n\nPermission is hereby granted...\n`;
const README = `# Test\n\n${MARK_START}\n${MARK_END}\n\n## After\n\nkept\n`;
const PROJECTS_README = `# Projects\n\n${MARK_START}\n${MARK_END}\n`;
const GATE_WF = 'name: verify\njobs:\n  gate:\n    steps:\n      - run: node tools/gate.mjs\n';

// Fixture makers: the two the footer credits, plus the fixtures' own maker.
const MAKERS_JSON = JSON.stringify([
  { name: 'Brandon Carter', url: 'https://brandoncarter.dev/', tagline: 'AI developer / engineer', rel: 'me author' },
  { name: 'UpStartWebs L.L.C.', url: 'https://upstartwebs.com/', tagline: 'Websites and AI tools for small businesses', rel: 'author' },
  { name: 'Test Maker', url: 'https://maker.example/', tagline: 'Makes test kits', rel: 'author' },
]);

/** A temp repo with one project "kit": code, tests, a gate workflow, no dependencies. */
function repo(over = {}) {
  const root = mkdtempSync(join(tmpdir(), 'depot-'));
  const files = {
    'README.md': README,
    'projects/README.md': PROJECTS_README,
    '.github/workflows/verify.yml': GATE_WF,
    'projects/kit/LICENSE': MIT('Test Maker'),
    'projects/kit/package.json': JSON.stringify({ name: 'kit', scripts: { test: 'node --test' } }),
    'projects/kit/bin/kit.mjs': 'export const kit = 1;\n',
    'projects/kit/test/kit.test.mjs': "test('one', () => {});\ntest('two', () => {});\n",
    'depot/makers.json': MAKERS_JSON,
    'depot/items/kit.json': JSON.stringify(item()),
    ...over,
  };
  for (const [rel, body] of Object.entries(files)) {
    if (body === null) continue;
    mkdirSync(dirname(join(root, rel)), { recursive: true });
    writeFileSync(join(root, rel), body);
  }
  return { root, cleanup: () => rmSync(root, { recursive: true, force: true }) };
}

function item(over = {}) {
  return {
    id: 'kit', name: 'Kit', path: 'projects/kit', type: 'tool', maker: 'Test Maker', licence: 'MIT',
    pitch: 'A small kit.', who: 'Testers', grab: true, ...over,
  };
}

const evOf = (r, it = item()) => evidenceFor(r.root, it);

// ---------------------------------------------------------------- rarity rules (pure)

const full = { code: true, tests: 3, ci: ['verify.yml'], pinned: true, claims: 1, flagship: true };

test('rarity: each tier, from the evidence', () => {
  assert.equal(rarityOf({ ...full, code: false, tests: 0 }), 'common');
  assert.equal(rarityOf({ ...full, ci: [], pinned: true, claims: 0, flagship: false }), 'uncommon');
  assert.equal(rarityOf({ ...full, claims: 0, flagship: false }), 'rare');
  assert.equal(rarityOf({ ...full, flagship: false }), 'epic');
  assert.equal(rarityOf(full), 'legendary');
});

test('rarity drops a tier when evidence is missing', () => {
  assert.equal(rarityOf({ ...full, claims: 0 }), 'rare', 'flagship without a claim stops at Rare');
  assert.equal(rarityOf({ ...full, ci: [] }), 'uncommon', 'no CI: claims and flagship do not help');
  assert.equal(rarityOf({ ...full, pinned: false }), 'uncommon', 'unpinned dependencies stop at Uncommon');
  assert.equal(rarityOf({ ...full, tests: 0 }), 'common', 'code without tests is Common');
  assert.equal(rarityOf({ ...full, code: false }), 'common', 'tests without code is Common');
});

// ---------------------------------------------------------------- evidence from a repo

test('evidence: code + tests + gate CI + no deps + a claim = Epic; flagship = Legendary', () => {
  const r = repo();
  try {
    const claims = [{ text: 'It works', test: 'projects/kit/test/kit.test.mjs' }];
    const ev = evOf(r, item({ claims }));
    assert.deepEqual([ev.code, ev.tests, ev.ci, ev.pinned, ev.claims], [true, 2, ['verify.yml'], true, 1]);
    assert.equal(rarityOf(ev), 'epic');
    assert.equal(rarityOf(evOf(r, item({ claims, flagship: true }))), 'legendary');
    assert.equal(rarityOf(evOf(r)), 'rare');
  } finally {
    r.cleanup();
  }
});

test('evidence: a range version, or deps without a lockfile, are not pinned', () => {
  const ranged = repo({ 'projects/kit/package.json': JSON.stringify({ scripts: { test: 'x' }, devDependencies: { a: '^1.2.3' } }), 'projects/kit/package-lock.json': '{}' });
  const noLock = repo({ 'projects/kit/package.json': JSON.stringify({ scripts: { test: 'x' }, dependencies: { a: '1.2.3' } }) });
  const ok = repo({ 'projects/kit/package.json': JSON.stringify({ scripts: { test: 'x' }, dependencies: { a: '1.2.3' } }), 'projects/kit/package-lock.json': '{}' });
  try {
    assert.equal(evOf(ranged).pinned, false);
    assert.equal(rarityOf(evOf(ranged)), 'uncommon');
    assert.equal(evOf(noLock).pinned, false);
    assert.equal(evOf(ok).pinned, true);
    assert.equal(rarityOf(evOf(ok)), 'rare');
  } finally {
    for (const r of [ranged, noLock, ok]) r.cleanup();
  }
});

test('evidence: not in any workflow = not covered by CI; a workflow naming the folder counts', () => {
  const none = repo({ '.github/workflows/verify.yml': 'name: other\n' });
  const named = repo({ '.github/workflows/verify.yml': 'name: other\n', '.github/workflows/kit.yml': 'defaults:\n  run:\n    working-directory: projects/kit\n' });
  const noScript = repo({ 'projects/kit/package.json': JSON.stringify({ name: 'kit' }) });
  try {
    assert.deepEqual(evOf(none).ci, []);
    assert.equal(rarityOf(evOf(none)), 'uncommon');
    assert.deepEqual(evOf(named).ci, ['kit.yml']);
    assert.deepEqual(evOf(noScript).ci, [], 'the gate runs npm test only when there is a test script');
  } finally {
    for (const r of [none, named, noScript]) r.cleanup();
  }
});

test('evidence: a guide with no code is Common', () => {
  const r = repo({ 'projects/kit/bin/kit.mjs': null, 'projects/kit/test/kit.test.mjs': null, 'projects/kit/package.json': null, 'projects/kit/GUIDE.md': '# Guide\n' });
  try {
    const ev = evOf(r, item({ type: 'guide' }));
    assert.equal(ev.code, false);
    assert.equal(rarityOf(ev), 'common');
  } finally {
    r.cleanup();
  }
});

test('test files and test-case counting', () => {
  assert.ok(isTestFile('test/a.test.mjs'));
  assert.ok(isTestFile('tests/unit/a.mjs'));
  assert.ok(isTestFile('src/a.spec.ts'));
  assert.ok(!isTestFile('templates/guardrails.spec.mjs'), 'templates are not tests');
  assert.ok(!isTestFile('test/fixtures/a.test.mjs'), 'fixtures are not tests');
  assert.ok(!isTestFile('test/notes.md'));
  assert.equal(countTestCases("test('a', f);\nit(\"b\", f);\ntest.skip(`c`, f);\nmytest('no');\nobj.test('no');\ntest(name);"), 3);
});

// ---------------------------------------------------------------- schema

test('schema: unknown fields, wrong types and bad values are rejected', () => {
  const r = repo();
  try {
    const v = (it, file = 'depot/items/kit.json') => validateItem(it, { root: r.root, file });
    assert.deepEqual(v(item()), []);
    assert.match(v(item({ rarity: 'legendary' })).join('\n'), /unknown field "rarity"/);
    assert.match(v(item({ grab: 'yes' })).join('\n'), /"grab" must be a boolean/);
    assert.match(v({ ...item(), pitch: undefined }).join('\n'), /"pitch" must be a string|missing field "pitch"/);
    const { who, ...noWho } = item();
    assert.match(v(noWho).join('\n'), /missing field "who"/);
    assert.match(v(item({ type: 'weapon' })).join('\n'), /"type" must be one of/);
    assert.match(v(item({ id: 'Kit!' })).join('\n'), /lowercase/);
    assert.match(v(item(), 'depot/items/other.json').join('\n'), /file name must be kit\.json/);
    assert.match(v(item({ path: 'projects/nope' })).join('\n'), /not a folder/);
    assert.match(v(item({ path: '../outside' })).join('\n'), /plain repo-relative folder/);
    assert.match(v(item({ maker: 'Someone Else' })).join('\n'), /licensor in projects\/kit\/LICENSE is Test Maker/);
    assert.match(v(item({ licence: 'FSL-1.1-MIT' })).join('\n'), /LICENSE says MIT/);
    assert.match(v(item({ flagship: 'yes' })).join('\n'), /"flagship" must be a boolean/);
    assert.match(v(item({ claims: [{ text: 'x', test: 'projects/kit/test/kit.test.mjs', extra: 1 }] })).join('\n'), /claims\[0\]: unknown field "extra"/);
    assert.match(v(item({ pitch: 'x'.repeat(200) })).join('\n'), /longer than 112/);
    assert.match(v([]).join('\n'), /not a JSON object/);
  } finally {
    r.cleanup();
  }
});

test('pairs_with: a list of other item ids; an unknown id fails the whole run', () => {
  const r = repo();
  try {
    const v = (it) => validateItem(it, { root: r.root, file: 'depot/items/kit.json' }).join('\n');
    assert.equal(v(item({ pairs_with: ['other-kit'] })), '');
    assert.match(v(item({ pairs_with: [] })), /non-empty list of item ids/);
    assert.match(v(item({ pairs_with: ['Bad Id'] })), /non-empty list of item ids/);
    assert.match(v(item({ pairs_with: ['a', 'a'] })), /names an item twice/);
    assert.match(v(item({ pairs_with: ['kit'] })), /cannot name the item itself/);
    assert.match(v(item({ pairs_with: 'other-kit' })), /"pairs_with" must be an array/);
    writeFileSync(join(r.root, 'depot/items/kit.json'), JSON.stringify(item({ pairs_with: ['ghost'] })));
    assert.match(loadItems(r.root).problems.join('\n'), /pairs_with names "ghost", which is not an item/);
  } finally {
    r.cleanup();
  }
});

test('a claim pointing at a missing test fails, and so does one outside the item or not a test', () => {
  const r = repo({ 'projects/kit/README.md': '# x\n' });
  try {
    const v = (claims) => validateItem(item({ claims }), { root: r.root }).join('\n');
    assert.match(v([{ text: 'x', test: 'projects/kit/test/gone.test.mjs' }]), /test file projects\/kit\/test\/gone\.test\.mjs does not exist/);
    assert.match(v([{ text: 'x', test: 'tools/test/other.test.mjs' }]), /is not inside projects\/kit\//);
    assert.match(v([{ text: 'x', test: 'projects/kit/README.md' }]), /is not a test file/);
    assert.equal(v([{ text: 'x', test: 'projects/kit/test/kit.test.mjs' }]), '');
    // and the whole run fails on it
    writeFileSync(join(r.root, 'depot/items/kit.json'), JSON.stringify(item({ claims: [{ text: 'x', test: 'projects/kit/test/gone.test.mjs' }] })));
    assert.match(check(r.root).join('\n'), /does not exist/);
  } finally {
    r.cleanup();
  }
});

test('every projects/* (and sentry-sam/) needs an item; an item needs its folder', () => {
  const r = repo({ 'projects/second/LICENSE': MIT('Test Maker'), 'sentry-sam/LICENSE': MIT('Test Maker') });
  try {
    const p = loadItems(r.root).problems.join('\n');
    assert.match(p, /projects\/second: no item file/);
    assert.match(p, /sentry-sam: no item file/);
  } finally {
    r.cleanup();
  }
});

test('readLicense finds the licence id and the maker', () => {
  assert.deepEqual(readLicense(MIT('A B L.L.C.')), { licence: 'MIT', maker: 'A B L.L.C.' });
  assert.deepEqual(readLicense('# Functional Source License, Version 1.1, MIT Future License\n\nFSL-1.1-MIT\n\nCopyright 2026 Co L.L.C.\n'), { licence: 'FSL-1.1-MIT', maker: 'Co L.L.C.' });
});

// ---------------------------------------------------------------- output

test('deterministic: the same repo always gives byte-identical output, whatever the file times', () => {
  const r = repo();
  try {
    const a = generate(r.root).files;
    utimesSync(join(r.root, 'projects/kit/bin/kit.mjs'), new Date(2001, 1, 1), new Date(2001, 1, 1));
    const b = generate(r.root).files;
    assert.deepEqual(a, b);
    assert.ok(Object.keys(a).includes('depot/cards/kit.svg'));
    for (const text of Object.values(a)) assert.doesNotMatch(text, /20\d\d-\d\d-\d\dT/, 'no timestamps');
  } finally {
    r.cleanup();
  }
});

test('CRLF and LF checkouts give the same size', () => {
  const lf = repo({ 'projects/kit/bin/kit.mjs': 'a\nb\nc\n' });
  const crlf = repo({ 'projects/kit/bin/kit.mjs': 'a\r\nb\r\nc\r\n' });
  try {
    assert.equal(evOf(lf).stats.bytes, evOf(crlf).stats.bytes);
  } finally {
    lf.cleanup();
    crlf.cleanup();
  }
});

test('escaping: a name with <script> renders inert in the card and the README', () => {
  const r = repo();
  try {
    const evil = item({ name: '<script>alert(1)</script>', pitch: 'Tom & "Jerry" <b>' });
    writeFileSync(join(r.root, 'depot/items/kit.json'), JSON.stringify(evil));
    const { files, problems } = generate(r.root);
    assert.deepEqual(problems, []);
    const card = files['depot/cards/kit.svg'];
    assert.doesNotMatch(card, /<script/i);
    assert.match(card, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
    assert.match(card, /Tom &amp; &quot;Jerry&quot; &lt;b&gt;/);
    assert.doesNotMatch(files['README.md'], /<script/i);
    assert.doesNotMatch(files['README.md'], /<b>/);
    assert.equal(esc(`<>&"'`), '&lt;&gt;&amp;&quot;&#39;');
  } finally {
    r.cleanup();
  }
});

test('the card is well-formed: one svg, a title and a desc, light and dark styles, no blur', () => {
  const r = repo();
  try {
    const card = renderCard(item(), evOf(r));
    assert.equal(card.match(/<svg /g).length, 1);
    assert.match(card, /<title id="t">Kit: Rare tool<\/title>/);
    assert.match(card, /<desc id="d">/);
    assert.match(card, /@media \(prefers-color-scheme: dark\)/);
    assert.doesNotMatch(card, /feGaussianBlur|filter=|@import|url\(http|<image/);
    assert.doesNotMatch(card, /class="[^"]*"[^>]*class="/, 'no duplicate class attributes');
  } finally {
    r.cleanup();
  }
});

test('wrap: words wrap, the last line gets an ellipsis when cut', () => {
  assert.deepEqual(wrap('one two three four', 9, 2), ['one two', 'three…']);
  assert.deepEqual(wrap('short', 20, 2), ['short']);
});

// ---------------------------------------------------------------- README markers

test('README markers: only the block between them changes; outside text is kept', () => {
  const out = replaceBlock(`top\n${MARK_START}\nold\n${MARK_END}\nbottom\n`, 'new');
  assert.equal(out, `top\n${MARK_START}\nnew\n${MARK_END}\nbottom\n`);
  assert.equal(replaceBlock(out, 'new'), out, 'idempotent');
  assert.throws(() => replaceBlock('no markers', 'x'), /exactly one/);
  assert.throws(() => replaceBlock(`${MARK_START}${MARK_START}${MARK_END}`, 'x'), /exactly one/);
  assert.throws(() => replaceBlock(`${MARK_END}${MARK_START}`, 'x'), /comes before/);
});

test('write then --check: in sync; a hand-edited card or README block is caught; outside text survives', () => {
  const r = repo();
  try {
    assert.deepEqual(write(r.root).problems, []);
    assert.deepEqual(check(r.root), []);
    const readme = readFileSync(join(r.root, 'README.md'), 'utf8');
    assert.match(readme, /^# Test\n/);
    assert.match(readme, /## After\n\nkept\n$/);
    assert.match(readme, /## The shelves/);
    assert.match(readme, /<a href="projects\/kit\/"><img src="depot\/cards\/kit\.svg" width="420" alt="Kit, Rare: A small kit\."><\/a>/);
    writeFileSync(join(r.root, 'depot/cards/kit.svg'), 'tampered');
    assert.match(check(r.root).join('\n'), /depot\/cards\/kit\.svg: out of date/);
    write(r.root);
    writeFileSync(join(r.root, 'depot/cards/ghost.svg'), '<svg/>');
    assert.match(check(r.root).join('\n'), /ghost\.svg: no item or find for this card/);
    rmSync(join(r.root, 'depot/cards/ghost.svg'));
    writeFileSync(join(r.root, 'README.md'), readme.replace('## The shelves', '## Shelves (edited)'));
    assert.match(check(r.root).join('\n'), /README\.md: out of date/);
    writeFileSync(join(r.root, 'README.md'), '# no markers\n');
    assert.match(check(r.root).join('\n'), /README\.md: needs exactly one/);
  } finally {
    r.cleanup();
  }
});

test('the shelves are ordered by rarity, highest first', () => {
  const r = repo({
    'projects/plain/LICENSE': MIT('Test Maker'),
    'projects/plain/GUIDE.md': '# guide\n',
    'depot/items/plain.json': JSON.stringify(item({ id: 'plain', name: 'Aardvark guide', path: 'projects/plain', type: 'guide' })),
  });
  try {
    const { entries, problems } = generate(r.root);
    assert.deepEqual(problems, []);
    assert.deepEqual(entries.map((e) => [e.item.id, e.rarity]), [['kit', 'rare'], ['plain', 'common']]);
  } finally {
    r.cleanup();
  }
});

test('makers: an item whose maker is not in depot/makers.json fails the depot check', () => {
  const r = repo({
    'projects/kit/LICENSE': MIT('Nobody Known'),
    'depot/items/kit.json': JSON.stringify(item({ maker: 'Nobody Known' })),
  });
  try {
    assert.match(check(r.root).join('\n'), /depot\/items\/kit\.json: maker "Nobody Known" is not in depot\/makers\.json/);
    assert.match(loadItems(r.root).problems.join('\n'), /not in depot\/makers\.json/);
  } finally {
    r.cleanup();
  }
});

test('makers: depot/makers.json is required and strictly checked', () => {
  const r = repo({ 'depot/makers.json': null });
  try {
    assert.deepEqual(loadMakers(r.root).problems, ['depot/makers.json: missing']);
    assert.match(check(r.root).join('\n'), /depot\/makers\.json: missing/);
  } finally {
    r.cleanup();
  }
  const base = () => JSON.parse(MAKERS_JSON);
  const bad = (edit) => { const l = base(); edit(l); return validateMakers(l).join('\n'); };
  assert.equal(validateMakers(base()).length, 0);
  assert.match(validateMakers({}).join(), /non-empty list/);
  assert.match(bad((l) => { l[2].logo = 'x.png'; }), /unknown field "logo"/);
  assert.match(bad((l) => { l[2].url = 'http://maker.example/'; }), /plain https:\/\/ link/);
  assert.match(bad((l) => { l[2].url = 'https://maker.example/?utm_source=depot'; }), /no query or fragment/);
  assert.match(bad((l) => { l[2].rel = 'author nofollow'; }), /rel" may only use me and author/);
  assert.match(bad((l) => { l[2].tagline = ''; }), /"tagline" must be a non-empty string/);
  assert.match(bad((l) => { l.push({ ...l[2] }); }), /"Test Maker" is listed twice/);
  assert.match(bad((l) => { l.splice(1, 1); }), /must list "UpStartWebs L\.L\.C\."/);
});
