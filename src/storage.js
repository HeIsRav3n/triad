// TRIAD durable storage adapter. Decision: docs/database-auth-decision.md
// Winner: Neon Postgres (DATABASE_URL) + Better Auth in the same database.
// This module is provider generic Postgres: the same SQL runs on Neon or
// Supabase Postgres. It never logs or returns the connection string.
//
// Driver decision: zero dependencies stay the deadline default. When
// DATABASE_URL is set, the adapter dynamically imports the single official
// driver for the detected provider (@neondatabase/serverless for Neon,
// pg for any other Postgres). If that package is not installed yet the
// status reads driver-missing with the exact install command, and the app
// keeps running in guest/device mode. Tests inject a fake executor, so
// SQL shape and ownership scoping are verified without a live database.
//
// Integration point for the snapshot collector: construct one adapter and
// pass it in; call saveSnapshot(bundle) / listSnapshots(). Do not open a
// second pool in the collector.

export function parseDatabaseConfig(env = process.env) {
  const url = (env?.DATABASE_URL || '').trim();
  if (!url) return { configured: false, provider: null, host: null };
  let parsed;
  try { parsed = new URL(url); } catch { return { configured: false, provider: null, host: null, error: 'DATABASE_URL is not a valid URL' }; }
  if (!/^postgres(ql)?:$/.test(parsed.protocol)) {
    return { configured: false, provider: null, host: null, error: 'DATABASE_URL must be a postgres connection string' };
  }
  const host = parsed.hostname;
  const provider = host.endsWith('.neon.tech') ? 'neon'
    : host.includes('supabase') ? 'supabase-postgres' : 'postgres';
  return { configured: true, provider, host, database: parsed.pathname.slice(1) || null, url };
}

// Public status: safe for /api/health and admin status. No credentials.
export function storageStatus(env = process.env, driverState = 'unknown') {
  const cfg = parseDatabaseConfig(env);
  if (!cfg.configured) {
    return { configured: false, provider: null, durable: false, mode: 'device-local',
      note: 'No DATABASE_URL set. Guest demo and device local persistence only; snapshots are not durable.' };
  }
  return { configured: true, provider: cfg.provider, host: cfg.host, durable: driverState === 'ready',
    driver: driverState,
    note: driverState === 'ready'
      ? 'Postgres storage ready. Snapshot history is durable.'
      : `DATABASE_URL set for ${cfg.provider}. Install the driver to activate: ${installCommand(cfg.provider)}` };
}

export function installCommand(provider) {
  return provider === 'neon' ? 'npm install @neondatabase/serverless' : 'npm install pg';
}

// Resolve a query executor: injected (tests), Neon HTTP driver, or pg Pool.
// Executor contract: async (text, params) => rows array.
export async function createExecutor(env = process.env, { query = null, importModule = (name) => import(name) } = {}) {
  if (query) return { state: 'ready', query };
  const cfg = parseDatabaseConfig(env);
  if (!cfg.configured) return { state: 'unconfigured', query: null };
  try {
    if (cfg.provider === 'neon') {
      const mod = await importModule('@neondatabase/serverless');
      const sql = mod.neon(cfg.url);
      return { state: 'ready', query: (text, params = []) => sql.query(text, params) };
    }
    const mod = await importModule('pg');
    const pool = new mod.Pool({ connectionString: cfg.url, max: 5 });
    return { state: 'ready', query: async (text, params = []) => (await pool.query(text, params)).rows };
  } catch {
    return { state: 'driver-missing', query: null, install: installCommand(cfg.provider) };
  }
}

const SNAPSHOT_KINDS = ['positioning', 'trader_stats', 'theses', 'assets', 'verdict_inputs'];

// Idempotent auto-schema bootstrap. The live Neon database was created
// empty and the shipped migrations were never applied, so the first
// snapshot insert failed 42P01 (undefined table) and history fell back
// to ephemeral local storage. The adapter now creates the minimal
// tables it actually queries, IF NOT EXISTS only: no drops, no alters,
// no destructive change to a database where migrations already ran.
// Column shapes match supabase/migrations data_snapshots exactly;
// account tables use text user_id (Better Auth ids on Neon, no
// auth.users FK) instead of the Supabase uuid FK variant.
export const SNAPSHOT_SCHEMA_STATEMENTS = [
  `create table if not exists public.data_snapshots (
     id uuid primary key default gen_random_uuid(),
     snapshot_key text not null,
     kind text not null check (kind in ('positioning', 'trader_stats', 'theses', 'assets', 'verdict_inputs')),
     asset_key text,
     payload jsonb not null,
     mode text not null check (mode in ('live', 'sample')),
     as_of timestamptz not null,
     created_at timestamptz not null default now(),
     unique (snapshot_key, as_of)
   )`,
  // Covers a pre-existing table created without the unique constraint:
  // the insert's ON CONFLICT (snapshot_key, as_of) needs this arbiter.
  'create unique index if not exists data_snapshots_key_asof_uidx on public.data_snapshots (snapshot_key, as_of)',
  'create index if not exists data_snapshots_kind_idx on public.data_snapshots (kind, as_of desc)',
  'create index if not exists data_snapshots_asset_idx on public.data_snapshots (asset_key, as_of desc)',
];

