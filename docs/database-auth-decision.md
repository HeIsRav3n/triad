# Database and auth decision

Date: 2026-12-16. Limits verified against official vendor pages and
docs on 2026-12-16 (Neon pricing page last updated 2026-12-14).
Re-verify before paying anyone; free tiers change.

## Winner: Neon Postgres + Better Auth in our own database

- **Database: Neon Postgres** via `DATABASE_URL`, one new project for
  TRIAD (the operator already runs Neon for PHIDEL).
- **Auth: Better Auth** (MIT open source) running inside the TRIAD
  server, users, sessions, organizations and MFA stored in the same
  Neon Postgres. No per-user vendor bill, no identity lock-in.
- Guest research stays the default with no account. Auth activates
  only when fully configured (`src/auth.js`); nothing is faked.
- Storage goes through `src/storage.js`, generic Postgres SQL that
  also runs on Supabase Postgres if we ever move back.

Why this wins for TRIAD: snapshot history must be durable and cheap,
the shipped schema is Postgres, teams and MFA are master-prompt
requirements, and cost must stay near zero until revenue. Neon free
gives 1 GB per project, 100 CU-hours, scale-to-zero with wake on
query and **no inactivity pause**; Better Auth gives TOTP MFA,
passkeys, organizations with roles and invitations, admin plugin,
all free in our own tables. Supabase free pauses after a week idle
and caps at 500 MB and 2 active projects, which is exactly wrong
for a snapshot collector that must never silently stop. Clerk gates
MFA and passkeys behind Pro and bills per retained user and per
organization at scale, with identities in Clerk, not TRIAD.

Managed Better Auth on Neon (60,000 MAU free, users in a
`neon_auth` schema in our database) is the fast alternative, with
two honest gaps today: MFA is listed as coming soon and the
Organization plugin is partial beta without custom roles. Self-hosted
Better Auth has both now, at the cost of running it and sending our
own auth email. That trade is correct for a platform that promises
MFA for admins.

## Comparison

| Option | Free tier (verified 2026-12-16) | Postgres schema fit | Auth: MFA, orgs, RBAC | Idle behaviour | Lock-in | Verdict |
| --- | --- | --- | --- | --- | --- | --- |
| **Neon + Better Auth (self-hosted)** | 100 projects, 1 GB/project (20 GB total), 100 CU-hours/project, 5 GB egress, 10 branches | Full: shipped tables run as-is except `auth.users` FKs and `auth.uid()` policies (below) | TOTP MFA, passkeys, organizations, invitations, custom roles, admin plugin, all in our DB | Scales to zero after 5 min, wakes on query, no pause | Low: standard Postgres, MIT auth, `pg_dump` out | **Winner** |
| Neon + Managed Better Auth | Same Neon free plus 60,000 MAU/project included; paid to 1M MAU | Full, users in `neon_auth` schema, RLS via `auth.user_id()` on Data API | Orgs partial beta, MFA coming soon, no custom roles or hooks | Same as Neon | Low-medium: managed endpoints, data still ours | Runner-up if speed beats MFA |
| Supabase Postgres + Auth | 2 active projects, 500 MB DB, 50,000 MAU, 1 GB storage, 5 GB egress; Pro from $25/mo | Perfect: schema was written for it, RLS native | MFA TOTP, OAuth, magic link; organizations modelled by hand | **Pauses after 1 week inactivity**, no free backups | Medium: auth schema and RLS conventions | Runner-up; pause and 500 MB hurt snapshots |
| Neon + Clerk | Neon free as above; Clerk Hobby 50,000 retained users, 100 orgs x 20 members | Database full; identity external | MFA/passkeys Pro only ($25/mo, $20 annual), B2B add-on $100/mo for custom roles and unlimited members, $0.02/retained user past 50k | Neon fine; Clerk hosted | High: users, orgs and billing meters in Clerk | Best hosted UX, worst cost curve |
| Turso + Better Auth | 100 databases, 5 GB, 500M row reads, 10M writes, 1-day PITR; Developer $4.99/mo | Poor: SQLite dialect, schema rewrite, no RLS, JSON and timestamptz rework | Better Auth works on SQLite, MFA/orgs included | Databases archived after 10 days inactivity on free | Medium: SQLite file is portable | Great product, wrong dialect here; operator knows it from Doorlist |
| Appwrite | 2 projects, 75,000 MAU, 2 GB storage, 5 GB bandwidth; Pro from $25/mo | Poor: TablesDB model, Postgres only as paid dedicated database | MFA, Teams, passkeys, 40+ OAuth included | Pauses after 1 week inactivity | Medium: open source, self-host escape | Strong all-in-one, schema rewrite |
| PocketBase on Render | Free MIT software, one Go binary, embedded SQLite | Poor: SQLite, single server | MFA, OAuth, no native organizations/RBAC depth | Render free sleeps; durable disk is a paid add-on and single-instance | Low software, high ops: backups, patches, uptime are ours | Rejected for production history |
| Firebase | Spark: Firestore 1 GiB, 50k reads and 20k writes/day, 50k auth MAU; functions/storage need Blaze billing | None: NoSQL documents, full remodel | Auth strong, MFA via Identity Platform, orgs hand-modelled | No pause, daily caps | High: proprietary data model and rules | Rejected: not Postgres |
| Convex | 0.5 GB database, 1M function calls, 1 GB files; Professional $25/developer/mo | None: reactive document model, TypeScript functions | Convex Auth included, orgs hand-modelled | No pause | High: programming model lock-in | Rejected: rewrite for reactivity we do not need |

