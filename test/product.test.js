import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  PRODUCT_RULES,
  identityAttribution,
  traderDna,
  crowdShiftCategories,
  evidenceConflicts,
  buildIntelligenceGraph,
  thesisDevelopment,
} from '../src/product.js';

const DAY = 86_400_000;
const isoDaysAgo = (days, from = Date.parse('2026-12-16T00:00:00Z')) =>
  new Date(from - days * DAY).toISOString();

test('identity attribution never assumes ownership or linked accounts', () => {
  const unknown = identityAttribution({
    id: 101, name: 'North Peak Desk', slug: 'north-peak-desk',
    platform: 'X', handle: 'northpeakdesk', audienceCount: 184000,
  });
  assert.equal(unknown.centaurId, 101);
  assert.equal(unknown.sourcePlatform, 'X');
  assert.equal(unknown.verifiedOwnership, null);
  assert.match(unknown.verifiedOwnershipLabel, /unknown/);
  assert.equal(unknown.linkedAccounts, null);
  assert.match(unknown.linkedAccountsLabel, /never assumed/);

  const stated = identityAttribution({
    centaurId: 7, verifiedOwnership: true,
    linkedAccounts: [{ platform: 'TELEGRAM', handle: 'desk' }],
  });
  assert.equal(stated.verifiedOwnership, true);
  assert.equal(stated.linkedAccounts.length, 1);

  const denied = identityAttribution({ verified: false });
  assert.equal(denied.verifiedOwnership, false);
});

test('trader DNA calculates from records and names its basis', () => {
  const dna = traderDna({
    sampleSize: 84,
    assetFocus: [
      { assetTicker: 'NVDA', assetName: 'NVIDIA', positionsCount: 44, sharePercentage: 50 },
      { assetTicker: 'XAU', assetName: 'Gold', positionsCount: 22, sharePercentage: 25 },
      { assetTicker: 'BTC', assetName: 'Bitcoin', positionsCount: 22, sharePercentage: 25 },
    ],
    directionBias: { label: 'long', longCount: 58, shortCount: 30, longPercentage: 65.9, shortPercentage: 34.1 },
    windows: [
      { window: '1D', winRatePercentage: 58, medianReturnPercentage: 0.8 },
      { window: '7D', winRatePercentage: 61, medianReturnPercentage: 2.6 },
      { window: '30D', winRatePercentage: 64, medianReturnPercentage: 6.2 },
    ],
    positions: [
      { assetTicker: 'NVDA', direction: 'long', openAt: isoDaysAgo(90), closeAt: isoDaysAgo(60) },
      { assetTicker: 'XAU', direction: 'long', openAt: isoDaysAgo(60), closeAt: isoDaysAgo(45) },
      { assetTicker: 'BTC', direction: 'short', openAt: isoDaysAgo(30), closeAt: isoDaysAgo(20) },
      { assetTicker: 'NVDA', direction: 'long', openAt: isoDaysAgo(5), closeAt: null },
    ],
  });
  assert.equal(dna.preferredAssets[0].ticker, 'NVDA');
  assert.match(dna.preferredBasis, /asset focus/);
  assert.equal(dna.direction.label, 'Long leaning');
  assert.equal(dna.concentration.label, 'Concentrated');
  assert.equal(dna.concentration.topSharePercentage, 50);
  assert.match(dna.concentration.note, /no position sizes/);
  assert.equal(dna.consistency.label, 'Stable across windows');
  assert.equal(dna.frequency.retrievedPositions, 4);
  assert.ok(dna.frequency.per30Days > 0);
  assert.equal(dna.duration.closedPositions, 3);
  assert.equal(dna.duration.medianDays, 15);
  assert.equal(dna.basis.scoredSampleSize, 84);
  assert.deepEqual(dna.insufficient, []);
});

