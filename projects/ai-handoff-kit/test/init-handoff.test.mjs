// SPDX-License-Identifier: MIT
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { initHandoff, PLAN } from '../bin/init-handoff.mjs';

const TEMPLATES = fileURLToPath(new URL('../templates/', import.meta.url));
const CLI = fileURLToPath(new URL('../bin/init-handoff.mjs', import.meta.url));

function tmp() {
  const dir = mkdtempSync(join(tmpdir(), 'init-handoff-'));
  return { dir, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

test('creates INBOX, OUTBOX and the three files from the templates', () => {
  const t = tmp();
  try {
    const r = initHandoff(t.dir);
    assert.equal(r.code, 0);
    assert.deepEqual(r.created, PLAN.map((p) => p.to));
    assert.deepEqual(r.skipped, []);
    assert.ok(statSync(join(t.dir, '.ai-handoff', 'INBOX')).isDirectory());
    assert.ok(statSync(join(t.dir, '.ai-handoff', 'OUTBOX')).isDirectory());
    assert.equal(readFileSync(join(t.dir, '.ai-handoff', 'CURRENT.md'), 'utf8'), readFileSync(join(TEMPLATES, 'CURRENT.md'), 'utf8'));
    assert.equal(readFileSync(join(t.dir, '.ai-handoff', 'AGENT-RULES.md'), 'utf8'), readFileSync(join(TEMPLATES, 'AGENT-RULES.md'), 'utf8'));
    assert.equal(readFileSync(join(t.dir, '.ai-handoff', 'README.md'), 'utf8'), readFileSync(join(TEMPLATES, 'handoff', 'README.md'), 'utf8'));
    assert.match(r.lines.at(-1), /copy the rules into the file your agent reads/);
  } finally {
    t.cleanup();
  }
});

test('never overwrites: existing files keep their content and are reported as skipped', () => {
  const t = tmp();
  try {
    mkdirSync(join(t.dir, '.ai-handoff', 'INBOX'), { recursive: true });
    writeFileSync(join(t.dir, '.ai-handoff', 'CURRENT.md'), 'my own notes\n');
    const r = initHandoff(t.dir);
    assert.equal(r.code, 0);
    assert.deepEqual(r.skipped, ['.ai-handoff/INBOX', '.ai-handoff/CURRENT.md']);
    assert.equal(readFileSync(join(t.dir, '.ai-handoff', 'CURRENT.md'), 'utf8'), 'my own notes\n');
    assert.ok(r.lines.some((l) => l === 'init-handoff: skipped  .ai-handoff/CURRENT.md (already exists, left unchanged)'));
    assert.ok(existsSync(join(t.dir, '.ai-handoff', 'OUTBOX')));
  } finally {
    t.cleanup();
  }
});

test('running twice: the second run creates nothing and skips everything', () => {
  const t = tmp();
  try {
    initHandoff(t.dir);
    const again = initHandoff(t.dir);
    assert.deepEqual(again.created, []);
    assert.equal(again.skipped.length, PLAN.length);
    assert.equal(again.lines.at(-1), `init-handoff: 0 created, ${PLAN.length} skipped`);
  } finally {
    t.cleanup();
  }
});

test('a folder that does not exist: exit 2, nothing created', () => {
  const t = tmp();
  try {
    const missing = join(t.dir, 'nope');
    const r = initHandoff(missing);
    assert.equal(r.code, 2);
    assert.ok(!existsSync(missing));
  } finally {
    t.cleanup();
  }
});

test('the CLI defaults to the current folder', () => {
  const t = tmp();
  try {
    const r = spawnSync(process.execPath, [CLI], { cwd: t.dir, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /5 created, 0 skipped/);
    assert.ok(existsSync(join(t.dir, '.ai-handoff', 'AGENT-RULES.md')));
  } finally {
    t.cleanup();
  }
});

test('the templates the tool uses all exist', () => {
  for (const p of PLAN.filter((x) => x.kind === 'file')) assert.ok(existsSync(join(TEMPLATES, p.from)), p.from);
});
