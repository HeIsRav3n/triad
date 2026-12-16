// TRIAD snapshot collector: history starts at first live capture.
//
// Every bundle is a timestamped, provenance stamped copy of the six
// Centaur Position Intelligence views plus ranked theses and asset
// stats where the read succeeds. Bundles are never mixed across modes:
// a sample bundle is demo data forever, a live bundle is verified
// source data as retrieved. Identical content (same mode, same hash
// as the latest bundle of that mode) is deduped, not stored twice.
//
// Storage priority: Postgres via DATABASE_URL first (Neon primary,
// decision docs/database-auth-decision.md; the same SQL runs on
// Supabase Postgres), then legacy Supabase data_snapshots via REST
// when SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are set, then a
// local JSONL append at data/snapshots.jsonl. Credentials are server
// env only, never reach the browser and are never logged or
// returned. Local files on Render free are ephemeral, so durable
// history needs DATABASE_URL set. Reads serve from an in-memory
// index loaded at boot from the same priority chain.
import { createHash } from 'node:crypto';
import { appendFile, mkdir, readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { METHODOLOGY_VERSION } from './provenance.js';
import { createExecutor, createStorage, parseDatabaseConfig, installCommand } from './storage.js';

export const SNAPSHOT_SCHEMA_VERSION = 1;
export const DEFAULT_SNAPSHOT_INTERVAL_MS = 15 * 60_000;
export const MIN_SNAPSHOT_INTERVAL_MS = 60_000;
export const MAX_SNAPSHOT_INTERVAL_MS = 24 * 60 * 60_000;
export const LOCAL_SNAPSHOT_WARNING =
  'Local JSONL storage on this instance. Render free filesystem is ephemeral, so durable history needs DATABASE_URL set server side (Neon Postgres primary).';

// The six Position Intelligence views, named exactly as documented.
// Leaders' Book upstream rejects a limit parameter (live verified
// 422), so its endpoint is recorded without one, matching the client.
export const SNAPSHOT_VIEWS = Object.freeze([
  ['trending', 'Trending', '/v2/signals/trending'],
  ['specialists', 'Specialist Ideas', '/v2/signals/specialist-ideas'],
  ['early', 'Early Opportunities', '/v2/signals/early-opportunities'],
  ['crowdFade', 'Crowd Fade', '/v2/signals/crowd-fade'],
  ['smartMoney', 'Smart Money vs Crowd', '/v2/signals/smart-money'],
  ['leadersBook', "Leaders' Book", '/v2/signals/leaders-book'],
]);

const rowsOf = (view) => {
  if (!view || typeof view !== 'object') return [];
  if (Array.isArray(view.results)) return view.results;
  if (Array.isArray(view.confluence)) return view.confluence;
  return [];
};

// Volatile timestamps that change on every read even when the
// positioning content is identical. Excluded from the content hash so
// dedupe measures content, not clock noise. Thesis voice times stay
// in: a new support time is a real change.
const VOLATILE_KEYS = new Set(['calculationAt', 'currentQuoteAt', 'historicalQuoteAt']);

export function canonicalize(value) {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === 'object') {
    const out = {};
    for (const key of Object.keys(value).sort()) {
      if (VOLATILE_KEYS.has(key)) continue;
      if (value[key] === undefined) continue;
      out[key] = canonicalize(value[key]);
    }
    return out;
  }
  return value;
}

export const stableStringify = (value) => JSON.stringify(canonicalize(value));

export function contentHashOf(content) {
  return createHash('sha256').update(stableStringify(content), 'utf8').digest('hex');
}

const publicAssetMeta = (a) => a && ({
  id: a.id,
  name: a.name || null,
  symbol: a.symbol || null,
  slug: a.slug || null,
  assetClass: a.resolvedAssetClass || a.assetClass || null,
  ticker: a.instruments?.find((i) => i.isMain)?.ticker || a.symbol || null,
});

