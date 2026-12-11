// SPDX-License-Identifier: MIT
export { createPoliteFetcher, parseRetryAfter, DEFAULTS } from './lib/fetcher.mjs';
export { PoliteFetchBlocked, PoliteFetchConfigError } from './lib/errors.mjs';
export { parseRobots, matchRobots, selectGroup, normalizePath, patternMatches, pathOf, MAX_ROBOTS_BYTES, PRODUCT_TOKEN } from './lib/robots.mjs';
export { buildUserAgent, IMPERSONATION } from './lib/user-agent.mjs';
