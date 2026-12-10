// SPDX-License-Identifier: MIT
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { checkStructure, headings, projectsSection } from '../check-structure.mjs';

const TEMPLATE = '# Name\n\n## What it is\n\n## Verify it\n\n## Licence\n';
const GOOD_README = '# P\n\n## What it is\nx\n## Verify it\ny\n## Licence\nMIT\n';

function repo(files) {
  const root = mkdtempSync(join(tmpdir(), 'trust-struct-'));
  for (const [p, c] of Object.entries(files)) {
    mkdirSync(dirname(join(root, p)), { recursive: true });
    writeFileSync(join(root, p), c);
  }
  return { root, cleanup: () => rmSync(root, { recursive: true, force: true }) };
}

test('headings returns level-2 headings only', () => {
  assert.deepEqual(headings('# A\n## B\n### C\n##  D \n'), ['B', 'D']);
});

test('projectsSection stops at the next level-2 heading', () => {
  const md = '# R\n## Projects\n| a |\n| projects/x |\n## Next\nprojects/y\n';
  const s = projectsSection(md);
  assert.ok(s.includes('projects/x'));
  assert.ok(!s.includes('projects/y'));
  assert.equal(projectsSection('# none'), null);
});

test('no projects: passes when the template and the Projects section exist', () => {
  const r = repo({ 'templates/PROJECT_README.md': TEMPLATE, 'README.md': '## Projects\n\n## Other\n' });
  try {
    assert.deepEqual(checkStructure(r.root), { problems: [], projects: 0 });
  } finally {
    r.cleanup();
  }
});

test('a complete, indexed project passes', () => {
  const r = repo({
    'templates/PROJECT_README.md': TEMPLATE,
    'README.md': '## Projects\n| [demo](projects/demo) |\n',
    'projects/demo/LICENSE': 'MIT',
    'projects/demo/README.md': GOOD_README,
  });
  try {
    assert.deepEqual(checkStructure(r.root).problems, []);
  } finally {
    r.cleanup();
  }
});

test('missing LICENSE, README, headings and index entry are all reported', () => {
  const r = repo({
    'templates/PROJECT_README.md': TEMPLATE,
    'README.md': '## Projects\n| [demo](projects/demo) |\n',
    'projects/demo/README.md': '# P\n## What it is\n',
    'projects/other/LICENSE': 'MIT',
  });
  try {
    const { problems } = checkStructure(r.root);
    assert.ok(problems.includes('projects/demo: no LICENSE'));
    assert.ok(problems.includes('projects/demo/README.md: missing heading "## Verify it"'));
    assert.ok(problems.includes('projects/demo/README.md: missing heading "## Licence"'));
    assert.ok(problems.includes('projects/other: no README.md'));
    assert.ok(problems.includes('projects/other: not on the shelves in README.md (see depot/ADDING.md)'));
    assert.equal(problems.length, 5);
  } finally {
    r.cleanup();
  }
});

test('missing template or Projects section fails', () => {
  const r = repo({ 'README.md': '# nothing\n' });
  try {
    assert.deepEqual(checkStructure(r.root).problems, ['templates/PROJECT_README.md is missing']);
    mkdirSync(join(r.root, 'templates'));
    writeFileSync(join(r.root, 'templates', 'PROJECT_README.md'), TEMPLATE);
    assert.deepEqual(checkStructure(r.root).problems, ['README.md has no "## The shelves" (or "## Projects") section']);
  } finally {
    r.cleanup();
  }
});

test('the "## The shelves" section counts as the index', () => {
  const md = '# R\n## The shelves\n<a href="projects/x/">card</a>\n## Next\nprojects/y\n';
  assert.equal(projectsSection(md).trim(), '<a href="projects/x/">card</a>');
});
