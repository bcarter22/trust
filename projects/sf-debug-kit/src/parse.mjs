// SPDX-License-Identifier: MIT
// parse(): read an Apex/Flow debug log into a header, events, an execution tree, limit usage and timings.
// Written from Salesforce's public description of the format (see SOURCES.md):
//   header      "<api version> <CATEGORY>,<LEVEL>;<CATEGORY>,<LEVEL>;..."
//   event line  "HH:mm:ss.SSS (<nanoseconds since the request started>)|<EVENT_IDENTIFIER>|<field>|<field>..."
//   fields      often start with a line number "[42]", or "[EXTERNAL]" when it can't be located
// Lines that don't start with a timestamp continue the event above them (stack traces, multi-line debug
// output, limit usage). Unknown event types are kept as they are. parse() never throws on log text.

const EVENT = /^(\d{1,2}:\d{2}:\d{2}(?:\.\d{1,3})?) \((\d+)\)\|([A-Za-z0-9_]+)(?:\|(.*))?$/;
const LOOKS_LIKE_EVENT = /^\d{1,2}:\d{2}:/;
const HEADER = /^(\d+\.\d+)\s+([A-Z_]+,[A-Z]+(?:;[A-Z_]+,[A-Z]+)*;?)\s*$/;
const LINE_REF = /^\[(\d+|EXTERNAL)\](.*)$/;

/** event types this parser understands; anything else is kept with known: false */
export const KNOWN_EVENTS = new Set([
  'USER_INFO', 'EXECUTION_STARTED', 'EXECUTION_FINISHED', 'CODE_UNIT_STARTED', 'CODE_UNIT_FINISHED',
  'METHOD_ENTRY', 'METHOD_EXIT', 'CONSTRUCTOR_ENTRY', 'CONSTRUCTOR_EXIT', 'SYSTEM_METHOD_ENTRY', 'SYSTEM_METHOD_EXIT',
  'SOQL_EXECUTE_BEGIN', 'SOQL_EXECUTE_END', 'DML_BEGIN', 'DML_END', 'EXCEPTION_THROWN', 'FATAL_ERROR',
  'USER_DEBUG', 'VARIABLE_ASSIGNMENT', 'HEAP_ALLOCATE', 'STATEMENT_EXECUTE', 'LIMIT_USAGE', 'LIMIT_USAGE_FOR_NS',
  'CUMULATIVE_LIMIT_USAGE', 'CUMULATIVE_LIMIT_USAGE_END', 'CALLOUT_REQUEST', 'CALLOUT_RESPONSE',
  'VALIDATION_RULE', 'VALIDATION_FORMULA', 'VALIDATION_PASS', 'VALIDATION_FAIL', 'VALIDATION_ERROR',
  'FLOW_CREATE_INTERVIEW_BEGIN', 'FLOW_CREATE_INTERVIEW_END', 'FLOW_START_INTERVIEW_BEGIN', 'FLOW_START_INTERVIEW_END',
  'FLOW_ELEMENT_BEGIN', 'FLOW_ELEMENT_END', 'FLOW_ELEMENT_DEFERRED', 'FLOW_ELEMENT_ERROR', 'FLOW_ELEMENT_FAULT',
  'FLOW_BULK_ELEMENT_BEGIN', 'FLOW_BULK_ELEMENT_END', 'ENTERING_MANAGED_PKG', 'SAVEPOINT_RESET',
]);

/* events that open and close a node in the execution tree */
const OPEN = {
  EXECUTION_STARTED: 'execution', CODE_UNIT_STARTED: 'code-unit', METHOD_ENTRY: 'method', CONSTRUCTOR_ENTRY: 'constructor',
  SOQL_EXECUTE_BEGIN: 'soql', DML_BEGIN: 'dml', CALLOUT_REQUEST: 'callout',
  FLOW_START_INTERVIEW_BEGIN: 'flow-interview', FLOW_CREATE_INTERVIEW_BEGIN: 'flow-create', FLOW_ELEMENT_BEGIN: 'flow-element',
  FLOW_BULK_ELEMENT_BEGIN: 'flow-element',
};
const CLOSE = {
  EXECUTION_FINISHED: 'execution', CODE_UNIT_FINISHED: 'code-unit', METHOD_EXIT: 'method', CONSTRUCTOR_EXIT: 'constructor',
  SOQL_EXECUTE_END: 'soql', DML_END: 'dml', CALLOUT_RESPONSE: 'callout',
  FLOW_START_INTERVIEW_END: 'flow-interview', FLOW_CREATE_INTERVIEW_END: 'flow-create', FLOW_ELEMENT_END: 'flow-element',
  FLOW_BULK_ELEMENT_END: 'flow-element',
};

