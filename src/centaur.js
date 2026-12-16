// Centaur API client. Key stays server side in CENTAUR_API_KEY.
// Docs: https://docs.centaur.io  Base: https://api.centaur.io/v2
// Auth: x-api-key header. Envelope: { success, data, requestId }.
//
// Resilience (Lane B): every live read is a GET, so retrying is safe.
// Transient failures only (network error, timeout, HTTP 429, HTTP 5xx)
// retry with exponential backoff plus jitter, honoring Retry-After on
// 429. Validation and auth failures (400/401/403/404/422 and any other
// 4xx) never retry: repeating them cannot help and can burn quota.
// Attempts are bounded. A circuit breaker opens after consecutive
// transient failures, fails fast while open, then allows one half-open
// probe after the cooldown. There is never a silent sample fallback in
// live mode; errors stay honest and typed.
import { SAMPLE_ASSETS, SAMPLE_TRADERS, SAMPLE_THESES, SAMPLE_STATS, SAMPLE_TRADER_STATS, SAMPLE_POSITIONS, SAMPLE_FEED, SAMPLE_EVENTS, SAMPLE_MESSAGES, sampleSignals } from './sample.js';
import {
  canonicalRecordType, normalizePosition, normalizeTradeView, normalizeTradingEvent,
} from './records.js';

// The API key is sent on every request, so the base is allowlisted
// to the documented host, api.centaur.io over HTTPS. Any other host
// would receive the key, so it falls back to the documented
// default. Plain HTTP stays allowed only for a local stub in tests.
export function resolveCentaurBase(raw) {
  const fallback = 'https://api.centaur.io/v2';
  if (!raw) return fallback;
  try {
    const url = new URL(raw);
    const local = ['localhost', '127.0.0.1', '::1'].includes(url.hostname);
    if (url.protocol === 'https:' && url.hostname === 'api.centaur.io' && !url.username && !url.password) {
      return raw.replace(/\/$/, '');
    }
    if (url.protocol === 'http:' && local) return raw.replace(/\/$/, '');
  } catch { /* fall through */ }
  console.warn('[centaur] CENTAUR_API_BASE is not the documented api.centaur.io base; using the documented default base.');
  return fallback;
}
const resolveBase = resolveCentaurBase;
const BASE = resolveBase(process.env.CENTAUR_API_BASE);
const CACHE_MS = 60_000;
const MAX_CACHE_ENTRIES = 500;
const MAX_UPSTREAM_BODY_BYTES = 5_000_000;
const cache = new Map();
const inFlight = new Map();

export const RESILIENCE_DEFAULTS = Object.freeze({
  maxAttempts: 3,          // total attempts per request, first try included
  baseDelayMs: 250,        // backoff doubles from here: 250, 500, 1000...
  maxDelayMs: 4_000,       // cap on computed backoff (Retry-After aside)
  retryAfterCapMs: 10_000, // honor Retry-After up to this, then fail honestly
  timeoutMs: 12_000,
  breakerThreshold: 5,     // consecutive transient failures that open the breaker
  breakerCooldownMs: 30_000,
});

const resilience = { ...RESILIENCE_DEFAULTS, sleepImpl: null, randomImpl: null };
const breaker = {
  state: 'closed', // closed | open | half-open
  consecutiveFailures: 0,
  openedAt: null,
  lastErrorCode: null,
  probeInFlight: false,
};

export const mode = () => (process.env.CENTAUR_API_KEY ? 'live' : 'sample');

export function circuitBreakerState(now = Date.now()) {
  const retryAt = breaker.openedAt === null ? null : breaker.openedAt + resilience.breakerCooldownMs;
  return {
    state: breaker.state === 'open' && retryAt !== null && now >= retryAt ? 'half-open' : breaker.state,
    consecutiveFailures: breaker.consecutiveFailures,
    threshold: resilience.breakerThreshold,
    cooldownMs: resilience.breakerCooldownMs,
    openedAt: breaker.openedAt === null ? null : new Date(breaker.openedAt).toISOString(),
    retryAt: retryAt === null ? null : new Date(retryAt).toISOString(),
    lastErrorCode: breaker.lastErrorCode,
  };
}

export const cacheStats = () => ({
  entries: cache.size,
  ttlSeconds: CACHE_MS / 1000,
  circuitBreaker: circuitBreakerState(),
  retry: {
    maxAttempts: resilience.maxAttempts,
    baseDelayMs: resilience.baseDelayMs,
    maxDelayMs: resilience.maxDelayMs,
  },
});

