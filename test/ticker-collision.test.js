// Ticker collision guard: BB is BlackBerry Limited (stocks,
// equities-bb) and BounceBit (crypto, crypto-bb) at once. A ticker
// is not an identity. Derived defaults carry exact slug/id, bare
// ambiguous ticker input gets disambiguation choices, never a guess.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { pickAssetMatch } from '../src/centaur.js';
import { parseAgentIntent, runGuardianAgent } from '../src/agent.js';

const BLACKBERRY = {
  id: 903, name: 'BlackBerry Limited', symbol: 'BB', slug: 'equities-bb',
  assetClass: 'stocks', resolvedAssetClass: 'stocks',
  instruments: [{ ticker: 'BB', isMain: true }],
};
const BOUNCEBIT = {
  id: 308, name: 'BounceBit', symbol: 'BB', slug: 'crypto-bb',
  assetClass: 'crypto', resolvedAssetClass: 'crypto',
  instruments: [{ ticker: 'BB', isMain: true }],
};
// BounceBit first: first-match resolution would pick the wrong asset.
const BOTH = [BOUNCEBIT, BLACKBERRY];

test('pickAssetMatch: bare BB ambiguous, slug and name exact', () => {
  const bare = pickAssetMatch(BOTH, 'BB');
  assert.equal(bare.asset, null);
  assert.deepEqual(bare.ambiguous.map((a) => a.slug), ['crypto-bb', 'equities-bb']);
  assert.equal(pickAssetMatch(BOTH, 'equities-bb').asset.name, 'BlackBerry Limited');
  assert.equal(pickAssetMatch(BOTH, 'crypto-bb').asset.name, 'BounceBit');
  assert.equal(pickAssetMatch(BOTH, 'BlackBerry Limited').asset.id, 903);
  assert.equal(pickAssetMatch([BLACKBERRY], 'BB').asset.id, 903);
});

test('guardian parses full name and exact slug, refuses bare BB with choices', async () => {
  assert.equal(parseAgentIntent('Check BlackBerry Limited').asset, 'BlackBerry Limited');
  assert.equal(parseAgentIntent('Check equities-bb').asset, 'equities-bb');
  const out = await runGuardianAgent('Check BB', {
    listTraders: async () => [],
    checkAsset: async () => ({
      ambiguousAsset: [
        { id: 903, name: 'BlackBerry Limited', ticker: 'BB', slug: 'equities-bb', assetClass: 'stocks' },
        { id: 308, name: 'BounceBit', ticker: 'BB', slug: 'crypto-bb', assetClass: 'crypto' },
      ],
    }),
  }, { mode: 'live' });
  assert.equal(out.grounded, false);
  assert.match(out.answer, /BlackBerry Limited \(BB, stocks\)/);
  assert.match(out.answer, /BounceBit \(BB, crypto\)/);
  assert.deepEqual(out.actions.map((a) => a.href), ['#/asset/equities-bb', '#/asset/crypto-bb']);
});

// Stubbed live upstream: crowded example is BlackBerry, asset search
// for BB returns BounceBit first.
const trader = {
  id: 608, name: 'Rank One', slug: 'rank-one',
  source: { platform: 'X', handle: 'rankone', displayName: 'Rank One Official', audienceCount: 123456, profileUrl: 'https://x.com/rankone' },
};
const stats = {
  traderId: 608,
  summary: {
    timeBasedPerformances: {
      '1D': { winRatePercentage: 70, medianReturnPercentage: 1, averageReturnPercentage: 2, positionsCount: 30, coverage: { scoredPositionsCount: 30 } },
      '7D': { winRatePercentage: 72, medianReturnPercentage: 2, averageReturnPercentage: 3, positionsCount: 30, coverage: { scoredPositionsCount: 30 } },
      '30D': { winRatePercentage: 76.67, medianReturnPercentage: 3.56, averageReturnPercentage: 7, sharpeRatio: 0.51, positionsCount: 30, coverage: { scoredPositionsCount: 30 } },
    },
    assetFocus: [], directionBias: { label: 'long', longCount: 29, shortCount: 1, longPercentage: 95, shortPercentage: 5 },
  },
};

