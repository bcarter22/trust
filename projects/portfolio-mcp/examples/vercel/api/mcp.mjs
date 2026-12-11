// SPDX-License-Identifier: MIT
// Vercel Function (any framework, or none): api/mcp.mjs answers at /api/mcp.
// Vercel runs a default export with a fetch(request) method as a web-standard handler.
import { createPortfolioMcp } from '../../../src/index.mjs';
import profile from '../../../example/profile.json' with { type: 'json' };

const handler = createPortfolioMcp({ profile });

export default { fetch: handler };