// Build one bundle from already retrieved records. Pure: callers do
// the reads, this shapes, counts, hashes and stamps provenance.
export function buildSnapshotBundle({
  signals,
  theses = null,
  assetStats = null,
  assets = [],
  mode,
  trigger = 'manual',
  capturedAt = new Date().toISOString(),
  errors = {},
  assetIdsRequested = null,
} = {}) {
  const views = {};
  const recordCounts = {};
  const calculationTimes = {};
  const missingViews = [];
  for (const [key, name, endpoint] of SNAPSHOT_VIEWS) {
    const raw = signals?.[key] ?? null;
    const rows = rowsOf(raw);
    recordCounts[key] = rows.length;
    calculationTimes[key] = raw?.calculationAt || null;
    if (!raw) missingViews.push(key);
    views[key] = raw
      ? {
          name,
          endpoint,
          calculationAt: raw.calculationAt || null,
          coverage: raw.coverage || null,
          parameters: raw.parameters || null,
          // Leaders' Book rows live under confluence upstream; both
          // shapes are preserved so replay shows what was retrieved.
          results: Array.isArray(raw.results) ? raw.results : null,
          confluence: Array.isArray(raw.confluence) ? raw.confluence : null,
          portfolios: Array.isArray(raw.portfolios) ? raw.portfolios : null,
        }
      : { name, endpoint, calculationAt: null, coverage: null, parameters: null, results: null, confluence: null, portfolios: null };
  }
  const thesisRows = Array.isArray(theses) ? theses : null;
  const statRows = Array.isArray(assetStats) ? assetStats : null;
  recordCounts.theses = thesisRows ? thesisRows.length : 0;
  recordCounts.assetStats = statRows ? statRows.length : 0;
  recordCounts.total =
    SNAPSHOT_VIEWS.reduce((sum, [key]) => sum + recordCounts[key], 0) +
    recordCounts.theses + recordCounts.assetStats;

  const notes = [];
  if (mode === 'sample') notes.push('Demo bundle from sample fixtures in documented Centaur shapes. Not live history, never mixed with live bundles.');
  if (missingViews.length) notes.push(`Incomplete bundle: ${missingViews.map((key) => SNAPSHOT_VIEWS.find(([k]) => k === key)?.[1] || key).join(', ')} unavailable in this read, named not hidden.`);
  if (thesisRows === null) notes.push('Ranked theses unavailable in this read.');
  if (statRows === null) notes.push('Asset stats unavailable in this read.');
  // Upstream reads are capped (asset stats 50 ids, asset metadata
  // 100 ids), so a bundle over more assets than that is partial and
  // must say so instead of reading complete.
  const statsTruncated = assetIdsRequested !== null && statRows !== null && assetIdsRequested > 50;
  const assetsTruncated = assetIdsRequested !== null && assetIdsRequested > 100;
  if (statsTruncated) notes.push(`Asset stats cover the first 50 of ${assetIdsRequested} assets in the views; the rest have no stats in this bundle.`);
  if (assetsTruncated) notes.push(`Asset metadata covers the first 100 of ${assetIdsRequested} assets in the views.`);
  if (!missingViews.length && thesisRows !== null && statRows !== null && !statsTruncated && !assetsTruncated) {
    notes.push('Complete bundle: all six views, theses and asset stats retrieved.');
  }

  const assetMeta = (assets || []).map(publicAssetMeta).filter(Boolean);
  const content = {
    schemaVersion: SNAPSHOT_SCHEMA_VERSION,
    mode,
    views,
    theses: thesisRows,
    assetStats: statRows,
    assets: assetMeta,
  };
  const contentHash = contentHashOf(content);
  return {
    // Capture time in the id: identical content recurring later
    // (A, then B, then A again) is a distinct bundle and must not
    // share the first bundle's id in the index.
    id: `snap_${mode}_${contentHash.slice(0, 16)}_${Math.floor(new Date(capturedAt).getTime() / 1000).toString(36)}`,
    schemaVersion: SNAPSHOT_SCHEMA_VERSION,
    capturedAt,
    mode,
    demo: mode === 'sample',
    trigger,
    contentHash,
    provenance: {
      provider: mode === 'live' ? 'Centaur v2 records retrieved server side' : 'Sample fixtures in documented Centaur shapes, not live records',
      retrievedAt: capturedAt,
      calculationTimes,
      endpoints: Object.fromEntries(SNAPSHOT_VIEWS.map(([key, , endpoint]) => [key, endpoint])),
      methodologyVersion: METHODOLOGY_VERSION,
      layer: 'verified',
    },
    recordCounts,
    quality: {
      completeViews: SNAPSHOT_VIEWS.length - missingViews.length,
      totalViews: SNAPSHOT_VIEWS.length,
      missingViews,
      thesesAvailable: thesisRows !== null,
      assetStatsAvailable: statRows !== null,
      assetIdsRequested,
      statsTruncated,
      assetsTruncated,
      notes,
    },
    errors: { ...errors },
    views,
    theses: thesisRows,
    assetStats: statRows,
    assets: assetMeta,
  };
}

export const bundleMetadata = (bundle, storage = null) => ({
  id: bundle.id,
  capturedAt: bundle.capturedAt,
  mode: bundle.mode,
  demo: bundle.demo === true,
  trigger: bundle.trigger || null,
  contentHash: bundle.contentHash,
  recordCounts: bundle.recordCounts,
  quality: bundle.quality,
  calculationTimes: bundle.provenance?.calculationTimes || {},
  storage: storage || bundle.storage || null,
});

// ---- Storage adapters ----

