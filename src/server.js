// TRIAD server. Zero dependencies, Node 20 plus.
// Serves the single page app and a small JSON API that proxies Centaur
// Position Intelligence with the key kept server side.
import { createServer } from 'node:http';
import { gzipSync, brotliCompressSync, constants as zlibConstants } from 'node:zlib';
import { createHash } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { scoreVerdict, WEIGHTS, THRESHOLDS } from './score.js';
import { assessTrader, applyTraderLayer, bestWorstCalls, evidenceStrength, EVIDENCE_RULE, TRADER_RULE } from './trader.js';
import { buildReport } from './report.js';
import { answerQuestion, parseIntent } from './ai.js';
import { runGuardianAgent } from './agent.js';
import {
  mode, cacheStats, UpstreamError,
  getSignals, resolveAsset, resolveAssetDetailed, getAssetsByIds, getTheses, getAssetStats, getTradersByIds,
  searchTraders, resolveTrader, getTraderStats, getTraderPositions, getTraderPositionsMany,
  getTraderRankings,
  listAssets, getAssetStatsMany, getTopTheses, getTraderStatsMany,
  getThesisDetail, getEvidence,
} from './centaur.js';
import { verifySignature, recordDelivery, webhookConfigured, webhookStatus } from './webhooks.js';
import { securityHeaders, corsHeaders, parseAllowedOrigins, isOriginAllowed, bodyTooLarge, declaredBodyTooLarge, isAdminRequest, featureFlags, recordAudit, auditLog, validateLimit } from './security.js';
import { checkDataQuality, classifyFreshness, FRESHNESS_THRESHOLDS, METHODOLOGY_VERSION } from './provenance.js';
import { circuitBreakerState } from './centaur.js';
import { createSnapshotCollector, createSnapshotScheduler, createSnapshotStore, bundleMetadata } from './snapshots.js';
import { storageStatus } from './storage.js';
import { createAvatarProxy } from './avatar.js';
import {
  RECORD_METHODOLOGY, RECORD_TYPES, normalizePosition, normalizeTradeView,
  normalizeTradingEvent, summarizeRecords,
} from './records.js';
import { traderAlternatives, positioningAlternatives, thesisTrend, crowdingChange } from './alternatives.js';
import { verdictUpgrades, disagreementRows } from './upgrades.js';
import { handleMcpBody } from './mcp.js';
import { verdictBadgeSvg } from './badge.js';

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
// Code and styles revalidate too. API JSON stays no-store elsewhere.
const COMPRESSIBLE = new Set(['.html', '.css', '.js', '.svg', '.webmanifest', '.json', '.txt', '.xml']);
export function staticCacheControl(file, versioned = false) {
  if (versioned) return 'public, max-age=31536000, immutable';
  if (file.startsWith('brand/')) return 'public, max-age=86400, stale-while-revalidate=604800';
  // Unversioned HTML, code and styles always revalidate against the
  // ETag, so a deploy is never masked by a stale cached app. Versioned
  // asset URLs are immutable because every deploy bumps the version.
  return 'no-cache';
}
// Precompressed static cache: body, ETag, gzip and brotli are built
// once per file version, never per request. Synchronous compression
// on every hit used to block the event loop and serialize parallel
// asset loads on the small live instance.
const staticCache = new Map();
function staticEntry(file, body, mtimeMs) {
  const compressible = COMPRESSIBLE.has(extname(file)) && body.length > 512;
  return {
    body,
    mtimeMs,
    etag: '"' + createHash('sha256').update(body).digest('hex').slice(0, 32) + '"',
    gzip: compressible ? gzipSync(body, { level: 9 }) : null,
    brotli: compressible ? brotliCompressSync(body, { params: { [zlibConstants.BROTLI_PARAM_QUALITY]: 5 } }) : null,
  };
}
async function serveStatic(req, res, file, fullPath) {
  const info = await stat(fullPath);
  let entry = staticCache.get(file);
  if (!entry || entry.mtimeMs !== info.mtimeMs || entry.body.length !== info.size) {
    entry = staticEntry(file, await readFile(fullPath), info.mtimeMs);
    staticCache.set(file, entry);
  }
  const versioned = /[?&]v=/.test(req.url || '');
  const headers = {
    'content-type': MIME[extname(file)] || 'application/octet-stream',
    'cache-control': staticCacheControl(file, versioned),
    etag: entry.etag,
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'no-referrer',
    vary: 'Accept-Encoding',
  };
  if (req.headers['if-none-match'] === entry.etag) {
    res.writeHead(304, headers);
    return res.end();
  }
  const accept = String(req.headers['accept-encoding'] || '');
  let payload = entry.body;
  if (entry.brotli && /\bbr\b/.test(accept)) {
    payload = entry.brotli;
    headers['content-encoding'] = 'br';
  } else if (entry.gzip && /\bgzip\b/.test(accept)) {
    payload = entry.gzip;
    headers['content-encoding'] = 'gzip';
  }
  headers['content-length'] = payload.length;
  res.writeHead(200, headers);
  return res.end(req.method === 'HEAD' ? undefined : payload);
}
const PUBLIC_DIR = fileURLToPath(new URL('../public/', import.meta.url));
const PORT = Number(process.env.PORT || 3000);
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.webmanifest': 'application/manifest+json; charset=utf-8', '.json': 'application/json; charset=utf-8', '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8', '.xml': 'application/xml; charset=utf-8' };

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
  const body = Buffer.from(JSON.stringify(payload));
  const headers = {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    vary: 'Accept-Encoding',
  };
  let out = body;
  const accept = String(res.req?.headers?.['accept-encoding'] || '');
  if (body.length > 1024 && /\bbr\b/.test(accept)) {
    out = brotliCompressSync(body, { params: { [zlibConstants.BROTLI_PARAM_QUALITY]: 4 } });
    headers['content-encoding'] = 'br';
  } else if (body.length > 1024 && /\bgzip\b/.test(accept)) {
    out = gzipSync(body, { level: 6 });
    headers['content-encoding'] = 'gzip';
  }
  headers['content-length'] = out.length;
  res.writeHead(status, headers);
  res.end(out);
}

const rowFor = (view, assetId) => (view?.results || []).find((r) => r.assetId === assetId) || null;
const leadersRowFor = (book, assetId) => (book?.confluence || []).find((r) => r.assetId === assetId) || null;

