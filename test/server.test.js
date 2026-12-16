import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

// Force sample mode regardless of the shell environment.
delete process.env.CENTAUR_API_KEY;
const { createAppServer } = await import('../src/server.js');

let server;
let base;
before(async () => {
  server = createAppServer();
  await new Promise((resolve) => server.listen(0, resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

test('health reports sample mode honestly', async () => {
  const res = await fetch(`${base}/api/health`);
  const body = await res.json();
  assert.equal(res.status, 200);
  assert.equal(body.data.mode, 'sample');
});

test('board returns crowded and early rows with verdicts', async () => {
  const res = await fetch(`${base}/api/board`);
  const body = await res.json();
  assert.equal(body.data.mode, 'sample');
  assert.ok(body.data.crowded.length >= 3);
  assert.ok(body.data.early.length >= 2);
  for (const row of [...body.data.crowded, ...body.data.early]) {
    assert.ok(['FOLLOW', 'FADE', 'NO EDGE'].includes(row.verdict));
    assert.ok(row.asset.name);
  }
});

test('verdict for BTC is FADE with full breakdown and theses', async () => {
  const res = await fetch(`${base}/api/verdict?q=BTC`);
  const body = await res.json();
  assert.equal(body.data.verdict.verdict, 'FADE');
  assert.equal(body.data.verdict.components.length, 6);
  assert.ok(body.data.thesesAgainst.length >= 1);
  assert.ok(body.data.thesesAgainst[0].backers.length >= 1);
});

test('verdict for NVDA is FOLLOW', async () => {
  const res = await fetch(`${base}/api/verdict?q=NVDA`);
  const body = await res.json();
  assert.equal(body.data.verdict.verdict, 'FOLLOW');
});

test('unknown ticker is a clean 404, missing query is 400', async () => {
  assert.equal((await fetch(`${base}/api/verdict?q=ZZZZQQ`)).status, 404);
  assert.equal((await fetch(`${base}/api/verdict`)).status, 400);
});

test('homepage and evidence serve', async () => {
  const home = await fetch(`${base}/`);
  assert.equal(home.status, 200);
  assert.match(await home.text(), /TRIAD/);
  const ev = await (await fetch(`${base}/api/evidence`)).json();
  assert.equal(Object.values(ev.data.weights).reduce((a, b) => a + b, 0), 100);
});

test('combined check: proven trader still fades crowded BTC', async () => {
  const body = await (await fetch(`${base}/api/verdict?q=BTC&trader=northpeakdesk`)).json();
  assert.equal(body.data.verdict.verdict, 'FADE');
  // -64 since the smart money component stopped double counting the
  // crowd side through the gap boost (audit fix, src/score.js).
  assert.equal(body.data.verdict.baseScore, -64);
  assert.equal(body.data.verdict.traderAdjustment, 10);
  assert.equal(body.data.traderLayer.assessment.label, 'Proven');
  assert.ok(body.data.traderLayer.bestCalls.length >= 1);
  assert.match(body.data.layers.trader, /Proven/);
  assert.match(body.data.traderLayer.note, /Not a full brokerage record/);
});

test('combined check: antiskilled source caps NVDA follow', async () => {
  const body = await (await fetch(`${base}/api/verdict?q=NVDA&trader=basispoint`)).json();
  assert.equal(body.data.verdict.verdict, 'NO EDGE');
  assert.equal(body.data.verdict.score, 24);
  assert.equal(body.data.verdict.capped, true);
  assert.equal(body.data.traderLayer.assessment.label, 'Antiskilled pattern');
});

test('combined check: thin sample trader is unproven', async () => {
  const body = await (await fetch(`${base}/api/verdict?q=SOL&trader=orderflowowen`)).json();
  assert.equal(body.data.traderLayer.assessment.label, 'Unproven');
  assert.equal(body.data.traderLayer.assessment.sampleSize, 6);
});

test('trader search and profile endpoints', async () => {
  const list = await (await fetch(`${base}/api/traders`)).json();
  assert.ok(list.data.traders.length >= 8);
  assert.ok(list.data.traders.some((r) => r.label === 'Antiskilled pattern'));
  const profile = await (await fetch(`${base}/api/trader?q=basispoint`)).json();
  assert.equal(profile.data.traderLayer.assessment.windows.length, 3);
  assert.ok(profile.data.traderLayer.worstCalls[0].return30d < 0);
  assert.equal((await fetch(`${base}/api/trader?q=nobodyhere`)).status, 404);
  assert.equal((await fetch(`${base}/api/trader`)).status, 400);
});

test('unknown trader in combined check degrades honestly', async () => {
  const body = await (await fetch(`${base}/api/verdict?q=BTC&trader=nobodyhere`)).json();
  assert.equal(body.data.traderLayer.notFound, true);
  assert.equal(body.data.verdict.verdict, 'FADE');
  assert.match(body.data.layers.trader, /No tracked trader/);
});
