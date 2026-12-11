// SPDX-License-Identifier: MIT
// Netlify Function: netlify/functions/mcp.mjs, served at /api/mcp by the config below.
// Netlify calls the default export with a web-standard Request and expects a Response.
import { createPortfolioMcp } from '../../../../src/index.mjs';
import profile from '../../../../example/profile.json' with { type: 'json' };

const handler = createPortfolioMcp({ profile });

export default (request) => handler(request);
export const config = { path: '/api/mcp' };
