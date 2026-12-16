# TRIAD deployment

Status date: 2026-12-16. Target: Render, via the committed
blueprint. Any Node 20+ host works the same way.

## Current shape

`render.yaml` defines one web service: Node runtime, free plan,
build command is a no-op echo (zero dependencies), start
`npm start`, health check `/api/health`, `NODE_VERSION` pinned,
`CENTAUR_API_KEY` prompted as a dashboard secret (`sync: false`,
never in the repo).

## Deploy steps

1. Push the repository to GitHub.
2. In Render, create a Blueprint instance from the repo, or a web
   service with the settings above.
3. Set environment variables in the Render dashboard:
   - `CENTAUR_API_KEY`: live data. Without it the app runs in
     labelled sample mode, which is a valid demo state, not an
     error.
   - `CENTAUR_WEBHOOK_SECRET`: only after registering a webhook
     endpoint in Centaur; until then the receiver honestly reports
     unconfigured and alerts stay on polling.
   - Optional later: `SUPABASE_URL`, `SUPABASE_ANON_KEY` (account
     sync), `TRIAD_ADMIN_TOKEN` (future admin routes),
     `TRIAD_CORS_ORIGINS` (only if a separate frontend origin must
     call the API), `TRIAD_FLAG_*` overrides.
4. Deploy, then verify:
   - `curl https://<service>/api/health` reports `"mode":"live"`
     when the key is set, `"sample"` when it is not. Either is
     honest; a mismatch with intent is the bug.
   - One verdict against a real tracked trader, one CrowdShift
     read, one thesis detail.
   - Sample banner absent in live mode, present in sample mode.
5. Record the live URL and demo link in the README proof block.

## Free-tier behaviour, stated plainly

The free service sleeps after 15 minutes idle; first load can wait
roughly a minute while it wakes. Sleep does not block deploys.
Warm the service before judging, demos and recordings. A paid
instance removes sleep and is the first upgrade when real users
arrive; it is also the prerequisite for meaningful load tests
(docs/testing.md) and published SLOs (docs/monitoring.md).

## Rollback

Render keeps previous deploys; roll back from the dashboard to the
last known-good deploy, then verify `/api/health` and one verdict.
Schema changes, once Supabase is live, roll forward with a new
migration rather than editing an applied one. Env var changes
restart the service; rotating `CENTAUR_API_KEY` or
`CENTAUR_WEBHOOK_SECRET` is a dashboard edit plus verification,
with no code change.

## What is not deployed

No database, no auth, no billing, no admin surface. The Supabase
migrations, Stripe design and admin token helper ship in the repo
as reviewed designs (docs/database.md, docs/billing.md,
docs/security.md). Deploying this repo never starts charging
anyone or storing account data.
