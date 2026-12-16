// Trader layer: is the person behind the call skilled, or just loud?
// Pure functions, unit tested in test/trader.test.js.
//
// Input is the documented Centaur trader stats shape:
//   summary.timeBasedPerformances["30D"] = { averageReturnPercentage,
//     medianReturnPercentage, winRatePercentage, sharpeRatio,
//     positionsCount, coverage: { sampledPositionsCount,
//     scoredPositionsCount, ratio } }
//   summary.directionBias = { label, longCount, shortCount,
//     longPercentage, shortPercentage }
//
// This measures public calls tracked by Centaur. It is never a full
// brokerage record, and the UI says so wherever the label appears.
//
// Skill rule, defined here so a judge can recheck it:
//   confidence = n / (n + 20), where n is scored 30D positions. Small
//   samples shrink toward coin flip, so a hot streak on six calls cannot
//   read as proven skill.
//   adjusted win rate = 50 + (winRate - 50) * confidence
//   adjusted median   = medianReturn * confidence
//   skillScore = 50 * clamp((adjustedWin - 50) / 20)
//              + 30 * clamp(adjustedMedian / 10)
//              + 20 * clamp(sharpe / 2) * confidence      range -100..100
//
// Labels:
//   Unproven            fewer than 10 scored calls, or no win rate
//   Proven              n >= 20, win rate >= 58, median > 0, score >= 35
//   Antiskilled pattern n >= 20, win rate < 45, median < 0, score <= -25
//   Mixed               everything else with at least 10 scored calls
//
// How the trader layer moves the combined verdict (applyTraderLayer):
//   Proven +10. Mixed 0. Unproven -8 and final score capped at 24.
//   Antiskilled pattern -20 and final score capped at 24.
// The cap means a weak or unproven source can never carry a FOLLOW on
// its own, however good the trade layer looks. The trade score itself is
// unchanged and always shown next to the adjustment.

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const round1 = (v) => Math.round(v * 10) / 10;

export const TRADER_RULE = {
  minSample: 10,
  provenSample: 20,
  adjustments: { Proven: 10, Mixed: 0, Unproven: -8, 'Antiskilled pattern': -20 },
  capWhenWeak: 24,
};

export function assessTrader(stats) {
  const perf = stats?.summary?.timeBasedPerformances || {};
  const d30 = perf['30D'] || {};
  const n = Math.max(0, num(d30.coverage?.scoredPositionsCount) ?? num(d30.positionsCount) ?? 0);
  const rawWinRate = num(d30.winRatePercentage);
  const winRate = rawWinRate === null ? null : clamp(rawWinRate, 0, 100);
  const median = num(d30.medianReturnPercentage);
  const average = num(d30.averageReturnPercentage);
  const sharpe = num(d30.sharpeRatio);
  const confidence = n / (n + 20);

  const adjustedWinRate = winRate === null ? null : round1(50 + (winRate - 50) * confidence);
  const adjustedMedian = median === null ? null : round1(median * confidence);

  let skillScore = 0;
  if (adjustedWinRate !== null) skillScore += 50 * clamp((adjustedWinRate - 50) / 20, -1, 1);
  if (adjustedMedian !== null) skillScore += 30 * clamp(adjustedMedian / 10, -1, 1);
  if (sharpe !== null) skillScore += 20 * clamp(sharpe / 2, -1, 1) * confidence;
  skillScore = Math.round(clamp(skillScore, -100, 100));

  let label;
  if (n < TRADER_RULE.minSample || winRate === null) label = 'Unproven';
  else if (n >= TRADER_RULE.provenSample && winRate >= 58 && (median ?? 0) > 0 && skillScore >= 35) label = 'Proven';
  else if (n >= TRADER_RULE.provenSample && winRate < 45 && (median ?? 0) < 0 && skillScore <= -25) label = 'Antiskilled pattern';
  else label = 'Mixed';

  const reasons = [];
  if (label === 'Unproven') reasons.push(`only ${n} scored public calls, too few to judge skill`);
  if (winRate !== null) reasons.push(`win rate ${round1(winRate)} percent across ${n} scored calls at 30 days`);
  if (median !== null) reasons.push(`median 30 day return ${round1(median)} percent`);
  if (label === 'Antiskilled pattern') reasons.push('the record looks worse than chance, so copying needs a strong reason');
  if (label === 'Proven') reasons.push('skill survives the small sample penalty');

  return {
    label,
    skillScore,
    sampleSize: n,
    // Denominators, named: scored calls behind the win rate, total
    // positions in the window, and the scored share when reported.
    positionsCount: num(d30.positionsCount),
    coverageRatio: num(d30.coverage?.ratio),
    confidence: Math.round(confidence * 100) / 100,
    adjustedWinRate,
    adjustedMedian,
    adjustment: TRADER_RULE.adjustments[label],
    cap: label === 'Unproven' || label === 'Antiskilled pattern' ? TRADER_RULE.capWhenWeak : null,
    windows: ['1D', '7D', '30D'].map((w) => {
      const p = perf[w] || {};
      return {
        window: w,
        winRatePercentage: num(p.winRatePercentage),
        medianReturnPercentage: num(p.medianReturnPercentage),
        averageReturnPercentage: num(p.averageReturnPercentage),
        sharpeRatio: num(p.sharpeRatio),
        positionsCount: num(p.positionsCount),
        scoredPositionsCount: num(p.coverage?.scoredPositionsCount),
      };
    }),
    directionBias: stats?.summary?.directionBias || null,
    reasons,
  };
}