// Coordinator/test hook: tune bounds without code edits. Unknown keys are
// ignored; numeric values are clamped to sane ranges.
export function configureResilience(partial = {}) {
  for (const key of Object.keys(RESILIENCE_DEFAULTS)) {
    if (Number.isFinite(partial[key])) resilience[key] = Math.max(0, partial[key]);
  }
  resilience.maxAttempts = Math.min(6, Math.max(1, Math.round(resilience.maxAttempts)));
  resilience.breakerThreshold = Math.max(1, Math.round(resilience.breakerThreshold));
  if (typeof partial.sleepImpl === 'function' || partial.sleepImpl === null) resilience.sleepImpl = partial.sleepImpl;
  if (typeof partial.randomImpl === 'function' || partial.randomImpl === null) resilience.randomImpl = partial.randomImpl;
  return { ...resilience, sleepImpl: undefined, randomImpl: undefined };
}

export function resetResilienceState({ clearCache = false } = {}) {
  breaker.state = 'closed';
  breaker.consecutiveFailures = 0;
  breaker.openedAt = null;
  breaker.lastErrorCode = null;
  breaker.probeInFlight = false;
  if (clearCache) cache.clear();
}

export class UpstreamError extends Error {
  constructor(status, code, message, { upstreamStatus = null, retryable = false, attempts = 1, retryAfterMs = null } = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.upstreamStatus = upstreamStatus;
    this.retryable = retryable;
    this.attempts = attempts;
    this.retryAfterMs = retryAfterMs;
  }
}

export const isTransientStatus = (status) => status === 429 || status >= 500;
export const isRetryableError = (err) => Boolean(err?.retryable);

export function parseRetryAfterMs(headerValue, now = Date.now()) {
  if (!headerValue) return null;
  const seconds = Number(headerValue);
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);
  const at = new Date(headerValue).getTime();
  return Number.isFinite(at) ? Math.max(0, at - now) : null;
}

// Exponential backoff with full jitter on the base unit. Retry-After, when
// the upstream sent one, is a floor (honored up to the cap), never ignored.
export function computeBackoffDelayMs(attempt, { retryAfterMs = null, random = Math.random } = {}) {
  const exponential = Math.min(resilience.maxDelayMs, resilience.baseDelayMs * 2 ** Math.max(0, attempt - 1));
  const jittered = exponential + Math.floor(random() * resilience.baseDelayMs);
  if (retryAfterMs === null || retryAfterMs === undefined) return jittered;
  return Math.min(resilience.retryAfterCapMs, Math.max(retryAfterMs, jittered));
}

const sleep = (ms) => (resilience.sleepImpl
  ? resilience.sleepImpl(ms)
  : new Promise((resolve) => setTimeout(resolve, ms)));

function breakerGate(now) {
  if (breaker.state === 'closed') return { probe: false };
  const retryAt = (breaker.openedAt ?? 0) + resilience.breakerCooldownMs;
  if (breaker.state === 'open' && now < retryAt) {
    throw new UpstreamError(503, 'CIRCUIT_OPEN',
      'Centaur API is failing repeatedly, so TRIAD is pausing upstream calls briefly instead of hammering it. Try again in a moment.',
      { retryable: false, retryAfterMs: retryAt - now });
  }
  // Cooldown elapsed: exactly one half-open probe decides.
  if (breaker.probeInFlight) {
    throw new UpstreamError(503, 'CIRCUIT_OPEN',
      'Centaur API recovery probe is already in flight. Try again in a moment.',
      { retryable: false, retryAfterMs: 1_000 });
  }
  breaker.state = 'half-open';
  breaker.probeInFlight = true;
  return { probe: true };
}

function breakerOnSuccess() {
  breaker.state = 'closed';
  breaker.consecutiveFailures = 0;
  breaker.openedAt = null;
  breaker.lastErrorCode = null;
  breaker.probeInFlight = false;
}

function breakerOnTransientFailure(err, now) {
  breaker.consecutiveFailures += 1;
  breaker.lastErrorCode = err.code || 'ERROR';
  breaker.probeInFlight = false;
  if (breaker.state === 'half-open' || breaker.consecutiveFailures >= resilience.breakerThreshold) {
    breaker.state = 'open';
    breaker.openedAt = now;
  }
}

