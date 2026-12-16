import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assessTrader, applyTraderLayer, bestWorstCalls } from '../src/trader.js';
import { SAMPLE_TRADER_STATS, SAMPLE_POSITIONS } from '../src/sample.js';

test('proven trader survives the small sample penalty', () => {
  const a = assessTrader(SAMPLE_TRADER_STATS[101]);
  assert.equal(a.label, 'Proven');
  assert.equal(a.sampleSize, 84);
  assert.ok(a.skillScore >= 35, `skill ${a.skillScore}`);
  assert.equal(a.adjustment, 10);
  assert.equal(a.cap, null);
});

test('loud antiskilled pattern is named plainly', () => {
  const a = assessTrader(SAMPLE_TRADER_STATS[104]);
  assert.equal(a.label, 'Antiskilled pattern');
  assert.ok(a.skillScore <= -25, `skill ${a.skillScore}`);
  assert.equal(a.adjustment, -20);
  assert.equal(a.cap, 24);
});

test('hot streak on six calls is unproven, never proven', () => {
  const a = assessTrader(SAMPLE_TRADER_STATS[107]);
  assert.equal(a.label, 'Unproven');
  assert.equal(a.sampleSize, 6);
  assert.ok(a.adjustedWinRate < 83, 'win rate shrinks toward coin flip');
  assert.equal(a.adjustment, -8);
});

test('mixed and missing stats degrade honestly', () => {
  assert.equal(assessTrader(SAMPLE_TRADER_STATS[102]).label, 'Mixed');
  const empty = assessTrader(null);
  assert.equal(empty.label, 'Unproven');
  assert.equal(empty.sampleSize, 0);
  assert.equal(empty.windows.length, 3);
});

const verdict = (score, word) => ({
  verdict: word, score, magnitude: Math.abs(score), crowdDirection: 'long',
  actionDirection: word === 'FOLLOW' ? 'long' : word === 'FADE' ? 'short' : null,
  coverage: 6, coverageTotal: 6, reason: 'base reason',
  thresholds: { follow: 25, fade: -25, minCoverage: 2 },
});

test('proven trader cannot rescue a crowded trade', () => {
  const out = applyTraderLayer(verdict(-69, 'FADE'), assessTrader(SAMPLE_TRADER_STATS[101]));
  assert.equal(out.verdict, 'FADE');
  assert.equal(out.baseScore, -69);
  assert.equal(out.score, -59);
  assert.match(out.reason, /proven trader does not rescue/);
});

test('antiskilled source caps a strong follow to NO EDGE', () => {
  const out = applyTraderLayer(verdict(64, 'FOLLOW'), assessTrader(SAMPLE_TRADER_STATS[104]));
  assert.equal(out.verdict, 'NO EDGE');
  assert.equal(out.score, 24);
  assert.equal(out.capped, true);
  assert.equal(out.baseScore, 64);
});

test('unproven source drags and caps', () => {
  const out = applyTraderLayer(verdict(64, 'FOLLOW'), assessTrader(SAMPLE_TRADER_STATS[107]));
  assert.equal(out.verdict, 'NO EDGE');
  assert.equal(out.score, 24);
  assert.match(out.reason, /too thin/);
});

test('proven trader plus strong trade stays FOLLOW', () => {
  const out = applyTraderLayer(verdict(64, 'FOLLOW'), assessTrader(SAMPLE_TRADER_STATS[101]));
  assert.equal(out.verdict, 'FOLLOW');
  assert.equal(out.score, 74);
  assert.equal(out.actionDirection, 'long');
});

test('best and worst calls come from 30 day returns', () => {
  const calls = bestWorstCalls(SAMPLE_POSITIONS[104]);
  assert.equal(calls.best[0].return30d, 18.4);
  assert.equal(calls.worst[0].return30d, -26.3);
  assert.equal(calls.best[0].sourceUrl, null);
});
