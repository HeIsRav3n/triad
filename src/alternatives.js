// Related alternatives for measures the retrieved Centaur record does
// not carry. Every value here is Calculated from records already
// retrieved, with methodology, sample and period attached. None of
// these is profit factor, drawdown, holding period, total return or
// capital weighted positioning, and the labels never claim to be.

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const round1 = (v) => (v === null ? null : Math.round(v * 10) / 10);
const round2 = (v) => (v === null ? null : Math.round(v * 100) / 100);
const medianOf = (values) => {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};
const validDate = (v) => {
  const t = Date.parse(v || '');
  return Number.isFinite(t) ? t : null;
};

// ---- SignalProof alternatives -------------------------------------
// Inputs: the assessment (windows, sample, confidence), retrieved
// positions (fixed window 30 day return and open time only) and the
// asset focus rows. Trade views and events never enter: callers pass
// positions only, and rows without a finite return30d are excluded
// from return maths while still counting as retrieved.
export function traderAlternatives({ assessment = null, positions = [], assetFocus = [], now = new Date() } = {}) {
  const windows = (assessment?.windows || []).filter((w) =>
    num(w.winRatePercentage) !== null && w.winRatePercentage >= 0 && w.winRatePercentage <= 100);
  const winRates = windows.map((w) => w.winRatePercentage);
  const medians = (assessment?.windows || [])
    .map((w) => num(w.medianReturnPercentage)).filter((v) => v !== null);
  const sampleSize = Math.max(0, Math.floor(num(assessment?.sampleSize) ?? 0));
  const confidence = clamp(num(assessment?.confidence) ?? sampleSize / (sampleSize + 20), 0, 1);

  // Win rate stability: 100 minus the spread between the highest and
  // lowest window win rate, in percentage points. Two windows minimum.
  const winRateRange = winRates.length >= 2 ? round1(Math.max(...winRates) - Math.min(...winRates)) : null;
  const winRateStability = winRateRange === null ? null : round1(clamp(100 - winRateRange, 0, 100));
  // Median sign agreement: share of windows whose median return sign
  // matches the 30 day median sign. Zero medians agree with nothing.
  const median30 = num((assessment?.windows || []).find((w) => w.window === '30D')?.medianReturnPercentage);
  const signAgreement = medians.length >= 2 && median30 !== null && median30 !== 0
    ? round1((medians.filter((m) => Math.sign(m) === Math.sign(median30)).length / medians.length) * 100)
    : null;
  // Consistency score, documented weights: half win rate stability,
  // a quarter median sign agreement, a quarter sample confidence.
  // Missing parts drop out and the remaining weights rescale, and
  // the parts are returned so the score can be rechecked.
  const parts = [
    { key: 'winRateStability', value: winRateStability, weight: 50 },
    { key: 'medianSignAgreement', value: signAgreement, weight: 25 },
    { key: 'sampleConfidence', value: round1(confidence * 100), weight: 25 },
  ].filter((p) => p.value !== null);
  const consistencyScore = parts.length >= 2
    ? round1(parts.reduce((s, p) => s + p.value * p.weight, 0) / parts.reduce((s, p) => s + p.weight, 0))
    : null;

  const retrieved = Array.isArray(positions) ? positions : [];
  const returns = retrieved.map((p) => num(p.return30d)).filter((v) => v !== null);
  const best = returns.length ? Math.max(...returns) : null;
  const worst = returns.length ? Math.min(...returns) : null;
  const returnSpread = best !== null && worst !== null && returns.length >= 2
    ? round1(best - worst) : null;
  const retrievedMedian = round1(medianOf(returns));
  const w30 = (assessment?.windows || []).find((w) => w.window === '30D') || {};
  const averageMedianGap = num(w30.averageReturnPercentage) !== null && num(w30.medianReturnPercentage) !== null
    ? round1(w30.averageReturnPercentage - w30.medianReturnPercentage) : null;

  const focus = (Array.isArray(assetFocus) ? assetFocus : [])
    .filter((f) => num(f.sharePercentage) !== null)
    .sort((a, b) => b.sharePercentage - a.sharePercentage);
  const topFocus = focus[0] || null;
  const topShare = topFocus ? round1(clamp(topFocus.sharePercentage, 0, 100)) : null;
  const specialisationLabel = topShare === null ? null
    : topShare >= 50 ? 'Strong specialisation'
      : topShare >= 30 ? 'Moderate specialisation' : 'Broad book';

  const nowMs = now instanceof Date ? now.getTime() : validDate(now) ?? Date.now();
  const openTimes = retrieved
    .map((p) => validDate(p.openedAt || p.openAt))
    .filter((t) => t !== null && t <= nowMs + 24 * 3600_000)
    .sort((a, b) => b - a);
  const latestOpenAt = openTimes.length ? new Date(openTimes[0]).toISOString() : null;
  const daysSinceLatest = openTimes.length
    ? Math.max(0, Math.floor((nowMs - openTimes[0]) / 86_400_000)) : null;
  const openedLast30 = openTimes.filter((t) => nowMs - t <= 30 * 86_400_000).length;
  const recencyLabel = daysSinceLatest === null ? null
    : daysSinceLatest <= 7 ? 'Fresh' : daysSinceLatest <= 30 ? 'Recent' : 'Quiet';

  return {
    layer: 'calculated',
    title: 'Related measures from retrieved records',
    disclaimer: 'These are related Calculated measures, not profit factor, drawdown, holding period or total return. Those measures stay Unavailable because the retrieved record does not carry them.',
    period: '1, 7 and 30 day windows for consistency. Fixed 30 day return from open for retrieved positions.',
    sampleSize,
    retrievedPositions: retrieved.length,
    metrics: [
      {
        key: 'consistencyScore', label: 'Consistency score', value: consistencyScore, unit: 'of 100',
        basis: 'Half win rate stability across windows, a quarter median sign agreement, a quarter sample confidence. Missing parts rescale.',
        sample: `${windows.length} windows, ${sampleSize} scored calls at 30 days`,
        components: Object.fromEntries(parts.map((p) => [p.key, p.value])),
      },
      {
        key: 'winRateStability', label: 'Win rate stability', value: winRateStability, unit: 'of 100',
        basis: winRateRange === null
          ? 'Needs win rates in at least two windows.'
          : `100 minus the ${winRateRange} point spread between the highest and lowest window win rate.`,
        sample: `${windows.length} windows`,
      },
      {
        key: 'returnSpread', label: 'Return spread, best to worst', value: returnSpread, unit: 'percentage points',
        basis: best === null
          ? 'Needs retrieved positions with a 30 day return.'
          : `Best retrieved ${round1(best)} percent minus worst retrieved ${round1(worst)} percent. Spread shows range, not drawdown.`,
        sample: `${returns.length} retrieved positions with a 30 day return`,
        best: round1(best), worst: round1(worst), retrievedMedian,
      },
      {
        key: 'averageMedianGap', label: 'Average minus median, 30 day', value: averageMedianGap, unit: 'percentage points',
        basis: 'A large positive gap means a few big winners lift the average above the typical call. A negative gap means a few big losers drag it down.',
        sample: `${sampleSize} scored calls at 30 days`,
      },
      {
        key: 'sampleConfidence', label: 'Sample confidence', value: round1(confidence * 100), unit: 'percent',
        basis: 'Scored calls divided by scored calls plus 20, so thin samples stay visibly uncertain.',
        sample: `${sampleSize} scored calls at 30 days`,
      },
      {
        key: 'assetSpecialisation', label: 'Asset specialisation', value: topShare, unit: 'percent in top asset',
        display: topShare === null ? null
          : `${specialisationLabel}: ${topShare} percent${topFocus.assetTicker ? ` in ${topFocus.assetTicker}` : ''}`,
        basis: 'Share of tracked positions in the most traded asset, as reported in asset focus.',
        sample: topFocus?.positionsCount != null
          ? `${topFocus.positionsCount} positions in the top asset` : 'asset focus rows returned',
        topAssetTicker: topFocus?.assetTicker || null,
        topAssetName: topFocus?.assetName || null,
      },
      {
        key: 'activityRecency', label: 'Activity recency', value: daysSinceLatest, unit: 'days since latest retrieved position opened',
        display: daysSinceLatest === null ? null
          : `${recencyLabel}: latest retrieved position opened ${daysSinceLatest} day${daysSinceLatest === 1 ? '' : 's'} ago, ${openedLast30} opened in the last 30 days`,
        basis: 'Open times of retrieved positions only. A quiet read can mean the retrieved list is capped, not that the trader stopped.',
        sample: `${openTimes.length} retrieved positions with an open time`,
        latestOpenAt, openedLast30Days: openedLast30,
      },
    ],
  };
}

