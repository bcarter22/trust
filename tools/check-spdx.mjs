#!/usr/bin/env node
// SPDX-License-Identifier: MIT
// Check that every source file under projects/*, tools/ and site/ starts with an SPDX header that
// matches its licence:
//   tools/, site/     -> MIT (the repo tooling licence)
//   projects/<name>/  -> whatever projects/<name>/LICENSE is: MIT or FSL-1.1-MIT
// The header must appear in the first 5 lines as "SPDX-License-Identifier: <id>".
// projects/sentry-sam is skipped for now, and the output says so.

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { REPO_ROOT, IGNORED_PROJECTS, isMain, projectNames, walk } from './lib.mjs';

export const SOURCE_EXT = /\.(js|mjs|cjs|ts|tsx|jsx|css|sh|ps1|py|swift|kt)$/i;
// Installed or generated folders, never committed: .astro is Astro's type cache, test-results is Playwright's.
export const SKIP_DIRS = ['node_modules', '.git', 'dist', 'build', 'coverage', '.vercel', '.astro', 'test-results'];
export const MIT = 'MIT';
export const FSL = 'FSL-1.1-MIT';

/** The SPDX id a LICENSE file stands for, or null if it is neither MIT nor FSL-1.1-MIT. */
export function licenceId(text) {
  const fsl = /Functional Source License, Version 1\.1, MIT Future License/i.test(text);
  const mit = /^\s*(#\s*)?MIT License/im.test(text) || /Permission is hereby granted, free of charge/i.test(text);
  if (fsl) return FSL; // FSL-1.1-MIT quotes the MIT text as its future licence, so test it first
  if (mit) return MIT;
  return null;
}

/** The SPDX id declared in the first 5 lines, or null. */
export function headerId(text) {
  const head = text.split(/\r?\n/, 5).join('\n');
  const m = head.match(/SPDX-License-Identifier:\s*([A-Za-z0-9.+-]+)/);
  return m ? m[1] : null;
}

/** Returns { problems: string[], notes: string[], checked: number }. */
export function checkSpdx(root = REPO_ROOT) {
  const problems = [];
  const notes = [];
  let checked = 0;

  const checkDir = (dirRel, expected) => {
    const abs = join(root, dirRel);
    if (!existsSync(abs)) return;
    for (const f of walk(abs, { skipDirs: SKIP_DIRS }).files) {
      if (!SOURCE_EXT.test(f)) continue;
      checked++;
      const rel = `${dirRel}/${f}`;
      const id = headerId(readFileSync(join(abs, f), 'utf8'));
      if (!id) problems.push(`${rel}: no SPDX-License-Identifier header in the first 5 lines`);
      else if (id !== expected) problems.push(`${rel}: header says ${id}, licence is ${expected}`);
    }
  };

  checkDir('tools', MIT);
  checkDir('site', MIT);

  for (const name of projectNames(root)) {
    if (IGNORED_PROJECTS.includes(name)) {
      notes.push(`projects/${name}: skipped for now (not checked by check-spdx yet)`);
      continue;
    }
    const lic = join(root, 'projects', name, 'LICENSE');
    if (!existsSync(lic)) {
      problems.push(`projects/${name}: no LICENSE, so the expected SPDX id is unknown`);
      continue;
    }
    const expected = licenceId(readFileSync(lic, 'utf8'));
    if (!expected) {
      problems.push(`projects/${name}/LICENSE: not recognised as MIT or FSL-1.1-MIT`);
      continue;
    }
    checkDir(`projects/${name}`, expected);
  }
  if (existsSync(join(root, 'sentry-sam'))) notes.push('sentry-sam/: skipped for now (not checked by check-spdx yet)');
  return { problems, notes, checked };
}

if (isMain(import.meta.url)) {
  const { problems, notes, checked } = checkSpdx();
  for (const n of notes) console.log(`check-spdx: note: ${n}`);
  for (const p of problems) console.log(`check-spdx: ${p}`);
  console.log(`check-spdx: ${checked} source file(s) checked, ${problems.length} problem(s)`);
  process.exitCode = problems.length ? 1 : 0;
}
