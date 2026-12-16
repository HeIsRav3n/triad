import { verdictMeaning } from './score.js';
import { verdictUpgrades } from './upgrades.js';
const plainNum = (v) => String(v ?? 'no data').replace(/^-/, '−');
const signedNum = (v) => `${Number(v) > 0 ? '+' : ''}${plainNum(v)}`;
const COMPONENT_LABELS = { smartMoney: 'Smart money', crowding: 'Crowding cost', specialists: 'Specialists', leaders: 'Leaders confluence', momentum: 'Momentum and timing', theses: 'Thesis balance' };
// TRIAD Intelligence report builder. Pure function over payloads the
// server already retrieved, so every factual line traces to a record.
// Sections separate Centaur records, calculated metrics and reading.
export function buildReport({ type = 'combined', mode = 'sample', verdict = null, trader = null, theses = [], generatedAt = new Date().toISOString() } = {}) {
  const asset = verdict?.asset || null;
  const v = verdict?.verdict || null;
  const titleAsset = asset ? `${asset.name} (${asset.ticker || asset.symbol})` : 'Market';
  const titles = {
    combined: `TRIAD Intelligence report, ${titleAsset}`,
    asset: `Asset intelligence report, ${titleAsset}`,
    positioning: `Positioning report, ${titleAsset}`,
    thesis: `Thesis research report, ${titleAsset}`,
    trader: trader ? `Trader performance report, ${trader.trader.name}` : 'Trader performance report',
  };
  const sections = [];
  // Report type filters sections: a positioning report does not pad
  // itself with thesis and trader sections, and a trader report
  // carries no asset verdict. Data limits always ride along.
  const wanted = {
    combined: null,
    asset: ['Verdict', 'Score components', 'Copy Cost Clock', 'Disagreement Map', 'Thesis Stress Test', 'Positioning records', 'Thesis records', 'Reading', 'Data limits'],
    positioning: ['Verdict', 'Copy Cost Clock', 'Disagreement Map', 'Positioning records', 'Reading', 'Data limits'],
    thesis: ['Verdict', 'Thesis Stress Test', 'Thesis records', 'Reading', 'Data limits'],
    trader: ['Trader records', 'Trader assessment', 'Reading', 'Data limits'],
  }[type] ?? null;
  const push = (heading, kind, lines) => {
    if (wanted && !wanted.includes(heading)) return;
    const clean = (lines || []).filter(Boolean);
    if (clean.length) sections.push({ heading, kind, lines: clean });
  };

  if (v) {
    push('Verdict', 'calculated', [
      `${v.verdict} with score ${plainNum(v.score)} of 100. Crowd direction ${v.crowdDirection || 'unclear'}. Coverage ${v.coverage} of ${v.coverageTotal} signals.`,
      `Reason: ${v.reason}.`,
      verdict.layers?.trade,
      verdict.layers?.thesis,
    ]);
    push('Score components', 'calculated', (v.components || []).map((c) =>
      `${COMPONENT_LABELS[c.key] || c.key}: ${c.present ? signedNum(c.value) : 'no data, scored zero'} of weight ${plainNum(c.weight)}.`));
  }
  if (verdict?.positioning) {
    const p = verdict.positioning;
    push('Positioning records', 'record', [
      `Tracked positioning reads ${p.label}: ${plainNum(p.longCount)} long and ${plainNum(p.shortCount)} short, ${plainNum(p.longPercentage)} percent long.`,
      verdict.topTraders?.long?.length ? `Top long traders: ${verdict.topTraders.long.map((t) => t.name).join(', ')}.` : null,
      verdict.topTraders?.short?.length ? `Top short traders: ${verdict.topTraders.short.map((t) => t.name).join(', ')}.` : null,
      verdict.specialists?.length ? `Asset specialists: ${verdict.specialists.map((s) => `${s.trader.name} at ${plainNum(s.winRatePercent)} percent win rate over ${plainNum(s.evaluatedCount)} evaluated calls`).join('; ')}.` : null,
    ]);
  }
  const allTheses = [...(verdict?.thesesFor || []), ...(verdict?.thesesAgainst || []), ...theses];
  const seen = new Set();
  const uniqueTheses = allTheses.filter((t) => !seen.has(t.id) && seen.add(t.id));
  if (uniqueTheses.length) {
    push('Thesis records', 'record', uniqueTheses.slice(0, 6).map((t) =>
      `${t.side === 'long' ? 'Bullish' : t.side === 'short' ? 'Bearish' : 'Mixed'}: ${t.title}. Importance ${plainNum(t.importance)}, ${plainNum(t.backerCount)} backers. Wrong if: ${t.wrongIf || 'not stated'}`));
  }
  if (trader && !trader.notFound) {
    const a = trader.assessment;
    push('Trader records', 'record', [
      ...a.windows.map((w) => `${w.window}: win rate ${plainNum(w.winRatePercentage)} percent, median return ${plainNum(w.medianReturnPercentage)} percent, scored calls ${plainNum(w.scoredPositionsCount)}.`),
      trader.bestCalls?.length ? `Best tracked position: ${trader.bestCalls[0].asset?.ticker || ''} ${trader.bestCalls[0].direction} at ${plainNum(trader.bestCalls[0].return30d)} percent over 30 days.` : null,
      trader.worstCalls?.length ? `Worst tracked position: ${trader.worstCalls[0].asset?.ticker || ''} ${trader.worstCalls[0].direction} at ${plainNum(trader.worstCalls[0].return30d)} percent over 30 days.` : null,
      trader.recordCounts ? `Retrieved records split into ${plainNum(trader.recordCounts.tradeViews)} trade views with no performance, ${plainNum(trader.recordCounts.tradingEvents)} trading events with ${plainNum(trader.recordCounts.confirmedTradingEvents)} confirmed, and ${plainNum(trader.recordCounts.positions)} positions. Only positions enter performance.` : null,
      trader.recordMethodology,
      trader.note,
    ]);
    push('Trader assessment', 'calculated', [
      `${trader.trader.name} reads ${a.label}, skill score ${plainNum(a.skillScore)}, confidence ${plainNum(Math.round((a.confidence || 0) * 100))} percent, on ${plainNum(a.sampleSize)} scored public calls. Label and skill are TRIAD calculations from the records above, formula in Settings.`,
    ]);
  }
  const upgrades = verdict ? (verdict.upgrades || verdictUpgrades(verdict)) : null;
  if (upgrades) {
    const clock = upgrades.copyCostClock;
    push('Copy Cost Clock', 'calculated', [
      clock.available
        ? `${clock.label} at decay score ${plainNum(clock.decayScore)} of 100. ${clock.headline} Newest timed record is ${clock.newest.ageLabel}, median record age is ${clock.medianAgeLabel}, across ${plainNum(clock.counts.timed)} timed records.`
        : clock.headline,
      clock.methodology,
    ]);
    const map = upgrades.disagreementMap;
    push('Disagreement Map', 'calculated', [
      map.available ? `Tension ${plainNum(map.tension)} of 100, zone ${map.zone}. ${map.headline}` : map.headline,
      ...map.voices.map((voice) => `${voice.name}: ${voice.direction}. ${voice.detail}`),
      map.methodology,
    ]);
    const stress = upgrades.stressTest;
    push('Thesis Stress Test', 'calculated', [
      stress.headline,
      ...stress.flips.map((flip) => flip.text),
      stress.methodology,
    ]);
  }
  push('Reading', 'interpretation', [
    v && v.verdict === 'FADE' ? verdictMeaning('FADE') : null,
    v && v.verdict === 'FOLLOW' ? verdictMeaning('FOLLOW') : null,
    v && v.verdict === 'NO EDGE' ? verdictMeaning('NO EDGE') : null,
    'Watch for specialist exits, a flip in smart money direction, and thesis backers dropping away. Any of those changes this reading.',
  ]);
  push('Data limits', 'method', [
    mode === 'sample' ? 'Sample data is on show. Numbers are fictional fixtures in documented Centaur shapes, not live records.' : 'Live Centaur records, retrieved server side at generation time.',
    'Centaur measures public calls from tracked traders, not full brokerage records. Positioning describes where traders stand, it does not guarantee future returns.',
    'Coverage means how many of the six checks had data. Missing signals score zero and are named in the component list. Fewer than two checks with data always reads NO EDGE.',
    'This report is positioning research, not financial advice.',
  ]);

  const traderIdentity = trader && !trader.notFound ? {
    name: trader.trader?.name || trader.identity?.displayName || null,
    slug: trader.trader?.slug || trader.identity?.slug || null,
    displayName: trader.trader?.displayName || trader.identity?.displayName || null,
    handle: trader.trader?.handle || trader.identity?.handle || null,
    platform: trader.trader?.platform || trader.identity?.sourcePlatform || null,
    audienceCount: trader.trader?.audienceCount ?? trader.identity?.audienceCount ?? null,
    avatarUrl: trader.trader?.avatarUrl || trader.identity?.avatarUrl || null,
    profileUrl: trader.trader?.profileUrl || trader.identity?.profileUrl || null,
    linkedAccounts: trader.trader?.linkedAccounts || trader.identity?.linkedAccounts || null,
  } : null;
  return {
    type,
    trader: traderIdentity,
    title: titles[type] || titles.combined,
    mode,
    generatedAt,
    asset,
    verdict: v ? { word: v.verdict, score: v.score, coverage: v.coverage, coverageTotal: v.coverageTotal } : null,
    sections,
    upgrades,
    layers: {
      verified: 'Verified source data: Centaur records as retrieved, with source links where the shape carries them.',
      calculated: 'Calculated metrics: TRIAD formula outputs. Weights, thresholds and the trader rule are published below and in Settings.',
      interpretation: 'AI interpretation: the Reading section. Grounded in the records above, labelled interpretation, not fact.',
    },
    methodology: 'Verdict weights: smart money 30, crowding 25, specialists 20, leaders 10, momentum 10, theses 5. Trader layer: proven adds 10, unproven subtracts 8 and caps at 24, antiskilled pattern subtracts 20 with the same cap.',
  };
}
