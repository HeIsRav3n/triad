-- TRIAD platform schema expansion. Apply AFTER
-- 20261216000000_triad.sql (profiles, watchlists, saved items, alert
-- preferences, reports, AI conversations). The app runs fully
-- without Supabase today; this migration is the designed home for
-- source records, metric versioning, jobs, billing, audit and
-- feature flags when account sync and paid plans go live.
--
-- Conventions carried from the first migration: uuid primary keys
-- (gen_random_uuid), timestamptz created_at/updated_at, user_id
-- references auth.users (id) on delete cascade, row level security
-- on every table.
--
-- Security rules for this file:
--   * No credentials anywhere. No API key, token, password or secret
--     columns. Provider ids (Stripe customer/subscription/event ids)
--     are identifiers, not secrets, and are the only provider values
--     stored. Centaur and Stripe secret keys live in server env only.
--   * RLS is enabled on every table. Tables with no policy are
--     service-role only: anon and authenticated roles get nothing.
--     Owner policies are select-only where billing/usage state is
--     written by the server, so a user can never grant themselves a
--     plan or entitlement from the client.
--   * Retention is stated per table in its comment. A scheduled job
--     (job_runs) enforces it once sync is live; until then these are
--     design commitments, not running deletions.

create extension if not exists pgcrypto;

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ------------------------------------------------------------------
-- Source data pipeline: verified records, snapshots, sync, quality
-- ------------------------------------------------------------------

create table public.source_records (
  id uuid primary key default gen_random_uuid(),
  source text not null check (source in ('centaur', 'sample', 'manual')),
  record_type text not null,
  external_id text not null,
  asset_key text,
  trader_key text,
  payload jsonb not null,
  source_url text,
  content_hash text not null,
  observed_at timestamptz,
  retrieved_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (source, record_type, external_id, content_hash)
);
create index source_records_asset_idx on public.source_records (asset_key, retrieved_at desc);
create index source_records_trader_idx on public.source_records (trader_key, retrieved_at desc);
create index source_records_type_idx on public.source_records (record_type, retrieved_at desc);
comment on table public.source_records is
  'Verified source data as retrieved, immutable per content_hash. Retention: keep while cited by reports or position_history; raw payloads reviewed at 24 months. Service-role only.';

create table public.data_snapshots (
  id uuid primary key default gen_random_uuid(),
  snapshot_key text not null,
  kind text not null check (kind in ('positioning', 'trader_stats', 'theses', 'assets', 'verdict_inputs')),
  asset_key text,
  payload jsonb not null,
  mode text not null check (mode in ('live', 'sample')),
  as_of timestamptz not null,
  created_at timestamptz not null default now(),
  unique (snapshot_key, as_of)
);
create index data_snapshots_kind_idx on public.data_snapshots (kind, as_of desc);
create index data_snapshots_asset_idx on public.data_snapshots (asset_key, as_of desc);
comment on table public.data_snapshots is
  'Point-in-time positioning/stats snapshots so verdicts can be rechecked later. Retention: 24 months, then aggregate or delete. Service-role only.';