export function defaultLocalSnapshotPath(env = process.env) {
  if (env.SNAPSHOT_DATA_FILE) return env.SNAPSHOT_DATA_FILE;
  return join(fileURLToPath(new URL('..', import.meta.url)), 'data', 'snapshots.jsonl');
}

export function createLocalJsonlStore({ filePath } = {}) {
  const path = filePath || defaultLocalSnapshotPath();
  return {
    kind: 'local-jsonl',
    durable: false,
    warning: LOCAL_SNAPSHOT_WARNING,
    filePath: path,
    async append(bundle) {
      await mkdir(dirname(path), { recursive: true });
      await appendFile(path, `${JSON.stringify(bundle)}\n`, 'utf8');
      return { storage: 'local-jsonl', durable: false };
    },
    async loadAll() {
      let text;
      try {
        text = await readFile(path, 'utf8');
      } catch (err) {
        if (err?.code === 'ENOENT') return { bundles: [], corruptLines: 0 };
        throw err;
      }
      const bundles = [];
      let corruptLines = 0;
      for (const line of text.split('\n')) {
        if (!line.trim()) continue;
        try {
          const parsed = JSON.parse(line);
          if (parsed?.id && parsed?.capturedAt && parsed?.mode) bundles.push(parsed);
          else corruptLines += 1;
        } catch {
          corruptLines += 1;
        }
      }
      return { bundles, corruptLines };
    },
  };
}

// Supabase REST adapter. Service role key is server env only, sent as
// apikey plus Bearer to PostgREST, never logged, never returned.
// Row shape matches public.data_snapshots in the platform migration:
// kind check allows positioning, mode check allows live or sample,
// unique (snapshot_key, as_of) guards double writes.
export function supabaseSnapshotRow(bundle) {
  return {
    snapshot_key: `triad-bundle-${bundle.mode}-${bundle.contentHash.slice(0, 16)}`,
    kind: 'positioning',
    asset_key: null,
    payload: bundle,
    mode: bundle.mode,
    as_of: bundle.capturedAt,
  };
}

export function createSupabaseStore({ url, serviceRoleKey, fetchImpl = fetch, table = 'data_snapshots' } = {}) {
  const base = String(url || '').replace(/\/$/, '');
  const headers = {
    apikey: serviceRoleKey,
    authorization: `Bearer ${serviceRoleKey}`,
    'content-type': 'application/json',
  };
  return {
    kind: 'supabase',
    durable: true,
    warning: null,
    async append(bundle) {
      const res = await fetchImpl(`${base}/rest/v1/${table}`, {
        method: 'POST',
        headers: { ...headers, prefer: 'return=minimal' },
        body: JSON.stringify(supabaseSnapshotRow(bundle)),
        signal: AbortSignal.timeout(12_000),
      });
      if (!res.ok) {
        // Status only. Response bodies can echo request detail and the
        // key must never reach logs or API responses.
        throw new Error(`Supabase snapshot insert failed with HTTP ${res.status}.`);
      }
      return { storage: 'supabase', durable: true };
    },
    async loadAll(limit = 1000) {
      const query = `select=payload,as_of&kind=eq.positioning&order=as_of.desc&limit=${Math.min(5000, Math.max(1, Number(limit) || 1000))}`;
      const res = await fetchImpl(`${base}/rest/v1/${table}?${query}`, {
        headers,
        signal: AbortSignal.timeout(12_000),
      });
      if (!res.ok) throw new Error(`Supabase snapshot load failed with HTTP ${res.status}.`);
      const rows = await res.json().catch(() => []);
      const bundles = (Array.isArray(rows) ? rows : [])
        .map((row) => row?.payload)
        .filter((b) => b?.id && b?.capturedAt && b?.mode)
        .reverse();
      return { bundles, corruptLines: 0 };
    },
  };
}

