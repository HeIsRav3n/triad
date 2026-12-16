// CLI tests: bin/triad.js against a mocked fetch. No network, no
// server. Fixtures mirror the real API envelope and payload shapes
// from src/server.js so a route or field rename breaks here first.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import {
  CliError,
  colourVerdict,
  parseArgs,
  resolveBaseUrl,
  run,
  shouldUseColor,
} from '../bin/triad.js';

const verdictData = {
  mode: 'live',
  asset: { id: 1, name: 'Bitcoin', symbol: 'BTC', ticker: 'BTC' },
  verdict: {
    verdict: 'NO EDGE',
    score: 24,
    baseScore: 64,
    traderAdjustment: -20,
    capped: true,
    crowdDirection: 'long',
    actionDirection: null,
    coverage: 5,
    coverageTotal: 6,
    reason: 'the trader record drags this down, so the call cannot carry a follow',
    components: [
      {
        key: 'smartMoney', weight: 30, value: 18, present: true,
        detail: { smartDirection: 'long', smartNetPercent: 32, crowdDirection: 'long', crowdNetPercent: 55, gap: 23 },
      },
      {
        key: 'crowding', weight: 25, value: -10, present: true,
        detail: { crowdedDirection: 'long', net: 8, traderCount: 14, openReturnPercent: 12.4, fadeDirection: 'short' },
      },
      {
        key: 'specialists', weight: 20, value: 12, present: true,
        detail: { direction: 'long', traderCount: 4, avgWinRatePercent: 71 },
      },
      { key: 'leaders', weight: 10, value: 0, present: false, detail: null },
      {
        key: 'momentum', weight: 10, value: 6, present: true,
        detail: {
          trending: { direction: 'long', delta: 6, netNow: 20 },
          early: { direction: 'long', traderCount: 3, movementPercent: 3.2 },
        },
      },
      {
        key: 'theses', weight: 5, value: 2, present: true,
        detail: { longImportance: 42, shortImportance: 18, otherSideImportance: 0, thesesCounted: 7 },
      },
    ],
  },
  traderLayer: {
    trader: { id: 9, name: 'Loud Larry', handle: 'loudlarry', platform: 'x', audienceCount: 900000 },
    assessment: {
      label: 'Antiskilled pattern', skillScore: -48, sampleSize: 120,
      adjustment: -20, cap: 24,
      reasons: ['win rate 38 percent across 120 scored calls at 30 days'],
      windows: [
        { window: '30D', winRatePercentage: 38, medianReturnPercentage: -4.2, scoredPositionsCount: 120 },
      ],
    },
    bestCalls: [],
    worstCalls: [],
    note: 'Public calls tracked by Centaur. Not a full brokerage record.',
  },
  positioning: { label: 'long', longCount: 61, shortCount: 19 },
};

const row = (ticker, verdict, score) => ({
  asset: { id: 1, name: ticker, symbol: ticker, ticker },
  direction: 'long',
  traderCount: 18,
  net: 12,
  openReturnPercent: 9.5,
  movementPercent: 2.1,
  verdict,
  score,
  scoreKind: 'quick',
  coverage: 4,
});

const traderLayer = (name, handle, label, skillScore, sampleSize, adjustment, capValue) => ({
  trader: { id: 1, name, handle, platform: 'x', audienceCount: 12300 },
  assessment: {
    label, skillScore, sampleSize, adjustment, cap: capValue,
    reasons: [`win rate 62 percent across ${sampleSize} scored calls at 30 days`],
    windows: [
      { window: '1D', winRatePercentage: 55, medianReturnPercentage: 0.4, scoredPositionsCount: sampleSize },
      { window: '30D', winRatePercentage: 62, medianReturnPercentage: 3.1, scoredPositionsCount: sampleSize },
    ],
  },
  ranking: { rank: 3, of: 50 },
  recordCounts: { tradeViews: 2, tradingEvents: 3, confirmedTradingEvents: 2, positions: 9 },
  bestCalls: [{ asset: { ticker: 'BTC' }, direction: 'long', state: 'closed', return30d: 42.5 }],
  worstCalls: [{ asset: { ticker: 'ETH' }, direction: 'long', state: 'open', return30d: -18.2 }],
  note: 'Public calls tracked by Centaur. Not a full brokerage record.',
});

