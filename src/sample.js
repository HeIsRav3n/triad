// Sample fixtures in the exact documented Centaur response shapes.
// Used only when CENTAUR_API_KEY is not set. Every API response built from
// these fixtures is labelled mode "sample" and the UI shows a sample banner.
// Trader names are fictional. Nothing here is presented as live data.

const now = () => new Date().toISOString();
const coverage = (n) => ({
  requestedAssets: n, availableAssets: n, insufficientHistoryAssets: 0, missingAssets: 0, failedAssets: 0,
});

export const SAMPLE_ASSETS = [
  { id: 1, name: 'Bitcoin', symbol: 'BTC', slug: 'bitcoin', logoUrl: null, assetClass: 'crypto', resolvedAssetClass: 'crypto', matchedInstrumentId: null, instruments: [{ id: 11, assetId: 1, ticker: 'BTC', name: 'Bitcoin', assetClass: 'crypto', isMain: true, compositeFigi: null, shareClassFigi: null }] },
  { id: 2, name: 'Ethereum', symbol: 'ETH', slug: 'ethereum', logoUrl: null, assetClass: 'crypto', resolvedAssetClass: 'crypto', matchedInstrumentId: null, instruments: [{ id: 12, assetId: 2, ticker: 'ETH', name: 'Ethereum', assetClass: 'crypto', isMain: true, compositeFigi: null, shareClassFigi: null }] },
  { id: 3, name: 'Solana', symbol: 'SOL', slug: 'solana', logoUrl: null, assetClass: 'crypto', resolvedAssetClass: 'crypto', matchedInstrumentId: null, instruments: [{ id: 13, assetId: 3, ticker: 'SOL', name: 'Solana', assetClass: 'crypto', isMain: true, compositeFigi: null, shareClassFigi: null }] },
  { id: 4, name: 'NVIDIA', symbol: 'NVDA', slug: 'nvidia', logoUrl: null, assetClass: 'equities', resolvedAssetClass: 'stocks', matchedInstrumentId: null, instruments: [{ id: 14, assetId: 4, ticker: 'NVDA', name: 'NVIDIA Corp', assetClass: 'equities', isMain: true, compositeFigi: null, shareClassFigi: null }] },
  { id: 5, name: 'Tesla', symbol: 'TSLA', slug: 'tesla', logoUrl: null, assetClass: 'equities', resolvedAssetClass: 'stocks', matchedInstrumentId: null, instruments: [{ id: 15, assetId: 5, ticker: 'TSLA', name: 'Tesla Inc', assetClass: 'equities', isMain: true, compositeFigi: null, shareClassFigi: null }] },
  { id: 6, name: 'Gold', symbol: 'XAU', slug: 'gold', logoUrl: null, assetClass: 'commodities', resolvedAssetClass: 'commodities', matchedInstrumentId: null, instruments: [{ id: 16, assetId: 6, ticker: 'XAU', name: 'Gold Spot', assetClass: 'commodities', isMain: true, compositeFigi: null, shareClassFigi: null }] },
  { id: 7, name: 'Hyperliquid', symbol: 'HYPE', slug: 'hyperliquid', logoUrl: null, assetClass: 'crypto', resolvedAssetClass: 'crypto', matchedInstrumentId: null, instruments: [{ id: 17, assetId: 7, ticker: 'HYPE', name: 'Hyperliquid', assetClass: 'crypto', isMain: true, compositeFigi: null, shareClassFigi: null }] },
  { id: 8, name: 'S&P 500', symbol: 'SPX', slug: 'sp-500', logoUrl: null, assetClass: 'equities', resolvedAssetClass: 'indices', matchedInstrumentId: null, instruments: [{ id: 18, assetId: 8, ticker: 'SPY', name: 'SPDR S&P 500 ETF', assetClass: 'equities', isMain: true, compositeFigi: null, shareClassFigi: null }] },
];

