// SPDX-License-Identifier: MIT
// Plain Node: node examples/node-http/server.mjs, then add http://localhost:8787/mcp in your MCP client.
// Put it behind HTTPS (a reverse proxy) before you share the URL.
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { createPortfolioMcp } from '../../src/index.mjs';
import { toNodeListener } from '../../src/node.mjs';

const profile = JSON.parse(readFileSync(new URL('../../example/profile.json', import.meta.url), 'utf8'));
const handler = createPortfolioMcp({ profile });
const port = Number(process.env.PORT || 8787);

createServer(toNodeListener(handler, { path: '/mcp' })).listen(port, '127.0.0.1', () => {
  console.log(`portfolio MCP server on http://localhost:${port}/mcp`);
});
