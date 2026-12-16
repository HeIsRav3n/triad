# TRIAD known limitations

Status date: 2026-12-16. Plain list of what TRIAD does not do today,
so no surface, post or pitch claims it. Detail: AUDIT_REPORT.md.

## Product limits

- **Guest mode only.** No sign-in, no accounts, no account sync.
  Better Auth on Neon is the chosen stack and src/auth.js is a
  scaffold; it is not mounted and no login is faked. Watchlists and
  alerts persist in device localStorage and do not follow the user
  across devices.
- **Polling alerts.** Intelligence Radar alerts derive when data
  refreshes. The signed Centaur webhook receiver is built and
  tested, but no endpoint is registered and no secret is set, so
  there is no realtime push.
- **Young history.** Snapshot history starts at first live capture
  on 2026-12-16 and cannot be backdated. Market Replay compare
  needs two same-mode bundles; free-tier sleep leaves gaps.
  Thesis backtesting does not exist yet: it needs accumulated
  history, horizon outcomes and a named price source.
- **No billing.** Stripe checkout, entitlements and pricing are
  design and hypotheses (docs/billing.md). Nothing charges anyone.
  Centaur commercial terms for paid derived-data use are unconfirmed.
- **Grounded AI, not a general chatbot.** TRIAD AI answers only from
  retrieved records with citations and refuses thin or out-of-scope
  questions. No external LLM is wired; an optional phrasing layer is
  future work behind the same contract. Saved conversations and
  streaming are not live.
- **Research, not advice.** Positioning describes where tracked
  traders stand; it does not guarantee returns. Trader labels cover
  tracked public calls, never full brokerage records. Prices are
  Centaur stored prices with quote times, not fresh quotes.
- **Coverage honesty.** Assets outside the signal views return
  NO EDGE with low coverage. Missing components score zero and say
  so. Positions have no per-call source link in the documented
  shape; trader profile links are shown instead, never invented.

## Technical limits

- **Stack deviation, deliberate.** Zero-dependency Node plus vanilla
  frontend, not Next.js, React, Tailwind or shadcn. Migration is
  documented, not shipped. No true 3D logo; animated metallic SVG is
  the shipped emblem.
- **Single instance.** Rate-limit buckets, Centaur cache, audit ring,
  webhook dedupe and snapshot index are process-local. Scaling out
  needs shared state. Free Render plan sleeps after idle; first load
  can wait roughly a minute and the snapshot scheduler pauses.
- **Driver reproducibility.** Durable Neon storage needs
  @neondatabase/serverless, which package.json does not declare;
  the live instance reports it ready, a fresh repo deploy would not
  (AUD-02).
- **Schema not fully applied.** Migrations (35 tables) are
  Supabase-shaped, unexecuted against real Postgres, and RLS is
  unproven. Live Neon holds auto-bootstrapped snapshot and account
  tables only. Retention periods are design commitments without
  enforcement jobs.
- **Pending Centaur read unused.** GET /v2/assets/positioning is
  documented pending release and is deliberately not called.
- **Security gaps named.** Validators and feature flags are not
  wired as enforcement; CSP carries transitional inline allowances
  with Safari risk; admin is a single operator token, not user
  admin with MFA; public health exposes operational detail by
  design for the challenge. See SECURITY_AUDIT.md.
- **Testing gaps.** No CI, no browser E2E, no live Centaur calls in
  tests, k6 load stages unrun, RLS untested. 135/135 unit and
  integration tests and a 20/20 AI eval are the current evidence.

## Submission limits

- GitHub repo is private; judges get the live link
  https://triad-0sho.onrender.com. Demo video, X post, DM and
  registration confirmation are operator steps still open at audit
  inspection (AUD-01).
- Screenshots in docs/screenshots/ are sample mode and labelled as
  such; judge live behaviour from the live link.
- Documentation in docs/ carries known drift (test counts, endpoint
  count, stale not-live claims). The root audit set reconciles it;
  in-place sweep is queued (AUD-05).