// Freshness rests on the oldest component calculation, never the
// newest and never the payload generation time. A payload built
// from some of the six views is partial and says so.
export function freshnessSummary(views = [], generatedAt = new Date().toISOString()) {
  const stamps = views.map((v) => v?.calculationAt).filter(Boolean)
    .map((t) => new Date(t).getTime()).filter(Number.isFinite).sort((a, b) => a - b);
  const availableViews = views.filter((v) => v?.available).length;
  const oldest = stamps.length ? new Date(stamps[0]).toISOString() : null;
  const newest = stamps.length ? new Date(stamps[stamps.length - 1]).toISOString() : null;
  const partial = availableViews < views.length;
  const level = oldest ? classifyFreshness(oldest, generatedAt) : 'Unavailable';
  return {
    oldestCalculationAt: oldest,
    newestCalculationAt: newest,
    availableViews,
    totalViews: views.length,
    partial,
    level,
    label: `${level}${partial ? ', partial' : ''}`,
    basis: 'oldest component calculation time across the six Position Intelligence views',
  };
}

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
// Full public identity. Display name and avatar are part of who the
// trader is; dropping them (the old shape) left the UI with bare names
// and placeholder rows. Avatar and profile URLs are HTTPS only, same
// rule as every upstream link. The nested source and identity objects
// carry the same fields for consumers that read the source record.
const publicLinkedAccount = (account) => account && typeof account === 'object' ? ({
  platform: account.platform || account.sourcePlatform || null,
  displayName: account.displayName || account.name || null,
  handle: account.handle || null,
  avatarUrl: httpsOnly(account.avatarUrl),
  profileUrl: httpsOnly(account.profileUrl || account.url),
  audienceCount: account.audienceCount ?? null,
  sourceIdentityId: account.sourceIdentityId || null,
}) : null;
const publicLinkedAccounts = (trader) => {
  const arrays = [
    trader?.linkedAccounts,
    trader?.source?.linkedAccounts,
    trader?.identities,
    trader?.sourceIdentities,
    trader?.sources,
  ].filter(Array.isArray);
  const seen = new Set();
  const accounts = [];
  for (const account of arrays.flat().map(publicLinkedAccount).filter(Boolean)) {
    if (!account.platform && !account.profileUrl) continue;
    const key = `${String(account.platform || '').toLowerCase()}:${String(account.handle || account.profileUrl || '').toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    accounts.push(account);
  }
  return accounts.length ? accounts : null;
};
const publicSource = (source) => source && ({
  platform: source.platform || null,
  displayName: source.displayName || null,
  handle: source.handle || null,
  avatarUrl: httpsOnly(source.avatarUrl),
  profileUrl: httpsOnly(source.profileUrl),
  audienceCount: source.audienceCount ?? null,
  sourceIdentityId: source.sourceIdentityId || null,
  linkedAccounts: publicLinkedAccounts({ source }),
});
const publicTrader = (t) => {
  if (!t) return null;
  const source = publicSource(t.source) || null;
  const displayName = t.displayName || source?.displayName || null;
  const handle = t.handle || source?.handle || null;
  const name = t.name || displayName || handle || null;
  if (!name && !Number.isInteger(t.id)) return null;
  const avatarUrl = httpsOnly(t.avatarUrl) || source?.avatarUrl || null;
  const platform = t.platform || source?.platform || null;
  const audienceCount = t.audienceCount ?? source?.audienceCount ?? null;
  const profileUrl = httpsOnly(t.profileUrl) || source?.profileUrl || null;
  const identity = source || (platform || displayName || handle ? {
    platform, displayName, handle, avatarUrl, profileUrl, audienceCount,
    sourceIdentityId: null,
  } : null);
  return {
    id: t.id ?? null, name, slug: t.slug || null,
    displayName, avatarUrl, handle, platform, audienceCount, profileUrl,
    linkedAccounts: publicLinkedAccounts(t),
    source: identity,
  };
};
// Identity carried on a feed or message source record. This is real
// retrieved identity even when the trader directory read did not
// resolve the id, so it is shown as itself, never as a placeholder.
const publicIdentity = (identity, traderId = null) => {
  if (!identity) return null;
  return publicTrader({
    id: traderId,
    name: identity.displayName || identity.handle || null,
    source: identity,
  });
};
const isPlaceholderTraderName = (name, id) =>
  typeof name === 'string' && new RegExp(`^Trader ${id ?? '\\d+'}$`).test(name.trim());

// One rich trader row used everywhere a trader appears: discover,
// overview, verdict positioning, specialists, thesis backers, leaders.
// Flat identity fields stay on the row for older consumers (report and
// AI read row.name), the same identity nests under trader, and the
// assessment, windows, bias, rank and evidence score ride alongside.
// statsAvailable false means stats were deliberately capped out of a
// bulk read; label and scores stay null instead of pretending the
// trader is unproven on zero calls.
function richTraderRow(trader, {
  stats = null, assessment = null, rankRow = null, statsAvailable = true, extra = {},
} = {}) {
  const pub = publicTrader(trader);
  if (!pub) return null;
  const a = statsAvailable ? (assessment || assessTrader(stats)) : null;
  const rank = typeof rankRow === 'number' ? rankRow : (rankRow?.rank ?? null);
  const evidence = a ? evidenceStrength(a, pub, rankRow) : null;
  const w30 = a?.windows?.find((w) => w.window === '30D') || {};
  return {
    ...pub,
    trader: pub,
    label: a?.label ?? null,
    skillScore: a?.skillScore ?? null,
    sampleSize: a?.sampleSize ?? null,
    confidence: a?.confidence ?? null,
    sampleConfidence: evidence?.sampleConfidence ?? a?.confidence ?? null,
    evidenceScore: evidence?.score ?? null,
    evidence,
    rank,
    ranking: rankRow && typeof rankRow === 'object' ? {
      rank,
      of: rankRow.of ?? rankRow.totalCandidates ?? null,
      totalCandidates: rankRow.totalCandidates ?? rankRow.of ?? null,
      metric: rankRow.metric || 'win_rate',
      window: rankRow.window || '30D',
      metricValue: rankRow.metricValue ?? null,
      eventCount: rankRow.eventCount ?? null,
      positionCount: rankRow.positionCount ?? null,
      directionBias: rankRow.directionBias || null,
      timeBasedPerformance: rankRow.timeBasedPerformance || null,
      basis: rankRow.basis || null,
    } : (rank ? { rank, metric: 'win_rate', window: '30D' } : null),
    winRate30d: w30.winRatePercentage ?? null,
    median30d: w30.medianReturnPercentage ?? null,
    average30d: w30.averageReturnPercentage ?? null,
    avg30d: w30.averageReturnPercentage ?? null,
    sharpe30d: w30.sharpeRatio ?? null,
    windows: a?.windows || [],
    directionBias: a?.directionBias || rankRow?.directionBias || null,
    assetFocus: stats?.summary?.assetFocus || [],
    positionsCount: a?.positionsCount ?? null,
    coverageRatio: a?.coverageRatio ?? null,
    adjustedWinRate: a?.adjustedWinRate ?? null,
    adjustedMedian: a?.adjustedMedian ?? null,
    reasons: a?.reasons || [],
    statsAvailable,
    ...extra,
  };
}

const uniqueIds = (ids) => [...new Set((ids || []).filter((n) => Number.isInteger(n)))];
// Directory and stats reads cap at 50 ids upstream; chunk so a long
// backer list resolves fully instead of silently dropping the tail.
async function fetchTradersMap(ids) {
  const unique = uniqueIds(ids).slice(0, 200);
  const chunks = [];
  for (let i = 0; i < unique.length; i += 50) chunks.push(unique.slice(i, i + 50));
  const maps = await Promise.all(chunks.map((chunk) => getTradersByIds(chunk)));
  return new Map(maps.flatMap((m) => [...m.entries()]));
}
async function fetchStatsMap(ids, cap = 50) {
  const unique = uniqueIds(ids).slice(0, cap);
  const chunks = [];
  for (let i = 0; i < unique.length; i += 50) chunks.push(unique.slice(i, i + 50));
  const maps = await Promise.all(chunks.map((chunk) => getTraderStatsMany(chunk)));
  return new Map(maps.flatMap((m) => [...m.entries()]));
}
const rankMapFrom = (rankings) => new Map(
  (rankings?.results || [])
    .filter((r) => Number.isInteger(r.traderId ?? r.trader?.id))
    .map((r) => [r.traderId ?? r.trader.id, {
      ...r,
      totalCandidates: rankings?.meta?.totalCandidates ?? null,
      of: rankings?.meta?.totalCandidates ?? (rankings?.results || []).length,
    }]),
);
// Rankings annotation for views that do not seed from rankings: a
// failure leaves rank null and is disclosed, never replaced by sample.
async function rankingsOrError() {
  try {
    return { rankings: await getTraderRankings(50), error: null };
  } catch (err) {
    return { rankings: null, error: { code: err.code || 'ERROR', message: err.message } };
  }
}
// Rich rows for a list of ids, input order preserved, unresolved ids
// omitted outright. No placeholder trader ever leaves the server.
async function richRowsForIds(ids, { statsCap = 50, rankMap = new Map() } = {}) {
  const unique = uniqueIds(ids);
  const [traders, statsMap] = await Promise.all([
    fetchTradersMap(unique), fetchStatsMap(unique, statsCap),
  ]);
  const statsIds = new Set(unique.slice(0, statsCap));
  const rows = new Map();
  for (const id of unique) {
    const trader = traders.get(id);
    if (!trader) continue;
    rows.set(id, richTraderRow(trader, {
      stats: statsMap.get(id) || null,
      rankRow: rankMap.get(id) || null,
      statsAvailable: statsIds.has(id),
    }));
  }
  return rows;
}
const publicAssetOrNull = (a) => publicAsset(a) || null;

// Ambiguous ticker (BB = BlackBerry stocks and BounceBit crypto):
// never guess. 409 with exact choices the caller can pick by slug.
const ambiguousAssetResponse = (res, data, q) => sendJson(res, 409, {
  success: false,
  error: {
    code: 'AMBIGUOUS_ASSET',
    message: `"${q}" matches more than one tracked asset. Pick the exact one.`,
    choices: data.ambiguousAsset,
  },
});

function shapePositionRow(position, assets) {
  const normalized = normalizePosition(position);
  const asset = publicAssetOrNull(assets?.get(position.assetId));
  const perf = position.timeBasedPerformances || {};
  return {
    ...normalized,
    asset,
    assetTicker: asset?.ticker || position.quoteSymbol || null,
    assetName: asset?.name || null,
    openPrice: position.openPrice ?? null,
    quoteSymbol: position.quoteSymbol || null,
    openReturnPercent: position.openReturnPercent ?? null,
    returns: {
      '1D': perf['1D']?.returnPercentage ?? null,
      '7D': perf['7D']?.returnPercentage ?? null,
      '30D': normalized.return30d,
    },
    return1d: perf['1D']?.returnPercentage ?? null,
    return7d: perf['7D']?.returnPercentage ?? null,
  };
}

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
      // Quick rows read positioning signals only, theses excluded,
      // so the honest denominator is five, not six.
      coverageTotal: 5,
      coverageBasis: 'quick positioning signals, theses not read for row scores',
    };
  };
  const generatedAt = new Date().toISOString();
  const freshness = freshnessSummary([
    { calculationAt: signals.crowdFade?.calculationAt || null, available: Boolean(signals.crowdFade) },
    { calculationAt: signals.early?.calculationAt || null, available: Boolean(signals.early) },
  ], generatedAt);
  return {
    mode: mode(),
    generatedAt,
    calculationAt: freshness.oldestCalculationAt,
    freshness,
    signalErrors: signals._errors || {},
    crowded: crowded.map((r) => shape(r, 'crowded')),
    early: early.map((r) => shape(r, 'early')),
  };
}


async function traderLayerPayload(traderQuery) {
  if (!traderQuery) return null;
  const trader = await resolveTrader(traderQuery);
  if (!trader) return { notFound: true, query: traderQuery };
  const [stats, positions, rankingsResult, topTheses, evidenceResult] = await Promise.all([
    getTraderStats(trader.id),
    getTraderPositions(trader.id),
    rankingsOrError(),
    getTopTheses(),
    getEvidence({ traderId: trader.id, limit: 6 })
      .then((evidence) => ({ evidence, error: null }))
      .catch((err) => ({
        evidence: { feed: [], events: [], messages: [], errors: {} },
        error: { code: err.code || 'ERROR', message: err.message },
      })),
  ]);
  const assessment = assessTrader(stats);
  const calls = bestWorstCalls(positions);
  // Ranking straight from the rankings rows: the row carries its own
  // rank, and meta carries the candidate count it was ranked within.
  const rankRow = rankMapFrom(rankingsResult.rankings).get(trader.id) || null;
  const ranking = rankRow ? {
    rank: rankRow.rank ?? null,
    of: rankRow.of ?? null,
    totalCandidates: rankRow.totalCandidates ?? null,
    returned: (rankingsResult.rankings?.results || []).length,
    metric: 'win_rate',
    window: '30D',
    metricValue: rankRow.metricValue ?? null,
    eventCount: rankRow.eventCount ?? null,
    positionCount: rankRow.positionCount ?? null,
    directionBias: rankRow.directionBias || null,
    timeBasedPerformance: rankRow.timeBasedPerformance || null,
    basis: rankRow.totalCandidates
      ? `Centaur win rate ranking, 30D, at least 20 positions, ${rankRow.totalCandidates} ranked candidates`
      : 'rank within the traders returned by the rankings read (win rate, 30D, at least 20 positions)',
  } : null;
  const richTrader = richTraderRow(trader, { stats, assessment, rankRow });
  // Theses this trader backs, from the top theses read. Only
  // latestSupport names backers there, so the basis says exactly that.
  const thesesBackedRaw = (topTheses || [])
    .filter((t) => (t.latestSupport || []).some((s) => s.traderId === trader.id))
    .sort((a, b) => (b.importance || 0) - (a.importance || 0))
    .slice(0, 10);
  const evidence = evidenceResult.evidence;
  // Trader DNA and identity attribution inputs (src/product.js).
  // Records only: asset focus and retrieved positions as retrieved,
  // identity fields exactly as carried. Verified ownership and linked
  // accounts pass through solely when the record states them; absence
  // stays null so the UI reads unknown, never assumed.
  const assetFocus = stats?.summary?.assetFocus || [];
  const assetIds = [
    ...thesesBackedRaw.map((t) => ({ assetId: t.assetId })),
    ...(evidence.events || []).map((e) => ({ assetId: e.assetId })),
    ...(evidence.feed || []).flatMap((g) => [
      ...(g.events || []).map((e) => ({ assetId: e.assetId ?? e.asset?.id })),
      ...(g.views || []).map((v) => ({ assetId: v.assetId ?? v.asset?.id })),
    ]),
    ...calls.best, ...calls.worst, ...assetFocus,
    ...(positions || []),
  ].map((c) => c.assetId).filter(Boolean);
  const assets = await getAssetsByIds(assetIds);
  const shapeCall = (c) => ({
    ...c,
    asset: publicAsset(assets.get(c.assetId)) || null,
    assetId: c.assetId ?? null,
    assetTicker: publicAsset(assets.get(c.assetId))?.ticker || null,
    assetName: publicAsset(assets.get(c.assetId))?.name || null,
    sourceUrl: httpsOnly(c.sourceUrl) || httpsOnly(trader.source?.profileUrl),
  });
  const recentPositions = [...(positions || [])]
    .sort((a, b) => String(b.openAt || b.openedAt || '').localeCompare(String(a.openAt || a.openedAt || '')))
    .slice(0, 10)
    .map((p) => shapePositionRow(p, assets));
  const thesesBacked = thesesBackedRaw.map((t) => {
    const asset = t.assetId ? publicAsset(assets.get(t.assetId)) : null;
    return {
      id: t.id, title: t.title, side: t.side, statement: t.statement || null,
      category: t.category || null, horizon: t.horizon || null, status: t.status || null,
      importance: t.importance ?? null, backerCount: t.backerCount ?? null,
      assetId: t.assetId || null, asset, assetTicker: asset?.ticker || null,
      lastSupportAt: (t.latestSupport || []).find((s) => s.traderId === trader.id)?.at || null,
    };
  });
  const traderMap = new Map([[trader.id, trader]]);
  const evidenceMessages = (evidence.messages || []).map((m) => shapeMessage(m, traderMap));
  const messagesById = new Map(evidenceMessages.map((message) => [String(message.id), message]));
  const evidenceFeed = (evidence.feed || []).map((g) => shapeFeedGroup(g, traderMap, assets, messagesById));
  const evidenceEvents = (evidence.events || []).map((e) => shapeEvent(e, traderMap, assets, messagesById));
  const uniqueById = (records) => [...new Map(
    records.map((record) => [String(record.id), record]),
  ).values()];
  const recordCounts = summarizeRecords({
    views: uniqueById(evidenceFeed.flatMap((group) => group.views || [])),
    events: uniqueById([
      ...evidenceFeed.flatMap((group) => group.events || []),
      ...evidenceEvents,
    ]),
    positions: (positions || []).map((position) => normalizePosition(position)),
  });
  const tickerOf = (assetId) => publicAsset(assets.get(assetId)) || { ticker: null, name: null };
  const focusRows = assetFocus.map((f) => ({
    assetId: f.assetId ?? null,
    assetTicker: tickerOf(f.assetId).ticker,
    assetSlug: tickerOf(f.assetId).slug || null,
    assetName: tickerOf(f.assetId).name,
    positionsCount: f.positionsCount ?? null,
    sharePercentage: f.sharePercentage ?? null,
  }));
  const shapedPositions = (positions || []).map((p) => ({
    ...shapePositionRow(p, assets),
    assetTicker: tickerOf(p.assetId).ticker,
    assetSlug: tickerOf(p.assetId).slug || null,
    assetName: tickerOf(p.assetId).name,
  }));
  return {
    trader: publicTrader(trader),
    richTrader,
    evidenceScore: richTrader?.evidenceScore ?? null,
    evidence: richTrader?.evidence || null,
    identity: {
      centaurId: trader.id ?? null,
      name: trader.name || null,
      slug: trader.slug || null,
      avatarUrl: httpsOnly(trader.avatarUrl) || httpsOnly(trader.source?.avatarUrl),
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
      linkedAccounts: publicLinkedAccounts(trader),
    },
    dnaInputs: {
      assetFocus: focusRows,
      positions: shapedPositions,
      positionsRetrieved: (positions || []).length,
    },
    // Related Calculated measures for the metrics the record does
    // not carry. Never labelled as those metrics themselves.
    alternatives: traderAlternatives({
      assessment, positions: shapedPositions, assetFocus: focusRows,
    }),
    assessment,
    ranking,
    rankingsError: rankingsResult.error,
    bestCalls: calls.best.map(shapeCall),
    worstCalls: calls.worst.map(shapeCall),
    recentPositions,
    thesesBacked,
    thesesBackedBasis: 'top theses whose latest support names this trader; not every thesis the trader has ever backed',
    recordCounts,
    recordMethodology: RECORD_METHODOLOGY,
    evidenceFeed,
    evidenceMessages,
    evidenceEvents,
    evidence: {
      feed: evidenceFeed,
      messages: evidenceMessages,
      events: evidenceEvents,
      recordCounts,
      recordMethodology: RECORD_METHODOLOGY,
      errors: evidence.errors || {},
      error: evidenceResult.error,
    },
    note: 'Public calls tracked by Centaur. Not a full brokerage record.',
  };
}

async function tradersPayload(query, options = {}) {
  // Same evidence-ranked rich rows as discover; the old alphabetical
  // first ten with unproven rows first is gone.
  const discover = await discoverPayload(query || '', 'evidence', {
    pageSize: 50, ...options,
  });
  return { ...discover, mode: mode(), traders: discover.traders };
}

// Share link: /v/<ticker>?trader=<name>. Answers with a tiny HTML page
// whose Open Graph and X card text carry the current verdict, so a
// posted link unfurls as "BTC: FADE, score -34" instead of a generic
// card, then forwards people to the live check in the app. Text only;
// if the check fails the page still forwards with a neutral card.
const htmlEsc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export function shareLinkHtml({ query, trader = '', payload = null, origin = '' }) {
  const v = payload?.verdict;
  const a = payload?.asset;
  const label = a ? `${a.name} (${a.ticker})` : String(query).toUpperCase();
  const score = v ? String(v.score).replace(/^-/, '−') : '';
  const title = v ? `${a.ticker}: ${v.verdict}, score ${score} · TRIAD second opinion` : `${label} · TRIAD second opinion`;
  const desc = v
    ? `${label} checked on ${payload.mode === 'live' ? 'live' : 'sample'} Centaur data. ${String(v.reason || '').replace(/^./, (c) => c.toUpperCase())}. Crowd ${v.crowdDirection || 'unclear'}, coverage ${v.coverage} of ${v.coverageTotal}.${trader ? ` Trader checked: ${trader}.` : ''} Trader, crowd and thesis before you copy.`
    : 'Evaluate the trader, the positioning and the thesis before you copy a trade. Powered by Centaur.';
  const target = `/#/overview?q=${encodeURIComponent(query)}${trader ? `&trader=${encodeURIComponent(trader)}` : ''}`;
  const self = `${origin}/v/${encodeURIComponent(query)}${trader ? `?trader=${encodeURIComponent(trader)}` : ''}`;
  const img = `${origin}/brand/og-image.png`;
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">
<title>${htmlEsc(title)}</title>
<meta name="description" content="${htmlEsc(desc)}">
<meta property="og:type" content="website"><meta property="og:site_name" content="TRIAD">
<meta property="og:title" content="${htmlEsc(title)}"><meta property="og:description" content="${htmlEsc(desc)}">
<meta property="og:url" content="${htmlEsc(self)}"><meta property="og:image" content="${htmlEsc(img)}">
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${htmlEsc(title)}">
<meta name="twitter:description" content="${htmlEsc(desc)}"><meta name="twitter:image" content="${htmlEsc(img)}">
<meta http-equiv="refresh" content="0;url=${htmlEsc(target)}">
</head><body><p><a href="${htmlEsc(target)}">Open the ${htmlEsc(label)} second opinion on TRIAD</a></p>
<script>location.replace(${JSON.stringify(target)})</script></body></html>`;
}
async function serveShareLink(req, res, url) {
  let query = '';
  try { query = decodeURIComponent(url.pathname.slice(3).replace(/\/$/, '')); } catch { query = ''; }
  query = query.slice(0, 40);
  const trader = (url.searchParams.get('trader') || '').slice(0, 60);
  let payload = null;
  try {
    const p = query ? await verdictPayload(query, trader) : null;
    if (p?.verdict && p.asset) payload = p;
  } catch { payload = null; }
  const proto = String(req.headers['x-forwarded-proto'] || 'http').split(',')[0];
  const origin = `${proto}://${req.headers.host || 'localhost'}`;
  const body = shareLinkHtml({ query: query || 'BTC', trader, payload, origin });
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'public, max-age=300' });
  return res.end(req.method === 'HEAD' ? undefined : body);
}

