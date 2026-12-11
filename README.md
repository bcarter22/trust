# The depot

<!-- depot:start -->
<p align="center"><strong><a href="https://depot.brandoncarter.dev/">🚪 Walk in: browse the depot</a></strong></p>

<p align="center"><img src="depot/hero.svg" width="840" alt="The depot: a comic-style warehouse with shelves of crates under a big sign that reads THE DEPOT"></p>

**A personally curated warehouse of things I've built. Every item is audited, tested where there's code, and free to take under its own licence.**

## Grab an item

Copy one item into a folder of its own, without the rest of the repo or its history:

```sh
npx degit bcarter22/trust/projects/<name> <name>
```

[degit](https://github.com/Rich-Harris/degit) is a third-party tool, not part of this repo; `npx` downloads and runs it from npm.

No npm? Git's sparse checkout fetches only the folder you ask for:

```sh
git clone --depth 1 --filter=blob:none --sparse https://github.com/bcarter22/trust.git
cd trust
git sparse-checkout set projects/<name>
```

Last resort: **Code → Download ZIP** on GitHub gives you the whole repo; keep the folder you want.

Items marked **audit only** are here to be read and checked, not taken. Their README says how to verify them.

## Rarity

Rarity is computed from evidence by `tools/depot.mjs`, never set by hand. An item missing the evidence for its tier drops to the tier below.

| Rarity | Rule |
|---|---|
| ⬜ Common | No code (a guide or template). |
| 🟩 Uncommon | Code + tests. |
| 🟦 Rare | Uncommon + the CI workflow covers it + pinned dependencies, or none. |
| 🟪 Epic | Rare + at least one claim whose test file exists. |
| 🟧 Legendary | Epic + `flagship: true`. |

## The shelves

<p>
<a href="sentry-sam/"><img src="depot/cards/sentry-sam.svg" width="420" alt="Sentry Sam (trust subset), Legendary: The audit-only source for the Sentry Sam product: read-only Gmail guard, offline licence check, storage."></a>
<a href="projects/agent-approval-gate/"><img src="depot/cards/agent-approval-gate.svg" width="420" alt="agent-approval-gate, Epic: A person signs off on the exact diff with a key the agent never holds; CI refuses to merge anything else."></a>
<a href="projects/ai-handoff-kit/"><img src="depot/cards/ai-handoff-kit.svg" width="420" alt="ai-handoff-kit, Epic: Write the brief, verify the evidence, gate the commit: a guide, templates and tools for AI coding agents."></a>
<a href="projects/check-calibrator/"><img src="depot/cards/check-calibrator.svg" width="420" alt="check-calibrator, Epic: Proves a test, verify script or AI judge can fail: it must pass good answers and catch broken ones."></a>
<a href="projects/claims-ledger/"><img src="depot/cards/claims-ledger.svg" width="420" alt="claims-ledger, Epic: Fails the build when a number on your site has no sourced ledger entry, then publishes the ledger."></a>
<a href="projects/clone-sanitizer/"><img src="depot/cards/clone-sanitizer.svg" width="420" alt="clone-sanitizer, Epic: Strips git hooks, hook-like git settings and agent config from an untrusted clone before an agent opens it."></a>
<a href="projects/mobile-privacy-guards/"><img src="depot/cards/mobile-privacy-guards.svg" width="420" alt="mobile-privacy-guards, Epic: Build checks that fail on unlisted Android permissions, network calls or remote Capacitor config."></a>
<a href="projects/offline-license-keys/"><img src="depot/cards/offline-license-keys.svg" width="420" alt="offline-license-keys, Epic: Signed licence keys that verify offline, can&#39;t be forged, and say which group holds a typo."></a>
<a href="projects/polite-fetch/"><img src="depot/cards/polite-fetch.svg" width="420" alt="polite-fetch, Epic: A fetch() that obeys robots.txt (RFC 9309) on every redirect hop, paces each host and says who it is."></a>
<a href="projects/portfolio-mcp/"><img src="depot/cards/portfolio-mcp.svg" width="420" alt="portfolio-mcp, Epic: A read-only MCP server for your portfolio: AI assistants answer questions about your work from one JSON file."></a>
<a href="projects/privacy-first-astro-starter/"><img src="depot/cards/privacy-first-astro-starter.svg" width="420" alt="privacy-first-astro-starter, Epic: Static Astro starter for small-business sites: no trackers, no cookies, strict headers, accessible from day one."></a>
<a href="projects/sf-debug-kit/"><img src="depot/cards/sf-debug-kit.svg" width="420" alt="sf-debug-kit, Epic: Explains a Salesforce Apex/Flow debug log in plain English and redacts it before you ask an AI about it."></a>
<a href="projects/static-site-guardrails/"><img src="depot/cards/static-site-guardrails.svg" width="420" alt="static-site-guardrails, Epic: Proves a static site sends no third-party requests, sets no cookies, passes axe and ships no source files."></a>
</p>

| Item | Rarity | Maker | Evidence | Get it |
|---|---|---|---|---|
| [Sentry Sam (trust subset)](sentry-sam/) | 🟧 Legendary | [UpStartWebs L.L.C.](https://www.upstartwebs.com/) | code with 43 test cases · CI: ci.yml · 3 pinned dependencies + lockfile · 3 tested claims · flagship | Audit only |
| [agent-approval-gate](projects/agent-approval-gate/) | 🟪 Epic | [Brandon Carter](https://brandoncarter.dev/) | code with 49 test cases · CI: verify.yml · 1 pinned dependencies + lockfile · 3 tested claims | `npx degit bcarter22/trust/projects/agent-approval-gate agent-approval-gate` |
| [ai-handoff-kit](projects/ai-handoff-kit/) | 🟪 Epic | [Brandon Carter](https://brandoncarter.dev/) | code with 34 test cases · CI: verify.yml · no dependencies · 2 tested claims | `npx degit bcarter22/trust/projects/ai-handoff-kit ai-handoff-kit` |
| [check-calibrator](projects/check-calibrator/) | 🟪 Epic | [Brandon Carter](https://brandoncarter.dev/) | code with 40 test cases · CI: verify.yml · no dependencies · 2 tested claims | `npx degit bcarter22/trust/projects/check-calibrator check-calibrator` |
| [claims-ledger](projects/claims-ledger/) | 🟪 Epic | [Brandon Carter](https://brandoncarter.dev/) | code with 49 test cases · CI: verify.yml · 1 pinned dependencies + lockfile · 2 tested claims | `npx degit bcarter22/trust/projects/claims-ledger claims-ledger` |
| [clone-sanitizer](projects/clone-sanitizer/) | 🟪 Epic | [Brandon Carter](https://brandoncarter.dev/) | code with 48 test cases · CI: verify.yml · no dependencies · 2 tested claims | `npx degit bcarter22/trust/projects/clone-sanitizer clone-sanitizer` |
| [mobile-privacy-guards](projects/mobile-privacy-guards/) | 🟪 Epic | [Brandon Carter](https://brandoncarter.dev/) | code with 26 test cases · CI: verify.yml · no dependencies · 2 tested claims | `npx degit bcarter22/trust/projects/mobile-privacy-guards mobile-privacy-guards` |
| [offline-license-keys](projects/offline-license-keys/) | 🟪 Epic | [Brandon Carter](https://brandoncarter.dev/) | code with 29 test cases · CI: verify.yml · 1 pinned dependencies + lockfile · 3 tested claims | `npx degit bcarter22/trust/projects/offline-license-keys offline-license-keys` |
| [polite-fetch](projects/polite-fetch/) | 🟪 Epic | [Brandon Carter](https://brandoncarter.dev/) | code with 54 test cases · CI: verify.yml · no dependencies · 2 tested claims | `npx degit bcarter22/trust/projects/polite-fetch polite-fetch` |
| [portfolio-mcp](projects/portfolio-mcp/) | 🟪 Epic | [Brandon Carter](https://brandoncarter.dev/) | code with 29 test cases · CI: verify.yml · 2 pinned dependencies + lockfile · 2 tested claims | `npx degit bcarter22/trust/projects/portfolio-mcp portfolio-mcp` |
| [privacy-first-astro-starter](projects/privacy-first-astro-starter/) | 🟪 Epic | [UpStartWebs L.L.C.](https://www.upstartwebs.com/) | code with 27 test cases · CI: verify.yml · 1 pinned dependencies + lockfile · 2 tested claims | `npx degit bcarter22/trust/projects/privacy-first-astro-starter privacy-first-astro-starter` |
| [sf-debug-kit](projects/sf-debug-kit/) | 🟪 Epic | [Brandon Carter](https://brandoncarter.dev/) | code with 50 test cases · CI: verify.yml · no dependencies · 2 tested claims | `npx degit bcarter22/trust/projects/sf-debug-kit sf-debug-kit` |
| [static-site-guardrails](projects/static-site-guardrails/) | 🟪 Epic | [Brandon Carter](https://brandoncarter.dev/) | code with 31 test cases · CI: verify.yml · 4 pinned dependencies + lockfile · 2 tested claims | `npx degit bcarter22/trust/projects/static-site-guardrails static-site-guardrails` |

**Claims, and the tests that prove them**

Sentry Sam (trust subset):
- Gmail is read with exactly one body-less GET to the one allowlisted path; anything else makes no request ([test](sentry-sam/guard/tests/readonly-get.test.mjs))
- With no account key on the page it stays silent: zero requests ([test](sentry-sam/guard/tests/raw-headers.test.mjs))
- Licence keys are checked offline: verify() makes no network request, and a mistyped key is caught before any signature work ([test](sentry-sam/tests/license-verify.test.mjs))

agent-approval-gate:
- An approval only matches the exact diff it was given for ([test](projects/agent-approval-gate/test/approval.test.mjs))
- Replayed or expired approvals are rejected ([test](projects/agent-approval-gate/test/approval.test.mjs))
- Any edit to the audit log is detected ([test](projects/agent-approval-gate/test/audit-log.test.mjs))

ai-handoff-kit:
- gated-push commits only what you staged, never runs git add, and stops on failing tests or a secret-scan hit ([test](projects/ai-handoff-kit/test/gated-push.test.mjs))
- A plan row marked done with no verify command is red: done needs evidence ([test](projects/ai-handoff-kit/test/plan-board.test.mjs))

check-calibrator:
- A check that lets any mutant through is flagged blind ([test](projects/check-calibrator/test/calibrate.test.mjs))
- A check that rejects a known-good answer is flagged over-strict ([test](projects/check-calibrator/test/calibrate.test.mjs))

claims-ledger:
- A number with no sourced ledger entry fails the build ([test](projects/claims-ledger/test/rules.test.mjs))
- Unused or missing ledger entries fail the build ([test](projects/claims-ledger/test/rules.test.mjs))

clone-sanitizer:
- Git hooks and hook-like git config can&#39;t run after sanitising ([test](projects/clone-sanitizer/test/git.test.mjs))
- A symlink that escapes the repo makes it fail closed ([test](projects/clone-sanitizer/test/symlink.test.mjs))

mobile-privacy-guards:
- Undeclared Android permissions fail the build ([test](projects/mobile-privacy-guards/test/android-permissions.test.mjs))
- Every network call must be listed with a reason ([test](projects/mobile-privacy-guards/test/network-calls.test.mjs))

offline-license-keys:
- Keys verify fully offline ([test](projects/offline-license-keys/test/offline.test.mjs))
- Every single-character typo is caught and located ([test](projects/offline-license-keys/test/typos.test.mjs))
- Forged or tampered keys are rejected ([test](projects/offline-license-keys/test/roundtrip.test.mjs))

polite-fetch:
- Every redirect hop is checked against that host&#39;s robots.txt ([test](projects/polite-fetch/test/redirects.test.mjs))
- Matching follows RFC 9309 (longest match, Allow wins ties) ([test](projects/polite-fetch/test/robots-parse.test.mjs))

portfolio-mcp:
- Every tool is read-only; nothing can send or write ([test](projects/portfolio-mcp/test/server.test.mjs))
- The PII check fails on phone, address or salary leaks ([test](projects/portfolio-mcp/test/pii.test.mjs))

privacy-first-astro-starter:
- Ships zero third-party requests and zero cookies ([test](projects/privacy-first-astro-starter/test/guardrails.test.mjs))
- Security headers can&#39;t drift between hosts ([test](projects/privacy-first-astro-starter/test/headers.test.mjs))

sf-debug-kit:
- Uncaught exceptions are traced to class, method and line ([test](projects/sf-debug-kit/test/diagnose.test.mjs))
- Record IDs, emails and debug values are redacted before a log leaves your machine ([test](projects/sf-debug-kit/test/redact.test.mjs))

static-site-guardrails:
- A script from another origin fails the check, with its URL; the allow list is empty by default ([test](projects/static-site-guardrails/test/browser/checks.spec.mjs))
- A build with source folders, source maps or oversized files fails, once per problem, with the reason ([test](projects/static-site-guardrails/test/unit/check-dist.test.mjs))

## Found in the wild

Links only. Each project keeps its own licence; nothing here is copied or endorsed beyond my note.

These are other people's projects that I use or recommend. Stars, contributors, licence and last push come from the GitHub API (as of 2026-12-11) and are refreshed weekly through a pull request. Flags are worked out from those numbers: *no licence* (look, don't copy), *copyleft* (AGPL/GPL), *stale* (no push for 180 days), *archived*, and *thin team* (more than 5,000 stars per contributor).

### Workflow

<p>
<a href="https://github.com/addyosmani/agent-skills"><img src="depot/finds/cards/addyosmani__agent-skills.svg" width="420" alt="addyosmani/agent-skills (found in the wild, workflow): Engineering skills for coding agents: good habits to borrow when writing agent rules."></a>
<a href="https://github.com/anthropics/skills"><img src="depot/finds/cards/anthropics__skills.svg" width="420" alt="anthropics/skills (found in the wild, workflow): Anthropic&#39;s own Agent Skills: the reference for how a skill folder should look. Flags: thin team."></a>
<a href="https://github.com/DeusData/codebase-memory-mcp"><img src="depot/finds/cards/DeusData__codebase-memory-mcp.svg" width="420" alt="DeusData/codebase-memory-mcp (found in the wild, workflow): A local code graph agents can query instead of re-reading the whole repo every time."></a>
<a href="https://github.com/garrytan/gstack"><img src="depot/finds/cards/garrytan__gstack.svg" width="420" alt="garrytan/gstack (found in the wild, workflow): Review, QA and a destructive-command guard, so agent-written code ships with evidence. Flags: thin team."></a>
<a href="https://github.com/obra/superpowers"><img src="depot/finds/cards/obra__superpowers.svg" width="420" alt="obra/superpowers (found in the wild, workflow): A skills library that makes coding agents brainstorm, plan and test before they write code. Flags: thin team."></a>
<a href="https://github.com/thedotmack/claude-mem"><img src="depot/finds/cards/thedotmack__claude-mem.svg" width="420" alt="thedotmack/claude-mem (found in the wild, workflow): Keeps context across agent sessions, so each new chat doesn&#39;t start from zero."></a>
<a href="https://github.com/upstash/context7"><img src="depot/finds/cards/upstash__context7.svg" width="420" alt="upstash/context7 (found in the wild, workflow): Feeds agents current library docs, so they stop guessing at APIs that changed."></a>
</p>

- [addyosmani/agent-skills](https://github.com/addyosmani/agent-skills): Engineering skills for coding agents: good habits to borrow when writing agent rules.
- [anthropics/skills](https://github.com/anthropics/skills): Anthropic&#39;s own Agent Skills: the reference for how a skill folder should look. *(thin team; caution: Licensed per skill — check each skill folder&#39;s LICENSE before reusing)*
- [DeusData/codebase-memory-mcp](https://github.com/DeusData/codebase-memory-mcp): A local code graph agents can query instead of re-reading the whole repo every time.
- [garrytan/gstack](https://github.com/garrytan/gstack): Review, QA and a destructive-command guard, so agent-written code ships with evidence. *(thin team)*
- [obra/superpowers](https://github.com/obra/superpowers): A skills library that makes coding agents brainstorm, plan and test before they write code. *(thin team)*
- [thedotmack/claude-mem](https://github.com/thedotmack/claude-mem): Keeps context across agent sessions, so each new chat doesn&#39;t start from zero.
- [upstash/context7](https://github.com/upstash/context7): Feeds agents current library docs, so they stop guessing at APIs that changed.

### Design

<p>
<a href="https://github.com/abi/screenshot-to-code"><img src="depot/finds/cards/abi__screenshot-to-code.svg" width="420" alt="abi/screenshot-to-code (found in the wild, design): Turns a screenshot or mockup into a first-draft page in HTML/Tailwind or React."></a>
<a href="https://github.com/Leonxlnx/taste-skill"><img src="depot/finds/cards/Leonxlnx__taste-skill.svg" width="420" alt="Leonxlnx/taste-skill (found in the wild, design): Gives coding agents art direction and a browser check, instead of generic-looking UI."></a>
<a href="https://github.com/meta/astryx"><img src="depot/finds/cards/meta__astryx.svg" width="420" alt="meta/astryx (found in the wild, design): An open, agent-ready design system to start a UI from instead of a blank page."></a>
<a href="https://github.com/nextlevelbuilder/ui-ux-pro-max-skill"><img src="depot/finds/cards/nextlevelbuilder__ui-ux-pro-max-skill.svg" width="420" alt="nextlevelbuilder/ui-ux-pro-max-skill (found in the wild, design): A design-knowledge skill: palettes, type pairings and UI patterns for agents to draw on."></a>
</p>

- [abi/screenshot-to-code](https://github.com/abi/screenshot-to-code): Turns a screenshot or mockup into a first-draft page in HTML/Tailwind or React.
- [Leonxlnx/taste-skill](https://github.com/Leonxlnx/taste-skill): Gives coding agents art direction and a browser check, instead of generic-looking UI.
- [meta/astryx](https://github.com/meta/astryx): An open, agent-ready design system to start a UI from instead of a blank page.
- [nextlevelbuilder/ui-ux-pro-max-skill](https://github.com/nextlevelbuilder/ui-ux-pro-max-skill): A design-knowledge skill: palettes, type pairings and UI patterns for agents to draw on.

### Content

<p>
<a href="https://github.com/ACE-Music/ACE-Step-1.5"><img src="depot/finds/cards/ACE-Music__ACE-Step-1.5.svg" width="420" alt="ACE-Music/ACE-Step-1.5 (found in the wild, content): A local music-generation model for background tracks you don&#39;t have to license."></a>
<a href="https://github.com/debpalash/VoiceStudio"><img src="depot/finds/cards/debpalash__VoiceStudio.svg" width="420" alt="debpalash/VoiceStudio (found in the wild, content): Fully local voice cloning, voice design and dubbing: a self-hosted ElevenLabs alternative. Flags: copyleft."></a>
<a href="https://github.com/givemotion/givemotion"><img src="depot/finds/cards/givemotion__givemotion.svg" width="420" alt="givemotion/givemotion (found in the wild, content): A code-to-video engine: an agent writes HTML/CSS scenes and it renders the video."></a>
<a href="https://github.com/harry0703/MoneyPrinterTurbo"><img src="depot/finds/cards/harry0703__MoneyPrinterTurbo.svg" width="420" alt="harry0703/MoneyPrinterTurbo (found in the wild, content): Makes a short video from a topic: script, footage, voice and subtitles in one run."></a>
<a href="https://github.com/krillinai/OpenCreator"><img src="depot/finds/cards/krillinai__OpenCreator.svg" width="420" alt="krillinai/OpenCreator (found in the wild, content): Translates and dubs videos into 120+ languages from one workspace."></a>
<a href="https://github.com/OpenCut-app/OpenCut"><img src="depot/finds/cards/OpenCut-app__OpenCut.svg" width="420" alt="OpenCut-app/OpenCut (found in the wild, content): A free, open-source video editor for trimming and finishing clips, CapCut-style."></a>
</p>

- [ACE-Music/ACE-Step-1.5](https://github.com/ACE-Music/ACE-Step-1.5): A local music-generation model for background tracks you don&#39;t have to license.
- [debpalash/VoiceStudio](https://github.com/debpalash/VoiceStudio): Fully local voice cloning, voice design and dubbing: a self-hosted ElevenLabs alternative. *(copyleft; caution: AGPL — fine locally; don&#39;t embed in a product you sell)*
- [givemotion/givemotion](https://github.com/givemotion/givemotion): A code-to-video engine: an agent writes HTML/CSS scenes and it renders the video.
- [harry0703/MoneyPrinterTurbo](https://github.com/harry0703/MoneyPrinterTurbo): Makes a short video from a topic: script, footage, voice and subtitles in one run.
- [krillinai/OpenCreator](https://github.com/krillinai/OpenCreator): Translates and dubs videos into 120+ languages from one workspace.
- [OpenCut-app/OpenCut](https://github.com/OpenCut-app/OpenCut): A free, open-source video editor for trimming and finishing clips, CapCut-style.

### Agents

<p>
<a href="https://github.com/alibaba/page-agent"><img src="depot/finds/cards/alibaba__page-agent.svg" width="420" alt="alibaba/page-agent (found in the wild, agents): A JavaScript agent that runs inside a web page and drives its UI from plain-language requests."></a>
<a href="https://github.com/andrewyng/openworker"><img src="depot/finds/cards/andrewyng__openworker.svg" width="420" alt="andrewyng/openworker (found in the wild, agents): A local desktop AI coworker plus an agent-harness SDK, with per-action approval."></a>
</p>

- [alibaba/page-agent](https://github.com/alibaba/page-agent): A JavaScript agent that runs inside a web page and drives its UI from plain-language requests.
- [andrewyng/openworker](https://github.com/andrewyng/openworker): A local desktop AI coworker plus an agent-harness SDK, with per-action approval.

### Security

<p>
<a href="https://github.com/usestrix/strix"><img src="depot/finds/cards/usestrix__strix.svg" width="420" alt="usestrix/strix (found in the wild, security): AI penetration-testing agents that find vulnerabilities in your app and suggest fixes."></a>
</p>

- [usestrix/strix](https://github.com/usestrix/strix): AI penetration-testing agents that find vulnerabilities in your app and suggest fixes. *(caution: only against apps you own or are authorised to test)*

### Scraping

<p>
<a href="https://github.com/D4Vinci/Scrapling"><img src="depot/finds/cards/D4Vinci__Scrapling.svg" width="420" alt="D4Vinci/Scrapling (found in the wild, scraping): An adaptive Python scraping framework, from one request to a full crawl."></a>
</p>

- [D4Vinci/Scrapling](https://github.com/D4Vinci/Scrapling): An adaptive Python scraping framework, from one request to a full crawl. *(caution: pair with polite-fetch for robots.txt and rate limits; respect site terms)*

### Reference

<p>
<a href="https://github.com/louislam/uptime-kuma"><img src="depot/finds/cards/louislam__uptime-kuma.svg" width="420" alt="louislam/uptime-kuma (found in the wild, reference): Self-hosted uptime monitoring with alerts: a simple status check for every site I run."></a>
<a href="https://github.com/public-apis/public-apis"><img src="depot/finds/cards/public-apis__public-apis.svg" width="420" alt="public-apis/public-apis (found in the wild, reference): A big directory of free public APIs, handy for prototypes and demo data."></a>
<a href="https://github.com/ripienaar/free-for-dev"><img src="depot/finds/cards/ripienaar__free-for-dev.svg" width="420" alt="ripienaar/free-for-dev (found in the wild, reference): The list to check before paying for hosting, CI, email or monitoring: free tiers for devs. Flags: no licence: look, don&#39;t copy."></a>
</p>

- [louislam/uptime-kuma](https://github.com/louislam/uptime-kuma): Self-hosted uptime monitoring with alerts: a simple status check for every site I run.
- [public-apis/public-apis](https://github.com/public-apis/public-apis): A big directory of free public APIs, handy for prototypes and demo data.
- [ripienaar/free-for-dev](https://github.com/ripienaar/free-for-dev): The list to check before paying for hosting, CI, email or monitoring: free tiers for devs. *(no licence: look, don&#39;t copy)*

## Why trust it

Every item passes the same gate before it can be committed or pushed, and again in CI on every push (`node tools/gate.mjs`):

1. **Tests.** Each item's own tests, plus the tests for the repo's tools.
2. **Licence headers.** Every source file carries an SPDX licence line that matches the item's `LICENSE`.
3. **Secrets scan.** [gitleaks](https://github.com/gitleaks/gitleaks) scans the files and the staged changes.
4. **Export manifest.** Each item lists its files with sizes and SHA-256 hashes, so you can check nothing was slipped in.
5. **Forbidden terms.** A private list of client names and personal details, kept outside the repo, must not appear anywhere.
6. **The depot is current.** `node tools/depot.mjs --check` fails if a card, its rarity or this page is out of date.

Details are under [Technical: the gate](#technical-the-gate).

## What you won't find here

- **Client work.** Nothing I've built for a client or an employer, and no client names.
- **Secrets.** No keys, tokens, passwords or credentials. The gate is there to keep it that way.
- **User data.** No personal data, messages, logs or databases from real people.
- **Product cores.** The parts that make a product a product (detection rules, prompts, pricing, core engines) stay private. What you will find is the code that handles your data and the checks that prove the privacy claims.

## Contact

Email **hello@brandoncarter.dev**. To report a security problem, see [SECURITY.md](SECURITY.md) and please don't open a public issue.

<sub>The depot is curated by Brandon Carter · [brandoncarter.dev](https://brandoncarter.dev/) · [UpStartWebs](https://www.upstartwebs.com/)</sub>
<!-- depot:end -->


## What this is

This repo holds the source for the parts of my products where privacy and security matter most,
so anyone can read it and check it. It also holds small tools and guides that other people may
find useful.

## Why it exists

- **Trust.** If a product says "nothing leaves your device" or "your licence key is checked
  offline", you should be able to read the code that makes that true, not just take my word for it.
- **Showing my work.** This is how I build: small pieces, tests for each one, and checks that run
  before anything is published.
- **Being useful.** Some of these pieces solve common problems. You are welcome to reuse them under
  the licence each one carries.

## Licences, in short

- No single licence covers everything here. **Each project's own `LICENSE` file decides** how you
  can use that project.
- Utilities, examples, templates and guides are **MIT**.
- Code tied to a product I sell is **FSL-1.1-MIT**: you can read it, run it and change it for
  most purposes, but you can't use it to build a competing product. Two years after each release,
  that release becomes MIT.
- The repo's own tooling (`tools/`, `site/`, `.githooks/`, `.github/`, `templates/`) is MIT. See
  [LICENSE](LICENSE).
- Product names, logos and artwork are not licensed at all. See [NOTICE](NOTICE).

Full details are in [LICENSING.md](LICENSING.md).

---

## Technical: the gate

One command runs every check:

```sh
node tools/gate.mjs
```

It needs Node 20 or later and [gitleaks](https://github.com/gitleaks/gitleaks) on your `PATH`.
The tools use only Node built-ins; there are no npm dependencies. The gate runs these steps in
order. Each one runs even if an earlier one fails, and any failure makes the exit code non-zero:

| # | Step | What it checks |
|---|---|---|
| 1 | tools tests | `node --test` over `tools/test/*.test.mjs` |
| 2 | project tests | `npm test` in each `projects/<name>` whose `package.json` has a `test` script. A project with a `package-lock.json` but no `node_modules` fails with "run npm ci in projects/<name>" rather than being skipped |
| 3 | `tools/check-spdx.mjs` | Every source file under `tools/`, `site/` and `projects/*` has an `SPDX-License-Identifier` in its first 5 lines that matches its licence (`MIT` or `FSL-1.1-MIT`) |
| 4 | `tools/check-structure.mjs` | Every project has a `LICENSE` and a `README.md` with the headings from `templates/PROJECT_README.md`, and is listed on the shelves above |
| 5 | `tools/check-forbidden.mjs` | Tracked and staged content holds none of the terms in a local denylist kept **outside** the repo (`%USERPROFILE%\.trust\denylist.txt`). It prints `path:line` only, never the term. Without a denylist it fails locally and is skipped, with a warning, in CI |
| 6 | `tools/depot.mjs --check` | Every `projects/*` and `sentry-sam/` has a valid item file in `depot/items/`, every claim points at a test file that exists, and the cards, hero and README blocks match what the tool generates (rarity included) |
| 7 | `tools/site-check.mjs` | Builds the walk-in site (`tools/build-site.mjs` → `site/dist`) and holds it to my own [static-site-guardrails](projects/static-site-guardrails/): `check-dist` (no source files, nothing over 300 KB), then every view and an open inspect panel of each kind at 360 and 1280 px with zero third-party requests, cookies, axe violations and console errors. Needs `npm ci` in `projects/static-site-guardrails` |
| 8 | gitleaks | `gitleaks dir --redact` over the working tree, and `gitleaks git --staged --redact` over staged changes, using `.gitleaks.toml` (the default rules, with no allowlists) |

**Where it runs**

- `.githooks/pre-commit` and `.githooks/pre-push` both run the gate. After cloning, turn them on
  with `git config core.hooksPath .githooks`.
- `.github/workflows/verify.yml` runs the gate on every push and pull request. The actions are
  pinned to commit SHAs, the token is read-only, and gitleaks is downloaded from its release with a
  fixed SHA-256 check.
- `.github/workflows/finds-refresh.yml` refreshes the "Found in the wild" stats every Monday (or
  on demand) and opens a pull request when they change. Its one job may push a branch and open a
  pull request; the gate never needs the network: it reads the cached `depot/finds/_stats.json`.
- `.github/workflows/pages.yml` rebuilds the walk-in site on every push to `main`, runs the same
  site guardrails, and only then deploys it to GitHub Pages. Only its deploy job may write to Pages.

**Where Sentry Sam lives**

Sentry Sam sits in `sentry-sam/` at the top level rather than in `projects/`. It comes in through
its own export pipeline (in the private Sentry Sam repository) with its own export manifest
(`sentry-sam/EXPORT.md`) instead of `tools/export.mjs`, its tests and package checker run in
`.github/workflows/ci.yml`, and the gate's per-project checks skip it for now. To check the
store's Sentry Sam yourself, see [sentry-sam/README.md](sentry-sam/README.md#verify-it).

**Adding a project**

```sh
node tools/export.mjs --src <folder> --allow <allowlist.txt> --dest projects/<name> --dry-run
node tools/export.mjs --src <folder> --allow <allowlist.txt> --dest projects/<name>
```

The allowlist holds one path or glob per line (`*`, `**`, `?`). Only files that match are copied.
Some files are refused even if they match, and any refusal stops the whole export: `.env*`,
`*.pem`, `*.key`, `*.p12`, `*.jks`, `keystore*`, anything with `credential` or `secret` in its
name, `*.db`, `*.sqlite`, `*.eml`, anything inside `.git/`, files over 1 MB, symbolic links, and
binary files unless the allowlist names them by exact path. The manifest records only the source
folder's name, never its full path. Then copy `templates/PROJECT_README.md` into the project, fill
it in, and add the project's `LICENSE`. To put it on the shelves, follow
[depot/ADDING.md](depot/ADDING.md).