// ---- Positioning alternatives --------------------------------------
// Counts are tracked traders, never capital. Shares name their
// denominator every time.
export function positioningAlternatives({ crowded = [], disagreement = [], specialists = [], leaders = [] } = {}) {
  const crowdRows = (crowded || []).filter((r) => num(r.net) !== null);
  const intensities = crowdRows
    .filter((r) => num(r.traderCount) !== null && r.traderCount > 0)
    .map((r) => ({
      ticker: r.asset?.ticker || r.ticker || null,
      net: r.net,
      traderCount: r.traderCount,
      netSharePercent: round1(clamp((Math.abs(r.net) / Math.max(r.traderCount, Math.abs(r.net))) * 100, 0, 100)),
    }))
    .sort((a, b) => b.netSharePercent - a.netSharePercent);
  const totalAbsNet = crowdRows.reduce((s, r) => s + Math.abs(r.net), 0);
  const top3AbsNet = [...crowdRows].sort((a, b) => Math.abs(b.net) - Math.abs(a.net))
    .slice(0, 3).reduce((s, r) => s + Math.abs(r.net), 0);
  const concentrationTop3 = totalAbsNet > 0 ? round1((top3AbsNet / totalAbsNet) * 100) : null;

  const gaps = (disagreement || []).map((r) => num(r.gap)).filter((v) => v !== null);
  const smartCrowdGap = gaps.length ? {
    average: round1(gaps.reduce((s, g) => s + g, 0) / gaps.length),
    widest: round1(Math.max(...gaps)),
    rows: gaps.length,
  } : null;
  const specialistCounts = (specialists || [])
    .map((r) => num(r.specialistCount)).filter((v) => v !== null);
  const leaderNets = (leaders || []).map((r) => num(r.leaderNet ?? r.net)).filter((v) => v !== null);

  return {
    layer: 'calculated',
    title: 'Related positioning measures',
    disclaimer: 'Trader counts only, not capital. No dollar weighted positioning is claimed or implied.',
    period: 'Current positioning snapshot at each view calculation time.',
    metrics: [
      {
        key: 'crowdingIntensity', label: 'Crowding intensity, strongest row',
        value: intensities[0]?.netSharePercent ?? null, unit: 'percent net share',
        display: intensities[0]
          ? `${intensities[0].ticker || 'Top row'}: net ${intensities[0].net} among ${intensities[0].traderCount} returned traders, ${intensities[0].netSharePercent} percent net share`
          : null,
        basis: 'Absolute net divided by the returned trader count for that row. Denominator is returned traders in the view, not all market participants and not capital.',
        sample: `${intensities.length} crowded rows with a trader count`,
        rows: intensities.slice(0, 5),
      },
      {
        key: 'concentrationTop3', label: 'Concentration in top three crowded rows',
        value: concentrationTop3, unit: 'percent of crowded net',
        basis: 'Share of total absolute crowded net held by the three largest crowded rows returned.',
        sample: `${crowdRows.length} crowded rows returned`,
      },
      {
        key: 'smartCrowdGap', label: 'Smart money against crowd gap',
        value: smartCrowdGap?.average ?? null, unit: 'percentage points, average',
        display: smartCrowdGap
          ? `Average gap ${smartCrowdGap.average} points, widest ${smartCrowdGap.widest} points across ${smartCrowdGap.rows} disagreement rows`
          : null,
        basis: 'Distance between signed smart and crowd net percents, averaged over disagreement rows returned.',
        sample: `${gaps.length} disagreement rows`,
      },
      {
        key: 'specialistDepth', label: 'Specialist depth',
        value: specialistCounts.length ? Math.max(...specialistCounts) : null, unit: 'specialists on the deepest row',
        basis: 'Most proven specialists agreeing on one asset among specialist rows returned.',
        sample: `${specialistCounts.length} specialist rows`,
      },
      {
        key: 'leaderConfluence', label: 'Leader confluence',
        value: leaderNets.length ? Math.max(...leaderNets.map(Math.abs)) : null, unit: 'leader net on the strongest row',
        basis: 'Largest absolute leader net among Leaders Book confluence rows returned.',
        sample: `${leaderNets.length} leader rows`,
      },
    ],
  };
}

