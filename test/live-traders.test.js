import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { evidenceStrength, assessTrader } from '../src/trader.js';
import { SAMPLE_TRADERS } from '../src/sample.js';

// Live trader surfaces must carry only real Centaur records: full
// names, handles, platforms, audiences, avatars and receipts. Sample
// fixture traders must never appear when a key is set, and unresolved
// traders must be omitted instead of placeholder named.
const trader = (id, name, slug, handle, platform, audienceCount) => ({
  id, name, slug,
  avatarUrl: `https://images.example.com/${slug}.jpg`,
  source: {
    platform, sourceIdentityId: String(id), displayName: `${name} Official`,
    handle, avatarUrl: `https://images.example.com/${slug}.jpg`,
    profileUrl: handle ? `https://x.com/${handle}` : null, audienceCount,
  },
});
const TRADERS = [
  trader(608, 'Rank One', 'rank-one', 'rankone', 'X', 123456),
  trader(2246, '3X Long Labubu', 'long-labubu', 'labubu_trader', 'X', 77850),
  trader(999, 'Thin Hot Streak', 'thin-hot', 'thinhot', 'TELEGRAM', 900000),
  trader(71, 'A', 'trader-a', 'missorplays', 'TELEGRAM', 33738),
  trader(43, 'RunnerXBT', 'runnerxbt', 'RunnerXBT_Insights', 'TELEGRAM', 9903),
];
const statsFor = (traderId, win, median, n) => ({
  traderId,
  source: TRADERS.find((t) => t.id === traderId)?.source,
  summary: {
    timeBasedPerformances: {
      '1D': { winRatePercentage: win, medianReturnPercentage: median / 10, averageReturnPercentage: median / 5, sharpeRatio: 0.2, positionsCount: n, coverage: { scoredPositionsCount: n, ratio: 1 } },
      '7D': { winRatePercentage: win, medianReturnPercentage: median / 2, averageReturnPercentage: median, sharpeRatio: 0.3, positionsCount: n, coverage: { scoredPositionsCount: n, ratio: 1 } },
      '30D': { winRatePercentage: win, medianReturnPercentage: median, averageReturnPercentage: median * 2, sharpeRatio: 0.51, positionsCount: n, coverage: { scoredPositionsCount: n, ratio: 1 } },
    },
    assetFocus: [{ assetId: 822, positionsCount: 5, sharePercentage: 20 }],
    directionBias: { label: 'long', longCount: n, shortCount: 1, longPercentage: 95, shortPercentage: 5 },
  },
});
const STATS = new Map([
  [608, statsFor(608, 76.67, 3.56, 30)],
  [2246, statsFor(2246, 48.99, -0.35, 447)],
  [999, statsFor(999, 83, 9, 6)],
  [71, statsFor(71, 29.03, -17.54, 124)],
  [43, statsFor(43, 55, 1.2, 40)],
]);
const ASSET = { id: 822, name: 'NVIDIA', symbol: 'NVDA', slug: 'equities-nvda', assetClass: 'stocks', instruments: [{ ticker: 'NVDA', isMain: true }] };
const rankingRow = (traderId, rank) => ({
  traderId, rank, metricValue: STATS.get(traderId).summary.timeBasedPerformances['30D'].winRatePercentage,
  eventCount: 100, positionCount: STATS.get(traderId).summary.timeBasedPerformances['30D'].positionsCount,
  directionBias: STATS.get(traderId).summary.directionBias,
  timeBasedPerformance: { window: '30D', ...STATS.get(traderId).summary.timeBasedPerformances['30D'] },
});

let server;
let base;
let previousKey;
let previousFetch;

