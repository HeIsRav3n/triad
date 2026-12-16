import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

delete process.env.CENTAUR_API_KEY;
delete process.env.DATABASE_URL;

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const read = (rel) => readFileSync(join(ROOT, rel), 'utf8');

const {
  emptyState, sanitizeState, saveResearch, removeSavedResearch,
  createAlertRule, deleteAlertRule, deriveAlerts,
} = await import('../public/store.js');
const { scoreVerdict, crowdDirectionOf } = await import('../src/score.js');
const { assessTrader } = await import('../src/trader.js');
const { normalizePosition, normalizeTradingEvent, normalizeTradeView } = await import('../src/records.js');
const { createAvatarProxy } = await import('../src/avatar.js');
const { resolveCentaurBase } = await import('../src/centaur.js');
const { createAppServer, freshnessSummary } = await import('../src/server.js');

test('promise is exact on overview, metadata and footer', () => {
  const promise = 'Three intelligence engines. One clearer view of the market.';
  const supporting = 'Evaluate the trader, the positioning and the thesis before you copy a trade.';
  assert.ok(read('public/app.js').includes(promise));
  assert.ok(read('public/app.js').includes(supporting));
  const html = read('public/index.html');
  assert.ok(html.split(promise).length >= 5, 'promise across title, meta, boot and footer');
  assert.ok(html.includes(supporting));
  assert.ok(read('README.md').includes(promise));
});

test('nav information architecture with breadcrumbs and old routes', () => {
  const app = read('public/app.js');
  for (const group of ['Overview', 'Discover', 'Intelligence engines', 'Research', 'Workspace']) {
    assert.ok(app.includes(`'${group}'`), `${group} group missing`);
  }
  for (const label of ['Traders', 'Assets', 'Opportunities', 'SignalProof', 'CrowdShift', 'ThesisRadar', 'Saved Research', 'Watchlists', 'Alerts', 'Settings']) {
    assert.ok(app.includes(`'${label}'`), `${label} missing`);
  }
  assert.match(app, /breadcrumbHtml/);
  assert.match(app, /aria-label="Breadcrumb"/);
  for (const route of ['discover', 'assets', 'opportunities', 'saved', 'trader', 'asset', 'thesis', 'compare']) {
    assert.ok(app.includes(`route === '${route}'`), `${route} route missing`);
  }
});

