// SPDX-License-Identifier: MIT
// Types for claims-ledger (hand-written; the code is plain ESM with JSDoc).

export interface LedgerEntry { value: number; source: string; date: string; note?: string }
export type Ledger = Record<string, LedgerEntry>;

export interface Config {
  /** preset names ('iso-date', 'version', 'list-marker', 'year-in-context') or regular-expression strings; default: all presets */
  ignore?: string[];
  /** for the approx and floor formats; default 0.1 (10%) */
  tolerance?: number;
  /** warn when an entry's date is older than this */
  maxAgeDays?: number;
}

export type Rule = 'figure-outside-marker' | 'unknown-key' | 'stale-entry' | 'shown-mismatch' | 'ledger-invalid' | 'old-entry';
export interface Problem { file: string; line: number; col: number; rule: Rule; message: string }
export type Uses = Map<string, Array<{ file: string; line: number; shown: string }>>;

export function check(input: {
  files: Array<{ path: string; text: string }>;
  ledger: unknown;
  ledgerPath?: string;
  /** the ledger file's text, so stale entries can point at their line */
  ledgerText?: string;
  config?: Config;
  now?: Date;
}): { errors: Problem[]; warnings: Problem[]; uses: Uses };

export function validateLedger(ledger: unknown): string[];
export function validateConfig(config: unknown): string[];
export function formatProblem(p: Problem): string;

export interface Marker { index: number; length: number; shown: string; key: string | null; format: string | null }
export function findMarkers(text: string): Marker[];
export function scanFile(path: string, text: string, ignore: RegExp[], type?: string | null): {
  type: string;
  markers: Array<Marker & { inText: boolean; line: number; col: number }>;
  figures: Array<{ index: number; text: string; line: number; col: number }>;
};

/** markers → shown text; in HTML-like files, visible ones become <span data-claim="key"> */
export function transform(text: string, opts?: { path?: string; type?: string; html?: boolean }): string;
export interface PublicLedger { claims: Array<{ key: string; value: number; shown: string[]; usedIn: string[]; source: string; date: string; note?: string }> }
export function publicLedger(ledger: Ledger, uses: Uses): PublicLedger;
export function ledgerPage(pub: PublicLedger, opts?: { title?: string; lang?: string }): string;
export function writeBuild(input: { files: Array<{ path: string; text: string }>; ledger: Ledger; uses: Uses; outDir: string; base?: string; title?: string; lang?: string }): string[];

export interface RenderedFinding { line: number; col: number; rule: 'unsourced-figure' | 'unknown-claim'; text: string }
export function checkHtml(html: string, opts?: { ignore?: string[]; ledgerKeys?: Set<string> | null }): RenderedFinding[];
export function checkRendered(target: string, opts?: { ignore?: string[]; ledgerKeys?: Set<string> | null; fetchImpl?: typeof fetch }): Promise<Array<RenderedFinding & { file: string }>>;
export function htmlFiles(dir: string): string[];

/** from 'claims-ledger/browser' (needs @playwright/test and Chromium) */
export function checkBrowser(target: string, opts?: { ignore?: string[]; ledgerKeys?: Set<string> | null; pages?: string[] }): Promise<{
  findings: Array<{ file: string; where: string; rule: 'unsourced-figure' | 'unknown-claim'; text: string }>;
  outsideRequests: number;
}>;

export const FIGURE: RegExp;
export const MARKER: RegExp;
export const PRESETS: Readonly<Record<'iso-date' | 'version' | 'list-marker' | 'year-in-context', RegExp>>;
export const DEFAULT_IGNORE: readonly string[];
export const FORMATS: readonly ['exact', 'approx', 'floor', 'compact'];
export function compileIgnore(list?: string[]): RegExp[];
export function findFigures(text: string, ignore: RegExp[]): Array<{ index: number; text: string }>;
export function parseShown(shown: string): { n: number; decimals: number; unit: string; approx: boolean; plus: boolean } | null;
/** null when the shown text agrees with the value, otherwise the reason */
export function mismatch(shown: string, value: number, format?: string, tolerance?: number): string | null;
export function glob(patterns: string[], cwd?: string): string[];
