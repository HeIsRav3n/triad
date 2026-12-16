// TRIAD product calculations: Trader DNA, identity attribution,
// CrowdShift categories, Evidence Conflict Detector, Intelligence Graph
// construction and thesis development monitoring.
//
// Pure functions only. No fetching, no invented records. Every function
// takes retrieved Centaur-shaped records (as shaped by src/server.js)
// and returns calculated output plus an explicit `insufficient` list
// naming what the records cannot support. Nothing here is a
// recommendation: categories and conflicts describe positioning and
// evidence, they never say buy, sell, follow or fade. The FOLLOW /
// FADE / NO EDGE verdict stays in src/score.js.
//
// Layer discipline: inputs are verified source data, everything
// returned here is a calculated metric, and the UI badges it that way.
// The same file is served to the browser at /product.js so the UI and
// the unit tests run identical calculations.

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const round1 = (v) => Math.round(v * 10) / 10;
const round2 = (v) => Math.round(v * 100) / 100;
const DAY_MS = 86_400_000;
const plainNum = (v) => String(v ?? 'no data').replace(/^-/, '−');
const signedNum = (v) => `${Number(v) > 0 ? '+' : ''}${plainNum(v)}`;
const plainDate = (v) => { const t = v ? Date.parse(v) : NaN; return Number.isFinite(t) ? new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(t)) : 'date unavailable'; };
const parseTime = (v) => {
  const t = v ? Date.parse(v) : NaN;
  return Number.isFinite(t) ? t : null;
};
const median = (xs) => {
  if (!xs.length) return null;
  const sorted = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};

export const PRODUCT_RULES = {
  dna: {
    minPositionsForFrequency: 3,
    minSpanDaysForFrequency: 7,
    minClosedForDuration: 3,
    directionLeanPercent: 65,
    concentratedTopSharePercent: 50,
    concentratedHhi: 0.35,
    diversifiedHhi: 0.18,
    stableWinRateRangePoints: 10,
  },
  crowd: {
    strongNetMagnitude: 10,
    disagreementGap: 25,
    fadeOpenReturnPercent: 10,
    significantNetDelta: 4,
    significantMovementPercent: 10,
  },
  conflict: {
    oneSidedPositioningPercent: 60,
    narrativeDominancePercent: 50,
    conflictingThesisSharePercent: 35,
    staleSupportDays: 30,
  },
  thesis: {
    freshSupportDays: 7,
    coolingSupportDays: 30,
    concentratedBackerSharePercent: 40,
  },
  graph: { maxTraders: 10, maxTheses: 6, maxEvidence: 6 },
};

// ---------------------------------------------------------------------
// Trader identity attribution
// ---------------------------------------------------------------------
// Attribution is only what the record carries. Verified ownership is
// reported solely when the record explicitly says so (a boolean
// verified / ownershipVerified field); a handle, audience or profile
// link never implies ownership. Linked accounts are listed solely
// when the record carries them; same name or handle on another
// platform is never assumed to be the same person.
export function identityAttribution(identity = {}) {
  const t = identity || {};
  const explicitVerified = typeof t.verifiedOwnership === 'boolean'
    ? t.verifiedOwnership
    : typeof t.verified === 'boolean' ? t.verified : null;
  const linked = Array.isArray(t.linkedAccounts)
    ? t.linkedAccounts.filter((a) => a && typeof a === 'object').map((a) => ({
      platform: a.platform || a.sourcePlatform || null,
      displayName: a.displayName || a.name || null,
      handle: a.handle || null,
      profileUrl: typeof (a.profileUrl || a.url) === 'string' && /^https:\/\//.test(a.profileUrl || a.url) ? (a.profileUrl || a.url) : null,
      audienceCount: num(a.audienceCount),
    }))
    : null;
  return {
    centaurId: t.centaurId ?? t.id ?? null,
    name: t.name || null,
    slug: t.slug || null,
    sourcePlatform: t.sourcePlatform || t.platform || null,
    handle: t.handle || null,
    displayName: t.displayName || null,
    sourceIdentityId: t.sourceIdentityId || null,
    // Only HTTPS profile links are carried through: a javascript: or
    // data: URL from an upstream record must never become a link.
    profileUrl: typeof t.profileUrl === 'string' && /^https:\/\//.test(t.profileUrl) ? t.profileUrl : null,
    audienceCount: num(t.audienceCount),
    verifiedOwnership: explicitVerified,
    verifiedOwnershipLabel: explicitVerified === true
      ? 'Verified ownership stated in the record'
      : explicitVerified === false
        ? 'Record states ownership is not verified'
        : 'Verified ownership unknown. The retrieved record does not state it.',
    linkedAccounts: linked,
    linkedAccountsLabel: linked
      ? `${linked.length} linked account${linked.length === 1 ? '' : 's'} stated in the record`
      : 'No linked accounts in the retrieved record. Accounts elsewhere are never assumed to be this trader.',
  };
}