test('trader DNA reads insufficient instead of inventing thin data', () => {
  const dna = traderDna({
    positions: [{ assetTicker: 'SOL', direction: 'long', openAt: isoDaysAgo(2) }],
    windows: [{ window: '30D', winRatePercentage: 83, medianReturnPercentage: 12 }],
  });
  assert.equal(dna.frequency, null);
  assert.equal(dna.duration, null);
  assert.equal(dna.concentration, null);
  assert.equal(dna.consistency, null);
  assert.ok(dna.insufficient.length >= 4);
  assert.ok(dna.insufficient.some((line) => line.includes('Holding duration')));
  // Direction still calculates from the one directed position, basis stated.
  assert.equal(dna.direction.longPercentage, 100);
  assert.match(dna.direction.basis, /retrieved positions/);

  const empty = traderDna({});
  assert.deepEqual(empty.preferredAssets, []);
  assert.equal(empty.direction, null);
  assert.ok(empty.insufficient.length >= 5);

  // Partial focus shares keep a residual bucket: one stated 50
  // percent row is HHI 0.5, never a renormalised 1.
  const partial = traderDna({
    assetFocus: [{ assetTicker: 'NVDA', positionsCount: 44, sharePercentage: 50 }],
  });
  assert.equal(partial.concentration.hhi, 0.5);
  assert.equal(partial.concentration.assetCount, 2);
  assert.match(partial.concentration.basis, /residual/);
});

test('CrowdShift categories follow the documented thresholds with reasons', () => {
  const row = (ticker, extra) => ({ asset: { ticker, name: ticker }, ...extra });
  const result = crowdShiftCategories({
    crowded: [
      row('BTC', { direction: 'long', net: 21, openReturnPercent: 18.4, verdict: 'FADE', score: -38 }),
      row('SOL', { direction: 'long', net: 9, openReturnPercent: 6.2, verdict: 'NO EDGE', score: 4 }),
    ],
    disagreement: [
      row('BTC', { smartDirection: 'short', crowdDirection: 'long', gap: 58.2 }),
      row('ETH', { smartDirection: 'short', crowdDirection: 'short', gap: 4 }),
    ],
    trending: [
      row('NVDA', { direction: 'long', net: 13, delta: 8 }),
      row('ETH', { direction: 'short', net: -12, delta: -4 }),
      row('SOL', { direction: 'long', net: 9, delta: 1 }),
    ],
    specialists: [row('NVDA', { direction: 'long', specialistCount: 5 })],
    leaders: [row('XAU', { direction: 'long', net: 4, leaderNet: 4 })],
    early: [row('HYPE', { direction: 'long', movementPercent: 16.8, traderCount: 3 })],
  });
  const tickers = (key) => result.categories[key].map((e) => e.ticker);
  assert.deepEqual(tickers('strongBullish').sort(), ['BTC', 'NVDA']);
  assert.deepEqual(tickers('strongBearish'), ['ETH']);
  assert.deepEqual(tickers('disagreements'), ['BTC']);
  assert.deepEqual(tickers('crowded').sort(), ['BTC', 'SOL']);
  assert.deepEqual(tickers('potentialFades'), ['BTC']);
  assert.deepEqual(tickers('significantChanges').sort(), ['ETH', 'HYPE', 'NVDA']);
  const btcFade = result.categories.potentialFades[0];
  assert.ok(btcFade.reasons.length >= 3);
  assert.ok(btcFade.views.includes('crowded'));
  assert.match(result.methodology, /not recommendations/);
  assert.equal(result.counts.crowded, 2);

  const empty = crowdShiftCategories({});
  assert.equal(empty.counts.strongBullish, 0);
  assert.ok(empty.insufficient.some((line) => line.includes('No positioning rows')));
});

