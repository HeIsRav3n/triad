import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  centaurGet, configureResilience, resetResilienceState, circuitBreakerState,
  cacheStats, computeBackoffDelayMs, parseRetryAfterMs, isTransientStatus,
  UpstreamError, RESILIENCE_DEFAULTS, getSignals,
} from '../src/centaur.js';

const response = (status, body, headers = {}) => ({
  ok: status >= 200 && status < 300,
  status,
  headers: { get: (name) => headers[name.toLowerCase()] ?? null },
  json: async () => body,
});
const ok = (data) => response(200, { success: true, data });
const fail = (status, headers) => response(status, { success: false, error: { code: `HTTP_${status}`, message: `upstream ${status}` } }, headers);

// Deterministic resilience: recorded sleeps, zero jitter, fresh breaker/cache.
function setup(overrides = {}) {
  const sleeps = [];
  resetResilienceState({ clearCache: true });
  configureResilience({
    ...RESILIENCE_DEFAULTS, baseDelayMs: 100, maxDelayMs: 1_000,
    sleepImpl: async (ms) => { sleeps.push(ms); },
    randomImpl: () => 0,
    ...overrides,
  });
  return sleeps;
}
function teardown() {
  resetResilienceState({ clearCache: true });
  configureResilience({ ...RESILIENCE_DEFAULTS, sleepImpl: null, randomImpl: null });
}

test('transient 5xx retries with exponential backoff then succeeds', async () => {
  const sleeps = setup();
  let calls = 0;
  const fetchImpl = async () => (++calls < 3 ? fail(503) : ok({ rows: [1] }));
  const data = await centaurGet('/signals/trending?limit=50', { fetchImpl });
  assert.deepEqual(data, { rows: [1] });
  assert.equal(calls, 3);
  assert.deepEqual(sleeps, [100, 200]); // doubling, zero jitter injected
  teardown();
});

test('429 honors Retry-After as a floor', async () => {
  const sleeps = setup();
  let calls = 0;
  const fetchImpl = async () => (++calls === 1 ? fail(429, { 'retry-after': '2' }) : ok({ ok: true }));
  await centaurGet('/assets?limit=10', { fetchImpl });
  assert.equal(calls, 2);
  assert.deepEqual(sleeps, [2_000]);
  teardown();
});

test('network error and timeout are transient and retry', async () => {
  setup();
  let calls = 0;
  const flaky = async () => {
    calls += 1;
    if (calls === 1) throw new TypeError('fetch failed');
    if (calls === 2) { const e = new Error('timed out'); e.name = 'TimeoutError'; throw e; }
    return ok({ ok: true });
  };
  assert.deepEqual(await centaurGet('/feed?limit=5', { fetchImpl: flaky }), { ok: true });
  assert.equal(calls, 3);
  teardown();
});

test('no retry on 400/401/403/404/422 validation and auth errors', async () => {
  const sleeps = setup();
  for (const status of [400, 401, 403, 404, 422]) {
    let calls = 0;
    const fetchImpl = async () => { calls += 1; return fail(status); };
    await assert.rejects(
      centaurGet(`/probe/${status}`, { fetchImpl }),
      (err) => err instanceof UpstreamError && err.upstreamStatus === status && err.retryable === false && err.attempts === 1,
    );
    assert.equal(calls, 1, `status ${status} must not retry`);
  }
  assert.deepEqual(sleeps, []);
  // Reachable upstream answering 4xx never trips the breaker.
  assert.equal(circuitBreakerState().state, 'closed');
  assert.equal(circuitBreakerState().consecutiveFailures, 0);
  teardown();
});

test('attempts are bounded and the final error stays honest', async () => {
  setup({ maxAttempts: 3 });
  let calls = 0;
  const fetchImpl = async () => { calls += 1; return fail(500); };
  await assert.rejects(
    centaurGet('/signals/early-opportunities', { fetchImpl }),
    (err) => err.status === 502 && err.upstreamStatus === 500 && err.retryable === true && err.attempts === 3,
  );
  assert.equal(calls, 3);
  teardown();
});