// ---------------------------------------------------------------------
// Trader DNA
// ---------------------------------------------------------------------
// Inputs (all optional, absence is reported, never filled in):
//   positions: retrieved tracked positions [{ assetTicker, assetName,
//     direction, openAt, closeAt, return30d }] (server caps the read)
//   assetFocus: Centaur asset focus [{ assetTicker, positionsCount,
//     sharePercentage }] from trader stats summary
//   directionBias: { label, longCount, shortCount, longPercentage,
//     shortPercentage } from trader stats summary
//   windows: assessment windows [{ window, winRatePercentage,
//     medianReturnPercentage, scoredPositionsCount }]
//   sampleSize: scored public calls behind the skill label
//
// Concentration is position-count concentration. Records carry no
// position sizes, so capital exposure cannot be calculated and the
// output says so. Duration needs close timestamps; open timestamps
// alone cannot support it.
export function traderDna(input = {}) {
  const rules = PRODUCT_RULES.dna;
  const positions = Array.isArray(input.positions) ? input.positions : [];
  const assetFocus = Array.isArray(input.assetFocus) ? input.assetFocus : [];
  const bias = input.directionBias || null;
  const windows = Array.isArray(input.windows) ? input.windows : [];
  const insufficient = [];

  // Preferred assets: Centaur asset focus when present (it covers the
  // full tracked history), otherwise counts among retrieved positions,
  // labelled with that smaller basis.
  let preferredAssets = [];
  let preferredBasis = null;
  const focusRows = assetFocus
    .filter((f) => f && (f.assetTicker || f.ticker))
    .map((f) => ({
      ticker: f.assetTicker || f.ticker,
      slug: f.assetSlug || f.slug || null,
      name: f.assetName || f.name || null,
      positionsCount: num(f.positionsCount),
      sharePercentage: num(f.sharePercentage),
    }))
    .sort((a, b) => (b.sharePercentage ?? b.positionsCount ?? 0) - (a.sharePercentage ?? a.positionsCount ?? 0));
  if (focusRows.length) {
    preferredAssets = focusRows.slice(0, 5);
    preferredBasis = 'Centaur asset focus from trader stats';
  } else if (positions.length) {
    const counts = new Map();
    for (const p of positions) {
      const ticker = p.assetTicker || p.asset?.ticker || p.ticker;
      if (!ticker) continue;
      const row = counts.get(p.assetId ?? ticker) || { ticker, slug: p.assetSlug || p.asset?.slug || null, name: p.assetName || p.asset?.name || null, positionsCount: 0 };
      row.positionsCount += 1;
      counts.set(p.assetId ?? ticker, row);
    }
    const counted = [...counts.values()].reduce((a, r) => a + r.positionsCount, 0);
    preferredAssets = [...counts.values()]
      .map((r) => ({ ...r, sharePercentage: round1((r.positionsCount / counted) * 100) }))
      .sort((a, b) => b.positionsCount - a.positionsCount)
      .slice(0, 5);
    preferredBasis = counted === positions.length
      ? `counts among ${positions.length} retrieved positions only`
      : `counts among ${counted} retrieved positions with an asset named, of ${positions.length} retrieved`;
  }
  if (!preferredAssets.length) {
    insufficient.push('Preferred assets: no asset focus and no retrieved positions in the record.');
  }

  // Frequency from retrieved position open times. A short observed
  // span cannot support a rate, so it reads insufficient instead.
  const openTimes = positions.map((p) => parseTime(p.openAt)).filter((t) => t !== null).sort((a, b) => a - b);
  let frequency = null;
  if (openTimes.length >= rules.minPositionsForFrequency) {
    const spanDays = (openTimes[openTimes.length - 1] - openTimes[0]) / DAY_MS;
    if (spanDays >= rules.minSpanDaysForFrequency) {
      frequency = {
        retrievedPositions: openTimes.length,
        spanDays: round1(spanDays),
        per30Days: round1((openTimes.length / spanDays) * 30),
        firstOpenAt: new Date(openTimes[0]).toISOString(),
        lastOpenAt: new Date(openTimes[openTimes.length - 1]).toISOString(),
      };
    }
  }
  if (!frequency) {
    insufficient.push(`Trading frequency: needs at least ${rules.minPositionsForFrequency} retrieved positions spanning ${rules.minSpanDaysForFrequency} days. Retrieved ${openTimes.length} dated positions.`);
  }

  // Direction tendency from the stats direction bias when present,
  // otherwise from retrieved position directions.
  let direction = null;
  if (bias && num(bias.longPercentage) !== null) {
    direction = {
      longPercentage: round1(bias.longPercentage),
      shortPercentage: num(bias.shortPercentage) === null ? round1(100 - bias.longPercentage) : round1(bias.shortPercentage),
      longCount: num(bias.longCount),
      shortCount: num(bias.shortCount),
      basis: 'Centaur direction bias from trader stats',
    };
  } else {
    const longs = positions.filter((p) => p.direction === 'long').length;
    const shorts = positions.filter((p) => p.direction === 'short').length;
    if (longs + shorts > 0) {
      direction = {
        longPercentage: round1((longs / (longs + shorts)) * 100),
        shortPercentage: round1((shorts / (longs + shorts)) * 100),
        longCount: longs,
        shortCount: shorts,
        basis: `directions among ${longs + shorts} retrieved positions`,
      };
    }
  }
  if (direction) {
    direction.label = direction.longPercentage >= rules.directionLeanPercent
      ? 'Long leaning'
      : direction.shortPercentage >= rules.directionLeanPercent
        ? 'Short leaning'
        : 'Two sided';
  } else {
    insufficient.push('Direction tendency: no direction bias and no directed retrieved positions.');
  }

  // Exposure concentration: Herfindahl index over asset shares.
  // Shares come from asset focus when it covers a stated share, else
  // from retrieved position counts. Position counts, never capital:
  // the records carry no position sizes.
  let concentration = null;
  const focusShares = focusRows.map((f) => num(f.sharePercentage)).filter((v) => v !== null);
  if (focusShares.length && focusShares.reduce((a, b) => a + b, 0) > 0) {
    // Stated shares may cover only part of the history. The unstated
    // remainder stays as one residual bucket instead of renormalising
    // a single 50 percent row into a false HHI of 1.
    const total = focusShares.reduce((a, b) => a + b, 0);
    const residual = Math.max(0, 100 - total);
    const shares = [...focusShares, ...(residual > 0 ? [residual] : [])].map((v) => v / 100);
    concentration = {
      hhi: round2(shares.reduce((a, s) => a + s * s, 0)),
      topSharePercentage: round1(Math.max(...focusShares)),
      assetCount: focusRows.length + (residual > 0 ? 1 : 0),
      basis: residual > 0
        ? `Centaur asset focus shares covering ${round1(total)} percent, remainder kept as one residual bucket`
        : 'Centaur asset focus shares',
    };
  } else if (positions.length >= 3) {
    const counts = new Map();
    for (const p of positions) {
      const ticker = p.assetTicker || p.asset?.ticker || p.ticker;
      if (ticker) counts.set(ticker, (counts.get(ticker) || 0) + 1);
    }
    if (counts.size) {
      const counted = [...counts.values()].reduce((a, c) => a + c, 0);
      const shares = [...counts.values()].map((c) => c / counted);
      concentration = {
        hhi: round2(shares.reduce((a, s) => a + s * s, 0)),
        topSharePercentage: round1(Math.max(...shares) * 100),
        assetCount: counts.size,
        basis: counted === positions.length
          ? `position counts among ${positions.length} retrieved positions`
          : `position counts among ${counted} retrieved positions with an asset named, of ${positions.length} retrieved`,
      };
    }
  }
  if (concentration) {
    concentration.label = concentration.topSharePercentage >= rules.concentratedTopSharePercent
      || concentration.hhi >= rules.concentratedHhi
      ? 'Concentrated'
      : concentration.hhi <= rules.diversifiedHhi ? 'Diversified' : 'Moderate';
    concentration.note = 'Position count concentration only. Records carry no position sizes, so capital exposure is not calculable.';
  } else {
    insufficient.push('Exposure concentration: no asset focus shares and fewer than 3 retrieved positions.');
  }

  // Consistency across the 1D / 7D / 30D windows: win rate spread and
  // whether median returns agree in sign. Descriptive, not a score.
  const winRates = windows.map((w) => num(w.winRatePercentage)).filter((v) => v !== null);
  const medians = windows.map((w) => num(w.medianReturnPercentage)).filter((v) => v !== null);
  let consistency = null;
  if (winRates.length >= 2) {
    const range = round1(Math.max(...winRates) - Math.min(...winRates));
    const signsAgree = medians.length >= 2 && medians.every((m) => m > 0) || medians.length >= 2 && medians.every((m) => m < 0);
    consistency = {
      windowsUsed: winRates.length,
      winRateRangePoints: range,
      medianSignsAgree: medians.length >= 2 ? signsAgree : null,
      label: range <= rules.stableWinRateRangePoints && signsAgree
        ? 'Stable across windows'
        : range > rules.stableWinRateRangePoints * 2 || (medians.length >= 2 && !signsAgree)
          ? 'Uneven across windows'
          : 'Mixed across windows',
    };
  } else {
    insufficient.push('Consistency: fewer than two scored windows in the record.');
  }

  // Holding duration only where close timestamps exist.
  const durations = positions
    .map((p) => {
      const open = parseTime(p.openAt);
      const close = parseTime(p.closeAt || p.closedAt || p.endAt);
      return open !== null && close !== null && close >= open ? (close - open) / DAY_MS : null;
    })
    .filter((v) => v !== null);
  let duration = null;
  if (durations.length >= rules.minClosedForDuration) {
    duration = {
      closedPositions: durations.length,
      medianDays: round1(median(durations)),
      basis: 'close minus open timestamps on retrieved positions',
    };
  } else {
    insufficient.push(`Holding duration: retrieved positions carry ${durations.length} close timestamps, fewer than the ${rules.minClosedForDuration} needed. Open times alone cannot support a duration.`);
  }

  return {
    preferredAssets,
    preferredBasis,
    frequency,
    direction,
    concentration,
    consistency,
    duration,
    basis: {
      retrievedPositions: positions.length,
      scoredSampleSize: num(input.sampleSize),
      note: 'DNA describes tracked public calls in the retrieved records, not a full brokerage record.',
    },
    methodology: 'Preferred assets and direction come from Centaur trader stats when present, otherwise from retrieved position counts with the basis stated. Frequency is retrieved positions per 30 days over the observed open time span. Concentration is a Herfindahl index over position count shares. Consistency compares win rates and median signs across scored windows. Duration uses close timestamps only.',
    insufficient,
  };
}

