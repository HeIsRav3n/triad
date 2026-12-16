import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { shareLinkHtml } from '../src/server.js';

const payload = {
  mode: 'live',
  asset: { name: 'Bitcoin', ticker: 'BTC' },
  verdict: { verdict: 'FADE', score: -34, reason: 'Crowd long into smart money short', crowdDirection: 'long', coverage: 5, coverageTotal: 6 },
};

test('share link card carries the verdict in OG and X tags', () => {
  const html = shareLinkHtml({ query: 'BTC', payload, origin: 'https://x.test' });
  assert.match(html, /<meta property="og:title" content="BTC: FADE, score −34/);
  assert.match(html, /name="twitter:card" content="summary_large_image"/);
  assert.match(html, /live Centaur data/);
  assert.match(html, /location\.replace\("\/#\/overview\?q=BTC"\)/);
});

test('share link escapes hostile input and falls back without a verdict', () => {
  const html = shareLinkHtml({ query: '"><script>x</script>', trader: '<b>', payload: null, origin: 'https://x.test' });
  assert.ok(!html.includes('<script>x</script>'));
  assert.ok(!html.includes('<b>'));
  assert.match(html, /TRIAD second opinion/);
});

test('app share text includes the /v/ link', () => {
  const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  assert.match(app, /\/v\/\$\{encodeURIComponent\(d\.asset\.ticker\)\}/);
});