before(async () => {
  previousKey = process.env.CENTAUR_API_KEY;
  previousFetch = globalThis.fetch;
  process.env.CENTAUR_API_KEY = 'test-key-not-real';
  const { resetResilienceState } = await import('../src/centaur.js');
  resetResilienceState({ clearCache: true });
  const ok = (data) => ({
    ok: true, status: 200,
    headers: { get: () => null },
    text: async () => JSON.stringify({ success: true, data }),
    json: async () => ({ success: true, data }),
  });
  globalThis.fetch = async (url, options) => {
    const u = new URL(String(url));
    if (u.hostname !== 'api.centaur.io') return previousFetch(url, options);
    const path = u.pathname.replace('/v2', '');
    const ids = (name) => (u.searchParams.get(name) || '').split(',').map(Number).filter(Boolean);
    if (path === '/traders/rankings') {
      return ok({ results: [rankingRow(608, 1), rankingRow(2246, 2), rankingRow(999, 3), rankingRow(71, 4)], meta: { totalCandidates: 202 } });
    }
    if (path === '/traders') {
      const wanted = ids('traderIds');
      const search = (u.searchParams.get('search') || '').toLowerCase();
      const rows = wanted.length
        ? TRADERS.filter((t) => wanted.includes(t.id))
        : TRADERS.filter((t) => !search || t.name.toLowerCase().includes(search) || (t.source.handle || '').includes(search));
      return ok({ results: rows, meta: { hasMore: false } });
    }
    if (path === '/traders/stats') return ok({ results: ids('traderIds').map((id) => STATS.get(id)).filter(Boolean), meta: {} });
    if (path === '/positions') {
      const wanted = ids('traderIds');
      return ok({ results: wanted.map((traderId, i) => ({
        id: 5000 + i, traderId, assetId: 822, direction: 'long',
        openAt: '2026-12-15T10:00:00.000Z', openPrice: 180, quoteSymbol: 'USD',
        timeBasedPerformances: {
          '1D': { returnPercentage: 2.5 }, '7D': { returnPercentage: 5 }, '30D': { returnPercentage: 12 },
        },
      })), meta: {} });
    }
    if (path.startsWith('/signals/')) {
      if (path.includes('leaders-book')) {
        return ok({
          calculationAt: '2026-12-16T11:00:00.000Z', coverage: {}, parameters: {},
          portfolios: [{ traderId: 608, rank: 1, medianReturnPercent: 14.71, evaluatedCount: 5, positions: [{ positionId: 1, assetId: 822, direction: 'long', openReturnPercent: 56.46, openedAt: '2026-12-01T00:00:00.000Z' }] }],
          confluence: [{ assetId: 822, direction: 'long', traderCount: 3, netCount: 3 }],
        });
      }
      if (path.includes('specialist')) {
        return ok({ calculationAt: '2026-12-16T11:00:00.000Z', results: [{ assetId: 822, direction: 'long', traderCount: 2, specialists: [{ traderId: 608, evaluatedCount: 30, winRatePercent: 76.67 }] }] });
      }
      return ok({ calculationAt: '2026-12-16T11:00:00.000Z', results: [{ assetId: 822, direction: 'long', traderCount: 8, net: 8, netCount: 8, delta: 2, openReturnPercent: 10, movementPercent: 3, smart: { direction: 'long', netPercent: 2 }, crowd: { direction: 'long', netPercent: 1 }, gap: 1 }] });
    }
    if (path === '/assets') return ok({ results: [ASSET], meta: {} });
    if (path === '/assets/stats') {
      return ok({ results: [{ assetId: 822, summary: { marketPositioning: { longCount: 10, shortCount: 2, longPercentage: 83, shortPercentage: 17 }, topTraderIds: { long: [608, 424242], short: [71] } } }] });
    }
    if (path === '/theses' || path === '/assets/822/theses') {
      return ok({ theses: [{
        id: 7237, assetId: 822, side: 'long', title: 'NVIDIA re-rates', statement: 'Earnings keep beating.',
        category: 'Valuation', horizon: 'structural', status: 'active', importance: 350, backerCount: 37,
        mustBeTrue: 'Growth continues', wrongIf: 'Guidance flattens',
        latestSupport: [{ traderId: 608, at: '2026-12-15T00:00:00.000Z' }, { traderId: 2246, at: '2026-12-14T00:00:00.000Z' }, { traderId: 424242, at: '2026-12-13T00:00:00.000Z' }],
      }] });
    }
    if (path === '/feed') {
      const runner = TRADERS[4];
      return ok({ results: [{
        id: 'feed-1', writtenAt: '2026-12-16T11:28:11.000Z',
        source: { platform: 'TELEGRAM', url: 'https://t.me/RunnerXBT_Insights/5855', text: 'added more to NVDA long', identity: runner.source },
        trader: { id: 43, name: 'RunnerXBT', slug: 'runnerxbt', avatarUrl: runner.avatarUrl },
        events: [{ id: 1, type: 'increase', direction: 'long', traderId: 43, assetId: 822, asset: ASSET }],
        views: [{ id: 2, direction: 'long', traderId: 43, assetId: 822, asset: ASSET }],
      }], meta: {} });
    }
    if (path === '/events') {
      return ok({ results: [{ id: 1, type: 'increase', direction: 'long', traderId: 43, assetId: 822, messageId: 'feed-1', timeOfEvent: '2026-12-16T11:28:11.000Z', price: 180, quoteSymbol: 'USD' }], meta: {} });
    }
    if (path === '/messages') {
      const runner = TRADERS[4];
      return ok({ results: [{ id: 'feed-1', traderId: 43, source: { platform: 'TELEGRAM', identity: runner.source, preview: { platform: 'TELEGRAM', writtenAt: '2026-12-16T11:28:11.000Z', url: 'https://t.me/RunnerXBT_Insights/5855', text: 'added more to NVDA long' } } }], meta: {} });
    }
    return ok({ results: [], meta: {} });
  };
  const { createAppServer } = await import('../src/server.js');
  server = createAppServer();
  await new Promise((resolve) => server.listen(0, resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  server.close();
  globalThis.fetch = previousFetch;
  if (previousKey === undefined) delete process.env.CENTAUR_API_KEY;
  else process.env.CENTAUR_API_KEY = previousKey;
  const { resetResilienceState } = await import('../src/centaur.js');
  resetResilienceState({ clearCache: true });
});

const get = async (path) => {
  const res = await previousFetch(`${base}${path}`);
  return { status: res.status, body: await res.json() };
};
const assertLiveOnly = (payload) => {
  const text = JSON.stringify(payload);
  for (const sample of SAMPLE_TRADERS) {
    assert.ok(!text.includes(sample.name), `sample trader ${sample.name} leaked into live payload`);
    if (sample.source.handle) assert.ok(!text.includes(sample.source.handle), `sample handle ${sample.source.handle} leaked`);
  }
  assert.doesNotMatch(text, /"name":"Trader \d+"/, 'placeholder trader name in live payload');
};

test('evidence strength caps thin samples below proven records', () => {
  const thin = evidenceStrength(assessTrader(STATS.get(999)), TRADERS[2], 3);
  const proven = evidenceStrength(assessTrader(STATS.get(608)), TRADERS[0], 1);
  assert.ok(thin.score <= 35);
  assert.ok(proven.score > thin.score);
});

test('live discover seeds rankings, rich details, filters and pagination', async () => {
  const { body } = await get('/api/discover');
  assert.equal(body.data.mode, 'live');
  assert.equal(body.data.seed, 'rankings');
  assert.equal(body.data.traders[0].trader.name, 'Rank One');
  assert.equal(body.data.traders[0].trader.handle, 'rankone');
  assert.equal(body.data.traders[0].trader.displayName, 'Rank One Official');
  assert.match(body.data.traders[0].trader.avatarUrl, /^https:/);
  assert.equal(body.data.traders[0].rank, 1);
  assert.ok(body.data.traders[0].evidenceScore > body.data.traders.at(-1).evidenceScore);
  assertLiveOnly(body.data);
  const filtered = await get('/api/discover?platform=TELEGRAM&minSample=20&page=1&pageSize=1');
  assert.equal(filtered.body.data.total, 1);
  assert.equal(filtered.body.data.traders[0].trader.name, 'A');
  const bad = await get('/api/discover?page=abc');
  assert.equal(bad.status, 400);
});

test('live overview infuses ranked traders, activity and leaders portfolios', async () => {
  const { body } = await get('/api/overview');
  assert.equal(body.data.mode, 'live');
  assert.equal(body.data.topTraders[0].trader.name, 'Rank One');
  assert.equal(body.data.topTraders[0].recentCall.asset.ticker, 'NVDA');
  assert.equal(body.data.recentTraderActivity[0].trader.name, 'RunnerXBT');
  assert.equal(body.data.recentTraderActivity[0].trader.handle, 'RunnerXBT_Insights');
  assert.equal(body.data.leadersPortfolios[0].trader.name, 'Rank One');
  assert.equal(body.data.leadersPortfolios[0].positions[0].asset.ticker, 'NVDA');
  assert.equal(body.data.examples.strongTrader.handle, 'rankone');
  assert.ok(body.data.summary.provenTraders >= 1);
  assertLiveOnly(body.data);
});

test('live asset, theses and evidence carry named traders only', async () => {
  const asset = await get('/api/asset?q=NVDA');
  assert.equal(asset.body.data.topTraders.long.length, 1, 'unresolved trader omitted');
  assert.equal(asset.body.data.topTraders.long[0].trader.name, 'Rank One');
  assert.equal(asset.body.data.specialists[0].trader.trader.name, 'Rank One');
  assertLiveOnly(asset.body.data);
  const theses = await get('/api/theses');
  assert.deepEqual(theses.body.data.theses[0].backers.map((b) => b.trader.name), ['Rank One', '3X Long Labubu']);
  assert.equal(theses.body.data.theses[0].backers[1].trader.audienceCount, 77850);
  assertLiveOnly(theses.body.data);
  const evidence = await get('/api/evidence-explorer');
  assert.equal(evidence.body.data.feed[0].trader.name, 'RunnerXBT');
  assert.equal(evidence.body.data.messages[0].trader.handle, 'RunnerXBT_Insights');
  assertLiveOnly(evidence.body.data);
});

test('live trader profile is rich and complete', async () => {
  const { body } = await get('/api/trader?q=rankone');
  const layer = body.data.traderLayer;
  assert.equal(layer.trader.name, 'Rank One');
  assert.equal(layer.trader.displayName, 'Rank One Official');
  assert.equal(layer.ranking.rank, 1);
  assert.equal(layer.recentPositions[0].asset.ticker, 'NVDA');
  assert.equal(layer.thesesBacked[0].title, 'NVIDIA re-rates');
  assert.ok(layer.evidenceFeed.length >= 1);
  assertLiveOnly(body.data);
});