function breakerOnNonTransientFailure(probe) {
  // Auth/validation answers prove the upstream is reachable; they do not
  // count toward the breaker. A probe that gets one closes the breaker.
  breaker.probeInFlight = false;
  if (probe) breakerOnSuccess();
}

async function liveGetOnce(path, fetchImpl) {
  let res;
  try {
    res = await fetchImpl(`${BASE}${path}`, {
      headers: { 'x-api-key': process.env.CENTAUR_API_KEY, accept: 'application/json' },
      signal: AbortSignal.timeout(resilience.timeoutMs),
    });
  } catch (err) {
    const timedOut = err?.name === 'TimeoutError' || err?.name === 'AbortError';
    throw new UpstreamError(502,
      timedOut ? 'UPSTREAM_TIMEOUT' : 'UPSTREAM_UNREACHABLE',
      timedOut
        ? 'Centaur API did not answer in time. Try again in a moment.'
        : 'Centaur API could not be reached. Try again in a moment.',
      { retryable: true });
  }
  let body = null;
  try {
    if (typeof res.text === 'function') {
      const text = await res.text();
      if (text.length > MAX_UPSTREAM_BODY_BYTES) {
        throw new UpstreamError(502, 'UPSTREAM_TOO_LARGE',
          'Centaur API returned an unexpectedly large response.', { retryable: false });
      }
      body = text ? JSON.parse(text) : null;
    } else {
      body = await res.json();
    }
  } catch (err) {
    if (err instanceof UpstreamError) throw err;
    /* unparseable body handled below */
  }
  if (!res.ok || !body?.success) {
    // Upstream error text is relayed to API clients, so it is capped
    // and stripped of control characters; the code must look like a
    // code, not arbitrary upstream content.
    const rawCode = String(body?.error?.code || '');
    const code = /^[A-Z0-9_]{1,64}$/.test(rawCode) ? rawCode : `HTTP_${res.status}`;
    const message = String(body?.error?.message || 'Centaur API returned an error.')
      .replace(/[\u0000-\u001f\u007f]/g, ' ').slice(0, 200);
    // Surface quota and auth problems honestly, never fall back to sample.
    const status = res.status === 429 ? 429 : 502;
    throw new UpstreamError(status, code, message, {
      upstreamStatus: res.status,
      retryable: isTransientStatus(res.status),
      retryAfterMs: parseRetryAfterMs(res.headers?.get?.('retry-after')),
    });
  }
  return body.data;
}

// Live GET with cache, bounded transient retry and circuit breaker.
// options.fetchImpl / options.now exist for tests; production callers
// pass nothing and get global fetch.
export async function centaurGet(path, options = {}) {
  const hit = cache.get(path);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.data;
  if (hit) cache.delete(path); // expired entries never accumulate
  // Single flight per path: concurrent readers share one upstream
  // request instead of stampeding Centaur quota on a cold cache.
  // Test injections bypass sharing so each fake stays isolated.
  if (!options.fetchImpl && inFlight.has(path)) return inFlight.get(path);
  const run = centaurGetUncached(path, options);
  if (!options.fetchImpl) {
    inFlight.set(path, run);
    run.catch(() => {}).finally(() => {
      if (inFlight.get(path) === run) inFlight.delete(path);
    });
  }
  return run;
}

async function centaurGetUncached(path, options = {}) {
  const fetchImpl = options.fetchImpl || fetch;
  const now = options.now || Date.now;
  const { probe } = breakerGate(now());
  let lastError = null;
  for (let attempt = 1; attempt <= resilience.maxAttempts; attempt += 1) {
    try {
      const data = await liveGetOnce(path, fetchImpl);
      cache.set(path, { at: Date.now(), data });
      // Bounded cache: arbitrary search terms must not grow memory
      // without limit. Oldest entries leave first.
      while (cache.size > MAX_CACHE_ENTRIES) cache.delete(cache.keys().next().value);
      breakerOnSuccess();
      return data;
    } catch (err) {
      lastError = err;
      err.attempts = attempt;
      if (!err.retryable) {
        breakerOnNonTransientFailure(probe);
        throw err;
      }
      // A Retry-After longer than the cap is an instruction to wait,
      // not to retry early: fail honestly with the wait attached.
      if (err.retryAfterMs !== null && err.retryAfterMs !== undefined
        && err.retryAfterMs > resilience.retryAfterCapMs) {
        break;
      }
      if (attempt < resilience.maxAttempts) {
        await sleep(computeBackoffDelayMs(attempt, {
          retryAfterMs: err.retryAfterMs,
          random: resilience.randomImpl || Math.random,
        }));
      }
    }
  }
  breakerOnTransientFailure(lastError, now());
  throw lastError;
}

