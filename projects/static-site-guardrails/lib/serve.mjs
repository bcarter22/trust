#!/usr/bin/env node
// SPDX-License-Identifier: MIT
// A tiny static file server for local checks. Listens on 127.0.0.1 only.
//
//   node lib/serve.mjs <folder> <port>
//
// "/" and "/name/" serve index.html. Paths that would leave the folder get 404.

import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';

export const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.woff2': 'font/woff2',
  '.webmanifest': 'application/manifest+json',
};

/** Map a URL path to a file inside root, or null if it would escape root. */
export function resolveFile(root, urlPath) {
  let p;
  try {
    p = decodeURIComponent(urlPath.split('?')[0].split('#')[0]);
  } catch {
    return null;
  }
  if (p.includes('\0')) return null;
  if (p.endsWith('/')) p += 'index.html';
  const base = resolve(root);
  const full = resolve(join(base, p));
  if (full !== base && !full.startsWith(base + sep)) return null;
  return full;
}

/** Start serving root on 127.0.0.1:port. Resolves to the http.Server once listening. */
export function serve(root, port) {
  const server = createServer(async (req, res) => {
    const file = resolveFile(root, req.url || '/');
    try {
      if (!file) throw new Error('outside root');
      let target = file;
      if ((await stat(target)).isDirectory()) target = join(target, 'index.html');
      const body = await readFile(target);
      res.writeHead(200, { 'content-type': TYPES[extname(target).toLowerCase()] || 'application/octet-stream' });
      res.end(req.method === 'HEAD' ? undefined : body);
    } catch {
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('not found');
    }
  });
  return new Promise((ok, fail) => {
    server.once('error', fail);
    server.listen(port, '127.0.0.1', () => ok(server));
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [root, port] = process.argv.slice(2);
  if (!root || !port) {
    console.error('usage: node lib/serve.mjs <folder> <port>');
    process.exit(2);
  }
  await serve(root, Number(port));
  console.log(`serving ${root} on http://127.0.0.1:${port}/`);
}
