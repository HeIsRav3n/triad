import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

delete process.env.CENTAUR_API_KEY;
const { createAppServer } = await import('../src/server.js');
const { parseIntent, answerQuestion } = await import('../src/ai.js');
const { buildReport } = await import('../src/report.js');
const store = await import('../public/store.js');

let server;
let base;
before(async () => {
  server = createAppServer();
  await new Promise((resolve) => server.listen(0, resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());
const get = async (path) => (await fetch(`${base}${path}`)).json();

test('overview carries all three engines', async () => {
  const body = await get('/api/overview');
  assert.equal(body.data.mode, 'sample');
  assert.ok(body.data.crowded.length >= 3);
  assert.ok(body.data.disagreement.length >= 1);
  assert.ok(body.data.topTraders.length >= 4);
  assert.ok(body.data.thesisDevelopments.length >= 3);
  assert.ok(body.data.summary.provenTraders >= 1);
});

test('overview examples are data driven and row scores are quick scores', async () => {
  const body = await get('/api/overview');
  const ex = body.data.examples;
  assert.ok(ex.asset.ticker);
  assert.ok(ex.strongTrader.ref);
  assert.ok(ex.weakTrader.ref);
  assert.notEqual(ex.strongTrader.ref, ex.weakTrader.ref);
  assert.equal(ex.compare.length, 2);
  assert.ok(body.data.scoreNote.includes('quick scores'));
  for (const row of [...body.data.crowded, ...body.data.trending]) {
    assert.equal(row.scoreKind, 'quick');
  }
});

test('assets list has positioning and verdicts across asset classes', async () => {
  const body = await get('/api/assets');
  assert.ok(body.data.assets.length >= 8);
  const classes = new Set(body.data.assets.map((r) => r.asset.assetClass));
  assert.ok(classes.has('crypto'));
  assert.ok([...classes].some((c) => c !== 'crypto'));
  for (const r of body.data.assets) assert.ok(r.positioning);
});

test('discover sorts by skill and labels honestly', async () => {
  const body = await get('/api/discover?sort=skill');
  const scores = body.data.traders.map((t) => t.skillScore);
  assert.deepEqual(scores, [...scores].sort((a, b) => b - a));
  assert.ok(body.data.traders.some((t) => t.label === 'Antiskilled pattern'));
  assert.ok(body.data.traders.some((t) => t.label === 'Unproven'));
});

test('compare returns both traders with assessments', async () => {
  const body = await get('/api/compare?traders=northpeakdesk,basispoint');
  assert.equal(body.data.traders.length, 2);
  assert.equal(body.data.traders[0].assessment.label, 'Proven');
  assert.equal(body.data.traders[1].assessment.label, 'Antiskilled pattern');
});

test('theses filter by side and carry backers and wrong if', async () => {
  const body = await get('/api/theses?side=short');
  assert.ok(body.data.theses.length >= 3);
  for (const t of body.data.theses) {
    assert.equal(t.side, 'short');
    assert.ok(t.wrongIf);
    assert.ok(t.assetTicker);
  }
});

test('global search spans assets traders theses', async () => {
  const body = await get('/api/search?q=north');
  assert.ok(body.data.traders.length >= 1);
  const btc = await get('/api/search?q=bitcoin');
  assert.ok(btc.data.assets.length >= 1);
});

test('intelligence report separates records calculations reading', async () => {
  const body = await get('/api/intelligence?q=NVDA&trader=basispoint');
  const kinds = new Set(body.data.report.sections.map((s) => s.kind));
  assert.ok(kinds.has('record'));
  assert.ok(kinds.has('calculated'));
  assert.ok(kinds.has('interpretation'));
  assert.match(body.data.report.title, /TRIAD Intelligence/);
  assert.equal(body.data.report.verdict.word, 'NO EDGE');
});

test('trader report type works without an asset verdict', async () => {
  const body = await get('/api/report?type=trader&trader=northpeakdesk');
  assert.match(body.data.report.title, /North Peak Desk/);
});

test('AI answers disagreement from records with citations', async () => {
  const res = await fetch(`${base}/api/ai`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ question: 'Which assets have positioning disagreements?' }),
  });
  const body = await res.json();
  assert.equal(body.data.grounded, true);
  assert.match(body.data.answer, /BTC/);
  assert.ok(body.data.records.length >= 1);
});

test('AI refuses outside evidence instead of inventing', async () => {
  const body = await get('/api/ai?q=What%20is%20the%20weather%20tomorrow');
  assert.equal(body.data.grounded, false);
  assert.match(body.data.answer, /Insufficient evidence/);
  assert.equal(body.data.records.length, 0);
});

test('AI intent parsing covers suggested questions', () => {
  assert.equal(parseIntent('Which traders are positioned long NVDA?').intent, 'positioning');
  assert.equal(parseIntent('Compare North Peak Desk and Basis Point').intent, 'compare');
  assert.equal(parseIntent('What theses support SOL?').intent, 'theses');
  assert.equal(parseIntent('Should I copy BTC?').asset, 'BTC');
});