export const SAMPLE_TRADERS = [
  { id: 101, name: 'North Peak Desk', slug: 'north-peak-desk', avatarUrl: null, source: { platform: 'X', sourceIdentityId: 'sample1', displayName: 'North Peak Desk', handle: 'northpeakdesk', avatarUrl: null, profileUrl: null, audienceCount: 184000 }, linkedAccounts: [{ platform: 'TELEGRAM', handle: 'northpeakdesk', displayName: 'North Peak Desk', profileUrl: null, audienceCount: 41000 }] },
  { id: 102, name: 'Quiet Tape', slug: 'quiet-tape', avatarUrl: null, source: { platform: 'X', sourceIdentityId: 'sample2', displayName: 'Quiet Tape', handle: 'quiettape', avatarUrl: null, profileUrl: null, audienceCount: 92000 } },
  { id: 103, name: 'Mara Voss', slug: 'mara-voss', avatarUrl: null, source: { platform: 'TELEGRAM', sourceIdentityId: 'sample3', displayName: 'Mara Voss', handle: 'samplemaravoss', avatarUrl: null, profileUrl: null, audienceCount: 41000 } },
  { id: 104, name: 'Basis Point', slug: 'basis-point', avatarUrl: null, source: { platform: 'X', sourceIdentityId: 'sample4', displayName: 'Basis Point', handle: 'basispoint', avatarUrl: null, profileUrl: null, audienceCount: 260000 } },
  { id: 105, name: 'Slow Money Club', slug: 'slow-money-club', avatarUrl: null, source: { platform: 'TELEGRAM', sourceIdentityId: 'sample5', displayName: 'Slow Money Club', handle: 'sampleslowmoney', avatarUrl: null, audienceCount: 33000 } },
  { id: 106, name: 'Kite Capital', slug: 'kite-capital', avatarUrl: null, source: { platform: 'X', sourceIdentityId: 'sample6', displayName: 'Kite Capital', handle: 'kitecapital', avatarUrl: null, profileUrl: null, audienceCount: 150000 } },
  { id: 107, name: 'Order Flow Owen', slug: 'order-flow-owen', avatarUrl: null, source: { platform: 'X', sourceIdentityId: 'sample7', displayName: 'Order Flow Owen', handle: 'orderflowowen', avatarUrl: null, profileUrl: null, audienceCount: 78000 } },
  { id: 108, name: 'Vega Room', slug: 'vega-room', avatarUrl: null, source: { platform: 'TELEGRAM', sourceIdentityId: 'sample8', displayName: 'Vega Room', handle: 'samplevegaroom', avatarUrl: null, audienceCount: 27000 } },
];

const base = (assetId, direction, traderCount, openReturnPercent) => ({
  assetId, direction, traderCount, positionCount: traderCount + 3, pricedEntries: traderCount,
  averageEntry: null, currentPrice: null, currentQuoteAt: now(), priceStatus: 'final', openReturnPercent,
});

