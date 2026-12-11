// SPDX-License-Identifier: MIT
// calibrate(): before trusting a check, run it on answers you know are good and on answers you broke on
// purpose (mutants). A trustworthy check passes every good answer, fails every mutant, and says the same
// thing every time it is asked.
//
// Each candidate is checked `repeats` times. Its result:
//   pass     every run passed
//   fail     every run failed (a thrown error counts as a fail, with the message as detail)
//   mixed    the runs disagreed, or some timed out: the check is not reliable on this candidate
//   timeout  every run timed out
// Status, worst first: blind (more mutants passed than minCatchRate allows; by default, any one),
// over-strict (a good answer failed), flaky (any mixed or timed-out candidate), trusted.

/** @typedef {{ pass: boolean, detail?: string }} Verdict */
/** @typedef {(candidate: any, ctx: { signal: AbortSignal, id: string, run: number }) => boolean | Verdict | Promise<boolean | Verdict>} Check */

export const STATUSES = Object.freeze(['trusted', 'blind', 'over-strict', 'flaky']);

/** @param {unknown} v @returns {Verdict} */
function normalise(v) {
  if (typeof v === 'boolean') return { pass: v };
  if (v && typeof v === 'object' && typeof v.pass === 'boolean') return { pass: v.pass, ...(v.detail !== undefined ? { detail: String(v.detail) } : {}) };
  throw new TypeError('a check must return true/false or { pass: boolean, detail? }');
}

/** run one check with a time limit; the signal tells adapters to stop (kill a process, cancel a request) */
async function runOnce(check, candidate, id, run, timeoutMs) {
  const ac = new AbortController();
  let timer;
  const timeout = new Promise((resolve) => { timer = setTimeout(() => { ac.abort(new Error('timeout')); resolve({ verdict: 'timeout', detail: `no answer within ${timeoutMs} ms` }); }, timeoutMs); });
  const attempt = (async () => {
    try {
      const v = normalise(await check(candidate, { signal: ac.signal, id, run }));
      return { verdict: v.pass ? 'pass' : 'fail', ...(v.detail !== undefined ? { detail: v.detail } : {}) };
    } catch (e) {
      if (e instanceof TypeError && /a check must return/.test(e.message)) throw e;
      return { verdict: 'fail', detail: `threw: ${e?.message ?? e}`, threw: true };
    }
  })();
  try { return await Promise.race([attempt, timeout]); } finally { clearTimeout(timer); }
}

/**
 * @param {unknown} input
 * @returns {string[]} problems with the calibration input itself
 */
export function validateInput(input) {
  const out = [];
  if (!input || typeof input !== 'object') return ['calibrate needs { check, goods, mutants }'];
  const { check, goods, mutants, repeats = 3, timeoutMs = 10000, minCatchRate = 1 } = /** @type {any} */ (input);
  if (typeof check !== 'function') out.push('check must be a function');
  const ids = new Set();
  for (const [name, list, needWhy] of [['goods', goods, false], ['mutants', mutants, true]]) {
    if (!Array.isArray(list) || !list.length) { out.push(`${name} must be a non-empty list`); continue; }
    list.forEach((c, i) => {
      if (!c || typeof c !== 'object') { out.push(`${name}[${i}] must be an object`); return; }
      if (typeof c.id !== 'string' || !c.id) out.push(`${name}[${i}].id must be a non-empty string`);
      else if (ids.has(c.id)) out.push(`duplicate id "${c.id}"`);
      else ids.add(c.id);
      if (!('candidate' in c)) out.push(`${name}[${i}] has no candidate`);
      if (needWhy && (typeof c.why !== 'string' || !c.why)) out.push(`mutants[${i}].why must say what was broken`);
    });
  }
  if (!Number.isInteger(repeats) || repeats < 1) out.push('repeats must be a whole number of at least 1');
  if (!(typeof timeoutMs === 'number' && timeoutMs > 0)) out.push('timeoutMs must be a number above 0');
  if (!(typeof minCatchRate === 'number' && minCatchRate >= 0 && minCatchRate <= 1)) out.push('minCatchRate must be between 0 and 1');
  return out;
}

const final = (verdicts) => {
  const set = new Set(verdicts);
  if (set.size === 1) return verdicts[0];
  return 'mixed';
};

/**
 * @param {{ check: Check, goods: Array<{ id: string, candidate: any }>, mutants: Array<{ id: string, candidate: any, why: string }>, repeats?: number, timeoutMs?: number, minCatchRate?: number, onResult?: (r: object) => void }} input
 */
export async function calibrate(input) {
  const problems = validateInput(input);
  if (problems.length) throw new TypeError(`calibrate: ${problems.join('; ')}`);
  const { check, goods, mutants, repeats = 3, timeoutMs = 10000, minCatchRate = 1, onResult } = input;
  const results = [];
  for (const [kind, list] of [['good', goods], ['mutant', mutants]]) {
    for (const c of list) {
      const runs = [];
      for (let run = 0; run < repeats; run++) runs.push(await runOnce(check, c.candidate, c.id, run, timeoutMs));
      const r = {
        id: c.id,
        kind,
        ...(kind === 'mutant' ? { why: c.why } : {}),
        verdicts: runs.map((x) => x.verdict),
        result: final(runs.map((x) => x.verdict)),
        ...(runs.some((x) => x.detail !== undefined) ? { detail: runs.find((x) => x.detail !== undefined).detail } : {}),
      };
      results.push(r);
      onResult?.(r);
    }
  }
  const muts = results.filter((r) => r.kind === 'mutant');
  const caught = muts.filter((r) => r.result === 'fail').length;
  const catchRate = caught / muts.length;
  const blind = muts.filter((r) => r.result === 'pass').map((r) => r.id);
  const falseRejects = results.filter((r) => r.kind === 'good' && r.result === 'fail').map((r) => r.id);
  const flaky = results.filter((r) => r.result === 'mixed').map((r) => r.id);
  const timeouts = results.filter((r) => r.verdicts.includes('timeout')).map((r) => r.id);
  /* blind: more mutants pass cleanly than minCatchRate allows (with the default 1, any one). A mutant that
     passes only some of the time is flaky, not blind. */
  const problemsFound = [];
  if (blind.length && blind.length / muts.length > 1 - minCatchRate + 1e-12) problemsFound.push('blind');
  if (falseRejects.length) problemsFound.push('over-strict');
  if (flaky.length || timeouts.length) problemsFound.push('flaky');
  const status = problemsFound[0] ?? 'trusted';
  return {
    status,
    problems: problemsFound,
    catchRate,
    minCatchRate,
    mutants: muts.length,
    caught,
    goods: results.length - muts.length,
    blind,
    falseRejects,
    flaky,
    timeouts,
    repeats,
    results,
  };
}
