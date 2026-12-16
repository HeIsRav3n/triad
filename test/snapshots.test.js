import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

delete process.env.CENTAUR_API_KEY;
const {
  buildSnapshotBundle, createSnapshotCollector, createLocalJsonlStore,
  createSupabaseStore, createPostgresStore, createSnapshotStore, createSnapshotScheduler,
  parseSnapshotIntervalMs, supabaseSnapshotRow, SNAPSHOT_VIEWS,
} = await import('../src/snapshots.js');
const { createAppServer } = await import('../src/server.js');

const view = (rows, extra = {}) => ({
  calculationAt: '2026-12-16T06:00:00.000Z',
  coverage: { requestedAssets: 40, availableAssets: 40 },
  parameters: { limit: 50 },
  results: rows,
  ...extra,
});

function fakeSignals(net = 21) {
  const row = (direction, n, extra = {}) => ({
    assetId: 1, direction, traderCount: 26, net: n,
    currentQuoteAt: '2026-12-16T06:00:00.000Z', ...extra,
  });
  return {
    trending: view([row('long', net, { delta: 2, netNow: net })]),
    specialists: view([row('short', -4, { specialists: [{ traderId: 101 }] })]),
    early: view([]),
    crowdFade: view([row('long', net, { fadeDirection: 'short' })]),
    smartMoney: view([{
      assetId: 1, gap: 58.2,
      smart: { direction: 'short', net: -11, netPercent: 26.2 },
      crowd: { direction: 'long', net: 42, netPercent: 32.1 },
    }]),
    leadersBook: {
      calculationAt: '2026-12-16T06:00:00.000Z',
      coverage: { requestedAssets: 40, availableAssets: 40 },
      parameters: { confluenceLimit: 10 },
      portfolios: [],
      confluence: [{ assetId: 1, direction: 'short', traderCount: 3, netCount: -3 }],
    },
    _errors: {},
  };
}

const fakeTheses = () => [{
  id: 801, assetId: 1, side: 'long', title: 'ETF inflows', importance: 42.5, backerCount: 9,
}];
const fakeStats = () => new Map([[1, {
  assetId: 1,
  summary: { marketPositioning: { label: 'long', longCount: 61, shortCount: 19, longPercentage: 76.3, shortPercentage: 23.8 } },
}]]);
const fakeAssets = () => new Map([[1, {
  id: 1, name: 'Bitcoin', symbol: 'BTC', instruments: [{ ticker: 'BTC', isMain: true }],
}]]);

function memoryStore() {
  const bundles = [];
  return {
    kind: 'memory', durable: false, warning: 'test store', bundles,
    async append(bundle) { bundles.push(bundle); return { storage: 'memory', durable: false }; },
    async loadAll() { return { bundles: [...bundles], corruptLines: 0 }; },
  };
}

function makeCollector({ mode = 'live', netRef = { net: 21 }, store = memoryStore(), delayMs = 0 } = {}) {
  let tick = 0;
  return createSnapshotCollector({
    getSignals: async () => {
      if (delayMs) await new Promise((r) => setTimeout(r, delayMs));
      return fakeSignals(netRef.net);
    },
    getTopTheses: async () => fakeTheses(),
    getAssetStatsMany: async () => fakeStats(),
    getAssetsByIds: async () => fakeAssets(),
    modeFn: () => mode,
    store,
    now: () => new Date(Date.UTC(2026, 11, 16, 6, tick++ * 15)),
    logger: { warn() {} },
  });
}

test('bundle carries provenance, counts, demo label and quality notes', () => {
  const signals = fakeSignals();
  signals.early = null;
  const bundle = buildSnapshotBundle({
    signals,
    theses: fakeTheses(),
    assetStats: [...fakeStats().values()],
    assets: [...fakeAssets().values()],
    mode: 'sample',
    trigger: 'manual',
    capturedAt: '2026-12-16T06:00:00.000Z',
    errors: { early: { code: 'X', message: 'down' } },
  });
  assert.equal(bundle.demo, true);
  assert.equal(bundle.mode, 'sample');
  assert.equal(bundle.quality.completeViews, 5);
  assert.deepEqual(bundle.quality.missingViews, ['early']);
  assert.equal(bundle.recordCounts.trending, 1);
  assert.equal(bundle.recordCounts.theses, 1);
  assert.equal(bundle.provenance.calculationTimes.trending, '2026-12-16T06:00:00.000Z');
  assert.equal(bundle.provenance.endpoints.leadersBook, '/v2/signals/leaders-book');
  assert.ok(bundle.quality.notes.some((n) => n.includes('Demo bundle')));
  assert.ok(bundle.quality.notes.some((n) => n.includes('Incomplete bundle')));
  assert.equal(SNAPSHOT_VIEWS.length, 6);
  assert.ok(bundle.views.leadersBook.confluence.length === 1);
});

