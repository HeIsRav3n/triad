# TRIAD backup and recovery

Status date: 2026-12-16. Read the status line first: **there is no
production database yet**, so there is nothing to back up beyond
the code repository. The targets below are design commitments for
the account/billing launch. They require validation by an actual
restore drill before anyone quotes them to a user.

## Targets (to validate, not yet proven)

- **RPO 15 minutes**: at most 15 minutes of account/billing data
  loss in a disaster.
- **RTO 4 hours**: service restored within 4 hours of declaring
  the incident.

Both are targets requiring validation. Until a restore drill has
been run and timed, they are hypotheses with a plan behind them,
not guarantees, and no SLA language may use them.

## What exists today

- Code and docs in git; the repository is the backup. Migrations
  are in `supabase/migrations`, deploy config in `render.yaml`,
  env var names in `.env.example` (values only in the host
  dashboard and the operator's password manager).
- User research state lives on each user's device (localStorage).
  Losing a device loses that state; the product says watchlists
  persist on the device, so this is disclosed behaviour, not data
  loss against a promise.
- Centaur data is re-readable from the API; TRIAD holds only a
  60-second cache. Upstream is the source of truth for verified
  records until `source_records`/`data_snapshots` start archiving
  them, after which snapshots become TRIAD's own history and join
  the backup scope.

## Designed backup regime (account launch)

1. **Database**: Supabase managed backups plus point-in-time
   recovery on the paid tier, chosen specifically so the 15-minute
   RPO is a provider feature, not a cron job someone forgets.
   Confirm the actual PITR window on the chosen plan before
   launch; if the plan cannot meet 15 minutes, either upgrade or
   restate the RPO honestly.
2. **Weekly logical export**: `pg_dump` of account, billing and
   governance tables to object storage outside Supabase, retained
   8 weeks, encrypted at rest. This covers provider-account-level
   failure, which managed backups do not.
3. **Secrets**: env values in the operator password manager;
   Render env is configuration, not backup. Rotation runbook in
   docs/security.md.
4. **Code and infra**: git remote is the source of truth;
   `render.yaml` recreates the service; migrations recreate the
   schema from empty.

## Recovery procedure (designed)

1. Declare the incident (docs/incident-response.md) and freeze
   writes if corruption is suspected.
2. Provision a fresh Supabase project; apply both migrations.
3. Restore to the target point (PITR) or load the latest logical
   export; record which, and the data-loss window actually
   incurred.
4. Point the server env at the restored project, redeploy,
   verify `/api/health`, then run the two-user RLS check
   (docs/database.md) before reopening accounts.
5. Reconcile billing state against Stripe (the provider is the
   source of truth): replay or re-fetch subscription state rather
   than trusting a restored mirror.
6. Publish what was lost, in plain language, to affected users.

## Validation owed before launch

- One timed restore drill into a throwaway project, measuring
  actual RPO/RTO against the 15-minute / 4-hour targets.
- One drill starting from the logical export alone (provider gone
  scenario).
- Quarterly drill thereafter; a backup that has never been
  restored is a hope, not a backup.