// Gap is the distance between signed smart and crowd net percents
// (for example BTC smart short 26.2 against crowd long 32.1 gives
// 58.3), matching the documented Smart Money vs Crowd shape.
export function sampleSignals() {
  return {
    crowdFade: {
      calculationAt: now(), coverage: coverage(40), parameters: { minAbsNet: 3, limit: 50 }, candidateGroups: 6,
      results: [
        { ...base(1, 'long', 26, 18.4), net: 21, fadeDirection: 'short' },
        { ...base(5, 'long', 19, 12.1), net: 14, fadeDirection: 'short' },
        { ...base(3, 'long', 15, 6.2), net: 9, fadeDirection: 'short' },
        { ...base(8, 'long', 17, 3.8), net: 11, fadeDirection: 'short' },
      ],
    },
    smartMoney: {
      calculationAt: now(), coverage: coverage(40),
      parameters: { limit: 50, minEvaluations: 5, minWinRatePercent: 60, sampleWindow: '12M', evaluationWindow: '30D', minLeaderEvaluations: 10, leaderPercent: 20 },
      results: [
        { assetId: 1, gap: 58.3, smart: { direction: 'short', longs: 3, shorts: 14, net: -11, eligibleCount: 42, netPercent: 26.2, averageEntry: null, currentPrice: null, currentQuoteAt: now(), priceStatus: 'final', openReturnPercent: 4.1 }, crowd: { direction: 'long', longs: 61, shorts: 19, net: 42, eligibleCount: 131, netPercent: 32.1, averageEntry: null, currentPrice: null, currentQuoteAt: now(), priceStatus: 'final', openReturnPercent: 18.4 } },
        { assetId: 4, gap: 24.2, smart: { direction: 'long', longs: 18, shorts: 4, net: 14, eligibleCount: 40, netPercent: 35.0, averageEntry: null, currentPrice: null, currentQuoteAt: now(), priceStatus: 'final', openReturnPercent: 9.6 }, crowd: { direction: 'long', longs: 44, shorts: 31, net: 13, eligibleCount: 120, netPercent: 10.8, averageEntry: null, currentPrice: null, currentQuoteAt: now(), priceStatus: 'final', openReturnPercent: 7.2 } },
        { assetId: 3, gap: 15.0, smart: { direction: 'long', longs: 9, shorts: 7, net: 2, eligibleCount: 38, netPercent: 5.3, averageEntry: null, currentPrice: null, currentQuoteAt: now(), priceStatus: 'final', openReturnPercent: 2.0 }, crowd: { direction: 'long', longs: 52, shorts: 28, net: 24, eligibleCount: 118, netPercent: 20.3, averageEntry: null, currentPrice: null, currentQuoteAt: now(), priceStatus: 'final', openReturnPercent: 6.2 } },
        { assetId: 5, gap: 48.7, smart: { direction: 'short', longs: 5, shorts: 13, net: -8, eligibleCount: 39, netPercent: 20.5, averageEntry: null, currentPrice: null, currentQuoteAt: now(), priceStatus: 'final', openReturnPercent: 3.3 }, crowd: { direction: 'long', longs: 57, shorts: 22, net: 35, eligibleCount: 124, netPercent: 28.2, averageEntry: null, currentPrice: null, currentQuoteAt: now(), priceStatus: 'final', openReturnPercent: 12.1 } },
        { assetId: 6, gap: 26.9, smart: { direction: 'long', longs: 15, shorts: 5, net: 10, eligibleCount: 36, netPercent: 27.8, averageEntry: null, currentPrice: null, currentQuoteAt: now(), priceStatus: 'final', openReturnPercent: 5.5 }, crowd: { direction: 'long', longs: 30, shorts: 29, net: 1, eligibleCount: 110, netPercent: 0.9, averageEntry: null, currentPrice: null, currentQuoteAt: now(), priceStatus: 'final', openReturnPercent: 1.4 } },
      ],
    },
    specialists: {
      calculationAt: now(), coverage: coverage(40),
      parameters: { limit: 50, minEvaluations: 5, minWinRatePercent: 60, minSpecialists: 2, sampleWindow: '12M', evaluationWindow: '30D' },
      results: [
        { ...base(4, 'long', 5, 9.6), specialists: [{ traderId: 101, evaluatedCount: 22, winRatePercent: 73 }, { traderId: 104, evaluatedCount: 19, winRatePercent: 71 }, { traderId: 106, evaluatedCount: 17, winRatePercent: 69 }, { traderId: 102, evaluatedCount: 15, winRatePercent: 67 }, { traderId: 108, evaluatedCount: 12, winRatePercent: 65 }] },
        { ...base(1, 'short', 4, 4.1), specialists: [{ traderId: 103, evaluatedCount: 20, winRatePercent: 72 }, { traderId: 105, evaluatedCount: 16, winRatePercent: 68 }, { traderId: 107, evaluatedCount: 14, winRatePercent: 66 }, { traderId: 101, evaluatedCount: 11, winRatePercent: 64 }] },
        { ...base(6, 'long', 4, 5.5), specialists: [{ traderId: 105, evaluatedCount: 18, winRatePercent: 74 }, { traderId: 103, evaluatedCount: 15, winRatePercent: 70 }, { traderId: 108, evaluatedCount: 13, winRatePercent: 67 }, { traderId: 102, evaluatedCount: 10, winRatePercent: 63 }] },
        { ...base(7, 'long', 3, 14.2), specialists: [{ traderId: 106, evaluatedCount: 12, winRatePercent: 71 }, { traderId: 107, evaluatedCount: 11, winRatePercent: 68 }, { traderId: 104, evaluatedCount: 9, winRatePercent: 65 }] },
      ],
    },
    trending: {
      calculationAt: now(), coverage: coverage(40), parameters: { windowDays: 7, limit: 50 },
      results: [
        { ...base(4, 'long', 22, 9.6), countBefore: 12, netNow: 13, netBefore: 5, delta: 8 },
        { ...base(1, 'long', 26, 18.4), countBefore: 24, netNow: 21, netBefore: 19, delta: 2 },
        { ...base(7, 'long', 6, 14.2), countBefore: 1, netNow: 5, netBefore: 0, delta: 5 },
        { ...base(3, 'long', 15, 6.2), countBefore: 14, netNow: 9, netBefore: 8, delta: 1 },
        { ...base(2, 'short', 9, 2.8), countBefore: 4, netNow: -6, netBefore: -2, delta: -4 },
      ],
    },
    early: {
      calculationAt: now(), historicalRequestedAt: now(),
      parameters: { windowDays: 7, minTraders: 2, maxTraders: 3, movementThresholdPercent: 10, limit: 50 },
      coverage: { latest: coverage(40), historical: coverage(38) }, candidateGroups: 9, missingPriceGroups: 1,
      results: [
        { ...base(7, 'long', 3, 14.2), historicalPrice: null, historicalQuoteAt: now(), movementPercent: 16.8 },
        { ...base(2, 'short', 2, 2.8), historicalPrice: null, historicalQuoteAt: now(), movementPercent: -11.4 },
        { ...base(6, 'long', 3, 5.5), historicalPrice: null, historicalQuoteAt: now(), movementPercent: 10.6 },
      ],
    },
    leadersBook: {
      calculationAt: now(), coverage: coverage(40),
      parameters: { sampleWindow: '12M', evaluationWindow: '30D', minLeaderEvaluations: 0, leaderCount: 30, confluenceLimit: 10, minConfluenceTraders: 2 },
      portfolios: [],
      confluence: [
        { ...base(4, 'long', 5, 9.6), netCount: 5 },
        { ...base(6, 'long', 4, 5.5), netCount: 4 },
        { ...base(1, 'short', 3, 4.1), netCount: -3 },
        { ...base(7, 'long', 3, 14.2), netCount: 3 },
      ],
    },
  };
}

