import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  copyCostClock, disagreementMap, stressBaseline, simulateStress,
  stressFlipPoints, whatChanged, verdictUpgrades,
} from '../src/upgrades.js';
import { parseAgentIntent, runGuardianAgent } from '../src/agent.js';
import { buildReport } from '../src/report.js';
import { formatCheck, formatUpgrade, parseArgs } from '../bin/triad.js';

const now = new Date('2026-12-16T12:00:00Z');
const hoursAgo = (h) => new Date(now.getTime() - h * 3600000).toISOString();
const payload = {
  asset: { name: 'Bitcoin', ticker: 'BTC', slug: 'crypto-btc' },
  verdict: {
    verdict: 'NO EDGE', score: 10, coverage: 6, coverageTotal: 6,
    crowdDirection: 'long', traderAdjustment: -8, capped: false,
    components: [
      { key: 'smartMoney', weight: 30, value: -18, present: true, detail: { smartDirection: 'short', crowdDirection: 'long', gap: 40 } },
      { key: 'crowding', weight: 25, value: -10, present: true, detail: { crowdedDirection: 'long', net: 8 } },
      { key: 'specialists', weight: 20, value: 12, present: true, detail: { direction: 'long', traderCount: 3 } },
      { key: 'leaders', weight: 10, value: 5, present: true, detail: { direction: 'long', traderCount: 3 } },
      { key: 'momentum', weight: 10, value: 3, present: true, detail: {} },
      { key: 'theses', weight: 5, value: 4, present: true, detail: { longImportance: 9, shortImportance: 1 } },
    ],
  },
  positioning: { label: 'long', longCount: 80, shortCount: 20, longPercentage: 80 },
  topTraders: {
    long: [{ name: 'Proven Long', label: 'Proven' }],
    short: [{ name: 'Proven Short', label: 'Proven' }],
  },
  specialists: [],
  thesesFor: [{ id: 1, side: 'long', title: 'Argument', importance: 9, backerCount: 4 }],
  thesesAgainst: [],
  traderLayer: { trader: { name: 'Weak Source' }, assessment: { label: 'Unproven', sampleSize: 4 } },
  provenance: { calculationTimes: { trending: hoursAgo(1), smartMoney: hoursAgo(2), crowdFade: hoursAgo(3) } },
};

test('copy cost clock decays by kind and flags cool faster', () => {
  const fresh = copyCostClock([{ at: hoursAgo(1), type: 'position', label: 'Position' }], { now });
  assert.equal(fresh.state, 'fresh');
  assert.ok(fresh.decayScore > 95);
  const staleView = copyCostClock([{ at: hoursAgo(96), type: 'trade_view', label: 'View' }], { now });
  assert.equal(staleView.state, 'expired');
  const flagged = copyCostClock([{ at: hoursAgo(24), type: 'trading_event', label: 'Event', assumed: true }], { now });
  const clean = copyCostClock([{ at: hoursAgo(24), type: 'trading_event', label: 'Event' }], { now });
  assert.ok(flagged.decayScore < clean.decayScore);
  assert.equal(copyCostClock([], { now }).available, false);
  assert.match(fresh.methodology, /never claims a price/);
});

test('disagreement map keeps split voices visible with tension', () => {
  const map = disagreementMap(payload);
  assert.equal(map.available, true);
  assert.ok(map.tension >= 40, `tension ${map.tension}`);
  assert.equal(map.voices.find((v) => v.key === 'smart').direction, 'short');
  assert.equal(map.voices.find((v) => v.key === 'crowd').direction, 'long');
  assert.match(map.methodology, /never turns trader counts into capital/);
});

test('stress test simulates flip points and keeps weak source cap', () => {
  const baseline = stressBaseline(payload);
  assert.equal(baseline.crowding, 10);
  assert.equal(baseline.smartGap, -18);
  const sim = simulateStress(baseline, { ...baseline, smartGap: 30, crowding: 0, sourceQuality: -20 });
  assert.equal(sim.verdict, 'NO EDGE');
  assert.equal(sim.score, 24);
  assert.equal(sim.capped, true);
  const stress = stressFlipPoints(baseline);
  assert.equal(stress.simulation, true);
  assert.ok(stress.flips.length >= 1);
  assert.match(stress.methodology, /Simulation only/);
});

