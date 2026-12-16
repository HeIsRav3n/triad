# TRIAD test report

Status date: 2026-12-16. Results below were run during this audit
inspection on the repo as found. docs/testing.md records an older
83-test run and is stale (AUD-05); this file is the reconciled
record. README says 134/134; the suite as inspected is 135.

## Runs performed

| Command | Result | Notes |
| --- | --- | --- |
| `npm test` (node --test test/*.test.js) | **135/135 passing**, 0 failing, about 4.2s | Zero dependencies, Node test runner |
| `npm run evidence` | Runs | Sample mode; weights sum 100, thresholds follow 25 fade -25 min coverage 2; worked verdicts BTC FADE -69, NVDA FOLLOW 64, SOL NO EDGE -6; trader-layer cap examples shown |
| `node scripts/ai-eval.js` | **20/20 passing** | factual 2/2, citation 2/2, retrieval 2/2, temporal 2/2, hallucination 3/3, permission 2/2, consistency 1/1, insufficient 2/2, prompt-injection 4/4 |

Live check: health was read from a crawl stamped 2026-12-16
07:07 UTC showing mode live, breaker closed, neon-postgres driver
ready, with a pre-auto-schema 42P01 load warning and local-fallback
capture. README records the first durable neon-postgres bundle at
07:09:08Z after the fix. Current live state was not re-proven by
this lane and must be rechecked before submission
(DEPLOYMENT_CHECKLIST.md).

## Suite inventory

| Suite | Tests | Covers |
| --- | ---: | --- |
| test/score.test.js | 9 | Verdict components, weights, thresholds, coverage, missing-component zero |
| test/trader.test.js | 9 | Skill rule, small-sample penalty, proven/antiskilled/unproven, verdict cap |
| test/product.test.js | 10 | Trader DNA, identity attribution, categories, conflicts, graph, thesis development |
| test/platform.test.js | 21 | Platform endpoints, overview defaults, watchlist and alert logic |
| test/layers.test.js | 8 | Three-layer labelling, capability wiring, pending positioning read never called |
| test/server.test.js | 11 | Routes, envelopes, honest errors, webhook signature and dedupe, admin token routes |
| test/security.test.js | 12 | Headers and CSP, CORS allowlist, body caps, validators, admin fail-closed, flags, audit ring |
| test/resilience.test.js | 11 | Retry bounds, backoff, Retry-After, circuit breaker, timeout honesty |
| test/ai-safety.test.js | 11 | Grounding, refusal, claim validation, injection isolation |
| test/snapshots.test.js | 13 | Collector, scheduler live-only, dedupe, mode separation, storage priority, fallback honesty |
| test/storage-schema.test.js | 6 | Auto-schema DDL idempotent and non-destructive, bootstrap once, failure honesty |
| test/database-auth.test.js | 7 | Auth config validation, roles, permissions, MFA guard, storage status |
| test/design.test.js | 4 | UI structure, brand assets, responsive shell markers |
| test/master.test.js | 3 | Master wiring: routes, docs and capability presence |
| Total | 135 | |

Principles verified in the suites: scoring and product calculations
are pure functions against labelled fixtures in documented Centaur
shapes; server tests run the real HTTP server on an ephemeral port
in sample mode; key hygiene is asserted (client bundle carries no
key reference, responses never echo one); honesty behaviours (sample
labelling, missing-component zero, thin-evidence refusal, weak-source
cap, driver-missing status, secret-free warnings) are tested as
features.

## Load testing state

scripts/load-test-local.js (zero-dependency) recorded run
2026-12-16, sample mode, concurrency 10, 70 requests: 351 req/s,
p50 10.6ms, p95 55.1ms, p99 63.4ms, all 200, no 429s. That stays
under the 120/minute per-IP limiter, so it is a latency smoke, not a
capacity claim. scripts/load-test.k6.js profiles 100, 500 and 1000
virtual users with error and percentile thresholds; those stages
have not been run and need a staging or paid instance with the
limiter raised or generators across IPs. Live-mode load also
measures Centaur behind the 60 second cache and must be labelled.

## Coverage gaps (honest)

- No browser end-to-end suite; views are covered by design tests
  plus manual screenshot review (docs/screenshots/). Safari CSP
  behaviour (AUD-10) is therefore suspected, not proven.
- No live Centaur calls in tests; live reads were verified manually
  2026-12-16. Upstream shape drift would surface at runtime, not in
  CI. There is no CI workflow in the repo (AUD-17).
- Migrations not executed against real Postgres; RLS and two-user
  isolation untested (AUD-08).
- Auth, billing, cross-tenant and entitlement tests wait for those
  systems to exist; scaffold logic is unit tested only.
- Static traversal variants, proxy rate-limit behaviour and
  chunked-body admin drain lack explicit tests (AUD-20, AUD-03,
  AUD-13).
- AI eval is 20 curated cases; it proves the contract on those
  cases, not general answer quality. No external LLM is in the loop.

## Pre-submission test gate

Run npm test and node scripts/ai-eval.js on the exact commit being
submitted, confirm counts quoted anywhere match that run, warm the
live service, verify health mode live with durable snapshot storage
and no loadWarning, run one verdict against a real tracked trader,
one CrowdShift read and one thesis detail on the live link.


## Audit fix reconciliation (2026-12-16, coordinator synthesis)

Lanes 1 and 2 implemented fixes after the documentation inspection above.
Current verified state: **167/167 tests pass**, AI eval 20/20, evidence runs
(BTC FADE -64, NVDA FOLLOW 60 after removing smart-money gap double-count).
Fixed in this pass: per-client rate limiting behind proxy with webhook/admin
budgets, HTTPS-only upstream links, sanitizer decode-order, bounded
single-flight cache, input/method/body caps, webhook replay dedupe, Neon
driver declared with lockfile and `npm ci` build, exact-or-unambiguous
asset/trader resolution, latest-window snapshot load, thesis dedupe,
denominator naming, navigation race/loading/not-found, compare clipping,
corrupt saved-state recovery, search/palette keyboard and focus, plain
language error surface, form guidance, scroll preservation, accessibility
labels/contrast. Remaining open: demo video/X post/DM/registration (external),
free-tier sleep, auth/Better Auth scaffold not live, webhook unregistered,
CSP transitional inline allowances, RLS/E2E/k6 unrun, Centaur terms.
Live site serves pre-fix build until parent pushes and Render redeploys.
