# TRIAD audit report

Status date: 2026-12-16. Deadline: 2026-12-16 23:59 UTC.
Live: https://triad-0sho.onrender.com (private GitHub repo; the live
link is the submission route).
Scope of this lane: documentation only. No code was edited, nothing
committed, pushed or deployed by this audit.
Fix status is as of this inspection. Lanes 1 and 2 fixes may land
after this report; the coordinator reconciles FIX_LOG.md against them.

Evidence labels used throughout:

- **Verified**: read in code, reproduced by a command, or seen in a
  dated live response during this inspection.
- **Suspected**: code shape implies it, but live topology or a browser
  is needed to prove it.
- **Untestable here**: needs credentials, a live account, a browser,
  or an external party. Named, never guessed.

Inspection basis (verified): repo tree, README.md, docs/ (24 files),
src/ (14 modules), public/, supabase/migrations/ (2 files, 35 tables),
render.yaml, package.json, test/ (14 suites). `npm test` run during
inspection: **135/135 passing**. `npm run evidence`: runs, sample
mode. `node scripts/ai-eval.js`: **20/20**. Live health was read from
a crawl stamped 2026-12-16 07:07 UTC (mode live, breaker closed,
snapshot storage neon-postgres driver ready); that crawl predates the
auto-schema fix, so current live state must be rechecked before
submission and is not claimed from that crawl alone.

Stack reality, stated once and applied everywhere below:
zero-dependency Node server and vanilla single-page frontend.
Not Next.js, React, Tailwind or shadcn; those are a documented
migration destination (docs/stack-migration-options.md), not shipped.
Neon Postgres plus Better Auth is the chosen account stack; the
Better Auth scaffold (src/auth.js) is not mounted and guest mode is
the live default. Supabase-named migrations ship as standard Postgres
schema. Snapshot collector writes durably to Neon when DATABASE_URL
and its driver are present. Centaur v2 endpoints in the matrix were
live verified 2026-12-16. The pending-release positioning read is
deliberately unused. The signed webhook receiver is built; endpoint
registration with Centaur has not happened. Stripe is design only.

## Severity summary

| Severity | Count | Meaning here |
| --- | ---: | --- |
| P0 | 1 | Submission-blocking external gate, not a code defect |
| P1 | 5 | Fix or consciously accept before judging |
| P2 | 9 | Fix soon after submission |
| P3 | 6 | Polish, drift, minor hardening |

No verified P0 code defect was found. The product runs, tests pass,
and honest degradation (sample labelling, no silent fallback, thin
evidence refusal) is implemented and tested.

## Issues

### AUD-01 Demo video, X post, DM and registration still open
- Page/component: submission package (README proof block, docs/x-post.md, docs/submission-dm.md, docs/demo-script.md)
- Problem: README carries "Demo video: placeholder". The challenge
  route needs an X demo post tagging @centaur_io plus a DM with the
  live link or repo, and registration confirmation. None is recorded
  as done in the repo.
- Why it matters: a working product that is not submitted scores zero.
- Severity: P0. Evidence: verified (repo state); external completion untestable here.
- Repro: read README proof block; check docs/master-prompt-compliance.md remaining gates.
- Root cause: operator steps, correctly kept out of code.
- Solution: record 90 second demo, warm the live service first, post,
  DM, confirm registration, replace the placeholder with the link.
- Files: README.md, docs/demo-script.md, docs/x-post.md, docs/submission-dm.md
- Test: open the posted link and DM thread; confirm README link resolves.
- Fix status at inspection: open, external.

### AUD-02 Neon driver is not reproducible from the repo
- Page/component: snapshot durability (src/storage.js, src/snapshots.js, package.json, render.yaml)
- Problem: package.json declares zero dependencies and render.yaml
  build is `echo "no dependencies to install"`, yet durable Neon
  storage dynamically imports `@neondatabase/serverless`. The dated
  live health crawl reported driver ready and README reports a
  durable neon-postgres bundle at 2026-12-16T07:09:08Z, so the live
  instance has the driver somehow; a fresh deploy from this repo
  alone would not.
