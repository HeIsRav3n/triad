# TRIAD architecture

Status date: 2026-12-16. This document describes what runs today,
what is designed but not live, and the migration path. Where the
two differ, it says so plainly.

## The central pipeline

TRIAD is one pipeline with three labelled layers. Every screen,
report and API response states which layer a claim belongs to, and
the layers never blend.

```text
Centaur v2 REST (server-side, x-api-key)
  signals (six Position Intelligence views) · traders · positions
  theses · assets · feed · events · messages · rankings
        |
        v
src/centaur.js   live client, 60s cache, sample adapters,
                 honest errors, never silent sample fallback
        |
        v
Layer 1  VERIFIED source data   records as retrieved, with
         calculation/retrieval times and source links where the
         documented shape carries them
        |
        v
Layer 2  CALCULATED metrics     src/score.js verdict,
         src/trader.js skill rule, src/product.js Trader DNA,
         CrowdShift categories, conflict detector, graph,
         thesis development. Pure functions, unit tested,
         weights published (docs/metric-methodology.md)
        |
        v
Layer 3  AI INTERPRETATION      src/ai.js grounded answers and
         src/report.js Reading sections. Cited records only,
         labelled interpretation, honest refusal on thin
         evidence. No external model key required today.
        |
        v
src/server.js    21 JSON endpoints + static hosting + signed
                 webhook receiver + per-IP rate limit
public/app.js    single-page platform, hash router, three-layer
                 badges on every claim
```

The signature experience sits on top of the pipeline: one ticker,
optional trader, one verdict (`FOLLOW` / `FADE` / `NO EDGE`) with
every component explained and coverage shown. A weak or unproven
source drags the verdict and can never carry a follow on its own.

## Three engines, one platform

- **SignalProof** verifies the trader: tracked win rate and returns
  at 1, 7 and 30 days, sample size shown, small samples penalised.
- **CrowdShift** reads positioning through all six Centaur Position
  Intelligence views, named as documented: Trending, Specialist
  Ideas, Early Opportunities, Crowd Fade, Smart Money vs Crowd,
  Leaders' Book. The documented pending-release asset positioning
  read is deliberately not called until access is confirmed.
- **ThesisRadar** verifies the narrative: ranked bullish and
  bearish theses with backers, what must be true, and the wrong-if
  line for each argument.

The full feature-to-endpoint mapping is the capability matrix in
the README. Summary: every engine maps to documented Centaur v2
reads, live verified 2026-12-16 (signals, theses, assets, traders,
rankings, feed, events, messages all returned 200 in the
`{success, data, requestId}` envelope). Alerts are polling today;
the signed webhook receiver is built and tested, registration is
an operator step. Nothing in the matrix is invented, and the
README remains the canonical version if this summary drifts.

## Stack today, and the deviation stated plainly

Today: zero-dependency Node 20+ server (`src/server.js`), vanilla
single-page frontend (`public/`), hand-built design tokens,
localStorage persistence for watchlists and alerts, Supabase schema
shipped but not wired, Render blueprint for deploy. No build step,
no dependencies to install, `npm start` and it runs.

The originally sketched stack (Next.js, TypeScript, Tailwind,
shadcn/ui, Supabase Auth, Recharts, React Three Fiber) is **not**
what shipped. That was a deliberate deadline decision, recorded in
`docs/stack-migration-options.md`: the judged assets are the
second-opinion mechanism, the verified Centaur integration and the
three-layer honesty, and a rewrite on deadline day would have put
all three at risk for presentation gains. The API surface (21 JSON
endpoints with layer provenance) is framework independent by
design, so the migration is a frontend project, not a rebuild.

## Next.js migration plan (post-deadline)

Option D from the stack options doc: Node API plus Next.js
frontend, done properly after submission.

1. **Contract freeze.** Tag the submitted commit. Document the 21
   endpoints as API v1 with example responses, provenance fields
   and error shapes. Contract tests so the frontend cannot
   silently break the API.
2. **Frontend skeleton.** Next.js App Router + TypeScript +
   Tailwind in a separate folder, design tokens mapped from the
   current CSS variables, shadcn/ui components adopted manually
   (button, card, table, tabs, dialog, command, skeleton, badge),
   themed to TRIAD tokens. Deploy the skeleton early on Render
   (standalone output, `next start`) to prove build and env wiring
   before parity work. Vercel stays optional, never a dependency.
3. **View parity.** Overview; Discover Traders, Assets and
   Opportunities; SignalProof, CrowdShift and ThesisRadar;
   Intelligence, Guardian, Evidence, History and Reports;
   Saved Research, Watchlists, Alerts and Settings, with
   breadcrumbs and existing deep links preserved. Three-layer
   badges and honest sample/live labelling preserved everywhere.
   Recharts for positioning and performance charts.
4. **Supabase auth and persistence.** Run both migrations, verify
   RLS with tests, `@supabase/ssr` sessions, magic link first.
   Move watchlists, alerts, reports and AI history from
   localStorage behind RLS with a one-time import; guest mode
   retained. This is also where MFA and RBAC land
   (docs/security.md, docs/owasp-asvs-mapping.md).
5. **Motion.** React Three Fiber emblem and engine-convergence
   visual, lazy loaded, static SVG fallback, reduced-motion
   respected, mobile GPU budget.
6. **Cutover.** View-by-view parity checklist, performance and
   accessibility audit, keep the Node frontend as fallback for one
   cycle, then update README and demo.

Effort estimate: 3 to 5 focused days to parity plus auth. The
scoring, trader rule, Centaur client, grounded AI, reports and
webhooks carry over unchanged; only presentation is rewritten.

## Data flow and trust boundaries

- The Centaur API key exists only in a server environment variable,
  is sent as `x-api-key` from the server, and never reaches the
  browser, API responses, logs or share cards. Tests assert the
  client bundle carries no key reference.
- Source post text is untrusted evidence: HTML stripped on the
  server, escaped in the UI, links https-only.
- Sample mode is labelled on the banner, top bar pill, every
  verdict, report and share card. Live mode never falls back to
  sample silently; upstream failure is an honest error.
- Persistence today is device-local. The Supabase schema
  (docs/database.md) is the designed account layer; no sign-in is
  faked in the meantime.

## Scaling shape

Stateless Node service, 60-second upstream cache, per-IP rate
limit. Horizontal scaling needs the cache and rate limiter moved
to shared storage (Redis or the database) and is not claimed
today. Load behaviour and its limits: docs/testing.md.
