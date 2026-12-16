# TRIAD testing

Status date: 2026-12-16.

## Unit and integration tests

```bash
npm test          # node --test test/*.test.js, zero dependencies
npm run evidence  # evidence script: worked examples from fixtures
```

Suites: `score` (verdict components, thresholds, coverage),
`trader` (skill rule, small-sample penalty, verdict cap),
`product` (Trader DNA, categories, conflicts, graph, thesis
development), `server` (routes, envelopes, honest errors, webhook
signature and dedupe), `platform` and `layers` (three-layer
labelling, capability wiring), `design` (UI structure), and
`security` (headers/CSP, CORS allowlist, body caps, validators,
admin token fail-closed, feature flags, audit ring).

Latest recorded run, 2026-12-16: **83 tests, 83 passing, 0
failing** (`npm test`, Node 24). That count includes the 12
security tests added with `src/security.js`. Re-run before quoting
the number anywhere else; the README proof block carries the
submission count.

Testing principles: scoring and product calculations are pure
functions tested against labelled fixtures in documented Centaur
shapes; server tests run the real HTTP server on an ephemeral
port in sample mode; tests assert the client bundle carries no API
key reference and responses never echo one; honesty behaviours
(sample labelling, missing-component zero, thin-evidence refusal,
weak-source cap) are tested as features, not afterthoughts.

Known coverage gaps: no browser end-to-end suite (views are
checked by design tests plus manual screenshot review), no live
Centaur calls in CI (live reads were verified manually through a
secure connector on 2026-12-16; upstream shape drift would surface
as data-quality events once sync is live), no RLS tests yet
because no Supabase project is connected; the two-user RLS check
in docs/database.md is a launch gate.

## SQL check

The platform migration
(`supabase/migrations/20261216120000_triad_platform.sql`) was
checked by careful manual review against the conventions of the
first migration: every table has a primary key, foreign keys
reference existing tables (`auth.users`, `subscription_plans`,
`source_records`, `data_sync_runs`, `job_runs`,
`metric_definitions`), check constraints use valid enum lists,
partial unique indexes carry their `where` clauses, RLS is enabled
on all 24 tables, and no credential columns exist. No local
Postgres, `psql`, `pg_query` or `sqlfluff` was available in the
build environment, so **the migration has not been executed
against a real Postgres yet**. First application to a Supabase
project (or a local Postgres with an `auth` schema stub) is a
launch step, followed by the two-user RLS verification. Do not
describe the schema as applied until that has happened.

## Load testing

Two runners, both honest about what they measure:

- `scripts/load-test-local.js`: zero-dependency Node runner.
  Configurable base URL, concurrency, request count and paths.
  Reports latency percentiles, status mix, and separates 429
  rate-limit responses from real failures.
- `scripts/load-test.k6.js`: k6 profile ramping 100 to 500 to
  1000 virtual users with thresholds (error rate under 1%, p95
  under 500 ms, p99 under 1500 ms). For a staging or paid
  instance, not the free demo service.

The standing caveat: the API rate limits at 120 requests per
minute per IP, so a single load generator mostly measures the
limiter. A capacity read needs the limit raised on staging or
generators spread across IPs, and the report must say which.
Sample mode measures TRIAD alone; live mode also measures Centaur
behind the 60-second cache and must be labelled as such.

### Recorded local run, 2026-12-16

Sample mode server on a local port, killed after the run:

```text
$ node scripts/load-test-local.js --base-url http://localhost:3177 \
    --concurrency 10 --requests 70
Elapsed: 0.20s, throughput: 351.0 req/s
Latency p50 10.6ms p95 55.1ms p99 63.4ms max 63.4ms
Statuses: 200x70
Rate-limited (429): 0. Server errors (5xx): 0. Network errors: 0.
```

Paths cycled: health, overview, board, verdict (BTC), traders,
crowdshift, theses. 70 requests stays under the per-IP limiter, so
this is a latency smoke of the sample-mode app on one machine, not
a capacity claim. The 100/500/1000 VU k6 stages have **not** been
run; they wait for a staging instance with the rate limit raised,
and their results belong in this file when they exist.
