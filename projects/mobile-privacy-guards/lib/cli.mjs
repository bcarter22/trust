// SPDX-License-Identifier: MIT
// Shared CLI plumbing: exit codes, argument parsing, and a main() wrapper that turns config errors into exit 2.
import { parseArgs } from 'node:util';
import { ConfigError } from './allow.mjs';

export const EXIT = { OK: 0, FAIL: 1, USAGE: 2 };

export function args(argv, options, usage) {
  try {
    return parseArgs({ args: argv, options, allowPositionals: false, strict: true }).values;
  } catch (e) {
    throw new ConfigError(`${e.message}\n${usage}`);
  }
}

/** Run fn(argv, out); config and usage errors become exit 2 with the message. */
export async function main(fn, argv, out = console) {
  try {
    return await fn(argv, out);
  } catch (e) {
    if (e instanceof ConfigError) { out.error(e.message); return EXIT.USAGE; }
    throw e;
  }
}