async function verdictPayload(query, traderQuery) {
  const { asset, ambiguous } = await resolveAssetDetailed(query);
  if (!asset && ambiguous.length) {
    return { mode: mode(), ambiguousAsset: ambiguous.map(publicAsset), query: String(query) };
  }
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

  // Rich rows for every trader named on this asset. Positioning and
  // specialist ids come first so the stats cap covers them before
  // thesis backers. Unresolved ids are omitted, never placeholdered.
  const traderIds = [
    ...(assetStats?.summary?.topTraderIds?.long || []),
    ...(assetStats?.summary?.topTraderIds?.short || []),
    ...(input.specialists?.specialists || []).map((s) => s.traderId),
    ...(theses || []).flatMap((t) => (t.latestSupport || []).map((s) => s.traderId)),
  ];
  const rankingsResult = await rankingsOrError();
  const richById = await richRowsForIds(traderIds, {
    statsCap: 50, rankMap: rankMapFrom(rankingsResult.rankings),
  });
  const richList = (ids, limit) => uniqueIds(ids)
    .map((id) => richById.get(id)).filter(Boolean).slice(0, limit);

  const thesisShape = (t) => ({
    id: t.id, side: t.side, title: t.title, statement: t.statement,
    category: t.category, horizon: t.horizon, status: t.status,
    importance: t.importance, backerCount: t.backerCount,
    mustBeTrue: t.mustBeTrue, wrongIf: t.wrongIf,
    backers: richList((t.latestSupport || []).map((s) => s.traderId), 3),
  });
  const sortedTheses = [...new Map((theses || []).map((t) => [t.id ?? Symbol(), t])).values()]
    .sort((a, b) => (b.importance || 0) - (a.importance || 0));

  const payload = {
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
        ? `${traderLayer.trader.name} reads ${traderLayer.assessment.label} on ${traderLayer.assessment.sampleSize} scored public calls. Adjustment ${verdict.traderAdjustment > 0 ? '+' : ''}${String(verdict.traderAdjustment).replace(/^-/, '−')}${verdict.capped ? ', capped so a weak source cannot carry a follow' : ''}.`
        : traderLayer?.notFound
          ? `No tracked trader matched "${traderLayer.query}". Trade and thesis layers only.`
          : 'No trader named. Add one to check the source behind the call.',
      trade: `Trade layer score ${String(verdict.baseScore).replace(/^-/, '−')} from ${verdict.coverage} of ${verdict.coverageTotal} Centaur signals. Crowd is ${verdict.crowdDirection || 'unclear'}.`,
      thesis: theses && theses.length
        ? `${theses.length} ranked theses weighed, strongest arguments shown with backers and wrong if lines.`
        : 'No ranked theses available on this asset right now.',
    },
    positioning: assetStats?.summary?.marketPositioning || null,
    rankingsError: rankingsResult.error,
    topTraders: {
      long: richList(assetStats?.summary?.topTraderIds?.long || [], 4),
      short: richList(assetStats?.summary?.topTraderIds?.short || [], 4),
    },
    specialists: (input.specialists?.specialists || [])
      .filter((s) => richById.has(s.traderId))
      .map((s) => ({
        trader: richById.get(s.traderId),
        traderId: s.traderId,
        evaluatedCount: s.evaluatedCount, winRatePercent: s.winRatePercent,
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
  payload.upgrades = verdictUpgrades(payload);
  return payload;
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
      coverageTotal: 5, coverageBasis: 'quick positioning signals, theses not read for row scores',
      ...(extraFn ? extraFn(row) : {}),
    };
  });
}