const liveGet = (path) => centaurGet(path);

const SIGNAL_PATHS = {
  crowdFade: '/signals/crowd-fade?minAbsNet=3&limit=50',
  smartMoney: '/signals/smart-money?limit=50',
  specialists: '/signals/specialist-ideas?limit=50',
  trending: '/signals/trending?windowDays=7&limit=50',
  early: '/signals/early-opportunities?windowDays=7&limit=50',
  // Live verified 2026-12-16: leaders-book rejects a limit parameter
  // with 422 VALIDATION_ERROR, so never add one here.
  leadersBook: '/signals/leaders-book',
};

export async function getSignals() {
  if (mode() === 'sample') return sampleSignals();
  const entries = await Promise.all(
    Object.entries(SIGNAL_PATHS).map(async ([key, path]) => {
      try {
        return [key, await liveGet(path), null];
      } catch (err) {
        // One failing view should not blank the product. It is reported
        // in the response so the UI can say which signal is missing.
        return [key, null, { code: err.code || 'ERROR', message: err.message }];
      }
    }),
  );
  const signals = {};
  const errors = {};
  for (const [key, data, error] of entries) {
    signals[key] = data;
    if (error) errors[key] = error;
  }
  if (Object.values(signals).every((v) => v === null)) {
    const first = Object.values(errors)[0];
    throw new UpstreamError(502, first?.code || 'UPSTREAM', first?.message || 'Centaur signals unavailable.');
  }
  signals._errors = errors;
  return signals;
}

// Asset identity: a ticker is not an identity. BB is BlackBerry
// Limited (stocks) and BounceBit (crypto) at once, so resolution
// prefers exact slug or exact name, and a bare ticker matching more
// than one tracked asset is ambiguous, never silently first-match.
// Derived defaults must carry slug/id, not ticker.
export function pickAssetMatch(results, query) {
  const q = String(query || '').trim();
  const upper = q.toUpperCase();
  const lower = q.toLowerCase();
  const rows = results || [];
  const bySlug = rows.find((a) => (a.slug || '').toLowerCase() === lower);
  if (bySlug) return { asset: bySlug, ambiguous: [] };
  const byName = rows.filter((a) => (a.name || '').toLowerCase() === lower);
  if (byName.length === 1) return { asset: byName[0], ambiguous: [] };
  if (byName.length > 1) return { asset: null, ambiguous: byName };
  const byTicker = [...new Map(rows.filter((a) =>
    (a.symbol || '').toUpperCase() === upper
    || (a.instruments || []).some((i) => (i.ticker || '').toUpperCase() === upper),
  ).map((a) => [a.id, a])).values()];
  if (byTicker.length === 1) return { asset: byTicker[0], ambiguous: [] };
  if (byTicker.length > 1) return { asset: null, ambiguous: byTicker };
  return { asset: rows.length === 1 ? rows[0] : null, ambiguous: [] };
}

export async function resolveAssetDetailed(query) {
  // Exact identity object: { id } or { slug } from a retrieved record.
  if (query && typeof query === 'object') {
    if (Number.isInteger(query.id)) {
      const asset = (await getAssetsByIds([query.id])).get(query.id) || null;
      return { asset, ambiguous: [] };
    }
    if (query.slug) return resolveAssetDetailed(String(query.slug));
    return { asset: null, ambiguous: [] };
  }
  const q = String(query || '').trim();
  if (!q) return { asset: null, ambiguous: [] };
  if (mode() === 'sample') return pickAssetMatch(SAMPLE_ASSETS, q);
  const data = await liveGet(`/assets?search=${encodeURIComponent(q)}&limit=10`);
  return pickAssetMatch(data?.results || [], q);
}

export async function resolveAsset(query) {
  return (await resolveAssetDetailed(query)).asset;
}

export async function getAssetsByIds(ids) {
  const unique = [...new Set(ids.filter((n) => Number.isInteger(n)))].slice(0, 100);
  if (!unique.length) return new Map();
  if (mode() === 'sample') {
    return new Map(SAMPLE_ASSETS.filter((a) => unique.includes(a.id)).map((a) => [a.id, a]));
  }
  const data = await liveGet(`/assets?assetIds=${unique.join(',')}&limit=100`);
  return new Map((data?.results || []).map((a) => [a.id, a]));
}