// Postgres adapter, primary storage. Neon via DATABASE_URL is the
// chosen database; the generic adapter in src/storage.js runs the
// same SQL on any Postgres. The driver is dynamically imported only
// when DATABASE_URL is set, so zero dependencies stay the default.
// Driver missing is an honest status with the install command, never
// a silent fallback claim. Errors are reduced to a code or name:
// driver messages can echo the connection string, which must never
// reach logs, warnings or API responses.
export function createPostgresStore(env = process.env, options = {}) {
  const cfg = parseDatabaseConfig(env);
  const provider = cfg.provider || 'postgres';
  const kind = provider === 'neon' ? 'neon-postgres' : 'postgres';
  let state = options.storage || options.query ? 'ready' : 'unknown';
  let storage = options.storage || (options.query ? createStorage({ query: options.query, env }) : null);
  let initPromise = null;

  const sanitized = (action, err) => new Error(
    `Postgres snapshot ${action} failed (${err?.code || err?.name || 'error'}). Connection details withheld.`);

  async function ensureStorage() {
    if (storage) return storage;
    if (!cfg.configured) {
      state = 'unconfigured';
      throw new Error(cfg.error
        ? `DATABASE_URL is set but unusable: ${cfg.error}.`
        : 'DATABASE_URL is not set, so Postgres snapshot storage is unconfigured.');
    }
    if (!initPromise) {
      initPromise = (async () => {
        const executor = options.executor
          || await createExecutor(env, { importModule: options.importModule });
        state = executor.state;
        if (executor.state !== 'ready' || !executor.query) {
          throw new Error(
            `DATABASE_URL set for ${provider} but the driver is missing. Install it to activate durable history: ${executor.install || installCommand(provider)}`);
        }
        storage = createStorage({ query: executor.query, env });
        return storage;
      })().catch((err) => { initPromise = null; throw err; });
    }
    return initPromise;
  }

  return {
    kind,
    provider,
    get durable() { return state === 'ready'; },
    get driver() { return state; },
    get warning() {
      if (state === 'ready') return null;
      if (state === 'driver-missing') {
        return `DATABASE_URL set for ${provider} but the driver is missing, so snapshots are not durable yet. Install: ${installCommand(provider)}`;
      }
      if (state === 'unconfigured') return 'DATABASE_URL is not set, so Postgres snapshot storage is unconfigured.';
      return null;
    },
    async append(bundle) {
      const store = await ensureStorage();
      const row = supabaseSnapshotRow(bundle);
      try {
        await store.saveSnapshot({
          snapshotKey: row.snapshot_key,
          kind: row.kind,
          assetKey: row.asset_key,
          payload: row.payload,
          mode: row.mode,
          asOf: row.as_of,
        });
      } catch (err) {
        throw sanitized('insert', err);
      }
      return { storage: kind, durable: true, provider };
    },
    async loadAll(limit = 1000) {
      const store = await ensureStorage();
      let bundles;
      try {
        bundles = await store.listSnapshotBundles({ kind: 'positioning', limit });
      } catch (err) {
        throw sanitized('load', err);
      }
      return { bundles, corruptLines: 0 };
    },
  };
}

// Priority chain: Postgres (DATABASE_URL, Neon primary) first, then
// legacy Supabase REST, then local JSONL. A failed durable write
// falls through to the next store so history is preserved, and the
// result says exactly where the bundle landed and whether that is
// durable. Boot load merges every reachable store, deduped, so a
// bundle kept locally during an outage rejoins the index.
export function createSnapshotStore(env = process.env, options = {}) {
  const local = options.localStore || createLocalJsonlStore({ filePath: options.filePath || defaultLocalSnapshotPath(env) });
  const candidates = [];
  const postgres = options.postgresStore
    || (env.DATABASE_URL || options.storage || options.query || options.executor
      ? createPostgresStore(env, options)
      : null);
  if (postgres) candidates.push(postgres);
  const supabase = options.supabaseStore
    || (env.SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY
      ? createSupabaseStore({
          url: env.SUPABASE_URL,
          serviceRoleKey: env.SUPABASE_SERVICE_ROLE_KEY,
          fetchImpl: options.fetchImpl || fetch,
        })
      : null);
  if (supabase) candidates.push(supabase);

  if (!candidates.length) return { ...local, local, supabase: null, postgres: null, priority: ['local-jsonl'] };

  const primary = candidates[0];
  return {
    get kind() { return primary.kind; },
    get provider() { return primary.provider || null; },
    get driver() { return primary.driver || null; },
    get durable() { return primary.durable === true; },
    get warning() { return primary.warning || null; },
    priority: [...candidates.map((c) => c.kind), 'local-jsonl'],
    local,
    supabase,
    postgres,
    async append(bundle) {
      const failures = [];
      for (const candidate of candidates) {
        try {
          const stored = await candidate.append(bundle);
          if (failures.length) {
            return {
              ...stored,
              warning: `${failures.join(' ')} Bundle stored durably in ${stored.storage} instead.`,
            };
          }
          return stored;
        } catch (err) {
          failures.push(`${candidate.kind} insert failed: ${err.message}`);
        }
      }
      // Preserve the bundle locally rather than losing history, and
      // say so. Local fallback is ephemeral on Render free.
      await local.append(bundle);
      return {
        storage: 'local-fallback',
        durable: false,
        warning: `${failures.join(' ')} Bundle kept in local JSONL, which is ephemeral on Render free. Durable history needs DATABASE_URL set with its driver installed.`,
      };
    },
    async loadAll() {
      const warnings = [];
      const byKey = new Map();
      for (const candidate of candidates) {
        try {
          const remote = await candidate.loadAll();
          for (const b of remote.bundles || []) {
            byKey.set(`${b.mode}:${b.contentHash}:${b.capturedAt}`, b);
          }
        } catch (err) {
          warnings.push(`${candidate.kind} load failed: ${err.message}`);
        }
      }
      const localData = await local.loadAll().catch(() => ({ bundles: [], corruptLines: 0 }));
      for (const b of localData.bundles) {
        byKey.set(`${b.mode}:${b.contentHash}:${b.capturedAt}`, b);
      }
      const bundles = [...byKey.values()]
        .sort((a, b) => String(a.capturedAt).localeCompare(String(b.capturedAt)));
      return {
        bundles,
        corruptLines: localData.corruptLines,
        ...(warnings.length
          ? { loadWarning: `${warnings.join(' ')} Showing bundles from reachable stores only.` }
          : {}),
      };
    },
  };
}