async function thesisRows() {
  const theses = await getTopTheses();
  if (theses === null) return null;
  const uniqueTheses = [...new Map(theses.map((t) => [t.id ?? Symbol(), t])).values()]
    .sort((a, b) => (b.importance || 0) - (a.importance || 0));
  const assetIds = [...new Set(uniqueTheses.map((t) => t.assetId).filter(Boolean))];
  // Backers enriched as rich rows. Identity resolves for every backer;
  // stats enrichment is capped at the first 50 backer ids in thesis
  // importance order, and rows beyond the cap say statsAvailable false
  // with null label and scores rather than a fake unproven read.
  const traderIds = uniqueTheses.flatMap((t) => (t.latestSupport || []).map((x) => x.traderId));
  const [assets, rankingsResult] = await Promise.all([
    getAssetsByIds(assetIds), rankingsOrError(),
  ]);
  const richById = await richRowsForIds(traderIds, {
    statsCap: 50, rankMap: rankMapFrom(rankingsResult.rankings),
  });
  return uniqueTheses.map((t) => ({
    id: t.id, side: t.side, title: t.title, statement: t.statement,
    category: t.category, horizon: t.horizon, status: t.status,
    importance: t.importance, backerCount: t.backerCount,
    mustBeTrue: t.mustBeTrue, wrongIf: t.wrongIf,
    assetId: t.assetId || null,
    asset: t.assetId ? publicAsset(assets.get(t.assetId)) : null,
    assetTicker: t.assetId ? (publicAsset(assets.get(t.assetId))?.ticker || null) : null,
    backers: uniqueIds((t.latestSupport || []).map((x) => x.traderId))
      .map((id) => richById.get(id)).filter(Boolean).slice(0, 4),
  }));
}

// Trader discovery. No query in live mode seeds from the Centaur
// win-rate rankings top 50, never alphabetical directory order. A
// query searches the directory (50 deep) and annotates rank where the
// trader is ranked. Sample mode reads every fixture. Rows are rich
// trader rows; filters and pagination apply after enrichment so label
// and sample filters judge the real record.
async function discoverPayload(query, sort = 'evidence', options = {}) {
  const q = String(query || '').trim();
  const sortKey = { winrate: 'winrate', winRate: 'winrate', win_rate: 'winrate' }[sort]
    || (['evidence', 'skill', 'sample', 'audience', 'name'].includes(sort) ? sort : 'evidence');
  const page = Math.min(1000, Math.max(1, Math.floor(Number(options.page) || 1)));
  const pageSize = Math.min(50, Math.max(1, Math.floor(Number(options.pageSize) || 50)));
  const platform = options.platform ? String(options.platform).trim().toLowerCase() : null;
  const label = options.label ? String(options.label).trim().toLowerCase() : null;
  const minSample = Number.isFinite(Number(options.minSample)) && options.minSample !== null
    && options.minSample !== undefined && options.minSample !== ''
    ? Math.max(0, Math.floor(Number(options.minSample))) : null;

  let traders;
  let rankings = null;
  let rankingsError = null;
  let seed;
  if (!q && mode() === 'live') {
    // Rankings failure here is the honest answer: falling back to
    // alphabetical directory order would silently restore the bug.
    rankings = await getTraderRankings(50);
    seed = 'rankings';
    const ids = uniqueIds((rankings.results || []).map((r) => r.traderId ?? r.trader?.id));
    const tradersMap = await fetchTradersMap(ids);
    traders = ids.map((id) => tradersMap.get(id)).filter(Boolean);
  } else if (!q) {
    seed = 'sample-fixtures';
    const [all, rankingsResult] = await Promise.all([
      searchTraders('', 50), rankingsOrError(),
    ]);
    traders = all;
    rankings = rankingsResult.rankings;
    rankingsError = rankingsResult.error;
  } else {
    seed = 'search';
    const [found, rankingsResult] = await Promise.all([
      searchTraders(q, 50), rankingsOrError(),
    ]);
    traders = found;
    rankings = rankingsResult.rankings;
    rankingsError = rankingsResult.error;
  }
  const rankMap = rankMapFrom(rankings);
  const statsMap = await fetchStatsMap(traders.map((t) => t.id), 50);
  let rows = traders
    .map((t) => richTraderRow(t, {
      stats: statsMap.get(t.id) || null,
      rankRow: rankMap.get(t.id) || null,
    }))
    .filter(Boolean);
  const totalBeforeFilters = rows.length;
  if (platform) rows = rows.filter((r) => (r.platform || '').toLowerCase() === platform);
  if (label) rows = rows.filter((r) => (r.label || '').toLowerCase() === label);
  if (minSample !== null) rows = rows.filter((r) => (r.sampleSize || 0) >= minSample);
  const nullLast = (v) => (v === null || v === undefined ? -Infinity : v);
  const sorters = {
    evidence: (a, b) => nullLast(b.evidenceScore) - nullLast(a.evidenceScore)
      || nullLast(b.skillScore) - nullLast(a.skillScore)
      || (b.sampleSize || 0) - (a.sampleSize || 0),
    skill: (a, b) => nullLast(b.skillScore) - nullLast(a.skillScore)
      || (b.sampleSize || 0) - (a.sampleSize || 0),
    sample: (a, b) => (b.sampleSize || 0) - (a.sampleSize || 0)
      || nullLast(b.evidenceScore) - nullLast(a.evidenceScore),
    audience: (a, b) => (b.audienceCount || 0) - (a.audienceCount || 0),
    name: (a, b) => String(a.name || '').localeCompare(String(b.name || '')),
    winrate: (a, b) => nullLast(b.winRate30d) - nullLast(a.winRate30d)
      || (b.sampleSize || 0) - (a.sampleSize || 0),
  };
  rows.sort(sorters[sortKey]);
  const total = rows.length;
  const start = (page - 1) * pageSize;
  const pageRows = rows.slice(start, start + pageSize);
  return {
    mode: mode(),
    generatedAt: new Date().toISOString(),
    query: q || null,
    sort: sortKey,
    seed,
    filters: { platform, label, minSample },
    traders: pageRows,
    total,
    totalBeforeFilters,
    page,
    pageSize,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
    hasMore: start + pageRows.length < total,
    rankedCandidates: rankings?.meta?.totalCandidates ?? null,
    rankingsReturned: (rankings?.results || []).length || null,
    rankingsBasis: rankings
      ? 'Centaur win rate rankings, 30D, at least 20 positions'
      : null,
    rankingsError,
  };
}

// Overview rows are slimmed to the fields the dashboard renders. The
// full rich row repeats identity under trader/source/linkedAccounts
// plus windows and evidence detail; on the overview that duplication
// was most of a 147KB payload. Detail views keep the full row.
function slimTraderRow(row, { chip = false } = {}) {
  if (!row) return null;
  const t = row.trader || row;
  const slim = {
    id: t.id ?? row.id ?? null, name: t.name || row.name || null,
    slug: t.slug || row.slug || null, displayName: t.displayName || row.displayName || null,
    avatarUrl: t.avatarUrl || row.avatarUrl || null, handle: t.handle || row.handle || null,
    platform: t.platform || row.platform || null,
    audienceCount: t.audienceCount ?? row.audienceCount ?? null,
    profileUrl: t.profileUrl || row.profileUrl || null,
    linkedAccounts: t.linkedAccounts || row.linkedAccounts || null,
    label: row.label ?? null, rank: row.rank ?? null,
  };
  if (chip) return slim;
  return {
    ...slim,
    trader: slim,
    skillScore: row.skillScore ?? null, sampleSize: row.sampleSize ?? null,
    confidence: row.confidence ?? null, evidenceScore: row.evidenceScore ?? null,
    winRate30d: row.winRate30d ?? null, median30d: row.median30d ?? null,
    average30d: row.average30d ?? null, sharpe30d: row.sharpe30d ?? null,
    directionBias: row.directionBias || null,
    recentCall: row.recentCall || null,
  };
}
const slimThesis = (t) => ({
  ...t,
  backers: (t.backers || []).map((b) => slimTraderRow(b, { chip: true })).filter(Boolean),
});

