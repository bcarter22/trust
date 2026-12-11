// SPDX-License-Identifier: MIT
// createPortfolioMcp(): a framework-free (Request) => Response handler for a read-only portfolio MCP server.
//
//   POST     one JSON-RPC exchange over Streamable HTTP, stateless: a fresh server per request, JSON answers
//   GET      a short JSON description of the server (for people, crawlers and "is it up?" checks)
//   OPTIONS  CORS preflight
//   other    405
//
// Every tool only reads the profile (or the public feed). None can send a message, book anything or write.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import * as z from 'zod';
import { loadFeed, DEFAULT_TIMEOUT_MS } from './feed.mjs';
import { validateProfile, PROJECT_STATUSES } from './profile.mjs';

export const SERVER_VERSION = '1.0.0';
/** The tools every server has; list_items is added only when a feed is configured. */
export const BASE_TOOLS = ['get_profile', 'list_projects', 'check_availability', 'how_to_contact'];
export const FEED_TOOL = 'list_items';

/** Read-only, closed world: nothing outside the profile is touched, nothing is changed. */
export const READ_ONLY = Object.freeze({ readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false });

const ALLOW = 'GET, POST, OPTIONS';
const corsHeaders = (origin) => ({
  'Access-Control-Allow-Origin': origin,
  'Access-Control-Allow-Methods': ALLOW,
  'Access-Control-Allow-Headers': 'Content-Type, Accept, Mcp-Protocol-Version, Mcp-Session-Id, Last-Event-ID',
  'Access-Control-Expose-Headers': 'Mcp-Protocol-Version',
  'Access-Control-Max-Age': '86400',
  Vary: 'Origin',
});

const result = (value) => ({ content: [{ type: 'text', text: JSON.stringify(value, null, 2) }], structuredContent: value });
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'portfolio';

/**
 * Build one McpServer with the read-only tools. Exported for tests and for hosts with their own transport.
 * @param {{ profile: import('../index.d.ts').Profile, feed?: import('../index.d.ts').FeedOptions, fetchImpl?: typeof fetch }} opts
 */
export function buildServer({ profile, feed, fetchImpl }) {
  const who = profile.name;
  const server = new McpServer(
    { name: `${slug(who)}-portfolio`, title: `${who} (portfolio)`, version: SERVER_VERSION },
    { instructions: `Read-only facts about ${who}, ${profile.headline}: profile, projects, availability and how to get in touch${feed ? ', plus a list of published items' : ''}. Nothing here sends messages, books time or changes anything.` },
  );

  server.registerTool('get_profile', {
    title: 'Get profile',
    description: `${who}'s profile: headline, summary, skills, experience, links and location.`,
    outputSchema: {
      name: z.string(), headline: z.string(), summary: z.string(), location: z.string().nullable(),
      skills: z.array(z.object({ group: z.string(), items: z.array(z.string()) })),
      experience: z.array(z.object({ role: z.string(), company: z.string(), start: z.string(), end: z.string(), summary: z.string() })),
      links: z.array(z.object({ label: z.string(), url: z.string() })),
    },
    annotations: READ_ONLY,
  }, async () => result({
    name: profile.name, headline: profile.headline, summary: profile.summary, location: profile.location ?? null,
    skills: profile.skills, experience: profile.experience, links: profile.links,
  }));

  server.registerTool('list_projects', {
    title: 'List projects',
    description: `Selected projects from ${who}'s portfolio, each with one line, a status and a public link where there is one.`,
    inputSchema: { status: z.enum(PROJECT_STATUSES).optional().describe('Only projects with this status') },
    outputSchema: { count: z.number(), projects: z.array(z.object({ name: z.string(), summary: z.string(), url: z.string().nullable(), status: z.string() })) },
    annotations: READ_ONLY,
  }, async ({ status }) => {
    const projects = profile.projects.filter((p) => !status || p.status === status);
    return result({ count: projects.length, projects });
  });

  if (feed) {
    server.registerTool(FEED_TOOL, {
      title: 'List items',
      description: `Published items from ${who}'s public feed (read at request time; a saved copy answers if the feed is down). Optionally filter by type, tag or a word in the name or summary.`,
      inputSchema: {
        type: z.string().max(40).optional().describe('Only items of this type'),
        tag: z.string().max(40).optional().describe('Only items with this tag'),
        query: z.string().max(100).optional().describe('Only items whose name or summary contains this text'),
      },
      outputSchema: {
        source: z.enum(['live', 'snapshot', 'unavailable']), count: z.number(),
        items: z.array(z.object({ id: z.string(), name: z.string(), summary: z.string(), type: z.string().nullable(), tags: z.array(z.string()), url: z.string().nullable() })),
      },
      /* it reads one public URL, so it is not closed-world; it is still read-only */
      annotations: { ...READ_ONLY, openWorldHint: true },
    }, async ({ type, tag, query }) => {
      const got = await loadFeed({ ...feed, fetchImpl: fetchImpl ?? globalThis.fetch });
      const q = query?.toLowerCase();
      const items = got.items.filter((i) => (!type || i.type === type) && (!tag || i.tags.includes(tag)) && (!q || `${i.name} ${i.summary}`.toLowerCase().includes(q)));
      return result({ source: got.source, count: items.length, items });
    });
  }

  server.registerTool('check_availability', {
    title: 'Check availability',
    description: `Whether ${who} is open to new work, with a short note.`,
    outputSchema: { open: z.boolean(), note: z.string() },
    annotations: READ_ONLY,
  }, async () => result({ open: profile.availability.open, note: profile.availability.note }));

  server.registerTool('how_to_contact', {
    title: 'How to contact',
    description: `${who}'s contact email and contact page. It returns details only and sends nothing.`,
    outputSchema: { email: z.string(), page: z.string(), note: z.string() },
    annotations: READ_ONLY,
  }, async () => result({ email: profile.contact.email, page: profile.contact.page, note: 'This tool sends nothing. Write to the address or use the page yourself.' }));

  return server;
}

