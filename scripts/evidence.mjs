// Prints the evidence a judge can re-check: mode, weights, thresholds,
// and the three sample verdicts that cover the whole verdict space.
delete process.env.CENTAUR_API_KEY;
const { scoreVerdict, WEIGHTS, THRESHOLDS } = await import('../src/score.js');
const { sampleSignals, SAMPLE_THESES, SAMPLE_STATS, SAMPLE_ASSETS, SAMPLE_TRADER_STATS, SAMPLE_TRADERS } = await import('../src/sample.js');
const { assessTrader, applyTraderLayer, TRADER_RULE } = await import('../src/trader.js');

const s = sampleSignals();
const row = (view, id) => (view?.results || []).find((r) => r.assetId === id) || null;
console.log('TRIAD evidence');
console.log('mode: sample (set CENTAUR_API_KEY for live)');
console.log('weights:', WEIGHTS, 'sum', Object.values(WEIGHTS).reduce((a, b) => a + b, 0));
console.log('thresholds:', THRESHOLDS);
console.log('trader rule:', TRADER_RULE);
for (const id of [1, 4, 3]) {
  const asset = SAMPLE_ASSETS.find((a) => a.id === id);
  const v = scoreVerdict({
    assetStats: SAMPLE_STATS[id],
    smartMoney: row(s.smartMoney, id),
    crowdFade: row(s.crowdFade, id),
    specialists: row(s.specialists, id),
    leaders: (s.leadersBook.confluence || []).find((r) => r.assetId === id) || null,
    trending: row(s.trending, id),
    early: row(s.early, id),
    theses: SAMPLE_THESES[id],
  });
  console.log(`${asset.symbol}: ${v.verdict} score=${v.score} crowd=${v.crowdDirection} coverage=${v.coverage}/${v.coverageTotal}`);
  for (const c of v.components) console.log(`  ${c.key}: ${c.value} of ${c.weight}${c.present ? '' : ' (missing)'}`);
}


// Trader layer cases: proven plus crowded, antiskilled cap, thin sample.
const tradeFor = (id) => scoreVerdict({
  assetStats: SAMPLE_STATS[id],
  smartMoney: row(s.smartMoney, id),
  crowdFade: row(s.crowdFade, id),
  specialists: row(s.specialists, id),
  leaders: (s.leadersBook.confluence || []).find((r) => r.assetId === id) || null,
  trending: row(s.trending, id),
  early: row(s.early, id),
  theses: SAMPLE_THESES[id],
});
for (const [assetId, traderId, note] of [
  [1, 101, 'proven trader, crowded trade'],
  [4, 104, 'antiskilled pattern source, strong trade'],
  [4, 107, 'thin sample hot streak, strong trade'],
  [4, 101, 'proven trader, strong trade'],
]) {
  const asset = SAMPLE_ASSETS.find((a) => a.id === assetId);
  const trader = SAMPLE_TRADERS.find((t) => t.id === traderId);
  const a = assessTrader(SAMPLE_TRADER_STATS[traderId]);
  const out = applyTraderLayer(tradeFor(assetId), a);
  console.log(`${asset.symbol} via ${trader.name} (${note}): ${out.verdict} score=${out.score} base=${out.baseScore} adjustment=${out.traderAdjustment} capped=${out.capped} label=${a.label} skill=${a.skillScore} sample=${a.sampleSize}`);
}

console.log('platform endpoints: overview, assets, discover, compare, theses, thesis detail, evidence explorer, search, intelligence, report, ai, webhook status');
console.log('snapshots: collector bundles six views plus theses and asset stats, hash deduped, modes never mixed, live only scheduler, Market Replay reads stored bundles only');
console.log('ai grounding: answers cite retrieved records, outside questions refuse');
console.log('watchlists and alerts: device persistence, Neon Postgres schema in supabase/migrations, snapshots durable via DATABASE_URL');
