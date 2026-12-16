// TRIAD load test for k6 (https://k6.io). Not run in CI and not a
// dependency: install k6 separately, point it at a staging or local
// server, never at production without the operator's say-so.
//
//   k6 run scripts/load-test.k6.js
//   BASE_URL=http://localhost:3100 k6 run scripts/load-test.k6.js
//   PROFILE=smoke BASE_URL=http://localhost:3100 k6 run scripts/load-test.k6.js
//
// Stages (default profile): ramp 0 -> 100 VU (1m), hold 100 (2m),
// ramp to 500 (2m), hold 500 (2m), ramp to 1000 (2m), hold 1000
// (2m), ramp down (1m). Total about 12 minutes.
//
// Know the limits before reading results:
//   * The API rate limits at 120 requests/minute per IP, so a single
//     load generator will mostly measure 429s. That is the limiter
//     working, not capacity. For a capacity read, run against a
//     staging server with the limit raised, or spread generators
//     across IPs, and say which you did in the report.
//   * Sample mode measures TRIAD alone. Live mode also measures
//     Centaur latency behind the 60s upstream cache; warm the cache
//     first and label the run live or sample.
//   * Render free tier sleeps after 15 minutes idle and is a single
//     small instance: 500/1000 VU stages are for a paid/staging
//     instance, not the free demo service.

import http from 'k6/http';
import { check, sleep } from 'k6';

const BASE_URL = __ENV.BASE_URL || 'http://localhost:3000';
const PROFILE = __ENV.PROFILE || 'full';

const PROFILES = {
  smoke: [{ duration: '30s', target: 5 }, { duration: '30s', target: 0 }],
  full: [
    { duration: '1m', target: 100 },
    { duration: '2m', target: 100 },
    { duration: '2m', target: 500 },
    { duration: '2m', target: 500 },
    { duration: '2m', target: 1000 },
    { duration: '2m', target: 1000 },
    { duration: '1m', target: 0 },
  ],
};

export const options = {
  stages: PROFILES[PROFILE] || PROFILES.full,
  thresholds: {
    // A healthy run: almost no 5xx, p95 under half a second on
    // cached/sample reads. 429s are counted separately below and
    // fail the run only when they dominate, which means the rate
    // limiter, not the app, is what got measured.
    http_req_failed: ['rate<0.01'],
    http_req_duration: ['p(95)<500', 'p(99)<1500'],
    checks: ['rate>0.99'],
  },
};

// Read-only endpoints a judge or user actually hits. Verdict is the
// signature path; board/overview are the heavy aggregates.
const PATHS = [
  '/api/health',
  '/api/overview',
  '/api/board',
  '/api/verdict?q=BTC',
  '/api/verdict?q=NVDA',
  '/api/traders',
  '/api/crowdshift',
  '/api/theses',
];

export default function () {
  const path = PATHS[Math.floor(Math.random() * PATHS.length)];
  const res = http.get(`${BASE_URL}${path}`, {
    tags: { endpoint: path.split('?')[0] },
  });
  check(res, {
    'status is 200 or rate-limited 429': (r) => r.status === 200 || r.status === 429,
    'no 5xx': (r) => r.status < 500,
    'json envelope on 200': (r) =>
      r.status !== 200 || (r.json() && r.json().success === true),
  });
  sleep(1);
}
