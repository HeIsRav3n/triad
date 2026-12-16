import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

delete process.env.CENTAUR_API_KEY;
const { createAppServer } = await import('../src/server.js');
const { buildReport } = await import('../src/report.js');

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const read = (rel) => readFileSync(join(ROOT, rel), 'utf8');
const filesIn = (rel) => readdirSync(join(ROOT, rel), { withFileTypes: true })
  .flatMap((entry) => (entry.isDirectory() ? filesIn(join(rel, entry.name)) : [join(rel, entry.name)]));

let server;
let base;
before(async () => {
  server = createAppServer();
  await new Promise((resolve) => server.listen(0, resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());
const get = async (path) => (await fetch(`${base}${path}`)).json();

const SIX_VIEWS = ['Trending', 'Specialist Ideas', 'Early Opportunities', 'Crowd Fade', 'Smart Money vs Crowd', "Leaders' Book"];

test('overview carries all six Position Intelligence views distinctly', async () => {
  const body = await get('/api/overview');
  assert.deepEqual(body.data.positionViews.map((v) => v.name), SIX_VIEWS);
  for (const view of body.data.positionViews) {
    assert.ok(view.endpoint.startsWith('/v2/signals/'), view.name);
    assert.equal(view.available, true, view.name);
    assert.ok(view.calculationAt, `${view.name} calculation time`);
  }
  // Every view has its own rows in the payload, Leaders Book included.
  for (const key of ['trending', 'specialists', 'early', 'crowded', 'disagreement', 'leaders']) {
    assert.ok(Array.isArray(body.data[key]) && body.data[key].length >= 1, key);
  }
  assert.ok(body.data.leaders[0].leaderNet !== undefined);
});

test('CrowdShift and Overview name the six views exactly', () => {
  const app = read('public/app.js');
  for (const name of SIX_VIEWS) assert.ok(app.includes(name), name);
  const readme = read('README.md');
  for (const name of SIX_VIEWS) assert.ok(readme.includes(name), `README ${name}`);
});

test('pending release positioning read is not depended on anywhere in code', () => {
  const pending = ['assets', 'positioning'].join('/');
  for (const rel of [...filesIn('src'), ...filesIn('public'), ...filesIn('scripts')]) {
    assert.ok(!read(rel).includes(pending), `${rel} must not call the pending read`);
  }
  // README documents it as pending and deliberately unused.
  assert.ok(read('README.md').includes('pending release'));
});

test('client assets carry no key reference and responses never echo one', async () => {
  for (const rel of filesIn('public')) {
    const text = read(rel);
    assert.ok(!text.includes('CENTAUR_API_KEY'), rel);
    assert.ok(!text.includes('CENTAUR_WEBHOOK_SECRET'), rel);
    assert.ok(!text.includes('x-api-key'), rel);
  }
  for (const path of ['/api/health', '/api/overview', '/api/verdict?q=BTC', '/api/evidence', '/api/settings', '/']) {
    const res = await fetch(`${base}${path}`);
    const text = await res.text();
    assert.ok(!text.includes('CENTAUR_API_KEY'), path);
    assert.ok(!text.includes('x-api-key'), path);
  }
  // Key handling exists only in the server side client.
  assert.ok(read('src/centaur.js').includes("'x-api-key': process.env.CENTAUR_API_KEY"));
});

test('verdict payload separates verified, calculated and interpretation', async () => {
  const body = await get('/api/verdict?q=BTC');
  const p = body.data.provenance;
  assert.ok(p.retrievedAt);
  assert.ok(p.source.includes('Sample'));
  assert.deepEqual(Object.keys(p.layers).sort(), ['calculated', 'interpretation', 'verified']);
  for (const key of ['trending', 'specialistIdeas', 'earlyOpportunities', 'crowdFade', 'smartMoney', 'leadersBook']) {
    assert.ok(p.calculationTimes[key], key);
  }
});

test('report sections keep the three layers apart', async () => {
  const body = await get('/api/report?type=combined&q=BTC');
  const kinds = new Set(body.data.report.sections.map((s) => s.kind));
  assert.ok(kinds.has('record'));
  assert.ok(kinds.has('calculated'));
  assert.ok(kinds.has('interpretation'));
  assert.ok(body.data.report.layers.verified.includes('Verified source data'));
  assert.ok(body.data.report.layers.calculated.includes('Calculated metrics'));
  assert.ok(body.data.report.layers.interpretation.includes('AI interpretation'));
  const direct = buildReport({ type: 'combined', mode: 'sample' });
  assert.ok(direct.layers.interpretation.includes('not fact'));
});

test('AI answers are labelled interpretation with cited verified records', async () => {
  const body = await get('/api/ai?q=Which%20assets%20have%20positioning%20disagreements');
  assert.equal(body.data.layer, 'interpretation');
  assert.ok(body.data.layerNote.includes('not fact'));
  assert.ok(body.data.records.length >= 1);
});

test('UI labelling system and auth distinction are present', () => {
  const app = read('public/app.js');
  for (const label of ['Verified', 'Calculated', 'AI view']) {
    assert.ok(app.includes(label), label);
  }
  assert.ok(app.includes('Access keys stay on the server and never reach your browser'));
  assert.ok(!app.includes('MCP uses OAuth'), 'technical auth detail stays off the product surface');
  // Plain product surface: no endpoints, ids, hashes or internal codes on display
  for (const clutter of ['quick ${', 'content hash', 'Centaur ID', 'supportingRecordIds', 'bundle(s) stored', 'Herfindahl']) {
    assert.ok(!app.includes(clutter), `technical clutter on display: ${clutter}`);
  }
  assert.ok(!/esc\(v\.endpoint\)/.test(app), 'endpoint path rendered in UI');
  assert.ok(app.includes('pending release'));
  const readme = read('README.md');
  assert.ok(readme.includes('MCP uses OAuth rather than API keys'));
  assert.ok(readme.includes('Three layers, kept apart'));
});
