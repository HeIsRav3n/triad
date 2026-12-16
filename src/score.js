// TRIAD verdict scoring. Pure functions, unit tested in test/score.test.js.
//
// The question: a loud crowd is positioned one way on an asset. Should you
// follow that crowd, fade it, or is there no edge?
//
// Score is signed from the crowd point of view, clamped to [-100, 100].
// Positive means following the crowd has support. Negative means fading the
// crowd has support. Six components, weights sum to 100:
//
//   smart money alignment   30  Centaur Smart Money vs Crowd
//   crowding penalty        25  Centaur Crowd Fade (always <= 0)
//   specialist cluster      20  Centaur Specialist Ideas
//   leaders confluence      10  Centaur Leaders Book confluence
//   momentum and earliness  10  Centaur Trending + Early Opportunities
//   thesis balance           5  Centaur Theses importance, long vs short
//
// A component with no data contributes 0 and is reported as missing, so a
// thin data verdict can never masquerade as a strong one. Coverage counts
// how many of the six components had data.
//
// Verdict thresholds: score >= 25 FOLLOW, score <= -25 FADE, else NO EDGE.
// If fewer than two components have data the verdict is NO EDGE with reason
// "insufficient data", whatever the arithmetic says.

export const WEIGHTS = {
  smartMoney: 30,
  crowding: 25,
  specialists: 20,
  leaders: 10,
  momentum: 10,
  theses: 5,
};

export const THRESHOLDS = { follow: 25, fade: -25, minCoverage: 2 };
export const VERDICT_MEANINGS = {
  FOLLOW: 'Evidence leans with the crowd, source checked.',
  FADE: 'Crowd looks crowded or late, evidence leans against copying.',
  'NO EDGE': 'No clear advantage. Evidence is balanced or too weak, so TRIAD refuses to push you either way.',
};
export const verdictMeaning = (verdict) => VERDICT_MEANINGS[verdict] || VERDICT_MEANINGS['NO EDGE'];

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

// Direction helpers. Centaur rows carry an explicit direction field, so we
// derive sign from direction and treat magnitudes as absolute values. That
// keeps the score correct whether netPercent arrives signed or unsigned.
export function signedByDirection(direction, magnitude) {
  const m = num(magnitude);
  if (m === null || !direction) return null;
  const abs = Math.abs(m);
  if (direction === 'long') return abs;
  if (direction === 'short') return -abs;
  return null;
}

// +1 when direction matches the crowd direction, -1 when opposite, 0 unknown.
function alignment(direction, crowdDirection) {
  if (!direction || !crowdDirection) return 0;
  if (direction === crowdDirection) return 1;
  if (direction === 'long' || direction === 'short') return -1;
  return 0;
}

// Decide which side is "the crowd". Preference order: asset stats market
// positioning, then Crowd Fade row, then Smart Money crowd side, then
// Trending, then Specialists, then Leaders confluence.
const validDirection = (d) => (d === 'long' || d === 'short' ? d : null);

export function crowdDirectionOf(input = {}) {
  const stats = input.assetStats?.summary?.marketPositioning;
  if (stats && validDirection(stats.label)) return stats.label;
  if (stats && num(stats.longCount) !== null && num(stats.shortCount) !== null) {
    if (stats.longCount > stats.shortCount) return 'long';
    if (stats.shortCount > stats.longCount) return 'short';
  }
  // An invalid direction string is not evidence of a crowd side.
  // Skip it and let a later valid view decide, never guess.
  for (const row of [input.crowdFade, input.smartMoney?.crowd, input.trending,
    input.specialists, input.leaders, input.early]) {
    const direction = validDirection(row?.direction);
    if (direction) return direction;
  }
  return null;
}

function smartMoneyComponent(row, crowdDirection) {
  if (!row?.smart) return null;
  const smartSigned = signedByDirection(row.smart.direction, row.smart.netPercent);
  if (smartSigned === null) return null;
  // Express smart positioning relative to the crowd side.
  const relative = crowdDirection === 'short' ? -smartSigned : smartSigned;
  // 40 percentage points of normalized net positioning saturates the
  // signal. The documented gap is reported in the detail but does not
  // scale the value: gap already contains the crowd side, so boosting
  // by it would count the crowd twice.
  const strength = clamp(relative / 40, -1, 1);
  const value = WEIGHTS.smartMoney * strength;
  return {
    value: round1(value),
    detail: {
      smartDirection: row.smart.direction,
      smartNetPercent: row.smart.netPercent,
      crowdDirection: row.crowd?.direction ?? null,
      crowdNetPercent: row.crowd?.netPercent ?? null,
      gap: row.gap ?? null,
    },
  };
}

