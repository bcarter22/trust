// SPDX-License-Identifier: MIT
// packet(): a compact diagnosis to paste into an AI assistant, as Markdown and JSON. Everything it emits
// passes through the redactor: evidence lines, finding text, query text, names. Redaction can only be
// turned off with { unsafeNoRedact: true }, and the packet then says so at the top.
import { createRedactor } from './redact.mjs';
import { parse } from './parse.mjs';

export const UNSAFE_WARNING = 'WARNING: this packet is NOT redacted. It may contain record IDs, emails, usernames, IP addresses and data values from your org. Do not share it.';
const ms = (ns) => (ns === null || ns === undefined ? null : Math.round(ns / 1e6));

/** an indented outline of code units, methods and flows, cut to fit */
function outline(tree, maxLines = 60, maxDepth = 6) {
  const out = [];
  const visit = (n, depth) => {
    if (out.length >= maxLines) return;
    if (n.kind !== 'root' && ['execution', 'code-unit', 'method', 'constructor', 'flow-interview', 'flow-element', 'callout'].includes(n.kind)) {
      if (depth <= maxDepth) out.push(`${'  '.repeat(depth)}- ${n.kind}: ${n.name}${typeof n.line === 'number' ? ` [${n.line}]` : ''}${n.durationNs !== null && n.durationNs !== undefined ? ` (${ms(n.durationNs)} ms)` : ''}${n.open ? ' (never finished)' : ''}`);
      depth++;
    }
    for (const c of n.children) visit(c, depth);
  };
  visit(tree, 0);
  if (out.length >= maxLines) out.push('  … (outline cut)');
  return out;
}

/**
 * @param {ReturnType<import('./parse.mjs').parse>} parsed
 * @param {ReturnType<import('./diagnose.mjs').diagnose>} findings
 * @param {{ unsafeNoRedact?: boolean, keep?: string[], keepPatterns?: RegExp[], question?: string }} [options]
 * @returns {{ markdown: string, json: object, redacted: boolean, warning?: string }}
 */
export function packet(parsed, findings, options = {}) {
  const unsafe = options.unsafeNoRedact === true;
  const r = createRedactor({ keep: options.keep, keepPatterns: options.keepPatterns });
  const free = unsafe ? (s) => String(s) : (s) => r.free(String(s));
  const line = unsafe ? (s) => String(s) : (s) => r.line(String(s));
  /* names in the outline and timings come from the redacted log, re-parsed: a node's name can be raw
     event content (a callout's request line, a query), which only event-aware redaction handles */
  const view = unsafe ? parsed : parse(r.text(parsed.source ?? ''));

  const limits = {};
  for (const [ns, items] of Object.entries(parsed.limits.final)) {
    limits[free(ns)] = Object.fromEntries(Object.entries(items).map(([k, it]) => [k, { label: it.label, used: it.used, max: it.max }]));
  }
  const json = {
    tool: 'sf-debug-kit',
    redacted: !unsafe,
    ...(unsafe ? { warning: UNSAFE_WARNING } : {}),
    header: { apiVersion: parsed.header.apiVersion, levels: parsed.header.levels },
    summary: {
      events: parsed.events.length,
      durationMs: ms(parsed.timings.totalNs),
      truncated: parsed.truncated,
      unknownEventTypes: parsed.unknownTypes,
    },
    limits,
    findings: findings.map((f) => ({
      type: f.type, severity: f.severity, what: free(f.what), where: free(f.where), fix: f.fix,
      evidence: f.evidence.map((e) => ({ logLine: e.logLine, text: line(e.text) })),
    })),
    slowest: view.timings.top.slice(0, 5).map((t) => ({ kind: t.kind, name: free(t.name), line: t.line, ms: ms(t.durationNs) })),
    outline: outline(view.tree).map(free),
  };
  if (!unsafe) json.redactions = r.summary();

  const md = [];
  md.push('# Apex / Flow debug log: diagnosis packet', '');
  md.push(unsafe ? `> ${UNSAFE_WARNING}` : '> Redacted by sf-debug-kit: record IDs, emails, usernames, IP addresses, debug and variable values, callout content and SOQL literals are replaced with placeholders like «ID-1». It is pattern-based; read it before you share it.', '');
  md.push('## Summary', '');
  md.push(`- API version: ${json.header.apiVersion ?? 'unknown'}`);
  md.push(`- Log levels: ${Object.entries(json.header.levels).map(([c, l]) => `${c} ${l}`).join(', ') || 'unknown'}`);
  md.push(`- Events: ${json.summary.events}, duration: ${json.summary.durationMs ?? '?'} ms${json.summary.truncated ? ', log looks cut off' : ''}`);
  if (json.summary.unknownEventTypes.length) md.push(`- Event types this tool doesn't know: ${json.summary.unknownEventTypes.join(', ')}`);
  md.push('');
  md.push('## Findings', '');
  if (!json.findings.length) md.push('No problems found by the built-in checks.', '');
  json.findings.forEach((f, i) => {
    md.push(`### ${i + 1}. [${f.severity}] ${f.type}`, '', `- What happened: ${f.what}`, `- Where: ${f.where}`, `- Likely fix: ${f.fix}`);
    if (f.evidence.length) md.push('- Evidence:', '', '```', ...f.evidence.map((e) => `${e.logLine}: ${e.text}`), '```');
    md.push('');
  });
  if (Object.keys(limits).length) {
    md.push('## Limit usage (as reported at the end of the log)', '', '| Namespace | Limit | Used | Max |', '|---|---|---|---|');
    for (const [ns, items] of Object.entries(limits)) for (const it of Object.values(items)) md.push(`| ${ns} | ${it.label} | ${it.used} | ${it.max} |`);
    md.push('');
  }
  if (json.slowest.length) {
    md.push('## Slowest units', '');
    for (const t of json.slowest) md.push(`- ${t.kind} ${t.name}${typeof t.line === 'number' ? ` [${t.line}]` : ''}: ${t.ms} ms`);
    md.push('');
  }
  md.push('## Execution outline', '', '```', ...json.outline, '```', '');
  md.push('## Question', '', options.question ?? 'Explain what went wrong in this Salesforce transaction and how to fix it. Placeholders like «ID-1» stand for redacted values; the same placeholder means the same value.', '');
  return { markdown: md.join('\n'), json, redacted: !unsafe, ...(unsafe ? { warning: UNSAFE_WARNING } : {}) };
}