// ---- Collector ----

export function createSnapshotCollector({
  getSignals,
  getTopTheses,
  getAssetStatsMany,
  getAssetsByIds,
  modeFn,
  store,
  now = () => new Date(),
  logger = console,
} = {}) {
  const MAX_INDEX_BUNDLES = 2000;
  const index = []; // bundles sorted by capturedAt ascending
  let indexTruncated = 0;
  // Bundles are large; the in-memory index keeps the latest window
  // and says how many older bundles it dropped. Durable stores keep
  // the full history.
  const trimIndex = () => {
    if (index.length > MAX_INDEX_BUNDLES) {
      indexTruncated += index.length - MAX_INDEX_BUNDLES;
      index.splice(0, index.length - MAX_INDEX_BUNDLES);
    }
  };
  let loaded = false;
  let loadPromise = null;
  let inFlight = null;
  let lastCapture = null;
  let loadWarning = null;
  let corruptLines = 0;

  const sortIndex = () => index.sort((a, b) => String(a.capturedAt).localeCompare(String(b.capturedAt)));

  async function ensureLoaded() {
    if (loaded) return status();
    if (!loadPromise) {
      loadPromise = (async () => {
        try {
          const data = await store.loadAll();
          corruptLines = data.corruptLines || 0;
          loadWarning = data.loadWarning || null;
          const seen = new Set(index.map((b) => `${b.mode}:${b.contentHash}:${b.capturedAt}`));
          for (const bundle of data.bundles || []) {
            const key = `${bundle.mode}:${bundle.contentHash}:${bundle.capturedAt}`;
            if (!seen.has(key)) { index.push(bundle); seen.add(key); }
          }
          sortIndex();
          trimIndex();
        } catch (err) {
          loadWarning = `Snapshot store load failed: ${err.message}`;
          logger.warn?.(`[snapshots] ${loadWarning}`);
        } finally {
          loaded = true;
        }
      })();
    }
    await loadPromise;
    return status();
  }

  function list({ mode: modeFilter = null, limit = 100 } = {}) {
    const lim = Math.min(1000, Math.max(1, Number(limit) || 100));
    return index
      .filter((b) => !modeFilter || b.mode === modeFilter)
      .slice(-lim)
      .reverse()
      .map((b) => bundleMetadata(b));
  }

  function get(idOrTimestamp) {
    const needle = String(idOrTimestamp || '').trim();
    if (!needle) return null;
    return (
      index.find((b) => b.id === needle) ||
      index.find((b) => b.capturedAt === needle) ||
      (/^\d{10,}$/.test(needle)
        ? index.find((b) => new Date(b.capturedAt).getTime() === Number(needle))
        : null) ||
      null
    );
  }

  const latestOfMode = (mode) => [...index].reverse().find((b) => b.mode === mode) || null;

  async function captureOnce(trigger) {
    await ensureLoaded();
    const mode = modeFn();
    const signals = await getSignals();
    const errors = { ...(signals?._errors || {}) };
    const assetIds = [...new Set(
      SNAPSHOT_VIEWS.flatMap(([key]) => rowsOf(signals?.[key]).map((r) => r.assetId))
        .filter((id) => Number.isInteger(id)),
    )];
    let theses = null;
    let assetStats = null;
    let assets = [];
    try {
      theses = await getTopTheses();
      if (theses === null) errors.theses = { code: 'UNAVAILABLE', message: 'Ranked theses unavailable in this read.' };
    } catch (err) {
      errors.theses = { code: err.code || 'ERROR', message: err.message };
    }
    try {
      const statsMap = await getAssetStatsMany(assetIds);
      assetStats = [...statsMap.values()];
    } catch (err) {
      errors.assetStats = { code: err.code || 'ERROR', message: err.message };
    }
    try {
      const assetMap = await getAssetsByIds(assetIds);
      assets = [...assetMap.values()];
    } catch (err) {
      errors.assets = { code: err.code || 'ERROR', message: err.message };
    }
    const bundle = buildSnapshotBundle({
      signals,
      theses,
      assetStats,
      assets,
      mode,
      trigger,
      capturedAt: now().toISOString(),
      errors,
      assetIdsRequested: assetIds.length,
    });
    const latest = latestOfMode(mode);
    if (latest && latest.contentHash === bundle.contentHash) {
      lastCapture = {
        status: 'deduped',
        at: bundle.capturedAt,
        mode,
        trigger,
        bundleId: latest.id,
        note: 'Content identical to the latest bundle of this mode. Skipped, history keeps the first capture time.',
      };
      return { ...lastCapture, bundle: latest, metadata: bundleMetadata(latest) };
    }
    const stored = await store.append(bundle);
    bundle.storage = stored.storage;
    index.push(bundle);
    sortIndex();
    trimIndex();
    lastCapture = {
      status: 'captured',
      at: bundle.capturedAt,
      mode,
      trigger,
      bundleId: bundle.id,
      storage: stored.storage,
      durable: stored.durable,
      warning: stored.warning || null,
    };
    if (stored.warning) logger.warn?.(`[snapshots] ${stored.warning}`);
    return { ...lastCapture, bundle, metadata: bundleMetadata(bundle, stored.storage) };
  }

  // Single flight: scheduled and manual captures never overlap.
  function capture(trigger = 'manual') {
    if (inFlight) {
      return Promise.resolve({
        status: 'skipped',
        reason: 'capture-in-progress',
        note: 'A snapshot capture is already running. No overlapping capture was started.',
      });
    }
    inFlight = captureOnce(trigger)
      .catch((err) => {
        lastCapture = {
          status: 'failed',
          at: now().toISOString(),
          mode: modeFn(),
          trigger,
          error: { code: err.code || 'ERROR', message: err.message },
        };
        logger.warn?.(`[snapshots] capture failed: ${err.message}`);
        return { ...lastCapture };
      })
      .finally(() => { inFlight = null; });
    return inFlight;
  }

  function compareAsset(assetQuery, { mode: modeFilter = null } = {}) {
    const mode = modeFilter || modeFn();
    const query = String(assetQuery || '').trim();
    const bundles = index.filter((b) => b.mode === mode);
    const withAsset = bundles
      .map((bundle) => ({ bundle, position: assetPositionInBundle(bundle, query) }))
      .filter((entry) => entry.position !== null);
    const base = {
      asset: query.toUpperCase(),
      mode,
      demo: mode === 'sample',
      snapshotCount: bundles.length,
      bundlesWithAsset: withAsset.length,
      earliestAt: bundles[0]?.capturedAt || null,
      latestAt: bundles[bundles.length - 1]?.capturedAt || null,
    };
    if (withAsset.length < 2) {
      return {
        ...base,
        sufficient: false,
        note: bundles.length < 2
          ? `Insufficient history: ${bundles.length} ${mode} bundle${bundles.length === 1 ? '' : 's'} stored. Compare needs at least two captures containing ${base.asset}. History accumulates from the first live capture.`
          : `Insufficient history for ${base.asset}: only ${withAsset.length} of ${bundles.length} ${mode} bundles contain it. Compare needs at least two.`,
        earliest: withAsset[0] ? { capturedAt: withAsset[0].bundle.capturedAt, bundleId: withAsset[0].bundle.id, position: withAsset[0].position } : null,
        latest: null,
        changes: null,
      };
    }
    const earliest = withAsset[0];
    const latest = withAsset[withAsset.length - 1];
    return {
      ...base,
      sufficient: true,
      note: `Earliest against latest ${mode} bundle containing ${base.asset}. Modes are never mixed. Positioning change describes records, not a recommendation.`,
      earliest: { capturedAt: earliest.bundle.capturedAt, bundleId: earliest.bundle.id, position: earliest.position },
      latest: { capturedAt: latest.bundle.capturedAt, bundleId: latest.bundle.id, position: latest.position },
      changes: positionChanges(earliest.position, latest.position),
    };
  }

  function status() {
    const byMode = { live: 0, sample: 0 };
    for (const b of index) if (byMode[b.mode] !== undefined) byMode[b.mode] += 1;
    return {
      loaded,
      count: index.length,
      indexTruncated,
      byMode,
      earliestAt: index[0]?.capturedAt || null,
      latestAt: index[index.length - 1]?.capturedAt || null,
      latestLiveAt: latestOfMode('live')?.capturedAt || null,
      latestSampleAt: latestOfMode('sample')?.capturedAt || null,
      storage: {
        kind: store.kind,
        provider: store.provider || null,
        driver: store.driver || null,
        priority: store.priority || [store.kind],
        durable: store.durable === true,
        // Driver readiness is not write success: the live instance
        // reported durable storage while its last bundle had fallen
        // back to ephemeral local JSONL. Name both facts.
        lastWriteDurable: lastCapture?.durable ?? null,
        lastWriteStorage: lastCapture?.storage ?? null,
        warning: store.warning || (lastCapture?.durable === false ? lastCapture.warning : null) || null,
      },
      loadWarning,
      corruptLines,
      captureInProgress: Boolean(inFlight),
      lastCapture,
    };
  }

  return { ensureLoaded, capture, list, get, compareAsset, status, _index: index };
}