function crowdingComponent(row, crowdDirection) {
  // Present only with its required fields: a valid direction, a
  // known crowd side to compare against, and a numeric net or
  // trader count. A row missing any of those is missing data,
  // not a zero penalty that inflates coverage.
  if (!row || !validDirection(row.direction) || !validDirection(crowdDirection)) return null;
  if (num(row.net) === null && num(row.traderCount) === null) return null;
  // Only penalize when the crowded side is the crowd side we would follow.
  if (alignment(row.direction, crowdDirection) !== 1) {
    return { value: 0, detail: { crowdedDirection: row.direction, note: 'crowding is on the other side' } };
  }
  const net = Math.abs(num(row.net) ?? num(row.traderCount) ?? 0);
  // Net 20 traders saturates. A crowded side already deep in profit is
  // more fragile, so open return above 10 percent adds up to 30 percent.
  let crowdedness = clamp(net / 20, 0, 1);
  const ret = num(row.openReturnPercent);
  if (ret !== null && ret > 10) crowdedness = clamp(crowdedness * (1 + clamp((ret - 10) / 100, 0, 0.3)), 0, 1);
  return {
    value: round1(-WEIGHTS.crowding * crowdedness),
    detail: {
      crowdedDirection: row.direction,
      net: row.net ?? null,
      traderCount: row.traderCount ?? null,
      openReturnPercent: row.openReturnPercent ?? null,
      fadeDirection: row.fadeDirection ?? null,
    },
  };
}

function specialistsComponent(row, crowdDirection) {
  if (!row) return null;
  const align = alignment(row.direction, crowdDirection);
  if (align === 0) return null;
  const count = num(row.traderCount) ?? (Array.isArray(row.specialists) ? row.specialists.length : 0);
  if (!(count > 0)) return null;
  const winRates = (row.specialists || []).map((s) => num(s.winRatePercent))
    .filter((v) => v !== null && v >= 0 && v <= 100);
  const avgWin = winRates.length ? winRates.reduce((a, b) => a + b, 0) / winRates.length : null;
  // Five specialists saturate the count term. Win rate scales quality
  // when the record carries it; without win rates the quality factor
  // is a neutral 0.75 and the detail says the average is missing
  // instead of inventing a 60 percent win rate.
  const quality = avgWin === null ? 0.75 : clamp(avgWin / 80, 0.5, 1);
  const strength = clamp(count / 5, 0, 1) * quality;
  return {
    value: round1(align * WEIGHTS.specialists * strength),
    detail: {
      direction: row.direction, traderCount: count,
      avgWinRatePercent: avgWin === null ? null : round1(avgWin),
      ...(avgWin === null ? { note: 'no specialist win rates in the record, neutral quality factor applied' } : {}),
    },
  };
}

function leadersComponent(row, crowdDirection) {
  if (!row) return null;
  const align = alignment(row.direction, crowdDirection);
  if (align === 0) return null;
  const count = num(row.traderCount) ?? Math.abs(num(row.netCount) ?? num(row.net) ?? 0);
  if (!(count > 0)) return null;
  const strength = clamp(count / 6, 0, 1);
  return {
    value: round1(align * WEIGHTS.leaders * strength),
    detail: { direction: row.direction, traderCount: count, netCount: row.netCount ?? null },
  };
}

function momentumComponent(trending, early, crowdDirection) {
  if (!trending && !early) return null;
  let value = 0;
  let informative = false;
  const detail = {};
  if (trending && validDirection(trending.direction) && num(trending.delta) !== null) {
    const align = alignment(trending.direction, crowdDirection);
    const delta = num(trending.delta);
    // Delta is the signed change in net positioning (long minus
    // short), verified against the sample shape. Growing net in the
    // crowd direction supports following; a shrinking crowd supports
    // fading. Delta of 10 saturates.
    if (align !== 0) informative = true;
    value += align * 6 * clamp(delta / 10, -1, 1);
    detail.trending = { direction: trending.direction, delta: trending.delta ?? null, netNow: trending.netNow ?? null };
  }
  if (early && validDirection(early.direction) && num(early.movementPercent) !== null) {
    const align = alignment(early.direction, crowdDirection);
    // Lightly held and already moving in the crowd direction means
    // the trade is early, not crowded. Movement is signed price
    // movement: it only supports the early side when the price moved
    // that way, and scales with size. Movement is a required field:
    // without it this row carries no momentum information.
    const movement = num(early.movementPercent);
    let earlyValue = 0;
    if (align !== 0) {
      informative = true;
      const movedWithSide = early.direction === 'long' ? movement > 0 : movement < 0;
      earlyValue = align * 4 * clamp(Math.abs(movement) / 10, 0.25, 1) * (movedWithSide ? 1 : -1);
    }
    value += earlyValue;
    detail.early = {
      direction: early.direction,
      traderCount: early.traderCount ?? null,
      movementPercent: early.movementPercent ?? null,
    };
  }
  // Rows whose direction cannot be aligned with the crowd carry no
  // momentum information, so they do not count toward coverage.
  if (!informative) return null;
  return { value: round1(clamp(value, -WEIGHTS.momentum, WEIGHTS.momentum)), detail };
}