export async function getTheses(assetId) {
  if (mode() === 'sample') return SAMPLE_THESES[assetId] || [];
  try {
    const data = await liveGet(`/assets/${assetId}/theses?limit=20`);
    return data?.theses || [];
  } catch {
    return null; // theses need messages.read plus stats.read; degrade honestly
  }
}

export async function getAssetStats(assetId) {
  if (mode() === 'sample') return SAMPLE_STATS[assetId] || null;
  try {
    const data = await liveGet(`/assets/stats?assetIds=${assetId}`);
    return (data?.results || [])[0] || null;
  } catch {
    return null;
  }
}

export async function getTradersByIds(ids) {
  const unique = [...new Set(ids.filter((n) => Number.isInteger(n)))].slice(0, 50);
  if (!unique.length) return new Map();
  if (mode() === 'sample') {
    return new Map(SAMPLE_TRADERS.filter((t) => unique.includes(t.id)).map((t) => [t.id, t]));
  }
  try {
    const data = await liveGet(`/traders?traderIds=${unique.join(',')}&limit=50`);
    return new Map((data?.results || []).map((t) => [t.id, t]));
  } catch {
    return new Map();
  }
}


// Trader layer reads. Directory search matches name, slug, display name,
// handle or profile URL. Stats carry 1D, 7D and 30D performance plus
// direction bias. Positions carry fixed window returns and no per call
// source link. Rankings give platform context by win rate.
export async function searchTraders(query, limit = 50) {
  const q = String(query || '').trim().toLowerCase().replace(/^@/, '');
  const lim = Math.min(50, Math.max(1, Math.floor(Number(limit) || 50)));
  if (mode() === 'sample') {
    const rows = !q ? SAMPLE_TRADERS : SAMPLE_TRADERS.filter((t) =>
      t.name.toLowerCase().includes(q) || t.slug.includes(q) ||
      (t.source?.handle || '').toLowerCase().includes(q) ||
      (t.source?.displayName || '').toLowerCase().includes(q));
    return rows.slice(0, lim);
  }
  const path = q
    ? `/traders?search=${encodeURIComponent(q)}&limit=${lim}`
    : `/traders?limit=${lim}`;
  const data = await liveGet(path);
  return data?.results || [];
}

// Centaur win-rate rankings: the live discovery seed. Alphabetical
// directory order must never decide who leads the product, so the
// no-query trader list starts from these ranked ids (win rate, 30D,
// at least 20 positions) and only then joins trader records and stats.
// Live failures throw honestly; there is no sample fallback in live
// mode. Sample mode computes the same shape from the fixtures so the
// discovery flow is exercised identically, labelled by mode upstream.
export async function getTraderRankings(limit = 50) {
  const lim = Math.min(50, Math.max(1, Math.floor(Number(limit) || 50)));
  if (mode() === 'sample') {
    const eligible = SAMPLE_TRADERS
      .map((trader) => {
        const stats = SAMPLE_TRADER_STATS[trader.id];
        const perf = stats?.summary?.timeBasedPerformances?.['30D'] || null;
        const positionCount = perf?.coverage?.scoredPositionsCount ?? perf?.positionsCount ?? 0;
        return { trader, stats, perf, positionCount };
      })
      .filter((row) => row.perf && row.positionCount >= 20
        && typeof row.perf.winRatePercentage === 'number')
      .sort((a, b) => b.perf.winRatePercentage - a.perf.winRatePercentage
        || b.positionCount - a.positionCount);
    return {
      results: eligible.slice(0, lim).map((row, index) => ({
        traderId: row.trader.id,
        rank: index + 1,
        metricValue: row.perf.winRatePercentage,
        eventCount: null,
        positionCount: row.positionCount,
        directionBias: row.stats?.summary?.directionBias || null,
        timeBasedPerformance: row.perf,
      })),
      meta: {
        totalCandidates: eligible.length,
        returned: Math.min(lim, eligible.length),
        metric: 'win_rate',
        timeBasedPerformanceWindow: '30D',
        minPositions: 20,
        basis: 'computed from sample fixtures in the live rankings shape; sample mode only',
      },
      calculationAt: null,
    };
  }
  const data = await liveGet(
    `/traders/rankings?metric=win_rate&timeBasedPerformanceWindow=30D&minPositions=20&limit=${lim}`,
  );
  const results = data?.results || data?.rankings || [];
  return {
    ...data,
    results,
    meta: {
      ...(data?.meta || {}),
      totalCandidates: data?.meta?.totalCandidates ?? null,
      returned: results.length,
      metric: data?.meta?.metric || 'win_rate',
      timeBasedPerformanceWindow: data?.meta?.timeBasedPerformanceWindow || '30D',
      minPositions: data?.meta?.minPositions ?? 20,
    },
  };
}

