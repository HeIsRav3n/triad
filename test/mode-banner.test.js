import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const css = readFileSync(new URL('../public/styles.css', import.meta.url), 'utf8');
const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');

// Run the real paintModePill and setMode from app.js against a fake
// DOM, simulating the reported sequence: sample first, then a live
// overview payload arrives. The banner must clear with the pill.
function harness() {
  const els = {
    '#sampleBanner': { hidden: true },
    '#modeBannerText': { textContent: '' },
    '#modePill': { innerHTML: '', className: '', title: '' },
    '#syncTime': { textContent: '' },
  };
  const start = app.indexOf('function paintModePill() {');
  const end = app.indexOf('setInterval(paintModePill, 30000);');
  assert.ok(start > 0 && end > start, 'mode functions present');
  const code = app.slice(start, end);
  const factory = new Function('$', 'icon', 'relTime', `
    let mode = null;
    let lastSyncAt = null;
    let lastFreshness = null;
    ${code}
    return { setMode, paintModePill, getMode: () => mode };
  `);
  const api = factory(
    (sel) => els[sel],
    () => '<svg></svg>',
    () => 'just now',
  );
  return { els, api };
}

test('live payload after sample initial clears the sample banner', () => {
  const { els, api } = harness();
  api.paintModePill();
  assert.equal(els['#sampleBanner'].hidden, true, 'loading shows no sample claim');
  api.setMode('sample', new Date().toISOString());
  assert.equal(els['#sampleBanner'].hidden, false);
  assert.match(els['#modeBannerText'].textContent, /Sample data is on show/);
  assert.match(els['#modePill'].innerHTML, /Sample data/);
  api.setMode('live', new Date().toISOString());
  assert.equal(els['#sampleBanner'].hidden, true, 'banner absent in live mode');
  assert.match(els['#modePill'].innerHTML, /Live data/);
});

test('delayed, stale and partial live banners are accurate, never sample', () => {
  const { els, api } = harness();
  api.setMode('live', new Date(Date.now() - 20 * 60000).toISOString());
  assert.equal(els['#sampleBanner'].hidden, false);
  assert.match(els['#modeBannerText'].textContent, /delayed/i);
  assert.doesNotMatch(els['#modeBannerText'].textContent, /Sample data is on show/);
  api.setMode('live', new Date(Date.now() - 3 * 3600000).toISOString());
  assert.match(els['#modeBannerText'].textContent, /stale/i);
  api.setMode('live', new Date().toISOString(), { partial: true, availableViews: 4, totalViews: 6, basis: 'oldest component' });
  assert.match(els['#modeBannerText'].textContent, /unavailable/i);
  assert.match(els['#modePill'].innerHTML, /partial/);
  api.setMode('live', new Date().toISOString());
  assert.equal(els['#sampleBanner'].hidden, true, 'fresh full live clears partial banner');
});

test('unknown modes never claim sample and hidden banner cannot render', () => {
  const { els, api } = harness();
  api.setMode('weird', new Date().toISOString());
  assert.equal(api.getMode(), null);
  assert.equal(els['#sampleBanner'].hidden, true);
  // Root cause guard: display flex on .samplebanner must never
  // override the hidden attribute again.
  assert.match(css, /\.samplebanner\[hidden\]\{display:none!important\}/);
  assert.match(html, /id="sampleBanner"[^>]*hidden/);
  assert.match(html, /20261216m/);
});