// ---------------------------------------------------------------------
// CrowdShift categories
// ---------------------------------------------------------------------
// Input is the overview payload rows per Position Intelligence view:
// { crowded, disagreement, trending, specialists, leaders, early },
// each row { asset: { ticker, name }, direction, net, delta, gap,
// smartDirection, crowdDirection, verdict, score, traderCount,
// movementPercent, openReturnPercent, specialistCount, leaderNet }.
//
// Rules (thresholds in PRODUCT_RULES.crowd, all descriptive):
//   strongBullish / strongBearish: a crowded, trending or leaders row
//     in that direction with |net| at or above strongNetMagnitude.
//   disagreements: Smart Money vs Crowd rows where the directions
//     differ, or the gap reaches disagreementGap.
//   crowded: membership of the Crowd Fade view itself.
//   potentialFades: crowded rows where the quick verdict reads FADE,
//     smart money stands opposite the crowd, or open return reaches
//     fadeOpenReturnPercent while |net| is strong. A calculation
//     flag for research, never a recommendation to fade.
//   significantChanges: trending |delta| at or above
//     significantNetDelta, or early movement at or above
//     significantMovementPercent.
// Every entry carries the reasons and the views it came from, so a
// reader can recheck the category against the records.
export function crowdShiftCategories(overview = {}) {
  const rules = PRODUCT_RULES.crowd;
  const views = {
    crowded: overview.crowded || [],
    disagreement: overview.disagreement || [],
    trending: overview.trending || [],
    specialists: overview.specialists || [],
    leaders: overview.leaders || [],
    early: overview.early || [],
  };
  // Keyed by asset id when the row carries one: two different assets
  // can share a ticker across classes, and merging them would mix
  // views, reasons and verdicts from different markets.
  const byTicker = new Map();
  const entryFor = (row) => {
    const ticker = row.asset?.ticker;
    if (!ticker) return null;
    const key = row.asset?.id !== null && row.asset?.id !== undefined ? `id:${row.asset.id}` : `ticker:${ticker}`;
    if (!byTicker.has(key)) {
      byTicker.set(key, {
        ticker,
        slug: row.asset?.slug || null,
        assetClass: row.asset?.assetClass || null,
        assetId: row.asset?.id ?? null,
        name: row.asset?.name || ticker,
        views: [],
        rows: {},
        reasons: { strongBullish: [], strongBearish: [], disagreements: [], crowded: [], potentialFades: [], significantChanges: [] },
      });
    }
    return byTicker.get(key);
  };
  for (const [view, rows] of Object.entries(views)) {
    for (const row of rows) {
      const entry = entryFor(row);
      if (!entry) continue;
      if (!entry.views.includes(view)) entry.views.push(view);
      entry.rows[view] = row;
    }
  }

  const categories = {
    strongBullish: [], strongBearish: [], disagreements: [],
    crowded: [], potentialFades: [], significantChanges: [],
  };
  for (const entry of byTicker.values()) {
    for (const view of ['crowded', 'trending', 'leaders']) {
      const row = entry.rows[view];
      if (!row || num(row.net) === null || !row.direction) continue;
      if (Math.abs(row.net) >= rules.strongNetMagnitude) {
        const key = row.direction === 'long' ? 'strongBullish' : row.direction === 'short' ? 'strongBearish' : null;
        if (key) entry.reasons[key].push(`${view} view: ${row.direction} net ${plainNum(row.net)}, at or above the ${rules.strongNetMagnitude} threshold`);
      }
    }
    const dis = entry.rows.disagreement;
    if (dis && ((dis.smartDirection && dis.crowdDirection && dis.smartDirection !== dis.crowdDirection)
      || (num(dis.gap) !== null && dis.gap >= rules.disagreementGap))) {
      entry.reasons.disagreements.push(`smart money ${dis.smartDirection || 'unclear'} against crowd ${dis.crowdDirection || 'unclear'}, gap ${plainNum(dis.gap)}`);
    }
    const crowdedRow = entry.rows.crowded;
    if (crowdedRow) {
      entry.reasons.crowded.push(`Crowd Fade view: crowded ${crowdedRow.direction || 'unclear'}, net ${plainNum(crowdedRow.net)}, open return ${plainNum(crowdedRow.openReturnPercent)} percent`);
      if (crowdedRow.verdict === 'FADE') {
        entry.reasons.potentialFades.push(`quick verdict reads FADE at score ${plainNum(crowdedRow.score)}`);
      }
      if (dis && dis.smartDirection && crowdedRow.direction && dis.smartDirection !== crowdedRow.direction) {
        entry.reasons.potentialFades.push(`smart money ${dis.smartDirection} stands opposite the crowded ${crowdedRow.direction} side`);
      }
      if (num(crowdedRow.openReturnPercent) !== null && num(crowdedRow.net) !== null
        && crowdedRow.openReturnPercent >= rules.fadeOpenReturnPercent
        && Math.abs(crowdedRow.net) >= rules.strongNetMagnitude) {
        entry.reasons.potentialFades.push(`open return ${plainNum(crowdedRow.openReturnPercent)} percent on net ${plainNum(crowdedRow.net)}, late and crowded by the stated thresholds`);
      }
    }
    const trendingRow = entry.rows.trending;
    if (trendingRow && num(trendingRow.delta) !== null && Math.abs(trendingRow.delta) >= rules.significantNetDelta) {
      entry.reasons.significantChanges.push(`net change ${signedNum(trendingRow.delta)} over seven days, at or above the ${rules.significantNetDelta} threshold`);
    }
    const earlyRow = entry.rows.early;
    if (earlyRow && num(earlyRow.movementPercent) !== null && Math.abs(earlyRow.movementPercent) >= rules.significantMovementPercent) {
      entry.reasons.significantChanges.push(`early movement ${plainNum(earlyRow.movementPercent)} percent with ${plainNum(earlyRow.traderCount)} traders`);
    }
    for (const key of Object.keys(categories)) {
      if (entry.reasons[key].length) {
        categories[key].push({
          ticker: entry.ticker,
          slug: entry.slug,
          assetClass: entry.assetClass,
          assetId: entry.assetId,
          name: entry.name,
          views: entry.views,
          reasons: entry.reasons[key],
          verdict: entry.rows.crowded?.verdict || entry.rows.trending?.verdict || null,
          score: entry.rows.crowded?.score ?? entry.rows.trending?.score ?? null,
        });
      }
    }
  }
  const insufficient = [];
  if (!byTicker.size) insufficient.push('No positioning rows in the retrieved records, so no categories can be calculated.');
  for (const [view, rows] of Object.entries(views)) {
    if (!rows.length) insufficient.push(`${view} view returned no rows in this read.`);
  }
  return {
    categories,
    counts: Object.fromEntries(Object.entries(categories).map(([k, v]) => [k, v.length])),
    methodology: `Strong direction needs |net| at or above ${rules.strongNetMagnitude} in the Crowd Fade, Trending or Leaders' Book view. Disagreement needs smart money opposite the crowd or a gap at or above ${rules.disagreementGap}. Crowded is Crowd Fade membership. Potential fades flag crowded rows with a FADE quick verdict, smart money opposite, or open return at or above ${rules.fadeOpenReturnPercent} percent on a strong net. Significant change needs a seven day net change of ${rules.significantNetDelta} or early movement of ${rules.significantMovementPercent} percent. Categories describe records for research. They are not recommendations.`,
    insufficient,
  };
}

