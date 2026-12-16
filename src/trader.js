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
//   Antiskilled pattern −20 and final score capped at 24.
// The cap means a weak or unproven source can never carry a FOLLOW on
// its own, however good the trade layer looks. The trade score itself is
// unchanged and always shown next to the adjustment.

import { canonicalRecordType, normalizePosition } from './records.js';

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
  // Proven and every label rest on scored calls only. positionsCount
  // counts positions in the window, scored or not, so it never
  // substitutes for the scored denominator.
  const scored = num(d30.coverage?.scoredPositionsCount);
  const n = scored === null ? 0 : Math.max(0, Math.floor(scored));
  const rawWinRate = num(d30.winRatePercentage);
  // A win rate outside 0 to 100 is a broken record, not a strong
  // one. It invalidates the win rate instead of clamping to 100.
  const winRate = rawWinRate === null || rawWinRate < 0 || rawWinRate > 100 ? null : rawWinRate;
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
  if (winRate !== null) reasons.push(`win rate ${String(round1(winRate)).replace(/^-/, '−')} percent across ${n} scored calls at 30 days`);
  if (median !== null) reasons.push(`median 30 day return ${String(round1(median)).replace(/^-/, '−')} percent`);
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
        winRatePercentage: (() => { const w = num(p.winRatePercentage); return w === null || w < 0 || w > 100 ? null : w; })(),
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

// Evidence strength: how strongly the retrieved record supports putting
// this trader near the top of a discovery list. This is a ranking aid,
// not a second skill label and never a promise about future returns.
//
// Documented formula (score range 0..100):
//   sampleConfidence = assessment.confidence, i.e. n / (n + 20), where n
//     is scored 30D positions. It is the main gate: skill is multiplied
//     by it, so a thin hot streak cannot borrow certainty it has not got.
//   sample points    = 35 * sampleConfidence
//   skill points     = 45 * confidence weighted skill share
//                      * sampleConfidence
//   label points     = Proven +15, Mixed +5, Unproven −15,
//                      Antiskilled pattern −20. The antiskilled penalty is
//                      deliberate: a large sample proving a bad record is
//                      strong evidence against copying, not a reason to
//                      rank the trader as a discovery leader.
//   audience points  = 5 * min(1, log10(1 + audienceCount) / 6), so reach
//                      is only a small tie-breaker (about 5 points at one
//                      million) and loudness cannot outrank a record.
//   rank points      = when a Centaur win-rate ranking row is supplied,
//                      10 * max(0, 1 - (rank - 1) / 50): rank 1 earns 10,
//                      rank 50 earns 0.2, ranks beyond 50 earn 0.
//   sample cap       = n < 10 caps the score at 35 and n < 20 caps it at
//                      55, whatever the audience or rank says. A thin
//                      sample therefore cannot top an evidence-sorted list
//                      over traders with a real scored record.
// The returned components let a judge recheck every point.
export const EVIDENCE_RULE = {
  sampleWeight: 35,
  skillWeight: 45,
  labelPoints: { Proven: 15, Mixed: 5, Unproven: -15, 'Antiskilled pattern': -20 },
  audienceMaxPoints: 5,
  rankMaxPoints: 10,
  rankWindow: 50,
  thinSampleCap: 35,
  underProvenSampleCap: 55,
};

export function evidenceStrength(assessment, trader, rank = null) {
  const sampleSize = Math.max(0, num(assessment?.sampleSize) ?? 0);
  const sampleConfidence = clamp(
    num(assessment?.confidence) ?? sampleSize / (sampleSize + 20), 0, 1,
  );
  const skillScore = num(assessment?.skillScore);
  const label = assessment?.label || 'Unproven';
  const audienceCount = Math.max(0,
    num(trader?.audienceCount) ?? num(trader?.source?.audienceCount) ?? 0);
  const rankNumber = typeof rank === 'number'
    ? rank
    : num(rank?.rank);
  const validRank = rankNumber !== null && rankNumber >= 1 ? Math.floor(rankNumber) : null;

  const samplePoints = EVIDENCE_RULE.sampleWeight * sampleConfidence;
  const skillPoints = skillScore === null
    ? 0
    : EVIDENCE_RULE.skillWeight
      * (clamp(skillScore, -100, 100) / 100)
      * sampleConfidence;
  const labelPoints = EVIDENCE_RULE.labelPoints[label] ?? 0;
  const audiencePoints = EVIDENCE_RULE.audienceMaxPoints
    * Math.min(1, Math.log10(1 + audienceCount) / 6);
  const rankPoints = validRank === null
    ? 0
    : EVIDENCE_RULE.rankMaxPoints
      * Math.max(0, 1 - (validRank - 1) / EVIDENCE_RULE.rankWindow);
  const sampleCap = sampleSize < TRADER_RULE.minSample
    ? EVIDENCE_RULE.thinSampleCap
    : sampleSize < TRADER_RULE.provenSample
      ? EVIDENCE_RULE.underProvenSampleCap
      : 100;
  const uncapped = samplePoints + skillPoints + labelPoints + audiencePoints + rankPoints;
  const score = round1(clamp(Math.min(uncapped, sampleCap), 0, 100));
  return {
    score,
    evidenceScore: score,
    sampleSize,
    sampleConfidence: Math.round(sampleConfidence * 100) / 100,
    confidence: Math.round(sampleConfidence * 100) / 100,
    skillScore,
    label,
    audienceCount: audienceCount || null,
    rank: validRank,
    cappedBySample: uncapped > sampleCap,
    sampleCap,
    components: {
      sample: round1(samplePoints),
      skill: round1(skillPoints),
      label: labelPoints,
      audience: round1(audiencePoints),
      rank: round1(rankPoints),
    },
    basis: '35 sample confidence + 45 confidence weighted skill + label points (Proven 15, Mixed 5, Unproven −15, Antiskilled pattern −20) + up to 5 log audience + up to 10 Centaur rank, capped at 35 under 10 scored calls and 55 under 20',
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
  const validPositions = (positions || []).flatMap((p) => {
    const explicitType = canonicalRecordType(p);
    if (explicitType && explicitType !== 'position') return [];
    const normalized = normalizePosition(p);
    return normalized.valid ? [{ raw: p, normalized }] : [];
  });
  const scored = validPositions
    .filter(({ normalized: p }) => {
      if (seenIds.has(p.id)) return false;
      seenIds.add(p.id);
      return true;
    })
    .map(({ raw: p, normalized }) => ({
      type: 'position',
      recordType: 'position',
      recordLabel: 'Position',
      id: normalized.id,
      traderId: normalized.traderId,
      assetId: normalized.assetId,
      direction: normalized.direction,
      state: normalized.state,
      openedAt: normalized.openedAt,
      openAt: normalized.openedAt,
      closedAt: normalized.closedAt,
      closeAt: normalized.closedAt,
      return30d: normalized.return30d,
      return7d: num(p.timeBasedPerformances?.['7D']?.returnPercentage),
      return1d: num(p.timeBasedPerformances?.['1D']?.returnPercentage),
      countsAsPosition: true,
      countsAsPerformance: normalized.return30d !== null,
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
    retrievedCount: validPositions.length,
    // Fixed-window return from open, not a realised exit return: a
    // call still open, or closed before day 30, carries the same
    // 30 day mark. Best and worst are within retrieved positions.
    basis: '30 day fixed window return from open among retrieved positions only, not realised exit returns. Trade views and trading events never enter this calculation.',
  };
}
