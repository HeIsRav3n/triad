import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

import {
  traderAlternatives, positioningAlternatives, thesisTrend, crowdingChange,
} from '../src/alternatives.js';
import {
  emptyState, addItem, createAlertRule, saveResearch,
  exportWorkspace, exportAlertRules, importWorkspace,
} from '../public/store.js';

delete process.env.CENTAUR_API_KEY;
const { createAppServer } = await import('../src/server.js');
const { createSnapshotCollector } = await import('../src/snapshots.js');

const assessment = {
  sampleSize: 40,
  confidence: 0.67,
  windows: [
    { window: '1D', winRatePercentage: 60, medianReturnPercentage: 1.2, averageReturnPercentage: 2.0 },
    { window: '7D', winRatePercentage: 55, medianReturnPercentage: 0.8, averageReturnPercentage: 1.4 },
    { window: '30D', winRatePercentage: 65, medianReturnPercentage: 2.5, averageReturnPercentage: 6.5 },
  ],
};

test('trader alternatives are calculated, labelled and never borrow unavailable names', () => {
  const alt = traderAlternatives({
    assessment,
    positions: [
      { return30d: 30, openedAt: '2026-12-14T00:00:00Z' },
      { return30d: -10, openedAt: '2026-11-20T00:00:00Z' },
      { return30d: 5, openedAt: '2026-10-01T00:00:00Z' },
      { return30d: null, openedAt: '2026-12-15T00:00:00Z' },
    ],
    assetFocus: [
      { assetTicker: 'BTC', sharePercentage: 55, positionsCount: 22 },
      { assetTicker: 'ETH', sharePercentage: 20, positionsCount: 8 },
    ],
    now: new Date('2026-12-16T00:00:00Z'),
  });
  assert.equal(alt.layer, 'calculated');
  assert.match(alt.disclaimer, /not profit factor, drawdown, holding period or total return/);
  const byKey = Object.fromEntries(alt.metrics.map((m) => [m.key, m]));
  assert.equal(byKey.winRateStability.value, 90);
  assert.ok(byKey.consistencyScore.value > 80);
  assert.equal(byKey.returnSpread.value, 40);
  assert.equal(byKey.returnSpread.best, 30);
  assert.equal(byKey.returnSpread.worst, -10);
  assert.equal(byKey.averageMedianGap.value, 4);
  assert.equal(byKey.sampleConfidence.value, 67);
  assert.match(byKey.assetSpecialisation.display, /Strong specialisation: 55 percent in BTC/);
  assert.match(byKey.activityRecency.display, /Fresh: latest retrieved position opened 1 day ago, 3 opened in the last 30 days/);
  for (const metric of alt.metrics) {
    assert.ok(metric.basis, metric.key);
    assert.ok(metric.sample, metric.key);
    assert.doesNotMatch(metric.label, /profit factor|drawdown|holding period|total return/i);
  }
});

test('trader alternatives stay honest on thin data', () => {
  const alt = traderAlternatives({ assessment: { sampleSize: 0, confidence: 0, windows: [] } });
  const byKey = Object.fromEntries(alt.metrics.map((m) => [m.key, m]));
  assert.equal(byKey.consistencyScore.value, null);
  assert.equal(byKey.returnSpread.value, null);
  assert.equal(byKey.assetSpecialisation.value, null);
  assert.equal(byKey.activityRecency.value, null);
});

test('positioning alternatives name denominators and never claim capital', () => {
  const alt = positioningAlternatives({
    crowded: [
      { asset: { ticker: 'BTC' }, net: 21, traderCount: 26 },
      { asset: { ticker: 'ETH' }, net: -9, traderCount: 15 },
      { asset: { ticker: 'SOL' }, net: 6, traderCount: 10 },
      { asset: { ticker: 'NVDA' }, net: 4, traderCount: 8 },
    ],
    disagreement: [{ gap: 58.3 }, { gap: 24.2 }],
    specialists: [{ specialistCount: 5 }, { specialistCount: 3 }],
    leaders: [{ leaderNet: 5 }, { leaderNet: -3 }],
  });
  assert.match(alt.disclaimer, /not capital/);
  const byKey = Object.fromEntries(alt.metrics.map((m) => [m.key, m]));
  assert.equal(byKey.crowdingIntensity.value, 80.8);
  assert.match(byKey.crowdingIntensity.basis, /Denominator is returned traders/);
  assert.equal(byKey.concentrationTop3.value, 90);
  assert.equal(byKey.smartCrowdGap.value, 41.3);
  assert.equal(byKey.specialistDepth.value, 5);
  assert.equal(byKey.leaderConfluence.value, 5);
});