// ---------------------------------------------------------------------
// Evidence Conflict Detector
// ---------------------------------------------------------------------
// Input: {
//   positioning: { label, longCount, shortCount, longPercentage,
//     shortPercentage } | null,
//   theses: [{ id, side, title, importance, backerCount,
//     lastSupportAt, backerDelta, previousBackerCount }],
//   smartMoney: raw Smart Money vs Crowd row | null,
//   specialists: { direction, traderCount } | null,
//   crowdDirection: 'long' | 'short' | null,
//   now: ISO string (injectable for tests)
// }
// Checks, each naming the records it rests on:
//   1. Positioning vs narrative: one sided positioning while the
//      importance weighted thesis narrative leans the other way.
//   2. Smart money vs crowd directions differ.
//   3. Specialists stand opposite the crowd direction.
//   4. Conflicting theses: both sides carry a material share of
//      importance weighted narrative.
//   5. Backers reducing: only when a record carries backerDelta or
//      previousBackerCount. Current counts alone cannot show a
//      reduction, so that check reads insufficient, never guessed.
//   6. Stale narrative: strongest thesis support older than the
//      stale threshold while positioning is one sided.
// A conflict is a research flag with records shown, not a trade call.
export function evidenceConflicts(input = {}) {
  const rules = PRODUCT_RULES.conflict;
  const now = parseTime(input.now) ?? Date.now();
  const positioning = input.positioning || null;
  const theses = Array.isArray(input.theses) ? input.theses : [];
  const conflicts = [];
  const checksRun = [];
  const insufficient = [];

  const longPct = num(positioning?.longPercentage);
  const crowdDirection = input.crowdDirection
    || (longPct === null ? null : longPct >= 50 ? 'long' : 'short');
  const oneSided = longPct !== null
    && Math.max(longPct, 100 - longPct) >= rules.oneSidedPositioningPercent;

  // One thesis, one vote, same rule as the verdict theses component.
  const deduped = [...new Map(theses.map((t) => [t?.id ?? Symbol(), t])).values()];
  const weighted = deduped.filter((t) => num(t.importance) !== null && (t.side === 'long' || t.side === 'short'));
  const otherImportance = deduped
    .filter((t) => num(t.importance) !== null && t.side !== 'long' && t.side !== 'short')
    .reduce((a, t) => a + Math.max(0, t.importance), 0);
  const totalImportance = weighted.reduce((a, t) => a + Math.max(0, t.importance), 0);
  const sideImportance = (side) => weighted.filter((t) => t.side === side).reduce((a, t) => a + Math.max(0, t.importance), 0);
  const narrativeShare = totalImportance > 0
    ? {
        long: round1((sideImportance('long') / totalImportance) * 100),
        short: round1((sideImportance('short') / totalImportance) * 100),
        // Both-sided weight sits outside the long/short denominator;
        // named here so the shares are not read as covering it.
        otherSideImportance: round1(otherImportance),
      }
    : null;
  const strongest = [...weighted].sort((a, b) => b.importance - a.importance)[0] || null;

  // 1. Positioning vs narrative
  if (positioning && narrativeShare && crowdDirection) {
    checksRun.push('Positioning against importance weighted thesis narrative');
    const opposite = crowdDirection === 'long' ? 'short' : 'long';
    if (oneSided && narrativeShare[opposite] >= rules.narrativeDominancePercent) {
      conflicts.push({
        kind: 'positioning_vs_narrative',
        severity: 'high',
        title: `Crowd positioned ${crowdDirection}, narrative leans ${opposite}`,
        records: [
          `Positioning: ${positioning.longCount ?? 'no data'} long, ${positioning.shortCount ?? 'no data'} short (${longPct} percent long)`,
          `Thesis narrative by importance: ${narrativeShare.long} percent bullish, ${narrativeShare.short} percent bearish across ${weighted.length} ranked theses`,
          strongest ? `Strongest thesis: "${strongest.title}" (${strongest.side}, importance ${strongest.importance}, ${strongest.backerCount ?? 'no data'} backers)` : 'No ranked thesis returned',
        ],
      });
    }
  } else {
    insufficient.push('Positioning vs narrative: needs positioning percentages and at least one importance ranked thesis.');
  }

  // 2. Smart money vs crowd
  const smart = input.smartMoney;
  if (smart?.smart?.direction && smart?.crowd?.direction) {
    checksRun.push('Smart money direction against crowd direction');
    if (smart.smart.direction !== smart.crowd.direction) {
      conflicts.push({
        kind: 'smart_vs_crowd',
        severity: 'high',
        title: `Smart money ${smart.smart.direction}, crowd ${smart.crowd.direction}`,
        records: [
          `Smart money: ${plainNum(smart.smart.longs)} long, ${plainNum(smart.smart.shorts)} short, net ${plainNum(smart.smart.net)}`,
          `Crowd: ${plainNum(smart.crowd.longs)} long, ${plainNum(smart.crowd.shorts)} short, net ${plainNum(smart.crowd.net)}`,
          `Gap ${plainNum(smart.gap)} in the Smart Money vs Crowd view`,
        ],
      });
    }
  } else {
    insufficient.push('Smart money vs crowd: no Smart Money vs Crowd row for this asset in the retrieved records.');
  }

  // 3. Specialists vs crowd
  const specialists = input.specialists;
  if (specialists?.direction && crowdDirection) {
    checksRun.push('Specialist direction against crowd direction');
    if (specialists.direction !== crowdDirection) {
      conflicts.push({
        kind: 'specialists_vs_crowd',
        severity: 'medium',
        title: `Specialists ${specialists.direction}, crowd ${crowdDirection}`,
        records: [
          `Specialist Ideas view: ${specialists.traderCount ?? 'no data'} specialists positioned ${specialists.direction} on this asset`,
          `Crowd direction ${crowdDirection}${longPct !== null ? ` at ${longPct} percent long` : ''}`,
        ],
      });
    }
  } else {
    insufficient.push('Specialists vs crowd: no Specialist Ideas row for this asset, or crowd direction unclear.');
  }

  // 4. Conflicting theses
  if (narrativeShare) {
    checksRun.push('Bullish against bearish thesis narrative share');
    if (narrativeShare.long >= rules.conflictingThesisSharePercent
      && narrativeShare.short >= rules.conflictingThesisSharePercent) {
      const topOf = (side) => [...weighted].filter((t) => t.side === side).sort((a, b) => b.importance - a.importance)[0];
      const bull = topOf('long');
      const bear = topOf('short');
      conflicts.push({
        kind: 'conflicting_theses',
        severity: 'medium',
        title: 'Ranked theses argue both ways with material weight',
        records: [
          `Narrative share by importance: ${narrativeShare.long} percent bullish, ${narrativeShare.short} percent bearish`,
          bull ? `Strongest bullish: "${bull.title}" (importance ${bull.importance}, ${bull.backerCount ?? 'no data'} backers)` : 'No bullish thesis returned',
          bear ? `Strongest bearish: "${bear.title}" (importance ${bear.importance}, ${bear.backerCount ?? 'no data'} backers)` : 'No bearish thesis returned',
        ],
      });
    }
  } else {
    insufficient.push('Conflicting theses: no importance ranked theses returned for this asset.');
  }

  // 5. Backers reducing, only where the record carries history
  const withHistory = theses.filter((t) => num(t.backerDelta) !== null
    || (num(t.previousBackerCount) !== null && num(t.backerCount) !== null));
  if (withHistory.length) {
    checksRun.push('Backer count change where history is recorded');
    for (const t of withHistory) {
      const delta = num(t.backerDelta) ?? (t.backerCount - t.previousBackerCount);
      if (delta < 0) {
        conflicts.push({
          kind: 'backers_reducing',
          severity: 'medium',
          title: `Backers reducing on "${t.title}"`,
          records: [
            `Backer change ${plainNum(delta)} in the record, now ${plainNum(t.backerCount)} backers`,
            `Thesis side ${t.side || 'unclear'}, importance ${plainNum(t.importance)}`,
          ],
        });
      }
    }
  } else {
    insufficient.push('Backers reducing: retrieved records carry current backer counts only, no backer history, so a reduction cannot be shown or ruled out.');
  }

  // 6. Stale narrative under one sided positioning
  if (strongest && parseTime(strongest.lastSupportAt) !== null && oneSided) {
    checksRun.push('Strongest thesis support recency under one sided positioning');
    const ageDays = (now - parseTime(strongest.lastSupportAt)) / DAY_MS;
    if (ageDays > rules.staleSupportDays) {
      conflicts.push({
        kind: 'stale_narrative',
        severity: 'low',
        title: 'One sided positioning rests on a stale strongest thesis',
        records: [
          `Strongest thesis "${strongest.title}" last supported ${round1(ageDays)} days ago`,
          `Positioning ${longPct} percent long, one sided by the ${rules.oneSidedPositioningPercent} percent threshold`,
        ],
      });
    }
  } else if (strongest && parseTime(strongest.lastSupportAt) === null) {
    insufficient.push('Stale narrative: strongest thesis carries no last support time in the retrieved record.');
  }

  return {
    conflicts,
    checksRun,
    insufficient,
    narrativeShare,
    crowdDirection,
    oneSided,
    methodology: `Positioning reads one sided at ${rules.oneSidedPositioningPercent} percent or more on one side. Narrative share weights theses by Centaur importance. A positioning conflict needs the opposite narrative at ${rules.narrativeDominancePercent} percent or more. Conflicting theses need both sides at ${rules.conflictingThesisSharePercent} percent or more. Backer reduction is shown only where a record carries backer history. Conflicts are research flags with records shown, not recommendations.`,
  };
}

