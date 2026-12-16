# TRIAD fix log

Status date: 2026-12-16. This log records fixes already landed in
git history (verified from commit log and code at inspection) and
the open audit items from AUDIT_REPORT.md with their status as of
this inspection. Lanes 1 and 2 fixes may land after this log; the
coordinator reconciles statuses before submission. This lane edited
documentation only: no code, no commit, no push, no deploy.

## Landed fixes (in history at inspection)

| When | Commit | Fix | Evidence |
| --- | --- | --- | --- |
| 2026-12-16 | e9b2161 to 2ae795b | FadeCheck core, then trader receipts layer and three-layer verdict | src/score.js, src/trader.js, tests |
| 2026-12-16 | 76bd6a6, 7b420de | Platform endpoints, grounded AI, intelligence reports, watchlists, alerts, three engines | src/server.js, src/ai.js, src/report.js, public/app.js |
| 2026-12-16 | 22243fe | Pre-deploy fixes: data-driven live defaults, quick-score labels, README proof | README.md, src/server.js |
| 2026-12-16 | b475f4b | Centaur v2 full map: thesis detail, Evidence Explorer, signed webhook receiver; leaders-book limit trap and messages asset-filter trap handled | src/centaur.js, src/webhooks.js |
| 2026-12-16 | 5ac8b02 | Six Position Intelligence views, three-layer labelling, key hygiene tests | public/app.js, test/ |
| 2026-12-16 | 19df554 | Brand system, premium shell, command palette, design review | public/brand/, public/styles.css, docs/design-review.md |
| 2026-12-16 | 4e96f64 | Master prompt gap close: product intelligence, AI claim validation, provenance, resilience (retry, breaker), security helpers, platform schema (24 tables), docs suite | src/product.js, src/provenance.js, src/security.js, supabase/migrations/, docs/ |
| 2026-12-16 | aa10726 | Snapshot collector and Market Replay; history from first live capture, mode separation, hash dedupe | src/snapshots.js, test/snapshots.test.js |
| 2026-12-16 | 43f01ba | Neon Postgres primary snapshot storage via DATABASE_URL, Supabase REST legacy fallback, local JSONL last | src/snapshots.js, src/storage.js |
| 2026-12-16 | ac24db8 | Auto-schema bootstrap after live 42P01 on empty Neon: idempotent CREATE TABLE/INDEX IF NOT EXISTS before first insert/load | src/storage.js, test/storage-schema.test.js, docs/database.md |
| 2026-12-16 | 9b00f5f | README live proof: deployed URL, live verification snapshot, test count at that time | README.md |
| 2026-12-16 | e0bcbb5 | Scaling and clean interface: fluid responsive system, plain product surface | public/styles.css, public/app.js |

Test state after these: 135/135 passing at this inspection
(`npm test`), AI eval 20/20, evidence script runs in sample mode.

## Open items from AUDIT_REPORT.md

Status key: Open = not fixed at inspection. External = needs a
person or third party. By design = honest current state, fix is a
future feature, not a defect patch.

| ID | Item | Severity | Status at inspection | Owner lane |
| --- | --- | --- | --- | --- |
| AUD-01 | Demo video, X post, DM, registration | P0 | External, open | Operator |
| AUD-02 | Neon driver not reproducible from repo | P1 | Open | Fix lane / operator |
| AUD-03 | Rate limit keyed on socket IP behind proxy | P1 | Open, suspected live impact | Fix lane |
| AUD-04 | Free-tier sleep on judged link | P1 | External, mitigate by warming | Operator |
| AUD-05 | Documentation drift (counts, stale claims) | P1 | Root audit set written; in-place sweep open | Docs / fix lane |
| AUD-06 | Validators not wired into routes | P2 | Open | Fix lane |
| AUD-07 | Auth scaffold not mounted, guest mode | P2 | By design | Post-deadline |
| AUD-08 | Migrations unexecuted, Supabase-shaped, auto-schema divergence | P2 | Open | Post-deadline |
| AUD-09 | Webhook endpoint not registered | P2 | External, open | Operator |
| AUD-10 | CSP transitional inline allowances, Safari risk | P2 | Open | Fix lane |
| AUD-11 | Feature flags descriptive, not enforced | P2 | Open | Fix lane |
| AUD-12 | Unbounded in-memory maps | P2 | Open | Fix lane |
| AUD-13 | Admin capture drain per-chunk cap | P2 | Open | Fix lane |
| AUD-14 | Public health/webhook status detail | P3 | Accepted for submission | Review post-launch |
| AUD-15 | Audit ring coerces webhook outcomes | P3 | Open | Fix lane |
| AUD-16 | Permissive method handling on read routes | P3 | Open | Fix lane |
| AUD-17 | No CI, no E2E, k6 unrun, RLS untested | P2 | Open | Post-deadline |
| AUD-18 | Centaur commercial terms unconfirmed | P2 launch | External, open | Operator |
| AUD-19 | Young snapshot history, no backtesting | P3 | By design | Time |
| AUD-20 | Static serving string checks, traversal tests owed | P3 | Open, exploitability unverified | Fix lane |
| AUD-21 | Accidental sample-mode submission risk | P3 | Checklist mitigation | Operator |

## How to update this log

When a fix lands, move the row to Landed with commit hash, files
touched and the test that proves it. Do not mark AUD-01, AUD-04,
AUD-09 or AUD-18 fixed from code alone; they close on external
evidence (posted link, timed cold start, signed test delivery,
written terms).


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