const bundle = (capturedAt, theses, crowdRows) => ({
  mode: 'live',
  capturedAt,
  theses,
  views: { crowdFade: { results: crowdRows } },
  assets: [{ id: 1, ticker: 'BTC', name: 'Bitcoin', slug: 'bitcoin' }],
});

test('thesis trend and crowding change come from captured bundles only', () => {
  const bundles = [
    bundle('2026-12-16T07:00:00Z',
      [{ id: 7, title: 'BTC bid', side: 'long', backerCount: 10, importance: 5 },
       { id: 8, title: 'BTC fade', side: 'short', backerCount: 4, importance: 3 }],
      [{ assetId: 1, direction: 'long', net: 10 }]),
    bundle('2026-12-16T12:00:00Z',
      [{ id: 7, title: 'BTC bid', side: 'long', backerCount: 16, importance: 6.5 },
       { id: 9, title: 'ETH bid', side: 'long', backerCount: 2, importance: 2 }],
      [{ assetId: 1, direction: 'long', net: 18 }, { assetId: 2, direction: 'short', net: -6 }]),
  ];
  const trend = thesisTrend(bundles, { thesisId: 7 });
  assert.equal(trend.sufficient, true);
  assert.equal(trend.since, '2026-12-16T07:00:00Z');
  assert.equal(trend.aggregate.backerChange, 4);
  assert.equal(trend.aggregate.directionBalanceChange, 100);
  assert.equal(trend.thesis.appearances, 2);
  assert.equal(trend.thesis.backerChange, 6);
  assert.equal(trend.movers[0].id, 7);

  const crowd = crowdingChange(bundles);
  assert.equal(crowd.sufficient, true);
  assert.equal(crowd.changes.totalAbsNetChange, 14);
  assert.equal(crowd.movers[0].ticker, 'BTC');
  assert.equal(crowd.movers[0].netChange, 8);

  const thin = thesisTrend(bundles.slice(0, 1));
  assert.equal(thin.sufficient, false);
  assert.match(thin.note, /at least two captured bundles/);
});

test('workspace export and import round trip with validation', () => {
  let state = emptyState();
  state = addItem(state, 'main', { kind: 'asset', key: 'bitcoin', slug: 'bitcoin', ticker: 'BTC', label: 'Bitcoin (BTC)' });
  state = createAlertRule(state, { assetTicker: 'BTC', threshold: 20 });
  state = saveResearch(state, { kind: 'note', title: 'BTC check', body: 'Crowded long.' });
  state.settings.browserNotifications = true;

  const exported = exportWorkspace(state, { theme: 'light', motion: 'off', howHidden: true });
  assert.equal(exported.kind, 'triad-workspace');
  assert.equal(exported.counts.watchedItems, 1);
  assert.equal(exported.counts.alertRules, 1);

  const imported = importWorkspace(JSON.parse(JSON.stringify(exported)));
  assert.equal(imported.state.watchlists[0].items[0].slug, 'bitcoin');
  assert.equal(imported.state.alertRules[0].assetTicker, 'BTC');
  assert.equal(imported.state.savedResearch[0].title, 'BTC check');
  assert.equal(imported.state.settings.browserNotifications, true);
  assert.deepEqual(imported.preferences, { theme: 'light', motion: 'off', howHidden: true });

  const rules = exportAlertRules(state);
  assert.equal(rules.kind, 'triad-alert-rules');
  assert.equal(rules.alertRules.length, 1);

  assert.equal(importWorkspace(null), null);
  assert.equal(importWorkspace({ hello: 'world' }), null);
  assert.equal(importWorkspace({ kind: 'other', version: 1, state: {} }), null);
  assert.equal(importWorkspace({ kind: 'triad-workspace', version: 99, state: {} }), null);
  const hostile = importWorkspace({
    kind: 'triad-workspace', version: 1,
    state: {
      watchlists: [{ id: 'x', name: 'X', items: [{ kind: 'asset', key: 'bitcoin', label: 'BTC', avatarUrl: 'javascript:alert(1)', socialProfiles: [{ platform: 'X', profileUrl: 'javascript:alert(1)' }] }] }],
      savedResearch: [{ title: 'T', body: 'B', href: 'https://evil.example' }],
    },
    preferences: { theme: 'neon', motion: 'spin' },
  });
  assert.equal(hostile.state.watchlists[0].items[0].avatarUrl, null);
  assert.equal(hostile.state.watchlists[0].items[0].socialProfiles.length, 0);
  assert.equal(hostile.state.savedResearch[0].href, '#/saved');
  assert.deepEqual(hostile.preferences, { theme: null, motion: null, howHidden: null });
});

