// SPDX-License-Identifier: MIT
// Next.js App Router: app/api/mcp/route.ts. Copy portfolio-mcp into your repo (for example lib/portfolio-mcp)
// and point the imports at it. Put profile.json wherever you keep content.
import { createPortfolioMcp } from '../../../../../src/index.mjs';
import profile from '../../../../../example/profile.json';

const handler = createPortfolioMcp({ profile });

export const dynamic = 'force-dynamic'; // every POST is a fresh, stateless exchange
export const GET = handler;
export const POST = handler;
export const OPTIONS = handler;
