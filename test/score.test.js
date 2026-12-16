import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scoreVerdict, crowdDirectionOf, signedByDirection, WEIGHTS } from '../src/score.js';
import { sampleSignals, SAMPLE_THESES, SAMPLE_STATS } from '../src/sample.js';

test('weights sum to 100', () => {
  assert.equal(Object.values(WEIGHTS).reduce((a, b) => a + b, 0), 100);
});

test('signedByDirection derives sign from direction, not magnitude sign', () => {
  assert.equal(signedByDirection('long', -12), 12);
  assert.equal(signedByDirection('short', 12), -12);
  assert.equal(signedByDirection('both', 12), null);
  assert.equal(signedByDirection('long', null), null);
});

test('crowded long with smart money short is a FADE', () => {
  const s = sampleSignals();
  const v = scoreVerdict({
    assetStats: SAMPLE_STATS[1],
    smartMoney: s.smartMoney.results.find((r) => r.assetId === 1),
    crowdFade: s.crowdFade.results.find((r) => r.assetId === 1),
    specialists: s.specialists.results.find((r) => r.assetId === 1),
    leaders: s.leadersBook.confluence.find((r) => r.assetId === 1),
    trending: s.trending.results.find((r) => r.assetId === 1),
    theses: SAMPLE_THESES[1],
  });
  assert.equal(v.crowdDirection, 'long');
  assert.equal(v.verdict, 'FADE');
  assert.equal(v.actionDirection, 'short');
  assert.ok(v.score <= -25, `score ${v.score}`);
  assert.equal(v.coverage, 6);
});

test('smart money and specialists aligned, not crowded, is a FOLLOW', () => {
  const s = sampleSignals();
  const v = scoreVerdict({
    assetStats: SAMPLE_STATS[4],
    smartMoney: s.smartMoney.results.find((r) => r.assetId === 4),
    crowdFade: s.crowdFade.results.find((r) => r.assetId === 4) || null,
    specialists: s.specialists.results.find((r) => r.assetId === 4),
    leaders: s.leadersBook.confluence.find((r) => r.assetId === 4),
    trending: s.trending.results.find((r) => r.assetId === 4),
    theses: SAMPLE_THESES[4],
  });
  assert.equal(v.verdict, 'FOLLOW');
  assert.equal(v.actionDirection, 'long');
  assert.ok(v.score >= 25, `score ${v.score}`);
});

test('mixed weak signals are NO EDGE', () => {
  const s = sampleSignals();
  const v = scoreVerdict({
    assetStats: SAMPLE_STATS[3],
    smartMoney: s.smartMoney.results.find((r) => r.assetId === 3),
    crowdFade: s.crowdFade.results.find((r) => r.assetId === 3),
    trending: s.trending.results.find((r) => r.assetId === 3),
    theses: SAMPLE_THESES[3],
  });
  assert.equal(v.verdict, 'NO EDGE');
  assert.equal(v.actionDirection, null);
});

test('thin data can never produce a strong verdict', () => {
  const v = scoreVerdict({
    specialists: { direction: 'long', traderCount: 9, specialists: [{ traderId: 1, winRatePercent: 90 }] },
  });
  assert.equal(v.verdict, 'NO EDGE');
  assert.match(v.reason, /insufficient/);
});

test('no data at all is NO EDGE with honest reason', () => {
  const v = scoreVerdict({});
  assert.equal(v.verdict, 'NO EDGE');
  assert.equal(v.coverage, 0);
  assert.equal(v.crowdDirection, null);
});

test('score is clamped and crowding component never positive', () => {
  const v = scoreVerdict({
    assetStats: { summary: { marketPositioning: { label: 'long', longCount: 90, shortCount: 10 } } },
    crowdFade: { direction: 'long', net: 500, traderCount: 500, openReturnPercent: 300, fadeDirection: 'short' },
    smartMoney: { gap: 90, smart: { direction: 'short', netPercent: 95 }, crowd: { direction: 'long', netPercent: 90 } },
  });
  assert.ok(v.score >= -100 && v.score <= 100);
  assert.ok(v.components.find((c) => c.key === 'crowding').value <= 0);
  assert.equal(v.verdict, 'FADE');
});

test('crowd direction prefers asset stats, then crowd fade', () => {
  assert.equal(crowdDirectionOf({ crowdFade: { direction: 'short' } }), 'short');
  assert.equal(crowdDirectionOf({
    assetStats: { summary: { marketPositioning: { label: 'long', longCount: 5, shortCount: 9 } } },
    crowdFade: { direction: 'short' },
  }), 'long');
});