/** the limit names a log reports, mapped to short keys (unknown names keep their label) */
const LIMIT_KEYS = [
  [/SOQL queries/i, 'soqlQueries'], [/query rows/i, 'queryRows'], [/SOSL queries/i, 'soslQueries'],
  [/DML statements/i, 'dmlStatements'], [/DML rows/i, 'dmlRows'], [/CPU time/i, 'cpuTime'], [/heap size/i, 'heapSize'],
  [/callouts/i, 'callouts'], [/future calls/i, 'futureCalls'], [/queueable/i, 'queueableJobs'],
];
export function limitKey(label) {
  for (const [re, key] of LIMIT_KEYS) if (re.test(label)) return key;
  return label;
}

/** split fields, separating a leading "[42]" line reference even when no pipe follows it */
function splitFields(rest) {
  if (rest === undefined || rest === '') return { line: null, fields: [] };
  const fields = rest.split('|');
  let line = null;
  const m = LINE_REF.exec(fields[0]);
  if (m) {
    line = m[1] === 'EXTERNAL' ? 'EXTERNAL' : Number(m[1]);
    if (m[2]) fields[0] = m[2]; else fields.shift();
  }
  return { line, fields };
}

/** a short display name for a node, from its event's fields */
function nameOf(kind, e) {
  const f = e.fields.filter((x) => x !== '');
  if (kind === 'soql') return f[f.length - 1] ?? '';
  if (kind === 'dml') return f.join(' ');
  if (kind === 'code-unit') {
    const descriptive = f.find((x) => / trigger event /.test(x));
    if (descriptive) return descriptive;
    const nonRef = f.filter((x) => !x.startsWith('__sfdc_trigger/'));
    return nonRef[nonRef.length - 1] ?? f[f.length - 1] ?? '';
  }
  return f[f.length - 1] ?? '';
}

/** which trigger a code unit is, if it is one: "OrderTrigger on Order__c trigger event BeforeInsert" or "__sfdc_trigger/OrderTrigger" */
export function triggerOf(node) {
  if (node.kind !== 'code-unit') return null;
  const ref = node.event.fields.find((x) => x.startsWith('__sfdc_trigger/'));
  if (ref) return ref.slice('__sfdc_trigger/'.length);
  const m = /^(\S+) on \S+ trigger event/.exec(node.name);
  return m ? m[1] : null;
}

/**
 * @param {string} text
 * @returns {import('../index.d.ts').ParsedLog}
 */
