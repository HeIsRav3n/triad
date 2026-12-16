// Everything live guard: in live mode every surface reads real
// Centaur records, Neon history or device user data. No sample
// fixture names, no hardcoded example tickers/traders, no invented
// defaults. Sample mode exists only without a key and stays labelled.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SAMPLE_TRADERS } from '../src/sample.js';
import { deriveAlerts, emptyState } from '../public/store.js';
import { runGuardianAgent } from '../src/agent.js';

const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const agent = readFileSync(new URL('../src/agent.js', import.meta.url), 'utf8');
const server = readFileSync(new URL('../src/server.js', import.meta.url), 'utf8');

test('frontend carries no sample fixture names or hardcoded example tickers', () => {
  for (const trader of SAMPLE_TRADERS) {
    assert.ok(!app.includes(trader.name), `sample trader leaked into UI: ${trader.name}`);
    if (trader.source.handle) assert.ok(!app.includes(trader.source.handle), `sample handle leaked: ${trader.source.handle}`);
  }
  for (const hardcoded of [
    "data-check=\"BTC\"", "data-check=\"NVDA\"", "data-check=\"XAU\"",
    "|| 'BTC'", 'triad check BTC', 'Ask about BTC', 'Check BTC',
    'placeholder="Ticker, try', "let mode = 'sample'",
  ]) {
    assert.ok(!app.includes(hardcoded), `hardcoded example in UI: ${hardcoded}`);
  }
  // Defaults derive from retrieved overview examples.
  assert.match(app, /examples\?\.asset\?\.ticker/);
  assert.match(app, /cliSection\('overview', ov\.examples\)/);
});

test('guardian suggestions never invent an asset', async () => {
  assert.ok(!agent.includes("'Check BTC'"));
  assert.ok(!agent.includes('Explain the BTC thesis'));
  const result = await runGuardianAgent('What is crowded or trending right now?', {
    listTraders: async () => [],
    crowdedTrending: async () => ({
      mode: 'live', crowded: [], trending: [], disagreement: [],
      summary: { crowdedCount: 0, disagreementCount: 0 },
    }),
  }, { mode: 'live' });
  for (const prompt of result.suggestedPrompts) {
    assert.ok(!/\bBTC\b|\bNVDA\b|\bXAU\b/.test(prompt), `invented suggestion: ${prompt}`);
  }
});

test('history and intelligence defaults stay in current mode', () => {
  assert.match(server, /const modeFilter = url\.searchParams\.get\('mode'\) \|\| mode\(\);/);
  assert.match(server, /foundBundle\?\.mode === mode\(\)/);
  assert.ok(!server.includes("cappedParam(url, 'q') || 'BTC'"));
  assert.match(server, /examples\?\.asset[\s\S]*?slug/); // exact slug identity, ticker alone collides (BB)
});

test('device alerts are mode tagged and sample alerts never enter live', () => {
  const state = emptyState();
  state.watchlists[0].items.push({ kind: 'asset', key: 'ZZZZ', label: 'ZZZZ' });
  state.alerts.push({ id: 'old-sample', kind: 'crowded', title: 'sample alert', read: false, mode: 'sample' });
  state.alerts.push({ id: 'old-legacy', kind: 'crowded', title: 'legacy alert', read: false });
  const next = deriveAlerts(state, {
    mode: 'live',
    crowded: [{ asset: { ticker: 'ZZZZ' }, direction: 'long', net: 3, verdict: 'NO EDGE', score: 0 }],
    disagreement: [], thesisDevelopments: [],
  });
  assert.ok(next.alerts.every((a) => a.mode === 'live'));
  assert.ok(next.alerts.some((a) => a.title.includes('ZZZZ')));
});