- Why it matters: redeploy or rollback could silently lose durable
  history and fall back to ephemeral local JSONL (honestly labelled,
  but history is the Market Replay asset).
- Severity: P1. Evidence: verified repo gap; live provisioning path untestable here.
- Repro: fresh clone, set DATABASE_URL, `npm start`, capture; status
  reads driver missing. Compare with live health driver ready.
- Root cause: zero-dependency deadline stance; driver kept optional.
- Solution: add `@neondatabase/serverless` as the single pinned
  dependency and a real install build command, or document exactly
  how Render provisions it and pin that. Re-verify durable true after.
- Files: package.json, render.yaml, src/storage.js, docs/deployment.md
- Test: clean deploy, POST manual capture with operator token, health
  shows storage neon-postgres, durable true, no loadWarning; restart
  and confirm bundle reloads from Neon.
- Fix status at inspection: open.

### AUD-03 Rate limit keyed on socket IP behind the Render proxy
- Page/component: all /api routes (src/server.js rateLimited)
- Problem: buckets key on `req.socket.remoteAddress` with no
  forwarded-for handling. Behind a platform proxy that address may be
  the proxy, collapsing all visitors into one 120/minute bucket.
- Why it matters: judges arriving together could rate-limit each
  other during the demo window.
- Severity: P1. Evidence: suspected (code verified; live proxy topology untestable here).
- Repro: from two networks, drive combined API traffic past
  120/minute and watch for 429s on the second client; or inspect
  whether remoteAddress varies per client in logs.
- Root cause: single-instance limiter written for direct hosting.
- Solution: trust exactly one proxy hop and key on the first
  X-Forwarded-For entry when present, with spoofing notes; or raise
  the limit for the judging window. Also bound the buckets Map
  (AUD-12).
- Files: src/server.js, test/server.test.js
- Test: unit test with forwarded headers; two-client live check.
- Fix status at inspection: open.

### AUD-04 Free-tier sleep on the judged link
- Page/component: deployment (render.yaml plan free)
- Problem: service sleeps after idle; first load can wait roughly a
  minute. Snapshot scheduler also pauses while asleep, so history
  has gaps during sleep.
- Why it matters: first judge impression and demo recording; replay
  gaps must be read as gaps, not market stillness.
- Severity: P1. Evidence: verified plan; exact wake time untestable here.
- Repro: leave idle 15+ minutes, time first /api/health.
- Root cause: free plan, cost decision.
- Solution: warm before recording and before deadline; consider paid
  instance for judging window; keep gap labelling in Market Replay.
- Files: render.yaml, docs/deployment.md
- Test: timed cold health check recorded in DEPLOYMENT_CHECKLIST.md.
- Fix status at inspection: open, operational.

### AUD-05 Documentation drift: counts and stale "not live" claims
- Page/component: README.md, docs/testing.md, docs/architecture.md, docs/security.md, docs/database.md, docs/deployment.md, docs/threat-model.md, docs/owasp-asvs-mapping.md, docs/stack-migration-options.md
- Problem: README says 134/134 tests (actual 135/135 at inspection);
  docs/testing.md records 83; architecture and stack docs say 21 JSON
  endpoints (26 API paths exist in src/server.js); security,
  deployment, threat model and OWASP docs say no admin route exists
  (two token-protected admin routes are live in code);
  docs/database.md opens "No database is connected" while Neon
  snapshot storage is live; README says PNG screenshots are not
  pushed to GitHub while docs/screenshots PNGs are tracked in git.
- Why it matters: judges and the coordinator read docs as truth;
  stale honesty claims undercut the honesty positioning.
- Severity: P1. Evidence: verified by grep and test run.
- Repro: `npm test`; grep "134", "83 tests", "21 JSON", "No admin
  route", "No database is connected"; `git ls-files docs/screenshots`.
- Root cause: fast deadline iteration; docs written per lane, counts
  and status lines not swept after merges.
