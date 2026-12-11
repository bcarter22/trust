#!/usr/bin/env node
// SPDX-License-Identifier: MIT
// polite-fetch check <url>   is the URL allowed? prints allow/deny and the deciding robots.txt rule
// polite-fetch get <url>     fetch it politely: body to stdout, status to stderr
//
// Identity: --ua "Token/1.0" --contact https://example.com/bot
//           (or POLITE_FETCH_UA and POLITE_FETCH_CONTACT in the environment)
// Exit codes: 0 allowed / 2xx, 1 denied / blocked / non-2xx, 2 usage or configuration error.
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { createPoliteFetcher } from '../lib/fetcher.mjs';
import { PoliteFetchBlocked, PoliteFetchConfigError } from '../lib/errors.mjs';

const USAGE = 'usage: polite-fetch <check|get> <url> --ua "Token/1.0" --contact <https url> [--min-delay ms] [--timeout ms]';

/**
 * @param {string[]} argv
 * @param {{ log: (s: string) => void, error: (s: string) => void, write: (b: Uint8Array) => void }} out
 * @param {Record<string, string | undefined>} env
 */
export async function cli(argv, out = { log: console.log, error: console.error, write: (b) => process.stdout.write(b) }, env = process.env) {
  let args;
  try {
    args = parseArgs({
      args: argv,
      allowPositionals: true,
      options: { ua: { type: 'string' }, contact: { type: 'string' }, 'min-delay': { type: 'string' }, timeout: { type: 'string' } },
    });
  } catch (e) {
    out.error(`${e.message}\n${USAGE}`);
    return 2;
  }
  const [command, url] = args.positionals;
  if (!['check', 'get'].includes(command) || !url || args.positionals.length !== 2) {
    out.error(USAGE);
    return 2;
  }
  const num = (v) => (v === undefined ? undefined : Number(v));
  let fetcher;
  try {
    new URL(url);
    fetcher = createPoliteFetcher({
      userAgent: args.values.ua ?? env.POLITE_FETCH_UA,
      contactUrl: args.values.contact ?? env.POLITE_FETCH_CONTACT,
      minDelayMs: num(args.values['min-delay']),
      timeoutMs: num(args.values.timeout),
    });
  } catch (e) {
    out.error(e instanceof PoliteFetchConfigError ? e.message : `polite-fetch: ${e.message}`);
    return 2;
  }

  if (command === 'check') {
    const v = await fetcher.check(url);
    out.log(`${v.allowed ? 'allow' : 'deny'}  ${v.url}`);
    out.log(`  rule:   ${v.rule ?? (v.allowed ? '(no rule matches: allowed)' : `(none: ${v.reason})`)}`);
    out.log(`  robots: ${v.detail}`);
    out.log(`  as:     ${fetcher.userAgent}`);
    return v.allowed ? 0 : 1;
  }

  try {
    const res = await fetcher.fetch(url);
    out.error(`HTTP ${res.status} ${res.url || url}`);
    out.write(new Uint8Array(await res.arrayBuffer()));
    return res.ok ? 0 : 1;
  } catch (e) {
    if (e instanceof PoliteFetchBlocked) {
      out.error(`${e.message}${e.detail ? ` [${e.detail}]` : ''}`);
      return 1;
    }
    out.error(`polite-fetch: ${e.message}`);
    return 1;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = await cli(process.argv.slice(2));