test('circuit breaker opens, fails fast, half-open probe closes it', async () => {
  setup({ maxAttempts: 1, breakerThreshold: 2, breakerCooldownMs: 30_000 });
  let nowMs = 1_000_000;
  const now = () => nowMs;
  let calls = 0;
  const down = async () => { calls += 1; return fail(503); };
  await assert.rejects(centaurGet('/a', { fetchImpl: down, now }));
  await assert.rejects(centaurGet('/b', { fetchImpl: down, now }));
  assert.equal(circuitBreakerState(nowMs).state, 'open');
  assert.equal(circuitBreakerState(nowMs).consecutiveFailures, 2);
  // Open: fail fast without touching the upstream.
  await assert.rejects(
    centaurGet('/c', { fetchImpl: down, now }),
    (err) => err.code === 'CIRCUIT_OPEN' && err.status === 503 && err.retryAfterMs > 0,
  );
  assert.equal(calls, 2);
  // Cooldown elapsed: one probe, success closes the breaker.
  nowMs += 30_001;
  assert.equal(circuitBreakerState(nowMs).state, 'half-open');
  const up = async () => { calls += 1; return ok({ recovered: true }); };
  assert.deepEqual(await centaurGet('/c', { fetchImpl: up, now }), { recovered: true });
  assert.equal(circuitBreakerState(nowMs).state, 'closed');
  assert.equal(circuitBreakerState(nowMs).consecutiveFailures, 0);
  teardown();
});

test('failed half-open probe reopens the breaker', async () => {
  setup({ maxAttempts: 1, breakerThreshold: 1, breakerCooldownMs: 10_000 });
  let nowMs = 2_000_000;
  const now = () => nowMs;
  const down = async () => fail(502);
  await assert.rejects(centaurGet('/x', { fetchImpl: down, now }));
  assert.equal(circuitBreakerState(nowMs).state, 'open');
  nowMs += 10_001;
  await assert.rejects(centaurGet('/x', { fetchImpl: down, now }), (err) => err.upstreamStatus === 502);
  assert.equal(circuitBreakerState(nowMs).state, 'open');
  teardown();
});

test('successful reads are cached inside the TTL', async () => {
  setup();
  let calls = 0;
  const fetchImpl = async () => { calls += 1; return ok({ n: calls }); };
  assert.deepEqual(await centaurGet('/assets?limit=50', { fetchImpl }), { n: 1 });
  assert.deepEqual(await centaurGet('/assets?limit=50', { fetchImpl }), { n: 1 });
  assert.equal(calls, 1);
  assert.equal(cacheStats().entries, 1);
  assert.equal(cacheStats().circuitBreaker.state, 'closed');
  teardown();
});

test('live mode never silently falls back to sample on upstream failure', async () => {
  setup({ maxAttempts: 1, breakerThreshold: 50 });
  const previousKey = process.env.CENTAUR_API_KEY;
  const previousFetch = globalThis.fetch;
  process.env.CENTAUR_API_KEY = 'test-key-not-real';
  globalThis.fetch = async () => fail(503);
  try {
    await assert.rejects(getSignals(), (err) => err instanceof UpstreamError);
  } finally {
    globalThis.fetch = previousFetch;
    if (previousKey === undefined) delete process.env.CENTAUR_API_KEY;
    else process.env.CENTAUR_API_KEY = previousKey;
    teardown();
  }
});

test('backoff math: jitter bounds, Retry-After floor and cap', () => {
  setup();
  assert.equal(computeBackoffDelayMs(1, { random: () => 0 }), 100);
  assert.equal(computeBackoffDelayMs(3, { random: () => 0 }), 400);
  const jittered = computeBackoffDelayMs(1, { random: () => 0.999 });
  assert.ok(jittered >= 100 && jittered < 200);
  assert.equal(computeBackoffDelayMs(1, { retryAfterMs: 5_000, random: () => 0 }), 5_000);
  assert.equal(computeBackoffDelayMs(1, { retryAfterMs: 999_000, random: () => 0 }), RESILIENCE_DEFAULTS.retryAfterCapMs);
  assert.equal(parseRetryAfterMs('3'), 3_000);
  assert.equal(parseRetryAfterMs(null), null);
  assert.equal(isTransientStatus(429), true);
  assert.equal(isTransientStatus(500), true);
  assert.equal(isTransientStatus(422), false);
  teardown();
});

test('leaders-book path carries no limit parameter', async () => {
  const source = await readFile(new URL('../src/centaur.js', import.meta.url), 'utf8');
  assert.match(source, /leadersBook: '\/signals\/leaders-book'/);
  assert.doesNotMatch(source, /leaders-book\?/);
});