- Solution: this audit set at repo root is the reconciled record;
  sweep the named lines in README and docs/ in the fix lane.
- Files: listed above; root audit set.
- Test: grep returns no stale claims; counts match a fresh test run.
- Fix status at inspection: root set written; in-place sweep open.

### AUD-06 Input validators exist but are not wired into routes
- Page/component: API routes (src/security.js validators, src/server.js)
- Problem: validateTicker, validateHandle, validateId and
  validateLimit are implemented and unit tested, but src/server.js
  does not import them. Routes check presence and thesis id shape;
  query length is capped only on /api/ai (2000 chars). Long or
  malformed q values reach the Centaur client (search terms are
  encodeURIComponent'd; id lists are integer-filtered, which limits
  injection risk).
- Why it matters: docs/security.md implies validation is enforced;
  unbounded inputs waste upstream quota and cache entries.
- Severity: P2. Evidence: verified.
- Repro: grep imports in src/server.js; request /api/verdict with a
  5000 character q in sample mode.
- Root cause: coordinator wiring step recorded in security.js header
  never completed for validators.
- Solution: wire validators at route entry, return structured 400s,
  cap q lengths consistently.
- Files: src/server.js, src/security.js, test/security.test.js, test/server.test.js
- Test: malformed and oversized inputs return 400, valid flows unchanged.
- Fix status at inspection: open.

### AUD-07 Auth scaffold not mounted; guest mode is the product
- Page/component: accounts (src/auth.js, render.yaml TRIAD_AUTH_ENABLED=0)
- Problem: src/auth.js (roles, permissions, MFA guard, session
  mapping) is not imported by src/server.js; better-auth is not a
  dependency; no /api/auth routes exist. Watchlists and alerts are
  device localStorage only.
- Why it matters: any claim of accounts, sync, RBAC or MFA live would
  be false. Current docs mostly say this plainly; keep it that way.
- Severity: P2 (P1 if any surface claims sign-in). Evidence: verified.
- Repro: grep auth import in src/server.js; check package.json.
- Root cause: deliberate deadline scope; Neon plus Better Auth chosen,
  activation is an operator sequence.
- Solution: post-deadline activation per docs/database-auth-decision.md,
  then two-user isolation verification before claiming sync.
- Files: src/auth.js, src/storage.js, supabase/migrations/, render.yaml
- Test: guest research open; A sees zero of B rows; admin without MFA refused.
- Fix status at inspection: open by design, honestly labelled.

### AUD-08 Migrations not executed against real Postgres; Supabase-shaped
- Page/component: database (supabase/migrations/, src/storage.js auto-schema)
- Problem: both migrations reference auth.users and auth.uid()
  (Supabase shape) and, per docs/testing.md, have not been executed
  against a real Postgres. Live Neon instead got auto-schema DDL for
  three tables (data_snapshots, intelligence_reports, watchlists)
  with text user_id, which diverges from the migration shape.
- Why it matters: first full application may fail or drift from the
  auto-created tables; RLS claims are unproven.
- Severity: P2. Evidence: verified.
- Repro: read migration FKs and policies; docs/testing.md SQL check.
- Root cause: schema designed before Neon decision; empty Neon
  project forced auto-schema for snapshots.
- Solution: Neon compatibility pass (Better Auth user FK, app-level
  authorization plus session GUC), apply to a scratch Neon branch,
  reconcile auto-schema tables, run two-user RLS checks.
- Files: supabase/migrations/, src/storage.js, docs/database.md
- Test: migrations apply clean on scratch Postgres; RLS checks pass.
- Fix status at inspection: open.

### AUD-09 Webhook receiver built, endpoint not registered
- Page/component: alerts (src/webhooks.js, POST /api/webhooks/centaur)
- Problem: HMAC verification, 300 second tolerance and dedupe are
  implemented and tested, but no Centaur endpoint registration and no
  CENTAUR_WEBHOOK_SECRET on the server, so the receiver returns 503
  and alerts are polling-derived on refresh.