export function parse(text) {
  const lines = String(text ?? '').split(/\r?\n/);
  const header = { apiVersion: null, levels: {} };
  const events = [];
  const preamble = [];
  const problems = [];
  let current = null;
  lines.forEach((raw, i) => {
    const lineNo = i + 1;
    if (!header.apiVersion && !events.length) {
      const h = HEADER.exec(raw.trim());
      if (h) {
        header.apiVersion = h[1];
        for (const pair of h[2].split(';').filter(Boolean)) { const [c, l] = pair.split(','); header.levels[c] = l; }
        return;
      }
    }
    const m = EVENT.exec(raw);
    if (m) {
      const { line, fields } = splitFields(m[4]);
      current = { index: events.length, logLine: lineNo, time: m[1], ns: Number(m[2]), type: m[3], known: KNOWN_EVENTS.has(m[3]), line, fields, text: raw, continuation: [] };
      events.push(current);
    } else if (LOOKS_LIKE_EVENT.test(raw)) {
      current = { index: events.length, logLine: lineNo, time: null, ns: null, type: 'UNPARSED', known: false, line: null, fields: [], text: raw, continuation: [] };
      events.push(current);
      problems.push({ logLine: lineNo, problem: 'line starts like an event but does not match the event format' });
    } else if (current) {
      current.continuation.push({ logLine: lineNo, text: raw });
    } else if (raw.trim()) {
      preamble.push({ logLine: lineNo, text: raw });
    }
  });

  /* execution tree */
  const root = { kind: 'root', name: 'log', children: [], events: [], startNs: null, endNs: null, open: false, depth: 0 };
  const stack = [root];
  let lastNs = null;
  for (const e of events) {
    if (e.ns !== null) lastNs = e.ns;
    const top = stack[stack.length - 1];
    e.path = stack.slice(1);
    if (OPEN[e.type]) {
      const kind = OPEN[e.type];
      const node = { kind, name: nameOf(kind, e), line: e.line, event: e, children: [], events: [], startNs: e.ns, endNs: null, open: true, depth: stack.length, parent: top };
      top.children.push(node);
      stack.push(node);
    } else if (CLOSE[e.type]) {
      const kind = CLOSE[e.type];
      let at = -1;
      for (let k = stack.length - 1; k > 0; k--) if (stack[k].kind === kind) { at = k; break; }
      if (at < 0) { problems.push({ logLine: e.logLine, problem: `${e.type} with nothing open to close` }); top.events.push(e); continue; }
      /* anything still open inside the node being closed ends here too, without its own close line */
      while (stack.length > at) {
        const n = stack.pop();
        n.endNs = e.ns;
        n.open = false;
        if (stack.length === at) n.closeEvent = e; else n.implicitClose = true;
      }
    } else {
      top.events.push(e);
    }
  }
  const unclosed = stack.slice(1);
  for (const n of unclosed) { n.endNs = lastNs; n.open = true; }
  const walk = (n, fn) => { fn(n); n.children.forEach((c) => walk(c, fn)); };
  walk(root, (n) => { if (n !== root) n.durationNs = n.startNs !== null && n.endNs !== null ? Math.max(0, n.endNs - n.startNs) : null; });

  /* limit usage: "<name>: <used> out of <max>" lines under LIMIT_USAGE events */
  const limits = { snapshots: [], final: {} };
  for (const e of events) {
    if (e.type !== 'LIMIT_USAGE_FOR_NS' && e.type !== 'LIMIT_USAGE') continue;
    const namespace = e.fields.find((x) => x.trim()) ?? '(default)';
    const items = {};
    for (const c of [{ text: e.fields.join('|'), logLine: e.logLine }, ...e.continuation]) {
      const lm = /^\s*(.+?):\s*([\d,]+)\s+out of\s+([\d,]+)/.exec(c.text);
      if (!lm) continue;
      const [used, max] = [Number(lm[2].replace(/,/g, '')), Number(lm[3].replace(/,/g, ''))];
      items[limitKey(lm[1].trim())] = { label: lm[1].trim(), used, max, logLine: c.logLine };
    }
    if (Object.keys(items).length) {
      limits.snapshots.push({ namespace, logLine: e.logLine, items });
      limits.final[namespace] = { ...(limits.final[namespace] ?? {}), ...items };
    }
  }

  /* timings */
  const timed = events.filter((e) => e.ns !== null);
  const methods = [];
  walk(root, (n) => { if ((n.kind === 'method' || n.kind === 'code-unit' || n.kind === 'constructor') && n.durationNs !== null) methods.push(n); });
  methods.sort((a, b) => b.durationNs - a.durationNs || a.event.index - b.event.index);
  const timings = {
    totalNs: timed.length ? timed[timed.length - 1].ns - timed[0].ns : 0,
    top: methods.slice(0, 10).map((n) => ({ kind: n.kind, name: n.name, line: n.line, durationNs: n.durationNs, open: n.open })),
  };

  const executionFinished = events.some((e) => e.type === 'EXECUTION_FINISHED');
  const truncated = unclosed.length > 0 || (events.some((e) => e.type === 'EXECUTION_STARTED') && !executionFinished);
  return {
    source: String(text ?? ''), header, preamble, events, tree: root, limits, timings, problems,
    truncated, unclosed: unclosed.map((n) => ({ kind: n.kind, name: n.name, line: n.line })),
    unknownTypes: [...new Set(events.filter((e) => !e.known && e.type !== 'UNPARSED').map((e) => e.type))],
  };
}
