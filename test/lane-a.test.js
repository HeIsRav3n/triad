import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  emptyState, sanitizeState, addItem, removeItem, isWatched, deriveAlerts,
} from '../public/store.js';
import { buildReport } from '../src/report.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (path) => readFileSync(join(ROOT, path), 'utf8');
const app = read('public/app.js');
const html = read('public/index.html');
const css = read('public/styles.css');

const overviewWith = (asset) => ({
  mode: 'live',
  crowded: [{ asset, direction: 'long', net: 9, verdict: 'FADE', score: -30 }],
  disagreement: [{ asset, smartDirection: 'short', crowdDirection: 'long', gap: 40 }],
  thesisDevelopments: [{
    id: 7, asset, assetTicker: asset.ticker, title: 'Argument',
    side: 'long', importance: 5, backerCount: 3,
  }],
});

test('watch identity is canonical slug plus ticker, matched either way', () => {
  let state = emptyState();
  state = addItem(state, 'main', {
    kind: 'asset', key: 'bitcoin', slug: 'bitcoin', ticker: 'BTC', label: 'Bitcoin (BTC)',
  });
  const item = state.watchlists[0].items[0];
  assert.equal(item.key, 'bitcoin');
  assert.equal(item.slug, 'bitcoin');
  assert.equal(item.ticker, 'BTC');
  assert.ok(isWatched(state, 'asset', 'bitcoin'));
  assert.ok(isWatched(state, 'asset', 'BTC'));
  assert.ok(isWatched(state, 'asset', 'bitcoin', { slug: 'bitcoin', ticker: 'BTC' }));
  assert.ok(!isWatched(state, 'asset', 'ethereum', { slug: 'ethereum', ticker: 'ETH' }));
  // Adding again under the ticker upgrades, never duplicates.
  state = addItem(state, 'main', { kind: 'asset', key: 'BTC', label: 'BTC Bitcoin' });
  assert.equal(state.watchlists[0].items.length, 1);
  state = removeItem(state, 'main', 'asset', 'BTC');
  assert.equal(state.watchlists[0].items.length, 0);
});

test('legacy ticker and slug items migrate, dedupe and heal on refresh', () => {
  const state = sanitizeState({
    watchlists: [{
      id: 'main', name: 'Main',
      items: [
        { kind: 'asset', key: 'BTC', label: 'BTC Bitcoin' },
        { kind: 'asset', key: 'bitcoin', label: 'Bitcoin (BTC)' },
        { kind: 'asset', key: 'BTC', label: 'BTC again' },
      ],
    }],
  });
  assert.equal(state.watchlists[0].items.length, 2, 'exact duplicates collapse at load');
  const next = deriveAlerts(state, overviewWith({ ticker: 'BTC', slug: 'bitcoin' }));
  assert.equal(next.watchlists[0].items.length, 1, 'a read carrying both names merges them');
  assert.deepEqual(
    (({ key, slug, ticker }) => ({ key, slug, ticker }))(next.watchlists[0].items[0]),
    { key: 'bitcoin', slug: 'bitcoin', ticker: 'BTC' },
  );
});

test('alerts match slug keyed and ticker keyed watches, hrefs carry slug', () => {
  for (const key of ['bitcoin', 'BTC']) {
    let state = emptyState();
    state = addItem(state, 'main', { kind: 'asset', key, label: 'Bitcoin' });
    const next = deriveAlerts(state, overviewWith({ ticker: 'BTC', slug: 'bitcoin' }));
    assert.equal(next.alerts.length, 4, `${key} watch raises crowded, fade, disagreement, thesis`);
    assert.ok(next.alerts.filter((a) => a.kind !== 'thesis')
      .every((a) => a.href === '#/asset/bitcoin'), 'asset hrefs use the slug');
    assert.equal(next.alerts.find((a) => a.kind === 'thesis').href, '#/thesis/7');
  }
});