test('AI compare needs two named records', () => {
  const out = answerQuestion('Compare traders', { mode: 'sample', compare: [] });
  assert.equal(out.grounded, false);
});

test('report builder labels sample mode in limits', () => {
  const report = buildReport({ type: 'combined', mode: 'sample' });
  const limits = report.sections.find((s) => s.heading === 'Data limits');
  assert.match(limits.lines.join(' '), /Sample data/);
});

test('watchlist logic creates adds dedupes removes', () => {
  let s = store.emptyState();
  s = store.createWatchlist(s, 'Core');
  const id = s.watchlists[1].id;
  s = store.addItem(s, id, { kind: 'asset', key: 'BTC', label: 'BTC Bitcoin' });
  s = store.addItem(s, id, { kind: 'asset', key: 'BTC', label: 'BTC Bitcoin' });
  assert.equal(s.watchlists[1].items.length, 1);
  assert.ok(store.isWatched(s, 'asset', 'BTC'));
  s = store.renameWatchlist(s, id, 'Renamed');
  assert.equal(s.watchlists[1].name, 'Renamed');
  s = store.removeItem(s, id, 'asset', 'BTC');
  assert.equal(s.watchlists[1].items.length, 0);
  s = store.deleteWatchlist(s, id);
  assert.equal(s.watchlists.length, 1);
});

test('alerts derive once from watched assets and respect prefs', async () => {
  const ov = (await get('/api/overview')).data;
  let s = store.emptyState();
  s = store.addItem(s, 'main', { kind: 'asset', key: 'BTC', label: 'BTC Bitcoin' });
  s = store.deriveAlerts(s, ov);
  assert.ok(s.alerts.length >= 2);
  const count = s.alerts.length;
  s = store.deriveAlerts(s, ov);
  assert.equal(s.alerts.length, count);
  s = store.markAlertsRead(s);
  assert.ok(s.alerts.every((a) => a.read));
  let off = store.emptyState();
  off.alertPrefs = { crowded: false, disagreement: false, verdict: false, thesis: false };
  off = store.addItem(off, 'main', { kind: 'asset', key: 'BTC', label: 'BTC' });
  off = store.deriveAlerts(off, ov);
  assert.equal(off.alerts.length, 0);
});

test('thesis detail returns backers and argument', async () => {
  const list = await get('/api/theses');
  const id = list.data.theses[0].id;
  const body = await get(`/api/thesis?id=${id}`);
  assert.equal(body.data.mode, 'sample');
  assert.equal(body.data.thesis.id, id);
  assert.ok(body.data.thesis.mustBeTrue);
  assert.ok(body.data.backers.total >= 1);
  assert.ok(body.data.assetTicker);
});

test('evidence explorer returns feed events and messages', async () => {
  const body = await get('/api/evidence-explorer');
  assert.equal(body.data.mode, 'sample');
  assert.ok(body.data.feed.length >= 3);
  assert.ok(body.data.events.length >= 3);
  assert.ok(body.data.messages.length >= 3);
  assert.ok(body.data.feed[0].events.length >= 1);
  assert.ok(!body.data.messages[0].text.includes('<'));
});

test('evidence explorer filters by asset and trader', async () => {
  const body = await get('/api/evidence-explorer?asset=BTC');
  assert.ok(body.data.events.every((e) => e.asset.ticker === 'BTC'));
  const byTrader = await get('/api/evidence-explorer?trader=basispoint');
  assert.ok(byTrader.data.events.every((e) => e.trader.name === 'Basis Point'));
});

test('webhook status is honest and receiver refuses unconfigured', async () => {
  const body = await get('/api/webhook-status');
  assert.equal(body.data.configured, false);
  assert.ok(body.data.eventTypes.includes('trade_event.created'));
  const res = await fetch(`${base}/api/webhooks/centaur`, { method: 'POST', body: '{}' });
  assert.equal(res.status, 503);
});

test('webhook signature verification follows documented contract', async () => {
  const { verifySignature, recordDelivery } = await import('../src/webhooks.js');
  const { createHmac } = await import('node:crypto');
  const secret = 'whsec_testsecret';
  const raw = Buffer.from(JSON.stringify({ id: 'evt-1', type: 'trade_event.created' }));
  const t = 1760000000;
  const sig = createHmac('sha256', secret).update(`${t}.`).update(raw).digest('hex');
  assert.equal(verifySignature(raw, `t=${t},v1=${sig}`, secret, t + 60), true);
  assert.equal(verifySignature(raw, `t=${t},v1=${sig}`, secret, t + 301), false);
  assert.equal(verifySignature(Buffer.from('{}'), `t=${t},v1=${sig}`, secret, t), false);
  assert.equal(recordDelivery({ id: 'evt-dedupe', type: 'feed_item.created' }).duplicate, false);
  assert.equal(recordDelivery({ id: 'evt-dedupe', type: 'feed_item.created' }).duplicate, true);
});