export async function resolveTrader(query) {
  const q = String(query || '').trim();
  if (!q) return null;
  if (/^\d+$/.test(q)) {
    const byId = await getTradersByIds([Number(q)]);
    if (byId.get(Number(q))) return byId.get(Number(q));
  }
  const results = await searchTraders(q);
  if (!results.length) return null;
  const lower = q.toLowerCase().replace(/^@/, '');
  return (
    results.find((t) => (t.source?.handle || '').toLowerCase() === lower) ||
    results.find((t) => (t.slug || '').toLowerCase() === lower) ||
    results.find((t) => (t.name || '').toLowerCase() === lower) ||
    (results.length === 1 ? results[0] : null)
  );
}

export async function getTraderStats(traderId) {
  if (mode() === 'sample') return SAMPLE_TRADER_STATS[traderId] || null;
  try {
    const data = await liveGet(`/traders/stats?traderIds=${traderId}`);
    return (data?.results || [])[0] || null;
  } catch {
    return null;
  }
}

export async function getTraderPositions(traderId, limit = 100) {
  const lim = Math.min(100, Math.max(1, Math.floor(Number(limit) || 100)));
  let rows;
  if (mode() === 'sample') {
    rows = (SAMPLE_POSITIONS[traderId] || []).slice(0, lim);
  } else {
    try {
      const data = await liveGet(`/positions?traderIds=${traderId}&limit=${lim}`);
      rows = data?.results || [];
    } catch {
      return [];
    }
  }
  // A trade view or trading event in a positions read is a type
  // contradiction, never a position. Invalid positions are dropped
  // here so performance math downstream only sees validated records.
  return rows.flatMap((row) => {
    const explicitType = canonicalRecordType(row);
    if (explicitType && explicitType !== 'position') return [];
    const normalized = normalizePosition(row, { traderId });
    return normalized.valid ? [{ ...row, ...normalized }] : [];
  });
}

// Positions for a handful of traders (overview recent calls). There is
// no documented bulk positions read keyed for this use, so reads stay
// individual, bounded to ten traders, three at a time, and cached by
// centaurGet like every other live read.
export async function getTraderPositionsMany(traderIds, limitPerTrader = 20) {
  const unique = [...new Set((traderIds || []).filter((n) => Number.isInteger(n)))].slice(0, 10);
  const out = new Map();
  for (let i = 0; i < unique.length; i += 3) {
    const chunk = unique.slice(i, i + 3);
    const rows = await Promise.all(chunk.map((id) => getTraderPositions(id, limitPerTrader)));
    chunk.forEach((id, index) => out.set(id, rows[index] || []));
  }
  return out;
}

export async function getTraderRanking(traderId) {
  try {
    const data = await getTraderRankings(50);
    const rows = data?.results || [];
    const row = rows.find((r) => (r.traderId ?? r.trader?.id) === traderId);
    if (!row) return null;
    const totalCandidates = data?.meta?.totalCandidates ?? null;
    return {
      rank: row.rank ?? rows.indexOf(row) + 1,
      of: totalCandidates ?? rows.length,
      totalCandidates,
      returned: rows.length,
      metric: 'win_rate',
      window: '30D',
      metricValue: row.metricValue ?? null,
      eventCount: row.eventCount ?? null,
      positionCount: row.positionCount ?? null,
      directionBias: row.directionBias || null,
      timeBasedPerformance: row.timeBasedPerformance || null,
      basis: totalCandidates
        ? `Centaur win rate ranking, 30D, at least 20 positions, ${totalCandidates} ranked candidates`
        : `rank within the ${rows.length} traders returned by the rankings read (win rate, 30D, at least 20 positions), not the full tracked universe`,
    };
  } catch {
    return null;
  }
}

