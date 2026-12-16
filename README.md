# TRIAD

**Three intelligence engines. One clearer view of the market.**

Evaluate the trader, the positioning and the thesis before you copy a trade.

Powered by Centaur. Built for the Centaur Builder Challenge.

## Proof

- **Live app: https://triad-0sho.onrender.com** — mode live, health ok, verified 2026-12-16. This live link is the submission route; the GitHub repository is private.
- Demo video: _placeholder, add the 90 second recording link here after recording._
- Tests: run `npm test` for the current count. Evidence: `npm run evidence`. Smoke: `npm run smoke`. AI evaluation: `node scripts/ai-eval.js` 20/20. Overhaul audit: [docs/overhaul-audit.md](docs/overhaul-audit.md). Brand: [docs/brand-guidelines.md](docs/brand-guidelines.md).
- Live Centaur reads verified 2026-12-16 through a secure connector: signals, theses, assets, traders, rankings and feed returned 200. Leaders book rejects a limit parameter, caught live and handled in code.
- Who pays: active traders and alpha groups pay for a second opinion before copying, and trading products embed the verdict layer. Pricing is a roadmap hypothesis, not a claim.

![TRIAD logo](public/brand/logo-primary.svg)

### Live verification snapshot, 2026-12-16

Checked against the deployed service, not sample data:

- `GET /api/health` on https://triad-0sho.onrender.com reports mode live, health ok.
- All six Position Intelligence views available live: Trending, Specialist Ideas, Early Opportunities, Crowd Fade, Smart Money vs Crowd and Leaders' Book.
- Overview examples are data driven from live records: crowded assets Palantir and Shopify surfaced as example checks.
- Trending Bitcoin read net -67 across 26 tracked traders at check time.
- 50 live theses returned by ThesisRadar reads.
- First durable history bundle captured 2026-12-16T07:09:08Z, storage `neon-postgres`, durable true. Snapshot history accumulates from that capture and cannot be backdated.

Values above are a dated snapshot of live records at verification time; the live app always shows current retrieved data with its own timestamps. Screenshots kept in the local repo under `docs/screenshots/` are sample mode and labelled as such in the product; they are not embedded here because PNG files are not pushed to GitHub, so this README never shows broken images. Judge from the live link.


## The problem

The copy moment is unprotected. A follower sees a loud call late, with no answer to four questions. Is this trader actually skilled? Is the trade already crowded with smart money against it? Has the move already happened? What would prove the call wrong?

The evidence:

- Of 29,000 plus finfluencers studied, 56 percent were antiskilled, returning minus 2.3 percent a month for followers, and the antiskilled ones had more followers than the skilled 28 percent. Kakhbod and coauthors, Finfluencers.
- Portfolios built from YouTube finfluencer picks underperformed the S&P 500 by 43 percentage points in a year. Recommended stocks had usually already run before the video, then faded after. University of Tübingen research reported by UNSW.
- Regulated broker disclosures under ESMA rules consistently show 70 to 80 percent of retail CFD accounts lose money.
- IOSCO warned in its May 2025 imitative trading report that lead trader credibility can obscure risk when track records are not independently verified.
- Centaur own track record writing says it plainly: posts get deleted, accounts go quiet after bad runs, traders start publishing once they have something worth publishing.

Full brief: [docs/problem-deep-dive.md](docs/problem-deep-dive.md)

## The product

TRIAD connects three intelligence engines and one signature experience.

- **SignalProof** verifies the trader. Tracked win rate and returns at 1, 7 and 30 days, sample size shown, small samples penalised, best and worst calls, comparison across traders, evidence notes. Public calls tracked by Centaur, never a full brokerage record.
- **CrowdShift** reads positioning through all six Centaur Position Intelligence views, named as documented: Trending, Specialist Ideas, Early Opportunities, Crowd Fade, Smart Money vs Crowd and Leaders' Book, each shown distinctly with its calculation time. Crypto, equities, commodities and indices.
- **ThesisRadar** verifies the narrative. Ranked bullish and bearish theses with backers, what must be true, and the wrong if line for each argument.
- **Second opinion** is the signature check. One ticker, optional trader, one verdict: `FOLLOW`, `FADE` or `NO EDGE`, every component explained, coverage shown, shareable verdict card. A weak or unproven source drags the verdict and can never carry a follow on its own.
- **TRIAD Intelligence** generates structured reports that keep records, calculations and reading apart.
- **TRIAD AI** answers only from retrieved records and cites them. Thin evidence gets an honest refusal. No external model key is required; an optional LLM can sit behind the same retrieval contract later.