const thesis = (id, side, title, statement, importance, backerCount, traderId, category = 'Fundamental') => ({
  id, kind: 'standard', side, title, statement, category, horizon: 'swing',
  mustBeTrue: 'The stated driver keeps showing up in fresh data.',
  wrongIf: 'The driver reverses for two straight readings.',
  status: 'active', importance, backerCount,
  firstVoicedAt: now(), lastSupportAt: now(), end: null, debate: null,
  supportCounts: { voices: backerCount * 2, tradeEvents: backerCount, tradeViews: backerCount * 3 },
  latestSupport: [{ kind: 'voice', id: id * 10, traderId, at: now() }],
});

export const SAMPLE_THESES = {
  1: [
    thesis(801, 'long', 'ETF inflows keep absorbing new supply', 'Steady spot ETF inflows buy more coins than miners issue, which supports the price.', 42.5, 9, 104, 'Flow'),
    thesis(802, 'short', 'Crowded longs meet thin weekend liquidity', 'Positioning is one sided while spot depth is thin, so a small sell program can cascade.', 55.1, 7, 103, 'Positioning'),
    thesis(803, 'short', 'Funding stays hot while spot demand cools', 'Perp funding pays longs to stay crowded even as spot bid depth fades.', 31.4, 5, 105, 'Positioning'),
  ],
  4: [
    thesis(811, 'long', 'Hyperscaler spending sustains compute demand', 'Hyperscaler capital spending keeps demand for data centre compute strong.', 68.9, 14, 101),
    thesis(812, 'long', 'Supply stays tight into the next product cycle', 'Advanced packaging capacity is booked out, which protects pricing.', 44.2, 8, 106),
    thesis(813, 'short', 'Valuation already prices perfect execution', 'The multiple leaves no room for a guidance miss.', 22.7, 4, 102, 'Valuation'),
  ],
  3: [
    thesis(821, 'long', 'Consumer app volume keeps compounding', 'Daily active wallets and app fees keep growing month over month.', 28.3, 6, 107),
    thesis(822, 'short', 'Unlock schedule pressures the bid', 'Scheduled unlocks add sellable supply into a thin book.', 25.9, 5, 108, 'Flow'),
  ],
  5: [
    thesis(831, 'long', 'Robotaxi headlines keep the multiple bid', 'Autonomy milestones keep retail demand strong.', 38.6, 10, 104),
    thesis(832, 'short', 'Margins compress faster than volume grows', 'Price cuts are eating gross margin while deliveries flatten.', 47.3, 8, 103),
  ],
  6: [
    thesis(841, 'long', 'Central bank buying sets a hard floor', 'Reserve managers keep absorbing dips at record pace.', 51.8, 9, 105, 'Macro'),
    thesis(842, 'short', 'Real yields cap the rally', 'Higher real yields raise the cost of holding a zero yield asset.', 19.4, 3, 102, 'Macro'),
  ],
  7: [
    thesis(851, 'long', 'Fee share gains are still early', 'The venue keeps taking share while few traders hold the token.', 33.5, 4, 106),
  ],
  2: [
    thesis(861, 'short', 'Staking yields lose to risk free rates', 'Staking return trails treasury yields, so capital rotates out.', 29.8, 6, 108, 'Macro'),
    thesis(862, 'long', 'ETF staking approval changes the bid', 'Staking inside the ETF would pull in yield buyers.', 24.1, 5, 101, 'Flow'),
  ],
  8: [
    thesis(871, 'long', 'Earnings breadth is finally widening', 'Profit growth is spreading beyond the largest names.', 36.2, 8, 104),
    thesis(872, 'short', 'Positioning leaves no marginal buyer', 'Equity exposure surveys sit near cycle highs.', 27.5, 5, 103, 'Positioning'),
  ],
};