async function overviewPayload() {
  const [signals, board, discover, theses, evidenceResult] = await Promise.all([
    getSignals(), boardPayload(),
    discoverPayload('', 'evidence', { pageSize: 50 }), thesisRows(),
    getEvidence({ limit: 12 })
      .then((evidence) => ({ evidence, error: null }))
      .catch((err) => ({
        evidence: { feed: [], events: [], messages: [], errors: {} },
        error: { code: err.code || 'ERROR', message: err.message },
      })),
  ]);
  const disagreementRaw = [...(signals.smartMoney?.results || [])]
    .filter((r) => r.smart?.direction && r.crowd?.direction && r.smart.direction !== r.crowd.direction)
    .sort((a, b) => (b.gap || 0) - (a.gap || 0)).slice(0, 8);
  const [disagreement, trending, specialists, leaders] = await Promise.all([
    shapedSignalRows(disagreementRaw, signals, (r) => ({
      smartDirection: r.smart.direction, crowdDirection: r.crowd.direction, gap: r.gap,
      smartNetPercent: r.smart.netPercent, crowdNetPercent: r.crowd.netPercent,
    })),
    shapedSignalRows((signals.trending?.results || []).slice(0, 8), signals),
    shapedSignalRows((signals.specialists?.results || []).slice(0, 8), signals,
      (r) => ({ specialistCount: (r.specialists || []).length })),
    shapedSignalRows((signals.leadersBook?.confluence || []).slice(0, 8), signals,
      (r) => ({ leaderNet: r.netCount ?? r.net ?? null })),
  ]);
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
  // Live trader infusion: top eight evidence-ranked rich rows, each
  // with its most recent call. Positions are read individually for the
  // top six (bounded); the feed is the fallback match for the rest.
  const evidence = evidenceResult.evidence;
  const topRows = discover.traders.slice(0, 8);
  const positionsByTrader = await getTraderPositionsMany(
    topRows.slice(0, 6).map((r) => r.id), 20,
  );
  const portfoliosRaw = [...(signals.leadersBook?.portfolios || [])]
    .sort((a, b) => (a.rank ?? Infinity) - (b.rank ?? Infinity))
    .slice(0, 6);
  const discoverById = new Map(discover.traders.map((r) => [r.id, r]));
  const leaderRichById = await richRowsForIds(
    portfoliosRaw.map((p) => p.traderId).filter((id) => !discoverById.has(id)),
    { statsCap: 50 },
  );
  for (const [id, row] of discoverById) {
    if (portfoliosRaw.some((p) => p.traderId === id)) leaderRichById.set(id, row);
  }
  const activityTraderIds = uniqueIds([
    ...(evidence.feed || []).map((g) => g.trader?.id),
    ...(evidence.events || []).map((e) => e.traderId),
    ...(evidence.messages || []).map((m) => m.traderId),
  ]);
  const activityTraders = await fetchTradersMap(activityTraderIds);
  // Asset read caps at 100 ids: latest call per top trader first,
  // then leaders positions, then activity assets.
  const latestPositionAssetIds = topRows.slice(0, 6).map((row) => {
    const positions = [...(positionsByTrader.get(row.id) || [])]
      .sort((a, b) => String(b.openAt || b.openedAt || '')
        .localeCompare(String(a.openAt || a.openedAt || '')));
    return positions[0]?.assetId;
  });
  const overviewAssetIds = uniqueIds([
    ...latestPositionAssetIds,
    ...portfoliosRaw.flatMap((p) => (p.positions || []).slice(0, 12).map((x) => x.assetId)),
    ...(evidence.events || []).map((e) => e.assetId),
    ...(evidence.feed || []).flatMap((g) => [
      ...(g.events || []).map((e) => e.assetId ?? e.asset?.id),
      ...(g.views || []).map((v) => v.assetId ?? v.asset?.id),
    ]),
  ]);
  const overviewAssets = await getAssetsByIds(overviewAssetIds);
  const overviewMessages = new Map((evidence.messages || []).map((message) => [
    String(message.id), shapeMessage(message, activityTraders),
  ]));
  const recentTraderActivity = (evidence.feed || []).slice(0, 8)
    .map((g) => shapeFeedGroup(g, activityTraders, overviewAssets, overviewMessages));
  const feedByTrader = new Map();
  for (const item of recentTraderActivity) {
    if (item.trader?.id && !feedByTrader.has(item.trader.id)) {
      feedByTrader.set(item.trader.id, item);
    }
  }
  const topTraders = topRows.map((row) => {
    const positions = [...(positionsByTrader.get(row.id) || [])]
      .sort((a, b) => String(b.openAt || b.openedAt || '')
        .localeCompare(String(a.openAt || a.openedAt || '')));
    let recentCall = null;
    if (positions.length) {
      recentCall = { kind: 'position', ...shapePositionRow(positions[0], overviewAssets) };
    } else if (feedByTrader.has(row.id)) {
      const item = feedByTrader.get(row.id);
      const first = item.events[0] || item.views[0] || null;
      recentCall = first ? {
        ...first,
        kind: first.recordType,
        at: first.timeOfEvent || first.writtenAt || item.writtenAt,
        text: item.text,
        url: item.url,
        platform: item.platform,
      } : null;
    }
    return { ...row, recentCall };
  });
  const leadersPortfolios = portfoliosRaw
    .filter((p) => leaderRichById.has(p.traderId))
    .map((p) => ({
      trader: leaderRichById.get(p.traderId),
      traderId: p.traderId,
      rank: p.rank ?? null,
      medianReturnPercent: p.medianReturnPercent ?? null,
      evaluatedCount: p.evaluatedCount ?? null,
      positions: (p.positions || []).slice(0, 12).map((x) => shapePositionRow({
        ...x,
        id: x.id ?? x.positionId ?? null,
        traderId: x.traderId ?? p.traderId,
      }, overviewAssets)),
      positionsReturned: Math.min(12, (p.positions || []).length),
      positionsTotal: (p.positions || []).length,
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
    id: t.trader.id,
    name: t.trader.name, ref: t.trader.slug || t.trader.handle || t.trader.name,
    slug: t.trader.slug, displayName: t.trader.displayName,
    avatarUrl: t.trader.avatarUrl, handle: t.trader.handle,
    platform: t.trader.platform, audienceCount: t.trader.audienceCount,
    profileUrl: t.trader.profileUrl,
    label: t.label, skillScore: t.skillScore, sampleSize: t.sampleSize,
    confidence: t.confidence, evidenceScore: t.evidenceScore, rank: t.rank,
    winRate30d: t.winRate30d, median30d: t.median30d,
  });
  const examples = {
    asset: exampleAssetRow ? publicAsset(exampleAssetRow.asset) : null,
    strongTrader: traderRef(strong),
    weakTrader: traderRef(weak),
    compare: [strong, weak].filter(Boolean).map((t) => t.trader.slug || t.trader.handle || t.trader.name),
  };
  const generatedAt = new Date().toISOString();
  const freshness = freshnessSummary(positionViews, generatedAt);
  return {
    mode: mode(),
    generatedAt,
    calculationAt: freshness.oldestCalculationAt,
    freshness,
    signalErrors: signals._errors || {},
    summary: {
      countsBasis: 'counts among rows returned in this read, capped per view, not the full tracked universe',
      countsAmongReturned: true,
      crowdedCount: board.crowded.length,
      earlyCount: board.early.length,
      disagreementCount: disagreement.length,
      provenTraders: discover.traders.filter((t) => t.label === 'Proven').length,
      provenTradersBasis: discover.seed === 'rankings' && discover.rankedCandidates
        ? `proven among the ${discover.traders.length} ranked traders read, from ${discover.rankedCandidates} ranked candidates, not the full tracked universe`
        : 'proven among the traders shown in this read, not the full tracked universe',
      rankedCandidates: discover.rankedCandidates,
      rankedTradersRead: discover.traders.filter((t) => t.rank).length,
      trackedTradersShown: topTraders.length,
      thesesShown: theses ? theses.length : 0,
    },
    crowded: board.crowded,
    positioningAlternatives: positioningAlternatives({
      crowded: board.crowded, disagreement, specialists, leaders,
    }),
    early: board.early,
    trending,
    specialists,
    leaders,
    positionViews,
    disagreement,
    disagreementMapRows: disagreementRows({ disagreement }),
    topTraders: topTraders.map((r) => slimTraderRow(r)),
    recentTraderActivity,
    recentTraderActivityError: evidenceResult.error,
    leadersPortfolios: leadersPortfolios.map((p) => ({ ...p, trader: slimTraderRow(p.trader) })),
    examples,
    scoreNote: 'Row scores are quick scores from positioning signals only. Open an asset for the full verdict with theses, positioning detail and the trader layer.',
    thesisDevelopments: (theses || []).slice(0, 6).map(slimThesis),
    thesesAvailable: theses !== null,
  };
}

// Overview memo with stale while revalidate: one shaping pass serves
// every visitor for 30 seconds, and a stale copy answers instantly
// while one background refresh runs, so cache expiry never costs a
// visitor the full upstream fan out.
let overviewMemo = { at: 0, payload: null, promise: null, mode: null };
async function overviewPayloadCached() {
  const now = Date.now();
  const fresh = overviewMemo.payload && overviewMemo.mode === mode() && now - overviewMemo.at < 30000;
  if (fresh) return overviewMemo.payload;
  if (!overviewMemo.promise) {
    overviewMemo.promise = overviewPayload()
      .then((payload) => {
        overviewMemo = { at: Date.now(), payload, promise: null, mode: payload.mode };
        return payload;
      })
      .catch((err) => { overviewMemo.promise = null; throw err; });
  }
  if (overviewMemo.payload && overviewMemo.mode === mode() && now - overviewMemo.at < 300000) {
    overviewMemo.promise.catch(() => {});
    return overviewMemo.payload;
  }
  return overviewMemo.promise;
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
      coverage: verdict.coverage, coverageTotal: verdict.coverageTotal,
      crowdDirection: verdict.crowdDirection,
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
    assetsPayload(q), discoverPayload(q, 'evidence'), thesisRows(),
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
  const overview = await overviewPayloadCached();
  let verdict = null;
  if (parsed.asset) verdict = await verdictPayload(parsed.asset, '');
  let compare = [];
  if (parsed.intent === 'compare') {
    const discover = await discoverPayload('', 'evidence', { pageSize: 50 });
    const lower = question.toLowerCase();
    const named = discover.traders.filter((t) =>
      lower.includes(t.trader.name.toLowerCase()) || (t.trader.handle && lower.includes(t.trader.handle.toLowerCase())));
    const picks = named.length >= 2 ? named : discover.traders.slice(0, 2);
    compare = (await comparePayload(picks.map((t) => t.trader.slug || t.trader.name))).traders;
  }
  const discover = await discoverPayload('', 'evidence', { pageSize: 50 });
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
    listTraders: async () => (await discoverPayload('', 'evidence', { pageSize: 50 })).traders,
    checkAsset: (asset, traderRef) => verdictPayload(asset, traderRef || ''),
    traderReceipts: (ref) => traderLayerPayload(ref),
    compareTraders: async (refs) => (await comparePayload(refs)).traders,
    crowdedTrending: () => overviewPayloadCached(),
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
      return { kind: 'asset', key: pub.slug || pub.ticker, slug: pub.slug || null, ticker: pub.ticker || null, label: `${pub.ticker} ${pub.name}${pub.assetClass ? ` (${pub.assetClass})` : ''}`, record: pub };
    },
  }, { mode: mode() });
  aiUsage.requests += 1;
  if (result.grounded) aiUsage.grounded += 1; else aiUsage.insufficient += 1;
  aiUsage.lastAt = new Date().toISOString();
  return { ...result, generatedAt: new Date().toISOString(), layer: 'interpretation', layerNote: 'Guardian reading grounded in the cited verified records. Interpretation is not fact. Calculated scores inside cite the published formula in Settings.' };
}