- Why it matters: realtime alert claims would be false; polling is
  the honest current state and is labelled as such.
- Severity: P2. Evidence: verified code; registration state untestable here.
- Repro: POST unsigned body to receiver; read /api/webhook-status.
- Root cause: registration needs Centaur Settings or webhooks.manage scope, an operator step.
- Solution: register endpoint post-submission, set secret, send test
  delivery, confirm dedupe and status surface.
- Files: src/webhooks.js, src/server.js, .env.example
- Test: signed test event accepted once, replay deduped, bad signature 401.
- Fix status at inspection: open, honestly labelled.

### AUD-10 CSP transitional inline allowances; Safari risk
- Page/component: frontend (public/app.js, src/security.js)
- Problem: CSP allows script-src-attr and style-src-attr
  unsafe-inline for 2 inline onclick print handlers and about 21
  inline style attributes. Chrome and Firefox honour the attr
  directives; Safari falls back to script-src/style-src self, where
  print buttons and dynamic widths may be blocked.
- Why it matters: degraded report printing and bar rendering on
  Safari, including iPhone judges.
- Severity: P2. Evidence: verified code; Safari behaviour suspected.
- Repro: open report view in Safari, tap print; inspect bar widths.
- Root cause: deadline frontend shortcuts, documented in security.js.
- Solution: addEventListener for print, CSS custom properties via
  element.style for widths, then transitionalInline false.
- Files: public/app.js, src/security.js, test/design.test.js
- Test: CSP without attr allowances; print and bars work in Safari and Chrome.
- Fix status at inspection: open.

### AUD-11 Feature flags descriptive, not enforced
- Page/component: src/security.js FEATURE_FLAG_DEFAULTS, /api/admin/status
- Problem: flags (including adminRoutes false while admin routes
  exist) are reported in admin status but isFeatureEnabled is not
  consulted by routes. Flipping a flag changes nothing.
- Why it matters: an operator could believe a surface is disabled
  when it is live, or vice versa.
- Severity: P2. Evidence: verified.
- Repro: grep isFeatureEnabled in src/server.js (absent); set
  TRIAD_FLAG_ADMIN_ROUTES and call admin status with token.
- Root cause: flags shipped as status honesty, gating deferred.
- Solution: either gate the named surfaces or relabel flags as
  descriptive state in code and docs.
- Files: src/security.js, src/server.js, docs/security.md
- Test: flag off returns 404 or 503 on gated route, or docs say descriptive.
- Fix status at inspection: open.

### AUD-12 Unbounded in-memory maps
- Page/component: src/server.js rate buckets, src/centaur.js cache, src/webhooks.js seen map
- Problem: rate buckets never evict; Centaur cache keys include raw
  query paths (search terms), so distinct searches grow the cache
  within and beyond the 60 second TTL (entries expire on read, not
  swept). Webhook seen map is capped at 2000, audit ring at 500.
- Why it matters: slow memory growth on a small free instance;
  combined with AUD-06 unbounded q, cache pollution is cheap.
- Severity: P2. Evidence: verified code; impact suspected at current traffic.
- Repro: code read; load test with unique search terms, watch RSS.
- Root cause: single-instance simplicity.
- Solution: sweep expired buckets and cache entries on interval or
  cap size with oldest-first eviction.
- Files: src/server.js, src/centaur.js
- Test: unit test for eviction; memory flat under unique-query load.
- Fix status at inspection: open.

### AUD-13 Admin capture body drain is per-chunk, not cumulative
- Page/component: POST /api/admin/snapshots/capture (src/server.js)
- Problem: drain loop checks bodyTooLarge(chunk.length) per chunk,
  not cumulative size. Declared Content-Length over 1 MB is rejected
  earlier, but chunked encoding without length can stream unbounded
  into the drain. Route is token-protected, which bounds abuse.
- Why it matters: an authenticated or leaked-token client could tie
  up the single instance; correctness of the cap claim.
