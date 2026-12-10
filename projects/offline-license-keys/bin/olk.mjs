#!/usr/bin/env node
// SPDX-License-Identifier: MIT
// olk: make key pairs, mint keys and verify them from the command line.
//
//   olk keygen --out <path> [--force]
//       Writes a new private key to <path> (owner-only permissions where the OS supports them) and
//       prints the public key (hex) to stdout. Refuses to overwrite a file, and refuses a path
//       inside a git working tree unless --force is given.
//   olk mint --private <path> --product <name> --id <id> [--features a,b] [--issued YYYY-MM-DD] [--expires YYYY-MM-DD]
//       Prints a licence key.
//   olk verify <key> --public <hex> [--product <name>] [--now YYYY-MM-DD]
//       Prints the result as JSON. Exit 0 if valid, 1 if not.
//
// Exit codes: 0 ok, 1 key not valid, 2 usage error, 3 refused (would write into a git repo or
// overwrite a file).

import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import { generateKeyPair, keyBytes, mint, toHex, verify } from '../src/index.mjs';

const HEADER = '# offline-license-keys private key. NEVER COMMIT THIS FILE OR SHARE IT.';

/** True if dir is inside a git working tree. GIT_* variables are ignored so a hook can't mislead it. */
export function insideGitWorkTree(dir) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^GIT_/i.test(k)));
  const r = spawnSync('git', ['rev-parse', '--is-inside-work-tree'], { cwd: dir, env, encoding: 'utf8' });
  return r.status === 0 && r.stdout.trim() === 'true';
}

function readPrivate(path) {
  const line = readFileSync(path, 'utf8').split(/\r?\n/).map((l) => l.trim()).find((l) => l && !l.startsWith('#'));
  return keyBytes(line || '');
}

/** Run the CLI. Returns { code, out: string[], err: string[] }. */
export async function main(argv) {
  const out = [];
  const err = [];
  const [cmd, ...rest] = argv;
  let values;
  let positionals;
  try {
    ({ values, positionals } = parseArgs({
      args: rest,
      allowPositionals: true,
      options: {
        out: { type: 'string' }, force: { type: 'boolean', default: false },
        private: { type: 'string' }, public: { type: 'string' },
        product: { type: 'string' }, id: { type: 'string' }, features: { type: 'string' },
        issued: { type: 'string' }, expires: { type: 'string' }, now: { type: 'string' },
      },
    }));
  } catch (e) {
    return { code: 2, out, err: [`olk: ${e.message}`] };
  }

  if (cmd === 'keygen') {
    if (!values.out) return { code: 2, out, err: ['usage: olk keygen --out <path> [--force]'] };
    const path = resolve(values.out);
    if (!existsSync(dirname(path))) return { code: 2, out, err: [`olk: folder does not exist: ${dirname(path)}`] };
    if (existsSync(path)) return { code: 3, out, err: [`olk: refusing to overwrite ${path}`] };
    if (insideGitWorkTree(dirname(path)) && !values.force) {
      return { code: 3, out, err: [`olk: refusing to write a private key inside a git working tree (${dirname(path)}). Choose a folder outside any repo, or pass --force if you are sure it is ignored.`] };
    }
    const { publicKey, privateKey } = await generateKeyPair();
    writeFileSync(path, `${HEADER}\n${toHex(privateKey)}\n`, { mode: 0o600, flag: 'wx' });
    try {
      chmodSync(path, 0o600); // no effect on Windows; there, keep the file in your user folder
    } catch {
      // ignore: best effort
    }
    err.push(`olk: private key written to ${path}`);
    err.push('olk: WARNING: never commit this file, paste it into chats or notes, or share it. Anyone with it can mint keys.');
    if (process.platform === 'win32') err.push('olk: note: Windows ignores Unix permissions; keep the file in a folder only you can read.');
    out.push(toHex(publicKey));
    return { code: 0, out, err };
  }

  if (cmd === 'mint') {
    if (!values.private || !values.product || !values.id) {
      return { code: 2, out, err: ['usage: olk mint --private <path> --product <name> --id <id> [--features a,b] [--issued YYYY-MM-DD] [--expires YYYY-MM-DD]'] };
    }
    const privateKey = existsSync(values.private) ? readPrivate(values.private) : null;
    if (!privateKey) return { code: 2, out, err: [`olk: no private key found in ${values.private}`] };
    const payload = {
      v: 1,
      product: values.product,
      features: values.features ? values.features.split(',').map((f) => f.trim()).filter(Boolean) : [],
      issued: values.issued || new Date().toISOString().slice(0, 10),
      id: values.id,
    };
    if (values.expires) payload.expires = values.expires;
    try {
      out.push(await mint({ payload, privateKey }));
    } catch (e) {
      return { code: 2, out, err: [`olk: ${e.message}`] };
    }
    return { code: 0, out, err };
  }

  if (cmd === 'verify') {
    if (positionals.length !== 1 || !values.public) return { code: 2, out, err: ['usage: olk verify <key> --public <hex> [--product <name>] [--now YYYY-MM-DD]'] };
    if (!keyBytes(values.public)) return { code: 2, out, err: ['olk: --public must be 64 hex characters'] };
    const r = await verify(positionals[0], values.public, { product: values.product, now: values.now });
    out.push(JSON.stringify(r, null, 2));
    return { code: r.ok ? 0 : 1, out, err };
  }

  return { code: 2, out, err: ['usage: olk keygen | mint | verify (see the top of bin/olk.mjs)'] };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const r = await main(process.argv.slice(2));
  for (const l of r.err) console.error(l);
  for (const l of r.out) console.log(l);
  process.exitCode = r.code;
}