test('no literal template code in overview titles', () => {
  const app = read('public/app.js');
  assert.doesNotMatch(app, /(?<!\$)\{sectionIcon/);
});

test('freshness pill states and oldest component basis', () => {
  const app = read('public/app.js');
  for (const label of ['Live data', 'Delayed data', 'Stale data', 'Sample data', 'partial']) {
    assert.ok(app.includes(label), `${label} missing`);
  }
  const summary = freshnessSummary([
    { calculationAt: '2026-12-16T10:00:00Z', available: true },
    { calculationAt: '2026-12-16T08:00:00Z', available: true },
    { calculationAt: null, available: false },
  ], '2026-12-16T10:05:00Z');
  assert.equal(summary.oldestCalculationAt, '2026-12-16T08:00:00.000Z');
  assert.equal(summary.partial, true);
  assert.equal(summary.availableViews, 2);
  assert.equal(summary.level, 'Stale');
});

test('search recents, highlighting, categories retained', () => {
  const app = read('public/app.js');
  assert.match(app, /triadRecentSearches/);
  assert.match(app, /Recent searches/);
  assert.match(app, /highlightMatch/);
  assert.match(app, /searchmark/);
  for (const cat of ['<h4>Assets</h4>', '<h4>Traders</h4>', '<h4>Theses</h4>']) {
    assert.ok(app.includes(cat), `${cat} missing`);
  }
});

test('saved research store round trip and sanitize', () => {
  let state = emptyState();
  state = saveResearch(state, { kind: 'guardian', title: 'BTC check', body: 'Direct answer', href: '#/ai' });
  assert.equal(state.savedResearch.length, 1);
  state = saveResearch(state, { kind: 'guardian', title: 'BTC check', body: 'Direct answer', href: '#/ai' });
  assert.equal(state.savedResearch.length, 1, 'dedupe identical saves');
  const id = state.savedResearch[0].id;
  state = removeSavedResearch(state, id);
  assert.equal(state.savedResearch.length, 0);
  const clean = sanitizeState({
    savedResearch: [{ title: 'x', body: 'y', href: 'https://example.com/evil' }],
    alertRules: [{ assetTicker: 'nvda!', threshold: 0, status: 'weird' }],
  });
  assert.equal(clean.savedResearch[0].href, '#/saved');
  assert.equal(clean.alertRules[0].assetTicker, 'NVDA');
  assert.equal(clean.alertRules[0].threshold, 1);
  assert.equal(clean.alertRules[0].status, 'armed');
});

test('custom crowded threshold alerts trigger, stamp and rearm', () => {
  let state = createAlertRule(emptyState(), { assetTicker: 'btc', threshold: 10 });
  assert.equal(state.alertRules[0].status, 'armed');
  state = deriveAlerts(state, {
    mode: 'sample',
    crowded: [{ asset: { ticker: 'BTC', slug: 'btc' }, direction: 'long', net: 14, verdict: 'FADE', score: -30 }],
  }, '2026-12-16T10:00:00Z');
  assert.equal(state.alertRules[0].status, 'triggered');
  assert.equal(state.alertRules[0].lastTriggered, '2026-12-16T10:00:00Z');
  assert.ok(state.alerts.some((a) => a.kind === 'custom'));
  state = deriveAlerts(state, {
    mode: 'sample',
    crowded: [{ asset: { ticker: 'BTC' }, direction: 'long', net: 3, verdict: 'NO EDGE', score: 0 }],
  });
  assert.equal(state.alertRules[0].status, 'armed');
  state = deleteAlertRule(state, state.alertRules[0].id);
  assert.equal(state.alertRules.length, 0);
});

test('guardian copy save export and structure note', () => {
  const app = read('public/app.js');
  for (const marker of ['data-guardian-copy', 'data-guardian-save', 'data-guardian-export',
    'Direct answer', 'Checked claims', 'Sources', 'Sample and period', 'Limits:',
    'generatedAt: data.generatedAt']) {
    assert.ok(app.includes(marker), `${marker} missing`);
  }
});

test('engine transparency panels present', () => {
  const app = read('public/app.js');
  for (const marker of ['Metric coverage', 'Profit factor', 'Maximum drawdown',
    'Holding period', 'Total return', 'Unavailable',
    'Counts are tracked traders, not capital', 'Supported periods',
    'popularity, not correctness', 'Thesis lifecycle']) {
    assert.ok(app.includes(marker), `${marker} missing`);
  }
});

test('score components present only with required fields', () => {
  const v = scoreVerdict({
    crowdFade: { direction: 'long' },
    specialists: { direction: 'long', traderCount: 0, specialists: [] },
    leaders: { direction: 'long', traderCount: 0 },
    trending: { direction: 'long' },
    early: { direction: 'long', traderCount: 3 },
  });
  assert.equal(v.coverage, 0);
  assert.equal(crowdDirectionOf({ crowdFade: { direction: 'sideways' }, trending: { direction: 'short' } }), 'short');
  assert.equal(crowdDirectionOf({ crowdFade: { direction: 'sideways' } }), null);
});

test('trader proven needs scored count and valid win rate', () => {
  const noScored = assessTrader({
    summary: { timeBasedPerformances: { '30D': {
      winRatePercentage: 70, medianReturnPercentage: 5, sharpeRatio: 1, positionsCount: 80,
    } } },
  });
  assert.equal(noScored.sampleSize, 0);
  assert.equal(noScored.label, 'Unproven');
  const badWin = assessTrader({
    summary: { timeBasedPerformances: { '30D': {
      winRatePercentage: 150, medianReturnPercentage: 5, sharpeRatio: 1,
      positionsCount: 40, coverage: { scoredPositionsCount: 30 },
    } } },
  });
  assert.equal(badWin.adjustedWinRate, null);
  assert.equal(badWin.label, 'Unproven');
});

test('records reject invalid ids and directions', () => {
  const base = { id: 1, traderId: 2, assetId: 3, direction: 'long', openedAt: '2026-12-01T00:00:00Z' };
  assert.equal(normalizePosition(base).valid, true);
  assert.equal(normalizePosition({ ...base, id: 0 }).valid, false);
  assert.equal(normalizePosition({ ...base, traderId: -2 }).valid, false);
  assert.equal(normalizePosition({ ...base, assetId: 1.5 }).valid, false);
  assert.equal(normalizePosition({ ...base, direction: 'sideways' }).valid, false);
  assert.equal(normalizeTradingEvent({
    id: 1, traderId: 2, assetId: 3, direction: 'up', timeOfEvent: '2026-12-01T00:00:00Z',
  }).valid, false);
  assert.equal(normalizeTradeView({
    id: '0', traderId: 2, assetId: 3, direction: 'long', writtenAt: '2026-12-01T00:00:00Z',
  }).valid, false);
});

test('avatar cache byte bound evicts', async () => {
  const png = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    Buffer.alloc(2000, 1),
  ]);
  const fetchImpl = async () => new Response(png, {
    status: 200, headers: { 'content-type': 'image/png' },
  });
  const proxy = createAvatarProxy({ fetchImpl, maxCacheBytes: 3000, maxEntries: 500 });
  await proxy.get('https://pbs.twimg.com/profile_images/1/a.png');
  await proxy.get('https://pbs.twimg.com/profile_images/2/b.png');
  assert.ok(proxy.cacheBytes() <= 3000, `cache bytes ${proxy.cacheBytes()}`);
  assert.equal(proxy.cacheSize(), 1);
});