// ---------------------------------------------------------------------
// Intelligence Graph construction
// ---------------------------------------------------------------------
// Nodes: the selected asset, traders, theses and evidence items.
// Edges exist only where a record evidences the relationship:
//   trader -> asset   top trader lists, specialist list
//   trader -> thesis  thesis backers list (latest support)
//   thesis -> asset   thesis asset ticker
//   trader -> evidence  evidence author
//   evidence -> asset   classified event asset
// A trader named nowhere in those records never appears, and no edge
// is inferred from co-occurrence. Caps keep the graph readable; the
// output states how many records were left out by each cap.
export function buildIntelligenceGraph(input = {}) {
  const caps = PRODUCT_RULES.graph;
  const asset = input.asset || {};
  const ticker = asset.ticker || input.ticker || 'Asset';
  const nodes = new Map();
  const edges = [];
  const edgeKeys = new Set();
  const addNode = (node) => {
    if (!nodes.has(node.id)) nodes.set(node.id, node);
    return nodes.get(node.id);
  };
  const addEdge = (from, to, relation, detail) => {
    const key = `${from}|${to}|${relation}`;
    if (edgeKeys.has(key) || !nodes.has(from) || !nodes.has(to)) return;
    edgeKeys.add(key);
    edges.push({ from, to, relation, detail });
  };
  addNode({ id: `asset:${ticker}`, kind: 'asset', label: ticker, sublabel: asset.name || '', href: `#/asset/${encodeURIComponent(asset.slug || ticker)}` });

  const traderNode = (trader) => {
    if (!trader || !(trader.name || trader.id)) return null;
    const id = `trader:${trader.id ?? trader.slug ?? trader.name}`;
    return addNode({
      id,
      kind: 'trader',
      label: trader.name || `Trader ${trader.id}`,
      sublabel: trader.handle ? `@${trader.handle}` : trader.platform || '',
      href: `#/trader/${trader.slug || trader.handle || trader.name || trader.id}`,
    });
  };

  const traderCandidates = [];
  for (const side of ['long', 'short']) {
    for (const trader of input.topTraders?.[side] || []) {
      traderCandidates.push({ trader, relation: `positioned ${side}`, detail: `Top trader list, ${side} side, from asset stats` });
    }
  }
  for (const s of input.specialists || []) {
    traderCandidates.push({
      trader: s.trader,
      relation: 'specialist on',
      detail: `Specialist Ideas record: ${s.winRatePercent ?? 'no data'} percent win rate over ${s.evaluatedCount ?? 'no data'} evaluated calls on this asset`,
    });
  }
  const seenTraders = new Set();
  let tradersOmitted = 0;
  for (const candidate of traderCandidates) {
    const key = candidate.trader?.id ?? candidate.trader?.slug ?? candidate.trader?.name;
    if (!key) continue;
    if (!seenTraders.has(key) && seenTraders.size >= caps.maxTraders) { tradersOmitted += 1; continue; }
    seenTraders.add(key);
    const node = traderNode(candidate.trader);
    if (node) addEdge(node.id, `asset:${ticker}`, candidate.relation, candidate.detail);
  }

  const theses = Array.isArray(input.theses) ? input.theses : [];
  let thesesOmitted = 0;
  for (const thesis of theses) {
    if (thesis.assetTicker && thesis.assetTicker !== ticker) continue;
    const thesisNodes = [...nodes.values()].filter((n) => n.kind === 'thesis').length;
    if (thesisNodes >= caps.maxTheses) { thesesOmitted += 1; continue; }
    const id = `thesis:${thesis.id}`;
    addNode({
      id,
      kind: 'thesis',
      label: thesis.title || `Thesis ${thesis.id}`,
      sublabel: `${thesis.side === 'long' ? 'Bullish' : thesis.side === 'short' ? 'Bearish' : 'Mixed'} · importance ${plainNum(thesis.importance)} · ${plainNum(thesis.backerCount)} backers`,
      href: `#/thesis/${thesis.id}`,
    });
    addEdge(id, `asset:${ticker}`, 'argues about', `Ranked thesis on ${ticker}, side ${thesis.side || 'unclear'}`);
    for (const backer of thesis.backers || []) {
      const key = backer?.id ?? backer?.slug ?? backer?.name;
      if (!key) continue;
      if (!seenTraders.has(key) && seenTraders.size >= caps.maxTraders) { tradersOmitted += 1; continue; }
      seenTraders.add(key);
      const node = traderNode(backer);
      if (node) addEdge(node.id, id, 'backs', 'Named in the thesis latest support backers');
    }
  }

  const evidence = input.evidence || {};
  const evidenceItems = [];
  const seenRecords = new Set();
  const feedSourceIds = new Set((evidence.feed || [])
    .filter((group) => (group.events || []).length)
    .map((group) => String(group.id)));
  const addRecordItem = (record, group = null, fallbackType = null, fallbackId = null) => {
    if (!record || record.valid === false) return;
    const rawType = String(record.recordType || record.type || '').toLowerCase();
    const recordType = ['trade_view', 'trading_event', 'position'].includes(rawType)
      ? rawType
      : rawType === 'view' ? 'trade_view' : fallbackType;
    if (!recordType) return;
    const recordId = record.id ?? fallbackId;
    if (recordId === null || recordId === undefined) return;
    if (!group && recordType === 'trading_event'
      && feedSourceIds.has(String(record.sourceMessageId || record.messageId || ''))) return;
    const key = `${recordType}:${recordId}`;
    if (seenRecords.has(key)) return;
    seenRecords.add(key);
    const trader = record.trader || group?.trader || null;
    const assetTicker = record.assetTicker || record.asset?.ticker || record.asset?.symbol || null;
    const badges = record.badges || [
      record.assumed ? { label: 'Assumed' } : null,
      record.retrospective ? { label: 'Added later' } : null,
      record.autoGenerated ? { label: 'Made automatically' } : null,
    ].filter(Boolean);
    const caution = badges.length
      ? ` Caution: ${badges.map((badge) => badge.label).join(', ')}. Evidence weight ${plainNum(record.evidenceWeight ?? 0.5)}.`
      : '';
    const recordLabel = record.recordLabel || {
      trade_view: 'Trade view', trading_event: 'Trading event', position: 'Position',
    }[recordType];
    const eventType = record.eventType
      || (recordType === 'trading_event' && !['trading_event', 'trade_event', 'event'].includes(rawType)
        ? rawType : null);
    const detail = recordType === 'trade_view'
      ? 'Trade view only. No position was opened and performance is none.'
      : recordType === 'position'
        ? `Position ${record.state || 'state unavailable'}, 30 day return ${record.return30d === null || record.return30d === undefined ? 'no data' : `${plainNum(record.return30d)} percent`}.`
        : `Trading event${eventType ? `, ${eventType}` : ''}.${caution}`;
    evidenceItems.push({
      id: `evidence:${key}`,
      recordType,
      recordLabel,
      evidenceWeight: record.evidenceWeight ?? (recordType === 'trade_view' ? 0.25 : 1),
      badges,
      label: `${recordLabel} ${record.direction || ''} ${assetTicker || ''}`.trim(),
      sublabel: `${trader?.name || 'Tracked trader'} · ${plainDate(record.timeOfEvent || record.writtenAt || record.openedAt || group?.writtenAt)}`,
      trader,
      assetTicker,
      assetSymbol: record.asset?.symbol || null,
      detail: group?.text && recordType !== 'position'
        ? `${detail} Source: ${String(group.text).slice(0, 110)}`
        : detail,
      at: record.timeOfEvent || record.writtenAt || record.openedAt || group?.writtenAt || null,
    });
  };
  for (const group of evidence.feed || []) {
    (group.events || []).forEach((event, index) => addRecordItem(
      event, group, 'trading_event', `feed:${group.id}:event:${index}`,
    ));
    (group.views || []).forEach((view, index) => addRecordItem(
      view, group, 'trade_view', `feed:${group.id}:view:${index}`,
    ));
  }
  for (const event of evidence.events || []) addRecordItem(event, null, 'trading_event');
  for (const view of evidence.views || []) addRecordItem(view, null, 'trade_view');
  for (const position of evidence.positions || []) addRecordItem(position, null, 'position');
  for (const record of evidence.records || []) addRecordItem(record);
  // Stronger records claim the capped graph slots first. A flagged
  // trading event and a trade view therefore sit behind confirmed
  // events and positions instead of crowding them out.
  evidenceItems.sort((a, b) => (
    (b.evidenceWeight - a.evidenceWeight)
    || String(b.at || '').localeCompare(String(a.at || ''))
  ));
  let evidenceOmitted = 0;
  for (const item of evidenceItems) {
    // Evidence joins the graph only when its classified event names
    // this asset. Unscoped feed items stay in Evidence Explorer.
    if (item.assetTicker !== ticker && item.assetSymbol !== ticker
      && item.assetTicker !== (asset.symbol || null)) continue;
    const evidenceNodes = [...nodes.values()].filter((n) => n.kind === 'evidence').length;
    if (evidenceNodes >= caps.maxEvidence) { evidenceOmitted += 1; continue; }
    addNode({
      id: item.id, kind: 'evidence', recordType: item.recordType,
      recordLabel: item.recordLabel, evidenceWeight: item.evidenceWeight,
      badges: item.badges, label: item.label, sublabel: item.sublabel,
      href: `#/evidence?asset=${ticker}&type=${item.recordType}`,
    });
    addEdge(item.id, `asset:${ticker}`, 'evidence on', item.detail);
    const key = item.trader?.id ?? item.trader?.slug ?? item.trader?.name;
    if (key && (seenTraders.has(key) || seenTraders.size < caps.maxTraders)) {
      seenTraders.add(key);
      const node = traderNode(item.trader);
      if (node) addEdge(node.id, item.id, 'authored', 'Named as the trader on the source record');
    }
  }

  const nodeList = [...nodes.values()];
  return {
    nodes: nodeList,
    edges,
    counts: {
      traders: nodeList.filter((n) => n.kind === 'trader').length,
      theses: nodeList.filter((n) => n.kind === 'thesis').length,
      evidence: nodeList.filter((n) => n.kind === 'evidence').length,
      edges: edges.length,
    },
    omitted: { traders: tradersOmitted, theses: thesesOmitted, evidence: evidenceOmitted },
    insufficient: nodeList.length <= 1
      ? ['No trader, thesis or evidence relationships for this asset in the retrieved records.']
      : [],
    methodology: 'Edges exist only where a record evidences the relationship: top trader and specialist lists, thesis backers, thesis asset, evidence author and classified record asset. Trade views are opinions with no performance. Flagged trading events carry lower evidence weight and claim graph slots after confirmed records. Co occurrence never creates an edge.',
  };
}