export const SAMPLE_STATS = {
  1: { assetId: 1, summary: { marketPositioning: { label: 'long', longCount: 61, shortCount: 19, longPercentage: 76.3, shortPercentage: 23.8 }, topTraderIds: { long: [104, 106], short: [103, 105] } } },
  2: { assetId: 2, summary: { marketPositioning: { label: 'short', longCount: 24, shortCount: 31, longPercentage: 43.6, shortPercentage: 56.4 }, topTraderIds: { long: [101], short: [108, 102] } } },
  3: { assetId: 3, summary: { marketPositioning: { label: 'long', longCount: 52, shortCount: 28, longPercentage: 65.0, shortPercentage: 35.0 }, topTraderIds: { long: [107], short: [108] } } },
  4: { assetId: 4, summary: { marketPositioning: { label: 'long', longCount: 44, shortCount: 31, longPercentage: 58.7, shortPercentage: 41.3 }, topTraderIds: { long: [101, 104, 106], short: [102] } } },
  5: { assetId: 5, summary: { marketPositioning: { label: 'long', longCount: 57, shortCount: 22, longPercentage: 72.2, shortPercentage: 27.8 }, topTraderIds: { long: [104], short: [103] } } },
  6: { assetId: 6, summary: { marketPositioning: { label: 'long', longCount: 30, shortCount: 29, longPercentage: 50.8, shortPercentage: 49.2 }, topTraderIds: { long: [105, 103], short: [102] } } },
  7: { assetId: 7, summary: { marketPositioning: { label: 'long', longCount: 6, shortCount: 1, longPercentage: 85.7, shortPercentage: 14.3 }, topTraderIds: { long: [106, 107], short: [] } } },
  8: { assetId: 8, summary: { marketPositioning: { label: 'long', longCount: 48, shortCount: 20, longPercentage: 70.6, shortPercentage: 29.4 }, topTraderIds: { long: [104], short: [103] } } },
};

