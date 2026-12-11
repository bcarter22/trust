// SPDX-License-Identifier: MIT
// /.well-known/mcp/server.json: a registry-style description of the server, so tools that look for one
// can find the endpoint. Same shape as an entry in the MCP registry (name, description, version, remotes).
import { registryName } from './profile.mjs';
import { SERVER_VERSION } from './server.mjs';

export const SERVER_SCHEMA = 'https://static.modelcontextprotocol.io/schemas/2025-09-29/server.schema.json';

/**
 * @param {import('../index.d.ts').Profile} profile
 * @returns {object}
 */
export function renderServerJson(profile) {
  return {
    $schema: SERVER_SCHEMA,
    name: registryName(profile),
    title: `${profile.name}: portfolio`,
    description: `Read-only MCP server: ${profile.name}'s profile, projects, availability and contact details.`.slice(0, 100),
    version: SERVER_VERSION,
    websiteUrl: profile.server.connectPage,
    remotes: [{ type: 'streamable-http', url: profile.server.url }],
  };
}
