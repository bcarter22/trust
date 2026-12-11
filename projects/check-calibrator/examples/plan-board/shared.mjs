// SPDX-License-Identifier: MIT
// What both example configs share: the known-good slugify, its generated mutants, and a check that runs a
// verify command the way a plan board does (in a fresh folder, killed and marked red if it hangs).
import { readFileSync } from 'node:fs';
import { mutateText, shellCheck } from '../../src/index.mjs';

const here = (p) => new URL(p, import.meta.url);
const good = readFileSync(here('src/slugify.mjs'), 'utf8');

/** @param {string} testFile the test the verify command runs, relative to this folder */
export function config(testFile) {
  return {
    check: shellCheck({
      command: process.execPath,
      args: ['--test', 'test/slugify.test.mjs'],
      files: { 'test/slugify.test.mjs': readFileSync(here(testFile), 'utf8') },
      candidateFile: 'src/slugify.mjs',
      timeoutMs: 5000,
    }),
    goods: [{ id: 'slugify', candidate: good }],
    mutants: mutateText(good, { seed: 7 }),
    repeats: 2,
    timeoutMs: 15000,
  };
}