const ok = (data) => ({ success: true, data });
const reply = (envelope, status = 200) => ({
  ok: status >= 200 && status < 300,
  status,
  text: async () => JSON.stringify(envelope),
});

// Records every URL and answers from a path prefix table.
function mockFetch(routes) {
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(String(url));
    const path = new URL(url).pathname;
    const route = routes[path];
    if (!route) return reply({ success: false, error: { code: 'NOT_FOUND', message: 'Unknown API route.' } }, 404);
    return typeof route === 'function' ? route(url) : reply(route);
  };
  return { calls, fetchImpl };
}

async function runCli(argv, routes, deps = {}) {
  const { calls, fetchImpl } = mockFetch(routes);
  const out = [];
  const err = [];
  const code = await run(argv, {
    fetchImpl,
    env: {},
    isTTY: false,
    writeOut: (text) => out.push(text),
    writeErr: (text) => err.push(text),
    ...deps,
  });
  return { code, calls, out: out.join('\n'), err: err.join('\n') };
}

test('parseArgs reads commands, flags and equals forms', () => {
  const parsed = parseArgs(['check', 'BTC', '--trader=loudlarry', '--json', '--api-url', 'http://localhost:3000']);
  assert.equal(parsed.command, 'check');
  assert.deepEqual(parsed.positionals, ['BTC']);
  assert.equal(parsed.options.trader, 'loudlarry');
  assert.equal(parsed.options.json, true);
  assert.equal(parsed.options.apiUrl, 'http://localhost:3000');
  assert.equal(parseArgs([]).command, 'help');
  assert.equal(parseArgs(['--help']).command, 'help');
  assert.equal(parseArgs(['compare', 'a', 'b']).positionals.length, 2);
  assert.equal(parseArgs(['theses', '--limit', '5']).options.limit, 5);
});

test('parseArgs rejects bad usage with exit code 2 errors', () => {
  const bad = [
    ['bogus'],
    ['check'],
    ['check', 'BTC', 'ETH'],
    ['compare', 'onlyone'],
    ['crowded', 'BTC'],
    ['check', 'BTC', '--nope'],
    ['check', 'BTC', '--trader'],
    ['crowded', '--trader', 'loudlarry'],
    ['theses', '--side', 'sideways'],
    ['theses', '--limit', '0'],
    ['theses', '--limit', 'many'],
  ];
  for (const argv of bad) {
    assert.throws(
      () => parseArgs(argv),
      (err) => err instanceof CliError && err.exitCode === 2,
      argv.join(' '),
    );
  }
});

test('base URL order is flag, then environment, then the live default', () => {
  assert.equal(
    resolveBaseUrl({ apiUrl: 'http://localhost:3000/' }, { TRIAD_API_URL: 'https://example.com' }),
    'http://localhost:3000',
  );
  assert.equal(resolveBaseUrl({}, { TRIAD_API_URL: 'https://example.com/' }), 'https://example.com');
  assert.equal(resolveBaseUrl({}, {}), 'https://triad-0sho.onrender.com');
  assert.throws(() => resolveBaseUrl({ apiUrl: 'not a url' }, {}), /not a valid API address/);
  assert.throws(() => resolveBaseUrl({ apiUrl: 'ftp://example.com' }, {}), /http/);
});