// ---------------------------------------------------------------------
// Thesis development monitor
// ---------------------------------------------------------------------
// Input is the thesis detail payload: { thesis, backers: { items,
// total, returned }, links: { items, total }, generation,
// mergedFromId }. The monitor reports age, support recency, backer
// concentration and support mix from the current record. Importance
// and backer history are not in the retrieved payload, so trend
// reads insufficient rather than invented.
export function thesisDevelopment(detail = {}, nowInput) {
  const rules = PRODUCT_RULES.thesis;
  const now = parseTime(nowInput) ?? Date.now();
  const thesis = detail.thesis || {};
  const backers = detail.backers?.items || [];
  const links = detail.links?.items || [];
  const insufficient = [];

  const firstVoiced = parseTime(thesis.firstVoicedAt);
  const lastSupport = parseTime(thesis.lastSupportAt)
    ?? backers.map((b) => parseTime(b.lastSupportAt)).filter((t) => t !== null).sort((a, b) => b - a)[0]
    ?? null;
  const ageDays = firstVoiced === null ? null : round1(Math.max(0, (now - firstVoiced) / DAY_MS));
  const supportAgeDays = lastSupport === null ? null : round1(Math.max(0, (now - lastSupport) / DAY_MS));
  if (ageDays === null) insufficient.push('Thesis age: no first voiced time in the retrieved record.');
  if (supportAgeDays === null) insufficient.push('Support recency: no last support time on the thesis or its returned backers.');
  const recency = supportAgeDays === null
    ? 'unknown'
    : supportAgeDays <= rules.freshSupportDays
      ? 'fresh'
      : supportAgeDays <= rules.coolingSupportDays ? 'cooling' : 'stale';

  const weights = backers.map((b) => num(b.weight)).filter((v) => v !== null && v > 0);
  let backerConcentration = null;
  if (weights.length >= 2) {
    const total = weights.reduce((a, b) => a + b, 0);
    const topShare = round1((Math.max(...weights) / total) * 100);
    backerConcentration = {
      returnedBackers: backers.length,
      totalBackers: detail.backers?.total ?? thesis.backerCount ?? null,
      topBackerSharePercent: topShare,
      label: topShare >= rules.concentratedBackerSharePercent ? 'Concentrated in one backer' : 'Spread across returned backers',
      basis: 'weights of returned backers only, strongest first upstream',
    };
  } else {
    insufficient.push('Backer concentration: fewer than two weighted backers returned.');
  }

  const counts = thesis.supportCounts || null;
  const supportMix = counts
    ? {
      voices: num(counts.voices),
      tradeEvents: num(counts.tradeEvents),
      tradeViews: num(counts.tradeViews),
    }
    : null;
  if (!supportMix) insufficient.push('Support mix: no support counts in the retrieved record.');

  const latestLink = links
    .map((l) => ({ ...l, at: parseTime(l.supportAt) }))
    .filter((l) => l.at !== null)
    .sort((a, b) => b.at - a.at)[0] || null;

  insufficient.push('Importance and backer trend: the retrieved payload carries current values only, no history, so growth or decay cannot be shown.');

  return {
    status: thesis.status || null,
    horizon: thesis.horizon || null,
    ageDays,
    supportAgeDays,
    recency,
    recencyLabel: {
      fresh: `Fresh support, within ${rules.freshSupportDays} days`,
      cooling: `Cooling support, ${rules.freshSupportDays} to ${rules.coolingSupportDays} days since last support`,
      stale: `Stale support, over ${rules.coolingSupportDays} days since last support`,
      unknown: 'Support recency unknown from the retrieved record',
    }[recency],
    backerConcentration,
    supportMix,
    links: {
      total: detail.links?.total ?? links.length,
      shown: links.length,
      latestAt: latestLink ? new Date(latestLink.at).toISOString() : null,
    },
    generation: detail.generation || null,
    mergedFromId: detail.mergedFromId ?? null,
    methodology: 'Age and recency come from first voiced and last support timestamps. Backer concentration is the top returned backer weight share. Support mix is the Centaur support counts. Current values only: no trend is calculated without history.',
    insufficient,
  };
}