// ---- Snapshot history trends ---------------------------------------
// Bundles are captured history only, one mode at a time. Earliest
// against latest, with the honest since date. Nothing is backdated.
const bundleTheses = (b) => (Array.isArray(b?.theses) ? b.theses : null);
const bundleCrowdRows = (b) => {
  const view = b?.views?.crowdFade;
  if (!view) return null;
  if (Array.isArray(view.results)) return view.results;
  if (Array.isArray(view.confluence)) return view.confluence;
  return null;
};
const sideOf = (t) => (t?.side === 'long' || t?.side === 'short' ? t.side : null);

export function thesisTrend(bundles, { thesisId = null } = {}) {
  const sorted = [...(bundles || [])]
    .filter((b) => b && validDate(b.capturedAt) !== null)
    .sort((a, b) => String(a.capturedAt).localeCompare(String(b.capturedAt)));
  const withTheses = sorted.filter((b) => bundleTheses(b) !== null);
  const base = {
    layer: 'calculated',
    mode: sorted[0]?.mode || null,
    bundles: sorted.length,
    bundlesWithTheses: withTheses.length,
    since: withTheses[0]?.capturedAt || null,
    latestAt: withTheses[withTheses.length - 1]?.capturedAt || null,
    thesisId: thesisId === null ? null : String(thesisId),
  };
  if (withTheses.length < 2) {
    return {
      ...base, sufficient: false,
      note: `Thesis trend needs at least two captured bundles with theses. ${withTheses.length} so far${base.since ? ` since ${base.since}` : ''}. History grows from real captures only.`,
      aggregate: null, thesis: null, movers: [],
    };
  }
  const summarise = (list) => ({
    count: list.length,
    long: list.filter((t) => sideOf(t) === 'long').length,
    short: list.filter((t) => sideOf(t) === 'short').length,
    backers: list.reduce((s, t) => s + (num(t.backerCount) ?? 0), 0),
    directionBalance: list.length
      ? round1(((list.filter((t) => sideOf(t) === 'long').length
        - list.filter((t) => sideOf(t) === 'short').length) / list.length) * 100)
      : null,
  });
  const earliest = summarise(bundleTheses(withTheses[0]));
  const latest = summarise(bundleTheses(withTheses[withTheses.length - 1]));
  const aggregate = {
    earliest, latest,
    countChange: latest.count - earliest.count,
    backerChange: latest.backers - earliest.backers,
    directionBalanceChange: earliest.directionBalance !== null && latest.directionBalance !== null
      ? round1(latest.directionBalance - earliest.directionBalance) : null,
    basis: 'Ranked theses captured in each bundle. Direction balance is long minus short as a percent of captured theses. Popularity change is not correctness.',
  };

  // Per thesis appearances and backer movement across every bundle.
  const byId = new Map();
  for (const bundle of withTheses) {
    for (const t of bundleTheses(bundle)) {
      if (t?.id === null || t?.id === undefined) continue;
      const key = String(t.id);
      if (!byId.has(key)) byId.set(key, []);
      byId.get(key).push({ at: bundle.capturedAt, thesis: t });
    }
  }
  const describe = (key) => {
    const hits = byId.get(key) || [];
    if (!hits.length) return null;
    const first = hits[0].thesis;
    const last = hits[hits.length - 1].thesis;
    return {
      id: last.id ?? first.id,
      title: last.title || first.title || null,
      side: sideOf(last) || sideOf(first),
      assetId: last.assetId ?? first.assetId ?? null,
      appearances: hits.length,
      appearanceSharePercent: round1((hits.length / withTheses.length) * 100),
      firstSeenAt: hits[0].at,
      lastSeenAt: hits[hits.length - 1].at,
      backersEarliest: num(first.backerCount),
      backersLatest: num(last.backerCount),
      backerChange: num(first.backerCount) !== null && num(last.backerCount) !== null
        ? last.backerCount - first.backerCount : null,
      importanceEarliest: num(first.importance),
      importanceLatest: num(last.importance),
      importanceChange: num(first.importance) !== null && num(last.importance) !== null
        ? round2(last.importance - first.importance) : null,
    };
  };
  const movers = [...byId.keys()].map(describe).filter(Boolean)
    .filter((m) => m.appearances >= 2 && m.backerChange !== null)
    .sort((a, b) => Math.abs(b.backerChange) - Math.abs(a.backerChange))
    .slice(0, 5);
  return {
    ...base, sufficient: true,
    note: `Captured history since ${base.since}. Earliest against latest bundle, ${withTheses.length} bundles with theses. Backer change is popularity movement, not correctness.`,
    aggregate,
    thesis: thesisId === null ? null : describe(String(thesisId)),
    movers,
  };
}

