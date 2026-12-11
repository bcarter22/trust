// SPDX-License-Identifier: MIT
// The HTTP surface: GET description, CORS and cache headers, 405s, and the plain Node adapter on a real socket.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createPortfolioMcp, toNodeListener } from '../src/index.mjs';
import { profile, connect } from './helpers.mjs';

const URL_ = 'https://example.com/api/mcp';
const handler = createPortfolioMcp({ profile: profile() });

test('GET answers a short JSON description that names the endpoint, the tools and the connect page', async () => {
  const res = await handler(new Request(URL_));
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /^application\/json/);
  assert.equal(res.headers.get('cache-control'), 'public, max-age=300');
  assert.equal(res.headers.get('access-control-allow-origin'), '*');
  const d = await res.json();
  assert.equal(d.url, profile().server.url);
  assert.equal(d.connect, profile().server.connectPage);
  assert.equal(d.auth, 'none');
  assert.deepEqual(d.tools, ['get_profile', 'list_projects', 'check_availability', 'how_to_contact']);
  const withFeed = await (await createPortfolioMcp({ profile: profile(), feed: { url: 'https://feed.test/x.json' } })(new Request(URL_))).json();
  assert.deepEqual(withFeed.tools, ['get_profile', 'list_projects', 'list_items', 'check_availability', 'how_to_contact']);
  assert.ok(JSON.stringify(d).length < 1000, 'short');
});

test('OPTIONS is a CORS preflight; POST answers carry CORS and no-store', async () => {
  const pre = await handler(new Request(URL_, { method: 'OPTIONS' }));
  assert.equal(pre.status, 204);
  assert.match(pre.headers.get('access-control-allow-methods'), /POST/);
  assert.match(pre.headers.get('access-control-allow-headers'), /Mcp-Protocol-Version/);
  const post = await handler(new Request(URL_, {
    method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 7, method: 'tools/list', params: {} }),
  }));
  assert.equal(post.status, 200);
  assert.equal(post.headers.get('cache-control'), 'no-store');
  assert.equal(post.headers.get('access-control-allow-origin'), '*');
  assert.equal(post.headers.get('mcp-session-id'), null, 'stateless: no session');
  const restricted = await createPortfolioMcp({ profile: profile(), cors: 'https://example.com' })(new Request(URL_, { method: 'OPTIONS' }));
  assert.equal(restricted.headers.get('access-control-allow-origin'), 'https://example.com');
});

test('unsupported methods, and a GET that asks only for an event stream, answer 405 with Allow', async () => {
  for (const method of ['PUT', 'PATCH', 'DELETE']) {
    const res = await handler(new Request(URL_, { method }));
    assert.equal(res.status, 405, method);
    assert.equal(res.headers.get('allow'), 'GET, POST, OPTIONS');
  }
  const sse = await handler(new Request(URL_, { headers: { accept: 'text/event-stream' } }));
  assert.equal(sse.status, 405);
});

test('a malformed POST is a JSON-RPC error, not a crash', async () => {
  const res = await handler(new Request(URL_, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: '{ nope' }));
  assert.equal(res.status, 400);
  assert.equal((await res.json()).error.code, -32700);
});

test('the Node http adapter serves the handler on its path only, over a real local socket', async () => {
  const server = createServer(toNodeListener(handler, { path: '/mcp' }));
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    assert.equal((await fetch(`${base}/elsewhere`)).status, 404);
    const get = await fetch(`${base}/mcp`);
    assert.equal(get.status, 200);
    assert.equal((await get.json()).url, profile().server.url);
    const client = await connect((req) => fetch(req), `${base}/mcp`);
    const { tools } = await client.listTools();
    assert.equal(tools.length, 4);
    const r = await client.callTool({ name: 'how_to_contact', arguments: {} });
    assert.equal(r.structuredContent.email, profile().contact.email);
    await client.close();
    const big = await fetch(`${base}/mcp`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: 'x'.repeat(1024 * 1024 + 10) });
    assert.equal(big.status, 413);
  } finally {
    await new Promise((r) => server.close(r));
  }
});