- Severity: P2. Evidence: verified code.
- Repro: chunked POST with operator token, many 900 KB chunks.
- Root cause: drain written for small bodies.
- Solution: cumulative counter with abort past MAX_BODY_BYTES, same
  as webhook and AI handlers.
- Files: src/server.js, test/server.test.js
- Test: oversized chunked body returns 413, capture not run.
- Fix status at inspection: open.

### AUD-14 Public health and webhook status disclose operational detail
- Page/component: GET /api/health, GET /api/webhook-status
- Problem: health exposes cache size, breaker state, snapshot
  storage kind, warnings and scheduler timing; webhook status
  exposes recent delivery ids, types and timestamps. No secrets are
  exposed (verified in code paths read).
- Why it matters: minor reconnaissance value; also useful honesty
  for judges. Trade-off, not a leak.
- Severity: P3. Evidence: verified.
- Repro: curl both endpoints unauthenticated.
- Root cause: transparency by design for the challenge.
- Solution: keep for submission; consider trimming warnings and
  delivery ids post-launch.
- Files: src/server.js, src/webhooks.js
- Test: responses contain no secret material (existing tests); review fields.
- Fix status at inspection: accepted for submission.

### AUD-15 Audit ring coerces webhook outcomes to ok
- Page/component: src/security.js recordAudit, src/server.js webhook handler
- Problem: handler records outcome duplicate or accepted; the
  allowlist only keeps ok, denied, error, so both become ok and
  dedupe is invisible in the audit log.
- Why it matters: operator triage loses the duplicate signal.
- Severity: P3. Evidence: verified.
- Repro: recordAudit({outcome:'duplicate'}) returns ok.
- Root cause: allowlist written before webhook wiring.
- Solution: extend allowlist or map duplicate to a kept value.
- Files: src/security.js, test/security.test.js
- Test: duplicate outcome preserved in auditLog.
- Fix status at inspection: open.

### AUD-16 Method handling is permissive on read routes
- Page/component: /api read routes (src/server.js)
- Problem: most GET routes also answer POST and other methods;
  only capture enforces POST and webhook requires POST. No state
  changes on read routes, so impact is API hygiene.
- Severity: P3. Evidence: verified.
- Repro: POST /api/verdict?q=BTC returns the verdict payload.
- Root cause: handler checks path first.
- Solution: method allowlist per route with 405s, post-submission.
- Files: src/server.js, test/server.test.js
- Test: wrong method returns 405 with Allow header.
- Fix status at inspection: open.

### AUD-17 No CI, no browser end-to-end suite, load profile unrun
- Page/component: testing (test/, scripts/load-test.k6.js)
- Problem: 135 unit/integration tests pass locally; there is no CI
  workflow in repo, no browser E2E, no live Centaur calls in tests,
  k6 100/500/1000 VU stages written but not run, RLS untested.
- Why it matters: regressions and upstream shape drift surface late.
- Severity: P2. Evidence: verified.
- Repro: ls .github (absent); docs/testing.md gaps section.
- Root cause: deadline scope, free hosting.
- Solution: CI running npm test plus ai-eval on push; smoke E2E for
  the five judge flows; staging load run with limiter raised.
- Files: .github/workflows/, test/, scripts/
- Test: CI green on a throwaway branch; E2E covers overview to verdict.
- Fix status at inspection: open.

### AUD-18 Centaur commercial terms unconfirmed for paid use
- Page/component: data governance, billing design
- Problem: snapshot bundles persist Centaur records in Neon;
  pricing and paid plans are hypotheses. Written confirmation of
  commercial use, storage and derived-data redistribution terms is
  still owed (docs/data-governance.md says this plainly).
- Why it matters: charging before terms exist risks the business,
  not the demo.
- Severity: P2 for launch, P3 for submission. Evidence: verified docs; terms untestable here.
- Repro: read docs/data-governance.md licensing section.
- Root cause: challenge access precedes commercial negotiation.
- Solution: confirm terms in writing before any paid plan; keep
  excerpts short and attributed meanwhile.