// Evidence shaping with full identity. A resolved directory record
// wins; otherwise the source identity carried on the feed or message
// record is the identity (real retrieved data). When neither exists
// trader is null and traderId stands alone. Placeholder names are
// never invented.
function evidenceTrader(traderId, identity, tradersMap, feedTrader = null) {
  const resolved = traderId ? tradersMap?.get(traderId) : null;
  if (resolved) return publicTrader(resolved);
  if (feedTrader?.name || feedTrader?.avatarUrl) {
    return publicTrader({
      ...feedTrader,
      id: feedTrader.id ?? traderId ?? null,
      source: identity || feedTrader.source || null,
    });
  }
  return publicIdentity(identity, traderId ?? null);
}
function evidenceAsset(assetId, inlineAsset, assetsMap) {
  const resolved = assetId ? publicAsset(assetsMap?.get(assetId)) : null;
  if (resolved) return resolved;
  if (inlineAsset?.name || inlineAsset?.symbol) {
    return {
      id: inlineAsset.id ?? assetId ?? null,
      name: inlineAsset.name || null,
      symbol: inlineAsset.symbol || null,
      slug: inlineAsset.slug || null,
      assetClass: inlineAsset.assetClass || null,
      ticker: inlineAsset.ticker || inlineAsset.symbol || null,
    };
  }
  return null;
}
function shapeFeedGroup(group, tradersMap, assetsMap, messagesById = new Map()) {
  const identity = group.source?.identity || null;
  const traderId = group.trader?.id ?? null;
  const trader = evidenceTrader(traderId, identity, tradersMap, group.trader);
  const sourceMessage = messagesById.get(String(group.id)) || null;
  const shapeRef = (ref, recordType) => {
    const assetId = ref.assetId ?? ref.asset?.id ?? null;
    const asset = evidenceAsset(assetId, ref.asset, assetsMap);
    const context = {
      traderId: ref.traderId ?? traderId,
      assetId,
      writtenAt: ref.writtenAt || group.writtenAt,
      timeOfEvent: ref.timeOfEvent || group.writtenAt,
      sourceMessageId: ref.sourceMessageId || ref.messageId || group.id,
    };
    const normalized = recordType === 'trade_view'
      ? normalizeTradeView(ref, context)
      : normalizeTradingEvent(ref, context);
    return {
      ...normalized,
      asset,
      assetTicker: asset?.ticker || null,
      assetName: asset?.name || null,
      trader,
      sourceMessage: messagesById.get(String(normalized.sourceMessageId)) || sourceMessage,
    };
  };
  return {
    id: group.id, writtenAt: group.writtenAt,
    platform: group.source?.platform || identity?.platform || trader?.platform || null,
    text: (group.source?.text || '').slice(0, 600),
    url: httpsOnly(group.source?.url),
    trader,
    traderId,
    identity: trader?.source || publicSource(identity) || null,
    sourceMessage,
    events: (group.events || []).map((event) => shapeRef(event, 'trading_event')),
    views: (group.views || []).map((view) => shapeRef(view, 'trade_view')),
  };
}
function shapeEvent(event, tradersMap, assetsMap, messagesById = new Map()) {
  const asset = evidenceAsset(event.assetId, event.asset, assetsMap);
  const normalized = normalizeTradingEvent(event);
  return {
    ...normalized,
    price: event.price ?? null, quoteSymbol: event.quoteSymbol || null,
    trader: evidenceTrader(event.traderId, event.source?.identity || null, tradersMap),
    asset,
    assetTicker: asset?.ticker || null,
    assetName: asset?.name || null,
    sourceMessage: normalized.sourceMessageId
      ? messagesById.get(String(normalized.sourceMessageId)) || null
      : null,
    priceStatus: event.priceStatus || null,
  };
}
function shapeMessage(message, tradersMap) {
  const identity = message.source?.identity || null;
  const trader = evidenceTrader(message.traderId, identity, tradersMap);
  return {
    id: message.id,
    trader,
    traderId: message.traderId ?? null,
    identity: trader?.source || publicSource(identity) || null,
    platform: message.source?.platform || message.source?.preview?.platform
      || identity?.platform || trader?.platform || null,
    handle: identity?.handle || trader?.handle || null,
    displayName: identity?.displayName || trader?.displayName || null,
    avatarUrl: httpsOnly(identity?.avatarUrl) || trader?.avatarUrl || null,
    audienceCount: identity?.audienceCount ?? trader?.audienceCount ?? null,
    profileUrl: httpsOnly(identity?.profileUrl) || trader?.profileUrl || null,
    writtenAt: message.source?.preview?.writtenAt || null,
    text: (message.source?.preview?.text || '').slice(0, 600),
    url: httpsOnly(message.source?.preview?.url),
    isReply: message.source?.preview?.isReply === true,
    isQuote: message.source?.preview?.isQuote === true,
  };
}

