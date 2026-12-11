// SPDX-License-Identifier: MIT
// Shared test helpers: the example profile, a client wired straight to a handler (no network), fake fetches.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

export const ROOT = fileURLToPath(new URL('..', import.meta.url));
export const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
export const json = (p) => JSON.parse(read(p));
export const profile = () => json('example/profile.json');
export const snapshot = () => json('example/feed-snapshot.json');
export const FEED_URL = 'https://feed.test/items.json';

/** A client whose transport calls the handler directly: the SDK's own client, so tool output is checked against each outputSchema. */
export async function connect(handler, url = 'https://example.com/api/mcp') {
  const client = new Client({ name: 'portfolio-mcp-test', version: '0.0.0' });
  const transport = new StreamableHTTPClientTransport(new URL(url), { fetch: (u, init) => handler(new Request(u, init)) });
  await client.connect(transport);
  return client;
}

/** Fetch stand-ins for the feed. Each records its calls. */
export const fakeFetch = {
  ok: (body) => { const f = async (url) => { f.calls.push(String(url)); return new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } }); }; f.calls = []; return f; },
  down: () => { const f = async (url) => { f.calls.push(String(url)); throw new TypeError('fetch failed (network is down)'); }; f.calls = []; return f; },
  status: (code) => { const f = async (url) => { f.calls.push(String(url)); return new Response('nope', { status: code }); }; f.calls = []; return f; },
  malformed: () => { const f = async (url) => { f.calls.push(String(url)); return new Response('{ not json', { headers: { 'content-type': 'application/json' } }); }; f.calls = []; return f; },
  /** never answers and ignores the abort signal: only the timer can end the wait */
  hang: () => { const f = (url) => { f.calls.push(String(url)); return new Promise(() => {}); }; f.calls = []; return f; },
};
