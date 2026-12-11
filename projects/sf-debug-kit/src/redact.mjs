// SPDX-License-Identifier: MIT
// redact(): take org data out of a debug log before it leaves your machine.
// Replaced with stable placeholders, so the same value always gets the same placeholder and the
// structure of the log still reads (ID-1 updated, then ID-1 queried again):
//   - record and org IDs (15 or 18 letters and digits)
//   - email addresses (Salesforce usernames are email-shaped, so this covers them too)
//   - IPv4 and IPv6 addresses
//   - the user fields of USER_INFO lines
//   - the text of USER_DEBUG lines and the values of VARIABLE_ASSIGNMENT lines, including continuation lines
//   - request and response content of CALLOUT_REQUEST / CALLOUT_RESPONSE lines (headers and bodies)
//   - literal values in SOQL: quoted strings, numbers and dates after comparisons
// It is pattern-based. Review a packet before you share it.

const EVENT = /^(\d{1,2}:\d{2}:\d{2}(?:\.\d{1,3})? \(\d+\)\|)([A-Za-z0-9_]+)((?:\|.*)?)$/;
const LOOKS_LIKE_EVENT = /^\d{1,2}:\d{2}:/;
/* 15 or 18 letters/digits with at least two digits and one letter: the shape of a Salesforce ID */
const ID = /(?<![A-Za-z0-9_.\-/@])(?=[A-Za-z0-9]*\d[A-Za-z0-9]*\d)(?=[A-Za-z0-9]*[A-Za-z])(?:[A-Za-z0-9]{18}|[A-Za-z0-9]{15})(?![A-Za-z0-9_@])/g;
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/g;
const IPV4 = /(?<![\d.])(?:25[0-5]|2[0-4]\d|1?\d?\d)(?:\.(?:25[0-5]|2[0-4]\d|1?\d?\d)){3}(?![\d.])/g;
const IPV6 = /(?<![0-9A-Fa-f:])(?:[0-9A-Fa-f]{1,4}:){7}[0-9A-Fa-f]{1,4}(?![0-9A-Fa-f:])|(?<![0-9A-Fa-f:])(?:[0-9A-Fa-f]{1,4}:){1,6}:(?:[0-9A-Fa-f]{1,4}:){0,5}[0-9A-Fa-f]{1,4}(?![0-9A-Fa-f:])/g;
/* SOQL literals: quoted strings anywhere in a query; numbers and date literals after a comparison operator or IN ( */
const SOQL_STRING = /'(?:[^'\\]|\\.)*'/g;
const SOQL_VALUE = /((?:=|!=|<>|<=|>=|<|>|\bLIKE|\bIN\s*\(|,)\s*)(-?\d{4}-\d{2}-\d{2}(?:T[\d:.]+Z?)?|-?\d+(?:\.\d+)?)(?=[\s),]|$)/gi;

/** events whose user-supplied fields are dropped (index = first field to keep after the line ref) */
const VALUE_EVENTS = {
  USER_DEBUG: { keep: 1, label: 'DEBUG VALUE' }, // [line]|LEVEL|message
  VARIABLE_ASSIGNMENT: { keep: 1, label: 'VALUE', tail: 1 }, // [line]|name|value|address
  USER_INFO: { keep: 0, label: 'USER' },
  CALLOUT_REQUEST: { keep: 0, label: 'CALLOUT CONTENT' },
  CALLOUT_RESPONSE: { keep: 0, label: 'CALLOUT CONTENT' },
  VALIDATION_FORMULA: { keep: 1, label: 'FIELD VALUES' }, // formula|values
};
const SOQL_EVENTS = new Set(['SOQL_EXECUTE_BEGIN', 'SOQL_EXECUTE_EXPLAIN']);

/**
 * @param {{ keep?: string[], keepPatterns?: RegExp[] }} [options] values that are never replaced
 */
export function createRedactor({ keep = [], keepPatterns = [] } = {}) {
  const maps = new Map();
  const counts = {};
  const keepSet = new Set(keep);
  const kept = (v) => keepSet.has(v) || keepPatterns.some((re) => { re.lastIndex = 0; return re.test(v); });
  const token = (kind, value) => {
    if (kept(value)) return value;
    if (!maps.has(kind)) maps.set(kind, new Map());
    const m = maps.get(kind);
    if (!m.has(value)) m.set(value, `«${kind}-${m.size + 1}»`);
    counts[kind] = (counts[kind] ?? 0) + 1;
    return m.get(value);
  };
  const flat = (label) => { counts[label] = (counts[label] ?? 0) + 1; return `«${label}»`; };

  /** patterns that apply to any text */
  const general = (s) => String(s)
    .replace(EMAIL, (v) => token('EMAIL', v))
    .replace(IPV6, (v) => token('IP', v))
    .replace(IPV4, (v) => token('IP', v))
    .replace(ID, (v) => token('ID', v));
  const soql = (q) => q
    .replace(SOQL_STRING, (v) => (kept(v.slice(1, -1)) ? v : `'${flat('LITERAL')}'`))
    .replace(SOQL_VALUE, (all, op, v) => (kept(v) ? all : `${op}${flat('LITERAL')}`));

  let inValueBlock = null;
  /** redact one log line; continuation lines of a value event are dropped too */
  const line = (raw) => {
    const m = EVENT.exec(raw);
    if (!m) {
      if (LOOKS_LIKE_EVENT.test(raw)) { inValueBlock = null; return general(raw); }
      if (inValueBlock) return raw.trim() ? flat(inValueBlock) : raw;
      return /\bSELECT\b/i.test(raw) ? general(soql(raw)) : general(raw);
    }
    const [, stamp, type, rest] = m;
    inValueBlock = null;
    const spec = VALUE_EVENTS[type];
    if (spec) {
      const fields = rest.split('|').slice(1);
      const lineRef = /^\[(\d+|EXTERNAL)\]/.test(fields[0] ?? '') ? [fields.shift()] : [];
      const keepCount = spec.keep;
      const tail = spec.tail ? fields.slice(fields.length - spec.tail) : [];
      const head = fields.slice(0, keepCount);
      const hadValue = fields.length > keepCount + tail.length;
      inValueBlock = spec.label;
      const parts = [...lineRef, ...head.map(general), ...(hadValue ? [flat(spec.label)] : []), ...tail.map(general)];
      return `${stamp}${type}${parts.length ? `|${parts.join('|')}` : ''}`;
    }
    if (SOQL_EVENTS.has(type)) return `${stamp}${type}${general(soql(rest))}`;
    return `${stamp}${type}${general(/\bSELECT\b/i.test(rest) ? soql(rest) : rest)}`;
  };

  return {
    /** redact a whole log */
    text: (t) => { inValueBlock = null; return String(t ?? '').split(/(\r?\n)/).map((p) => (/^\r?\n$/.test(p) ? p : line(p))).join(''); },
    /** redact a single log line (no continuation state) */
    line: (l) => { inValueBlock = null; const out = line(l); inValueBlock = null; return out; },
    /** redact free text such as a finding's message (IDs, emails, IPs, SOQL literals) */
    free: (s) => general(/\bSELECT\b/i.test(s) ? soql(s) : s),
    summary: () => ({ ...counts }),
  };
}

/**
 * @param {string} text
 * @param {{ keep?: string[], keepPatterns?: RegExp[] }} [options]
 */
export function redact(text, options) {
  return createRedactor(options).text(text);
}