test('identical content dedupes, changed content captures, modes never mix', async () => {
  const netRef = { net: 21 };
  const live = makeCollector({ mode: 'live', netRef });
  const first = await live.capture('scheduled');
  assert.equal(first.status, 'captured');
  const again = await live.capture('scheduled');
  assert.equal(again.status, 'deduped');
  assert.equal(again.bundleId, first.bundleId);
  assert.equal(live.status().count, 1);
  netRef.net = 30;
  const changed = await live.capture('scheduled');
  assert.equal(changed.status, 'captured');
  assert.equal(live.status().count, 2);
  assert.equal(live.list({ mode: 'sample' }).length, 0);
  assert.equal(live.list({ mode: 'live' }).length, 2);

  // Same content in sample mode is a separate demo bundle, never
  // deduped against or merged into live history.
  const sample = makeCollector({ mode: 'sample', netRef });
  const demo = await sample.capture('manual');
  assert.equal(demo.status, 'captured');
  assert.equal(demo.bundle.demo, true);
  assert.equal(sample.compareAsset('BTC').mode, 'sample');
  assert.equal(live.compareAsset('BTC').mode, 'live');
});

test('compare reads insufficient under two bundles, then earliest against latest', async () => {
  const netRef = { net: 21 };
  const collector = makeCollector({ mode: 'live', netRef });
  let compare = collector.compareAsset('BTC');
  assert.equal(compare.sufficient, false);
  assert.match(compare.note, /Insufficient history/);
  await collector.capture('scheduled');
  compare = collector.compareAsset('BTC');
  assert.equal(compare.sufficient, false);
  assert.equal(compare.snapshotCount, 1);
  netRef.net = 30;
  await collector.capture('scheduled');
  compare = collector.compareAsset('BTC');
  assert.equal(compare.sufficient, true);
  assert.equal(compare.changes.views.crowdFade.netEarliest, 21);
  assert.equal(compare.changes.views.crowdFade.netLatest, 30);
  assert.equal(compare.changes.views.crowdFade.netChange, 9);
  assert.equal(compare.earliest.position.ticker, 'BTC');
  assert.equal(compare.changes.marketPositioning.longPercentageChange, 0);
  // Unknown asset stays insufficient, never invented.
  assert.equal(collector.compareAsset('ZZZZ').sufficient, false);
});

test('local JSONL storage appends, reloads and counts corrupt lines', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'triad-snap-'));
  const filePath = join(dir, 'data', 'snapshots.jsonl');
  const store = createLocalJsonlStore({ filePath });
  const collector = makeCollector({ mode: 'live', store });
  const captured = await collector.capture('manual');
  assert.equal(captured.storage, 'local-jsonl');
  assert.equal(captured.durable, false);
  const text = await readFile(filePath, 'utf8');
  assert.equal(text.trim().split('\n').length, 1);
  await writeFile(filePath, `${text}not json\n{"partial":true}\n`, 'utf8');
  const loaded = await store.loadAll();
  assert.equal(loaded.bundles.length, 1);
  assert.equal(loaded.corruptLines, 2);
  assert.match(store.warning, /ephemeral/);
});

test('supabase adapter inserts mapped row and loads payloads, key never in errors', async () => {
  const calls = [];
  const bundle = buildSnapshotBundle({
    signals: fakeSignals(), theses: fakeTheses(),
    assetStats: [...fakeStats().values()], assets: [...fakeAssets().values()],
    mode: 'live', capturedAt: '2026-12-16T06:00:00.000Z',
  });
  const row = supabaseSnapshotRow(bundle);
  assert.equal(row.kind, 'positioning');
  assert.equal(row.mode, 'live');
  assert.equal(row.as_of, bundle.capturedAt);
  assert.equal(row.payload.id, bundle.id);

  const store = createSupabaseStore({
    url: 'https://example.supabase.co/',
    serviceRoleKey: 'test-service-key-not-real',
    fetchImpl: async (url, options) => {
      calls.push({ url, options });
      if (options?.method === 'POST') return { ok: true, status: 201, json: async () => [] };
      return { ok: true, status: 200, json: async () => [{ payload: bundle, as_of: bundle.capturedAt }] };
    },
  });
  const appended = await store.append(bundle);
  assert.equal(appended.storage, 'supabase');
  assert.equal(appended.durable, true);
  assert.match(calls[0].url, /\/rest\/v1\/data_snapshots$/);
  assert.equal(calls[0].options.headers.apikey, 'test-service-key-not-real');
  const loaded = await store.loadAll();
  assert.equal(loaded.bundles[0].id, bundle.id);

  const failing = createSupabaseStore({
    url: 'https://example.supabase.co',
    serviceRoleKey: 'test-service-key-not-real',
    fetchImpl: async () => ({ ok: false, status: 500, json: async () => ({ message: 'echo test-service-key-not-real' }) }),
  });
  await assert.rejects(() => failing.append(bundle), (err) => {
    assert.match(err.message, /HTTP 500/);
    assert.ok(!err.message.includes('test-service-key-not-real'));
    return true;
  });
});