test('history trends endpoint serves captured trend and refuses mixed modes', async () => {
  const bundles = [
    bundle('2026-12-16T07:00:00Z', [{ id: 7, title: 'BTC bid', side: 'long', backerCount: 10 }], [{ assetId: 1, direction: 'long', net: 10 }]),
    bundle('2026-12-16T12:00:00Z', [{ id: 7, title: 'BTC bid', side: 'long', backerCount: 16 }], [{ assetId: 1, direction: 'long', net: 18 }]),
  ].map((b) => ({ ...b, mode: 'sample', demo: true }));
  const collector = createSnapshotCollector({
    getSignals: async () => ({}),
    getTopTheses: async () => [],
    getAssetStatsMany: async () => new Map(),
    getAssetsByIds: async () => new Map(),
    modeFn: () => 'sample',
    store: {
      kind: 'memory', durable: false,
      append: async () => ({ storage: 'memory', durable: false }),
      loadAll: async () => ({ bundles, corruptLines: 0 }),
    },
  });
  const scheduler = { status: () => ({ enabled: true, running: false, intervalMs: 900000, liveOnly: true, nextCaptureAt: null }) };
  const server = createAppServer({ snapshotCollector: collector, snapshotScheduler: scheduler });
  await new Promise((resolve) => server.listen(0, resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const body = await (await fetch(`${base}/api/history-trends?thesisId=7`)).json();
    assert.equal(body.data.mode, 'sample');
    assert.equal(body.data.thesisTrend.sufficient, true);
    assert.equal(body.data.thesisTrend.thesis.backerChange, 6);
    assert.equal(body.data.crowdingChange.changes.totalAbsNetChange, 8);
    assert.equal((await fetch(`${base}/api/history-trends?mode=live`)).status, 400);

    const overview = await (await fetch(`${base}/api/overview`)).json();
    assert.equal(overview.data.positioningAlternatives.layer, 'calculated');
    assert.ok(overview.data.positioningAlternatives.metrics.length >= 4);

    const trader = await (await fetch(`${base}/api/trader?q=northpeakdesk`)).json();
    const layer = trader.data.traderLayer || trader.data;
    assert.equal(layer.alternatives.layer, 'calculated');
    assert.ok(layer.alternatives.metrics.some((m) => m.key === 'consistencyScore'));
  } finally {
    server.close();
  }
});

test('alerts and settings UI carry polling, notifications and workspace move', async () => {
  const app = await readFile(new URL('../public/app.js', import.meta.url), 'utf8');
  assert.match(app, /Polling status: checks every/);
  assert.match(app, /Notification\.requestPermission/);
  assert.match(app, /only fire while TRIAD is open/);
  assert.match(app, /Export alert rules/);
  assert.match(app, /Export workspace JSON/);
  assert.match(app, /Import workspace JSON/);
  assert.match(app, /alternativesBlock\(layer\.alternatives\)/);
  assert.match(app, /thesisTrendBlock\(trends\)/);
  assert.match(app, /crowdingChangeBlock\(trends\)/);
});