create table public.data_sync_runs (
  id uuid primary key default gen_random_uuid(),
  source text not null,
  status text not null check (status in ('running', 'succeeded', 'failed', 'partial')),
  records_read integer not null default 0 check (records_read >= 0),
  records_written integer not null default 0 check (records_written >= 0),
  error_detail text,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index data_sync_runs_source_idx on public.data_sync_runs (source, started_at desc);
comment on table public.data_sync_runs is
  'One row per upstream sync attempt. Retention: 12 months. Service-role only.';

create table public.data_quality_events (
  id uuid primary key default gen_random_uuid(),
  sync_run_id uuid references public.data_sync_runs (id) on delete set null,
  source_record_id uuid references public.source_records (id) on delete set null,
  check_name text not null,
  severity text not null check (severity in ('info', 'warning', 'error', 'critical')),
  detail text not null,
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index data_quality_events_open_idx on public.data_quality_events (severity, created_at desc)
  where resolved_at is null;
comment on table public.data_quality_events is
  'Failed or warning data checks (shape drift, stale calculationAt, missing fields). Retention: 12 months after resolution. Service-role only.';

-- ------------------------------------------------------------------
-- Metric definitions and versions: formulas are versioned, never
-- silently changed. A verdict cites the metric version behind it.
-- ------------------------------------------------------------------

create table public.metric_definitions (
  id uuid primary key default gen_random_uuid(),
  metric_key text not null unique,
  name text not null,
  description text not null,
  layer text not null check (layer in ('verified', 'calculated', 'interpretation')),
  unit text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on table public.metric_definitions is
  'Catalogue of TRIAD metrics (verdict score, skill score, Trader DNA fields, CrowdShift categories). Retention: permanent. Service-role write; definitions are published in docs/metric-methodology.md.';

create table public.metric_versions (
  id uuid primary key default gen_random_uuid(),
  metric_definition_id uuid not null references public.metric_definitions (id) on delete cascade,
  version integer not null check (version >= 1),
  formula text not null,
  parameters jsonb not null default '{}'::jsonb,
  effective_from timestamptz not null default now(),
  superseded_at timestamptz,
  created_at timestamptz not null default now(),
  unique (metric_definition_id, version)
);
create index metric_versions_definition_idx on public.metric_versions (metric_definition_id, version desc);
comment on table public.metric_versions is
  'Immutable formula history. Changing a weight inserts a new version; old verdicts stay explainable. Retention: permanent. Service-role only.';

-- ------------------------------------------------------------------
-- Market reference data
-- ------------------------------------------------------------------

create table public.asset_metadata (
  id uuid primary key default gen_random_uuid(),
  asset_key text not null unique,
  ticker text not null,
  name text not null,
  asset_class text check (asset_class in ('crypto', 'equity', 'commodity', 'index', 'fx', 'other')),
  exchange text,
  currency text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index asset_metadata_ticker_idx on public.asset_metadata (ticker);
comment on table public.asset_metadata is
  'Asset reference data mirrored from Centaur asset reads. Retention: permanent while tracked. Service-role only.';

create table public.trader_identity_map (
  id uuid primary key default gen_random_uuid(),
  trader_key text not null,
  source text not null,
  source_identity_id text not null,
  handle text,
  display_name text,
  profile_url text,
  -- Null means the record does not state it. Never infer ownership
  -- from a handle, audience size or profile link.
  verified_ownership boolean,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (source, source_identity_id)
);
create index trader_identity_map_trader_idx on public.trader_identity_map (trader_key);
comment on table public.trader_identity_map is
  'Maps a TRIAD trader_key to source identities exactly as records state them. Linked accounts are never assumed across platforms. Retention: permanent while tracked. Service-role only.';

create table public.position_history (
  id uuid primary key default gen_random_uuid(),
  trader_key text not null,
  asset_key text,
  ticker text not null,
  direction text check (direction in ('long', 'short')),
  opened_at timestamptz,
  closed_at timestamptz,
  return_1d_percent numeric,
  return_7d_percent numeric,
  return_30d_percent numeric,
  source_record_id uuid references public.source_records (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index position_history_trader_idx on public.position_history (trader_key, opened_at desc);
create index position_history_ticker_idx on public.position_history (ticker, opened_at desc);
comment on table public.position_history is
  'Tracked public-call positions behind SignalProof receipts. Public calls only, never a brokerage record. Retention: permanent while the trader is tracked. Service-role only.';

create table public.source_evidence (
  id uuid primary key default gen_random_uuid(),
  source_record_id uuid references public.source_records (id) on delete cascade,
  evidence_type text not null check (evidence_type in ('source_post', 'feed_group', 'trade_event', 'message', 'thesis', 'link')),
  title text,
  excerpt text,
  source_url text,
  captured_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create index source_evidence_record_idx on public.source_evidence (source_record_id, captured_at desc);
comment on table public.source_evidence is
  'Evidence items cited by reports and AI answers. Excerpts are short, attributed, and stripped of HTML server-side. Retention: follows the parent source_record. Service-role only.';

-- ------------------------------------------------------------------
-- Usage, jobs
-- ------------------------------------------------------------------

create table public.api_usage_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users (id) on delete set null,
  route text not null,
  method text not null,
  status_code integer not null,
  mode text check (mode in ('live', 'sample')),
  latency_ms integer check (latency_ms >= 0),
  -- Hashed, never the raw IP. Salt lives in server env.
  ip_hash text,
  created_at timestamptz not null default now()
);
create index api_usage_logs_route_idx on public.api_usage_logs (route, created_at desc);
create index api_usage_logs_user_idx on public.api_usage_logs (user_id, created_at desc);
comment on table public.api_usage_logs is
  'Per-request API usage for rate-limit tuning and plan metering. No request bodies, no query secrets. Retention: 90 days. Owner may select own rows; writes are service-role only.';

create table public.job_runs (
  id uuid primary key default gen_random_uuid(),
  job_name text not null,
  status text not null check (status in ('queued', 'running', 'succeeded', 'failed')),
  attempt integer not null default 1 check (attempt >= 1),
  detail text,
  started_at timestamptz,
  finished_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index job_runs_name_idx on public.job_runs (job_name, created_at desc);
comment on table public.job_runs is
  'Background jobs: sync, retention sweeps, alert derivation, report builds. Retention: 12 months. Service-role only.';

create table public.dead_letter_jobs (
  id uuid primary key default gen_random_uuid(),
  job_run_id uuid references public.job_runs (id) on delete set null,
  job_name text not null,
  payload jsonb not null default '{}'::jsonb,
  error_detail text not null,
  attempts integer not null default 0 check (attempts >= 0),
  next_retry_at timestamptz,
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index dead_letter_jobs_open_idx on public.dead_letter_jobs (job_name, created_at desc)
  where resolved_at is null;
comment on table public.dead_letter_jobs is
  'Jobs that exhausted retries, kept for manual replay. Payloads must never contain secrets. Retention: until resolved plus 90 days. Service-role only.';

-- ------------------------------------------------------------------
-- Billing: Stripe design, not live. Prices below are hypotheses
-- requiring validation (docs/billing.md). Paid plans seed inactive.
-- Entitlements are enforced server-side; client state is display.
-- ------------------------------------------------------------------

create table public.subscription_plans (
  id uuid primary key default gen_random_uuid(),
  plan_key text not null unique check (plan_key in ('free', 'pro', 'advanced', 'teams')),
  name text not null,
  price_cents integer not null check (price_cents >= 0),
  currency text not null default 'usd',
  billing_interval text not null default 'month' check (billing_interval in ('month', 'year')),
  entitlements jsonb not null default '{}'::jsonb,
  is_active boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on table public.subscription_plans is
  'Plan catalogue. Seeded prices are unvalidated hypotheses; paid plans stay is_active=false until billing launches. Retention: permanent. Anyone may read active plans.';

insert into public.subscription_plans (plan_key, name, price_cents, entitlements, is_active) values
  ('free', 'Free', 0, '{"verdictsPerDay": 10, "watchlists": 1, "alerts": "polling"}'::jsonb, true),
  ('pro', 'Pro', 1900, '{"verdictsPerDay": null, "watchlists": 10, "alerts": "polling", "reports": true}'::jsonb, false),
  ('advanced', 'Advanced', 4900, '{"verdictsPerDay": null, "watchlists": null, "alerts": "webhook", "reports": true, "apiAccess": true}'::jsonb, false),
  ('teams', 'Teams', 14900, '{"verdictsPerDay": null, "watchlists": null, "alerts": "webhook", "reports": true, "apiAccess": true, "seats": 5}'::jsonb, false)
on conflict (plan_key) do nothing;

create table public.billing_customers (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users (id) on delete cascade,
  provider text not null default 'stripe',
  provider_customer_id text not null unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on table public.billing_customers is
  'Maps a user to their payment-provider customer id. No card data, no email copy: the provider holds both. Retention: account lifetime plus tax-record period. Owner select only.';

create table public.subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  plan_id uuid not null references public.subscription_plans (id),
  status text not null check (status in ('trialing', 'active', 'past_due', 'canceled', 'incomplete', 'paused')),
  provider text not null default 'stripe',
  provider_subscription_id text unique,
  current_period_start timestamptz,
  current_period_end timestamptz,
  cancel_at_period_end boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index subscriptions_user_idx on public.subscriptions (user_id, status);
comment on table public.subscriptions is
  'Subscription state mirrored from provider webhooks; the provider is the source of truth. Retention: account lifetime plus tax-record period. Owner select only, server writes only.';

create table public.billing_events (
  id uuid primary key default gen_random_uuid(),
  provider text not null default 'stripe',
  provider_event_id text not null unique,
  event_type text not null,
  payload jsonb not null,
  processed_at timestamptz,
  created_at timestamptz not null default now()
);
create index billing_events_type_idx on public.billing_events (event_type, created_at desc);
comment on table public.billing_events is
  'Raw provider webhook events, deduplicated on provider_event_id, signature-verified before insert. Retention: 24 months. Service-role only.';

create table public.usage_records (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  metric_key text not null,
  quantity integer not null default 0 check (quantity >= 0),
  period_start timestamptz not null,
  period_end timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, metric_key, period_start),
  check (period_end > period_start)
);
create index usage_records_user_idx on public.usage_records (user_id, period_start desc);
comment on table public.usage_records is
  'Metered usage per billing period (verdicts, reports, API calls). Retention: 24 months. Owner select only, server writes only.';

create table public.feature_entitlements (
  id uuid primary key default gen_random_uuid(),
  plan_id uuid references public.subscription_plans (id) on delete cascade,
  user_id uuid references auth.users (id) on delete cascade,
  feature_key text not null,
  -- Null limit means unlimited for that feature.
  limit_value integer check (limit_value is null or limit_value >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((plan_id is null) <> (user_id is null))
);
create unique index feature_entitlements_plan_idx
  on public.feature_entitlements (plan_id, feature_key) where plan_id is not null;
create unique index feature_entitlements_user_idx
  on public.feature_entitlements (user_id, feature_key) where user_id is not null;
comment on table public.feature_entitlements is
  'Per-plan and per-user feature limits, checked server-side on every gated route. Retention: follows plan/account. Owner select for user rows; server writes only.';

create table public.team_seats (
  id uuid primary key default gen_random_uuid(),
  owner_user_id uuid not null references auth.users (id) on delete cascade,
  member_user_id uuid references auth.users (id) on delete cascade,
  invited_email text,
  role text not null default 'member' check (role in ('owner', 'admin', 'member', 'viewer')),
  status text not null default 'invited' check (status in ('invited', 'active', 'revoked')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (member_user_id is not null or invited_email is not null)
);
create index team_seats_owner_idx on public.team_seats (owner_user_id, status);
create index team_seats_member_idx on public.team_seats (member_user_id, status);
comment on table public.team_seats is
  'Teams plan seats and pending invites. invited_email is personal data: delete on revoke or 30 days after invite expiry. Owner and member may select; server writes only.';

-- ------------------------------------------------------------------
-- Audit, security, flags, settings
-- ------------------------------------------------------------------

create table public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_user_id uuid references auth.users (id) on delete set null,
  actor_kind text not null default 'user' check (actor_kind in ('user', 'admin', 'system', 'webhook')),
  action text not null,
  target_type text,
  target_id text,
  outcome text not null default 'ok' check (outcome in ('ok', 'denied', 'error')),
  detail jsonb not null default '{}'::jsonb,
  ip_hash text,
  created_at timestamptz not null default now()
);
create index audit_logs_actor_idx on public.audit_logs (actor_user_id, created_at desc);
create index audit_logs_action_idx on public.audit_logs (action, created_at desc);
comment on table public.audit_logs is
  'Durable audit trail (the in-memory ring in src/security.js is the process-local precursor). Detail must never contain secrets or raw bodies. Retention: 24 months. Service-role only.';

create table public.security_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users (id) on delete set null,
  event_type text not null,
  severity text not null check (severity in ('info', 'warning', 'error', 'critical')),
  detail text not null,
  ip_hash text,
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index security_events_open_idx on public.security_events (severity, created_at desc)
  where resolved_at is null;
comment on table public.security_events is
  'Rate-limit trips, bad webhook signatures, denied admin checks, auth anomalies. Retention: 24 months. Service-role only.';

create table public.feature_flags (
  id uuid primary key default gen_random_uuid(),
  flag_key text not null unique,
  enabled boolean not null default false,
  rollout_percent integer not null default 0 check (rollout_percent between 0 and 100),
  description text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on table public.feature_flags is
  'Durable flag state; src/security.js local defaults govern until this table is wired. Retention: permanent. Authenticated read, server writes only.';

create table public.system_settings (
  id uuid primary key default gen_random_uuid(),
  setting_key text not null unique,
  value jsonb not null,
  description text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on table public.system_settings is
  'Non-secret operational settings only (poll intervals, cache TTLs, banner text). Secrets belong in server env, never here. Retention: permanent. Service-role only.';

-- ------------------------------------------------------------------
-- updated_at triggers
-- ------------------------------------------------------------------

create trigger source_records_updated_at before update on public.source_records
  for each row execute function public.set_updated_at();
create trigger data_sync_runs_updated_at before update on public.data_sync_runs
  for each row execute function public.set_updated_at();
create trigger data_quality_events_updated_at before update on public.data_quality_events
  for each row execute function public.set_updated_at();
create trigger metric_definitions_updated_at before update on public.metric_definitions
  for each row execute function public.set_updated_at();
create trigger asset_metadata_updated_at before update on public.asset_metadata
  for each row execute function public.set_updated_at();
create trigger trader_identity_map_updated_at before update on public.trader_identity_map
  for each row execute function public.set_updated_at();
create trigger position_history_updated_at before update on public.position_history
  for each row execute function public.set_updated_at();
create trigger job_runs_updated_at before update on public.job_runs
  for each row execute function public.set_updated_at();
create trigger dead_letter_jobs_updated_at before update on public.dead_letter_jobs
  for each row execute function public.set_updated_at();
create trigger subscription_plans_updated_at before update on public.subscription_plans
  for each row execute function public.set_updated_at();
create trigger billing_customers_updated_at before update on public.billing_customers
  for each row execute function public.set_updated_at();
create trigger subscriptions_updated_at before update on public.subscriptions
  for each row execute function public.set_updated_at();
create trigger usage_records_updated_at before update on public.usage_records
  for each row execute function public.set_updated_at();
create trigger feature_entitlements_updated_at before update on public.feature_entitlements
  for each row execute function public.set_updated_at();
create trigger team_seats_updated_at before update on public.team_seats
  for each row execute function public.set_updated_at();
create trigger security_events_updated_at before update on public.security_events
  for each row execute function public.set_updated_at();
create trigger feature_flags_updated_at before update on public.feature_flags
  for each row execute function public.set_updated_at();
create trigger system_settings_updated_at before update on public.system_settings
  for each row execute function public.set_updated_at();

-- ------------------------------------------------------------------
-- Row level security. Enabled everywhere. No policy = service-role
-- only. Owner policies below are select-only on purpose.
-- ------------------------------------------------------------------

alter table public.source_records enable row level security;
alter table public.data_snapshots enable row level security;
alter table public.data_sync_runs enable row level security;
alter table public.data_quality_events enable row level security;
alter table public.metric_definitions enable row level security;
alter table public.metric_versions enable row level security;
alter table public.asset_metadata enable row level security;
alter table public.trader_identity_map enable row level security;
alter table public.position_history enable row level security;
alter table public.source_evidence enable row level security;
alter table public.api_usage_logs enable row level security;
alter table public.job_runs enable row level security;
alter table public.dead_letter_jobs enable row level security;
alter table public.subscription_plans enable row level security;
alter table public.billing_customers enable row level security;
alter table public.subscriptions enable row level security;
alter table public.billing_events enable row level security;
alter table public.usage_records enable row level security;
alter table public.feature_entitlements enable row level security;
alter table public.team_seats enable row level security;
alter table public.audit_logs enable row level security;
alter table public.security_events enable row level security;
alter table public.feature_flags enable row level security;
alter table public.system_settings enable row level security;

-- Public pricing read: active plans only.
create policy subscription_plans_read_active on public.subscription_plans
  for select using (is_active);

-- Flags are not secret; signed-in clients may read them.
create policy feature_flags_read_authenticated on public.feature_flags
  for select to authenticated using (true);

-- Owner select-only: the server writes billing and usage state.
create policy billing_customers_own_read on public.billing_customers
  for select using (auth.uid() = user_id);
create policy subscriptions_own_read on public.subscriptions
  for select using (auth.uid() = user_id);
create policy usage_records_own_read on public.usage_records
  for select using (auth.uid() = user_id);
create policy api_usage_logs_own_read on public.api_usage_logs
  for select using (auth.uid() = user_id);
create policy feature_entitlements_own_read on public.feature_entitlements
  for select using (auth.uid() = user_id);
create policy team_seats_involved_read on public.team_seats
  for select using (auth.uid() = owner_user_id or auth.uid() = member_user_id);

-- Everything else (source data, snapshots, sync, quality, metrics,
-- reference data, evidence, jobs, billing events, audit, security
-- events, system settings) intentionally has no anon/authenticated
-- policy: service-role access only, through the TRIAD server.