Plus Trader DNA, identity attribution, CrowdShift categories, Evidence Conflict Detector, Intelligence Graph, thesis development monitor, snapshot collector with History, global search with recent searches and highlighted matches, Discover Traders, Assets and Opportunities, Saved Research, watchlists, alerts with custom crowded thresholds derived on refresh, polling status, optional browser notifications while TRIAD is open, alert rule export, workspace JSON export and import for moving devices, related Calculated alternatives beside every Unavailable metric (consistency, return spread, crowding intensity, concentration, captured thesis trend and crowding change), printable reports, and settings with methodology, freshness and limits. Navigation runs Overview, Discover, Intelligence engines, Research, Workspace, with breadcrumbs on every route and every earlier deep link still working. Master prompt compliance map: [docs/master-prompt-compliance.md](docs/master-prompt-compliance.md). Watchlists and alerts persist on the device. A Postgres schema for account sync ships in `supabase/migrations` and runs on Neon, and the app works fully without it. No fake sign in.

## Judge it in two minutes

1. Open Overview. Read the tagline, then tap the example chip that runs the crowded asset via the weakest tracked source. Example chips are data driven from retrieved records, so live mode shows real traders and sample mode shows labelled sample traders. A weak record caps the verdict so it cannot carry a follow. That is the whole thesis in one tap.
2. Tap the crowd check chip for the most crowded asset. Read the component bars and coverage. Row scores elsewhere are labelled quick scores; the full verdict lives on the asset page.
3. Open **SignalProof** and compare a proven trader with the loud one. Sample size and audience are shown apart.
4. Open **CrowdShift** for disagreement, trending and early rows. Open **ThesisRadar** for bull and bear arguments with wrong if lines.
5. Open **Intelligence**, generate the BTC report, then ask **TRIAD AI** which assets have positioning disagreements. Records are cited under the answer.
6. Share a verdict. **Copy share text and link** gives a `/v/<ticker>` link, for example https://triad-0sho.onrender.com/v/BTC. Posted on X it unfurls with the current verdict and score in the card title, then opens the live check. Add `?trader=<name>` to share the trader-adjusted verdict.

Sample mode is labelled in the banner, the top bar pill, every verdict and the downloaded card. With `CENTAUR_API_KEY` set on the server, the same screens read live Centaur records and the pill reads Live Centaur data. Live mode never falls back to sample silently.

## Run it in ten minutes

Requirements: Node 20 or newer. No dependencies to install.

```bash
npm start
# open http://localhost:3000
```

Live data:

```bash
CENTAUR_API_KEY=your_key_here npm start
```

Get a key at https://app.centaur.io/settings/api-keys and register on the challenge page for partner access. The key stays server side and is sent as the `x-api-key` header to `https://api.centaur.io/v2`. Upstream responses cache for 60 seconds. API routes rate limit at 120 requests per minute per IP.

Tests and evidence:

```bash
npm test
npm run evidence
curl http://localhost:3000/api/health
curl "http://localhost:3000/api/verdict?q=BTC"
curl "http://localhost:3000/api/overview" # data driven example traders and assets for defaults
curl "http://localhost:3000/api/intelligence?q=NVDA" # add &trader=<tracked handle> for the trader layer
curl "http://localhost:3000/api/ai?q=Which%20assets%20have%20positioning%20disagreements"
curl "http://localhost:3000/api/snapshots" # bundle metadata, collector status
curl "http://localhost:3000/api/snapshots/compare?asset=BTC" # earliest against latest, insufficient until two bundles
```