test('conflict detector flags positioning against narrative with records shown', () => {
  const result = evidenceConflicts({
    now: '2026-12-16T00:00:00Z',
    positioning: { label: 'long', longCount: 61, shortCount: 19, longPercentage: 76.3, shortPercentage: 23.8 },
    crowdDirection: 'long',
    theses: [
      { id: 801, side: 'long', title: 'ETF inflows', importance: 48, backerCount: 9, lastSupportAt: isoDaysAgo(2) },
      { id: 802, side: 'short', title: 'Crowded longs', importance: 55.1, backerCount: 7, lastSupportAt: isoDaysAgo(1) },
      { id: 803, side: 'short', title: 'Funding hot', importance: 31.4, backerCount: 5, lastSupportAt: isoDaysAgo(3) },
    ],
    smartMoney: {
      gap: 58.2,
      smart: { direction: 'short', longs: 3, shorts: 14, net: -11 },
      crowd: { direction: 'long', longs: 61, shorts: 19, net: 42 },
    },
    specialists: { direction: 'short', traderCount: 4 },
  });
  const kinds = result.conflicts.map((c) => c.kind);
  assert.ok(kinds.includes('positioning_vs_narrative'));
  assert.ok(kinds.includes('smart_vs_crowd'));
  assert.ok(kinds.includes('specialists_vs_crowd'));
  assert.ok(kinds.includes('conflicting_theses'));
  const first = result.conflicts.find((c) => c.kind === 'positioning_vs_narrative');
  assert.ok(first.records.some((line) => line.includes('61 long')));
  assert.ok(first.records.some((line) => line.includes('Crowded longs')));
  assert.equal(result.oneSided, true);
  assert.ok(result.narrativeShare.short > 50);
  // Backer reduction cannot be shown without history.
  assert.ok(result.insufficient.some((line) => line.includes('Backers reducing')));
  assert.match(result.methodology, /not recommendations/);
});

test('conflict detector shows backer reduction only with recorded history', () => {
  const result = evidenceConflicts({
    positioning: { longCount: 30, shortCount: 29, longPercentage: 50.8, shortPercentage: 49.2 },
    theses: [
      { id: 1, side: 'long', title: 'Floor holds', importance: 50, backerCount: 6, previousBackerCount: 9 },
      { id: 2, side: 'long', title: 'Bid returns', importance: 20, backerCount: 4, backerDelta: 2 },
    ],
  });
  const reducing = result.conflicts.filter((c) => c.kind === 'backers_reducing');
  assert.equal(reducing.length, 1);
  assert.match(reducing[0].records[0], /−3/);
  assert.ok(!result.insufficient.some((line) => line.includes('Backers reducing')));
});

test('conflict detector stays honest when records are missing', () => {
  const result = evidenceConflicts({});
  assert.deepEqual(result.conflicts, []);
  assert.ok(result.insufficient.length >= 4);
  assert.equal(result.narrativeShare, null);
});

