<p align="center"><img src="public/brand/logo-primary.svg" alt="TRIAD" width="320"></p>

<h3 align="center">Three intelligence engines. One clearer view of the market.</h3>

<p align="center">
A second opinion before you copy a trade: is the trader skilled, is the trade crowded, and does the argument hold?<br>
Built on live Centaur data for the Centaur Builder Challenge.
</p>

<p align="center">
<a href="https://triad-0sho.onrender.com"><b>Open the live app</b></a> ·
<a href="#judge-it-in-two-minutes">Judge it in two minutes</a> ·
<a href="#use-triad-from-claude-or-any-agent-mcp">MCP</a> ·
<a href="#command-line">CLI</a> ·
<a href="#how-the-verdict-works">How the verdict works</a>
</p>

<p align="center">
<a href="https://triad-0sho.onrender.com/v/BTC"><img src="https://triad-0sho.onrender.com/badge/BTC.svg" alt="TRIAD BTC verdict"></a>
<a href="https://triad-0sho.onrender.com/v/ETH"><img src="https://triad-0sho.onrender.com/badge/ETH.svg" alt="TRIAD ETH verdict"></a>
</p>

---

## Contents

- [At a glance](#at-a-glance)
- [The problem](#the-problem)
- [What TRIAD does](#what-triad-does)
- [Judge it in two minutes](#judge-it-in-two-minutes)
- [Use TRIAD from Claude or any agent (MCP)](#use-triad-from-claude-or-any-agent-mcp)
- [Command line](#command-line)
- [Live verdict badges and share links](#live-verdict-badges-and-share-links)
- [How the verdict works](#how-the-verdict-works)
- [Centaur data, end to end](#centaur-data-end-to-end)
- [Three layers, kept apart](#three-layers-kept-apart)
- [Run it locally](#run-it-locally)
- [Architecture](#architecture)
- [Deploy](#deploy)
- [Quality and testing](#quality-and-testing)
- [Caveats, plainly](#caveats-plainly)
- [Roadmap](#roadmap)

## At a glance

| | |
| --- | --- |
| **Live app** | https://triad-0sho.onrender.com, health ok, reading live Centaur data |
| **One question, one answer** | Asset plus optional trader in, `FOLLOW`, `FADE` or `NO EDGE` out, with every component explained |
| **Centaur reads** | All six Position Intelligence views, traders, stats, positions, rankings, theses, feed, events and messages |
| **Three ways in** | Web app, a `triad` command line, and an MCP server any agent can call |
| **Shareable** | `/v/<ticker>` links unfurl on X with the live verdict; embeddable SVG verdict badges |
| **Honest by design** | Records, calculations and AI reading are labelled apart; thin evidence gets a refusal, never a guess |
| **Zero dependencies** | Plain Node 20 server and a vanilla JS app; 338 automated tests, lint and a 23 check smoke run in CI |

## The problem

The copy moment is unprotected. A follower sees a loud call late and cannot answer four questions. Is this trader actually skilled? Is the trade already crowded, with smart money on the other side? Has the move already happened? What would prove the call wrong?

- Of 29,000 plus finfluencers studied, 56 percent were antiskilled, returning minus 2.3 percent a month for followers, and the antiskilled ones had more followers than the skilled 28 percent (Kakhbod and coauthors, *Finfluencers*).
- Portfolios built from YouTube finfluencer picks underperformed the S&P 500 by 43 percentage points in a year; picks had usually already run before the video (University of Tübingen research, reported by UNSW).
- Broker disclosures under ESMA rules consistently show 70 to 80 percent of retail CFD accounts lose money.
- IOSCO's May 2025 imitative trading report warned that lead trader credibility can obscure risk when track records are not independently verified.

Full brief: [docs/problem-deep-dive.md](docs/problem-deep-dive.md)

## What TRIAD does

TRIAD joins three engines into one signature check.

| Engine | Question it answers | Built from |
| --- | --- | --- |
| **SignalProof** | Is the trader skilled? | Tracked win rate and returns at 1, 7 and 30 days, sample size, best and worst calls, a Proven, Unproven or Antiskilled label |
| **CrowdShift** | Is the trade crowded? | The six Position Intelligence views, shown distinctly with their calculation times, plus a Disagreement Map of smart money against the crowd |
| **ThesisRadar** | Does the argument hold? | Ranked bull and bear theses with backers, what must be true, and the *wrong if* line for each |

**Second opinion** combines them: one asset, optional trader, one verdict with the score, coverage and evidence. A weak or unproven source drags the verdict and can never carry a follow on its own.

Around the core:

- **Guardian (TRIAD AI)** answers only from retrieved records and cites them; outside the records it refuses and suggests questions.
- **Intelligence reports** keep records, calculations and reading apart, and print cleanly.
- **Copy Cost Clock**, **Thesis Stress Test** and the **Evidence Conflict Detector** show how late a copy is, what would flip the verdict, and where records disagree.
- **Workspace**: watchlists, alerts with custom thresholds, saved research, Market Replay over stored snapshots, and JSON export and import. All of it works without an account; nothing is faked.

## Judge it in two minutes

1. **Overview.** Tap the example chip that checks a crowded asset through the weakest tracked source. The weak record caps the verdict so it cannot carry a follow. That is the whole thesis in one tap.
2. **Crowd check.** Tap the chip for the most crowded asset and read the component bars and coverage. Row scores elsewhere are labelled quick scores; the full verdict lives on the asset page.
3. **SignalProof.** Compare a proven trader with a loud one. Sample size and audience are shown apart.
4. **CrowdShift and ThesisRadar.** Disagreement, trending and early rows; bull and bear arguments with wrong if lines.
5. **Guardian.** Ask which assets have positioning disagreements. The records are cited under the answer.
6. **Share.** *Copy share text and link* gives a `/v/<ticker>` link that unfurls on X with the current verdict, then opens the live check.

Example chips come from live records, so they always show real traders and assets. If the server ever runs without a key, sample mode is labelled on the banner, the top bar, every verdict and every downloaded card. Live mode never falls back to sample silently.

## Use TRIAD from Claude or any agent (MCP)

TRIAD is an MCP server. Any Model Context Protocol client (Claude Code, Claude Desktop, Cursor, a trading agent) can ask for a second opinion before it copies a trade. The endpoint is stateless streamable HTTP, read only, and needs no key.

```bash
claude mcp add --transport http triad https://triad-0sho.onrender.com/mcp
```

Then ask in plain words: *"Use TRIAD to check BTC before I copy this call."*

| Tool | Input | Returns |
| --- | --- | --- |
| `second_opinion` | `ticker`, optional `trader` | FOLLOW, FADE or NO EDGE with score, reason, coverage and the trader, trade and thesis layers, plus structured JSON |
| `trader_receipts` | `trader` | SignalProof label, scored public calls and horizon stats |
| `market_overview` | none | Crowded and trending assets with quick verdicts |
| `ask_guardian` | `question` | An answer only from retrieved Centaur records, with citations, or an honest refusal |

Raw call, no SDK:

```bash
curl -s https://triad-0sho.onrender.com/mcp -H 'content-type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"second_opinion","arguments":{"ticker":"BTC"}}}'
```

Tested end to end from Claude Code (`claude mcp add`, then a real `second_opinion` call) and with the official `@modelcontextprotocol/sdk` client. Code: [src/mcp.js](src/mcp.js).

## Command line

The same second opinion in a terminal. The CLI is a thin client over the public TRIAD API: every figure comes from the API reply, and `--json` prints that reply exactly as received.

```bash
node bin/triad.js check BTC     # straight from a checkout
npm link                        # optional, puts triad on your PATH
triad check NVDA --trader somehandle
```

```text
triad check <asset> [--trader <handle>]   FOLLOW, FADE or NO EDGE, score, evidence, coverage
triad clock <asset>                       Copy Cost Clock, how late a copy arrives
triad map <asset>                         Disagreement Map tension and voices
triad stress <asset>                      Thesis Stress Test flip points, simulation only
triad crowded                             assets where the crowd is most piled in
triad trending                            assets gaining positioning fastest
triad theses [--asset BTC] [--side long] [--limit 5]
triad trader <handle>                     skill label, sample size, windows, best and worst calls
triad compare <handle> <handle>           tracked traders side by side, up to four
triad health                              is TRIAD up, live or sample data
```

- `--json` on any command prints the raw reply; errors go to stderr as JSON with a nonzero exit code.
- `--api-url <url>` or `TRIAD_API_URL` points at another server; the default is the live deployment.
- Colour appears only on a real terminal. `NO_COLOR` or `--no-color` turns it off.
- Exit codes: 0 success, 1 not found or no answer, 2 the command was not understood.

## Live verdict badges and share links

Drop a live verdict into any README, doc or site. The badge rereads Centaur every five minutes and links to the full check.

```markdown
[![TRIAD BTC](https://triad-0sho.onrender.com/badge/BTC.svg)](https://triad-0sho.onrender.com/v/BTC)
```

`/v/<ticker>` links carry Open Graph and X card tags with the current verdict and score, then open the live check. Add `?trader=<name>` to share the trader adjusted verdict.

## How the verdict works

The score runs from 100 against following the crowd to 100 for following it. Six components, weights summing to 100:

| Component | Weight | Centaur source |
| --- | ---: | --- |
| Smart money alignment | 30 | Smart Money vs Crowd |
| Crowding cost, never positive | 25 | Crowd Fade |
| Specialist cluster | 20 | Specialist Ideas |
| Leaders confluence | 10 | Leaders' Book |
| Momentum and timing | 10 | Trending plus Early Opportunities |
| Thesis balance | 5 | Thesis importance, long against short |

At +25 or above the verdict is **FOLLOW**; at −25 or below it is **FADE**; between them the honest answer is **NO EDGE**. Missing components score zero and say so, and fewer than two components forces NO EDGE.

**Trader layer** ([src/trader.js](src/trader.js), unit tested). Confidence is n / (n + 20), so small samples shrink toward a coin flip. *Proven* needs at least 20 scored calls, a win rate of 58 or above, a positive median and a skill score of 35 or above; *Antiskilled* is the mirror image; thin samples read *Unproven*. Proven adds 10. Unproven subtracts 8 and caps the score at 24. Antiskilled subtracts 20 with the same cap.

## Centaur data, end to end

Every feature maps to a documented Centaur v2 read. Nothing is invented.

| TRIAD feature | Centaur v2 reads |
| --- | --- |
| SignalProof | `GET /v2/traders`, `/v2/traders/stats`, `/v2/positions`, `/v2/traders/rankings` |
| CrowdShift, six Position Intelligence views | Trending `/v2/signals/trending`, Specialist Ideas `/v2/signals/specialist-ideas`, Early Opportunities `/v2/signals/early-opportunities`, Crowd Fade `/v2/signals/crowd-fade`, Smart Money vs Crowd `/v2/signals/smart-money`, Leaders' Book `/v2/signals/leaders-book` |
| ThesisRadar | `/v2/theses`, `/v2/assets/{assetId}/theses`, `/v2/theses/{thesisId}` |
| Asset explorer | `/v2/assets`, `/v2/assets/stats`, plus positions and theses |
| Evidence explorer | `/v2/feed`, `/v2/events`, `/v2/messages` |
| Alerts | Polling in app; a signed webhook receiver at `/api/webhooks/centaur` |

All of these were verified live on 2026-12-16, returning 200 with the `{success, data, requestId}` envelope. Leaders' Book rejects a `limit` parameter with a 422; that was caught live and is handled in code. The documented pending release asset positioning read is deliberately unused: TRIAD builds nothing on it until access is confirmed.

Centaur records are normalised in [src/records.js](src/records.js) into three kinds that never blur: a **trade view** (an opinion, no position, no performance), a **trading event** (an action, with Assumed, Added later and Made automatically flags that halve its evidence weight), and a **position** (the only kind with open or closed state and returns).

Auth: TRIAD reads Centaur over REST. The API key lives only in a server environment variable, is sent as the `x-api-key` header from the server, and never reaches the browser, API responses, logs or share cards; tests assert this. Centaur MCP uses OAuth rather than API keys; TRIAD uses REST, so no OAuth flow is claimed.

## Three layers, kept apart

Every screen labels which kind of claim it makes. The three never blend.

- **Verified.** Centaur records as retrieved, with calculation or retrieval times and source links where the record carries them.
- **Calculated.** TRIAD formula outputs: verdict score and components, quick scores, skill score and trader labels. Weights and thresholds are published here and in Settings.
- **AI view.** Guardian answers and the Reading section of reports, grounded in cited records and never presented as fact.

## Run it locally

Requires Node 20 or newer. There are no dependencies to install.

```bash
npm start                                  # http://localhost:3000, labelled sample data
CENTAUR_API_KEY=your_key_here npm start    # live Centaur data
```

Get a key at https://app.centaur.io/settings/api-keys. Upstream responses cache for 60 seconds and hot payloads are prewarmed; API routes rate limit at 120 requests a minute per IP, and `/mcp` at 60.

Useful API routes:

```bash
curl http://localhost:3000/api/health
curl "http://localhost:3000/api/verdict?q=BTC"
curl "http://localhost:3000/api/intelligence?q=NVDA"
curl "http://localhost:3000/api/ai?q=Which%20assets%20have%20positioning%20disagreements"
```

## Architecture

A zero dependency Node server with a server side Centaur client, serving a single page app, a CLI and an MCP endpoint from one codebase.

```text
bin/triad.js       command line client over the public API
src/server.js      routes, payload shaping, caching, rate limits, static hosting
src/centaur.js     live Centaur client with cache, sample adapters and honest errors
src/mcp.js         MCP server: JSON-RPC over streamable HTTP, four read-only tools
src/badge.js       live SVG verdict badges
src/score.js       verdict scoring, pure and unit tested
src/trader.js      trader skill rule and verdict adjustment
src/records.js     trade view, trading event and position normalisation
src/ai.js          Guardian: grounded intent and cited answers
src/report.js      intelligence report builder
src/product.js     Trader DNA, identity, categories, conflicts, graph, thesis monitor
src/snapshots.js   snapshot collector, storage adapters, compare, Market Replay
src/security.js    headers, CSP, CORS, validation, admin token, audit log
public/app.js      single page app: views and router
public/styles.css  design system, dark and light themes
test/              unit, server, MCP, CLI, accessibility and copy tests
```

## Deploy

Live on Render from [render.yaml](render.yaml): free plan, `npm start`, health check `/api/health`. Set `CENTAUR_API_KEY` as a server environment variable, then confirm `/api/health` reports `"mode":"live"`. Any Node host works the same way.

Snapshot history: the collector captures timestamped, hash deduplicated bundles of the six views plus theses and asset stats every 15 minutes in live mode. Storage prefers Postgres through `DATABASE_URL` (Neon), then Supabase REST, then a local file. Database and auth are optional for the guest experience; the chosen stack is Neon Postgres with Better Auth ([docs/database-auth-decision.md](docs/database-auth-decision.md)).

## Quality and testing

```bash
npm run lint       # syntax and style across every JS file
npm test           # 338 tests: scoring, trader rule, server, MCP, CLI, accessibility, copy
npm run evidence   # live evidence report
npm run smoke      # 23 end to end checks against a running server
```

GitHub Actions runs lint, tests, evidence and smoke on every push. Guardian scores 20 of 20 on the grounded answer evaluation (`node scripts/ai-eval.js`).

## Caveats, plainly

- Centaur measures public calls from tracked traders, not full brokerage records. TRIAD says so wherever a trader label appears.
- Positioning describes where traders stand; it does not guarantee returns. This is research, not financial advice.
- Assets outside the signal views return an honest NO EDGE with low coverage, not an error or a dressed up call.
- Alerts derive when data refreshes: honest polling, not a realtime promise. The signed webhook receiver is built and tested; registering it is an operator step.
- Watchlists persist on the device. Account sync is scaffolded, and no sign in is faked.
- Prices are Centaur stored prices with quote times; TRIAD does not fetch fresh prices.

## Documentation and roadmap

<a id="roadmap"></a>

Architecture, security, threat model, metric methodology, AI safety, monitoring, testing and deployment notes live in [docs/](docs/). Brand: [docs/brand-guidelines.md](docs/brand-guidelines.md).

Next: account sync on Neon with Better Auth, Stripe billing behind server side entitlements, thesis backtesting once snapshot history supports it honestly, shared workspaces, and an optional LLM phrasing layer behind the same grounded retrieval contract.