function thesesComponent(theses, crowdDirection) {
  if (!Array.isArray(theses) || theses.length === 0 || !validDirection(crowdDirection)) return null;
  // One thesis, one vote: duplicate ids (merged or repeated records)
  // keep only their strongest importance instead of double counting.
  const byId = new Map();
  const anonymous = [];
  for (const t of theses) {
    if (t?.id === null || t?.id === undefined) { anonymous.push(t); continue; }
    const prev = byId.get(t.id);
    if (!prev || (num(t.importance) ?? 0) > (num(prev.importance) ?? 0)) byId.set(t.id, t);
  }
  let longImp = 0;
  let shortImp = 0;
  let otherImp = 0;
  for (const t of [...byId.values(), ...anonymous]) {
    const imp = Math.max(0, num(t.importance) ?? 0);
    if (t.side === 'long') longImp += imp;
    else if (t.side === 'short') shortImp += imp;
    else otherImp += imp;
  }
  const total = longImp + shortImp;
  if (total <= 0) return null;
  const balance = (longImp - shortImp) / total; // -1..1, positive is long
  const relative = crowdDirection === 'short' ? -balance : balance;
  return {
    value: round1(WEIGHTS.theses * relative),
    detail: {
      longImportance: round1(longImp), shortImportance: round1(shortImp),
      // Both-sided theses sit outside the long/short balance; their
      // weight is named instead of silently dropped.
      otherSideImportance: round1(otherImp),
      thesesCounted: byId.size + anonymous.length,
    },
  };
}

const round1 = (v) => Math.round(v * 10) / 10;

// input: { assetStats, smartMoney, crowdFade, specialists, leaders,
//          trending, early, theses } where each signal is the row for this
// asset from the matching Centaur Position Intelligence view, or null.
export function scoreVerdict(input = {}) {
  const crowdDirection = crowdDirectionOf(input);
  const parts = {
    smartMoney: smartMoneyComponent(input.smartMoney, crowdDirection),
    crowding: crowdingComponent(input.crowdFade, crowdDirection),
    specialists: specialistsComponent(input.specialists, crowdDirection),
    leaders: leadersComponent(input.leaders, crowdDirection),
    momentum: momentumComponent(input.trending, input.early, crowdDirection),
    theses: thesesComponent(input.theses, crowdDirection),
  };
  const components = Object.entries(parts).map(([key, part]) => ({
    key,
    weight: WEIGHTS[key],
    value: part ? part.value : 0,
    present: Boolean(part),
    detail: part ? part.detail : null,
  }));
  const coverage = components.filter((c) => c.present).length;
  const raw = components.reduce((sum, c) => sum + c.value, 0);
  const score = Math.round(clamp(raw, -100, 100));

  let verdict = 'NO EDGE';
  let reason = 'signals are balanced or too weak to act on';
  if (!crowdDirection) {
    reason = 'no crowd positioning found for this asset';
  } else if (coverage < THRESHOLDS.minCoverage) {
    reason = 'insufficient data to call it';
  } else if (score >= THRESHOLDS.follow) {
    verdict = 'FOLLOW';
    reason = 'smart money and specialists back the crowd and it is not crowded yet';
  } else if (score <= THRESHOLDS.fade) {
    verdict = 'FADE';
    reason = 'the crowd is crowded and stronger money is positioned against it';
  }

  const fadeDirection = crowdDirection === 'long' ? 'short' : crowdDirection === 'short' ? 'long' : null;
  const actionDirection = verdict === 'FOLLOW' ? crowdDirection : verdict === 'FADE' ? fadeDirection : null;

  return {
    verdict,
    score,
    magnitude: Math.abs(score),
    crowdDirection,
    actionDirection,
    coverage,
    coverageTotal: components.length,
    reason,
    components,
    thresholds: THRESHOLDS,
    weights: WEIGHTS,
  };
}
