#!/usr/bin/env node
// SPDX-License-Identifier: MIT
// Check the shape of projects/:
//   - every projects/<name> has a LICENSE and a README.md
//   - that README.md has every "## " heading of templates/PROJECT_README.md
//   - the "## The shelves" section of the root README.md (or an older "## Projects" section)
//     mentions projects/<name>

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { REPO_ROOT, isMain, projectNames } from './lib.mjs';

/** The "## " headings of a markdown text, trimmed, in order. */
export function headings(md) {
  return md
    .split(/\r?\n/)
    .filter((l) => /^##\s+\S/.test(l))
    .map((l) => l.replace(/^##\s+/, '').trim());
}

/** The body of the "## The shelves" (or "## Projects") section, up to the next "## " heading. */
export function projectsSection(md) {
  const lines = md.split(/\r?\n/);
  const start = lines.findIndex((l) => /^##\s+(The shelves|Projects)\s*$/.test(l));
  if (start < 0) return null;
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((l) => /^##\s+\S/.test(l));
  return (end < 0 ? rest : rest.slice(0, end)).join('\n');
}

/** Returns { problems: string[], projects: number }. */
export function checkStructure(root = REPO_ROOT) {
  const problems = [];
  const templatePath = join(root, 'templates', 'PROJECT_README.md');
  if (!existsSync(templatePath)) return { problems: ['templates/PROJECT_README.md is missing'], projects: 0 };
  const required = headings(readFileSync(templatePath, 'utf8'));
  if (!required.length) problems.push('templates/PROJECT_README.md has no "## " headings');

  const rootReadme = join(root, 'README.md');
  const index = existsSync(rootReadme) ? projectsSection(readFileSync(rootReadme, 'utf8')) : null;
  if (index === null) problems.push('README.md has no "## The shelves" (or "## Projects") section');

  const names = projectNames(root);
  for (const name of names) {
    const dir = join(root, 'projects', name);
    if (!existsSync(join(dir, 'LICENSE'))) problems.push(`projects/${name}: no LICENSE`);
    const readme = join(dir, 'README.md');
    if (!existsSync(readme)) {
      problems.push(`projects/${name}: no README.md`);
    } else {
      const have = new Set(headings(readFileSync(readme, 'utf8')).map((h) => h.toLowerCase()));
      for (const h of required) {
        if (!have.has(h.toLowerCase())) problems.push(`projects/${name}/README.md: missing heading "## ${h}"`);
      }
    }
    if (index !== null && !index.includes(`projects/${name}`)) {
      problems.push(`projects/${name}: not on the shelves in README.md (see depot/ADDING.md)`);
    }
  }
  return { problems, projects: names.length };
}

if (isMain(import.meta.url)) {
  const { problems, projects } = checkStructure();
  for (const p of problems) console.log(`check-structure: ${p}`);
  console.log(`check-structure: ${projects} project(s) checked, ${problems.length} problem(s)`);
  process.exitCode = problems.length ? 1 : 0;
}
