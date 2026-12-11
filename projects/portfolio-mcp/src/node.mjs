// SPDX-License-Identifier: MIT
// Plain Node http adapter: wraps a (Request) => Response handler as an http.createServer listener.
//   import { createServer } from 'node:http';
//   createServer(toNodeListener(handler, { path: '/mcp' })).listen(8787);

const MAX_BODY = 1024 * 1024; // 1 MB: an MCP request is a few kilobytes

/**
 * @param {(request: Request) => Promise<Response>} handler
 * @param {{ path?: string }} [opts] only this path is served; anything else is 404
 * @returns {(req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse) => Promise<void>}
 */
export function toNodeListener(handler, { path = '/mcp' } = {}) {
  return async (req, res) => {
    try {
      const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);
      if (url.pathname !== path) { res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end('not found\n'); return; }
      const chunks = []; let size = 0;
      for await (const c of req) {
        size += c.length;
        if (size > MAX_BODY) { res.writeHead(413, { 'content-type': 'text/plain; charset=utf-8' }).end('request too large\n'); return; }
        chunks.push(c);
      }
      const headers = new Headers();
      for (const [k, v] of Object.entries(req.headers)) if (v !== undefined) headers.set(k, Array.isArray(v) ? v.join(', ') : v);
      const method = req.method ?? 'GET';
      const body = method === 'GET' || method === 'HEAD' || !chunks.length ? undefined : Buffer.concat(chunks);
      const response = await handler(new Request(url, { method, headers, body }));
      res.writeHead(response.status, Object.fromEntries(response.headers));
      res.end(response.body ? Buffer.from(await response.arrayBuffer()) : undefined);
    } catch {
      if (!res.headersSent) res.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('internal error\n');
    }
  };
}