test('store selection prefers supabase env, falls back local with warning', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'triad-snap-'));
  const localOnly = createSnapshotStore({}, { filePath: join(dir, 'snapshots.jsonl') });
  assert.equal(localOnly.kind, 'local-jsonl');
  assert.equal(localOnly.durable, false);

  const bundle = buildSnapshotBundle({
    signals: fakeSignals(), theses: [], assetStats: [], assets: [],
    mode: 'live', capturedAt: '2026-12-16T06:00:00.000Z',
  });
  const withSupabase = createSnapshotStore(
    { SUPABASE_URL: 'https://example.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'test-key' },
    {
      filePath: join(dir, 'fallback.jsonl'),
      fetchImpl: async () => ({ ok: false, status: 503, json: async () => [] }),
    },
  );
  assert.equal(withSupabase.kind, 'supabase');
  const result = await withSupabase.append(bundle);
  assert.equal(result.storage, 'local-fallback');
  assert.match(result.warning, /ephemeral/);
  const loaded = await withSupabase.loadAll();
  assert.equal(loaded.bundles.length, 1);
});

test('scheduler is live only, respects circuit breaker and disable env', async () => {
  const timers = [];
  const fakeTimers = {
    setTimeoutImpl: (fn, delay) => { timers.push({ fn, delay }); return { unref() {} }; },
    clearTimeoutImpl: () => {},
    random: () => 0.5,
  };
  let captures = 0;
  const collector = { capture: async () => { captures += 1; return { status: 'captured' }; } };

  const sampleScheduler = createSnapshotScheduler({
    collector, modeFn: () => 'sample', env: {}, intervalMs: 1000, initialDelayMs: 10, ...fakeTimers,
  });
  sampleScheduler.start();
  await timers.shift().fn();
  assert.equal(captures, 0);
  assert.equal(sampleScheduler.status().lastResult.reason, 'sample-mode');
  sampleScheduler.stop();
  timers.length = 0;

  const openScheduler = createSnapshotScheduler({
    collector, modeFn: () => 'live', env: {}, intervalMs: 1000, initialDelayMs: 10,
    circuitBreakerStateFn: () => ({ state: 'open', retryAt: new Date(Date.now() + 5000).toISOString() }),
    ...fakeTimers,
  });
  openScheduler.start();
  await timers.shift().fn();
  assert.equal(captures, 0);
  assert.equal(openScheduler.status().lastResult.reason, 'circuit-open');
  openScheduler.stop();
  timers.length = 0;

  const liveScheduler = createSnapshotScheduler({
    collector, modeFn: () => 'live', env: {}, intervalMs: 1000, initialDelayMs: 10,
    circuitBreakerStateFn: () => ({ state: 'closed' }),
    ...fakeTimers,
  });
  liveScheduler.start();
  await timers.shift().fn();
  assert.equal(captures, 1);
  liveScheduler.stop();

  const disabled = createSnapshotScheduler({
    collector, modeFn: () => 'live', env: { SNAPSHOT_COLLECTOR: 'off' }, ...fakeTimers,
  });
  assert.equal(disabled.start().enabled, false);

  assert.equal(parseSnapshotIntervalMs({}), 900000);
  assert.equal(parseSnapshotIntervalMs({ SNAPSHOT_INTERVAL_MS: '1000' }), 60000);
  assert.equal(parseSnapshotIntervalMs({ SNAPSHOT_INTERVAL_MS: '999999999' }), 86400000);
});

test('concurrent captures never overlap', async () => {
  const collector = makeCollector({ mode: 'live', delayMs: 40 });
  const [first, second] = await Promise.all([collector.capture('scheduled'), collector.capture('manual')]);
  assert.equal(first.status, 'captured');
  assert.equal(second.status, 'skipped');
  assert.equal(second.reason, 'capture-in-progress');
  assert.equal(collector.status().count, 1);
});

