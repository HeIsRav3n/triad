# TRIAD architecture

Status date: 2026-12-16. Reconciled record; detail in
docs/architecture.md and docs/stack-migration-options.md. Where the
older architecture doc says 21 endpoints, read 26 API paths
(AUD-05).

## Stack reality

Zero-dependency Node 20+ server (Render pins Node 24), vanilla
single-page frontend, hand-built design tokens in public/styles.css,
no build step, `npm start` and it runs. Not Next.js, React,
TypeScript, Tailwind, shadcn/ui, Recharts or React Three Fiber;
that stack is the documented migration destination, deliberately not
shipped on deadline day because the judged assets are the
second-opinion mechanism, the verified Centaur integration and
three-layer honesty. The JSON API is framework independent by
design, so migration is a frontend project against the same routes,
not a rebuild.

Chosen account stack: Neon Postgres plus Better Auth in TRIAD's own
database (docs/database-auth-decision.md). Scaffold only today:
src/auth.js is not mounted, better-auth is not installed, guest mode
is the live default, watchlists persist in device localStorage.
Supabase-named migrations ship as standard Postgres schema; live
snapshot storage is Neon via DATABASE_URL. Stripe is design only.
Webhook receiver is built; registration is an operator step. The
pending-release Centaur positioning read is deliberately unused.

## Pipeline

```text
Centaur v2 REST (server-side, x-api-key, 60s cache, retry, breaker)
  six Position Intelligence views, traders, stats, positions,
  rankings, theses, thesis detail, assets, asset stats,
  feed, events, messages
        |
src/centaur.js    live client, sample adapters, honest typed errors,
                  never silent sample fallback
        |
Layer 1 VERIFIED  records as retrieved, calculation/retrieval times,
                  source links where the shape carries them
        |
Layer 2 CALCULATED src/score.js verdict (weights 30/25/20/10/10/5),
                  src/trader.js skill rule and cap, src/product.js
                  Trader DNA, identity, categories, conflicts,
                  graph, thesis development. Pure, unit tested.
                  product.js is served verbatim to the browser so
                  UI numbers and tests run identical code.
        |
Layer 3 INTERPRETATION src/ai.js grounded answers with cited record
                  ids and honest refusal, src/report.js Reading
                  sections. No external LLM key required or claimed.
        |
src/server.js     26 API paths, static hosting, signed webhook
                  receiver, per-IP rate limit, security headers,
                  CORS allowlist, admin token routes
public/           index.html shell, app.js hash-router platform,
                  store.js watchlist/alert logic, styles.css,
                  brand/ SVG family
```

Three engines sit on the pipeline: SignalProof (trader
verification), CrowdShift (six positioning views), ThesisRadar
(narrative verification), plus the signature second opinion: one
ticker, optional trader, verdict FOLLOW, FADE or NO EDGE with
components, coverage and a shareable card. A weak or unproven source
drags the verdict and caps it below FOLLOW.

## Modules

| File | Responsibility | State |
| --- | --- | --- |
| src/server.js | Routes, payload shaping, rate limit, static hosting, admin and webhook wiring | Live |
| src/centaur.js | Live client, cache, retry, breaker, sample adapters | Live |
| src/score.js | Verdict scoring, pure | Live, tested |
| src/trader.js | Skill rule, confidence shrinkage, verdict adjustment and cap | Live, tested |
| src/product.js | Trader DNA, identity attribution, categories, conflict detector, intelligence graph, thesis monitor | Live, shared with browser |
| src/ai.js | Grounded intent, answer composition, claim validation | Live, eval 20/20 |
| src/report.js | Intelligence report builder, nine sections, layers apart | Live |
| src/provenance.js | Freshness classification, provenance records, data-quality checks, methodology version | Live |
| src/snapshots.js | Collector, scheduler (live-only, 15 min, jitter), storage priority chain, compare, Market Replay data | Live; durable when Neon provisioned |
| src/storage.js | Generic Postgres adapter, Neon detection, dynamic driver import, auto-schema bootstrap, owner-scoped account SQL | Live for snapshots; account SQL awaits auth |
| src/security.js | Headers, CSP, CORS, body caps, validators, admin token, flags, audit ring | Live except validators and flag gating (AUD-06, AUD-11) |
| src/webhooks.js | HMAC verification, dedupe, delivery status | Built; unregistered (AUD-09) |
| src/auth.js | Better Auth scaffold: config, roles, permissions, MFA guard, principal mapping | Scaffold, not mounted |
| src/sample.js | Labelled fixtures in documented Centaur shapes | Live in sample mode |
| public/app.js | Platform views, router, command palette, three-layer badges | Live |
| public/store.js | Watchlist and alert logic, unit tested from Node | Live, localStorage persistence |
| scripts/ | evidence.mjs, ai-eval.js, load-test-local.js, load-test.k6.js | Evidence and eval run; k6 unrun at scale |

## Data flow and storage

Reads are request-driven through the 60 second cache. The snapshot
collector additionally captures timestamped bundles (six views plus
theses and asset stats), hash deduped, modes never mixed, scheduled
live-only every SNAPSHOT_INTERVAL_MS (default 15 minutes) with
jitter and circuit-breaker respect. Storage priority: Postgres via
DATABASE_URL (Neon primary, auto-schema bootstrap, boot reload),
then legacy Supabase REST, then local data/snapshots.jsonl which is
ephemeral on Render free. A failed durable write falls through and
the result says where the bundle landed. Driver reproducibility gap:
AUD-02. History starts at first live capture 2026-12-16 and cannot
be backdated; compare needs two same-mode bundles.

## Deployment shape

One Render web service from render.yaml: free plan, build is a no-op
echo (zero dependencies), start npm start, health check /api/health,
NODE_VERSION 24, CENTAUR_API_KEY, DATABASE_URL, BETTER_AUTH_SECRET
and BETTER_AUTH_URL as dashboard secrets (sync false),
TRIAD_AUTH_ENABLED 0. Live at https://triad-0sho.onrender.com; the
GitHub repo is private and the live link is the submission route.
Free-tier sleep and its scheduler gaps: AUD-04.

## Migration path (post-deadline, not shipped)

Next.js presentation against the same API, Better Auth mounted at
/api/auth/* on Neon with the compatibility edits in DATABASE_REVIEW.md,
Stripe behind server-side entitlements, webhook registration,
optional LLM phrasing behind the same retrieval and claim-validation
contract, thesis backtesting once history plus horizon outcomes and
a named price source exist. Order and rationale:
docs/stack-migration-options.md, docs/product-roadmap.md.
