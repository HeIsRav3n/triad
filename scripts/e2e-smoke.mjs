// TRIAD end to end smoke check against a sample mode server.
//
//   npm run smoke
//   node scripts/e2e-smoke.mjs --base http://127.0.0.1:3000
//
// Without --base it boots the app server in sample mode on an
// ephemeral port (no API key, no database), walks the shell and
// the public APIs the single page app depends on, and exits 1 on
// the first failed expectation. With --base it checks that server
// as-is and never spawns or kills anything.
delete process.env.CENTAUR_API_KEY;
delete process.env.DATABASE_URL;

const args = process.argv.slice(2);
const baseAt = args.indexOf('--base');
let base = baseAt >= 0 ? args[baseAt + 1] : null;
let server = null;

if (!base) {
  const { createAppServer } = await import('../src/server.js');
  server = createAppServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
}

let checks = 0;
const failures = [];
function check(name, ok, detail = '') {
  checks += 1;
  if (ok) console.log(`ok ${name}`);
  else {
    failures.push(name);
    console.log(`FAIL ${name}${detail ? ` (${detail})` : ''}`);
  }
}

async function get(path, options) {
  const res = await fetch(`${base}${path}`, options);
  const text = await res.text();
  let body = null;
  try { body = JSON.parse(text); } catch { /* html or text */ }
  return { res, text, body };
}

try {
  const home = await get('/');
  check('shell serves', home.res.status === 200 && home.text.includes('TRIAD'));
  check('shell carries the promise', home.text.includes('Three intelligence engines. One clearer view of the market.'));
  check('shell links versioned app', /app\.js\?v=20261216i/.test(home.text));

  const health = await get('/api/health');
  check('health ok with upstream status', health.body?.data?.ok === true && Boolean(health.body?.data?.upstream?.status));

  const overview = await get('/api/overview');
  const ov = overview.body?.data || {};
  check('overview sample mode', ov.mode === 'sample');
  check('overview freshness oldest component', Boolean(ov.freshness?.oldestCalculationAt) && ov.calculationAt === ov.freshness.oldestCalculationAt);
  check('overview counts among returned', ov.summary?.countsAmongReturned === true && /among rows returned/.test(ov.summary?.countsBasis || ''));
  check('quick rows carry five signal denominator', (ov.crowded || []).every((r) => r.coverageTotal === 5));

  const board = await get('/api/board');
  check('board rows shaped', Array.isArray(board.body?.data?.crowded) && board.body.data.crowded.length > 0);

  const verdict = await get('/api/verdict?q=BTC');
  check('verdict six components', verdict.body?.data?.verdict?.components?.length === 6);

  const discover = await get('/api/discover?sort=evidence&page=1&pageSize=5');
  check('discover traders', Array.isArray(discover.body?.data?.traders) && discover.body.data.traders.length > 0);

  const assets = await get('/api/assets?q=');
  check('assets full coverage denominator', (assets.body?.data?.assets || []).every((r) => r.coverageTotal === 6));

  const theses = await get('/api/theses');
  check('theses listed', Array.isArray(theses.body?.data?.theses));

  const search = await get('/api/search?q=bt');
  check('search categories', ['assets', 'traders', 'theses'].every((k) => Array.isArray(search.body?.data?.[k])));

  const agent = await get('/api/agent', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ question: 'What is crowded right now?' }),
  });
  check('guardian answers with claims and sources', Boolean(agent.body?.data?.answer)
    && Array.isArray(agent.body.data.claims) && Array.isArray(agent.body.data.records));
  check('guardian carries period and generated time', Boolean(agent.body?.data?.period) && Boolean(agent.body?.data?.generatedAt));

  for (const asset of ['/app.js?v=20261216i', '/store.js?v=20261216i', '/styles.css?v=20261216i', '/sw.js?v=20261216i', '/brand/logo-3d.svg', '/brand/logo-mono.svg', '/brand/favicon.svg']) {
    const res = await fetch(`${base}${asset}`);
    check(`asset ${asset.split('?')[0]} serves`, res.status === 200);
    await res.text();
  }
} catch (error) {
  failures.push(`smoke crashed: ${error.message}`);
  console.log(`FAIL smoke crashed (${error.message})`);
} finally {
  if (server) await new Promise((resolve) => server.close(resolve));
}

console.log(`smoke: ${checks - failures.length} of ${checks} checks passed`);
process.exit(failures.length ? 1 : 0);
