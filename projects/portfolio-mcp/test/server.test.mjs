// SPDX-License-Identifier: MIT
// The MCP server end to end, offline: the SDK's client talks to the handler in-process, and the feed is a stub.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPortfolioMcp, BASE_TOOLS, FEED_TOOL } from '../src/index.mjs';
import { connect, fakeFetch, FEED_URL, profile, snapshot } from './helpers.mjs';

const withFeed = (fetchImpl, extra = {}) => createPortfolioMcp({ profile: profile(), feed: { url: FEED_URL, snapshot: snapshot(), timeoutMs: 150, ...extra }, fetchImpl });

test('tools/list returns exactly the four base tools without a feed, every one read-only', async () => {
  const client = await connect(createPortfolioMcp({ profile: profile() }));
  const { tools } = await client.listTools();
  assert.deepEqual(tools.map((t) => t.name).sort(), [...BASE_TOOLS].sort());
  assert.equal(tools.some((t) => t.name === FEED_TOOL), false, 'list_items is absent without a feed');
  for (const t of tools) {
    assert.equal(t.annotations?.readOnlyHint, true, `${t.name} is readOnly`);
    assert.equal(t.annotations?.destructiveHint, false, `${t.name} is not destructive`);
    assert.ok(t.outputSchema, `${t.name} declares its output`);
  }
  await client.close();
});

test('with a feed, tools/list adds list_items, also read-only; the server offers tools and nothing else', async () => {
  const handler = withFeed(fakeFetch.ok(snapshot()));
  const init = await (await handler(new Request('https://example.com/api/mcp', {
    method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '0' } } }),
  }))).json();
  assert.ok(init.result.capabilities.tools);
  for (const cap of ['resources', 'prompts', 'completions', 'logging']) assert.equal(init.result.capabilities[cap], undefined, `no ${cap}`);
  assert.match(init.result.instructions, /Nothing here sends messages/);

  const client = await connect(handler);
  const { tools } = await client.listTools();
  assert.deepEqual(tools.map((t) => t.name).sort(), [...BASE_TOOLS, FEED_TOOL].sort());
  for (const t of tools) assert.equal(t.annotations?.readOnlyHint, true, `${t.name} is readOnly`);
  /* a tool that could send or write would need an address, a body, a time slot: none takes any of those */
  for (const t of tools) for (const p of Object.keys(t.inputSchema.properties ?? {})) assert.match(p, /^(status|type|tag|query)$/, `${t.name} takes only filters`);
  await client.close();
});

test('each tool answers with structured content that matches its outputSchema (checked by the SDK client) and the text copy agrees', async () => {
  const client = await connect(withFeed(fakeFetch.ok(snapshot())));
  const p = profile();
  const call = async (name, args = {}) => {
    const r = await client.callTool({ name, arguments: args }); /* the SDK client validates structuredContent against outputSchema */
    assert.notEqual(r.isError, true, `${name}: ${JSON.stringify(r.content)}`);
    assert.deepEqual(JSON.parse(r.content[0].text), r.structuredContent, `${name}: text and structured content agree`);
    return r.structuredContent;
  };
  const prof = await call('get_profile');
  assert.equal(prof.name, p.name); assert.equal(prof.experience.length, p.experience.length); assert.equal(prof.location, p.location);
  assert.equal(prof.contact, undefined, 'get_profile does not repeat contact details');

  const all = await call('list_projects');
  assert.equal(all.count, p.projects.length);
  const live = await call('list_projects', { status: 'live' });
  assert.ok(live.projects.every((x) => x.status === 'live')); assert.ok(live.count < all.count);

  const av = await call('check_availability');
  assert.deepEqual(av, { open: p.availability.open, note: p.availability.note });

  const contact = await call('how_to_contact');
  assert.equal(contact.email, p.contact.email); assert.equal(contact.page, p.contact.page); assert.match(contact.note, /sends nothing/);

  const items = await call('list_items');
  assert.equal(items.source, 'live'); assert.equal(items.count, 3);
  const a11y = await call('list_items', { tag: 'accessibility' });
  assert.deepEqual(a11y.items.map((i) => i.id), ['contrast-notes', 'focus-rings']);
  const typed = await call('list_items', { type: 'template', query: 'TOKEN' });
  assert.deepEqual(typed.items.map((i) => i.id), ['token-starter']);
  await client.close();
});

for (const [why, make] of [
  ['the network is down', () => fakeFetch.down()],
  ['the feed times out', () => fakeFetch.hang()],
  ['the feed answers an error status', () => fakeFetch.status(503)],
  ['the feed is malformed JSON', () => fakeFetch.malformed()],
  ['the feed is JSON of the wrong shape', () => fakeFetch.ok({ nothing: true })],
]) {
  test(`list_items falls back to the snapshot when ${why}`, async () => {
    const f = make();
    const client = await connect(withFeed(f));
    const t0 = Date.now();
    const r = await client.callTool({ name: 'list_items', arguments: {} });
    assert.equal(r.structuredContent.source, 'snapshot');
    assert.equal(r.structuredContent.count, 3);
    assert.deepEqual(f.calls, [FEED_URL], 'one attempt at the configured URL');
    assert.ok(Date.now() - t0 < 2000, 'answers within the timeout, not after it');
    await client.close();
  });
}

test('with no snapshot, a failed feed answers an empty list marked unavailable (never an error)', async () => {
  const handler = createPortfolioMcp({ profile: profile(), feed: { url: FEED_URL, timeoutMs: 100 }, fetchImpl: fakeFetch.down() });
  const client = await connect(handler);
  const r = await client.callTool({ name: 'list_items', arguments: {} });
  assert.notEqual(r.isError, true);
  assert.deepEqual(r.structuredContent, { source: 'unavailable', count: 0, items: [] });
  await client.close();
});

test('feed items are trimmed to the promised fields; non-https links are dropped', async () => {
  const client = await connect(withFeed(fakeFetch.ok([{ name: 'A', summary: 's', url: 'javascript:alert(1)', secret: 'x', tags: ['t', 3] }, { name: 'B', url: 'http://plain.test/' }])));
  const r = await client.callTool({ name: 'list_items', arguments: {} });
  assert.deepEqual(r.structuredContent.items, [
    { id: 'item-1', name: 'A', summary: 's', type: null, tags: ['t'], url: null },
    { id: 'item-2', name: 'B', summary: '', type: null, tags: [], url: null },
  ]);
  await client.close();
});

test('an invalid profile or feed URL is refused when the server is created, with the field named', () => {
  const p = profile(); delete p.contact;
  assert.throws(() => createPortfolioMcp({ profile: p }), /contact/);
  assert.throws(() => createPortfolioMcp({ profile: { ...profile(), extra: 1 } }), /Unrecognized key|extra/);
  assert.throws(() => createPortfolioMcp({ profile: { ...profile(), server: { url: 'http://insecure.test/mcp', connectPage: 'https://example.com/connect' } } }), /server\.url/);
  assert.throws(() => createPortfolioMcp({ profile: profile(), feed: { url: 'file:///etc/passwd' } }), /feed\.url/);
});
