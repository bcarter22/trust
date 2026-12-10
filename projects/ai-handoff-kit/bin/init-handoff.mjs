#!/usr/bin/env node
// SPDX-License-Identifier: MIT
// Set up a handoff folder in a project:
//
//   node bin/init-handoff.mjs [dir]
//
// Creates, inside <dir> (default: the current folder):
//   .ai-handoff/INBOX/          reports coming back from the coding agent
//   .ai-handoff/OUTBOX/         briefs going out to the coding agent
//   .ai-handoff/README.md       how the two folders work
//   .ai-handoff/CURRENT.md      where the work stands right now
//   .ai-handoff/AGENT-RULES.md  starter rules for the coding agent
// Never overwrites anything: existing files and folders are left alone and reported as skipped.
// Exit codes: 0 done (even if everything was skipped), 2 the target folder does not exist.

import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isMain } from '../lib/run.mjs';

const TEMPLATES = fileURLToPath(new URL('../templates/', import.meta.url));

export const PLAN = [
  { kind: 'dir', to: '.ai-handoff/INBOX' },
  { kind: 'dir', to: '.ai-handoff/OUTBOX' },
  { kind: 'file', to: '.ai-handoff/README.md', from: 'handoff/README.md' },
  { kind: 'file', to: '.ai-handoff/CURRENT.md', from: 'CURRENT.md' },
  { kind: 'file', to: '.ai-handoff/AGENT-RULES.md', from: 'AGENT-RULES.md' },
];

/** Returns { code, created: string[], skipped: string[], lines: string[] }. */
export function initHandoff(dir = process.cwd(), templates = TEMPLATES) {
  const target = resolve(dir);
  if (!existsSync(target) || !statSync(target).isDirectory()) {
    return { code: 2, created: [], skipped: [], lines: [`init-handoff: no such folder: ${dir}`] };
  }
  const created = [];
  const skipped = [];
  for (const item of PLAN) {
    const abs = join(target, item.to);
    if (existsSync(abs)) {
      skipped.push(item.to);
      continue;
    }
    if (item.kind === 'dir') {
      mkdirSync(abs, { recursive: true });
    } else {
      mkdirSync(join(abs, '..'), { recursive: true });
      try {
        // 'wx' fails if the file appeared in the meantime, so nothing is ever overwritten.
        writeFileSync(abs, readFileSync(join(templates, item.from)), { flag: 'wx' });
      } catch (e) {
        if (e.code === 'EEXIST') {
          skipped.push(item.to);
          continue;
        }
        throw e;
      }
    }
    created.push(item.to);
  }
  const lines = [
    ...created.map((p) => `init-handoff: created  ${p}`),
    ...skipped.map((p) => `init-handoff: skipped  ${p} (already exists, left unchanged)`),
    `init-handoff: ${created.length} created, ${skipped.length} skipped`,
  ];
  if (created.includes('.ai-handoff/AGENT-RULES.md')) {
    lines.push('init-handoff: next: copy the rules into the file your agent reads (see AGENT-RULES.md, "Where this file goes")');
  }
  return { code: 0, created, skipped, lines };
}

if (isMain(import.meta.url)) {
  const r = initHandoff(process.argv[2] || process.cwd());
  for (const l of r.lines) console.log(l);
  process.exitCode = r.code;
}