// Trader stats fixtures in the documented TraderStats shape.
// Fictional traders. Basis Point is the loud antiskilled pattern case:
// biggest audience, worst record. Order Flow Owen is the thin sample
// case: hot streak, too few calls to judge.
const perfWindow = (window, avg, median, win, sharpe, n) => ({
  window, averageReturnPercentage: avg, medianReturnPercentage: median,
  winRatePercentage: win, sharpeRatio: sharpe, positionsCount: n,
  coverage: { sampledPositionsCount: n + 4, scoredPositionsCount: n, ratio: Math.round((n / (n + 4)) * 100) / 100 },
});
const traderStats = (traderId, windows, longCount, shortCount, focusAssetId) => {
  const total = longCount + shortCount;
  const trader = SAMPLE_TRADERS.find((t) => t.id === traderId);
  return {
    traderId, source: trader.source, tags: [],
    summary: {
      timeBasedPerformances: {
        '1D': perfWindow('1D', ...windows[0]),
        '7D': perfWindow('7D', ...windows[1]),
        '30D': perfWindow('30D', ...windows[2]),
      },
      assetFocus: [{ assetId: focusAssetId, positionsCount: Math.round(total / 2), sharePercentage: 50 }],
      directionBias: {
        label: longCount > shortCount ? 'long' : shortCount > longCount ? 'short' : 'neutral',
        longCount, shortCount,
        longPercentage: Math.round((longCount / total) * 1000) / 10,
        shortPercentage: Math.round((shortCount / total) * 1000) / 10,
      },
    },
  };
};

export const SAMPLE_TRADER_STATS = {
  101: traderStats(101, [[1.2, 0.8, 58, 0.9, 96], [3.9, 2.6, 61, 1.2, 90], [8.4, 6.2, 64, 1.4, 84]], 58, 30, 4),
  102: traderStats(102, [[0.2, 0.1, 52, 0.2, 61], [0.9, 0.4, 53, 0.3, 58], [2.1, 0.9, 54, 0.4, 55]], 34, 24, 8),
  103: traderStats(103, [[0.9, 0.6, 57, 0.8, 74], [2.8, 1.9, 60, 1.0, 70], [6.7, 4.8, 62, 1.2, 66]], 30, 38, 1),
  104: traderStats(104, [[-0.8, -0.6, 44, -0.5, 118], [-2.6, -2.1, 41, -0.7, 108], [-6.1, -4.8, 38, -0.9, 96]], 88, 18, 1),
  105: traderStats(105, [[0.7, 0.5, 56, 0.7, 52], [2.2, 1.6, 59, 0.9, 49], [5.4, 4.1, 61, 1.1, 46]], 28, 20, 6),
  106: traderStats(106, [[0.4, 0.2, 53, 0.3, 44], [1.4, 0.8, 55, 0.5, 41], [3.2, 1.7, 56, 0.6, 38]], 30, 10, 7),
  107: traderStats(107, [[2.4, 1.8, 71, 1.6, 7], [6.9, 5.2, 83, 2.1, 6], [14.6, 12.0, 83, 2.4, 6]], 6, 1, 3),
  108: traderStats(108, [[-0.1, -0.2, 49, -0.1, 39], [0.3, -0.4, 48, 0.0, 36], [0.8, -0.9, 47, 0.1, 33]], 16, 18, 2),
};

// Position fixtures in the documented Position shape. No per call source
// link exists in that shape, so none is invented here.
const position = (id, traderId, assetId, direction, r1, r7, r30, daysAgo) => {
  const openedAt = new Date(Date.now() - daysAgo * 86400000).toISOString();
  const closedAt = daysAgo > 35
    ? new Date(Date.now() - (daysAgo - 30) * 86400000).toISOString()
    : null;
  return {
    type: 'position',
    id: String(id), traderId, assetId, direction,
    state: closedAt ? 'closed' : 'open',
    openedAt, closedAt, return30d: r30,
    openAt: openedAt, closeAt: closedAt,
    openPrice: null, openPriceStatus: null, openPriceQuotedAt: null,
    openPriceInstrumentId: null, quoteSymbol: null,
    timeBasedPerformances: {
      '1D': { window: '1D', status: 'ready', returnPercentage: r1 },
      '7D': { window: '7D', status: 'ready', returnPercentage: r7 },
      '30D': { window: '30D', status: 'ready', returnPercentage: r30 },
    },
  };
};