// Platform reads for TRIAD views. Same discipline: documented endpoints,
// sample fixtures only in sample mode, honest null or empty on failure
// where a view can degrade, never silent sample fallback in live mode.
export async function listAssets(query = '') {
  const q = String(query || '').trim();
  if (mode() === 'sample') {
    if (!q) return SAMPLE_ASSETS;
    const lower = q.toLowerCase();
    return SAMPLE_ASSETS.filter((a) =>
      a.name.toLowerCase().includes(lower) || a.symbol.toLowerCase().includes(lower) ||
      a.slug.includes(lower) || a.instruments.some((i) => i.ticker.toLowerCase().includes(lower)));
  }
  const path = q ? `/assets?search=${encodeURIComponent(q)}&limit=50` : '/assets?limit=50';
  const data = await liveGet(path);
  return data?.results || [];
}

export async function getAssetStatsMany(assetIds) {
  const unique = [...new Set(assetIds.filter((n) => Number.isInteger(n)))].slice(0, 50);
  if (!unique.length) return new Map();
  if (mode() === 'sample') {
    return new Map(unique.filter((id) => SAMPLE_STATS[id]).map((id) => [id, SAMPLE_STATS[id]]));
  }
  try {
    const data = await liveGet(`/assets/stats?assetIds=${unique.join(',')}`);
    return new Map((data?.results || []).map((r) => [r.assetId, r]));
  } catch {
    return new Map();
  }
}

// Top theses across assets: GET /v2/theses. Sample mode flattens the
// per asset fixtures and stamps the asset id each thesis belongs to.
export async function getTopTheses() {
  if (mode() === 'sample') {
    return Object.entries(SAMPLE_THESES).flatMap(([assetId, list]) =>
      list.map((t) => ({ ...t, assetId: Number(assetId) })));
  }
  try {
    const data = await liveGet('/theses?limit=50');
    return data?.theses || data?.results || [];
  } catch {
    return null;
  }
}

export async function getTraderStatsMany(traderIds) {
  const unique = [...new Set(traderIds.filter((n) => Number.isInteger(n)))].slice(0, 50);
  if (!unique.length) return new Map();
  if (mode() === 'sample') {
    return new Map(unique.filter((id) => SAMPLE_TRADER_STATS[id]).map((id) => [id, SAMPLE_TRADER_STATS[id]]));
  }
  try {
    const data = await liveGet(`/traders/stats?traderIds=${unique.join(',')}`);
    return new Map((data?.results || []).map((r) => [r.traderId, r]));
  } catch {
    return new Map();
  }
}

// Thesis detail and Evidence Explorer reads, live verified 2026-12-16.
// Feed groups source posts with events and views. Events are flat rows.
// Messages carry the original source text. Messages has no asset filter
// upstream (422 if sent), so asset scoping goes through feed and events.
export async function getThesisDetail(thesisId) {
  const id = Number(thesisId);
  if (!Number.isInteger(id) || id <= 0) return null;
  if (mode() === 'sample') {
    for (const [assetId, list] of Object.entries(SAMPLE_THESES)) {
      const thesis = list.find((t) => t.id === id);
      if (!thesis) continue;
      const backers = (thesis.latestSupport || []).map((s) => {
        const trader = SAMPLE_TRADERS.find((t) => t.id === s.traderId);
        return {
          traderId: s.traderId, traderName: trader?.name || null,
          muted: false, counts: true, weight: thesis.importance / Math.max(1, thesis.backerCount),
          firstVoicedAt: thesis.firstVoicedAt, lastVoicedAt: s.at, lastSupportAt: s.at,
          holding: null, reasonsTotal: 1, reasons: [],
        };
      });
      return {
        requestedId: id, thesisId: id, mergedFromId: null,
        generation: { id: 1, state: 'active', dirty: false },
        thesis: { ...thesis, assetId: Number(assetId) },
        backers: { items: backers, total: thesis.backerCount, returned: backers.length },
        links: { items: [], total: 0, nextCursor: null },
        contextNote: null,
      };
    }
    return null;
  }
  try {
    return await liveGet(`/theses/${id}?backerLimit=20&limit=20`);
  } catch (err) {
    if (err.code === 'THESIS_NOT_FOUND') return null;
    throw err;
  }
}