test('centaur base allowlist', () => {
  assert.equal(resolveCentaurBase('https://api.centaur.io/v2'), 'https://api.centaur.io/v2');
  assert.equal(resolveCentaurBase('https://evil.example.com/v2'), 'https://api.centaur.io/v2');
  assert.equal(resolveCentaurBase('http://api.centaur.io/v2'), 'https://api.centaur.io/v2');
  assert.equal(resolveCentaurBase('http://127.0.0.1:9999/v2'), 'http://127.0.0.1:9999/v2');
  assert.equal(resolveCentaurBase(''), 'https://api.centaur.io/v2');
});

test('brand set, tokens, version and docs', () => {
  for (const name of ['logo-3d.svg', 'logo-metallic.svg', 'logo-mono.svg', 'app-icon.svg', 'favicon.svg']) {
    assert.ok(existsSync(join(ROOT, 'public/brand', name)), `${name} missing`);
  }
  assert.match(read('public/brand/logo-mono.svg'), /currentColor/);
  const css = read('public/styles.css');
  assert.ok(css.includes('#568cff'));
  assert.match(css, /\.breadcrumbs/);
  assert.match(css, /\.metricdef/);
  assert.ok(read('public/sw.js').includes('triad-shell-v11'));
  assert.ok(read('public/index.html').includes('20261216o'));
  assert.ok(!read('public/app.js').includes('20261216e'));
  const audit = read('docs/overhaul-audit.md');
  assert.ok(audit.includes('https://docs.centaur.io'));
  assert.ok(!audit.includes('centaurapi'));
  assert.match(audit, /Unavailable, stated plainly/);
  assert.ok(existsSync(join(ROOT, 'docs/brand-guidelines.md')));
  assert.ok(existsSync(join(ROOT, 'scripts/e2e-smoke.mjs')));
});

let server;
let base;
before(async () => {
  server = createAppServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

test('overview payload freshness, counts basis, quick denominator', async () => {
  const body = await (await fetch(`${base}/api/overview`)).json();
  const ov = body.data;
  assert.equal(ov.calculationAt, ov.freshness.oldestCalculationAt);
  assert.equal(ov.freshness.totalViews, 6);
  assert.equal(ov.summary.countsAmongReturned, true);
  assert.ok(ov.crowded.every((r) => r.coverageTotal === 5));
});

test('health carries upstream status', async () => {
  const body = await (await fetch(`${base}/api/health`)).json();
  assert.equal(body.data.ok, true);
  assert.equal(body.data.upstream.status, 'sample');
  assert.equal(body.data.status, 'sample');
});