export function crowdingChange(bundles) {
  const sorted = [...(bundles || [])]
    .filter((b) => b && validDate(b.capturedAt) !== null)
    .sort((a, b) => String(a.capturedAt).localeCompare(String(b.capturedAt)));
  const withCrowd = sorted.filter((b) => bundleCrowdRows(b) !== null);
  const base = {
    layer: 'calculated',
    mode: sorted[0]?.mode || null,
    bundles: sorted.length,
    bundlesWithCrowd: withCrowd.length,
    since: withCrowd[0]?.capturedAt || null,
    latestAt: withCrowd[withCrowd.length - 1]?.capturedAt || null,
  };
  if (withCrowd.length < 2) {
    return {
      ...base, sufficient: false,
      note: `Crowding change needs at least two captured bundles. ${withCrowd.length} so far${base.since ? ` since ${base.since}` : ''}.`,
      earliest: null, latest: null, changes: null, movers: [],
    };
  }
  const summarise = (rows) => ({
    rows: rows.length,
    totalAbsNet: rows.reduce((s, r) => s + Math.abs(num(r.net) ?? 0), 0),
    longRows: rows.filter((r) => r.direction === 'long').length,
    shortRows: rows.filter((r) => r.direction === 'short').length,
  });
  const firstBundle = withCrowd[0];
  const lastBundle = withCrowd[withCrowd.length - 1];
  const earliest = summarise(bundleCrowdRows(firstBundle));
  const latest = summarise(bundleCrowdRows(lastBundle));
  const assetMeta = new Map();
  for (const b of [firstBundle, lastBundle]) {
    for (const a of b.assets || []) if (a?.id !== undefined) assetMeta.set(a.id, a);
  }
  const netByAsset = (rows) => new Map(rows
    .filter((r) => Number.isInteger(r.assetId) && num(r.net) !== null)
    .map((r) => [r.assetId, r]));
  const before = netByAsset(bundleCrowdRows(firstBundle));
  const after = netByAsset(bundleCrowdRows(lastBundle));
  const movers = [...new Set([...before.keys(), ...after.keys()])]
    .map((assetId) => {
      const a = before.get(assetId);
      const b = after.get(assetId);
      const meta = assetMeta.get(assetId) || {};
      return {
        assetId,
        ticker: meta.ticker || meta.symbol || null,
        name: meta.name || null,
        slug: meta.slug || null,
        netEarliest: a ? a.net : null,
        netLatest: b ? b.net : null,
        netChange: a && b ? b.net - a.net : null,
        directionEarliest: a?.direction || null,
        directionLatest: b?.direction || null,
      };
    })
    .filter((m) => m.netChange !== null)
    .sort((x, y) => Math.abs(y.netChange) - Math.abs(x.netChange))
    .slice(0, 5);
  return {
    ...base, sufficient: true,
    note: `Crowded net change across captured bundles since ${base.since}. Trader counts, not capital.`,
    earliest, latest,
    changes: {
      totalAbsNetChange: latest.totalAbsNet - earliest.totalAbsNet,
      rowsChange: latest.rows - earliest.rows,
      longRowsChange: latest.longRows - earliest.longRows,
      shortRowsChange: latest.shortRows - earliest.shortRows,
    },
    movers,
  };
}