export const ACCOUNT_SCHEMA_STATEMENTS = [
  `create table if not exists public.intelligence_reports (
     id uuid primary key default gen_random_uuid(),
     user_id text not null,
     report_type text not null check (report_type in ('combined', 'asset', 'positioning', 'thesis', 'trader')),
     title text not null,
     asset_key text,
     trader_key text,
     mode text not null check (mode in ('live', 'sample')),
     payload jsonb not null,
     created_at timestamptz not null default now()
   )`,
  'create index if not exists intelligence_reports_user_idx on public.intelligence_reports (user_id, created_at desc)',
  `create table if not exists public.watchlists (
     id uuid primary key default gen_random_uuid(),
     user_id text not null,
     name text not null check (char_length(name) between 1 and 80),
     created_at timestamptz not null default now(),
     updated_at timestamptz not null default now()
   )`,
  'create index if not exists watchlists_user_idx on public.watchlists (user_id)',
];

const clampLimit = (limit, fallback, max) => {
  const n = Number(limit);
  return Number.isFinite(n) ? Math.min(Math.max(Math.trunc(n), 1), max) : fallback;
};

export function createStorage({ query = null, env = process.env } = {}) {
  const ready = () => {
    if (!query) throw new Error('storage not configured: set DATABASE_URL and install the driver (docs/database-auth-decision.md)');
  };
  // Once per process per group. Concurrent first calls share one
  // promise; a failure clears the cache so the next call retries
  // instead of caching a broken state for the life of the process.
  const schemaPromises = new Map();
  const ensureGroup = (group, statements) => {
    ready();
    if (!schemaPromises.has(group)) {
      schemaPromises.set(group, (async () => {
        for (const statement of statements) await query(statement, []);
      })().catch((err) => {
        schemaPromises.delete(group);
        // Honest failure, secret safe: code/name only, never the raw
        // driver message, which can carry connection details.
        const code = err?.code || err?.name || 'error';
        const wrapped = new Error(`storage automatic schema (${group}) failed (${code}). Tables were not created; check DATABASE_URL permissions. Connection details withheld.`);
        wrapped.code = err?.code || 'AUTO_SCHEMA_FAILED';
        throw wrapped;
      }));
    }
    return schemaPromises.get(group);
  };
  const ensureSnapshotSchema = () => ensureGroup('snapshots', SNAPSHOT_SCHEMA_STATEMENTS);
  const ensureAccountSchema = () => ensureGroup('account', ACCOUNT_SCHEMA_STATEMENTS);
  return {
    status: () => storageStatus(env, query ? 'ready' : 'unknown'),

    // Explicit bootstrap for boot/operator checks. Snapshot and
    // account methods also call their group lazily before first use.
    async ensureSchema() {
      await ensureSnapshotSchema();
      await ensureAccountSchema();
      return { ok: true, tables: ['data_snapshots', 'intelligence_reports', 'watchlists'] };
    },

    // Snapshot collector writes here. Idempotent on (snapshot_key, as_of).
    async saveSnapshot({ snapshotKey, kind = 'positioning', assetKey = null, payload, mode, asOf }) {
      ready();
      if (!SNAPSHOT_KINDS.includes(kind)) throw new Error(`unknown snapshot kind: ${kind}`);
      if (!['live', 'sample'].includes(mode)) throw new Error('snapshot mode must be live or sample, never mixed');
      await ensureSnapshotSchema();
      const rows = await query(
        `insert into public.data_snapshots (snapshot_key, kind, asset_key, payload, mode, as_of)
         values ($1,$2,$3,$4::jsonb,$5,$6)
         on conflict (snapshot_key, as_of) do update set payload = excluded.payload
         returning id, snapshot_key, kind, mode, as_of`,
        [snapshotKey, kind, assetKey, JSON.stringify(payload), mode, asOf]);
      return rows[0] || null;
    },

    async listSnapshots({ kind = 'positioning', mode = 'live', limit = 50 } = {}) {
      ready();
      await ensureSnapshotSchema();
      return query(
        `select id, snapshot_key, kind, asset_key, mode, as_of, created_at
           from public.data_snapshots where kind = $1 and mode = $2
          order by as_of desc limit $3`,
        [kind, mode, clampLimit(limit, 50, 500)]);
    },

    async getSnapshot(id) {
      ready();
      await ensureSnapshotSchema();
      const rows = await query('select * from public.data_snapshots where id = $1', [id]);
      return rows[0] || null;
    },

    // Boot reload for the snapshot collector: full bundle payloads,
    // latest window returned in capture order for the index.
    // Both modes load; bundles carry their own mode and never mix.
    async listSnapshotBundles({ kind = 'positioning', limit = 1000 } = {}) {
      ready();
      if (!SNAPSHOT_KINDS.includes(kind)) throw new Error(`unknown snapshot kind: ${kind}`);
      await ensureSnapshotSchema();
      const rows = await query(
        `select payload, as_of from public.data_snapshots
          where kind = $1 order by as_of desc limit $2`,
        [kind, clampLimit(limit, 1000, 5000)]);
      // Latest bundles first in SQL so the limit keeps recent
      // history, then reversed back to capture order for the index.
      // Oldest-first with a limit would freeze the index at the
      // first thousand bundles forever.
      return (Array.isArray(rows) ? rows : [])
        .map((row) => (typeof row?.payload === 'string' ? safeJson(row.payload) : row?.payload))
        .filter((b) => b?.id && b?.capturedAt && b?.mode)
        .reverse();
    },

    // Account data: every query is owner scoped in SQL. With Better Auth
    // there is no auth.uid(), so app-level authorization is the first line
    // and RLS (when enabled with a session GUC) is defence in depth.
    async saveReport(userId, { reportType, title, assetKey = null, traderKey = null, mode, payload }) {
      ready(); requireUser(userId);
      if (!['combined', 'asset', 'positioning', 'thesis', 'trader'].includes(reportType)) {
        throw new Error(`unknown report type: ${reportType}`);
      }
      if (!['live', 'sample'].includes(mode)) throw new Error('report mode must be live or sample, never mixed');
      if (typeof title !== 'string' || !title.trim() || title.length > 200) {
        throw new Error('report title must be 1 to 200 characters');
      }
      if (JSON.stringify(payload ?? null).length > 1_000_000) {
        throw new Error('report payload too large');
      }
      await ensureAccountSchema();
      const rows = await query(
        `insert into public.intelligence_reports (user_id, report_type, title, asset_key, trader_key, mode, payload)
         values ($1,$2,$3,$4,$5,$6,$7::jsonb) returning id, created_at`,
        [userId, reportType, title, assetKey, traderKey, mode, JSON.stringify(payload)]);
      return rows[0] || null;
    },

    async listReports(userId, limit = 50) {
      ready(); requireUser(userId);
      await ensureAccountSchema();
      return query(
        `select id, report_type, title, asset_key, trader_key, mode, created_at
           from public.intelligence_reports where user_id = $1
          order by created_at desc limit $2`,
        [userId, clampLimit(limit, 50, 200)]);
    },

    async saveWatchlist(userId, name) {
      ready(); requireUser(userId);
      if (typeof name !== 'string' || !name.trim()) throw new Error('watchlist name is required');
      await ensureAccountSchema();
      const rows = await query(
        'insert into public.watchlists (user_id, name) values ($1,$2) returning id, name, created_at',
        [userId, name.trim().slice(0, 80)]);
      return rows[0] || null;
    },

    async listWatchlists(userId) {
      ready(); requireUser(userId);
      await ensureAccountSchema();
      return query('select id, name, created_at, updated_at from public.watchlists where user_id = $1 order by created_at', [userId]);
    },

    async health() {
      if (!query) return { ok: false, state: 'unconfigured' };
      const rows = await query('select 1 as ok', []);
      return { ok: rows?.[0]?.ok === 1, state: 'ready' };
    },
  };
}

function safeJson(text) {
  try { return JSON.parse(text); } catch { return null; }
}

function requireUser(userId) {
  if (!userId || typeof userId !== 'string') throw new Error('authenticated user id required; guest data stays device local');
}
