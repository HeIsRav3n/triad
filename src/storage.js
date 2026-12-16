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

export function createStorage({ query = null, env = process.env } = {}) {
  const ready = () => {
    if (!query) throw new Error('storage not configured: set DATABASE_URL and install the driver (docs/database-auth-decision.md)');
  };
  return {
    status: () => storageStatus(env, query ? 'ready' : 'unknown'),

    // Snapshot collector writes here. Idempotent on (snapshot_key, as_of).
    async saveSnapshot({ snapshotKey, kind = 'positioning', assetKey = null, payload, mode, asOf }) {
      ready();
      if (!SNAPSHOT_KINDS.includes(kind)) throw new Error(`unknown snapshot kind: ${kind}`);
      if (!['live', 'sample'].includes(mode)) throw new Error('snapshot mode must be live or sample, never mixed');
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
      return query(
        `select id, snapshot_key, kind, asset_key, mode, as_of, created_at
           from public.data_snapshots where kind = $1 and mode = $2
          order by as_of desc limit $3`,
        [kind, mode, Math.min(Math.max(limit, 1), 500)]);
    },

    async getSnapshot(id) {
      ready();
      const rows = await query('select * from public.data_snapshots where id = $1', [id]);
      return rows[0] || null;
    },

    // Boot reload for the snapshot collector: full bundle payloads,
    // oldest first so the in-memory index rebuilds in capture order.
    // Both modes load; bundles carry their own mode and never mix.
    async listSnapshotBundles({ kind = 'positioning', limit = 1000 } = {}) {
      ready();
      if (!SNAPSHOT_KINDS.includes(kind)) throw new Error(`unknown snapshot kind: ${kind}`);
      const rows = await query(
        `select payload, as_of from public.data_snapshots
          where kind = $1 order by as_of asc limit $2`,
        [kind, Math.min(Math.max(limit, 1), 5000)]);
      return (Array.isArray(rows) ? rows : [])
        .map((row) => (typeof row?.payload === 'string' ? safeJson(row.payload) : row?.payload))
        .filter((b) => b?.id && b?.capturedAt && b?.mode);
    },

    // Account data: every query is owner scoped in SQL. With Better Auth
    // there is no auth.uid(), so app-level authorization is the first line
    // and RLS (when enabled with a session GUC) is defence in depth.
    async saveReport(userId, { reportType, title, assetKey = null, traderKey = null, mode, payload }) {
      ready(); requireUser(userId);
      const rows = await query(
        `insert into public.intelligence_reports (user_id, report_type, title, asset_key, trader_key, mode, payload)
         values ($1,$2,$3,$4,$5,$6,$7::jsonb) returning id, created_at`,
        [userId, reportType, title, assetKey, traderKey, mode, JSON.stringify(payload)]);
      return rows[0] || null;
    },

    async listReports(userId, limit = 50) {
      ready(); requireUser(userId);
      return query(
        `select id, report_type, title, asset_key, trader_key, mode, created_at
           from public.intelligence_reports where user_id = $1
          order by created_at desc limit $2`,
        [userId, Math.min(Math.max(limit, 1), 200)]);
    },

    async saveWatchlist(userId, name) {
      ready(); requireUser(userId);
      const rows = await query(
        'insert into public.watchlists (user_id, name) values ($1,$2) returning id, name, created_at',
        [userId, String(name).slice(0, 80)]);
      return rows[0] || null;
    },

    async listWatchlists(userId) {
      ready(); requireUser(userId);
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
