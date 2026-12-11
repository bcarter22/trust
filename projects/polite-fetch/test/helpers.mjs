// SPDX-License-Identifier: MIT
// Local HTTP "hosts" for the tests. Each listens on 127.0.0.1 (and ::1 when available, so the name
// "localhost" also reaches it) on its own port, and logs every request it receives. Nothing leaves
// the machine.
import { createServer } from 'node:http';
import { performance } from 'node:perf_hooks';
import { createPoliteFetcher } from '../lib/fetcher.mjs';

export const UA = 'TestBot/1.0';
export const CONTACT = 'https://example.test/testbot';

/** A fetcher with fast test-friendly defaults. */
export const fetcher = (opts = {}) => createPoliteFetcher({ userAgent: UA, contactUrl: CONTACT, minDelayMs: 0, timeoutMs: 5000, ...opts });

/**
 * @param {Record<string, any>} routes path -> string body (200), { status, headers, body, delayMs }, or (req, res) => void
 */
export async function host(routes = {}) {
  const log = [];
  let inFlight = 0;
  let maxInFlight = 0;
  const handler = async (req, res) => {
    inFlight++;
    maxInFlight = Math.max(maxInFlight, inFlight);
    const path = req.url;
    let reqBody = '';
    for await (const c of req) reqBody += c;
    log.push({ path, method: req.method, t: performance.now(), ua: req.headers['user-agent'], auth: req.headers.authorization ?? null, body: reqBody, host: req.headers.host });
    const done = () => { inFlight--; };
    res.on('finish', done);
    res.on('close', () => { if (!res.writableFinished) done(); });
    const r = routes[path] ?? routes[path.split('?')[0]] ?? (path === '/robots.txt' ? { status: 404 } : 'ok');
    if (typeof r === 'function') return r(req, res);
    const spec = typeof r === 'string' ? { body: r } : r;
    if (spec.delayMs) await new Promise((ok) => setTimeout(ok, spec.delayMs));
    res.writeHead(spec.status ?? 200, { 'content-type': 'text/plain', ...spec.headers });
    res.end(spec.body ?? '');
  };
  const v4 = createServer(handler);
  await new Promise((ok) => v4.listen(0, '127.0.0.1', ok));
  const port = v4.address().port;
  const v6 = createServer(handler);
  await new Promise((ok) => {
    v6.once('error', () => ok());
    v6.listen(port, '::1', ok);
  });
  return {
    port,
    origin: `http://127.0.0.1:${port}`,
    localhost: `http://localhost:${port}`,
    routes,
    log,
    hits: (path) => log.filter((l) => l.path === path).length,
    maxInFlight: () => maxInFlight,
    close: () => Promise.all([v4, v6].map((s) => new Promise((ok) => (s.listening ? s.close(() => ok()) : ok())))),
  };
}

/** A port with nothing listening on it. */
export async function deadPort() {
  const s = createServer();
  await new Promise((ok) => s.listen(0, '127.0.0.1', ok));
  const port = s.address().port;
  await new Promise((ok) => s.close(ok));
  return `http://127.0.0.1:${port}`;
}

export const robots = (text) => ({ body: text, headers: { 'content-type': 'text/plain' } });