test('same ticker records never cross alert when slugs are known', () => {
  let state = emptyState();
  state = addItem(state, 'main', {
    kind: 'asset', key: 'equities-bb', slug: 'equities-bb', ticker: 'BB', label: 'BlackBerry (BB)',
  });
  state = addItem(state, 'main', {
    kind: 'asset', key: 'crypto-bb', slug: 'crypto-bb', ticker: 'BB', label: 'BounceBit (BB)',
  });
  assert.equal(state.watchlists[0].items.length, 2, 'same ticker, different slug stays two items');
  const onlyStock = deriveAlerts(
    removeItem(state, 'main', 'asset', 'crypto-bb', { slug: 'crypto-bb', ticker: 'BB' }),
    overviewWith({ ticker: 'BB', slug: 'crypto-bb' }),
  );
  assert.equal(onlyStock.alerts.length, 0, 'stock watch does not alert on the crypto record');
});

test('degraded overview reads no data, never zero, with a named banner', () => {
  assert.match(app, /signalErrors\.crowdFade \? null : ov\.summary\.crowdedCount/);
  assert.match(app, /signalErrors\.smartMoney \? null : ov\.summary\.disagreementCount/);
  assert.match(app, /ov\.thesesAvailable === false \? null : ov\.summary\.thesesShown/);
  assert.match(app, /degradedBanner/);
  assert.match(app, /recent trader activity/);
  assert.match(app, /Those counts read no data, not zero/);
  assert.match(app, /Recent trader activity is unavailable in this read/);
});

test('intro and guide sequence, boot status, collapsed nav names', () => {
  assert.match(app, /const introGate = new Promise/);
  assert.match(app, /introGate\.then\(\(\) => setTimeout/);
  assert.doesNotMatch(`${html}\n${app}\n${css}`, /introSkip|Skip intro/);
  assert.match(html, /id="intro" hidden role="dialog" aria-modal="true" aria-label="TRIAD introduction" tabindex="-1"/);
  assert.match(html, /logo-animated\.svg"[^>]*loading="eager" fetchpriority="high"/);
  assert.match(app, /intro\.focus\(\{ preventScroll: true \}\)/);
  assert.match(app, /e\.key !== 'Escape'[\s\S]*?e\.stopPropagation\(\);[\s\S]*?close\(\);/);
  assert.match(app, /document\.addEventListener\('keydown', onKeydown\);[\s\S]*?timer = setTimeout\(close, 1650\);/);
  assert.doesNotMatch(app, /intro\.addEventListener\('click', close\)/);
  assert.match(app, /const introOpen = !\$\('#intro'\)\.hidden[\s\S]*?const modalOpen = introOpen \|\| howOpen/);
  assert.match(html, /Reading records…/);
  assert.match(html, /role="status">Reading records/);
  assert.match(app, /data-label="\$\{label\}" aria-label="\$\{label\}"/);
  assert.match(html, /sideHowBtn[^>]*aria-label="How TRIAD works"/);
});

test('palette trap includes close, one main, route focus, no blanket live', () => {
  assert.match(app, /\$\('#paletteInput'\), \$\('#paletteClose'\)/);
  assert.match(app, /closest\?\.\('button'\)\) return/);
  assert.doesNotMatch(app, /<main class="guardianMain">/);
  assert.match(app, /<section class="guardianMain"/);
  assert.doesNotMatch(html, /id="view"[^>]*aria-live/);
  assert.match(app, /heading\.setAttribute\('tabindex', '-1'\); heading\.focus/);
});

test('poll timer wired with visibility pause, asset only alert copy', () => {
  assert.match(app, /function scheduleAlertPoll\(\)/);
  assert.match(app, /visibilitychange/);
  assert.match(app, /document\.hidden/);
  assert.match(app, /scheduleAlertPoll\(\);\n\}\);/);
  assert.match(app, /Trader and thesis watches do not raise alerts/);
  assert.match(app, /Alert refresh timer, seconds/);
  const kept = sanitizeState({ settings: { pollSeconds: 99999 } });
  assert.equal(kept.settings.pollSeconds, 3600);
});

