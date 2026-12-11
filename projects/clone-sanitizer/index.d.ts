// SPDX-License-Identifier: MIT
// Types for clone-sanitizer (hand-written; the code is plain ESM with JSDoc).

export interface Report {
  mode: 'fix' | 'check';
  /** real path of the repository */
  root: string;
  /** removed (fix) or would be removed (check). Paths are relative, with / separators. */
  removed: Array<{ path: string; why: string }>;
  /** files rewritten with risky keys taken out; `changes` names keys only, never values */
  neutralised: Array<{ path: string; changes: string[] }>;
  /** left in place, for a human to review */
  flagged: Array<{ path: string; why: string }>;
  /** could not be handled safely; in fix mode any refusal means nothing was changed */
  refused: Array<{ path: string; why: string }>;
  advice: string[];
  /** nothing found at all */
  clean: boolean;
}

export interface SanitizeOptions {
  /** 'fix' (default) changes the tree; 'check' only reports */
  mode?: 'fix' | 'check';
  /** also remove CLAUDE.md, AGENTS.md, .cursorrules and similar (default: flag them) */
  stripInstructions?: boolean;
}

/** Fail closed: in fix mode, throws SanitizeError ('refused' before any change, 'failed' after a partial run). */
export function sanitize(dir: string, options?: SanitizeOptions): Report;

export class SanitizeError extends Error {
  code: 'refused' | 'failed';
  /** for 'refused': what would have been done (removed/neutralised empty). For 'failed': what was done before the failure. */
  report: Report;
}

export const IGNORE_SCRIPTS_ADVICE: string;

export interface GitConfigRule { section: RegExp; sub?: RegExp | null; key?: RegExp; whole?: boolean; value?: RegExp; why: string }
export const GIT_CONFIG_RULES: GitConfigRule[];
/** Remove risky keys from git config text. `removed` lists key names only; `unparseable` is the first line it can't read. */
export function cleanGitConfig(text: string): { text: string; removed: string[]; unparseable: number | null };

/** JSON with comments and trailing commas. Throws on anything else. */
export function parseJsonc(text: string): unknown;