async function thesisDetailPayload(id) {
  const detail = await getThesisDetail(id);
  if (!detail) return null;
  const thesis = detail.thesis || {};
  const assetId = thesis.assetId || null;
  const backerItems = detail.backers?.items || [];
  const [assets, rankingsResult] = await Promise.all([
    assetId ? getAssetsByIds([assetId]) : Promise.resolve(new Map()),
    rankingsOrError(),
  ]);
  const richById = await richRowsForIds(backerItems.map((b) => b.traderId), {
    statsCap: 50, rankMap: rankMapFrom(rankingsResult.rankings),
  });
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
    rankingsError: rankingsResult.error,
    backers: {
      total: detail.backers?.total ?? thesis.backerCount ?? 0,
      returned: detail.backers?.returned ?? backerItems.length,
      items: backerItems.map((b) => {
        const rich = richById.get(b.traderId) || null;
        // A detail-supplied name is real only when it is not the old
        // placeholder shape. Unresolved backers keep their weight and
        // timing with trader and traderName null.
        const detailName = b.traderName && !isPlaceholderTraderName(b.traderName, b.traderId)
          ? b.traderName : null;
        return {
          traderId: b.traderId,
          traderName: rich?.name || detailName,
          trader: rich,
          label: rich?.label ?? null,
          skillScore: rich?.skillScore ?? null,
          sampleSize: rich?.sampleSize ?? null,
          confidence: rich?.confidence ?? null,
          evidenceScore: rich?.evidenceScore ?? null,
          rank: rich?.rank ?? null,
          weight: b.weight ?? null,
          counts: b.counts ?? null,
          muted: b.muted ?? null,
          firstVoicedAt: b.firstVoicedAt || null,
          lastVoicedAt: b.lastVoicedAt || null,
          lastSupportAt: b.lastSupportAt || null,
          holding: b.holding ?? null,
          reasonsTotal: b.reasonsTotal ?? null,
          reasons: b.reasons || [],
        };
      }),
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

async function evidencePayload(traderQuery, assetQuery, recordType = 'all') {
  let trader = null;
  let asset = null;
  if (traderQuery) trader = await resolveTrader(traderQuery);
  if (assetQuery) {
    const detailed = await resolveAssetDetailed(assetQuery);
    if (!detailed.asset && detailed.ambiguous.length) {
      return { mode: mode(), ambiguousAsset: detailed.ambiguous.map(publicAsset), query: String(assetQuery) };
    }
    asset = detailed.asset;
  }
  const [evidence, traderPositions] = await Promise.all([
    getEvidence({
      traderId: trader?.id || null, assetId: asset?.id || null, limit: 12,
    }),
    trader ? getTraderPositions(trader.id, 25) : Promise.resolve([]),
  ]);
  const positionsRaw = traderPositions.filter((position) => (
    !asset || position.assetId === asset.id
  ));
  const traderIds = uniqueIds([
    ...(evidence.feed || []).map((g) => g.trader?.id),
    ...(evidence.events || []).map((e) => e.traderId),
    ...(evidence.messages || []).map((m) => m.traderId),
    ...positionsRaw.map((p) => p.traderId),
  ]);
  const assetIds = uniqueIds([
    ...(evidence.events || []).map((e) => e.assetId),
    ...(evidence.feed || []).flatMap((g) => [
      ...(g.events || []).map((e) => e.assetId ?? e.asset?.id),
      ...(g.views || []).map((v) => v.assetId ?? v.asset?.id),
    ]),
    ...positionsRaw.map((p) => p.assetId),
  ]);
  const [traders, assets] = await Promise.all([
    fetchTradersMap(traderIds), getAssetsByIds(assetIds),
  ]);
  if (trader && !traders.has(trader.id)) traders.set(trader.id, trader);
  const messages = (evidence.messages || [])
    .filter((m) => !asset
      || (evidence.events || []).some((e) => (e.sourceMessageId || e.messageId) === m.id)
      || (evidence.feed || []).some((g) => g.id === m.id))
    .map((m) => shapeMessage(m, traders));
  const messagesById = new Map(messages.map((message) => [String(message.id), message]));
  const feed = (evidence.feed || []).map((g) => shapeFeedGroup(g, traders, assets, messagesById));
  const events = (evidence.events || []).map((e) => shapeEvent(e, traders, assets, messagesById));
  const positions = positionsRaw.map((position) => ({
    ...shapePositionRow(position, assets),
    trader: evidenceTrader(position.traderId, null, traders),
  }));
  const uniqueById = (records) => [...new Map(
    records.map((record) => [String(record.id), record]),
  ).values()];
  const views = uniqueById(feed.flatMap((group) => group.views || []));
  const tradingEvents = uniqueById([
    ...feed.flatMap((group) => group.events || []),
    ...events,
  ]);
  const allRecords = [...views, ...tradingEvents, ...positions];
  const records = recordType === 'all'
    ? allRecords
    : allRecords.filter((record) => record.recordType === recordType);
  const filteredFeed = feed.map((group) => ({
    ...group,
    events: recordType === 'all' || recordType === 'trading_event' ? group.events : [],
    views: recordType === 'all' || recordType === 'trade_view' ? group.views : [],
  })).filter((group) => recordType === 'all' || group.events.length || group.views.length);
  return {
    mode: mode(),
    generatedAt: new Date().toISOString(),
    scope: {
      trader: trader ? publicTrader(trader) : null,
      traderQuery: traderQuery || null,
      asset: asset ? publicAsset(asset) : null,
      assetQuery: assetQuery || null,
      recordType,
    },
    errors: evidence.errors || {},
    feed: filteredFeed,
    events: recordType === 'all' || recordType === 'trading_event' ? events : [],
    views: recordType === 'all' || recordType === 'trade_view' ? views : [],
    positions: recordType === 'all' || recordType === 'position' ? positions : [],
    records,
    recordCounts: summarizeRecords({ views, events: tradingEvents, positions }),
    recordMethodology: RECORD_METHODOLOGY,
    positionsScope: trader
      ? 'Positions are retrieved for the named trader and then matched to the asset filter when one is set.'
      : 'Name a trader to include positions. TRIAD does not invent a market wide position list from feed records.',
    messages,
    note: 'Source posts are untrusted evidence. Text is stripped of HTML on the server and escaped in the UI. Feed covers seven days, events and messages ninety by default upstream.',
  };
}

// Discover query parameters: platform, label, minSample, page,
// pageSize. Whole numbers only; anything else is a 400, not a silent
// clamp, so a mistyped filter never reads as an empty result set.
function discoverOptionsFrom(url) {
  const options = {};
  const platform = cappedParam(url, 'platform', 32);
  const label = cappedParam(url, 'label', 32);
  if (platform) options.platform = platform;
  if (label) options.label = label;
  for (const name of ['minSample', 'page', 'pageSize']) {
    const raw = url.searchParams.get(name);
    if (raw === null || raw === '') continue;
    if (!/^\d{1,6}$/.test(raw.trim())) {
      return { error: `${{ minSample: 'Minimum sample', page: 'Page', pageSize: 'Page size' }[name] || 'Value'} must be a whole number.` };
    }
    options[name] = Number(raw);
  }
  return { options };
}

export function createAppServer(options = {}) {
  const avatarProxy = options.avatarProxy || createAvatarProxy({ fetchImpl: options.avatarFetch });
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
        if (path === '/api/avatar') {
          if (rateLimited(ip, 600, 'avatar')) return tooMany(res);
          const rawUrl = url.searchParams.get('url') || '';
          try {
            const avatar = await avatarProxy.get(rawUrl);
            const etag = '"' + createHash('sha256').update(avatar.bytes).digest('hex').slice(0, 32) + '"';
            const headers = {
              'content-type': avatar.contentType,
              'content-length': avatar.bytes.length,
              'cache-control': 'public, max-age=86400, stale-while-revalidate=604800',
              etag,
              'x-content-type-options': 'nosniff',
              'cross-origin-resource-policy': 'same-origin',
            };
            if (req.headers['if-none-match'] === etag) {
              res.writeHead(304, headers);
              return res.end();
            }
            res.writeHead(200, headers);
            return res.end(req.method === 'HEAD' ? undefined : avatar.bytes);
          } catch (error) {
            return sendJson(res, error.status || 502, {
              success: false,
              error: { code: error.code || 'AVATAR_UNAVAILABLE', message: 'Trader avatar is unavailable.' },
            });
          }
        }
        if (path === '/api/health') {
          const snapshots = await snapshotCollector.ensureLoaded();
          const breaker = circuitBreakerState();
          // ok reflects upstream reachability as far as this process
          // knows it: sample mode is healthy by design, an open
          // breaker is not ok, half open and recent failures read
          // degraded. HTTP stays 200 so platform health checks keep
          // the process alive while status fields tell the truth.
          const upstreamStatus = mode() === 'sample' ? 'sample'
            : breaker.state === 'open' ? 'unavailable'
            : breaker.state === 'half-open' || breaker.consecutiveFailures > 0 ? 'degraded'
            : 'ok';
          return sendJson(res, 200, { success: true, data: {
            ok: upstreamStatus !== 'unavailable',
            status: upstreamStatus,
            upstream: { provider: mode() === 'live' ? 'centaur' : 'sample', configured: mode() === 'live', status: upstreamStatus, circuitBreaker: breaker },
            mode: mode(), cache: cacheStats(), circuitBreaker: breaker,
            freshnessThresholds: FRESHNESS_THRESHOLDS, methodologyVersion: METHODOLOGY_VERSION,
            snapshots, snapshotScheduler: snapshotScheduler.status(),
          } });
        }
        if (path === '/api/admin/snapshots/capture') {
          if (req.method !== 'POST') {
            return sendJson(res, 405, { success: false, error: { code: 'METHOD_NOT_ALLOWED', message: 'Manual snapshot capture is POST only.' } });
          }
          if (!isAdminRequest(req.headers, process.env)) {
            recordAudit({ action: 'admin.snapshots.capture', actor: 'anonymous', outcome: 'denied' });
            return sendJson(res, 401, { success: false, error: { code: 'ADMIN_UNAUTHORIZED', message: 'Manual snapshot capture requires the operator token. Set TRIAD_ADMIN_TOKEN on the server and send it in the operator token header.' } });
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
          const modeFilter = url.searchParams.get('mode') || mode();
          if (modeFilter !== mode()) {
            return sendJson(res, 400, { success: false, error: { code: 'BAD_MODE', message: 'History only shows the current data mode. Modes are never mixed.' } });
          }
          return sendJson(res, 200, { success: true, data: {
            mode: mode(),
            snapshots: snapshotCollector.list({
              mode: modeFilter,
              limit: validateLimit(url.searchParams.get('limit'), { defaultLimit: 100, max: 1000 }).value ?? 100,
            }),
            status: { ...snapshotCollector.status(), count: snapshotCollector.status().byMode[mode()] || 0, earliestAt: snapshotCollector.list({ mode: mode(), limit: 1000 }).at(-1)?.capturedAt || null, latestAt: snapshotCollector.list({ mode: mode(), limit: 1 })[0]?.capturedAt || null },
            scheduler: snapshotScheduler.status(),
            note: 'Timestamped bundles of the six Position Intelligence views plus theses and asset stats. Live bundles are verified source data as retrieved. Sample bundles are demo data, labelled, never mixed into live history or compare.',
          } });
        }
        if (path === '/api/snapshots/compare') {
          await snapshotCollector.ensureLoaded();
          const asset = cappedParam(url, 'asset');
          if (!asset.trim()) return sendJson(res, 400, { success: false, error: { code: 'MISSING_QUERY', message: 'Pass an asset ticker.' } });
          const modeFilter = url.searchParams.get('mode') || mode();
          if (modeFilter !== mode()) {
            return sendJson(res, 400, { success: false, error: { code: 'BAD_MODE', message: 'History only shows the current data mode. Modes are never mixed.' } });
          }
          return sendJson(res, 200, { success: true, data: { mode: mode(), compare: snapshotCollector.compareAsset(asset, { mode: modeFilter }) } });
        }
        if (path === '/api/history-trends') {
          await snapshotCollector.ensureLoaded();
          const modeFilter = url.searchParams.get('mode') || mode();
          if (modeFilter !== mode()) {
            return sendJson(res, 400, { success: false, error: { code: 'BAD_MODE', message: 'History only shows the current data mode. Modes are never mixed.' } });
          }
          const thesisId = cappedParam(url, 'thesisId').trim().slice(0, 64) || null;
          const bundles = (snapshotCollector._index || []).filter((b) => b.mode === mode());
          return sendJson(res, 200, { success: true, data: {
            mode: mode(),
            generatedAt: new Date().toISOString(),
            thesisTrend: thesisTrend(bundles, { thesisId }),
            crowdingChange: crowdingChange(bundles),
            note: 'Calculated from captured snapshot bundles only, earliest against latest, one mode at a time. History starts at the first capture and is never backdated.',
          } });
        }
        if (path.startsWith('/api/snapshots/')) {
          await snapshotCollector.ensureLoaded();
          let idOrTimestamp;
          try {
            idOrTimestamp = decodeURIComponent(path.slice('/api/snapshots/'.length)).slice(0, 128);
          } catch {
            return sendJson(res, 400, { success: false, error: { code: 'BAD_ID', message: 'Snapshot id was not valid text. List bundles at /api/snapshots.' } });
          }
          const foundBundle = snapshotCollector.get(idOrTimestamp);
          const bundle = foundBundle?.mode === mode() ? foundBundle : null;
          if (!bundle) {
            return sendJson(res, 404, { success: false, error: { code: 'SNAPSHOT_NOT_FOUND', message: `No snapshot bundle matched "${idOrTimestamp}". List bundles at /api/snapshots.` } });
          }
          return sendJson(res, 200, { success: true, data: { mode: mode(), snapshot: bundle, metadata: bundleMetadata(bundle) } });
        }
        if (path === '/api/admin/status') {
          if (!isAdminRequest(req.headers, process.env)) {
            recordAudit({ action: 'admin.status', actor: 'anonymous', outcome: 'denied' });
            return sendJson(res, 401, { success: false, error: { code: 'ADMIN_UNAUTHORIZED', message: 'Admin status requires the operator token. Set TRIAD_ADMIN_TOKEN on the server and send it in the operator token header.' } });
          }
          const ov = await overviewPayloadCached();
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
          if (!q.trim()) return sendJson(res, 400, { success: false, error: { code: 'MISSING_QUERY', message: 'Pass a ticker.' } });
          const data = await verdictPayload(q, cappedParam(url, 'trader'));
          if (data?.ambiguousAsset) return ambiguousAssetResponse(res, data, q);
          if (!data) return sendJson(res, 404, { success: false, error: { code: 'ASSET_NOT_FOUND', message: `No asset matched "${q}". Try a ticker from Asset Explorer.` } });
          return sendJson(res, 200, { success: true, data });
        }
        if (path === '/api/traders') {
          const { options, error } = discoverOptionsFrom(url);
          if (error) return sendJson(res, 400, { success: false, error: { code: 'BAD_PARAM', message: error } });
          return sendJson(res, 200, { success: true, data: await tradersPayload(cappedParam(url, 'q'), options) });
        }
        if (path === '/api/trader') {
          const tq = cappedParam(url, 'q');
          if (!tq.trim()) return sendJson(res, 400, { success: false, error: { code: 'MISSING_QUERY', message: mode() === 'sample' ? 'Pass a trader name or handle like ?q=basispoint.' : 'Pass a tracked trader name or handle.' } });
          const layer = await traderLayerPayload(tq);
          if (!layer || layer.notFound) return sendJson(res, 404, { success: false, error: { code: 'TRADER_NOT_FOUND', message: `No tracked trader matched "${tq}".` } });
          return sendJson(res, 200, { success: true, data: { mode: mode(), traderLayer: layer } });
        }

        if (path === '/api/overview') {
          return sendJson(res, 200, { success: true, data: await overviewPayloadCached() });
        }
        if (path === '/api/crowdshift') {
          const ov = await overviewPayloadCached();
          return sendJson(res, 200, { success: true, data: ov });
        }
        if (path === '/api/assets') {
          return sendJson(res, 200, { success: true, data: await assetsPayload(cappedParam(url, 'q')) });
        }
        if (path === '/api/asset') {
          const q = cappedParam(url, 'q');
          if (!q.trim()) return sendJson(res, 400, { success: false, error: { code: 'MISSING_QUERY', message: 'Pass a ticker.' } });
          const data = await verdictPayload(q, cappedParam(url, 'trader'));
          if (data?.ambiguousAsset) return ambiguousAssetResponse(res, data, q);
          if (!data) return sendJson(res, 404, { success: false, error: { code: 'ASSET_NOT_FOUND', message: `No asset matched "${q}".` } });
          return sendJson(res, 200, { success: true, data });
        }
        if (path === '/api/discover') {
          const { options, error } = discoverOptionsFrom(url);
          if (error) return sendJson(res, 400, { success: false, error: { code: 'BAD_PARAM', message: error } });
          return sendJson(res, 200, {
            success: true,
            data: await discoverPayload(
              cappedParam(url, 'q'),
              cappedParam(url, 'sort', 16) || 'evidence',
              options,
            ),
          });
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
          const asset = cappedParam(url, 'asset');
          const q = cappedParam(url, 'q').toLowerCase();
          const filtered = rows.filter((t) =>
            (!side || t.side === side) &&
            (!asset || t.asset?.slug === asset.toLowerCase() || t.assetTicker === asset.toUpperCase()) &&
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
          const recordType = cappedParam(url, 'type', 32) || 'all';
          if (recordType !== 'all' && !RECORD_TYPES.includes(recordType)) {
            return sendJson(res, 400, { success: false, error: { code: 'BAD_RECORD_TYPE', message: 'Record type must be all, trade_view, trading_event or position.' } });
          }
          const data = await evidencePayload(
            cappedParam(url, 'trader'), cappedParam(url, 'asset'), recordType,
          );
          if (data?.ambiguousAsset) return ambiguousAssetResponse(res, data, cappedParam(url, 'asset'));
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
          let q = cappedParam(url, 'q');
          if (!q && type !== 'trader') { const ex = (await overviewPayloadCached()).examples?.asset; q = ex?.slug || ex?.ticker || ''; }
          if (!q && type !== 'trader') return sendJson(res, 503, { success: false, error: { code: 'DATA_UNAVAILABLE', message: 'No retrieved asset is available for a default report right now. Pass a ticker.' } });
          const traderQuery = cappedParam(url, 'trader');
          const verdict = type === 'trader' ? null : await verdictPayload(q, traderQuery);
          if (verdict?.ambiguousAsset) return ambiguousAssetResponse(res, verdict, q);
          if (type !== 'trader' && !verdict) return sendJson(res, 404, { success: false, error: { code: 'ASSET_NOT_FOUND', message: `No asset matched "${q}".` } });
          const trader = traderQuery ? await traderLayerPayload(traderQuery) : (verdict?.traderLayer || null);
          const report = buildReport({ type, mode: mode(), verdict, trader });
          return sendJson(res, 200, { success: true, data: { mode: mode(), report, verdict } });
        }
        if (path === '/api/ai' || path === '/api/agent') {
          // The Guardian runs tools per question, so it gets a tighter
          // bucket than plain reads, same pattern as operator routes.
          if (rateLimited(ip, 30, path === '/api/agent' ? 'agent' : 'ai')) return tooMany(res);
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
              aiSafety: 'Claims carry supporting record ids, contradictory evidence, retrieval time, period and validation status. Source text is untrusted and isolated. Eval dataset is included in the repository.',
              snapshots: 'Collector captures timestamped bundles of the six views plus theses and asset stats, hash deduped, modes never mixed. Scheduled capture is live only every SNAPSHOT_INTERVAL_MS (default 15 minutes), first capture shortly after boot. Sample bundles need explicit token protected manual capture and stay labelled demo. Storage priority is Postgres via DATABASE_URL (Neon primary, durable when set with its driver installed), then legacy Supabase REST, then local JSONL with an ephemeral filesystem warning. Boot reload merges reachable stores. History accumulates from first live capture; backtesting still needs horizon outcomes and a named price source.',
              snapshotStatus: await snapshotCollector.ensureLoaded(),
              weights: WEIGHTS,
              thresholds: THRESHOLDS,
              traderRule: TRADER_RULE,
              evidenceRule: EVIDENCE_RULE,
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
                'GET /api/snapshots list bundle metadata, GET /api/snapshots/:idOrTimestamp one bundle, GET /api/snapshots/compare with an asset ticker, earliest against latest',
                'POST /api/admin/snapshots/capture token protected manual capture',
                'POST /api/agent Guardian Agent: tool running intents over the same engines, cited claims, refusal on thin evidence',
              ],
              checks: [
                'npm test runs the scoring unit tests and sample mode API tests',
                'curl /api/health reports live or sample mode honestly',
                'curl /api/verdict with a ticker returns the full component breakdown',
                ...(mode() === 'sample'
                  ? ['curl "/api/verdict?q=NVDA&trader=basispoint" shows the trader layer drag and cap (sample identities, sample mode only)',
                     'curl "/api/trader?q=northpeakdesk" returns the trader receipts (sample mode only)']
                  : ['curl /api/overview returns data driven example traders and assets for live defaults',
                     'curl "/api/discover?sort=evidence" returns ranked traders by evidence strength']),
              ],
            },
          });
        }
        return sendJson(res, 404, { success: false, error: { code: 'NOT_FOUND', message: 'Unknown API route.' } });
      }

      // Pure product calculations shared verbatim with the browser so
      // UI numbers and unit tests run identical code (src/product.js).
      if (path === '/product.js') {
        return await serveStatic(req, res, 'product.js', fileURLToPath(new URL('./product.js', import.meta.url)));
      }
      if (path === '/upgrades.js') {
        return await serveStatic(req, res, 'upgrades.js', fileURLToPath(new URL('./upgrades.js', import.meta.url)));
      }
      if (path === '/mcp') {
        const mcpCors = { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'POST, OPTIONS', 'access-control-allow-headers': 'content-type, mcp-protocol-version, mcp-session-id, accept', 'cache-control': 'no-store' };
        if (req.method === 'OPTIONS') { res.writeHead(204, mcpCors); return res.end(); }
        if (req.method !== 'POST') {
          res.writeHead(405, { ...mcpCors, allow: 'POST, OPTIONS', 'content-type': 'application/json' });
          return res.end(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32000, message: 'TRIAD MCP is stateless streamable HTTP: POST JSON-RPC to /mcp.' } }));
        }
        if (rateLimited(clientIp(req), 60, 'mcp')) return tooMany(res);
        const chunks = [];
        let size = 0;
        for await (const chunk of req) { size += chunk.length; if (bodyTooLarge(size)) { res.writeHead(413, mcpCors); return res.end(); } chunks.push(chunk); }
        let body;
        try { body = JSON.parse(Buffer.concat(chunks).toString() || 'null'); } catch {
          res.writeHead(400, { ...mcpCors, 'content-type': 'application/json' });
          return res.end(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error.' } }));
        }
        const out = await handleMcpBody(body, {
          checkAsset: (asset, trader) => verdictPayload(asset, trader || ''),
          traderReceipts: (ref) => traderLayerPayload(ref),
          overview: () => overviewPayloadCached(),
          ask: (q) => aiPayload(q),
        });
        if (out === null) { res.writeHead(202, mcpCors); return res.end(); }
        res.writeHead(200, { ...mcpCors, 'content-type': 'application/json' });
        return res.end(JSON.stringify(out));
      }
      if ((req.method === 'GET' || req.method === 'HEAD') && /^\/badge\/[^/]+\.svg$/.test(path)) {
        if (rateLimited(clientIp(req))) return tooMany(res);
        let query = '';
        try { query = decodeURIComponent(path.slice(7, -4)).slice(0, 40); } catch { query = ''; }
        let payload = null;
        try { const p = query ? await verdictPayload(query, '') : null; if (p?.verdict && p.asset) payload = p; } catch { payload = null; }
        res.writeHead(200, { 'content-type': 'image/svg+xml; charset=utf-8', 'cache-control': 'public, max-age=300', 'x-content-type-options': 'nosniff', 'access-control-allow-origin': '*' });
        return res.end(req.method === 'HEAD' ? undefined : verdictBadgeSvg({ query, payload }));
      }
      if ((req.method === 'GET' || req.method === 'HEAD') && /^\/v\/[^/]+\/?$/.test(path)) {
        if (rateLimited(clientIp(req))) return tooMany(res);
        return await serveShareLink(req, res, url);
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
      return await serveStatic(req, res, file, fullPath);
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
    // Warm the overview memo at boot and keep it inside its five minute
    // stale window, so the first visitor after a deploy or a free-tier
    // wake never pays the full upstream fan out (about ten seconds live).
    const warm = () => overviewPayloadCached().then(
      async (ov) => {
        // Pre-read the example chip assets so a first tap answers from cache.
        const refs = [...new Set(Object.values(ov?.examples || {}).map((e) => e?.slug || e?.ticker).filter(Boolean))].slice(0, 4);
        await Promise.allSettled(refs.map((r) => verdictPayload(r, '')));
        console.log(`[warm] overview ready, examples ${refs.join(', ') || 'none'}`);
      },
      (err) => console.log(`[warm] overview failed: ${err?.code || err?.message || 'error'}`),
    );
    warm();
    setInterval(warm, 240_000).unref();
    const scheduler = defaultSnapshotScheduler.start();
    console.log(`[snapshots] scheduler enabled=${scheduler.enabled} liveOnly=true intervalMs=${scheduler.intervalMs} next=${scheduler.nextCaptureAt || 'none'}`);
  });
}