// Extract one asset's positioning from a bundle across all six views,
// asset stats and theses. Null when the bundle never mentions it.
export function assetPositionInBundle(bundle, assetQuery) {
  const raw = String(assetQuery || '').trim();
  const query = raw.toUpperCase();
  if (!query || !bundle) return null;
  const assets = bundle.assets || [];
  // Exact identity first: id, slug or full name. A bare ticker that
  // matches two assets in the bundle (BB stocks and crypto) is
  // ambiguous and returns null rather than mixing markets.
  let meta = assets.find((a) => String(a.id) === query
    || (a.slug || '').toLowerCase() === raw.toLowerCase()
    || (a.name || '').toLowerCase() === raw.toLowerCase()) || null;
  if (!meta) {
    const byTicker = [...new Map(assets.filter((a) =>
      (a.ticker || '').toUpperCase() === query || (a.symbol || '').toUpperCase() === query,
    ).map((a) => [a.id, a])).values()];
    if (byTicker.length > 1) return null;
    meta = byTicker[0] || null;
  }
  const assetId = meta?.id ?? (/^\d+$/.test(query) ? Number(query) : null);
  if (assetId === null) return null;
  const views = {};
  let mentioned = Boolean(meta);
  for (const [key] of SNAPSHOT_VIEWS) {
    const row = rowsOf(bundle.views?.[key]).find((r) => r.assetId === assetId) || null;
    if (row) mentioned = true;
    views[key] = row
      ? {
          direction: row.direction || null,
          net: row.net ?? row.netCount ?? row.netNow ?? null,
          traderCount: row.traderCount ?? null,
          delta: row.delta ?? null,
          movementPercent: row.movementPercent ?? null,
          fadeDirection: row.fadeDirection ?? null,
          openReturnPercent: row.openReturnPercent ?? null,
          smart: row.smart
            ? { direction: row.smart.direction || null, net: row.smart.net ?? null, netPercent: row.smart.netPercent ?? null }
            : null,
          crowd: row.crowd
            ? { direction: row.crowd.direction || null, net: row.crowd.net ?? null, netPercent: row.crowd.netPercent ?? null }
            : null,
          gap: row.gap ?? null,
          specialistCount: Array.isArray(row.specialists) ? row.specialists.length : null,
        }
      : null;
  }
  const stats = (bundle.assetStats || []).find((s) => s.assetId === assetId) || null;
  if (stats) mentioned = true;
  const theses = (bundle.theses || []).filter((t) => t.assetId === assetId);
  if (theses.length) mentioned = true;
  if (!mentioned) return null;
  return {
    assetId,
    ticker: meta?.ticker || meta?.symbol || query,
    slug: meta?.slug || null,
    assetClass: meta?.assetClass || null,
    name: meta?.name || null,
    views,
    marketPositioning: stats?.summary?.marketPositioning || null,
    theses: {
      count: theses.length,
      long: theses.filter((t) => t.side === 'long').length,
      short: theses.filter((t) => t.side === 'short').length,
      importanceLong: round2(theses.filter((t) => t.side === 'long').reduce((s, t) => s + (t.importance || 0), 0)),
      importanceShort: round2(theses.filter((t) => t.side === 'short').reduce((s, t) => s + (t.importance || 0), 0)),
    },
  };
}

