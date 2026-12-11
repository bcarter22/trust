# polite-fetch

A `fetch()` that asks first. Before every request, including every hop of a redirect, it reads that
host's `robots.txt` and refuses anything the site doesn't allow. It spaces out requests to each
host, honours `Crawl-delay` and `Retry-After`, and always says who it is and how to reach you.

## What it is

A small library (Node 20.3 or later, no dependencies) plus a command-line tool.

```js
import { createPoliteFetcher, PoliteFetchBlocked } from './polite-fetch/index.mjs';

const polite = createPoliteFetcher({
  userAgent: 'RecipeBot/1.0',                 // your crawler's own name
  contactUrl: 'https://example.com/recipebot', // where site owners can reach you
});

try {
  const res = await polite.fetch('https://example.com/recipes/42');
  console.log(res.status, await res.text());
} catch (e) {
  if (e instanceof PoliteFetchBlocked) console.log(`skipped ${e.url}: ${e.reason} ${e.rule ?? ''}`);
  else throw e;
}
```

**What it does:**

- **Reads robots.txt the way the standard says** ([RFC 9309](https://www.rfc-editor.org/rfc/rfc9309)):
  - It picks the group for your crawler's name (case-insensitive), merging repeated groups, and
    falls back to `*`.
  - The longest matching rule wins, and `Allow` wins a tie.
  - `*` matches anything and a final `$` anchors the end.
  - Paths are compared after percent-encoding normalisation, query string included.
  - Only the first 500 KiB of a file is read.
- **Handles every robots.txt outcome:**

  | robots.txt answer | What polite-fetch does |
  |---|---|
  | 2xx | Parses the file and applies its rules |
  | 4xx (404, 403, 410…) | Treats the site as having no rules: everything is allowed |
  | 5xx, 429, network error or timeout | Allows nothing on that site, then asks again after a back-off (1 minute, doubling, up to 24 h) |
  | Redirect | Follows up to 5 redirects, even to another host. After that the file counts as unavailable, as RFC 9309 allows |

  Answers are cached per origin for 24 hours. `https://example.com` and `https://www.example.com`
  are different origins, each with its own robots.txt.
- **Checks every redirect hop.** Redirects are followed by hand. Each new URL is checked against
  *its own* host's robots.txt before it is requested. A redirect into a disallowed path, on the same
  host or another one, is refused, and that URL is never requested.
  - Credentials (`Authorization`, `Cookie`) are dropped when a redirect leaves the origin.
  - A 303, or a 301/302 after a POST, becomes a GET.
- **Paces each host:**
  - It waits at least `minDelayMs` (default 1 s) between request starts to one host.
  - If robots.txt sets a longer `Crawl-delay`, it waits that long, starting from the robots.txt
    request itself.
  - It sends at most `maxConcurrencyPerHost` (default 1) requests at a time to one host.
  - Other hosts are never held up by a slow one.
- **Honours Retry-After:**
  - A 429 or 503 with `Retry-After` pauses that host for that long. The 429/503 response is still
    returned to you.
  - If `Retry-After` is longer than `maxRetryAfterMs` (default 5 minutes), polite-fetch doesn't
    sit waiting. It refuses requests to that host straight away (`reason: 'host-paused'`, with
    `retryAt`) until the time is up.
- **Says who it is.** The User-Agent is always `YourBot/1.0 (+your contact URL)`. It refuses to start if:
  - the name is blank
  - the name isn't a valid RFC 9309 product token (letters, `_` and `-`)
  - there's no contact URL
  - the name starts with a browser's or another crawler's name (`Mozilla`, `Chrome`, `Googlebot`,
    `GPTBot`…)

  A different User-Agent header on a single request is refused too.

**Errors:**

- A refused request throws `PoliteFetchBlocked`, with these fields:
  - `url` (never requested)
  - `host`
  - `rule`, the deciding line, e.g. `Disallow: /private (line 4)`
  - `reason`: `disallowed`, `robots-unreachable`, `host-paused` or `scheme`
- Bad options throw `PoliteFetchConfigError`.

**Other calls:**

- `polite.check(url)` answers "would this be fetched, and why?" without requesting the URL.
- Types are in [`index.d.ts`](index.d.ts).

**What it refuses to do,** on purpose and enforced:

- There is no option to ignore robots.txt, not even "for testing". `ignoreRobots` is rejected with
  an error.
- No user-agent spoofing or rotation, and no proxy rotation. Unknown options are errors, so there's
  no quiet way in.
- No CAPTCHA solving, bot-check bypassing or fingerprint tricks. When a site says no, the answer
  is no.

**robots.txt is not the only rule.** A site's terms of service, copyright, and data-protection and
computer-misuse laws still apply to whatever you fetch, and robots.txt says nothing about them.
Allowed by robots.txt means "this crawler may request it", not "you may do anything with it".

## Who it's for

Anyone writing a crawler, a scraper or an AI-agent web tool who wants to be a good citizen, and wants
that to hold on every redirect, not just for the first URL.

## Run it

```sh
npx degit bcarter22/trust/projects/polite-fetch polite-fetch

# Would this be fetched? Prints allow/deny and the deciding rule, without requesting the URL.
node polite-fetch/bin/polite-fetch.mjs check https://example.com/some/page \
  --ua RecipeBot/1.0 --contact https://example.com/recipebot

# Fetch it politely: body to stdout, status to stderr.
node polite-fetch/bin/polite-fetch.mjs get https://example.com/some/page \
  --ua RecipeBot/1.0 --contact https://example.com/recipebot
```

`POLITE_FETCH_UA` and `POLITE_FETCH_CONTACT` can stand in for the flags.

Exit codes:
- `0`: allowed (check) or a 2xx response (get)
- `1`: denied, blocked or not 2xx
- `2`: usage or configuration error

**Options**, all optional except the first two:

| Option | Default |
|---|---|
| `userAgent`, `contactUrl` | required |
| `minDelayMs` | 1000 |
| `maxConcurrencyPerHost` | 1 |
| `respectCrawlDelay` | true |
| `timeoutMs` | 30000 |
| `maxRedirects` | 5 |
| `maxRetryAfterMs` | 300000 |
| `robotsCacheTtlMs` | 24 h |
| `robotsRetryBaseMs` | 60000 |
| `robotsRetryMaxMs` | 24 h |

## Verify it

```sh
cd polite-fetch
npm test     # node --test, fully offline
```

The tests run local HTTP servers on 127.0.0.1 and `localhost`, on different ports, as separate
hosts. Nothing leaves the machine.

| Area | Tests | What it proves |
|---|---|---|
| Parser (`robots-parse`) | 15 | Vectors written from the RFC 9309 text: group selection, versioned tokens, merged groups, longest match, Allow winning ties, `*` and `$`, percent-encoding, empty rules, comments and blank lines, `/robots.txt` always allowed, the 500 KiB limit (including a rule cut in half by it) |
| robots.txt outcomes (`robots-fetch`) | 8 | 2xx, 4xx, 5xx with back-off and retry, the doubling back-off, 429, nothing listening, a 3-hop redirect chain across hosts, and a 6-redirect chain that stops after 5 |
| Redirects (`redirects`) | 7 | A redirect from an allowed page to a disallowed path on another host is refused, and **that host's log shows it only ever served robots.txt**. Also: allowed cross-host redirects, same-host redirects, every host checked, 303 and 307 methods, credentials dropped across origins, redirect modes and loops, non-http targets |
| Pacing (`rate-limit`) | 7 | Measured where requests arrive: the minimum delay, Crawl-delay (from the robots.txt request on), `respectCrawlDelay: false`, the concurrency cap of 1 and 2, other hosts not held up, Retry-After pausing, an over-long Retry-After failing fast, and Retry-After parsing |
| Identity (`user-agent`) | 6 | Blank, malformed, browser and other-crawler names refused, honest names accepted, the contact URL required, refused options, per-request overrides refused, the real header on every request |
| Cache (`cache`) | 5 | 24 h default, one robots.txt fetch per origin (also for requests issued together), separate origins, refetch after the lifetime |
| CLI (`cli`) | 3 | `check` allow/deny with the rule (and never requests the URL), `get`, identity required |
| Manifest | 3 | Every file matches `EXPORT-MANIFEST.json` |

## What it deliberately leaves out

- **HTML parsing or extraction.** It hands you the `Response`, and what you do with the page is up
  to you.
- **JavaScript rendering.** It's not a browser.
- **A crawler or sitemap reader.** It has no link discovery or queue of URLs. It reads `Sitemap:`
  lines and keeps them in `parseRobots()`, but doesn't fetch them.
- **Anything for evading blocks:** no proxies, no spoofed user-agents, no CAPTCHA or bot-check
  bypass, and no switch to ignore robots.txt.
- **Known limits:**
  - The per-host pace is kept within one fetcher. Two fetchers, or two processes, don't share a
    queue, so run one per crawler.
  - The concurrency cap counts a request as in flight until its response headers arrive, not until
    its body is read.
  - On a 307/308 redirect the body is sent again, so a streamed body can't be replayed. Use a string
    or buffer when you expect redirects.
  - Rules are matched against the path as the URL parser normalises it. For example, `/a/../b` is
    read as `/b`.
  - A `Crawl-delay` is honoured in full, however long.
  - Robots answers live in memory, and nothing is saved between runs.

## Licence

MIT, Brandon Carter. See [LICENSE](LICENSE).

## Provenance

Rewritten from scratch after an audit of my own scraper found its robots check was prefix-only,
seed-host-only and blind to redirects. Not exported with history; the files are listed with their
sizes and hashes in `EXPORT-MANIFEST.json`.
