# TRIAD database

Status date: 2026-12-16. **No database is connected in the running
app today.** Watchlists, alerts and preferences persist in device
localStorage. Decision, docs/database-auth-decision.md: **Neon
Postgres + Better Auth in our own database** is the chosen stack
(1 GB free per project, scale to zero, no inactivity pause, MFA and
organizations free in our tables). The schema below is standard
Postgres shipped under supabase/migrations/ and runs on Neon with
two compatibility edits: user FKs point at the Better Auth user
table instead of auth.users, and RLS policies move from auth.uid()
to app-level authorization plus a session GUC. src/storage.js is
the generic Postgres adapter (DATABASE_URL, Neon or Supabase);
src/auth.js owns roles and guards. The app works fully without a
database and no sign-in is faked.

Snapshot storage is wired to this decision: the collector writes
to Postgres `data_snapshots` via `DATABASE_URL` first (Neon
primary, driver dynamically imported, zero dependencies by
default), then legacy Supabase REST, then local JSONL. Boot reload
merges reachable stores. Durable history therefore needs only
`DATABASE_URL` set server side plus `@neondatabase/serverless`
installed; driver missing reads as an honest not durable status
with the install command, and credentials are never logged or
returned. Auth activation remains a separate operator step.

Auto-schema bootstrap (2026-12-16 live fix): the Neon project was
created empty and migrations were never applied, so the first live
snapshot insert failed 42P01 and fell back to ephemeral local
storage. The storage adapter now runs idempotent
`CREATE TABLE/INDEX IF NOT EXISTS` DDL once per process before the
first snapshot insert/load (`data_snapshots` plus unique index on
`(snapshot_key, as_of)`) and before first report/watchlist use
(`intelligence_reports`, `watchlists`, text `user_id` for Better
Auth). No drops or alters; a migrated database is untouched.
Schema failure is reported by error code only and retried on the
next call. Full migrations below remain the path for RLS, platform
and billing tables.

## Migrations

| File | Contents |
| --- | --- |
| `supabase/migrations/20261216000000_triad.sql` | Account sync core: `profiles`, `watchlists`, `watchlist_items`, `saved_traders`, `saved_assets`, `saved_theses`, `alert_preferences`, `alerts`, `intelligence_reports`, `ai_conversations`, `ai_messages`. RLS owner policies on every table. |
| `supabase/migrations/20261216120000_triad_platform.sql` | Platform expansion (below). Apply after the first migration. |

Conventions in both: uuid primary keys (`gen_random_uuid`),
`timestamptz` `created_at`/`updated_at`, `user_id` references
`auth.users (id)` on delete cascade, an `updated_at` trigger
function in the platform migration, indexes on every foreign key
and hot lookup, check constraints on enums and ranges.

## Platform tables by group

**Source pipeline** (verified layer, service-role only):
`source_records` (immutable per content hash), `data_snapshots`
(point-in-time positioning/stats so verdicts can be rechecked),
`data_sync_runs`, `data_quality_events`.

**Metric governance**: `metric_definitions`, `metric_versions`.
Formulas are versioned and immutable; changing a weight inserts a
new version so old verdicts stay explainable. Methodology:
docs/metric-methodology.md.

**Market reference**: `asset_metadata`, `trader_identity_map`
(verified ownership is nullable: null means the record does not
state it, and ownership is never inferred from a handle),
`position_history` (tracked public calls, never a brokerage
record), `source_evidence`.

**Usage and jobs**: `api_usage_logs` (hashed IP, no bodies),
`job_runs`, `dead_letter_jobs`.

**Billing** (design, not live; docs/billing.md):
`subscription_plans` (seeded price hypotheses, paid plans inactive),
`billing_customers`, `subscriptions`, `billing_events`,
`usage_records`, `feature_entitlements`, `team_seats`.

**Governance**: `audit_logs`, `security_events`, `feature_flags`,
`system_settings` (non-secret settings only).

## Access model

Row level security is enabled on every table in both migrations.

- **Owner tables** (first migration): `for all` policies scoped to
  `auth.uid() = user_id` (or `= id` for profiles). A user can only
  ever touch their own rows.
- **Owner read-only tables** (platform migration): billing
  customers, subscriptions, usage records, API usage logs, feature
  entitlements and team seats allow the owner (or involved member)
  to `select` only. Writes are server-side, so a client can never
  grant itself a plan, seat or entitlement.
- **Service-role only tables**: source data, snapshots, sync,
  quality, metrics, reference data, evidence, jobs, billing events,
  audit logs, security events, system settings. RLS enabled with
  no anon/authenticated policy means deny by default; only the
  TRIAD server, holding the service role key in server env, reads
  or writes them.
- **Public reads**: active subscription plans (pricing) and, for
  signed-in users, feature flags. Nothing else.

There are no permissive public write policies anywhere.

## Secrets rule

No table has a credential column. No Centaur key, Stripe secret,
webhook secret, password or token is ever stored. Provider ids
(Stripe customer/subscription/event ids) are identifiers, not
secrets, and are the only provider values kept. Card data never
touches TRIAD; the payment provider holds it. Secrets live in
server environment variables only (docs/security.md).

## Retention

Each platform table carries its retention period in its SQL
comment. Headlines: API usage logs 90 days; sync/job/quality
records 12 months; snapshots, billing events, usage, audit and
security events 24 months; metric definitions and versions
permanent; invited seat emails deleted on revoke or 30 days after
invite expiry. Enforcement is a scheduled retention job once sync
is live; until then these are design commitments, not running
deletions. See docs/data-governance.md and
docs/privacy-terms-draft.md.

## Applying the schema

Full operator steps: docs/database-auth-decision.md. Headlines:
create a Neon project named triad, set DATABASE_URL on Render,
apply both migrations with the FK and RLS compatibility edits,
install @neondatabase/serverless and better-auth, set
BETTER_AUTH_SECRET, BETTER_AUTH_URL and TRIAD_AUTH_ENABLED=1, mount
/api/auth/*, then verify with two test users: A sees zero of B's
rows, guest sees research only, admin without MFA is refused.

SQL check method for the platform migration is recorded in
docs/testing.md. It has not been applied to a live Supabase
project yet; first application is a launch step with the RLS
verification above.