Paid scale sanity: Neon Launch is usage only, $0.106/CU-hour and
$0.35/GB-month, no monthly minimum; Neon's own worked example puts
a 10,000 MAU always-on SaaS near $26/month including auth. Supabase
Pro starts $25/month with 100,000 MAU then $0.00325/MAU. Clerk at
100,000 retained users is about $1,025/month on list price before
organization fees. Better Auth itself stays $0; optional managed
infrastructure is $20/month and not required.

## Schema compatibility

Shipped migrations (`supabase/migrations/`) are standard Postgres
except two Supabase-isms:

1. `user_id uuid references auth.users (id)` — on Neon, Better Auth
   owns its user table. Migration step: point those FKs at the
   Better Auth user table (or drop FKs and enforce ownership in the
   adapter, which `src/storage.js` already does on every query).
2. RLS policies using `auth.uid()` — with Better Auth there is no
   `auth.uid()` unless we set a session GUC per request. App-level
   authorization in `src/auth.js` plus owner-scoped SQL is the first
   line; RLS with `current_setting('triad.user_id')` is defence in
   depth to add when auth mounts. Service-only tables (snapshots,
   source records, audit) need no change: only the server connects.

Everything else, jsonb payloads, timestamptz, indexes, check
constraints, retention comments, runs unchanged on Neon.

## What is implemented today

- `src/storage.js`: provider detection from `DATABASE_URL`, safe
  status with no credential leakage, executor resolution (Neon
  serverless driver or `pg`, dynamically imported), snapshot
  save/list/get idempotent on `(snapshot_key, as_of)`, owner-scoped
  reports and watchlists, health check. Snapshot collector
  integration point: construct one adapter and pass it in.
- `src/auth.js`: config validation, guest default, role and
  permission map (guest, free, pro, advanced, team member, team
  admin, platform admin), route guard helper, MFA-required admin
  check, Better Auth session to principal mapping that never
  upgrades unknown roles.
- `test/database-auth.test.js`: SQL shape, ownership scoping,
  mode separation, secret non-leakage, role gates.
- Env placeholders in `.env.example` and `render.yaml`.

Driver decision: deadline build stays zero-dependency. Activating
storage is one pinned install, `@neondatabase/serverless` (the same
driver PHIDEL already runs), then Render build command becomes
`npm ci`. Until then status reads driver-missing with the command,
and guest mode is unaffected.

## Operator steps to switch it on

1. Create a Neon project named `triad` (free plan, region near the
   Render service). Copy the pooled `DATABASE_URL`.
2. In Render, set `DATABASE_URL` as a server env var. Never commit
   it, never paste it in chat.
3. Apply migrations to Neon with the two compatibility edits above
   (FK target, RLS GUC), in timestamp order.
4. Install drivers: `npm install @neondatabase/serverless better-auth`,
   pin versions, commit lockfile, set Render build to `npm ci`.
5. Set `BETTER_AUTH_SECRET` (32+ random chars), `BETTER_AUTH_URL`
   (public TRIAD URL), `TRIAD_AUTH_ENABLED=1`, and an email sender
   for verification and password reset.
6. Mount Better Auth at `/api/auth/*` with email/password, social
   providers as chosen, twoFactor and organization plugins; wire
   `resolvePrincipal` into route handlers; add sign-in UI only then.
7. Verify with two test users: A sees zero of B's rows, guest sees
   research only, admin without MFA is refused. Then claim auth live.

## Sources

- Neon pricing and plans, official, read 2026-12-16:
  https://neon.com/pricing
- Neon Managed Better Auth, organization plugin partial, MFA
  roadmap: https://neon.com/docs/auth/about and
  https://neon.com/docs/auth/guides/plugins/organization
- Neon serverless driver: https://neon.com/docs/serverless/serverless-driver
- Clerk pricing, official: https://clerk.com/pricing
- Turso pricing, official: https://turso.tech/pricing
- Supabase, Appwrite, Firebase, Convex, PocketBase limits cross
  checked against vendor pages via dated comparisons read
  2026-12-16; re-verify on vendor sites before committing spend.