## Command line

The same second opinion in the terminal. The CLI is a thin client over the public TRIAD API: every figure it prints comes from the API reply, and `--json` prints that reply exactly as received. From a checkout:

```bash
node bin/triad.js check BTC
npm link          # optional, puts triad on your PATH
triad check NVDA --trader somehandle
```

Commands:

```bash
triad check <ticker> [--trader <handle>]   # FOLLOW, FADE or NO EDGE, score, evidence, coverage
triad clock <ticker>                       # Copy Cost Clock, how late a copy arrives
triad map <ticker>                         # Disagreement Map tension and voices
triad stress <ticker>                      # Thesis Stress Test flip points, simulation only
triad crowded                              # assets where the crowd is most piled in
triad trending                             # assets gaining positioning fastest
triad theses [--asset BTC] [--side long] [--limit 5]
triad trader <handle>                      # skill label, sample size, windows, best and worst calls
triad compare <handle> <handle>            # two tracked traders side by side, up to four
triad health                               # is TRIAD up, live or sample data
triad help
```

`check` shows the verdict, the score out of 100, how many of the six signals had data, one evidence line per component, and the trader layer when a handle is named. A weak or unproven source drags the score and caps it at 24, and the CLI says so plainly, with the trade layer score shown apart, so a loud call can never carry a follow on its own. Row scores in `crowded` and `trending` are labelled quick scores from positioning signals only; `check` is the full verdict.

Flags and environment:

- `--json` prints the raw API reply as JSON for scripts, on every command. Errors go to stderr, still as JSON, with a nonzero exit code.
- `--api-url <url>` talks to a different TRIAD server. `TRIAD_API_URL` sets the default address. With neither set, the CLI talks to the live deployment at https://triad-0sho.onrender.com. Requests time out after 15 seconds and say so, including the free server wake up case.
- Verdict colours, FOLLOW green, FADE red and NO EDGE amber, appear only on a real terminal. `NO_COLOR` set to anything, or `--no-color`, turns them off. Pipes and files never get colour codes.
- Exit codes: 0 success, 1 TRIAD could not answer or the asset or trader was not found, 2 the command was not understood. Human errors are plain sentences with a next step, never internal codes.

## Use TRIAD from Claude or any agent (MCP)

TRIAD is an MCP server too. Any Model Context Protocol client (Claude Code, Claude Desktop, Cursor, a Virtuals or Hummingbot agent) can ask for a second opinion before it copies a trade. The endpoint is stateless streamable HTTP, read only, no key needed:

```bash
claude mcp add --transport http triad https://triad-0sho.onrender.com/mcp
```

Then ask: *"Use TRIAD to check BTC before I copy this call."*

| Tool | What it returns |
| --- | --- |
| `second_opinion` | `ticker`, optional `trader`. FOLLOW, FADE or NO EDGE with score, reason, coverage and the trader, trade and thesis layers. Structured JSON included. |
| `trader_receipts` | `trader`. SignalProof label, scored public calls and horizon stats. |
| `market_overview` | Crowded and trending assets with quick verdicts. |
| `ask_guardian` | `question`. Answer only from retrieved Centaur records, with citations, or an honest refusal. |

Raw call, no SDK:

```bash
curl -s https://triad-0sho.onrender.com/mcp -H 'content-type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"second_opinion","arguments":{"ticker":"BTC"}}}'
```

Verified with the official `@modelcontextprotocol/sdk` client. Code: [src/mcp.js](src/mcp.js).

## Live verdict badges and share links

Drop a live verdict into any README, doc or site. The badge re-reads Centaur every five minutes and links to the full check:

```markdown
[![TRIAD BTC](https://triad-0sho.onrender.com/badge/BTC.svg)](https://triad-0sho.onrender.com/v/BTC)
```