test('colour only on a terminal, never with NO_COLOR or --no-color', () => {
  assert.equal(shouldUseColor({ env: {}, isTTY: true }), true);
  assert.equal(shouldUseColor({ env: {}, isTTY: false }), false);
  assert.equal(shouldUseColor({ env: { NO_COLOR: '1' }, isTTY: true }), false);
  assert.equal(shouldUseColor({ env: { NO_COLOR: '' }, isTTY: true }), false);
  assert.equal(shouldUseColor({ env: { TERM: 'dumb' }, isTTY: true }), false);
  assert.equal(shouldUseColor({ env: {}, isTTY: true, noColorFlag: true }), false);
  assert.match(colourVerdict('FOLLOW', true), /\[1;32mFOLLOW/);
  assert.match(colourVerdict('FADE', true), /\[1;31mFADE/);
  assert.match(colourVerdict('NO EDGE', true), /\[1;33mNO EDGE/);
  assert.equal(colourVerdict('FOLLOW', false), 'FOLLOW');
});

test('check prints verdict, score, coverage, evidence and the trader cap', async () => {
  const { code, calls, out, err } = await runCli(
    ['check', 'BTC', '--trader', 'loudlarry'],
    { '/api/verdict': ok(verdictData) },
  );
  assert.equal(code, 0);
  assert.equal(err, '');
  assert.equal(calls[0], 'https://triad-0sho.onrender.com/api/verdict?q=BTC&trader=loudlarry');
  assert.match(out, /BTC Bitcoin: NO EDGE \(crowd long\)/);
  assert.match(out, /Score 24 of 100 \(trade layer 64, trader adjustment −20\)/);
  assert.match(out, /Coverage: 5 of 6 signals had data \(strong\)\. Missing signals score zero\./);
  assert.match(out, /Positioning: 61 tracked traders long, 19 short\./);
  assert.match(out, /Smart money alignment: \+18\.0 \(smart money net long 32\.0%, crowd net long 55\.0%\)/);
  assert.match(out, /Crowding cost: −10\.0 \(8 traders net long, open return \+12\.4%\)/);
  assert.match(out, /Leaders confluence: no data, scores zero/);
  assert.match(out, /Thesis balance: \+2\.0 \(7 theses counted, long weight 42, short weight 18\)/);
  assert.match(out, /Trader: Loud Larry @loudlarry on x reads Antiskilled pattern/);
  assert.match(out, /Trader cap applied: the score is held at 24 because an antiskilled pattern source/);
  assert.match(out, /The trade layer alone scored 64\./);
  assert.match(out, /Live Centaur data\./);
  assert.doesNotMatch(out, /\x1b\[/);
});

test('check colours the verdict on a terminal and honours NO_COLOR', async () => {
  const follow = structuredClone(verdictData);
  follow.verdict = { ...follow.verdict, verdict: 'FOLLOW', score: 64, capped: false, traderAdjustment: 0 };
  follow.traderLayer = null;
  const coloured = await runCli(['check', 'BTC'], { '/api/verdict': ok(follow) }, { isTTY: true });
  assert.match(coloured.out, /\[1;32mFOLLOW\x1b\[0m/);
  const plain = await runCli(
    ['check', 'BTC'],
    { '/api/verdict': ok(follow) },
    { isTTY: true, env: { NO_COLOR: '1' } },
  );
  assert.doesNotMatch(plain.out, /\x1b\[/);
  assert.match(plain.out, /BTC Bitcoin: FOLLOW/);
});

test('check --json prints the raw API reply untouched', async () => {
  const envelope = ok(verdictData);
  const { code, out } = await runCli(['check', 'BTC', '--json'], { '/api/verdict': envelope }, { isTTY: true });
  assert.equal(code, 0);
  assert.deepEqual(JSON.parse(out), envelope);
  assert.doesNotMatch(out, /\x1b\[/);
});

test('crowded reads the board and trending reads the overview', async () => {
  const crowded = await runCli(['crowded'], {
    '/api/board': ok({ mode: 'live', crowded: [row('BTC', 'FADE', -40)], early: [] }),
  });
  assert.equal(crowded.code, 0);
  assert.match(crowded.calls[0], /\/api\/board$/);
  assert.match(crowded.out, /Most crowded trades right now/);
  assert.match(crowded.out, /BTC {2}crowd long · 18 traders · net \+12 · open return \+9\.5% · FADE · quick score −40 · 4 of 6 signals/);
  assert.match(crowded.out, /quick scores from positioning signals only/);

  const trending = await runCli(['trending'], {
    '/api/overview': ok({ mode: 'sample', trending: [row('NVDA', 'FOLLOW', 38)] }),
  });
  assert.match(trending.calls[0], /\/api\/overview$/);
  assert.match(trending.out, /Trending positioning right now/);
  assert.match(trending.out, /NVDA/);
  assert.match(trending.out, /Sample data\. Labelled demo records, not live\./);

  const empty = await runCli(['crowded'], { '/api/board': ok({ mode: 'live', crowded: [] }) });
  assert.equal(empty.code, 0);
  assert.match(empty.out, /Nothing reported right now/);
});

test('theses passes filters through and honours --limit', async () => {
  const theses = [1, 2, 3].map((n) => ({
    id: n,
    side: 'long',
    title: `Argument ${n}`,
    assetTicker: 'BTC',
    horizon: '3 months',
    backerCount: 2,
    backers: [{ name: 'Ada' }, { name: 'Ben' }],
    wrongIf: 'price loses the range',
  }));
  const { code, calls, out } = await runCli(
    ['theses', '--asset', 'BTC', '--side', 'long', '--limit', '2'],
    { '/api/theses': ok({ mode: 'live', theses, thesesAvailable: true }) },
  );
  assert.equal(code, 0);
  assert.match(calls[0], /\/api\/theses\?asset=BTC&side=long$/);
  assert.match(out, /1\. \[long\] BTC Argument 1/);
  assert.match(out, /backed by Ada, Ben · horizon 3 months/);
  assert.match(out, /Wrong if: price loses the range/);
  assert.match(out, /Showing 2 of 3\. Use --limit to see more\./);
  assert.doesNotMatch(out, /Argument 3/);

  const unavailable = await runCli(['theses'], {
    '/api/theses': ok({ mode: 'live', theses: [], thesesAvailable: false }),
  });
  assert.equal(unavailable.code, 0);
  assert.match(unavailable.out, /Theses are not available right now\./);
});

test('trader prints label, windows, ranking and best and worst calls', async () => {
  const layer = traderLayer('Ada Sharp', 'adasharp', 'Proven', 62, 84, 10, null);
  const { code, calls, out } = await runCli(
    ['trader', 'adasharp'],
    { '/api/trader': ok({ mode: 'live', traderLayer: layer }) },
  );
  assert.equal(code, 0);
  assert.match(calls[0], /\/api\/trader\?q=adasharp$/);
  assert.match(out, /Ada Sharp @adasharp on x/);
  assert.match(out, /Audience: 12,300\. Audience is not skill\./);
  assert.match(out, /Win rate rank 3 of 50/);
  assert.match(out, /Reads Proven: skill score 62 from 84 scored public calls\./);
  assert.match(out, /30D: win rate 62\.0%, median return \+3\.1%, 84 scored calls/);
  assert.match(out, /Effect on a verdict: \+10\./);
  assert.match(out, /Best tracked positions:\n {2}BTC · long · closed · 30 day return \+42\.5%/);
  assert.match(out, /Worst tracked positions:\n {2}ETH · long · open · 30 day return −18\.2%/);
  assert.match(out, /Not a full brokerage record\./);
});

test('compare puts traders side by side and names the higher skill score', async () => {
  const data = {
    mode: 'live',
    traders: [
      traderLayer('Ada Sharp', 'adasharp', 'Proven', 62, 84, 10, null),
      traderLayer('Loud Larry', 'loudlarry', 'Antiskilled pattern', -48, 120, -20, 24),
    ],
  };
  const { code, calls, out } = await runCli(
    ['compare', 'adasharp', 'loudlarry'],
    { '/api/compare': ok(data) },
  );
  assert.equal(code, 0);
  assert.match(calls[0], /\/api\/compare\?traders=adasharp%2Cloudlarry$/);
  assert.match(out, /Higher skill score: Ada Sharp \(62 against −48, on 84 against 120 scored calls\)\./);
  assert.match(out, /Effect on a verdict: −20 and caps the score at 24\./);

  const partial = await runCli(['compare', 'adasharp', 'ghost'], {
    '/api/compare': ok({ mode: 'live', traders: [data.traders[0]] }),
  });
  assert.equal(partial.code, 1);
  assert.match(partial.out, /Only 1 of 2 traders were found\./);
});

test('health reports up and the data mode honestly', async () => {
  const up = await runCli(['health'], { '/api/health': ok({ ok: true, mode: 'live' }) });
  assert.equal(up.code, 0);
  assert.match(up.out, /TRIAD is up\./);
  assert.match(up.out, /Checked: https:\/\/triad-0sho\.onrender\.com/);
  assert.match(up.out, /Data: Live Centaur data\./);

  const sample = await runCli(['health', '--api-url', 'http://localhost:3000'], {
    '/api/health': ok({ ok: true, mode: 'sample' }),
  });
  assert.match(sample.calls[0], /^http:\/\/localhost:3000\/api\/health$/);
  assert.match(sample.out, /Sample data/);

  const down = await runCli(['health'], { '/api/health': ok({ ok: false, mode: 'live' }) });
  assert.equal(down.code, 1);
  assert.match(down.out, /does not report itself healthy/);
});

test('API errors are plain, carry no internal codes and exit 1', async () => {
  const envelope = {
    success: false,
    error: { code: 'ASSET_NOT_FOUND', message: 'No asset matched "ZZZZ". Try BTC, ETH, NVDA or TSLA.' },
  };
  const { code, out, err } = await runCli(['check', 'ZZZZ'], {
    '/api/verdict': () => reply(envelope, 404),
  });
  assert.equal(code, 1);
  assert.equal(out, '');
  assert.match(err, /Error: No asset matched "ZZZZ"\. Try BTC, ETH, NVDA or TSLA\./);
  assert.doesNotMatch(err, /ASSET_NOT_FOUND/);

  const json = await runCli(['check', 'ZZZZ', '--json'], {
    '/api/verdict': () => reply(envelope, 404),
  });
  assert.equal(json.code, 1);
  assert.deepEqual(JSON.parse(json.err), envelope);
});

test('network failure, timeout and unreadable replies fail plainly', async () => {
  const collect = () => {
    const out = [];
    const err = [];
    return {
      out, err,
      deps: {
        env: {}, isTTY: false,
        writeOut: (text) => out.push(text),
        writeErr: (text) => err.push(text),
      },
    };
  };

  const net = collect();
  const netCode = await run(['check', 'BTC'], {
    ...net.deps,
    fetchImpl: async () => { throw new TypeError('fetch failed'); },
  });
  assert.equal(netCode, 1);
  assert.match(net.err.join('\n'), /Could not reach TRIAD at https:\/\/triad-0sho\.onrender\.com/);
  assert.doesNotMatch(net.err.join('\n'), /TypeError|fetch failed/);

  const slow = collect();
  const slowCode = await run(['health'], {
    ...slow.deps,
    timeoutMs: 10,
    fetchImpl: (url, opts) => new Promise((resolve, reject) => {
      opts.signal.addEventListener('abort', () => {
        const abort = new Error('aborted');
        abort.name = 'AbortError';
        reject(abort);
      });
    }),
  });
  assert.equal(slowCode, 1);
  assert.match(slow.err.join('\n'), /did not answer within 10 milliseconds/);
  assert.match(slow.err.join('\n'), /waking up/);

  const garbled = collect();
  const garbledCode = await run(['health'], {
    ...garbled.deps,
    fetchImpl: async () => ({ ok: true, status: 200, text: async () => '<html>nope</html>' }),
  });
  assert.equal(garbledCode, 1);
  assert.match(garbled.err.join('\n'), /not readable data/);
});

test('usage errors exit 2 with a pointer to help, help exits 0', async () => {
  const bad = await runCli(['bogus'], {});
  assert.equal(bad.code, 2);
  assert.match(bad.err, /Unknown command "bogus"/);
  assert.match(bad.err, /Run triad help/);
  assert.equal(bad.calls.length, 0);

  const help = await runCli(['help'], {});
  assert.equal(help.code, 0);
  assert.match(help.out, /check <ticker> \[--trader <handle>\]/);
  assert.match(help.out, /TRIAD_API_URL/);
  assert.match(help.out, /NO_COLOR/);
  assert.match(help.out, /Exit codes: 0 success, 1/);
  assert.equal(help.calls.length, 0);
});

test('package wires the triad bin to an executable script', () => {
  const root = new URL('..', import.meta.url);
  const pkg = JSON.parse(readFileSync(new URL('package.json', root), 'utf8'));
  assert.equal(pkg.bin.triad, 'bin/triad.js');
  const script = readFileSync(new URL('bin/triad.js', root), 'utf8');
  assert.ok(script.startsWith('#!/usr/bin/env node\n'));
  assert.ok(statSync(new URL('bin/triad.js', root)).mode & 0o111, 'bin/triad.js is executable');
});