export const SAMPLE_POSITIONS = {
  101: [
    position(9001, 101, 4, 'long', 2.1, 7.4, 24.8, 44),
    position(9002, 101, 6, 'long', 0.8, 3.2, 11.6, 58),
    position(9003, 101, 1, 'short', 1.4, 4.9, 9.3, 71),
    position(9004, 101, 5, 'long', -1.9, -5.8, -13.2, 20),
    position(9005, 101, 3, 'long', -0.7, -2.4, -6.5, 83),
  ],
  104: [
    position(9011, 104, 5, 'long', 3.8, 9.1, 18.4, 47),
    position(9012, 104, 1, 'long', 1.2, 2.8, 4.6, 66),
    position(9013, 104, 1, 'long', -2.6, -8.9, -21.7, 52),
    position(9014, 104, 3, 'long', -3.1, -10.4, -26.3, 61),
    position(9015, 104, 7, 'long', -1.8, -6.2, -15.9, 38),
  ],
  107: [
    position(9021, 107, 3, 'long', 4.2, 12.6, 31.5, 41),
    position(9022, 107, 7, 'long', 2.9, 8.4, 19.8, 49),
    position(9023, 107, 1, 'long', -1.1, -3.6, -8.4, 57),
  ],
  103: [
    position(9031, 103, 1, 'short', 1.9, 5.6, 14.2, 45),
    position(9032, 103, 6, 'long', 0.6, 2.9, 10.8, 63),
    position(9033, 103, 5, 'short', -1.4, -4.1, -9.7, 54),
  ],
  105: [
    position(9041, 105, 6, 'long', 0.9, 3.8, 12.9, 50),
    position(9042, 105, 1, 'short', 1.1, 3.4, 8.1, 69),
    position(9043, 105, 2, 'long', -0.8, -2.9, -7.3, 42),
  ],
};

// Extra fictional traders and positions so discovery, comparison and
// evidence views have depth in sample mode.
SAMPLE_TRADERS.push(
  { id: 109, name: 'Adaeze Markets', slug: 'adaeze-markets', avatarUrl: null, source: { platform: 'X', sourceIdentityId: 'sample9', displayName: 'Adaeze Markets', handle: 'adaezemarkets', avatarUrl: null, profileUrl: null, audienceCount: 54000 } },
  { id: 110, name: 'Harbour Macro', slug: 'harbour-macro', avatarUrl: null, source: { platform: 'TELEGRAM', sourceIdentityId: 'sample10', displayName: 'Harbour Macro', handle: 'sampleharbourmacro', avatarUrl: null, profileUrl: null, audienceCount: 19000 } },
);
Object.assign(SAMPLE_TRADER_STATS, {
  109: traderStats(109, [[0.8, 0.5, 56, 0.7, 68], [2.6, 1.8, 59, 0.9, 64], [6.1, 4.4, 61, 1.1, 60]], 36, 22, 6),
  110: traderStats(110, [[0.1, 0.0, 51, 0.1, 47], [0.6, 0.2, 52, 0.2, 45], [1.5, 0.5, 53, 0.3, 42]], 20, 24, 8),
});
Object.assign(SAMPLE_POSITIONS, {
  102: [position(9051, 102, 8, 'long', 0.4, 1.6, 6.8, 52), position(9052, 102, 6, 'short', -0.3, -1.2, -4.9, 47), position(9053, 102, 4, 'short', -0.9, -3.1, -8.7, 60)],
  106: [position(9061, 106, 7, 'long', 2.2, 6.8, 17.9, 44), position(9062, 106, 4, 'long', 1.1, 3.9, 10.4, 58), position(9063, 106, 3, 'long', -1.6, -5.2, -12.8, 51)],
  108: [position(9071, 108, 2, 'short', 0.7, 2.4, 7.6, 49), position(9072, 108, 3, 'short', -0.5, -1.9, -5.4, 55), position(9073, 108, 1, 'long', -1.2, -4.0, -9.1, 63)],
  109: [position(9081, 109, 6, 'long', 0.9, 3.4, 12.2, 46), position(9082, 109, 4, 'long', 1.6, 5.1, 15.7, 59), position(9083, 109, 5, 'short', -0.8, -2.7, -6.9, 53)],
  110: [position(9091, 110, 8, 'short', 0.3, 1.1, 4.2, 50), position(9092, 110, 6, 'long', 0.5, 1.8, 5.9, 61), position(9093, 110, 2, 'long', -0.7, -2.2, -6.1, 57)],
});