- Files: docs/data-governance.md, docs/billing.md, DATA_GOVERNANCE.md
- Test: written terms on file referenced from governance doc.
- Fix status at inspection: open, external.

### AUD-19 History is young; backtesting honestly unavailable
- Page/component: Market Replay, thesis backtesting
- Problem: snapshot history starts at first live capture
  (2026-12-16) and cannot be backdated; compare needs two bundles;
  backtesting additionally needs horizon outcomes and a named price
  source. Sleep gaps (AUD-04) puncture the series.
- Why it matters: any historical performance claim today would be
  fabricated. Current UI labels insufficient history; keep it.
- Severity: P3. Evidence: verified.
- Repro: /api/snapshots and compare on a fresh asset.
- Root cause: collector shipped on deadline day.
- Solution: let history accumulate; add outcome and price source
  design before any backtest surface.
- Files: src/snapshots.js, docs/metric-methodology.md
- Test: compare returns insufficient until two same-mode bundles exist.
- Fix status at inspection: by design.

### AUD-20 Static file serving relies on string checks
- Page/component: static hosting (src/server.js)
- Problem: path is normalised, `..` rejected, files joined under
  public/. Encoded traversal variants were not proven exploitable in
  this read, and no test names them explicitly.
- Why it matters: static escape would expose repo files on the
  judged host.
- Severity: P3. Evidence: suspected hardening gap, no verified escape.
- Repro: request /%2e%2e/package.json, /..%2fpackage.json,
  /brand/../../package.json against a local server.
- Root cause: hand-rolled static server.
- Solution: resolve final path and assert it stays under PUBLIC_DIR;
  add traversal tests.
- Files: src/server.js, test/server.test.js
- Test: all traversal variants 400 or 404, normal assets 200.
- Fix status at inspection: open, unverified exploitability.

### AUD-21 Sample and live labelling depends on env, correctly, but check the flip
- Page/component: mode handling (src/centaur.js mode, public/app.js)
- Problem: mode is live iff CENTAUR_API_KEY is set. A key set but
  invalid yields honest upstream errors, never silent sample
  (verified in client design and tests). The risk is operational:
  deploying without the key shows labelled sample to judges.
- Why it matters: sample demo is valid but weaker; an accidental
  sample submission undersells verified live integration.
- Severity: P3. Evidence: verified mechanism; live env untestable here beyond dated crawl showing live.
- Repro: unset key locally, health mode sample, banner present.
- Root cause: env-driven mode by design.
- Solution: DEPLOYMENT_CHECKLIST.md health mode check before posting.
- Files: render.yaml, src/centaur.js
- Test: health mode live on the submitted URL at posting time.
- Fix status at inspection: checklist item.

## What was verified good

- Three-layer separation (verified, calculated, interpretation) is
  implemented in payloads and UI badges, not just documented.
- Verdict scoring and trader rule are pure, weighted, published and
  unit tested; weak sources cap FOLLOW.
- Centaur client: 60 second cache, transient-only retry with backoff
  and Retry-After, circuit breaker, typed honest errors, leaders-book
  limit trap and messages asset-filter trap handled in code.
- Webhook HMAC over raw body with timing-safe compare and replay window.
- Security headers, same-origin CORS default with exact allowlist,
  body caps on webhook and AI routes, admin token fail-closed.
- Snapshot collector: hash dedupe, mode separation, live-only
  scheduler with jitter, storage priority chain with honest warnings,
  auto-schema bootstrap after the 42P01 empty-Neon failure.
- AI layer refuses thin evidence, cites records, eval 20/20 including
  prompt-injection cases.
- Secrets: no key material in client bundle or responses per tests;
  .env gitignored; .env.example placeholders only.

## Remaining external dependencies

Centaur API key and commercial terms, webhook registration scope,
Render service and env values, Neon project and driver provisioning,
challenge registration, X account posting and DM, demo recording,
legal review of privacy and terms drafts, Stripe account when billing
leaves design. Detail: DEPLOYMENT_CHECKLIST.md, KNOWN_LIMITATIONS.md.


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