test('what changed names flips and first visit baseline honestly', () => {
  const first = whatChanged(null, { at: now.toISOString(), mode: 'live', items: [] });
  assert.equal(first.firstVisit, true);
  const diff = whatChanged(
    { at: hoursAgo(24), mode: 'live', items: [{ key: 'crypto-btc', kind: 'asset', label: 'BTC', verdict: 'FOLLOW', score: 40, crowding: 4, backers: 2 }] },
    { at: now.toISOString(), mode: 'live', items: [{ key: 'crypto-btc', kind: 'asset', label: 'BTC', verdict: 'FADE', score: -30, crowding: 12, backers: 5 }] },
  );
  assert.ok(diff.changes.some((c) => c.type === 'verdict flip'));
  assert.ok(diff.changes.some((c) => c.type === 'crowding move'));
  assert.ok(diff.changes.some((c) => c.type === 'backer move'));
  const modeDiff = whatChanged(
    { at: hoursAgo(1), mode: 'sample', items: [] },
    { at: now.toISOString(), mode: 'live', items: [] },
  );
  assert.equal(modeDiff.modeChanged, true);
});

test('verdict upgrades bundle and report sections carry all three checks', () => {
  const upgrades = verdictUpgrades(payload, { now });
  assert.ok(upgrades.copyCostClock.available);
  assert.ok(upgrades.disagreementMap.available);
  assert.ok(upgrades.stressTest.baselineResult);
  const report = buildReport({ type: 'combined', mode: 'live', verdict: { ...payload, upgrades } });
  const headings = report.sections.map((s) => s.heading);
  for (const heading of ['Copy Cost Clock', 'Disagreement Map', 'Thesis Stress Test']) {
    assert.ok(headings.includes(heading), heading);
  }
});

test('guardian intents route original upgrade questions', async () => {
  assert.equal(parseAgentIntent('How late is a copy on BTC?').intent, 'copy_clock');
  assert.equal(parseAgentIntent('Show the disagreement map on BTC').intent, 'disagreement_map');
  assert.equal(parseAgentIntent('Stress test BTC').intent, 'stress_test');
  assert.equal(parseAgentIntent('What changed since I saved?').intent, 'what_changed');
  const tools = { checkAsset: async () => ({ ...payload, upgrades: verdictUpgrades(payload, { now }) }) };
  const clock = await runGuardianAgent('How late is a copy on BTC?', tools, { mode: 'live' });
  assert.equal(clock.intent, 'copy_clock');
  assert.match(clock.answer, /Copy Cost Clock/);
  const saved = await runGuardianAgent('What changed since I saved?', tools, { mode: 'live' });
  assert.equal(saved.intent, 'what_changed');
  assert.ok(saved.actions.some((a) => a.href === '#/watchlists'));
});

test('cli clock map stress commands and check output include upgrades', () => {
  for (const command of ['clock', 'map', 'stress']) {
    assert.equal(parseArgs([command, 'BTC']).command, command);
  }
  const data = { ...payload, mode: 'live', upgrades: verdictUpgrades(payload, { now }) };
  assert.match(formatCheck(data), /Copy Cost Clock/);
  assert.match(formatUpgrade(data, 'clock'), /decay score/i);
  assert.match(formatUpgrade(data, 'map'), /Disagreement Map/);
  assert.match(formatUpgrade(data, 'stress'), /Simulation only/);
});

test('browser wires panels sliders saved diff and cache version', () => {
  const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  const sw = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8');
  for (const text of ['Copy Cost Clock', 'Disagreement Map', 'Thesis Stress Test', 'What Changed Since You Saved', 'data-stress', 'Reset to real values', 'Simulation only']) {
    assert.ok(app.includes(text), text);
  }
  assert.ok(html.includes('20261216q'));
  assert.ok(sw.includes('triad-shell-v11'));
});
