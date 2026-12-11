// SPDX-License-Identifier: MIT
// diagnose(): turn a parsed debug log into plain-English findings. Each finding has a severity, what
// happened, where (class.method:line, or a Flow element / validation rule name), a likely fix, and the
// log lines that are its evidence. Every rule reads documented log events; limit checks use the limit
// values the log itself reports, never numbers built into this tool.
import { triggerOf } from './parse.mjs';

export const DEFAULTS = Object.freeze({
  nearLimit: 0.8, // warn when usage reaches 80% of a limit
  loopRepeats: 10, // the same SOQL/DML statement this many times in one method = probably inside a loop
  slowMs: 1000, // methods slower than this are reported
  topN: 5,
  slowCalloutMs: 10000,
  calloutBudgetMs: 120000, // documented cumulative callout timeout per transaction
  triggerDepthLimit: 16, // documented maximum recursive trigger stack depth
});
const SEVERITY_ORDER = { error: 0, warning: 1, info: 2 };
const ms = (ns) => Math.round(ns / 1e6);

/** "acme.InvoiceService.applyDiscount(Decimal)" → { cls: 'acme.InvoiceService', method: 'applyDiscount' } */
export function splitSignature(sig) {
  const bare = String(sig ?? '').replace(/\(.*$/, '').trim();
  const i = bare.lastIndexOf('.');
  return i < 0 ? { cls: '', method: bare } : { cls: bare.slice(0, i), method: bare.slice(i + 1) };
}

/** where an event happened: innermost method (or code unit) on its path, plus its line number */
export function whereOf(e) {
  const path = e.path ?? [];
  const method = [...path].reverse().find((n) => n.kind === 'method' || n.kind === 'constructor');
  const unit = [...path].reverse().find((n) => n.kind === 'code-unit');
  const line = typeof e.line === 'number' ? e.line : null;
  if (method) {
    const { cls, method: m } = splitSignature(method.name);
    return `${cls ? `${cls}.` : ''}${m}${line ? `:${line}` : ''}`;
  }
  if (unit) return `${unit.name}${line ? `:${line}` : ''}`;
  return line ? `line ${line}` : 'unknown';
}

/** the call path to an event: code units and methods, outermost first */
export function callPath(e) {
  return (e.path ?? []).filter((n) => n.kind === 'code-unit' || n.kind === 'method' || n.kind === 'constructor')
    .map((n) => (n.kind === 'code-unit' ? n.name : `${splitSignature(n.name).cls}.${splitSignature(n.name).method}`.replace(/^\./, '')));
}

const ev = (e, extra = []) => [{ logLine: e.logLine, text: e.text }, ...extra];
const messageOf = (e) => e.fields.filter((x) => x !== '').join(' | ');

/** classify an uncaught exception message */
function classify(msg) {
  if (/MIXED_DML_OPERATION/.test(msg)) return 'mixed-dml';
  if (/LimitException/.test(msg)) return 'limit-exception';
  if (/CalloutException|timed out/i.test(msg)) return 'callout-failure';
  if (/FIELD_CUSTOM_VALIDATION_EXCEPTION/.test(msg)) return 'validation-failure';
  return 'uncaught-exception';
}

const FIX = {
  'uncaught-exception': 'Guard the value that failed (null checks, empty lists) or catch the exception where you can handle it, then add a test that reproduces this input.',
  'limit-exception': 'Bulkify: move queries and DML out of loops, query once into a Map, and process records as collections.',
  'mixed-dml': 'Do the setup-object DML (for example User) in a separate transaction: an @future or Queueable method, or System.runAs in tests.',
  'callout-failure': 'Check the endpoint and timeout, handle the failure (retry or queue for later), and keep total callout time under the transaction budget.',
  'validation-failure': 'Either the data really breaks the rule (fix the input) or the rule is too strict for this case (adjust its formula or bypass it for automation).',
};

/**
 * @param {ReturnType<import('./parse.mjs').parse>} parsed
 * @param {Partial<typeof DEFAULTS>} [options]
 */
export function diagnose(parsed, options = {}) {
  const o = { ...DEFAULTS, ...options };
  const findings = [];
  const add = (f) => findings.push(f);
  const events = parsed.events;

  /* 1. uncaught exceptions (FATAL_ERROR), placed using the last EXCEPTION_THROWN before them */
  for (const fatal of events.filter((e) => e.type === 'FATAL_ERROR')) {
    const msg = messageOf(fatal);
    let thrown = null;
    for (let k = fatal.index - 1; k >= 0; k--) if (events[k].type === 'EXCEPTION_THROWN') { thrown = events[k]; break; }
    const at = thrown ?? fatal;
    const type = classify(msg);
    const path = callPath(at);
    add({
      type,
      severity: 'error',
      what: {
        'uncaught-exception': `An exception was not caught and stopped the transaction: ${msg}`,
        'limit-exception': `A governor limit was exceeded and the transaction was stopped: ${msg}`,
        'mixed-dml': `Setup and non-setup records were changed in the same transaction, which Salesforce does not allow: ${msg}`,
        'callout-failure': `A callout failed and the exception was not handled: ${msg}`,
        'validation-failure': `A validation rule blocked the save and the error was not handled: ${msg}`,
      }[type] + (path.length ? ` (call path: ${path.join(' → ')})` : ''),
      where: whereOf(at),
      fix: FIX[type],
      evidence: [...(thrown ? ev(thrown) : []), ...ev(fatal, fatal.continuation.filter((c) => c.text.trim()).slice(0, 8))],
    });
    if (type === 'mixed-dml') {
      const dml = events.filter((e) => e.type === 'DML_BEGIN' && e.index < fatal.index);
      if (dml.length) findings[findings.length - 1].evidence.unshift(...dml.slice(-4).map((e) => ({ logLine: e.logLine, text: e.text })));
    }
  }

  /* 2. governor limits, from the usage the log reports */
  for (const [ns, items] of Object.entries(parsed.limits.final)) {
    for (const [key, it] of Object.entries(items)) {
      if (!it.max) continue;
      const share = it.used / it.max;
      if (share > 1) {
        add({ type: 'limit-exceeded', severity: 'error', what: `${it.label} went over its limit: ${it.used} of ${it.max} (namespace ${ns}).`, where: `namespace ${ns}`, fix: FIX['limit-exception'], evidence: [{ logLine: it.logLine, text: `${it.label}: ${it.used} out of ${it.max}` }], key });
      } else if (share >= o.nearLimit) {
        add({ type: 'limit-near', severity: 'warning', what: `${it.label} is close to its limit: ${it.used} of ${it.max} (${Math.round(share * 100)}%, namespace ${ns}).`, where: `namespace ${ns}`, fix: 'Find the biggest consumers (the top methods below) and reduce work per record before more data pushes this over the limit.', evidence: [{ logLine: it.logLine, text: `${it.label}: ${it.used} out of ${it.max}` }], key });
      }
    }
  }
  if (!Object.keys(parsed.limits.final).length && events.length) {
    add({ type: 'limits-missing', severity: 'info', what: parsed.truncated ? 'The log has no limit usage: it looks cut off before the summary at the end.' : 'The log has no limit usage lines, so limits could not be checked.', where: 'whole log', fix: 'Raise the Apex Profiling log level, or capture a smaller transaction so the log is not cut off.', evidence: [] });
  }

  /* 3. the same SOQL or DML statement repeated within one method: probably inside a loop */
  for (const [type, label] of [['soql', 'SOQL query'], ['dml', 'DML statement']]) {
    const groups = new Map();
    const visit = (n) => {
      if (n.kind === type) {
        const owner = [...n.event.path].reverse().find((p) => p.kind === 'method' || p.kind === 'code-unit');
        const stmt = type === 'soql' ? n.name.replace(/'[^']*'/g, "'?'").replace(/\b\d+\b/g, '?') : n.name.replace(/Rows:\d+/, '');
        const key = `${owner ? owner.name : ''}§${n.line}§${stmt}`;
        const g = groups.get(key) ?? { owner, node: n, count: 0, events: [] };
        g.count++; g.events.push(n.event);
        groups.set(key, g);
      }
      n.children.forEach(visit);
    };
    visit(parsed.tree);
    for (const g of groups.values()) {
      if (g.count < o.loopRepeats) continue;
      add({
        type: `${type}-in-loop`,
        severity: 'warning',
        what: `The same ${label} ran ${g.count} times from one place, which usually means it is inside a loop.`,
        where: whereOf(g.node.event),
        fix: type === 'soql' ? 'Query once before the loop (collect the IDs first, then one query into a Map) and look records up inside the loop.' : 'Collect the records in a list inside the loop and do one DML statement after it.',
        evidence: [g.events[0], g.events[1], g.events[g.events.length - 1]].filter(Boolean).map((e) => ({ logLine: e.logLine, text: e.text })),
        count: g.count,
      });
    }
  }

  /* 4. a trigger that starts again while it is still running */
  const seen = new Set();
  const visitTriggers = (n, open) => {
    let here = open;
    const t = triggerOf(n);
    if (t) {
      const depth = open.filter((x) => x === t).length + 1;
      if (depth > 1 && !seen.has(`${t}§${depth}`)) {
        seen.add(`${t}§${depth}`);
        const prior = findings.find((f) => f.type === 'recursive-trigger' && f.trigger === t);
        if (prior) { prior.depth = depth; prior.what = `The trigger ${t} started again while it was still running (${depth} levels deep).`; prior.evidence.push({ logLine: n.event.logLine, text: n.event.text }); if (depth >= o.triggerDepthLimit) prior.severity = 'error'; } else {
          add({ type: 'recursive-trigger', severity: depth >= o.triggerDepthLimit ? 'error' : 'warning', what: `The trigger ${t} started again while it was still running (${depth} levels deep).`, where: n.name, fix: 'Make the trigger skip records it has already handled in this transaction (a static Set of processed IDs), or stop the DML inside it that fires itself again.', evidence: [{ logLine: n.event.logLine, text: n.event.text }], trigger: t, depth });
        }
      }
      here = [...open, t];
    }
    n.children.forEach((c) => visitTriggers(c, here));
  };
  visitTriggers(parsed.tree, []);

  /* 5. Flow element errors and fault paths */
  const flowName = (e) => [...(e.path ?? [])].reverse().find((n) => n.kind === 'flow-interview' || n.kind === 'flow-create')?.name;
  for (const e of events.filter((x) => x.type === 'FLOW_ELEMENT_ERROR')) {
    const [message = '', elementType = '', elementName = ''] = e.fields;
    const flow = flowName(e);
    add({ type: 'flow-element-error', severity: 'error', what: `A Flow element failed: ${message}`, where: `${flow ? `${flow} → ` : ''}${elementName || elementType || 'unknown element'}${elementType && elementName ? ` (${elementType})` : ''}`, fix: 'Open the element in Flow Builder, check the records and values it used, and add a fault path that handles this error.', evidence: ev(e) });
  }
  for (const e of events.filter((x) => x.type === 'FLOW_ELEMENT_FAULT')) {
    const name = e.fields.filter(Boolean).slice(-1)[0] ?? 'unknown element';
    const flow = flowName(e);
    add({ type: 'flow-fault-path', severity: 'warning', what: `A Flow element failed and its fault path ran instead.`, where: `${flow ? `${flow} → ` : ''}${name}`, fix: 'The flow handled the error, but check why the element failed: the fault path may hide a real data problem.', evidence: ev(e) });
  }

  /* 6. validation rules that failed */
  for (const e of events.filter((x) => x.type === 'VALIDATION_FAIL')) {
    let rule = null; let error = null;
    for (let k = e.index - 1; k >= 0 && k > e.index - 20; k--) if (events[k].type === 'VALIDATION_RULE') { rule = events[k]; break; }
    for (let k = e.index + 1; k < events.length && k < e.index + 5; k++) if (events[k].type === 'VALIDATION_ERROR') { error = events[k]; break; }
    const ruleName = rule ? rule.fields.filter(Boolean).slice(-1)[0] : 'unknown rule';
    add({ type: 'validation-failure', severity: 'error', what: `The validation rule ${ruleName} failed${error ? `: ${messageOf(error)}` : '.'}`, where: ruleName, fix: FIX['validation-failure'], evidence: [rule, e, error].filter(Boolean).map((x) => ({ logLine: x.logLine, text: x.text })) });
  }

  /* 7. callouts: failures are found above; slow ones and the transaction's total callout time here */
  const callouts = [];
  const visitCallouts = (n) => { if (n.kind === 'callout') callouts.push(n); n.children.forEach(visitCallouts); };
  visitCallouts(parsed.tree);
  const calloutFatal = findings.some((f) => f.type === 'callout-failure');
  for (const c of callouts) {
    if (c.open || c.implicitClose) {
      if (calloutFatal) continue; // already reported, with the exception
      add({ type: 'callout-failure', severity: 'error', what: 'A callout was sent but no response was logged.', where: whereOf(c.event), fix: FIX['callout-failure'], evidence: ev(c.event) });
    } else if (c.durationNs !== null && ms(c.durationNs) >= o.slowCalloutMs) {
      add({ type: 'callout-slow', severity: 'warning', what: `A callout took ${ms(c.durationNs)} ms.`, where: whereOf(c.event), fix: 'Set an explicit timeout and consider moving slow callouts to asynchronous Apex.', evidence: ev(c.event) });
    }
  }
  const calloutTotal = callouts.reduce((s, c) => s + (c.durationNs ?? 0), 0);
  if (calloutTotal && ms(calloutTotal) >= o.calloutBudgetMs * o.nearLimit) {
    add({ type: 'callout-slow', severity: 'warning', what: `Callouts in this transaction took ${ms(calloutTotal)} ms in total, close to the ${o.calloutBudgetMs} ms allowed.`, where: 'whole transaction', fix: 'Make fewer callouts per transaction or move them to asynchronous Apex.', evidence: callouts.slice(0, 3).map((c) => ({ logLine: c.event.logLine, text: c.event.text })) });
  }

  /* 8. long-running methods */
  const slow = parsed.timings.top.filter((t) => t.kind !== 'code-unit' && ms(t.durationNs) >= o.slowMs).slice(0, o.topN);
  if (slow.length) {
    add({ type: 'long-running', severity: 'info', what: `The slowest methods: ${slow.map((t) => `${t.name.replace(/\(.*$/, '')} ${ms(t.durationNs)} ms`).join(', ')}.`, where: slow[0].name.replace(/\(.*$/, '') + (typeof slow[0].line === 'number' ? `:${slow[0].line}` : ''), fix: 'Look inside the slowest method first: loops over large collections, repeated string building and work that could be done once.', evidence: [], methods: slow.map((t) => ({ name: t.name, line: t.line, ms: ms(t.durationNs) })) });
  }

  /* 9. a log that was cut off */
  if (parsed.truncated) {
    add({ type: 'truncated', severity: 'info', what: `The log ends while ${parsed.unclosed.length || 'some'} block(s) are still open; it was probably cut off, so later problems may be missing.`, where: parsed.unclosed.filter((n) => n.kind === 'method' || n.kind === 'code-unit').map((n) => n.name.replace(/\(.*$/, '')).slice(-1)[0] ?? 'end of log', fix: 'Capture a smaller transaction or lower the log levels you do not need (logs have a maximum size).', evidence: [] });
  }

  return findings.sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]);
}