test('watch toggle keeps icon and pressed state', () => {
  assert.match(app, /b\.setAttribute\('aria-pressed', String\(watching\)\)/);
  assert.match(app, /b\.innerHTML = `\$\{icon\(watching \? 'check' : 'eye'/);
  assert.doesNotMatch(app, /b\.textContent = 'Watch/);
  assert.match(app, /data-slug=/);
  assert.match(app, /data-ticker=/);
});

test('primary button gradient stops clear AA with white in both themes', () => {
  const luminance = (hex) => {
    const [r, g, b] = [0, 2, 4].map((i) => {
      const c = parseInt(hex.slice(i, i + 2), 16) / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const contrastWithWhite = (hex) => 1.05 / (luminance(hex) + 0.05);
  const block = css.slice(css.lastIndexOf('Lane A remaining fixes'));
  const stops = [...block.matchAll(/#([0-9a-f]{6})/gi)].map((m) => m[1]);
  assert.ok(stops.length >= 4);
  for (const stop of stops) {
    assert.ok(contrastWithWhite(stop) >= 4.5, `#${stop} clears AA`);
  }
  assert.match(block, /html\[data-theme="light"\] \.btn:not\(\.ghost\)/);
});

test('report type filters sections', () => {
  const verdict = {
    asset: { name: 'Bitcoin', ticker: 'BTC' },
    verdict: {
      verdict: 'FADE', score: -30, crowdDirection: 'long', coverage: 5,
      coverageTotal: 6, reason: 'Crowded', components: [],
    },
    positioning: { label: 'crowded long', longCount: 9, shortCount: 1, longPercentage: 90 },
    layers: { trade: 'Trade layer.', thesis: 'Thesis layer.' },
    thesesFor: [{ id: 1, side: 'long', title: 'Up', importance: 5, backerCount: 2, wrongIf: 'Down' }],
    thesesAgainst: [],
  };
  const trader = {
    trader: { name: 'Mara Voss' },
    assessment: {
      label: 'Proven', skillScore: 40, confidence: 0.8, sampleSize: 30,
      windows: [{ window: '30D', winRatePercentage: 60, medianReturnPercentage: 2, scoredPositionsCount: 30 }],
    },
  };
  const headings = (type) => buildReport({ type, verdict, trader }).sections.map((s) => s.heading);
  assert.ok(headings('combined').includes('Trader records'));
  assert.ok(!headings('positioning').includes('Thesis records'));
  assert.ok(!headings('positioning').includes('Trader records'));
  assert.ok(headings('positioning').includes('Positioning records'));
  assert.ok(!headings('thesis').includes('Positioning records'));
  assert.ok(headings('thesis').includes('Thesis records'));
  assert.deepEqual(headings('trader').filter((h) => h !== 'Reading'),
    ['Trader records', 'Trader assessment', 'Data limits']);
  for (const type of ['combined', 'asset', 'positioning', 'thesis', 'trader']) {
    assert.ok(headings(type).includes('Data limits'), `${type} keeps limits`);
  }
});

test('search carries views and Calculated labels, guardian preset waits', () => {
  assert.match(app, /<h4>Views<\/h4>/);
  assert.match(app, /layerBadge\('calculated'\)\} \$\{esc\(r\.verdict\)\}/);
  assert.match(app, /Calculated: \$\{r\.verdict\}/);
  assert.match(app, /guardianPresetAsk/);
  assert.match(app, /Nothing has run yet/);
  assert.doesNotMatch(app, /if \(preset\) ask\(/);
});

test('version g on shell assets and service worker', () => {
  assert.ok(html.includes('20261216k'));
  assert.ok(!html.includes('20261216f'));
  assert.ok(app.includes('20261216k'));
  assert.ok(read('public/sw.js').includes("VERSION = '20261216k'"));
  assert.ok(read('public/sw.js').includes('triad-shell-v10'));
});
