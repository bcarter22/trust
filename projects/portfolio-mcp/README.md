# portfolio-mcp

A small, read-only MCP server for your portfolio, so anyone's AI assistant can answer questions about
your work from one JSON file you control.

## What it is

People already ask Claude or Cursor about whoever they're about to hire or work with. This template
lets those assistants ask **you**, through the Model Context Protocol (MCP: a standard way for AI
assistants to call tools on a server). You write one `profile.json`, deploy one small function, and
assistants can call five tools:

| Tool | What it answers |
|---|---|
| `get_profile` | Headline, summary, skills, experience, links and location (region only). |
| `list_projects` | Your projects, each with one line, a status and a link. Can filter by status. |
| `list_items` | Only if you configure a feed: items from a public JSON file (posts, templates, releases). Reads it with a timeout and falls back to a saved copy. |
| `check_availability` | Whether you're open to work, with a short note. |
| `how_to_contact` | Your email and contact page. It **sends nothing**. |

Every tool is marked read-only. None takes an address, a message or a time slot, so none can send,
book or write anything.

From the same `profile.json` it also generates the static files that go next to the server:
`llms.txt` (who you are, for language models), `/.well-known/mcp/server.json` (where the server is,
in the MCP registry's format) and a "Connect your AI" page with steps for Claude and Cursor.

**See it live:** [brandoncarter.dev/connect](https://brandoncarter.dev/connect)

## Who it's for

Developers and designers who want AI assistants to answer questions about their work accurately,
from facts they wrote, instead of from whatever a search turns up.

## Run it

Requirements: Node 20 or newer. No accounts, keys or secrets.

**Quick start**

1. Copy the template:
   ```sh
   npx degit bcarter22/trust/projects/portfolio-mcp portfolio-mcp
   cd portfolio-mcp && npm install
   ```
   `degit` is a third-party tool that copies a folder without git history. Downloading the
   repository ZIP works too.
2. Replace `example/profile.json` with your own (the shape is in `profile.schema.json`; editors that
   read `$schema` will autocomplete it). Set `server.url` to the address you'll deploy to.
3. Check it, then generate the static files:
   ```sh
   node bin/pii-check.mjs example/profile.json
   node bin/generate.mjs --profile example/profile.json --out public
   ```
4. Deploy **one** adapter from `examples/`:

   | Host | Copy this |
   |---|---|
   | Next.js (App Router) | `examples/next/app/api/mcp/route.ts` |
   | Any Node server | `examples/node-http/server.mjs` (put it behind HTTPS) |
   | Vercel Function | `examples/vercel/api/mcp.mjs` |
   | Netlify Function | `examples/netlify/netlify/functions/mcp.mjs` |

   Each is a few lines: `createPortfolioMcp({ profile })` returns a standard
   `(Request) => Response` handler.
5. Add the URL in Claude: **Settings → Connectors → Add custom connector**, paste your `server.url`.
   In Cursor: **Settings → MCP → Add new MCP server**.

**Optional feed.** To add `list_items`, point it at any public JSON list and ship a saved copy:

```js
createPortfolioMcp({
  profile,
  feed: { url: 'https://example.com/items.json', timeoutMs: 4000, snapshot: savedCopy },
});
```

The feed may be `[...]` or `{ "items": [...] }`; each item needs a `name` and may have `id`,
`summary`, `type`, `tags` and an `https://` `url`. Anything else is dropped. If the feed is down,
slow, answers an error or isn't valid JSON, the tool answers from the snapshot and says so
(`source: "snapshot"`).

## Verify it

```sh
cd projects/portfolio-mcp
npm ci
node --test test/*.test.mjs
```

The connect-page test uses `projects/static-site-guardrails` from this repo, so install it first:
`cd ../static-site-guardrails && npm ci && npx playwright install chromium`.

The tests run offline. They cover:

- **Tools:** `tools/list` returns exactly the expected tools, every one read-only, taking only
  filters. Each tool's answer is checked against its declared output schema by the official MCP
  client. `list_items` is absent without a feed.
- **Feed fallback:** the snapshot answers when the network is down, the feed hangs past the timeout,
  answers an error status, or sends malformed or wrongly shaped JSON.
- **HTTP:** the GET description, CORS and cache headers, 405 for other methods, a malformed request,
  and the Node adapter on a real local socket.
- **PII check:** phone numbers, street addresses, ZIP and postal codes, salary or rates, and extra
  email addresses are caught. The denylist works, and the matched text never appears in the output.
- **Generated files:** `llms.txt`, `server.json`, the connect page and the GET description all name
  the same endpoint. The connect page escapes every value.
- **Connect page:** `templates/connect.html`, raw and filled in, passes static-site-guardrails at 360
  and 1280 px: zero third-party requests, cookies, axe violations and console errors.
- **Manifest:** every file matches `EXPORT-MANIFEST.json` (size and SHA-256).

**The PII check** runs on its own too, and in `bin/generate.mjs` before anything is written:

```sh
node bin/pii-check.mjs profile.json --denylist ~/private-terms.txt
```

It prints the field and the rule (`experience[1].summary: looks like a phone number`), never the
text it matched, so the output is safe to paste into a CI log. Keep the denylist file outside your
repository: it holds the very terms you don't want published.

## What it deliberately leaves out

- **Write or booking tools.** On purpose. A public tool that sends email or books calls is a spam
  and abuse channel that any AI assistant can drive. `how_to_contact` returns your details and
  leaves the writing to a person.
- **Auth.** Everything served is already public; a sign-in would only stop assistants using it.
- **Analytics and telemetry.** The server logs nothing and calls no one, except the feed URL you set.
- **Sessions and streaming.** Each request is answered on its own (stateless), which suits
  serverless hosts.
- **Rate limiting.** Use your host's (most platforms have one). The server does no expensive work.
- **Judgement.** The PII check uses patterns. It catches the common leaks, but it can't know that
  a sentence is private. Read your profile before you publish it.

## Licence

MIT, Brandon Carter. See [LICENSE](LICENSE). Product names and artwork are not licensed: see the root
[NOTICE](../../NOTICE).

## Provenance

Generic version of the MCP server running on my portfolio. Rewritten from scratch for this repo with
a fictional example profile; no profile data, URLs or private terms were carried over. Not exported
with history.
