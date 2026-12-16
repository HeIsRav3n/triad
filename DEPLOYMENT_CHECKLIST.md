# TRIAD deployment checklist

Status date: 2026-12-16. Deadline today 23:59 UTC. Live:
https://triad-0sho.onrender.com. Repo is private; the live link is
the submission route. This lane did not commit, push or deploy;
items below are for the coordinator and operator, in order.

## Current deployment shape (verified from repo)

Render blueprint render.yaml: one web service named triad, Node
runtime, free plan, build `echo "no dependencies to install"`, start
npm start, health check /api/health, NODE_VERSION 24.
CENTAUR_API_KEY, DATABASE_URL, BETTER_AUTH_SECRET and
BETTER_AUTH_URL are dashboard secrets (sync false, never in git).
TRIAD_AUTH_ENABLED is 0: guest mode, auth scaffold not mounted.
Zero runtime dependencies in package.json; engines Node 20+.

## Before submitting (today)

- [ ] Exact commit identified; `npm test` green on it (135/135 at
      audit inspection) and `node scripts/ai-eval.js` 20/20.
- [ ] Counts quoted in README and post copy match that run
      (README said 134/134 at inspection, AUD-05).
- [ ] Live service warmed (free tier sleeps, AUD-04); cold-start
      time noted.
- [ ] GET https://triad-0sho.onrender.com/api/health reports
      mode live, ok true, breaker closed. Sample mode here means
      CENTAUR_API_KEY is missing on Render (AUD-21); fix before posting.
- [ ] Health snapshot storage shows neon-postgres, durable true, no
      loadWarning; latestLiveAt recent. If driver missing or
      local-fallback, resolve AUD-02 before claiming durable history.
- [ ] One live verdict against a real tracked trader, one CrowdShift
      read showing six named views, one thesis detail with backers.
- [ ] Overview example chips data-driven from live records; sample
      banner absent in live mode.
- [ ] Demo recorded (90 seconds, docs/demo-script.md) against the
      warmed live link; README placeholder replaced with the link.
- [ ] Challenge registration confirmed.
- [ ] X demo post published tagging @centaur_io with live link;
      DM sent with post, live link and repo note (repo private, so
      live link carries the submission).
- [ ] Post and DM links recorded in README or submission notes.

## Environment variables

| Variable | Required | Purpose |
| --- | --- | --- |
| CENTAUR_API_KEY | For live mode | Server-side Centaur v2 key, x-api-key header. Without it: labelled sample mode |
| DATABASE_URL | For durable snapshots | Neon Postgres connection string, server only |
| TRIAD_ADMIN_TOKEN | For admin routes | 16+ characters; gates /api/admin/status and manual capture. Fail-closed when unset |
| PORT | No | Defaults 3000; Render sets it |
| SNAPSHOT_INTERVAL_MS | No | Default 900000; SNAPSHOT_COLLECTOR=off disables scheduling |
| CENTAUR_WEBHOOK_SECRET | After registration | Enables webhook receiver; until set it returns 503 honestly |
| TRIAD_CORS_ORIGINS | No | Exact-origin allowlist; wildcards dropped |
| SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY | Legacy only | Snapshot fallback second priority; service role key server only |
| TRIAD_AUTH_ENABLED, BETTER_AUTH_SECRET, BETTER_AUTH_URL | Post-deadline | Auth activation with better-auth installed; keep 0 until mounted and verified |
| TRIAD_LLM_API_KEY | No | Future optional LLM phrasing; AI works without it |
| TRIAD_FLAG_* , TRIAD_FLAGS | No | Descriptive flags today, not gates (AUD-11) |

Never commit real values. .env.example placeholders only.

## Deploy and rollback

1. Push to GitHub (operator or coordinator; Muse GitHub App cannot
   create repos, and this repo already exists privately).
2. Render blueprint or web service with the settings above; set env
   vars in the dashboard.
3. Deploy; verify health mode, one verdict, CrowdShift, thesis
   detail, snapshot storage durable.
4. Rollback: Render previous deploy from dashboard, then re-verify
   health and one verdict. Schema rolls forward with new migrations,
   never edit an applied one. Note AUD-02: rollback to a build
   without the Neon driver provisioned loses durable writes until
   fixed; bundles fall back to ephemeral local with a warning.
5. Env changes restart the service; key rotation is a dashboard edit
   plus verification, no code change.

## Post-submission queue

- Declare and pin @neondatabase/serverless, real install build (AUD-02).
- Proxy-aware rate limiting and bounded maps (AUD-03, AUD-12).
- Wire validators, flag gating decision, CSP inline removal
  (AUD-06, AUD-11, AUD-10).
- Register Centaur webhook, set secret, signed test delivery (AUD-09).
- Migrations on scratch Neon, compatibility edits, two-user checks,
  then Better Auth activation (AUD-07, AUD-08).
- CI, browser E2E smoke, staging load run (AUD-17).
- Centaur commercial terms in writing before paid plans (AUD-18);
  Stripe only after that.
- Paid Render instance when real users arrive; removes sleep and
  scheduler gaps.