// Evidence fixtures in documented feed, events and messages shapes.
// Fictional posts by fictional traders, sample mode only.
const ev = (id, traderId, assetId, eventType, direction, hoursAgo, flags = {}) => ({
  type: 'trading_event',
  id: String(id), eventType, direction, price: null, quoteSymbol: null,
  timeOfEvent: new Date(Date.now() - hoursAgo * 3600000).toISOString(),
  assumed: flags.assumed === true,
  retrospective: flags.retrospective === true,
  autoGenerated: flags.autoGenerated === true,
  positionId: String(9000 + id), traderId, assetId,
  sourceMessageId: `sample-msg-${id}`, messageId: `sample-msg-${id}`,
  priceStatus: 'final', priceQuotedAt: null, priceInstrumentId: null,
});
export const SAMPLE_EVENTS = [
  ev(1, 104, 1, 'open', 'long', 5), ev(2, 101, 4, 'open', 'long', 9),
  ev(3, 103, 1, 'open', 'short', 14, { assumed: true }),
  ev(4, 106, 7, 'increase', 'long', 26, { retrospective: true }),
  ev(5, 105, 6, 'open', 'long', 33),
  ev(6, 102, 5, 'open', 'short', 49, { autoGenerated: true }),
];
export const SAMPLE_TRADE_VIEWS = [
  {
    type: 'trade_view', id: 'sample-view-1', traderId: 101, assetId: 4,
    direction: 'long', writtenAt: new Date(Date.now() - 8 * 3600000).toISOString(),
    positionOpened: false, performance: null, sourceMessageId: 'sample-msg-2',
  },
  {
    type: 'trade_view', id: 'sample-view-2', traderId: 103, assetId: 1,
    direction: 'short', writtenAt: new Date(Date.now() - 13 * 3600000).toISOString(),
    positionOpened: false, performance: null, sourceMessageId: 'sample-msg-3',
  },
];
const msgText = {
  1: 'BTC long again. ETF bid is relentless and funding is fine. Size up on dips.',
  2: 'NVDA long. Hyperscaler capex checks keep coming in hot, supply still tight.',
  3: 'Short BTC into the weekend. Everyone is long, depth is thin, one sell program cascades.',
  4: 'Adding HYPE. Fee share gains are early and positioning is still light.',
  5: 'Gold long. Central bank buying sets a floor under every dip.',
  6: 'Short TSLA. Price cuts are eating margin faster than volume grows.',
};
export const SAMPLE_MESSAGES = SAMPLE_EVENTS.map((e) => {
  const trader = SAMPLE_TRADERS.find((t) => t.id === e.traderId);
  return {
    id: e.messageId, traderId: e.traderId,
    source: {
      platform: trader.source.platform, identity: trader.source,
      preview: {
        platform: trader.source.platform, writtenAt: e.timeOfEvent, url: null,
        text: msgText[e.id], attachments: [], isEdited: null,
        isReply: false, isQuote: false, isRepost: false,
      },
    },
  };
});
export const SAMPLE_FEED = SAMPLE_EVENTS.map((e) => {
  const trader = SAMPLE_TRADERS.find((t) => t.id === e.traderId);
  const asset = SAMPLE_ASSETS.find((a) => a.id === e.assetId);
  const message = SAMPLE_MESSAGES.find((m) => m.id === e.messageId);
  return {
    id: e.messageId, writtenAt: e.timeOfEvent,
    source: {
      platform: trader.source.platform, url: null,
      text: message.source.preview.text, attachments: [],
      identity: trader.source, x: null,
    },
    trader: { id: trader.id, name: trader.name, slug: trader.slug, avatarUrl: null },
    events: [{ ...e, asset: { id: asset.id, name: asset.name, symbol: asset.symbol, slug: asset.slug, logoUrl: null } }],
    views: SAMPLE_TRADE_VIEWS
      .filter((view) => view.sourceMessageId === e.messageId)
      .map((view) => ({
        ...view,
        asset: { id: asset.id, name: asset.name, symbol: asset.symbol, slug: asset.slug, logoUrl: null },
      })),
  };
});
