# TRIAD database review

Status date: 2026-12-16. Reconciled record; detail in
docs/database.md and docs/database-auth-decision.md. Where
docs/database.md opens "No database is connected", it is stale:
Neon snapshot storage is live. Accounts are not.

## What is actually connected

- **Neon Postgres via DATABASE_URL** is the primary snapshot store.
  src/storage.js detects the provider from the host, dynamically
  imports `@neondatabase/serverless` for Neon (or pg otherwise),
  and auto-bootstraps schema: idempotent CREATE TABLE/INDEX IF NOT
  EXISTS once per process before first snapshot insert/load
  (data_snapshots plus unique index on snapshot_key, as_of) and
  before first report/watchlist use (intelligence_reports,
  watchlists with text user_id for Better Auth). No drops or alters.
  This landed after the first live insert failed 42P01 on an empty
  Neon project and fell back to ephemeral local storage.
- **Driver gap (AUD-02):** package.json declares zero dependencies
  and render.yaml builds with an echo, so the driver the live
  instance reports as ready is not reproducible from the repo alone.
  Fresh deploys would read driver missing and store locally with an
  honest warning until the dependency is declared and pinned.
- **Fallback chain:** Postgres first, then legacy Supabase REST
  (SUPABASE_URL plus SUPABASE_SERVICE_ROLE_KEY, server-side only),
  then local data/snapshots.jsonl, ephemeral on Render free. Boot
  reload merges reachable stores, deduped by mode, content hash and
  captured time. Failed durable writes fall through and report where
  the bundle landed; error messages are reduced to codes so the
  connection string never reaches logs or responses.
- **Not connected:** Better Auth (scaffold in src/auth.js, not
  mounted, TRIAD_AUTH_ENABLED 0), account sync, billing tables,
  retention jobs, data-quality event writes. Watchlists and alerts
  persist in device localStorage. Guest mode needs no database.

## Migrations shipped

| File | Tables | Contents |
| --- | ---: | --- |
| supabase/migrations/20261216000000_triad.sql | 11 | profiles, watchlists, watchlist_items, saved_traders, saved_assets, saved_theses, alert_preferences, alerts, intelligence_reports, ai_conversations, ai_messages. RLS owner policies on every table |
| supabase/migrations/20261216120000_triad_platform.sql | 24 | Source pipeline (source_records, data_snapshots, data_sync_runs, data_quality_events), metric governance (metric_definitions, metric_versions), market reference (asset_metadata, trader_identity_map, position_history, source_evidence), usage and jobs (api_usage_logs, job_runs, dead_letter_jobs), billing design (subscription_plans, billing_customers, subscriptions, billing_events, usage_records, feature_entitlements, team_seats), governance (audit_logs, security_events, feature_flags, system_settings) |

Conventions: uuid primary keys via gen_random_uuid, timestamptz
created_at/updated_at with trigger, indexes on foreign keys and hot
lookups, check constraints on enums and ranges, retention stated per
table in comments, no credential columns anywhere. Provider ids
(Stripe customer, subscription, event) are identifiers, the only
provider values kept; card data never touches TRIAD.

## Access model as designed

RLS enabled on all 35 tables. Owner tables: for-all policies scoped
to the owner. Billing, usage, entitlement and team-seat tables:
owner select-only, writes server-side, so a client cannot grant
itself a plan. Source, snapshot, sync, quality, metric, reference,
evidence, job, billing-event, audit, security and settings tables:
no anon or authenticated policy, deny by default, server only.
Public reads: active subscription plans, and feature flags for
signed-in users. No permissive public write policies.

## Gaps and risks

- **AUD-08 unexecuted and Supabase-shaped.** Migrations reference
  auth.users and auth.uid() and have not been executed against a
  real Postgres (docs/testing.md SQL check was manual review; no
  psql or sqlfluff in the build environment). Neon plus Better Auth
  needs compatibility edits: user FKs to the Better Auth user table,
  RLS moved to app-level authorization plus a session GUC as defence
  in depth. Until applied to a scratch database and two-user checked
  (A sees zero of B rows, guest research only, admin without MFA
  refused), RLS is a design, not a control.
- **Auto-schema divergence.** Live Neon holds three auto-created
  tables whose shape (text user_id, no FK) differs from the
  migration shape (uuid FK to auth.users). Reconcile before applying
  full migrations, or the first application collides with existing
  tables.
- **Snapshot payload growth.** Bundles store full six-view payloads
  as jsonb every 15 minutes in live mode, roughly 96 bundles a day
  while awake, with no pruning job yet. Retention design says
  24 months; enforcement and a size watch should land before growth
  surprises the free Neon tier.
- **No backup evidence.** Neon point-in-time recovery, RPO 15
  minutes and RTO 4 hours are targets in docs/backup-recovery.md,
  not validated restores. Snapshot history is currently the only
  irreplaceable data; export it before risky schema work.
- **Single-writer assumption.** Collector in-memory index plus
  database store assumes one instance. A second instance would
  double-capture (hash dedupe limits damage) and split rate-limit
  and audit state. Note before scaling out.

## Activation sequence (post-deadline)

1. Declare and pin @neondatabase/serverless; real install build;
   verify durable true after redeploy and restart reload.
2. Scratch Neon branch: apply compatibility-edited migrations,
   reconcile auto-schema tables, run two-user isolation checks.
3. Install better-auth; set BETTER_AUTH_SECRET (32+ chars),
   BETTER_AUTH_URL, TRIAD_AUTH_ENABLED 1; mount /api/auth/*; wire
   resolvePrincipal into routes; email sender for verification and
   reset.
4. Retention and pruning jobs, backup restore drill, then account
   sync and billing in that order.