[![TRIAD BTC](https://triad-0sho.onrender.com/badge/BTC.svg)](https://triad-0sho.onrender.com/v/BTC) [![TRIAD ETH](https://triad-0sho.onrender.com/badge/ETH.svg)](https://triad-0sho.onrender.com/v/ETH)

`/v/<ticker>?trader=<name>` links unfurl on X with the current verdict and score in the card, then open the live check.

## Capability matrix

Every feature maps to a documented Centaur read. Nothing is invented. Code: [scoring](src/score.js), [trader rule](src/trader.js), [Centaur client](src/centaur.js), [server routes](src/server.js), [grounded AI](src/ai.js), [reports](src/report.js).

| TRIAD engine | Centaur v2 integration | Status |
| --- | --- | --- |
| SignalProof | `GET /v2/traders`, `GET /v2/traders/stats`, `GET /v2/positions` | Wired, live verified 2026-12-16 |
| CrowdShift, six Position Intelligence views | Trending `GET /v2/signals/trending`, Specialist Ideas `GET /v2/signals/specialist-ideas`, Early Opportunities `GET /v2/signals/early-opportunities`, Crowd Fade `GET /v2/signals/crowd-fade`, Smart Money vs Crowd `GET /v2/signals/smart-money`, Leaders' Book `GET /v2/signals/leaders-book` (no limit parameter; live verified it returns 422 with one) | All six wired and displayed distinctly in CrowdShift and Overview, live verified 2026-12-16 |
| ThesisRadar | `GET /v2/theses`, `GET /v2/assets/{assetId}/theses`, `GET /v2/theses/{thesisId}` | Wired, thesis detail with backers, context check and support links, live verified 2026-12-16 |
| Asset Explorer | `GET /v2/assets`, `GET /v2/assets/stats`, positions and thesis reads | Wired, live verified 2026-12-16 |
| Evidence Explorer | `GET /v2/feed`, `GET /v2/events`, `GET /v2/messages` | Wired, live verified 2026-12-16, no scope failures |
| Alerts | Supported Centaur webhooks and polling | Polling live in app. Signed webhook receiver built at `/api/webhooks/centaur`, registration is an operator step, status shown in Settings |
| Trader rankings | `GET /v2/traders/rankings` | Wired, live verified 2026-12-16 |
| Pending release, deliberately unused | `GET /v2/assets/positioning` | Documented as pending release upstream. TRIAD builds nothing critical on it and does not call it until access is confirmed. Positioning comes from the six views plus asset stats |

Live verified 2026-12-16 through a secure connector: signals, theses, thesis detail, assets, asset stats, traders, trader stats, positions, rankings, feed, events and messages return 200 with the `{success, data, requestId}` envelope; signals carry `calculationAt`, `coverage`, `parameters`, `results`; theses carry `data.theses`; assets, traders, rankings and feed carry `data.results` plus meta.

## Three layers, kept apart

Every screen labels which kind of claim it is making. The three never blend.

- **Verified source data.** Centaur records as retrieved: positioning counts from the six views, trader stats, positions, theses, feed groups, trade events and original source messages. Shown with calculation or retrieval times and source links where the documented shape carries them. Sample mode says sample on the banner, pill, verdict, report and share card.
- **Calculated metrics.** TRIAD formula outputs: verdict score and components, quick scores on rows, skill score, confidence and trader labels. Weights, thresholds and the trader rule are published below and in Settings, and every calculated badge links there. Centaur ranking metrics such as thesis importance are labelled calculated too, with Centaur named as the calculator.
- **AI interpretation.** TRIAD AI answers and the Reading section of reports. Grounded in cited verified records, labelled interpretation, never presented as fact. Thin evidence gets an honest refusal instead of an invented statistic.

## Record types, kept separate

Centaur records are normalized in `src/records.js` before they reach
performance math, evidence counts, the intelligence graph or Guardian
citations.

- **Trade view** (`trade_view`): an opinion with `positionOpened: false`
  and `performance: null`. TRIAD shows plainly that no position opened
  and performance is none. A view never counts as a position or a
  scored call.
- **Trading event** (`trading_event`): a classified action. The flags
  `assumed`, `retrospective` and `autoGenerated` appear as layman
  badges: Assumed, Added later and Made automatically. Each flag cuts
  evidence weight in half, flagged events do not count as confirmed,
  and `sourceMessageId` joins the original source message.
- **Position** (`position`): the only record kind with `open` or
  `closed` state, `openedAt`, optional `closedAt`, and `return30d`.
  Best and worst tracked positions come from validated positions alone.

Evidence Explorer filters by record type and reports separate counts.
Trader receipts do the same. Guardian citations carry the record type
in the citation id, so a view, an event and a position cannot be
mistaken for one another.

## How the verdict works

Score runs from 100 against following the crowd to 100 for following it. Six components, weights sum to 100:

| Component | Weight | Source |
| --- | ---: | --- |
| Smart money alignment | 30 | Smart Money vs Crowd |
| Crowding cost, never positive | 25 | Crowd Fade |
| Specialist cluster | 20 | Specialist Ideas |
| Leaders confluence | 10 | Leaders Book |
| Momentum and timing | 10 | Trending plus Early Opportunities |
| Thesis balance | 5 | Theses importance, long against short |

At 25 or above the verdict is FOLLOW. At 25 or below on the fade side the verdict is FADE. Between them the honest answer is NO EDGE. Missing components score zero and say so. Fewer than two components forces NO EDGE.

Trader layer rule, in `src/trader.js` and unit tested: confidence equals n divided by n plus 20, so small samples shrink toward coin flip. Proven needs at least 20 scored calls, win rate 58 or above, positive median and skill score 35 or above. Antiskilled pattern is the mirror image. Thin samples read Unproven. Proven adds 10 to the verdict. Unproven subtracts 8 and caps the score at 24. Antiskilled pattern subtracts 20 with the same cap.

## Architecture

Zero dependency Node server, server side Centaur client, single page platform frontend.

```text
bin/triad.js     command line client over the public API, unit tested
src/server.js    routes, payload shaping, rate limit, static hosting
src/centaur.js   live client with cache, sample adapters, honest errors
src/score.js     verdict scoring, pure and unit tested
src/trader.js    trader skill rule and verdict adjustment
src/ai.js        grounded assistant intent and answer composition
src/report.js    intelligence report builder
src/webhooks.js  signed Centaur webhook receiver, dedupe, status
src/product.js   Trader DNA, identity, categories, conflicts, graph, thesis monitor
src/provenance.js freshness, provenance records, data quality checks
src/snapshots.js  snapshot collector, storage adapters, scheduler, compare
src/security.js  headers, CSP, CORS, validation, admin token, flags, audit log
src/storage.js   generic Postgres adapter, Neon winner, snapshot and account SQL
src/auth.js      Better Auth scaffold, roles, permissions, guest default
src/sample.js    labelled fixtures in documented Centaur shapes
public/app.js    platform views and router
public/store.js  watchlist and alert logic, unit tested
public/styles.css design system
supabase/migrations account sync schema with row level security
test/            scoring, trader, server and platform tests
```

Auth: TRIAD reads Centaur over REST. The API key lives only in a server environment variable, is sent as the `x-api-key` header from the server, and never reaches the browser, API responses, logs or the share card. Automated tests assert the client bundle carries no key reference and responses never echo one. Centaur MCP uses OAuth rather than API keys; TRIAD uses REST, so no OAuth flow is claimed.

TRIAD API routes: `/api/health`, `/api/snapshots`, `/api/snapshots/:idOrTimestamp`, `/api/snapshots/compare`, `/api/history-trends` captured thesis trend and crowding change, `POST /api/admin/snapshots/capture` token protected, `/api/overview`, `/api/crowdshift`, `/api/board`, `/api/assets`, `/api/asset`, `/api/verdict`, `/api/discover`, `/api/traders`, `/api/trader`, `/api/compare`, `/api/theses`, `/api/thesis`, `/api/evidence-explorer`, `/api/search`, `/api/intelligence`, `/api/report`, `/api/ai`, `/api/evidence`, `/api/webhook-status`, `/api/admin/status` operator token protected, `POST /api/webhooks/centaur`.

## Deploy

Deployed live at https://triad-0sho.onrender.com on Render, mode live verified 2026-12-16. Render blueprint included in `render.yaml`: free plan, start `npm start`, health check `/api/health`. Set `CENTAUR_API_KEY` as a server environment variable when prompted. Any Node host works the same way. Confirm `/api/health` reports `"mode":"live"` after deploy, then run one combined check against a real tracked trader before recording the demo.

Snapshot history: the collector captures timestamped bundles of the six views plus theses and asset stats, hash deduped, modes never mixed. Scheduled capture is live only every `SNAPSHOT_INTERVAL_MS` (default 15 minutes), first capture shortly after boot, `SNAPSHOT_COLLECTOR=off` disables scheduling. Sample bundles need explicit token protected manual capture and stay labelled demo. Storage priority: Postgres via `DATABASE_URL` first (Neon primary; bundles insert into `data_snapshots`, reload on boot, durable when `DATABASE_URL` is set and the driver is installed), then legacy Supabase REST with `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`, then local `data/snapshots.jsonl`, which is ephemeral on Render free. A failed durable write falls through to the next store and says where the bundle landed. Driver missing reads as an honest not durable status with the install command. Credentials stay server side, never shipped to the browser, logged or returned.

Database and auth are optional for the guest demo. Chosen stack after a verified comparison of Supabase, Neon, Clerk, Turso, Appwrite, PocketBase, Firebase and Convex: **Neon Postgres + Better Auth in our own database** (docs/database-auth-decision.md). Set `DATABASE_URL` on Render, apply the migrations with the documented compatibility edits, install `@neondatabase/serverless` and `better-auth`, and auth activates behind `TRIAD_AUTH_ENABLED`. Never store a Centaur key in a user accessible table.

## Caveats, plainly

- Centaur measures public calls from tracked traders, not full brokerage records. TRIAD labels it that way wherever a trader label appears.
- Positioning describes where traders stand. It does not guarantee future returns. This is positioning research, not financial advice.
- Assets outside the signal views return honest NO EDGE with low coverage rather than an error or a dressed up call.
- Positions carry no per call source link in the documented shape, so TRIAD links the trader profile where one exists and never invents a post link.
- Alerts derive when data refreshes. That is honest polling, not a realtime promise. The signed Centaur webhook receiver is built and unit tested against the documented HMAC contract; registering an endpoint and setting `CENTAUR_WEBHOOK_SECRET` is an operator step after deploy, and Settings shows the true status until then.
- Watchlists persist on the device in this build. The Postgres schema and Neon plus Better Auth scaffold are ready for account sync, and no auth is faked in the meantime.
- TRIAD AI is a grounded retrieval layer, not a general chatbot. Questions outside the retrieved records get a refusal with suggested questions.
- Prices are Centaur stored prices with quote times. TRIAD does not fetch fresh prices on demand.
- The documented pending release asset positioning read is not called anywhere. If it ships and access is confirmed, it can join as an extra verified source, never as a silent replacement for the six views.

## Documentation

Architecture, database, security, threat model, OWASP ASVS mapping, data governance, metric methodology, AI safety, backup and recovery, monitoring, testing, deployment, incident response, billing design and privacy draft live in `docs/`. Compliance against the master product prompt, with partials named plainly: [docs/master-prompt-compliance.md](docs/master-prompt-compliance.md). Stack migration to Next.js presentation against this API: [docs/stack-migration-options.md](docs/stack-migration-options.md).

## Roadmap

Account sync and auth on Neon Postgres with Better Auth, Stripe billing behind server side entitlements, thesis backtesting once snapshot history plus horizon outcomes and a named price source support it honestly, shared workspaces, saved report sharing links, thesis support change tracking over time, and an optional LLM phrasing layer behind the same grounded retrieval and claim validation contract. Market Replay is shipped over stored bundles; history accumulates from the first live capture and cannot be backdated.