/**
 * The JSON a plain GET answers with.
 * @param {import('../index.d.ts').Profile} profile
 * @param {boolean} hasFeed
 */
export function describe(profile, hasFeed) {
  return {
    name: `${slug(profile.name)}-portfolio`,
    title: `${profile.name}: portfolio MCP server`,
    description: `Read-only MCP server. Ask your AI assistant about ${profile.name}'s work, projects, availability and how to get in touch.`,
    url: profile.server.url,
    transport: 'streamable-http (stateless, JSON responses)',
    auth: 'none',
    tools: hasFeed ? [...BASE_TOOLS.slice(0, 2), FEED_TOOL, ...BASE_TOOLS.slice(2)] : [...BASE_TOOLS],
    connect: profile.server.connectPage,
  };
}

/**
 * Create the handler.
 * @param {import('../index.d.ts').PortfolioMcpOptions} options
 * @returns {(request: Request) => Promise<Response>}
 */
export function createPortfolioMcp({ profile, feed, cors = '*', fetchImpl } = /** @type {any} */ ({})) {
  const p = validateProfile(profile);
  if (feed !== undefined) {
    if (!feed || typeof feed.url !== 'string' || !/^https?:\/\//.test(feed.url)) throw new Error('feed.url must be an http(s) URL');
    feed = { url: feed.url, timeoutMs: feed.timeoutMs ?? DEFAULT_TIMEOUT_MS, snapshot: feed.snapshot };
  }
  const CORS = corsHeaders(cors);
  const description = JSON.stringify(describe(p, Boolean(feed)), null, 2) + '\n';

  return async function handle(request) {
    const method = request.method.toUpperCase();
    if (method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
    if (method === 'GET' || method === 'HEAD') {
      const accept = request.headers.get('accept') ?? '';
      /* a client that asks only for an event stream: a stateless server has none to offer */
      if (/text\/event-stream/.test(accept) && !/application\/json|\*\/\*/.test(accept)) {
        return new Response(null, { status: 405, headers: { ...CORS, Allow: ALLOW } });
      }
      return new Response(method === 'HEAD' ? null : description, {
        status: 200,
        headers: { ...CORS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=300' },
      });
    }
    if (method !== 'POST') return new Response(null, { status: 405, headers: { ...CORS, Allow: ALLOW } });

    const server = buildServer({ profile: p, feed, fetchImpl });
    const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    await server.connect(transport);
    try {
      const res = await transport.handleRequest(request);
      const headers = new Headers(res.headers);
      for (const [k, v] of Object.entries(CORS)) headers.set(k, v);
      headers.set('Cache-Control', 'no-store');
      return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
    } finally {
      await server.close().catch(() => {});
    }
  };
}