const round2 = (n) => Math.round(n * 100) / 100;

export function positionChanges(earliest, latest) {
  const views = {};
  for (const [key] of SNAPSHOT_VIEWS) {
    const a = earliest?.views?.[key] || null;
    const b = latest?.views?.[key] || null;
    views[key] = {
      presentEarliest: Boolean(a),
      presentLatest: Boolean(b),
      directionEarliest: a?.direction || null,
      directionLatest: b?.direction || null,
      directionChanged: Boolean(a && b && a.direction !== b.direction),
      netEarliest: a?.net ?? null,
      netLatest: b?.net ?? null,
      netChange: Number.isFinite(a?.net) && Number.isFinite(b?.net) ? b.net - a.net : null,
      traderCountChange:
        Number.isFinite(a?.traderCount) && Number.isFinite(b?.traderCount)
          ? b.traderCount - a.traderCount
          : null,
    };
  }
  const mpA = earliest?.marketPositioning || null;
  const mpB = latest?.marketPositioning || null;
  return {
    views,
    marketPositioning: {
      labelEarliest: mpA?.label || null,
      labelLatest: mpB?.label || null,
      longPercentageEarliest: mpA?.longPercentage ?? null,
      longPercentageLatest: mpB?.longPercentage ?? null,
      longPercentageChange:
        Number.isFinite(mpA?.longPercentage) && Number.isFinite(mpB?.longPercentage)
          ? round2(mpB.longPercentage - mpA.longPercentage)
          : null,
    },
    theses: {
      countEarliest: earliest?.theses?.count ?? null,
      countLatest: latest?.theses?.count ?? null,
      countChange:
        Number.isFinite(earliest?.theses?.count) && Number.isFinite(latest?.theses?.count)
          ? latest.theses.count - earliest.theses.count
          : null,
    },
  };
}