let server; let base; let previousKey; let previousFetch;
before(async () => {
  previousKey = process.env.CENTAUR_API_KEY;
  previousFetch = globalThis.fetch;
  process.env.CENTAUR_API_KEY = 'test-key-collision';
  const { resetResilienceState } = await import('../src/centaur.js');
  resetResilienceState({ clearCache: true });
  const ok = (data) => ({
    ok: true, status: 200, headers: { get: () => null },
    text: async () => JSON.stringify({ success: true, data }),
    json: async () => ({ success: true, data }),
  });
  globalThis.fetch = async (url, options) => {
    const u = new URL(String(url));
    if (u.hostname !== 'api.centaur.io') return previousFetch(url, options);
    const path = u.pathname.replace('/v2', '');
    const ids = (name) => (u.searchParams.get(name) || '').split(',').map(Number).filter(Boolean);
    if (path === '/traders/rankings') {
      return ok({ results: [{ traderId: 608, rank: 1, metricValue: 76.67, positionCount: 30 }], meta: { totalCandidates: 202 } });
    }
    if (path === '/traders') return ok({ results: [trader], meta: {} });
    if (path === '/traders/stats') return ok({ results: [stats], meta: {} });
    if (path === '/positions') return ok({ results: [], meta: {} });
    if (path.startsWith('/signals/')) {
      if (path.includes('leaders-book')) {
        return ok({ calculationAt: '2026-12-16T11:00:00.000Z', portfolios: [], confluence: [] });
      }
      return ok({
        calculationAt: '2026-12-16T11:00:00.000Z',
        results: [{ assetId: 903, direction: 'long', traderCount: 3, net: 3, netCount: 3, delta: 1, openReturnPercent: 28.52, movementPercent: 5, specialists: [] }],
      });
    }
    if (path === '/assets') {
      const wanted = ids('assetIds');
      if (wanted.length) return ok({ results: BOTH.filter((a) => wanted.includes(a.id)), meta: {} });
      return ok({ results: BOTH, meta: {} });
    }
    if (path === '/assets/stats') {
      return ok({ results: ids('assetIds').map((assetId) => ({ assetId, summary: { marketPositioning: { longCount: 3, shortCount: 0, longPercentage: 100, shortPercentage: 0 }, topTraderIds: { long: [608], short: [] } } })), meta: {} });
    }
    if (path === '/theses' || /^\/assets\/\d+\/theses$/.test(path)) return ok({ theses: [] });
    if (path === '/feed' || path === '/events' || path === '/messages') return ok({ results: [], meta: {} });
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

test('derived intelligence default is BlackBerry, not BounceBit', async () => {
  const ov = await get('/api/overview');
  assert.equal(ov.body.data.examples.asset.name, 'BlackBerry Limited');
  assert.equal(ov.body.data.examples.asset.slug, 'equities-bb');
  assert.equal(ov.body.data.examples.asset.id, 903);
  assert.equal(ov.body.data.examples.asset.assetClass, 'stocks');
  const intel = await get('/api/intelligence');
  assert.equal(intel.status, 200);
  assert.equal(intel.body.data.verdict.asset.name, 'BlackBerry Limited');
  assert.equal(intel.body.data.verdict.asset.slug, 'equities-bb');
  assert.match(intel.body.data.report.title, /BlackBerry Limited \(BB\)/);
});

test('bare BB verdict is 409 with choices, exact slug and name resolve', async () => {
  const bare = await get('/api/verdict?q=BB');
  assert.equal(bare.status, 409);
  assert.equal(bare.body.error.code, 'AMBIGUOUS_ASSET');
  assert.deepEqual(
    bare.body.error.choices.map((a) => `${a.name}|${a.slug}|${a.assetClass}`).sort(),
    ['BlackBerry Limited|equities-bb|stocks', 'BounceBit|crypto-bb|crypto'],
  );
  const slug = await get('/api/verdict?q=equities-bb');
  assert.equal(slug.status, 200);
  assert.equal(slug.body.data.asset.name, 'BlackBerry Limited');
  const name = await get(`/api/asset?q=${encodeURIComponent('BlackBerry Limited')}`);
  assert.equal(name.status, 200);
  assert.equal(name.body.data.asset.id, 903);
  const crypto = await get('/api/verdict?q=crypto-bb');
  assert.equal(crypto.body.data.asset.name, 'BounceBit');
});
