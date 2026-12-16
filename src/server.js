// TRIAD server. Zero dependencies, Node 20 plus.
// Serves the single page app and a small JSON API that proxies Centaur
// Position Intelligence with the key kept server side.
import { createServer } from 'node:http';
import { gzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { scoreVerdict, WEIGHTS, THRESHOLDS } from './score.js';
import { assessTrader, applyTraderLayer, bestWorstCalls, TRADER_RULE } from './trader.js';
import { buildReport } from './report.js';
import { answerQuestion, parseIntent } from './ai.js';
import { runGuardianAgent } from './agent.js';
import {
  mode, cacheStats, UpstreamError,
  getSignals, resolveAsset, getAssetsByIds, getTheses, getAssetStats, getTradersByIds,
  searchTraders, resolveTrader, getTraderStats, getTraderPositions, getTraderRanking,
  listAssets, getAssetStatsMany, getTopTheses, getTraderStatsMany,
  getThesisDetail, getEvidence,
} from './centaur.js';
import { verifySignature, recordDelivery, webhookConfigured, webhookStatus } from './webhooks.js';
import { securityHeaders, corsHeaders, parseAllowedOrigins, isOriginAllowed, bodyTooLarge, declaredBodyTooLarge, isAdminRequest, featureFlags, recordAudit, auditLog, validateLimit } from './security.js';
import { checkDataQuality, classifyFreshness, FRESHNESS_THRESHOLDS, METHODOLOGY_VERSION } from './provenance.js';
import { circuitBreakerState } from './centaur.js';
import { createSnapshotCollector, createSnapshotScheduler, createSnapshotStore, bundleMetadata } from './snapshots.js';
import { storageStatus } from './storage.js';

// Snapshot collector: history starts at first live capture. Scheduled
// capture is live only; sample bundles come from explicit token
// protected manual capture and stay labelled demo, never mixed.
export function createDefaultSnapshotCollector(env = process.env) {
  return createSnapshotCollector({
    getSignals,
    getTopTheses,
    getAssetStatsMany,
    getAssetsByIds,
    modeFn: mode,
    store: createSnapshotStore(env),
  });
}
const defaultSnapshotCollector = createDefaultSnapshotCollector();
const defaultSnapshotScheduler = createSnapshotScheduler({
  collector: defaultSnapshotCollector,
  modeFn: mode,
  circuitBreakerStateFn: circuitBreakerState,
});


// Static delivery: gzip for text, strong ETag revalidation, tiered
// caching. HTML and the service worker always revalidate so a deploy
// is picked up at once; brand assets cache a day; code five minutes
// with stale while revalidate. API JSON stays no-store elsewhere.
const COMPRESSIBLE = new Set(['.html', '.css', '.js', '.svg', '.webmanifest', '.json', '.txt', '.xml']);
export function staticCacheControl(file) {
  if (file === 'index.html' || file === 'sw.js' || file === 'manifest.webmanifest') return 'no-cache';
  if (file.startsWith('brand/')) return 'public, max-age=86400, stale-while-revalidate=604800';
  return 'public, max-age=300, stale-while-revalidate=86400';
}
function sendStatic(req, res, file, body) {
  const ext = extname(file);
  const etag = '"' + createHash('sha256').update(body).digest('hex').slice(0, 32) + '"';
  const headers = {
    'content-type': MIME[ext] || 'application/octet-stream',
    'cache-control': staticCacheControl(file),
    etag,
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'no-referrer',
    vary: 'Accept-Encoding',
  };
  if (req.headers['if-none-match'] === etag) {
    res.writeHead(304, headers);
    return res.end();
  }
  let payload = body;
  if (COMPRESSIBLE.has(ext) && body.length > 512 && /\bgzip\b/.test(String(req.headers['accept-encoding'] || ''))) {
    payload = gzipSync(body, { level: 6 });
    headers['content-encoding'] = 'gzip';
  }
  headers['content-length'] = payload.length;
  res.writeHead(200, headers);
  return res.end(req.method === 'HEAD' ? undefined : payload);
}
const PUBLIC_DIR = fileURLToPath(new URL('../public/', import.meta.url));
const PORT = Number(process.env.PORT || 3000);
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json; charset=utf-8', '.json': 'application/json; charset=utf-8', '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8', '.xml': 'application/xml; charset=utf-8' };

// Per IP rate limits. Behind a proxy every socket shares the proxy
// address, so one bucket would throttle all visitors together and a
// single abuser could lock everyone out. X-Forwarded-For is honoured
// only when the operator declares a trusted proxy (Render sets the
// header; TRIAD_TRUST_PROXY=1 in render.yaml), because the header is
// spoofable on a direct deployment.
const buckets = new Map();
const MAX_BUCKETS = 10_000;
function clientIp(req) {
  if (process.env.TRIAD_TRUST_PROXY === '1') {
    const forwarded = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
    if (forwarded) return forwarded.slice(0, 64);
  }
  return req.socket.remoteAddress || 'unknown';
}
function rateLimited(ip, limit = 120, scope = 'api') {
  const now = Date.now();
  const key = `${scope}:${ip}`;
  const bucket = buckets.get(key) || { count: 0, resetAt: now + 60_000 };
  if (now > bucket.resetAt) { bucket.count = 0; bucket.resetAt = now + 60_000; }
  bucket.count += 1;
  buckets.set(key, bucket);
  if (buckets.size > MAX_BUCKETS) {
    for (const [k, b] of buckets) if (now > b.resetAt) buckets.delete(k);
    while (buckets.size > MAX_BUCKETS) buckets.delete(buckets.keys().next().value);
  }
  return bucket.count > limit;
}
const tooMany = (res) => {
  res.setHeader('retry-after', '60');
  return sendJson(res, 429, { success: false, error: { code: 'RATE_LIMITED', message: 'Too many requests. Wait a minute and try again.' } });
};
// Query inputs are capped before they reach upstream URLs, cache keys
// or error messages. 64 characters covers every ticker, handle and
// search phrase the product accepts.
const cappedParam = (url, name, max = 64) => String(url.searchParams.get(name) || '').slice(0, max);

const aiUsage = { requests: 0, grounded: 0, insufficient: 0, lastAt: null };
function sendJson(res, status, payload) {
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  });
  res.end(JSON.stringify(payload));
}

const rowFor = (view, assetId) => (view?.results || []).find((r) => r.assetId === assetId) || null;
const leadersRowFor = (book, assetId) => (book?.confluence || []).find((r) => r.assetId === assetId) || null;

function verdictInput(signals, assetId, extra = {}) {
  return {
    smartMoney: rowFor(signals.smartMoney, assetId),
    crowdFade: rowFor(signals.crowdFade, assetId),
    specialists: rowFor(signals.specialists, assetId),
    leaders: leadersRowFor(signals.leadersBook, assetId),
    trending: rowFor(signals.trending, assetId),
    early: rowFor(signals.early, assetId),
    ...extra,
  };
}