// ---- Scheduler ----

export function parseSnapshotIntervalMs(env = process.env) {
  const raw = Number(env.SNAPSHOT_INTERVAL_MS);
  if (!Number.isFinite(raw) || raw <= 0) return DEFAULT_SNAPSHOT_INTERVAL_MS;
  return Math.min(MAX_SNAPSHOT_INTERVAL_MS, Math.max(MIN_SNAPSHOT_INTERVAL_MS, Math.round(raw)));
}

export function createSnapshotScheduler({
  collector,
  modeFn,
  env = process.env,
  intervalMs = null,
  initialDelayMs = 5_000,
  circuitBreakerStateFn = null,
  setTimeoutImpl = setTimeout,
  clearTimeoutImpl = clearTimeout,
  random = Math.random,
  logger = console,
} = {}) {
  const enabled = String(env.SNAPSHOT_COLLECTOR || '').toLowerCase() !== 'off';
  const interval = intervalMs || parseSnapshotIntervalMs(env);
  let timer = null;
  let running = false;
  let nextCaptureAt = null;
  let lastResult = null;

  const jittered = (base) => {
    const spread = Math.min(30_000, Math.round(base * 0.1));
    return Math.max(0, base + Math.round((random() * 2 - 1) * spread));
  };

  function schedule(delay) {
    if (!running) return;
    nextCaptureAt = new Date(Date.now() + delay).toISOString();
    timer = setTimeoutImpl(tick, delay);
    if (timer && typeof timer.unref === 'function') timer.unref();
  }

  async function tick() {
    timer = null;
    nextCaptureAt = null;
    if (!running) return;
    // Live only by default. Sample bundles come from explicit manual
    // admin capture, so demo data never accumulates as fake history.
    if (modeFn() !== 'live') {
      lastResult = { status: 'skipped', reason: 'sample-mode', note: 'Scheduled capture runs in live mode only.' };
      schedule(jittered(interval));
      return;
    }
    const breaker = circuitBreakerStateFn ? circuitBreakerStateFn() : null;
    if (breaker?.state === 'open') {
      const wait = breaker.retryAt
        ? Math.max(1_000, new Date(breaker.retryAt).getTime() - Date.now())
        : interval;
      lastResult = { status: 'skipped', reason: 'circuit-open', note: 'Centaur circuit breaker is open. Capture deferred, upstream not hammered.' };
      schedule(Math.min(jittered(interval), wait + 1_000));
      return;
    }
    lastResult = await collector.capture('scheduled');
    if (lastResult.status === 'failed') {
      logger.warn?.(`[snapshots] scheduled capture failed: ${lastResult.error?.message || 'unknown error'}`);
    }
    schedule(jittered(interval));
  }

  return {
    start() {
      if (!enabled) {
        lastResult = { status: 'disabled', note: 'SNAPSHOT_COLLECTOR=off. Manual admin capture still works.' };
        return this.status();
      }
      if (running) return this.status();
      running = true;
      // First capture shortly after boot in live mode so history
      // starts today, then on the interval with jitter.
      schedule(modeFn() === 'live' ? jittered(initialDelayMs) : jittered(interval));
      return this.status();
    },
    stop() {
      running = false;
      nextCaptureAt = null;
      if (timer) clearTimeoutImpl(timer);
      timer = null;
      return this.status();
    },
    status() {
      return {
        enabled,
        running,
        intervalMs: interval,
        mode: modeFn(),
        liveOnly: true,
        nextCaptureAt,
        lastResult: lastResult
          ? { status: lastResult.status, reason: lastResult.reason || null, at: lastResult.at || null, bundleId: lastResult.bundleId || null }
          : null,
      };
    },
    _tick: tick,
  };
}
