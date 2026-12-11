// SPDX-License-Identifier: MIT
// Types for polite-fetch (hand-written; the code is plain ESM with JSDoc).

export interface PoliteFetcherOptions {
  /** Your crawler's product token, optionally with a version: "RecipeBot" or "RecipeBot/1.2". Letters, "_" and "-" only. */
  userAgent: string;
  /** Where site owners can reach you: an https:// (or http://, mailto:) URL. Added to the User-Agent. */
  contactUrl: string;
  /** Minimum gap between request starts to one host. Default 1000. */
  minDelayMs?: number;
  /** Requests in flight to one host at once (until response headers arrive). Default 1. */
  maxConcurrencyPerHost?: number;
  /** Wait at least the robots.txt Crawl-delay between requests to a host. Default true. */
  respectCrawlDelay?: boolean;
  /** Per-request timeout. Default 30000. */
  timeoutMs?: number;
  /** Redirects followed by fetch(); each hop is checked against its own host's robots.txt. Default 5. */
  maxRedirects?: number;
  /** A 429/503 Retry-After up to this long pauses the host; longer ones block it until then. Default 300000. */
  maxRetryAfterMs?: number;
  /** How long a fetched robots.txt is trusted. Default 24 h. */
  robotsCacheTtlMs?: number;
  /** First back-off after robots.txt is unreachable (5xx, 429, network error); doubles each time. Default 60000. */
  robotsRetryBaseMs?: number;
  /** Longest back-off. Default 24 h. */
  robotsRetryMaxMs?: number;
}

export type BlockReason = 'disallowed' | 'robots-unreachable' | 'host-paused' | 'scheme';

export declare class PoliteFetchBlocked extends Error {
  readonly name: 'PoliteFetchBlocked';
  /** The URL that was NOT requested. */
  readonly url: string;
  readonly host: string;
  /** The deciding robots.txt rule, e.g. "Disallow: /private (line 4)", or null. */
  readonly rule: string | null;
  readonly reason: BlockReason;
  /** For 'host-paused': when the host may be asked again (ms since epoch). */
  readonly retryAt?: number;
  /** What polite-fetch knows about the host's robots.txt. */
  detail?: string;
}

export declare class PoliteFetchConfigError extends TypeError {
  readonly name: 'PoliteFetchConfigError';
}

export interface CheckResult {
  url: string;
  host: string;
  allowed: boolean;
  reason: BlockReason | null;
  rule: string | null;
  detail: string;
  /** The robots.txt group that applied: your token, "*", or null when no group matched. */
  agent?: string | null;
}

export interface RobotsEntry {
  kind: 'rules' | 'allow-all' | 'disallow-all';
  detail: string;
  expires: number;
  parsed?: ParsedRobots;
  failures?: number;
}

export interface PoliteFetcher {
  /** The exact User-Agent header sent: "Token/1.0 (+contact URL)". */
  readonly userAgent: string;
  /** The product token matched against robots.txt groups. */
  readonly token: string;
  /** Like fetch(), but refuses (PoliteFetchBlocked) anything robots.txt does not allow, on every redirect hop. */
  fetch(url: string | URL, init?: RequestInit): Promise<Response>;
  /** Would this URL be fetched? Fetches (and caches) the host's robots.txt; does not request the URL. */
  check(url: string | URL): Promise<CheckResult>;
  /** The cached robots.txt state for an origin such as "https://example.com". */
  robots(origin: string): Promise<RobotsEntry>;
  stats(): { robotsFetches: number; origins: number };
}

export declare function createPoliteFetcher(options: PoliteFetcherOptions): PoliteFetcher;
export declare function parseRetryAfter(value: string | null | undefined, now?: number): number | null;
export declare const DEFAULTS: Readonly<Required<Omit<PoliteFetcherOptions, 'userAgent' | 'contactUrl'>>>;

export interface RobotsRule { allow: boolean; path: string; line: number }
export interface RobotsGroup { agents: string[]; rules: RobotsRule[]; crawlDelay: number | null }
export interface ParsedRobots { groups: RobotsGroup[]; sitemaps: string[]; truncated: boolean }

export declare const MAX_ROBOTS_BYTES: number;
export declare const PRODUCT_TOKEN: RegExp;
export declare function parseRobots(input: string | Uint8Array): ParsedRobots;
export declare function selectGroup(parsed: ParsedRobots, token: string): { agent: string | null; rules: RobotsRule[]; crawlDelay: number | null };
export declare function matchRobots(parsed: ParsedRobots, token: string, url: string | URL): { allowed: boolean; rule: string | null; agent: string | null };
export declare function normalizePath(path: string): string;
export declare function patternMatches(normalizedPattern: string, normalizedPath: string): boolean;
export declare function pathOf(url: string | URL): string;
export declare function buildUserAgent(userAgent: string, contactUrl: string): { token: string; header: string };
export declare const IMPERSONATION: readonly string[];