// Decode entities BEFORE stripping tags, otherwise encoded markup
// such as &lt;script&gt; decodes back into live-looking tags after
// the strip. Any angle brackets left at the end are removed too:
// evidence text is plain text, never markup.
const stripHtml = (text) => String(text || '')
  .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .replace(/&quot;/g, '"').replace(/&#39;/g, "'")
  .replace(/<br\s*\/?>/gi, ' ')
  .replace(/<[^>]*>/g, '')
  .replace(/[<>]/g, '')
  .replace(/\s+/g, ' ').trim();

// Attach canonical record semantics at the client boundary. Feed
// views are trade views, feed events and flat events are trading
// events. The original source fields stay beside the typed fields so
// server shaping can still resolve trader and asset identity.
function normalizeEvidenceRecords(evidence) {
  const feed = (evidence.feed || []).map((group) => {
    const context = {
      traderId: group.trader?.id ?? null,
      writtenAt: group.writtenAt,
      sourceMessageId: group.id,
    };
    return {
      ...group,
      events: (group.events || []).map((event) => ({
        ...event,
        ...normalizeTradingEvent(event, {
          ...context,
          assetId: event.assetId ?? event.asset?.id ?? null,
          timeOfEvent: event.timeOfEvent || group.writtenAt,
        }),
        asset: event.asset || null,
      })),
      views: (group.views || []).map((view) => ({
        ...view,
        ...normalizeTradeView(view, {
          ...context,
          assetId: view.assetId ?? view.asset?.id ?? null,
        }),
        asset: view.asset || null,
      })),
    };
  });
  const events = (evidence.events || []).map((event) => ({
    ...event,
    ...normalizeTradingEvent(event),
    asset: event.asset || null,
    source: event.source || null,
  }));
  return { ...evidence, feed, events };
}

export async function getEvidence({ traderId = null, assetId = null, limit = 12 } = {}) {
  const lim = Math.min(25, Math.max(1, Number(limit) || 12));
  if (mode() === 'sample') {
    const match = (trader, asset) =>
      (!traderId || trader === traderId) && (!assetId || asset === assetId);
    const feed = SAMPLE_FEED.filter((g) => (
      (!traderId || g.trader.id === traderId)
      && (!assetId || [...g.events, ...g.views].some((record) => record.assetId === assetId))
    )).slice(0, lim);
    const events = SAMPLE_EVENTS.filter((e) => match(e.traderId, e.assetId)).slice(0, lim);
    const messages = SAMPLE_MESSAGES.filter((m) => !traderId || m.traderId === traderId)
      .filter((m) => !assetId || events.some((e) => e.messageId === m.id)
        || feed.some((g) => g.id === m.id)).slice(0, lim);
    return normalizeEvidenceRecords({ feed, events, messages, errors: {} });
  }
  const scope = [
    traderId ? `traderIds=${traderId}` : '',
    assetId ? `assetIds=${assetId}` : '',
  ].filter(Boolean).join('&');
  const suffix = scope ? `&${scope}` : '';
  const reads = {
    feed: `/feed?limit=${lim}&kinds=trade,view${suffix}`,
    events: `/events?limit=${lim}${suffix}`,
    // No assetIds here. Upstream rejects it with 422. Asset scoping for
    // messages is joined through events messageId on the server.
    messages: `/messages?limit=${lim}${traderId ? `&traderIds=${traderId}` : ''}`,
  };
  const out = { feed: null, events: null, messages: null, errors: {} };
  await Promise.all(Object.entries(reads).map(async ([key, path]) => {
    try {
      const data = await liveGet(path);
      out[key] = data?.results || [];
    } catch (err) {
      out.errors[key] = { code: err.code || 'ERROR', message: err.message };
    }
  }));
  if (out.feed === null && out.events === null && out.messages === null) {
    const first = Object.values(out.errors)[0];
    throw new UpstreamError(502, first?.code || 'UPSTREAM', first?.message || 'Centaur evidence unavailable.');
  }
  // Source text is untrusted stored HTML on some platforms. Strip tags
  // server side, the UI escapes again before display. Copies are made
  // first: the raw rows live in the shared response cache and must
  // not be mutated for other readers.
  out.feed = (out.feed || []).map((group) => (group.source
    ? { ...group, source: { ...group.source, text: stripHtml(group.source.text) } }
    : group));
  out.messages = (out.messages || []).map((message) => {
    const preview = message.source?.preview;
    if (!preview) return message;
    return { ...message, source: { ...message.source, preview: { ...preview, text: stripHtml(preview.text) } } };
  });
  return normalizeEvidenceRecords(out);
}
