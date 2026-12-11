// SPDX-License-Identifier: MIT
// Types for check-calibrator (src/index.mjs).

export type Verdict = { pass: boolean; detail?: string };
export type CheckContext = { signal: AbortSignal; id: string; run: number };
/** a check returns true/false or { pass, detail }, sync or async; a throw counts as a fail */
export type Check<C = unknown> = (candidate: C, ctx: CheckContext) => boolean | Verdict | Promise<boolean | Verdict>;

export type Good<C = unknown> = { id: string; candidate: C };
export type Mutant<C = unknown> = { id: string; candidate: C; why: string };

export type Status = 'trusted' | 'blind' | 'over-strict' | 'flaky';
export type RunVerdict = 'pass' | 'fail' | 'timeout';

export interface CandidateResult {
  id: string;
  kind: 'good' | 'mutant';
  why?: string;
  /** one entry per repeat */
  verdicts: RunVerdict[];
  /** 'mixed' when the repeats disagree */
  result: RunVerdict | 'mixed';
  detail?: string;
}

export interface Report {
  status: Status;
  /** every problem found, worst first; status is the first, or 'trusted' */
  problems: Exclude<Status, 'trusted'>[];
  /** mutants failed every time / all mutants */
  catchRate: number;
  minCatchRate: number;
  mutants: number;
  caught: number;
  goods: number;
  /** mutants that passed every time */
  blind: string[];
  /** good answers that failed every time */
  falseRejects: string[];
  /** candidates whose verdict changed between repeats */
  flaky: string[];
  /** candidates with at least one timed-out run */
  timeouts: string[];
  repeats: number;
  results: CandidateResult[];
}

export interface CalibrateInput<C = unknown> {
  check: Check<C>;
  goods: Good<C>[];
  mutants: Mutant<C>[];
  /** runs per candidate (default 3); flakiness can only be seen with 2 or more */
  repeats?: number;
  /** per run (default 10000) */
  timeoutMs?: number;
  /** 0 to 1 (default 1): the share of mutants that must be caught */
  minCatchRate?: number;
  onResult?: (r: CandidateResult) => void;
}

export function calibrate<C = unknown>(input: CalibrateInput<C>): Promise<Report>;
export function validateInput(input: unknown): string[];
export const STATUSES: readonly Status[];

export type GeneratedMutant<C> = Mutant<C> & { op: string };
export interface GeneratorOptions { seed?: number; count?: number; prefix?: string }

export const TEXT_OPERATORS: readonly ['flip-comparison', 'change-number', 'negate-boolean', 'drop-line', 'swap-lines', 'empty-function-body'];
export const JSON_OPERATORS: readonly ['drop-key', 'change-type', 'off-by-one'];
export const TREE_OPERATORS: readonly ['delete-file', 'truncate-file', 'text'];

export function mutateText(text: string, opts?: GeneratorOptions & { operators?: Array<(typeof TEXT_OPERATORS)[number]> }): GeneratedMutant<string>[];
export function mutateJson<T>(value: T, opts?: GeneratorOptions & { operators?: Array<(typeof JSON_OPERATORS)[number]> }): GeneratedMutant<T extends string ? string : unknown>[];
export type Tree = Record<string, string>;
export function mutateTree(tree: Tree, opts?: GeneratorOptions & { operators?: Array<(typeof TREE_OPERATORS)[number]>; diffs?: Array<{ diff: string; why?: string }> }): GeneratedMutant<Tree>[];
export function applyUnifiedDiff(tree: Tree, diff: string): Tree;
export function rng(seed?: number): () => number;

export function functionCheck<C = unknown>(fn: (candidate: C) => boolean | Verdict | Promise<boolean | Verdict>): Check<C>;
export function shellCheck(opts: {
  command: string;
  args?: string[];
  /** written into the temp folder first */
  files?: Tree;
  /** where a string candidate is written; a Tree candidate is written as is */
  candidateFile?: string;
  env?: Record<string, string>;
  shell?: boolean;
  keep?: boolean;
  /** kill the command after this long and count it as a fail */
  timeoutMs?: number;
}): Check<string | Tree>;
export function judgeCheck<C = unknown>(opts: {
  /** you supply the grader; this package never calls an AI service */
  judge: (candidate: C, ctx: { rubric?: string; signal?: AbortSignal }) => unknown;
  rubric?: string;
  /** lowest passing score, 0 to 1 (default 0.5) */
  threshold?: number;
}): Check<C>;
export function cleanEnv(extra?: Record<string, string>): Record<string, string>;
