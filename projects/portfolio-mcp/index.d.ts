// SPDX-License-Identifier: MIT
// Types for portfolio-mcp (hand-written; the code is plain ESM with JSDoc).
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { IncomingMessage, ServerResponse } from 'node:http';

export type ProjectStatus = 'live' | 'in progress' | 'archived' | 'private';

export interface Profile {
  $schema?: string;
  name: string;
  headline: string;
  summary: string;
  /** Region or time zone only. */
  location?: string;
  skills: Array<{ group: string; items: string[] }>;
  experience: Array<{ role: string; company: string; start: string; end: string; summary: string }>;
  projects: Array<{ name: string; summary: string; url: string | null; status: ProjectStatus }>;
  links: Array<{ label: string; url: string }>;
  availability: { open: boolean; note: string };
  contact: { email: string; page: string };
  server: { url: string; connectPage: string; registryName?: string };
}

export interface FeedItem {
  id: string;
  name: string;
  summary: string;
  type: string | null;
  tags: string[];
  url: string | null;
}

export interface FeedOptions {
  /** A public JSON feed: `[...]` or `{ items: [...] }`, each item with at least `name`. */
  url: string;
  /** Default 4000. Covers the whole read, headers and body. */
  timeoutMs?: number;
  /** Served when the feed is down, slow, answers an error or isn't valid. Same shape as the feed. */
  snapshot?: unknown;
}

export interface PortfolioMcpOptions {
  profile: Profile | unknown;
  /** Adds the list_items tool. */
  feed?: FeedOptions;
  /** Access-Control-Allow-Origin. Default '*'. */
  cors?: string;
  /** For tests: replaces globalThis.fetch for the feed. */
  fetchImpl?: typeof fetch;
}

export type Handler = (request: Request) => Promise<Response>;

export const SERVER_VERSION: string;
export const BASE_TOOLS: readonly ['get_profile', 'list_projects', 'check_availability', 'how_to_contact'];
export const FEED_TOOL: 'list_items';
export const READ_ONLY: Readonly<{ readOnlyHint: true; destructiveHint: false; idempotentHint: true; openWorldHint: false }>;
export const PROJECT_STATUSES: ProjectStatus[];
export const DEFAULT_TIMEOUT_MS: number;
export const SERVER_SCHEMA: string;
export const TEMPLATE_PATH: string;
export const profileSchema: unknown;

/** A (Request) => Response handler: POST = MCP over Streamable HTTP (stateless), GET = description, OPTIONS = CORS. */
export function createPortfolioMcp(options: PortfolioMcpOptions): Handler;
export function buildServer(opts: { profile: Profile; feed?: FeedOptions; fetchImpl?: typeof fetch }): McpServer;
export function describe(profile: Profile, hasFeed: boolean): {
  name: string; title: string; description: string; url: string; transport: string; auth: 'none'; tools: string[]; connect: string;
};

export function validateProfile(value: unknown): Profile;
export function registryName(profile: Profile): string;

export function normaliseItems(body: unknown): FeedItem[];
export function loadFeed(feed: FeedOptions & { fetchImpl?: typeof fetch }): Promise<{ source: 'live' | 'snapshot' | 'unavailable'; items: FeedItem[] }>;

export function renderLlmsTxt(profile: Profile): string;
export function renderServerJson(profile: Profile): {
  $schema: string; name: string; title: string; description: string; version: string; websiteUrl: string;
  remotes: Array<{ type: 'streamable-http'; url: string }>;
};
export function renderConnectHtml(profile: Profile, template?: string): string;

export type PiiRule = 'phone' | 'street-address' | 'postal-code' | 'salary' | 'extra-email' | 'denylist';
/** Field paths and rule names only: never the matched text. */
export function scanProfile(profile: unknown, opts?: { denylist?: string[]; allowEmail?: string }): Array<{ field: string; rule: PiiRule }>;
export function parseDenylist(text: string): string[];

export function toNodeListener(handler: Handler, opts?: { path?: string }): (req: IncomingMessage, res: ServerResponse) => Promise<void>;