test('intelligence graph edges only where records evidence them', () => {
  const graph = buildIntelligenceGraph({
    asset: { ticker: 'BTC', name: 'Bitcoin' },
    topTraders: {
      long: [{ id: 104, name: 'Basis Point', slug: 'basis-point', handle: 'basispoint' }],
      short: [{ id: 103, name: 'Mara Voss', slug: 'mara-voss' }],
    },
    specialists: [{ trader: { id: 103, name: 'Mara Voss', slug: 'mara-voss' }, evaluatedCount: 20, winRatePercent: 72 }],
    theses: [
      {
        id: 802, side: 'short', title: 'Crowded longs', importance: 55.1, backerCount: 7,
        assetTicker: 'BTC', backers: [{ id: 103, name: 'Mara Voss', slug: 'mara-voss' }],
      },
      { id: 811, side: 'long', title: 'Other asset thesis', importance: 68.9, backerCount: 14, assetTicker: 'NVDA', backers: [] },
    ],
    evidence: {
      feed: [{
        id: 'm1', platform: 'X', writtenAt: '2026-12-16T00:00:00Z', text: 'Short BTC into the weekend.',
        trader: { id: 103, name: 'Mara Voss', slug: 'mara-voss' },
        events: [{ asset: { symbol: 'BTC' } }],
      }],
      events: [
        {
          id: 9, type: 'open', direction: 'long', timeOfEvent: '2026-12-15T00:00:00Z',
          trader: { id: 999, name: 'Unscoped Trader' }, asset: { ticker: 'ETH' },
        },
        {
          // Same source record as feed group m1: must not double count.
          id: 10, type: 'open', direction: 'short', messageId: 'm1',
          timeOfEvent: '2026-12-16T00:00:00Z',
          trader: { id: 103, name: 'Mara Voss' }, asset: { ticker: 'BTC' },
        },
      ],
    },
  });
  const labels = graph.nodes.map((n) => n.label);
  assert.ok(labels.includes('BTC'));
  assert.ok(labels.includes('Mara Voss'));
  assert.ok(!labels.includes('Other asset thesis'));
  assert.ok(!labels.includes('Unscoped Trader'));
  const relations = graph.edges.map((e) => `${e.from} ${e.relation} ${e.to}`);
  assert.ok(relations.includes('trader:103 positioned short asset:BTC'));
  assert.ok(relations.includes('trader:103 specialist on asset:BTC'));
  assert.ok(relations.includes('trader:103 backs thesis:802'));
  assert.ok(relations.includes('thesis:802 argues about asset:BTC'));
  assert.ok(relations.includes('trader:103 authored evidence:trading_event:feed:m1:event:0'));
  // No invented trader to trader or thesis to evidence edges.
  assert.ok(graph.edges.every((e) => !e.from.startsWith('thesis:') || e.to.startsWith('asset:')));
  assert.equal(graph.counts.traders, 2);
  assert.equal(graph.counts.evidence, 1);

  const bare = buildIntelligenceGraph({ asset: { ticker: 'ZZZ' } });
  assert.equal(bare.nodes.length, 1);
  assert.ok(bare.insufficient.length >= 1);
});

test('thesis development monitor reports recency and refuses trend invention', () => {
  const now = '2026-12-16T00:00:00Z';
  const fresh = thesisDevelopment({
    thesis: {
      status: 'active', horizon: 'swing',
      firstVoicedAt: isoDaysAgo(40), lastSupportAt: isoDaysAgo(2),
      backerCount: 9, supportCounts: { voices: 18, tradeEvents: 9, tradeViews: 27 },
    },
    backers: {
      total: 9, returned: 3,
      items: [
        { traderId: 1, weight: 6, lastSupportAt: isoDaysAgo(2) },
        { traderId: 2, weight: 2, lastSupportAt: isoDaysAgo(5) },
        { traderId: 3, weight: 2, lastSupportAt: isoDaysAgo(9) },
      ],
    },
    links: { total: 4, items: [{ kind: 'trade_event', supportAt: isoDaysAgo(1) }] },
  }, now);
  assert.equal(fresh.ageDays, 40);
  assert.equal(fresh.recency, 'fresh');
  assert.equal(fresh.backerConcentration.topBackerSharePercent, 60);
  assert.equal(fresh.backerConcentration.label, 'Concentrated in one backer');
  assert.equal(fresh.supportMix.voices, 18);
  assert.ok(fresh.insufficient.some((line) => line.includes('no history')));

  const stale = thesisDevelopment({
    thesis: { status: 'active', firstVoicedAt: isoDaysAgo(90), lastSupportAt: isoDaysAgo(45) },
    backers: { total: 2, returned: 1, items: [{ traderId: 1, weight: 3, lastSupportAt: isoDaysAgo(45) }] },
    links: { total: 0, items: [] },
  }, now);
  assert.equal(stale.recency, 'stale');
  assert.equal(stale.backerConcentration, null);
  assert.equal(stale.supportMix, null);

  const unknown = thesisDevelopment({ thesis: {} }, now);
  assert.equal(unknown.recency, 'unknown');
  assert.equal(unknown.ageDays, null);
});

test('product rules are exported for methodology display', () => {
  assert.ok(PRODUCT_RULES.crowd.strongNetMagnitude > 0);
  assert.ok(PRODUCT_RULES.conflict.oneSidedPositioningPercent >= 50);
  assert.ok(PRODUCT_RULES.graph.maxTraders > 0);
});
