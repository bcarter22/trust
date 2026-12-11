#!/usr/bin/env node
// SPDX-License-Identifier: MIT
// Write the static files that go next to the server, all from the same profile:
//
//   node bin/generate.mjs --profile profile.json --out public
//
//   <out>/llms.txt                    who you are, and where the MCP server is
//   <out>/.well-known/mcp/server.json registry-style description of the server
//   <out>/connect.html                the "Connect your AI" page
//
// It validates the profile and runs the PII check first; it writes nothing if either fails.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateProfile } from '../src/profile.mjs';
import { scanProfile } from '../src/pii.mjs';
import { renderLlmsTxt } from '../src/llms.mjs';
import { renderServerJson } from '../src/manifest.mjs';
import { renderConnectHtml } from '../src/connect.mjs';

/**
 * @param {string[]} argv
 * @param {{ log?: (s: string) => void }} [io]
 */
export function main(argv, { log = console.log } = {}) {
  const arg = (name) => { const k = argv.indexOf(name); return k >= 0 ? argv[k + 1] : undefined; };
  const file = arg('--profile'); const out = arg('--out');
  if (!file || !out) { log('usage: generate --profile <profile.json> --out <folder>'); return 2; }
  let profile;
  try { profile = validateProfile(JSON.parse(readFileSync(resolve(file), 'utf8'))); } catch (e) { log(`generate: ${e.message}`); return 1; }
  const hits = scanProfile(profile);
  if (hits.length) { for (const h of hits) log(`  ${h.field}: ${h.rule}`); log('generate: the profile failed the PII check; nothing written'); return 1; }
  const dir = resolve(out);
  mkdirSync(join(dir, '.well-known', 'mcp'), { recursive: true });
  writeFileSync(join(dir, 'llms.txt'), renderLlmsTxt(profile));
  writeFileSync(join(dir, '.well-known', 'mcp', 'server.json'), JSON.stringify(renderServerJson(profile), null, 2) + '\n');
  writeFileSync(join(dir, 'connect.html'), renderConnectHtml(profile));
  log(`generate: wrote llms.txt, .well-known/mcp/server.json and connect.html to ${out}`);
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv.slice(2));
