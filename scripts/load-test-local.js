// TRIAD local load runner: zero dependencies, Node 20+.
// For a quick honest smoke of latency and error rate on localhost.
// It is not a capacity test: one machine, one IP, and the API rate
// limit (120 requests/minute per IP) will answer 429 once a run
// crosses it. 429s are reported separately from real failures.
//
// Usage:
//   node scripts/load-test-local.js
//   BASE_URL=http://localhost:3100 CONCURRENCY=10 REQUESTS=100 \
//     node scripts/load-test-local.js
//   node scripts/load-test-local.js --base-url http://localhost:3100 \
//     --concurrency 10 --requests 100 --paths /api/health,/api/board
//
// Exit code 0 when there are no 5xx/network errors, 1 otherwise.

const args = process.argv.slice(2);
const flag = (name) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};

const BASE_URL = (flag('base-url') || process.env.BASE_URL || 'http://localhost:3000').replace(/\/$/, '');
const CONCURRENCY = Math.max(1, Number(flag('concurrency') || process.env.CONCURRENCY || 10));
const REQUESTS = Math.max(1, Number(flag('requests') || process.env.REQUESTS || 100));
const PATHS = (flag('paths') || process.env.PATHS ||
  '/api/health,/api/overview,/api/board,/api/verdict?q=BTC,/api/traders,/api/crowdshift,/api/theses')
  .split(',').map((p) => p.trim()).filter(Boolean);

const percentile = (sorted, p) => {
  if (!sorted.length) return null;
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[Math.max(0, idx)];
};

async function main() {
  console.log(`TRIAD local load: ${REQUESTS} requests, concurrency ${CONCURRENCY}, base ${BASE_URL}`);
  console.log(`Paths: ${PATHS.join(' ')}`);
  const latencies = [];
  const statuses = new Map();
  let networkErrors = 0;
  let next = 0;
  const started = performance.now();

  async function worker() {
    while (next < REQUESTS) {
      const i = next;
      next += 1;
      const path = PATHS[i % PATHS.length];
      const t0 = performance.now();
      try {
        const res = await fetch(`${BASE_URL}${path}`);
        await res.arrayBuffer(); // drain so the socket can reuse
        latencies.push(performance.now() - t0);
        statuses.set(res.status, (statuses.get(res.status) || 0) + 1);
      } catch {
        networkErrors += 1;
        latencies.push(performance.now() - t0);
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, REQUESTS) }, worker));
  const elapsedMs = performance.now() - started;
  latencies.sort((a, b) => a - b);
  const rateLimited = statuses.get(429) || 0;
  const serverErrors = [...statuses.entries()]
    .filter(([s]) => s >= 500).reduce((sum, [, n]) => sum + n, 0);
  const fmt = (n) => (n === null ? 'n/a' : `${n.toFixed(1)}ms`);

  console.log(`Elapsed: ${(elapsedMs / 1000).toFixed(2)}s, throughput: ${(REQUESTS / (elapsedMs / 1000)).toFixed(1)} req/s`);
  console.log(`Latency p50 ${fmt(percentile(latencies, 50))} p95 ${fmt(percentile(latencies, 95))} p99 ${fmt(percentile(latencies, 99))} max ${fmt(latencies.at(-1) ?? null)}`);
  console.log(`Statuses: ${[...statuses.entries()].sort().map(([s, n]) => `${s}x${n}`).join(' ') || 'none'}`);
  console.log(`Rate-limited (429): ${rateLimited}. Server errors (5xx): ${serverErrors}. Network errors: ${networkErrors}.`);
  if (rateLimited > 0) {
    console.log('Note: 429s mean the 120/min per-IP limiter engaged. This run measured the limiter, not capacity.');
  }
  process.exit(serverErrors + networkErrors > 0 ? 1 : 0);
}

main();