const publicAsset = (a) => a && ({
  id: a.id, name: a.name, symbol: a.symbol, slug: a.slug,
  assetClass: a.resolvedAssetClass || a.assetClass || null,
  ticker: a.instruments?.find((i) => i.isMain)?.ticker || a.symbol,
});
// Upstream URLs become links in the UI. HTTPS only, so a javascript:
// or data: URL in a trader record can never become a clickable link.
const httpsOnly = (url) => (typeof url === 'string' && /^https:\/\//.test(url) ? url : null);
const publicTrader = (t) => t && ({
  id: t.id, name: t.name, slug: t.slug || null,
  handle: t.source?.handle || null,
  platform: t.source?.platform || null,
  audienceCount: t.source?.audienceCount ?? null,
  profileUrl: httpsOnly(t.source?.profileUrl),
});

async function boardPayload() {
  const signals = await getSignals();
  const crowded = (signals.crowdFade?.results || []).slice(0, 8);
  const early = (signals.early?.results || []).slice(0, 8);
  const ids = [...crowded, ...early].map((r) => r.assetId);
  const assets = await getAssetsByIds(ids);
  const shape = (row, kind) => {
    const asset = assets.get(row.assetId);
    const verdict = scoreVerdict(verdictInput(signals, row.assetId));
    return {
      kind,
      asset: publicAsset(asset) || { id: row.assetId, name: `Asset ${row.assetId}`, symbol: '', ticker: '' },
      direction: row.direction,
      traderCount: row.traderCount ?? null,
      net: row.net ?? row.netCount ?? null,
      openReturnPercent: row.openReturnPercent ?? null,
      movementPercent: row.movementPercent ?? null,
      fadeDirection: row.fadeDirection ?? null,
      verdict: verdict.verdict,
      score: verdict.score,
      scoreKind: 'quick',
      coverage: verdict.coverage,
    };
  };
  return {
    mode: mode(),
    generatedAt: new Date().toISOString(),
    calculationAt: signals.crowdFade?.calculationAt || signals.early?.calculationAt || null,
    signalErrors: signals._errors || {},
    crowded: crowded.map((r) => shape(r, 'crowded')),
    early: early.map((r) => shape(r, 'early')),
  };
}


async function traderLayerPayload(traderQuery) {
  if (!traderQuery) return null;
  const trader = await resolveTrader(traderQuery);
  if (!trader) return { notFound: true, query: traderQuery };
  const [stats, positions, ranking] = await Promise.all([
    getTraderStats(trader.id), getTraderPositions(trader.id), getTraderRanking(trader.id),
  ]);
  const assessment = assessTrader(stats);
  const calls = bestWorstCalls(positions);
  // Trader DNA and identity attribution inputs (src/product.js).
  // Records only: asset focus and retrieved positions as retrieved,
  // identity fields exactly as carried. Verified ownership and linked
  // accounts pass through solely when the record states them; absence
  // stays null so the UI reads unknown, never assumed.
  const assetFocus = stats?.summary?.assetFocus || [];
  const assetIds = [
    ...calls.best, ...calls.worst,
    ...(positions || []), ...assetFocus,
  ].map((c) => c.assetId).filter(Boolean);
  const assets = await getAssetsByIds(assetIds);
  const shapeCall = (c) => ({
    ...c,
    asset: publicAsset(assets.get(c.assetId)) || { id: c.assetId, name: `Asset ${c.assetId}`, symbol: '', ticker: '' },
    sourceUrl: httpsOnly(c.sourceUrl) || httpsOnly(trader.source?.profileUrl),
  });
  const tickerOf = (assetId) => publicAsset(assets.get(assetId)) || { ticker: null, name: null };
  return {
    trader: publicTrader(trader),
    identity: {
      centaurId: trader.id ?? null,
      name: trader.name || null,
      slug: trader.slug || null,
      sourcePlatform: trader.source?.platform || null,
      handle: trader.source?.handle || null,
      displayName: trader.source?.displayName || null,
      sourceIdentityId: trader.source?.sourceIdentityId || null,
      profileUrl: httpsOnly(trader.source?.profileUrl),
      audienceCount: trader.source?.audienceCount ?? null,
      verifiedOwnership: typeof trader.verifiedOwnership === 'boolean'
        ? trader.verifiedOwnership
        : typeof trader.source?.verifiedOwnership === 'boolean'
          ? trader.source.verifiedOwnership
          : typeof trader.verified === 'boolean' ? trader.verified : null,
      linkedAccounts: Array.isArray(trader.linkedAccounts)
        ? trader.linkedAccounts
        : Array.isArray(trader.source?.linkedAccounts) ? trader.source.linkedAccounts : null,
    },
    dnaInputs: {
      assetFocus: assetFocus.map((f) => ({
        assetId: f.assetId ?? null,
        assetTicker: tickerOf(f.assetId).ticker,
        assetName: tickerOf(f.assetId).name,
        positionsCount: f.positionsCount ?? null,
        sharePercentage: f.sharePercentage ?? null,
      })),
      positions: (positions || []).map((p) => ({
        id: p.id ?? null,
        assetId: p.assetId ?? null,
        assetTicker: tickerOf(p.assetId).ticker,
        assetName: tickerOf(p.assetId).name,
        direction: p.direction || null,
        openAt: p.openAt || null,
        closeAt: p.closeAt || p.closedAt || p.endAt || null,
        return30d: p.timeBasedPerformances?.['30D']?.returnPercentage ?? null,
      })),
      positionsRetrieved: (positions || []).length,
    },
    assessment,
    ranking,
    bestCalls: calls.best.map(shapeCall),
    worstCalls: calls.worst.map(shapeCall),
    note: 'Public calls tracked by Centaur. Not a full brokerage record.',
  };
}

async function tradersPayload(query) {
  const traders = await searchTraders(query);
  const rows = await Promise.all(traders.slice(0, 10).map(async (t) => {
    const stats = await getTraderStats(t.id);
    const a = assessTrader(stats);
    return { trader: publicTrader(t), label: a.label, skillScore: a.skillScore, sampleSize: a.sampleSize };
  }));
  return { mode: mode(), traders: rows };
}

async function verdictPayload(query, traderQuery) {
  const asset = await resolveAsset(query);
  if (!asset) return null;
  const [signals, theses, assetStats] = await Promise.all([
    getSignals(), getTheses(asset.id), getAssetStats(asset.id),
  ]);
  const input = verdictInput(signals, asset.id, {
    theses: theses || [],
    assetStats,
  });
  const tradeVerdict = scoreVerdict(input);
  const traderLayer = await traderLayerPayload(traderQuery);
  const verdict = traderLayer && !traderLayer.notFound
    ? applyTraderLayer(tradeVerdict, traderLayer.assessment)
    : { ...tradeVerdict, baseScore: tradeVerdict.score, traderAdjustment: 0, capped: false };

  const traderIds = [
    ...(input.specialists?.specialists || []).map((s) => s.traderId),
    ...(assetStats?.summary?.topTraderIds?.long || []),
    ...(assetStats?.summary?.topTraderIds?.short || []),
    ...(theses || []).flatMap((t) => (t.latestSupport || []).map((s) => s.traderId)),
  ];
  const traders = await getTradersByIds(traderIds);
  const nameOf = (id) => publicTrader(traders.get(id)) || { id, name: `Trader ${id}`, handle: null };

  const thesisShape = (t) => ({
    id: t.id, side: t.side, title: t.title, statement: t.statement,
    category: t.category, horizon: t.horizon, status: t.status,
    importance: t.importance, backerCount: t.backerCount,
    mustBeTrue: t.mustBeTrue, wrongIf: t.wrongIf,
    backers: [...new Set((t.latestSupport || []).map((s) => s.traderId))].slice(0, 3).map(nameOf),
  });
  const sortedTheses = [...new Map((theses || []).map((t) => [t.id ?? Symbol(), t])).values()]
    .sort((a, b) => (b.importance || 0) - (a.importance || 0));

  return {
    mode: mode(),
    generatedAt: new Date().toISOString(),
    // Three distinct layers, never blended: verified Centaur source
    // records, TRIAD calculated metrics, AI interpretation.
    provenance: {
      retrievedAt: new Date().toISOString(),
      source: mode() === 'live' ? 'Centaur v2 records retrieved server side' : 'Sample fixtures in documented Centaur shapes, not live records',
      calculationTimes: {
        trending: signals.trending?.calculationAt || null,
        specialistIdeas: signals.specialists?.calculationAt || null,
        earlyOpportunities: signals.early?.calculationAt || null,
        crowdFade: signals.crowdFade?.calculationAt || null,
        smartMoney: signals.smartMoney?.calculationAt || null,
        leadersBook: signals.leadersBook?.calculationAt || null,
      },
      layers: {
        verified: 'Centaur source records: positioning counts, trader stats, positions, theses, source posts.',
        calculated: 'TRIAD metrics from published formulas: verdict score, components, quick scores, skill score, confidence.',
        interpretation: 'TRIAD AI and report reading: grounded in cited records, labelled interpretation, never presented as fact.',
      },
    },
    signalErrors: signals._errors || {},
    thesesAvailable: theses !== null,
    asset: publicAsset(asset),
    verdict,
    traderLayer,
    layers: {
      trader: traderLayer && !traderLayer.notFound
        ? `${traderLayer.trader.name} reads ${traderLayer.assessment.label} on ${traderLayer.assessment.sampleSize} scored public calls. Adjustment ${verdict.traderAdjustment >= 0 ? '+' : ''}${verdict.traderAdjustment}${verdict.capped ? ', capped so a weak source cannot carry a follow' : ''}.`
        : traderLayer?.notFound
          ? `No tracked trader matched "${traderLayer.query}". Trade and thesis layers only.`
          : 'No trader named. Add one to check the source behind the call.',
      trade: `Trade layer score ${verdict.baseScore} from ${verdict.coverage} of ${verdict.coverageTotal} Centaur signals. Crowd is ${verdict.crowdDirection || 'unclear'}.`,
      thesis: theses && theses.length
        ? `${theses.length} ranked theses weighed, strongest arguments shown with backers and wrong if lines.`
        : 'No ranked theses available on this asset right now.',
    },
    positioning: assetStats?.summary?.marketPositioning || null,
    topTraders: {
      long: (assetStats?.summary?.topTraderIds?.long || []).slice(0, 4).map(nameOf),
      short: (assetStats?.summary?.topTraderIds?.short || []).slice(0, 4).map(nameOf),
    },
    specialists: (input.specialists?.specialists || []).map((s) => ({
      trader: nameOf(s.traderId), evaluatedCount: s.evaluatedCount, winRatePercent: s.winRatePercent,
    })),
    thesesFor: sortedTheses.filter((t) => t.side === verdict.crowdDirection).slice(0, 3).map(thesisShape),
    thesesAgainst: sortedTheses.filter((t) => t.side && t.side !== verdict.crowdDirection && t.side !== 'both').slice(0, 3).map(thesisShape),
    raw: {
      smartMoney: input.smartMoney, crowdFade: input.crowdFade,
      trending: input.trending, early: input.early, leaders: input.leaders,
      // Specialist direction feeds the Evidence Conflict Detector
      // (src/product.js). Direction and counts only, as retrieved.
      specialists: input.specialists
        ? { direction: input.specialists.direction || null, traderCount: input.specialists.traderCount ?? null }
        : null,
    },
  };
}


// ---- TRIAD platform payloads ----
async function shapedSignalRows(rows, signals, extraFn) {
  const assets = await getAssetsByIds(rows.map((r) => r.assetId));
  return rows.map((row) => {
    const verdict = scoreVerdict(verdictInput(signals, row.assetId));
    return {
      asset: publicAsset(assets.get(row.assetId)) || { id: row.assetId, name: `Asset ${row.assetId}`, symbol: '', ticker: '' },
      direction: row.direction || null,
      traderCount: row.traderCount ?? null,
      net: row.net ?? row.netCount ?? row.netNow ?? null,
      openReturnPercent: row.openReturnPercent ?? null,
      movementPercent: row.movementPercent ?? null,
      fadeDirection: row.fadeDirection ?? null,
      delta: row.delta ?? null,
      verdict: verdict.verdict, score: verdict.score, scoreKind: 'quick', coverage: verdict.coverage,
      ...(extraFn ? extraFn(row) : {}),
    };
  });
}

async function thesisRows() {
  const theses = await getTopTheses();
  if (theses === null) return null;
  const assetIds = [...new Set(theses.map((t) => t.assetId).filter(Boolean))];
  const assets = await getAssetsByIds(assetIds);
  const traderIds = theses.flatMap((t) => (t.latestSupport || []).map((x) => x.traderId));
  const traders = await getTradersByIds(traderIds);
  const uniqueTheses = [...new Map(theses.map((t) => [t.id ?? Symbol(), t])).values()];
  return uniqueTheses.map((t) => ({
    id: t.id, side: t.side, title: t.title, statement: t.statement,
    category: t.category, horizon: t.horizon, status: t.status,
    importance: t.importance, backerCount: t.backerCount,
    mustBeTrue: t.mustBeTrue, wrongIf: t.wrongIf,
    assetId: t.assetId || null,
    asset: t.assetId ? publicAsset(assets.get(t.assetId)) : null,
    assetTicker: t.assetId ? (publicAsset(assets.get(t.assetId))?.ticker || null) : null,
    backers: [...new Set((t.latestSupport || []).map((x) => x.traderId))].slice(0, 4)
      .map((id) => publicTrader(traders.get(id)) || { id, name: `Trader ${id}` }),
  })).sort((a, b) => (b.importance || 0) - (a.importance || 0));
}

async function discoverPayload(query, sort) {
  const traders = await searchTraders(query || '');
  const statsMap = await getTraderStatsMany(traders.map((t) => t.id));
  let rows = traders.map((t) => {
    const a = assessTrader(statsMap.get(t.id) || null);
    return {
      trader: publicTrader(t), label: a.label, skillScore: a.skillScore,
      sampleSize: a.sampleSize, confidence: a.confidence,
      winRate30d: a.windows[2].winRatePercentage,
      median30d: a.windows[2].medianReturnPercentage,
      directionBias: a.directionBias,
    };
  });
  const sorters = {
    skill: (a, b) => b.skillScore - a.skillScore,
    sample: (a, b) => b.sampleSize - a.sampleSize,
    audience: (a, b) => (b.trader.audienceCount || 0) - (a.trader.audienceCount || 0),
    name: (a, b) => a.trader.name.localeCompare(b.trader.name),
  };
  rows.sort(sorters[sort] || sorters.skill);
  return { mode: mode(), traders: rows };
}

async function overviewPayload() {
  const [signals, board, discover, theses] = await Promise.all([
    getSignals(), boardPayload(), discoverPayload('', 'skill'), thesisRows(),
  ]);
  const disagreementRaw = [...(signals.smartMoney?.results || [])]
    .filter((r) => r.smart?.direction && r.crowd?.direction && r.smart.direction !== r.crowd.direction)
    .sort((a, b) => (b.gap || 0) - (a.gap || 0)).slice(0, 8);
  const disagreement = await shapedSignalRows(disagreementRaw, signals, (r) => ({
    smartDirection: r.smart.direction, crowdDirection: r.crowd.direction, gap: r.gap,
    smartNetPercent: r.smart.netPercent, crowdNetPercent: r.crowd.netPercent,
  }));
  const trending = await shapedSignalRows((signals.trending?.results || []).slice(0, 8), signals);
  const specialists = await shapedSignalRows((signals.specialists?.results || []).slice(0, 8), signals,
    (r) => ({ specialistCount: (r.specialists || []).length }));
  const leaders = await shapedSignalRows((signals.leadersBook?.confluence || []).slice(0, 8), signals,
    (r) => ({ leaderNet: r.netCount ?? r.net ?? null }));
  // The six Centaur Position Intelligence views, named exactly as
  // documented. Each carries its own calculation time so the UI can
  // label verified source data with when Centaur calculated it.
  const positionViews = [
    ['trending', 'Trending', '/v2/signals/trending', signals.trending],
    ['specialists', 'Specialist Ideas', '/v2/signals/specialist-ideas', signals.specialists],
    ['early', 'Early Opportunities', '/v2/signals/early-opportunities', signals.early],
    ['crowdFade', 'Crowd Fade', '/v2/signals/crowd-fade', signals.crowdFade],
    ['smartMoney', 'Smart Money vs Crowd', '/v2/signals/smart-money', signals.smartMoney],
    ['leadersBook', "Leaders' Book", '/v2/signals/leaders-book', signals.leadersBook],
  ].map(([key, name, endpoint, view]) => ({
    key, name, endpoint,
    calculationAt: view?.calculationAt || null,
    available: Boolean(view),
    error: signals._errors?.[key] || null,
  }));
  // Data driven example defaults. In live mode these are real tracked
  // traders and assets from the retrieved records. Sample identities can
  // only appear when the server itself is in sample mode.
  const bySkill = discover.traders;
  const strong = bySkill.find((t) => t.label === 'Proven') || bySkill[0] || null;
  const weakPool = bySkill.filter((t) => t !== strong && t.sampleSize >= 20);
  const weak = [...(weakPool.length ? weakPool : bySkill.filter((t) => t !== strong))]
    .sort((a, b) => a.skillScore - b.skillScore)[0] || null;
  const exampleAssetRow = board.crowded[0] || disagreement[0] || trending[0] || board.early[0] || null;
  const traderRef = (t) => t && ({
    name: t.trader.name, ref: t.trader.slug || t.trader.handle || t.trader.name,
    label: t.label, skillScore: t.skillScore, sampleSize: t.sampleSize,
  });
  const examples = {
    asset: exampleAssetRow ? { ticker: exampleAssetRow.asset.ticker, name: exampleAssetRow.asset.name } : null,
    strongTrader: traderRef(strong),
    weakTrader: traderRef(weak),
    compare: [strong, weak].filter(Boolean).map((t) => t.trader.slug || t.trader.handle || t.trader.name),
  };
  return {
    mode: mode(),
    generatedAt: new Date().toISOString(),
    calculationAt: board.calculationAt,
    signalErrors: signals._errors || {},
    summary: {
      crowdedCount: board.crowded.length,
      earlyCount: board.early.length,
      disagreementCount: disagreement.length,
      provenTraders: discover.traders.filter((t) => t.label === 'Proven').length,
      provenTradersBasis: 'proven among the traders shown in this read, not the full tracked universe',
      trackedTradersShown: discover.traders.length,
      thesesShown: theses ? theses.length : 0,
    },
    crowded: board.crowded,
    early: board.early,
    trending,
    specialists,
    leaders,
    positionViews,
    disagreement,
    topTraders: discover.traders.slice(0, 6),
    examples,
    scoreNote: 'Row scores are quick scores from positioning signals only. Open an asset for the full verdict with theses, positioning detail and the trader layer.',
    thesisDevelopments: (theses || []).slice(0, 6),
    thesesAvailable: theses !== null,
  };
}

async function assetsPayload(query) {
  const [assets, signals] = await Promise.all([listAssets(query || ''), getSignals()]);
  const statsMap = await getAssetStatsMany(assets.map((a) => a.id));
  // Bounded fan-out: one asset list must not fire fifty simultaneous
  // upstream thesis reads on a cold cache.
  const thesesList = [];
  for (let i = 0; i < assets.length; i += 10) {
    thesesList.push(...await Promise.all(assets.slice(i, i + 10).map((a) => getTheses(a.id))));
  }
  const rows = assets.map((a, i) => {
    const stats = statsMap.get(a.id) || null;
    const verdict = scoreVerdict(verdictInput(signals, a.id, { assetStats: stats, theses: thesesList[i] || [] }));
    return {
      asset: publicAsset(a),
      positioning: stats?.summary?.marketPositioning || null,
      verdict: verdict.verdict, score: verdict.score,
      coverage: verdict.coverage, crowdDirection: verdict.crowdDirection,
    };
  });
  return { mode: mode(), assets: rows };
}

async function comparePayload(names) {
  const layers = [];
  for (const name of names.slice(0, 4)) {
    const layer = await traderLayerPayload(name);
    if (layer && !layer.notFound) layers.push(layer);
  }
  return { mode: mode(), traders: layers };
}

async function searchPayload(query) {
  const q = String(query || '').trim();
  if (!q) return { mode: mode(), assets: [], traders: [], theses: [] };
  const [assets, discover, theses] = await Promise.all([
    assetsPayload(q), discoverPayload(q, 'skill'), thesisRows(),
  ]);
  const lower = q.toLowerCase();
  return {
    mode: mode(),
    assets: assets.assets.slice(0, 6),
    traders: discover.traders.slice(0, 6),
    theses: (theses || []).filter((t) =>
      String(t.title || '').toLowerCase().includes(lower) || (t.assetTicker || '').toLowerCase() === lower).slice(0, 6),
  };
}

async function aiPayload(question) {
  const parsed = parseIntent(question);
  const overview = await overviewPayload();
  let verdict = null;
  if (parsed.asset) verdict = await verdictPayload(parsed.asset, '');
  let compare = [];
  if (parsed.intent === 'compare') {
    const discover = await discoverPayload('', 'skill');
    const lower = question.toLowerCase();
    const named = discover.traders.filter((t) =>
      lower.includes(t.trader.name.toLowerCase()) || (t.trader.handle && lower.includes(t.trader.handle.toLowerCase())));
    const picks = named.length >= 2 ? named : discover.traders.slice(0, 2);
    compare = (await comparePayload(picks.map((t) => t.trader.slug || t.trader.name))).traders;
  }
  const discover = await discoverPayload('', 'skill');
  const calcTimes = Object.values(verdict?.provenance?.calculationTimes || {}).filter(Boolean).sort();
  const result = answerQuestion(question, {
    mode: mode(), overview, verdict, traders: discover.traders, compare,
    retrievedAt: new Date().toISOString(),
    period: parsed.asset ? 'current retrieved records' : 'current overview snapshot',
    provider: mode() === 'live' ? 'Centaur v2' : 'Sample fixtures in documented Centaur shapes',
    sourceTimestamp: calcTimes[calcTimes.length - 1] || overview.calculationAt || null,
  });
  aiUsage.requests += 1;
  if (result.grounded) aiUsage.grounded += 1; else aiUsage.insufficient += 1;
  aiUsage.lastAt = new Date().toISOString();
  return { ...result, intent: parsed.intent, asset: parsed.asset, generatedAt: new Date().toISOString(), layer: 'interpretation', layerNote: 'AI interpretation grounded in the cited verified records. Interpretation is not fact. Calculated scores inside cite the published formula in Settings.' };
}


// Guardian Agent payload: intent parsing, tool execution and claim
// validation live in src/agent.js. Tools here reuse the same payload
// engines as the rest of the API, so the agent can never read records
// the product itself could not show. Watch adds stay client side: the
// resolveWatch tool only validates the target against tracked records.
async function agentPayload(question) {
  const result = await runGuardianAgent(question, {
    listTraders: async () => (await discoverPayload('', 'skill')).traders,
    checkAsset: (asset, traderRef) => verdictPayload(asset, traderRef || ''),
    traderReceipts: (ref) => traderLayerPayload(ref),
    compareTraders: async (refs) => (await comparePayload(refs)).traders,
    crowdedTrending: () => overviewPayload(),
    thesisExplain: async (asset) => (asset
      ? { verdict: await verdictPayload(asset, '') }
      : { theses: (await thesisRows()) || [] }),
    reportSummary: async (asset, traderRef) => {
      const verdict = asset ? await verdictPayload(asset, traderRef || '') : null;
      const trader = traderRef
        ? (verdict?.traderLayer || await traderLayerPayload(traderRef))
        : null;
      const report = buildReport({
        type: asset ? 'combined' : 'trader', mode: mode(), verdict, trader,
      });
      return { report, verdict, trader };
    },
    resolveWatch: async ({ asset, trader }) => {
      if (trader) {
        const record = await resolveTrader(trader.ref);
        if (!record) return null;
        const pub = publicTrader(record);
        return { kind: 'trader', key: pub.slug || pub.name, label: pub.name, record: pub };
      }
      if (!asset) return null;
      const record = await resolveAsset(asset);
      if (!record) return null;
      const pub = publicAsset(record);
      return { kind: 'asset', key: pub.ticker, label: `${pub.ticker} ${pub.name}`, record: pub };
    },
  }, { mode: mode() });
  aiUsage.requests += 1;
  if (result.grounded) aiUsage.grounded += 1; else aiUsage.insufficient += 1;
  aiUsage.lastAt = new Date().toISOString();
  return { ...result, generatedAt: new Date().toISOString(), layer: 'interpretation', layerNote: 'Guardian reading grounded in the cited verified records. Interpretation is not fact. Calculated scores inside cite the published formula in Settings.' };
}

async function thesisDetailPayload(id) {
  const detail = await getThesisDetail(id);
  if (!detail) return null;
  const thesis = detail.thesis || {};
  const assetId = thesis.assetId || null;
  const assets = assetId ? await getAssetsByIds([assetId]) : new Map();
  const asset = assetId ? publicAsset(assets.get(assetId)) : null;
  return {
    mode: mode(),
    requestedId: detail.requestedId, thesisId: detail.thesisId,
    mergedFromId: detail.mergedFromId ?? null,
    generation: detail.generation || null,
    asset, assetTicker: asset?.ticker || null,
    thesis: {
      id: thesis.id, side: thesis.side, title: thesis.title, statement: thesis.statement,
      category: thesis.category, horizon: thesis.horizon, status: thesis.status,
      importance: thesis.importance, backerCount: thesis.backerCount,
      mustBeTrue: thesis.mustBeTrue, wrongIf: thesis.wrongIf,
      firstVoicedAt: thesis.firstVoicedAt || null, lastSupportAt: thesis.lastSupportAt || null,
      supportCounts: thesis.supportCounts || null,
      debate: thesis.debate || null, end: thesis.end || null,
    },
    backers: {
      total: detail.backers?.total ?? thesis.backerCount ?? 0,
      returned: detail.backers?.returned ?? (detail.backers?.items || []).length,
      items: (detail.backers?.items || []).map((b) => ({
        traderId: b.traderId, traderName: b.traderName, weight: b.weight ?? null,
        counts: b.counts ?? null, lastSupportAt: b.lastSupportAt || null,
        reasonsTotal: b.reasonsTotal ?? null,
      })),
    },
    links: {
      total: detail.links?.total ?? 0,
      items: (detail.links?.items || []).map((l) => ({
        kind: l.kind, id: l.id, traderId: l.traderId, direction: l.direction || null,
        eventType: l.eventType || null, supportAt: l.supportAt || null, messageId: l.messageId || null,
      })),
    },
    contextNote: detail.contextNote ? {
      text: detail.contextNote.text, checkedAt: detail.contextNote.checkedAt || null,
      citations: (detail.contextNote.citations || []).map((c) => ({
        title: c.title, url: httpsOnly(c.url),
        publishedOn: c.publishedOn || null,
      })),
    } : null,
  };
}

async function evidencePayload(traderQuery, assetQuery) {
  let trader = null;
  let asset = null;
  if (traderQuery) trader = await resolveTrader(traderQuery);
  if (assetQuery) asset = await resolveAsset(assetQuery);
  const evidence = await getEvidence({
    traderId: trader?.id || null, assetId: asset?.id || null, limit: 12,
  });
  const traderIds = [...new Set([
    ...(evidence.events || []).map((e) => e.traderId),
    ...(evidence.messages || []).map((m) => m.traderId),
  ].filter(Boolean))];
  const assetIds = [...new Set((evidence.events || []).map((e) => e.assetId).filter(Boolean))];
  const [traders, assets] = await Promise.all([getTradersByIds(traderIds), getAssetsByIds(assetIds)]);
  const traderName = (id) => publicTrader(traders.get(id)) || { id, name: `Trader ${id}` };
  const assetName = (id) => publicAsset(assets.get(id)) || { id, name: `Asset ${id}`, ticker: '' };
  return {
    mode: mode(),
    generatedAt: new Date().toISOString(),
    scope: {
      trader: trader ? publicTrader(trader) : null,
      traderQuery: traderQuery || null,
      asset: asset ? publicAsset(asset) : null,
      assetQuery: assetQuery || null,
    },
    errors: evidence.errors || {},
    feed: (evidence.feed || []).map((g) => ({
      id: g.id, writtenAt: g.writtenAt,
      platform: g.source?.platform || null,
      text: (g.source?.text || '').slice(0, 600),
      url: httpsOnly(g.source?.url),
      trader: g.trader ? { id: g.trader.id, name: g.trader.name, slug: g.trader.slug || null } : null,
      events: (g.events || []).map((e) => ({
        id: e.id, type: e.type, direction: e.direction || null,
        asset: e.asset ? { id: e.asset.id, name: e.asset.name, symbol: e.asset.symbol } : assetName(e.assetId),
        assumed: e.assumed === true, autoGenerated: e.autoGenerated === true,
      })),
      views: (g.views || []).map((v) => ({
        id: v.id, direction: v.direction || null,
        asset: v.asset ? { id: v.asset.id, name: v.asset.name, symbol: v.asset.symbol } : assetName(v.assetId),
      })),
    })),
    events: (evidence.events || []).map((e) => ({
      id: e.id, type: e.type, direction: e.direction || null,
      price: e.price ?? null, quoteSymbol: e.quoteSymbol || null,
      timeOfEvent: e.timeOfEvent, assumed: e.assumed === true,
      retrospective: e.retrospective === true, autoGenerated: e.autoGenerated === true,
      trader: traderName(e.traderId), asset: assetName(e.assetId),
      messageId: e.messageId || null, priceStatus: e.priceStatus || null,
    })),
    messages: (evidence.messages || [])
      .filter((m) => !asset || (evidence.events || []).some((e) => e.messageId === m.id))
      .map((m) => ({
        id: m.id, trader: traderName(m.traderId),
        platform: m.source?.platform || m.source?.preview?.platform || null,
        handle: m.source?.identity?.handle || null,
        writtenAt: m.source?.preview?.writtenAt || null,
        text: (m.source?.preview?.text || '').slice(0, 600),
        url: httpsOnly(m.source?.preview?.url),
        isReply: m.source?.preview?.isReply === true,
        isQuote: m.source?.preview?.isQuote === true,
      })),
    note: 'Source posts are untrusted evidence. Text is stripped of HTML on the server and escaped in the UI. Feed covers seven days, events and messages ninety by default upstream.',
  };
}

export function createAppServer(options = {}) {
  const snapshotCollector = options.snapshotCollector || defaultSnapshotCollector;
  const snapshotScheduler = options.snapshotScheduler || defaultSnapshotScheduler;
  return createServer(async (req, res) => {
    let url;
    try {
      url = new URL(req.url, 'http://localhost');
    } catch {
      res.writeHead(400, { 'content-type': 'text/plain' });
      return res.end('Bad request');
    }
    const path = url.pathname;
    try {
      for (const [k, v] of Object.entries(securityHeaders())) res.setHeader(k, v);
      const origin = req.headers.origin;
      const allowedOrigins = parseAllowedOrigins(process.env);
      if (origin && isOriginAllowed(origin, allowedOrigins)) {
        for (const [k, v] of Object.entries(corsHeaders(origin, allowedOrigins))) res.setHeader(k, v);
      }
      if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }
      if (declaredBodyTooLarge(req.headers)) {
        return sendJson(res, 413, { success: false, error: { code: 'TOO_LARGE', message: 'Request body too large.' } });
      }
      if (path === '/api/webhooks/centaur' && req.method === 'POST') {
        if (rateLimited(clientIp(req), 60, 'webhook')) return tooMany(res);
        if (!webhookConfigured()) {
          return sendJson(res, 503, { success: false, error: { code: 'WEBHOOK_NOT_CONFIGURED', message: 'Webhook receiver is built but not configured. Register an endpoint in Centaur, then set CENTAUR_WEBHOOK_SECRET on the server.' } });
        }
        const chunks = [];
        let size = 0;
        for await (const chunk of req) {
          size += chunk.length;
          if (bodyTooLarge(size)) return sendJson(res, 413, { success: false, error: { code: 'TOO_LARGE', message: 'Webhook body too large.' } });
          chunks.push(chunk);
        }
        const raw = Buffer.concat(chunks);
        if (!verifySignature(raw, req.headers['centaur-signature'], process.env.CENTAUR_WEBHOOK_SECRET)) {
          return sendJson(res, 401, { success: false, error: { code: 'BAD_SIGNATURE', message: 'Signature verification failed.' } });
        }
        let envelope = null;
        try { envelope = JSON.parse(raw.toString() || '{}'); } catch {
          return sendJson(res, 400, { success: false, error: { code: 'BAD_JSON', message: 'Webhook body was not JSON.' } });
        }
        const { duplicate } = recordDelivery(envelope, raw);
        recordAudit({ action: 'webhook.centaur', actor: 'centaur', outcome: duplicate ? 'duplicate' : 'accepted' });
        return sendJson(res, 200, { success: true, data: { received: true, duplicate } });
      }
      if (path.startsWith('/api/')) {
        const ip = clientIp(req);
        if (rateLimited(ip)) return tooMany(res);
        // Operator routes get a tighter bucket so token guessing and
        // capture spam are throttled well below the public limit.
        if (path.startsWith('/api/admin/') && rateLimited(ip, 20, 'admin')) return tooMany(res);
        // Read-only API: GET everywhere except the three POST routes
        // handled explicitly (webhook above, capture, AI question).
        const postAllowed = path === '/api/admin/snapshots/capture' || path === '/api/ai' || path === '/api/agent';
        if (req.method !== 'GET' && !(req.method === 'POST' && postAllowed)) {
          res.setHeader('allow', postAllowed ? 'GET, POST' : 'GET');
          return sendJson(res, 405, { success: false, error: { code: 'METHOD_NOT_ALLOWED', message: 'This route is read only.' } });
        }
        if (path === '/api/health') {
          const snapshots = await snapshotCollector.ensureLoaded();
          return sendJson(res, 200, { success: true, data: { ok: true, mode: mode(), cache: cacheStats(), circuitBreaker: circuitBreakerState(), freshnessThresholds: FRESHNESS_THRESHOLDS, methodologyVersion: METHODOLOGY_VERSION, snapshots, snapshotScheduler: snapshotScheduler.status() } });
        }
        if (path === '/api/admin/snapshots/capture') {
          if (req.method !== 'POST') {
            return sendJson(res, 405, { success: false, error: { code: 'METHOD_NOT_ALLOWED', message: 'Manual snapshot capture is POST only.' } });
          }
          if (!isAdminRequest(req.headers, process.env)) {
            recordAudit({ action: 'admin.snapshots.capture', actor: 'anonymous', outcome: 'denied' });
            return sendJson(res, 401, { success: false, error: { code: 'ADMIN_UNAUTHORIZED', message: 'Manual snapshot capture requires the operator token. Set TRIAD_ADMIN_TOKEN on the server and send it as x-triad-admin-token.' } });
          }
          // Drain any small body so the connection stays clean. The
          // cap is cumulative: chunked encoding must not bypass it.
          let drained = 0;
          for await (const chunk of req) {
            drained += chunk.length;
            if (bodyTooLarge(drained)) {
              return sendJson(res, 413, { success: false, error: { code: 'TOO_LARGE', message: 'Request body too large.' } });
            }
          }
          const result = await snapshotCollector.capture('manual');
          recordAudit({
            action: 'admin.snapshots.capture', actor: 'operator',
            outcome: result.status === 'failed' ? 'error' : 'ok',
            detail: `${result.status} ${result.mode || mode()} ${result.bundleId || ''}`.trim(),
          });
          const status = result.status === 'failed' ? 502 : 200;
          return sendJson(res, status, {
            success: result.status !== 'failed',
            ...(result.status === 'failed'
              ? { error: result.error }
              : { data: { mode: mode(), ...result, bundle: undefined } }),
          });
        }
        if (path === '/api/snapshots') {
          await snapshotCollector.ensureLoaded();
          const modeFilter = url.searchParams.get('mode') || null;
          if (modeFilter && !['live', 'sample'].includes(modeFilter)) {
            return sendJson(res, 400, { success: false, error: { code: 'BAD_MODE', message: 'Mode filter must be live or sample. Modes are never mixed.' } });
          }
          return sendJson(res, 200, { success: true, data: {
            mode: mode(),
            snapshots: snapshotCollector.list({
              mode: modeFilter,
              limit: validateLimit(url.searchParams.get('limit'), { defaultLimit: 100, max: 1000 }).value ?? 100,
            }),
            status: snapshotCollector.status(),
            scheduler: snapshotScheduler.status(),
            note: 'Timestamped bundles of the six Position Intelligence views plus theses and asset stats. Live bundles are verified source data as retrieved. Sample bundles are demo data, labelled, never mixed into live history or compare.',
          } });
        }
        if (path === '/api/snapshots/compare') {
          await snapshotCollector.ensureLoaded();
          const asset = cappedParam(url, 'asset');
          if (!asset.trim()) return sendJson(res, 400, { success: false, error: { code: 'MISSING_QUERY', message: 'Pass an asset like ?asset=BTC.' } });
          const modeFilter = url.searchParams.get('mode') || null;
          if (modeFilter && !['live', 'sample'].includes(modeFilter)) {
            return sendJson(res, 400, { success: false, error: { code: 'BAD_MODE', message: 'Mode filter must be live or sample. Modes are never mixed.' } });
          }
          return sendJson(res, 200, { success: true, data: { mode: mode(), compare: snapshotCollector.compareAsset(asset, { mode: modeFilter }) } });
        }
        if (path.startsWith('/api/snapshots/')) {
          await snapshotCollector.ensureLoaded();
          let idOrTimestamp;
          try {
            idOrTimestamp = decodeURIComponent(path.slice('/api/snapshots/'.length)).slice(0, 128);
          } catch {
            return sendJson(res, 400, { success: false, error: { code: 'BAD_ID', message: 'Snapshot id was not valid text. List bundles at /api/snapshots.' } });
          }
          const bundle = snapshotCollector.get(idOrTimestamp);
          if (!bundle) {
            return sendJson(res, 404, { success: false, error: { code: 'SNAPSHOT_NOT_FOUND', message: `No snapshot bundle matched "${idOrTimestamp}". List bundles at /api/snapshots.` } });
          }
          return sendJson(res, 200, { success: true, data: { mode: mode(), snapshot: bundle, metadata: bundleMetadata(bundle) } });
        }
        if (path === '/api/admin/status') {
          if (!isAdminRequest(req.headers, process.env)) {
            recordAudit({ action: 'admin.status', actor: 'anonymous', outcome: 'denied' });
            return sendJson(res, 401, { success: false, error: { code: 'ADMIN_UNAUTHORIZED', message: 'Admin status requires the operator token. Set TRIAD_ADMIN_TOKEN on the server and send it as x-triad-admin-token.' } });
          }
          const ov = await overviewPayload();
          const quality = {
            theses: checkDataQuality(ov.thesisDevelopments || [], { requiredFields: ['id', 'title'], idField: 'id' }),
            traders: checkDataQuality((ov.topTraders || []).map((t) => ({ id: t.trader?.id, name: t.trader?.name })), { requiredFields: ['id', 'name'], idField: 'id' }),
            crowded: checkDataQuality((ov.crowded || []).map((r) => ({ id: r.asset?.id, ticker: r.asset?.ticker })), { requiredFields: ['id'], idField: 'id' }),
          };
          recordAudit({ action: 'admin.status', actor: 'operator', outcome: 'ok' });
          return sendJson(res, 200, { success: true, data: {
            mode: mode(), generatedAt: new Date().toISOString(),
            integration: { cache: cacheStats(), circuitBreaker: circuitBreakerState(), webhook: webhookStatus(), calculationAt: ov.calculationAt, calculationFreshness: classifyFreshness(ov.calculationAt), signalErrors: ov.signalErrors },
            pipeline: { positionViews: ov.positionViews, summary: ov.summary, dataQuality: quality, freshnessThresholds: FRESHNESS_THRESHOLDS, methodologyVersion: METHODOLOGY_VERSION },
            aiUsage: { ...aiUsage },
            snapshots: await snapshotCollector.ensureLoaded(),
            database: storageStatus(process.env, snapshotCollector.status().storage.driver || 'unknown'),
            snapshotScheduler: snapshotScheduler.status(),
            featureFlags: featureFlags(process.env),
            auditLog: auditLog().slice(-50),
            note: 'Operator status for this single instance. Not multiuser admin: no user management, subscriptions or team administration is claimed until Better Auth and billing are live.',
          } });
        }
        if (path === '/api/board') {
          return sendJson(res, 200, { success: true, data: await boardPayload() });
        }
        if (path === '/api/verdict') {
          const q = cappedParam(url, 'q') || cappedParam(url, 'ticker');
          if (!q.trim()) return sendJson(res, 400, { success: false, error: { code: 'MISSING_QUERY', message: 'Pass a ticker like ?q=BTC.' } });
          const data = await verdictPayload(q, cappedParam(url, 'trader'));
          if (!data) return sendJson(res, 404, { success: false, error: { code: 'ASSET_NOT_FOUND', message: `No asset matched "${q}". Try BTC, ETH, NVDA or TSLA.` } });
          return sendJson(res, 200, { success: true, data });
        }
        if (path === '/api/traders') {
          return sendJson(res, 200, { success: true, data: await tradersPayload(cappedParam(url, 'q')) });
        }
        if (path === '/api/trader') {
          const tq = cappedParam(url, 'q');
          if (!tq.trim()) return sendJson(res, 400, { success: false, error: { code: 'MISSING_QUERY', message: mode() === 'sample' ? 'Pass a trader name or handle like ?q=basispoint.' : 'Pass a tracked trader name or handle.' } });
          const layer = await traderLayerPayload(tq);
          if (!layer || layer.notFound) return sendJson(res, 404, { success: false, error: { code: 'TRADER_NOT_FOUND', message: `No tracked trader matched "${tq}".` } });
          return sendJson(res, 200, { success: true, data: { mode: mode(), traderLayer: layer } });
        }

        if (path === '/api/overview') {
          return sendJson(res, 200, { success: true, data: await overviewPayload() });
        }
        if (path === '/api/crowdshift') {
          const ov = await overviewPayload();
          return sendJson(res, 200, { success: true, data: ov });
        }
        if (path === '/api/assets') {
          return sendJson(res, 200, { success: true, data: await assetsPayload(cappedParam(url, 'q')) });
        }
        if (path === '/api/asset') {
          const q = cappedParam(url, 'q');
          if (!q.trim()) return sendJson(res, 400, { success: false, error: { code: 'MISSING_QUERY', message: 'Pass a ticker like ?q=BTC.' } });
          const data = await verdictPayload(q, cappedParam(url, 'trader'));
          if (!data) return sendJson(res, 404, { success: false, error: { code: 'ASSET_NOT_FOUND', message: `No asset matched "${q}".` } });
          return sendJson(res, 200, { success: true, data });
        }
        if (path === '/api/discover') {
          return sendJson(res, 200, { success: true, data: await discoverPayload(cappedParam(url, 'q'), cappedParam(url, 'sort', 16) || 'skill') });
        }
        if (path === '/api/compare') {
          const names = cappedParam(url, 'traders', 320).split(',').map((x) => x.trim().slice(0, 64)).filter(Boolean);
          if (names.length < 2) return sendJson(res, 400, { success: false, error: { code: 'MISSING_QUERY', message: mode() === 'sample' ? 'Pass at least two traders like ?traders=northpeakdesk,basispoint.' : 'Pass at least two tracked traders, comma separated.' } });
          return sendJson(res, 200, { success: true, data: await comparePayload(names) });
        }
        if (path === '/api/theses') {
          const rows = await thesisRows();
          if (rows === null) return sendJson(res, 200, { success: true, data: { mode: mode(), theses: [], thesesAvailable: false } });
          const side = cappedParam(url, 'side', 16);
          const asset = cappedParam(url, 'asset').toUpperCase();
          const q = cappedParam(url, 'q').toLowerCase();
          const filtered = rows.filter((t) =>
            (!side || t.side === side) &&
            (!asset || t.assetTicker === asset) &&
            (!q || String(t.title || '').toLowerCase().includes(q) || (t.statement || '').toLowerCase().includes(q)));
          return sendJson(res, 200, { success: true, data: { mode: mode(), theses: filtered, thesesAvailable: true } });
        }
        if (path === '/api/thesis') {
          const id = url.searchParams.get('id') || '';
          if (!/^\d{1,15}$/.test(id)) return sendJson(res, 400, { success: false, error: { code: 'MISSING_QUERY', message: 'Pass a thesis id like ?id=123.' } });
          const data = await thesisDetailPayload(id);
          if (!data) return sendJson(res, 404, { success: false, error: { code: 'THESIS_NOT_FOUND', message: `No thesis matched id ${id}.` } });
          return sendJson(res, 200, { success: true, data });
        }
        if (path === '/api/evidence-explorer') {
          const data = await evidencePayload(cappedParam(url, 'trader'), cappedParam(url, 'asset'));
          return sendJson(res, 200, { success: true, data });
        }
        if (path === '/api/webhook-status') {
          return sendJson(res, 200, { success: true, data: { mode: mode(), ...webhookStatus() } });
        }
        if (path === '/api/search') {
          return sendJson(res, 200, { success: true, data: await searchPayload(cappedParam(url, 'q')) });
        }
        if (path === '/api/intelligence' || path === '/api/report') {
          const type = cappedParam(url, 'type', 16) || 'combined';
          if (!['combined', 'asset', 'positioning', 'thesis', 'trader'].includes(type)) {
            return sendJson(res, 400, { success: false, error: { code: 'BAD_TYPE', message: 'Report type must be combined, asset, positioning, thesis or trader.' } });
          }
          const q = cappedParam(url, 'q') || 'BTC';
          const traderQuery = cappedParam(url, 'trader');
          const verdict = type === 'trader' ? null : await verdictPayload(q, traderQuery);
          if (type !== 'trader' && !verdict) return sendJson(res, 404, { success: false, error: { code: 'ASSET_NOT_FOUND', message: `No asset matched "${q}".` } });
          const trader = traderQuery ? await traderLayerPayload(traderQuery) : (verdict?.traderLayer || null);
          const report = buildReport({ type, mode: mode(), verdict, trader });
          return sendJson(res, 200, { success: true, data: { mode: mode(), report, verdict } });
        }
        if (path === '/api/ai' || path === '/api/agent') {
          // The Guardian runs tools per question, so it gets a tighter
          // bucket than plain reads, same pattern as operator routes.
          if (path === '/api/agent' && rateLimited(ip, 30, 'agent')) return tooMany(res);
          let question = String(url.searchParams.get('q') || '').slice(0, 2001);
          if (req.method === 'POST') {
            const chunks = [];
            let size = 0;
            for await (const chunk of req) { size += chunk.length; if (bodyTooLarge(size)) return sendJson(res, 413, { success: false, error: { code: 'TOO_LARGE', message: 'Request body too large.' } }); chunks.push(chunk); }
            try {
              const body = JSON.parse(Buffer.concat(chunks).toString() || '{}');
              question = body.question || body.message || question;
            } catch { /* keep query */ }
          }
          if (String(question).length > 2000) return sendJson(res, 400, { success: false, error: { code: 'QUERY_TOO_LONG', message: 'Question is too long. Keep it under 2000 characters.' } });
          if (!String(question).trim()) return sendJson(res, 400, { success: false, error: { code: 'MISSING_QUERY', message: 'Ask a question about an asset, positioning, theses or traders.' } });
          const data = path === '/api/agent'
            ? await agentPayload(String(question))
            : await aiPayload(String(question));
          return sendJson(res, 200, { success: true, data });
        }
        if (path === '/api/evidence') {
          return sendJson(res, 200, {
            success: true,
            data: {
              mode: mode(),
              cache: cacheStats(),
              circuitBreaker: circuitBreakerState(),
              freshnessThresholds: FRESHNESS_THRESHOLDS,
              methodologyVersion: METHODOLOGY_VERSION,
              aiSafety: 'Claims carry supporting record ids, contradictory evidence, retrieval time, period and validation status. Source text is untrusted and isolated. Eval dataset: test/fixtures/ai-eval.json, run node scripts/ai-eval.js.',
              snapshots: 'Collector captures timestamped bundles of the six views plus theses and asset stats, hash deduped, modes never mixed. Scheduled capture is live only every SNAPSHOT_INTERVAL_MS (default 15 minutes), first capture shortly after boot. Sample bundles need explicit token protected manual capture and stay labelled demo. Storage priority is Postgres via DATABASE_URL (Neon primary, durable when set with its driver installed), then legacy Supabase REST, then local JSONL with an ephemeral filesystem warning. Boot reload merges reachable stores. History accumulates from first live capture; backtesting still needs horizon outcomes and a named price source.',
              snapshotStatus: await snapshotCollector.ensureLoaded(),
              weights: WEIGHTS,
              thresholds: THRESHOLDS,
              traderRule: TRADER_RULE,
              positionIntelligenceViews: ['Trending', 'Specialist Ideas', 'Early Opportunities', 'Crowd Fade', 'Smart Money vs Crowd', "Leaders' Book"],
              pendingRelease: 'The documented pending release asset positioning read is deliberately not depended on anywhere in TRIAD until access is confirmed.',
              auth: 'REST reads use a server side API key sent as a header from the server only. Centaur MCP uses OAuth rather than API keys. TRIAD uses REST, so no OAuth flow is claimed.',
              layers: {
                verified: 'Centaur source records with calculation and retrieval times.',
                calculated: 'TRIAD formula outputs, weights and thresholds published in Settings and README.',
                interpretation: 'TRIAD AI and report reading, cited and labelled, never fact.',
              },
              centaurEndpoints: [
                'GET /v2/signals/crowd-fade', 'GET /v2/signals/smart-money',
                'GET /v2/signals/specialist-ideas', 'GET /v2/signals/trending',
                'GET /v2/signals/early-opportunities', 'GET /v2/signals/leaders-book',
                'GET /v2/assets', 'GET /v2/assets/stats',
                'GET /v2/assets/{assetId}/theses', 'GET /v2/traders',
                'GET /v2/traders/stats', 'GET /v2/traders/rankings', 'GET /v2/positions',
                'GET /v2/theses', 'GET /v2/theses/{thesisId}',
                'GET /v2/feed', 'GET /v2/events', 'GET /v2/messages',
                'POST /api/webhooks/centaur receiver for Centaur webhooks, registration is an operator step',
                'GET /api/snapshots list bundle metadata, GET /api/snapshots/:idOrTimestamp one bundle, GET /api/snapshots/compare?asset=BTC earliest against latest',
                'POST /api/admin/snapshots/capture token protected manual capture',
                'POST /api/agent Guardian Agent: tool running intents over the same engines, cited claims, refusal on thin evidence',
              ],
              checks: [
                'npm test runs the scoring unit tests and sample mode API tests',
                'curl /api/health reports live or sample mode honestly',
                'curl "/api/verdict?q=BTC" returns the full component breakdown',
                ...(mode() === 'sample'
                  ? ['curl "/api/verdict?q=NVDA&trader=basispoint" shows the trader layer drag and cap (sample identities, sample mode only)',
                     'curl "/api/trader?q=northpeakdesk" returns the trader receipts (sample mode only)']
                  : ['curl /api/overview returns data driven example traders and assets for live defaults',
                     'curl "/api/discover?sort=skill" returns tracked traders ranked by skill']),
              ],
            },
          });
        }
        return sendJson(res, 404, { success: false, error: { code: 'NOT_FOUND', message: 'Unknown API route.' } });
      }

      // Pure product calculations shared verbatim with the browser so
      // UI numbers and unit tests run identical code (src/product.js).
      if (path === '/product.js') {
        const body = await readFile(fileURLToPath(new URL('./product.js', import.meta.url)));
        return sendStatic(req, res, 'product.js', body);
      }
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.setHeader('allow', 'GET, HEAD');
        res.writeHead(405, { 'content-type': 'text/plain' });
        return res.end('Method not allowed');
      }
      let decodedPath = path;
      try { decodedPath = decodeURIComponent(path); } catch { /* keep raw path */ }
      const file = decodedPath === '/' || !extname(decodedPath)
        ? 'index.html'
        : normalize(decodedPath).replace(/^\/+/, '');
      const fullPath = resolve(join(PUBLIC_DIR, file));
      if (!fullPath.startsWith(resolve(PUBLIC_DIR) + sep)) {
        res.writeHead(400); return res.end('Bad request');
      }
      const body = await readFile(fullPath);
      return sendStatic(req, res, file, body);
    } catch (err) {
      if (err instanceof UpstreamError) {
        return sendJson(res, err.status, { success: false, error: { code: err.code, message: err.message } });
      }
      if (err?.code === 'ENOENT') { res.writeHead(404, { 'content-type': 'text/plain' }); return res.end('Not found'); }
      console.error(err);
      return sendJson(res, 500, { success: false, error: { code: 'INTERNAL', message: 'Something broke on our side. Try again.' } });
    }
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  createAppServer().listen(PORT, async () => {
    console.log(`TRIAD listening on http://localhost:${PORT} mode=${mode()}`);
    const status = await defaultSnapshotCollector.ensureLoaded();
    console.log(`[snapshots] ${status.count} bundle(s) indexed, storage=${status.storage.kind} durable=${status.storage.durable}`);
    if (status.storage.warning) console.log(`[snapshots] ${status.storage.warning}`);
    const scheduler = defaultSnapshotScheduler.start();
    console.log(`[snapshots] scheduler enabled=${scheduler.enabled} liveOnly=true intervalMs=${scheduler.intervalMs} next=${scheduler.nextCaptureAt || 'none'}`);
  });
}