test('snapshot APIs and token protected manual capture', async () => {
  process.env.TRIAD_ADMIN_TOKEN = 'test-admin-token-123456';
  const collector = makeCollector({ mode: 'sample' });
  const scheduler = { status: () => ({ enabled: true, running: false, intervalMs: 900000, liveOnly: true, nextCaptureAt: null }) };
  const server = createAppServer({ snapshotCollector: collector, snapshotScheduler: scheduler });
  await new Promise((resolve) => server.listen(0, resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const empty = await (await fetch(`${base}/api/snapshots`)).json();
    assert.equal(empty.data.snapshots.length, 0);
    assert.equal(empty.data.status.count, 0);

    const denied = await fetch(`${base}/api/admin/snapshots/capture`, { method: 'POST' });
    assert.equal(denied.status, 401);

    const captured = await fetch(`${base}/api/admin/snapshots/capture`, {
      method: 'POST',
      headers: { 'x-triad-admin-token': 'test-admin-token-123456' },
    });
    assert.equal(captured.status, 200);
    const capturedBody = await captured.json();
    assert.equal(capturedBody.data.status, 'captured');
    assert.equal(capturedBody.data.metadata.demo, true);
    assert.equal(capturedBody.data.bundle, undefined);

    const list = await (await fetch(`${base}/api/snapshots?mode=sample`)).json();
    assert.equal(list.data.snapshots.length, 1);
    const id = list.data.snapshots[0].id;
    const detail = await (await fetch(`${base}/api/snapshots/${id}`)).json();
    assert.equal(detail.data.snapshot.id, id);
    assert.equal(detail.data.snapshot.demo, true);
    const byTime = await (await fetch(`${base}/api/snapshots/${encodeURIComponent(detail.data.snapshot.capturedAt)}`)).json();
    assert.equal(byTime.data.snapshot.id, id);

    const compare = await (await fetch(`${base}/api/snapshots/compare?asset=BTC`)).json();
    assert.equal(compare.data.compare.sufficient, false);
    assert.equal(compare.data.compare.mode, 'sample');
    assert.equal((await fetch(`${base}/api/snapshots?mode=mixed`)).status, 400);
    assert.equal((await fetch(`${base}/api/snapshots/compare`)).status, 400);
    assert.equal((await fetch(`${base}/api/snapshots/nope`)).status, 404);
    assert.equal((await fetch(`${base}/api/admin/snapshots/capture`)).status, 405);

    const health = await (await fetch(`${base}/api/health`)).json();
    assert.equal(health.data.snapshots.count, 1);
    assert.equal(health.data.snapshotScheduler.liveOnly, true);
  } finally {
    server.close();
    delete process.env.TRIAD_ADMIN_TOKEN;
  }
});

test('postgres via DATABASE_URL is primary, supabase legacy untouched, boot reload merges', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'triad-snap-'));
  const bundle = buildSnapshotBundle({
    signals: fakeSignals(), theses: fakeTheses(),
    assetStats: [...fakeStats().values()], assets: [...fakeAssets().values()],
    mode: 'live', capturedAt: '2026-12-16T06:00:00.000Z',
  });
  const saved = [];
  let supabaseCalls = 0;
  const store = createSnapshotStore(
    {
      DATABASE_URL: 'postgresql://user:secretpass@ep-x.aws.neon.tech/triad',
      SUPABASE_URL: 'https://example.supabase.co',
      SUPABASE_SERVICE_ROLE_KEY: 'test-service-key-not-real',
    },
    {
      filePath: join(dir, 'snapshots.jsonl'),
      storage: {
        async saveSnapshot(row) { saved.push(row); return { id: 'row1' }; },
        async listSnapshotBundles() { return [bundle]; },
      },
      fetchImpl: async () => { supabaseCalls += 1; return { ok: true, status: 201, json: async () => [] }; },
    },
  );
  assert.equal(store.kind, 'neon-postgres');
  assert.deepEqual(store.priority, ['neon-postgres', 'supabase', 'local-jsonl']);
  assert.equal(store.durable, true);
  const appended = await store.append(bundle);
  assert.equal(appended.storage, 'neon-postgres');
  assert.equal(appended.durable, true);
  assert.equal(saved[0].snapshotKey, `triad-bundle-live-${bundle.contentHash.slice(0, 16)}`);
  assert.equal(saved[0].mode, 'live');
  assert.equal(supabaseCalls, 0);
  const loaded = await store.loadAll();
  assert.equal(loaded.bundles.length, 1);
  assert.equal(loaded.bundles[0].id, bundle.id);
  assert.ok(!JSON.stringify(loaded).includes('secretpass'));
});

