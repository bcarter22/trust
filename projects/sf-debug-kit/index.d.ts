// SPDX-License-Identifier: MIT
// Types for sf-debug-kit (src/index.mjs).

export interface LogEvent {
  index: number;
  /** 1-based line in the log text */
  logLine: number;
  time: string | null;
  /** nanoseconds since the request started */
  ns: number | null;
  /** event identifier, e.g. METHOD_ENTRY; 'UNPARSED' for a malformed line */
  type: string;
  known: boolean;
  /** the [N] line reference, 'EXTERNAL', or null */
  line: number | 'EXTERNAL' | null;
  fields: string[];
  text: string;
  /** lines after the event that don't start with a timestamp (stack traces, multi-line debug output) */
  continuation: Array<{ logLine: number; text: string }>;
  /** the open tree nodes around this event, outermost first */
  path?: TreeNode[];
}

export type NodeKind = 'root' | 'execution' | 'code-unit' | 'method' | 'constructor' | 'soql' | 'dml' | 'callout' | 'flow-interview' | 'flow-create' | 'flow-element';
export interface TreeNode {
  kind: NodeKind;
  name: string;
  line?: number | 'EXTERNAL' | null;
  event?: LogEvent;
  children: TreeNode[];
  events: LogEvent[];
  startNs: number | null;
  endNs: number | null;
  durationNs?: number | null;
  /** still open at the end of the log */
  open: boolean;
  /** closed because an enclosing block closed, without its own close line */
  implicitClose?: boolean;
}

export interface LimitItem { label: string; used: number; max: number; logLine: number }
export interface ParsedLog {
  source: string;
  header: { apiVersion: string | null; levels: Record<string, string> };
  preamble: Array<{ logLine: number; text: string }>;
  events: LogEvent[];
  tree: TreeNode;
  limits: {
    snapshots: Array<{ namespace: string; logLine: number; items: Record<string, LimitItem> }>;
    /** last reported usage per namespace; keys like soqlQueries, dmlStatements, cpuTime, heapSize */
    final: Record<string, Record<string, LimitItem>>;
  };
  timings: { totalNs: number; top: Array<{ kind: NodeKind; name: string; line: number | 'EXTERNAL' | null; durationNs: number; open: boolean }> };
  problems: Array<{ logLine: number; problem: string }>;
  truncated: boolean;
  unclosed: Array<{ kind: NodeKind; name: string; line: number | 'EXTERNAL' | null }>;
  unknownTypes: string[];
}

export type FindingType =
  | 'uncaught-exception' | 'limit-exception' | 'limit-exceeded' | 'limit-near' | 'limits-missing'
  | 'soql-in-loop' | 'dml-in-loop' | 'recursive-trigger' | 'flow-element-error' | 'flow-fault-path'
  | 'validation-failure' | 'mixed-dml' | 'callout-failure' | 'callout-slow' | 'long-running' | 'truncated';
export interface Finding {
  type: FindingType;
  severity: 'error' | 'warning' | 'info';
  what: string;
  where: string;
  fix: string;
  evidence: Array<{ logLine: number; text: string }>;
  [extra: string]: unknown;
}
export interface DiagnoseOptions {
  nearLimit?: number;
  loopRepeats?: number;
  slowMs?: number;
  topN?: number;
  slowCalloutMs?: number;
  calloutBudgetMs?: number;
  triggerDepthLimit?: number;
}

export interface RedactOptions { keep?: string[]; keepPatterns?: RegExp[] }
export interface Packet { markdown: string; json: Record<string, unknown>; redacted: boolean; warning?: string }

export function parse(text: string): ParsedLog;
export function diagnose(parsed: ParsedLog, options?: DiagnoseOptions): Finding[];
export function redact(text: string, options?: RedactOptions): string;
export function createRedactor(options?: RedactOptions): {
  text(t: string): string;
  line(l: string): string;
  free(s: string): string;
  summary(): Record<string, number>;
};
export function packet(parsed: ParsedLog, findings: Finding[], options?: RedactOptions & { unsafeNoRedact?: boolean; question?: string }): Packet;
export const UNSAFE_WARNING: string;
export const DEFAULTS: Readonly<Required<DiagnoseOptions>>;
export const KNOWN_EVENTS: ReadonlySet<string>;
export function limitKey(label: string): string;
export function triggerOf(node: TreeNode): string | null;
export function whereOf(e: LogEvent): string;
export function callPath(e: LogEvent): string[];
export function splitSignature(sig: string): { cls: string; method: string };
