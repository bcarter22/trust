// SPDX-License-Identifier: MIT
// llms.txt, server.json, the connect page and the profile schema all agree with the server config.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPortfolioMcp, renderLlmsTxt, renderServerJson, renderConnectHtml, registryName, SERVER_SCHEMA } from '../src/index.mjs';
import { json, profile, read, ROOT } from './helpers.mjs';

test('llms.txt, server.json, the connect page and the GET description all point at the same endpoint', async () => {
  const p = profile();
  const endpoint = p.server.url;
  const llms = renderLlmsTxt(p);
  const manifest = renderServerJson(p);
  const page = renderConnectHtml(p);
  const described = await (await createPortfolioMcp({ profile: p })(new Request(endpoint))).json();

  assert.ok(llms.includes(`MCP server (read-only, no sign-in): ${endpoint}`));
  assert.deepEqual(manifest.remotes, [{ type: 'streamable-http', url: endpoint }]);
  assert.ok(page.includes(`<code class="url" aria-labelledby="url-heading">${endpoint}</code>`));
  assert.equal(described.url, endpoint);
  for (const doc of [llms, JSON.stringify(manifest), JSON.stringify(described)]) assert.ok(doc.includes(p.server.connectPage)); /* the connect page is that page */

  const moved = { ...p, server: { url: 'https://alex.example.net/mcp', connectPage: 'https://alex.example.net/connect' } };
  assert.ok(renderLlmsTxt(moved).includes('https://alex.example.net/mcp'));
  assert.equal(renderServerJson(moved).remotes[0].url, 'https://alex.example.net/mcp');
});

test('server.json has the registry shape, with a name from the host in reverse DNS', () => {
  const m = renderServerJson(profile());
  assert.equal(m.$schema, SERVER_SCHEMA);
  assert.equal(m.name, 'com.example/portfolio');
  assert.ok(m.description.length <= 100);
  assert.deepEqual(Object.keys(m), ['$schema', 'name', 'title', 'description', 'version', 'websiteUrl', 'remotes']);
  assert.equal(registryName({ server: { url: 'https://www.alex.example.co.uk/api/mcp' } }), 'uk.co.example.alex/portfolio');
  assert.equal(registryName({ server: { url: 'https://x.test/mcp', registryName: 'test.x/cv' } }), 'test.x/cv');
});

test('llms.txt is short plain markdown: a title, a one-line summary and the sections', () => {
  const t = renderLlmsTxt(profile());
  assert.match(t, /^# Alex Example\n\n> Product designer/);
  for (const h of ['## Ask an AI assistant', '## Availability', '## Projects', '## Links', '## Contact']) assert.ok(t.includes(h), h);
  assert.ok(t.includes('- Field Notes: A notebook'), 'a project with no URL is listed without a link');
  assert.ok(t.split('\n').length < 60);
});

test('the connect page escapes every value and leaves no placeholder behind', () => {
  const p = { ...profile(), name: 'Alex <script>alert(1)</script> "Example"' };
  const page = renderConnectHtml(p);
  assert.ok(!page.includes('<script>'));
  assert.ok(page.includes('Alex &lt;script&gt;alert(1)&lt;/script&gt; &quot;Example&quot;'));
  assert.doesNotMatch(page, /\{\{[A-Z_]+\}\}/);
  assert.throws(() => renderConnectHtml(profile(), '<p>{{NOPE}}</p>'), /unknown placeholder/);
  const tpl = read('templates/connect.html');
  for (const k of ['NAME', 'MCP_URL', 'SLUG', 'EMAIL', 'CONTACT_PAGE']) assert.ok(tpl.includes(`{{${k}}}`), k);
  assert.doesNotMatch(tpl, /<script|<link|<img|@import|url\(/i, 'no scripts, stylesheets, images or remote loads');
});

test('profile.schema.json and the validator agree on the required fields and the allowed fields', () => {
  const schema = json('profile.schema.json');
  const p = profile();
  assert.deepEqual([...schema.required].sort(), Object.keys(p).filter((k) => k !== '$schema' && k !== 'location').sort());
  assert.deepEqual(Object.keys(schema.properties).sort(), Object.keys(p).sort());
  assert.equal(schema.additionalProperties, false);
  assert.deepEqual(schema.properties.projects.items.properties.status.enum, ['live', 'in progress', 'archived', 'private']);
});

test('generate writes llms.txt, server.json and connect.html, and refuses a profile that leaks', () => {
  const dir = mkdtempSync(join(tmpdir(), 'pmcp-gen-'));
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^GIT_/i.test(k)));
  try {
    const ok = spawnSync(process.execPath, [join(ROOT, 'bin', 'generate.mjs'), '--profile', join(ROOT, 'example', 'profile.json'), '--out', join(dir, 'out')], { encoding: 'utf8', env });
    assert.equal(ok.status, 0, ok.stdout + ok.stderr);
    assert.equal(readFileSync(join(dir, 'out', 'llms.txt'), 'utf8'), renderLlmsTxt(profile()));
    assert.deepEqual(JSON.parse(readFileSync(join(dir, 'out', '.well-known', 'mcp', 'server.json'), 'utf8')), renderServerJson(profile()));
    assert.equal(readFileSync(join(dir, 'out', 'connect.html'), 'utf8'), renderConnectHtml(profile()));

    const bad = { ...profile(), location: '42 Sample Street' };
    writeFileSync(join(dir, 'bad.json'), JSON.stringify(bad));
    const no = spawnSync(process.execPath, [join(ROOT, 'bin', 'generate.mjs'), '--profile', join(dir, 'bad.json'), '--out', join(dir, 'out2')], { encoding: 'utf8', env });
    assert.equal(no.status, 1);
    assert.ok(!existsSync(join(dir, 'out2')), 'nothing written');
    assert.ok(!no.stdout.includes('Sample Street'), 'the leak is not echoed');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