test('postgres failure falls through to supabase, secrets never in warnings', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'triad-snap-'));
  const bundle = buildSnapshotBundle({
    signals: fakeSignals(), theses: [], assetStats: [], assets: [],
    mode: 'live', capturedAt: '2026-12-16T06:00:00.000Z',
  });
  const store = createSnapshotStore(
    {
      DATABASE_URL: 'postgresql://user:secretpass@ep-x.aws.neon.tech/triad',
      SUPABASE_URL: 'https://example.supabase.co',
      SUPABASE_SERVICE_ROLE_KEY: 'test-service-key-not-real',
    },
    {
      filePath: join(dir, 'snapshots.jsonl'),
      storage: {
        async saveSnapshot() { throw new Error('connect postgresql://user:secretpass@ep-x.aws.neon.tech/triad failed'); },
        async listSnapshotBundles() { throw new Error('secretpass'); },
      },
      fetchImpl: async (url, options) => options?.method === 'POST'
        ? { ok: true, status: 201, json: async () => [] }
        : { ok: true, status: 200, json: async () => [{ payload: bundle, as_of: bundle.capturedAt }] },
    },
  );
  const appended = await store.append(bundle);
  assert.equal(appended.storage, 'supabase');
  assert.equal(appended.durable, true);
  assert.match(appended.warning, /neon-postgres insert failed/);
  assert.ok(!appended.warning.includes('secretpass'));
  const loaded = await store.loadAll();
  assert.equal(loaded.bundles.length, 1);
  assert.match(loaded.loadWarning, /neon-postgres load failed/);
  assert.ok(!loaded.loadWarning.includes('secretpass'));
});

test('driver missing is honest not durable and falls back local without leaking', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'triad-snap-'));
  const bundle = buildSnapshotBundle({
    signals: fakeSignals(), theses: [], assetStats: [], assets: [],
    mode: 'live', capturedAt: '2026-12-16T06:00:00.000Z',
  });
  const store = createSnapshotStore(
    { DATABASE_URL: 'postgresql://user:secretpass@ep-x.aws.neon.tech/triad' },
    {
      filePath: join(dir, 'snapshots.jsonl'),
      importModule: async () => { throw new Error('not installed secretpass'); },
    },
  );
  assert.equal(store.kind, 'neon-postgres');
  assert.equal(store.durable, false);
  const appended = await store.append(bundle);
  assert.equal(appended.storage, 'local-fallback');
  assert.equal(appended.durable, false);
  assert.match(appended.warning, /npm install @neondatabase\/serverless/);
  assert.ok(!appended.warning.includes('secretpass'));
  assert.equal(store.driver, 'driver-missing');
  assert.match(store.warning, /not durable yet/);
  const loaded = await store.loadAll();
  assert.equal(loaded.bundles.length, 1);
  assert.ok(!loaded.loadWarning.includes('secretpass'));
});

test('postgres store over mocked query executor saves and reloads bundles', async () => {
  const bundle = buildSnapshotBundle({
    signals: fakeSignals(), theses: [], assetStats: [], assets: [],
    mode: 'sample', capturedAt: '2026-12-16T06:00:00.000Z',
  });
  const calls = [];
  const store = createPostgresStore(
    { DATABASE_URL: 'postgresql://user:secretpass@db.example.com/triad' },
    {
      query: async (text, params) => {
        calls.push({ text, params });
        if (text.startsWith('insert')) return [{ id: 'row1' }];
        return [{ payload: bundle, as_of: bundle.capturedAt }];
      },
    },
  );
  assert.equal(store.kind, 'postgres');
  const appended = await store.append(bundle);
  assert.equal(appended.durable, true);
  // Auto-schema DDL bootstraps the empty database before first insert.
  assert.match(calls[0].text, /create table if not exists public\.data_snapshots/);
  const insert = calls.find((c) => c.text.startsWith('insert'));
  assert.match(insert.text, /on conflict \(snapshot_key, as_of\)/);
  assert.ok(calls.every((c) => !c.text.includes('secretpass')));
  const loaded = await store.loadAll();
  assert.equal(loaded.bundles[0].id, bundle.id);
  // Latest window first so the boot limit keeps recent history.
  assert.match(calls.at(-1).text, /order by as_of desc/);
});
