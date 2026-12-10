// SPDX-License-Identifier: FSL-1.1-MIT
// Shared stand-ins for the guard tests. No network: fetch is replaced by these.
import { readFileSync } from 'node:fs';
import { GMAIL_ORIGIN } from '../src/readonly-get.ts';

/** The one allowlisted path shape (made-up account key and message id). */
export const GOOD = '/mail/u/0/?ik=1a2b3c4d5e&view=att&th=18fa000000000001&attid=0&disp=comp&safe=1&zw';

/** A stand-in Response: the fields gmailReadOnlyGet reads, and a record of whether the body was cancelled. */
export function fakeResponse({ url = GMAIL_ORIGIN + GOOD, redirected = false, status = 200, chunks = ['Received: x\r\n\r\nbody'], headers = {} } = {}) {
  const state = { cancelled: false };
  const enc = new TextEncoder();
  const queue = [...chunks];
  const body = new ReadableStream({
    pull(ctl) {
      const next = queue.shift();
      if (next === undefined) ctl.close();
      else ctl.enqueue(typeof next === 'string' ? enc.encode(next) : next);
    },
    cancel() {
      state.cancelled = true;
    },
  });
  return { res: { url, redirected, status, ok: status >= 200 && status < 300, headers: new Headers(headers), body }, state };
}

/**
 * A fixture page reduced to what the raw-header reader looks at: document.scripts, each with
 * `src` and `textContent`. Parsed from an HTML file with a plain regular expression (no DOM).
 */
export function fixtureDocument(file) {
  const html = readFileSync(new URL(`./fixtures/${file}`, import.meta.url), 'utf8');
  const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)].map((m) => ({
    src: /\bsrc="([^"]*)"/.exec(m[1])?.[1] ?? '',
    textContent: m[2],
  }));
  return { scripts };
}