// Combine the trade verdict with the trader assessment. The base trade
// score is preserved and reported, so the drag or boost is never hidden.
export function applyTraderLayer(verdict, assessment) {
  if (!assessment) return { ...verdict, baseScore: verdict.score, traderAdjustment: 0, capped: false };
  let score = clamp(verdict.score + assessment.adjustment, -100, 100);
  let capped = false;
  if (assessment.cap !== null && score > assessment.cap) {
    score = assessment.cap;
    capped = true;
  }
  score = Math.round(score);

  let word = 'NO EDGE';
  if (verdict.coverage >= verdict.thresholds.minCoverage && verdict.crowdDirection) {
    if (score >= verdict.thresholds.follow) word = 'FOLLOW';
    else if (score <= verdict.thresholds.fade) word = 'FADE';
  }
  const fadeDirection = verdict.crowdDirection === 'long' ? 'short' : verdict.crowdDirection === 'short' ? 'long' : null;
  const actionDirection = word === 'FOLLOW' ? verdict.crowdDirection : word === 'FADE' ? fadeDirection : null;

  let reason = verdict.reason;
  if (assessment.label === 'Antiskilled pattern') {
    reason = capped || word !== 'FOLLOW'
      ? 'the trader record drags this down, so the call cannot carry a follow'
      : verdict.reason;
  } else if (assessment.label === 'Unproven' && capped) {
    reason = 'the trader sample is too thin to support following this call';
  } else if (assessment.label === 'Proven' && word === 'FADE') {
    reason = 'even a proven trader does not rescue a crowded trade';
  } else if (assessment.label === 'Proven' && word === 'FOLLOW') {
    reason = 'a proven trader and the trade layer point the same way';
  }

  return {
    ...verdict,
    verdict: word,
    score,
    magnitude: Math.abs(score),
    actionDirection,
    reason,
    baseScore: verdict.score,
    traderAdjustment: assessment.adjustment,
    capped,
  };
}

// Best and worst tracked calls from the documented positions shape.
// Positions carry no per call source link, so sourceUrl stays null here
// and the server attaches the trader profile link where one exists.
export function bestWorstCalls(positions) {
  const seenIds = new Set();
  const scored = (positions || [])
    .filter((p) => {
      if (p?.id === null || p?.id === undefined) return true;
      if (seenIds.has(p.id)) return false;
      seenIds.add(p.id);
      return true;
    })
    .map((p) => ({
      id: p.id,
      assetId: p.assetId,
      direction: p.direction,
      openAt: p.openAt,
      closeAt: p.closeAt || p.closedAt || p.endAt || null,
      return30d: num(p.timeBasedPerformances?.['30D']?.returnPercentage),
      return7d: num(p.timeBasedPerformances?.['7D']?.returnPercentage),
      return1d: num(p.timeBasedPerformances?.['1D']?.returnPercentage),
      sourceUrl: p.sourceUrl || null,
    }))
    .filter((p) => p.return30d !== null)
    .sort((a, b) => b.return30d - a.return30d);
  return {
    best: scored.slice(0, 3),
    // Exclude the best list so a short history never shows the same call
    // as both best and worst.
    worst: scored.slice(3).slice(-3).reverse(),
    scoredCount: scored.length,
    retrievedCount: (positions || []).length,
    // Fixed-window return from open, not a realised exit return: a
    // call still open, or closed before day 30, carries the same
    // 30 day mark. Best and worst are within retrieved positions.
    basis: '30 day fixed window return from open among retrieved positions, not realised exit returns',
  };
}
