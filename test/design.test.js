import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const read = (rel) => readFileSync(join(ROOT, rel), 'utf8');

test('brand assets exist as real SVG with triangular symbol', () => {
  for (const name of ['logo-primary.svg', 'logo-mono.svg', 'logo-icon.svg', 'favicon.svg', 'app-icon.svg', 'logo-metallic.svg', 'logo-3d.svg', 'logo-animated.svg']) {
    const rel = join('public/brand', name);
    assert.ok(existsSync(join(ROOT, rel)), `${rel} missing`);
    const svg = read(rel);
    assert.match(svg, /<svg/);
    assert.match(svg, /M32 9/);
  }
  assert.match(read('public/brand/logo-mono.svg'), /currentColor/);
  assert.match(read('public/brand/logo-animated.svg'), /prefers-reduced-motion/);
  assert.match(read('public/index.html'), /\/brand\/favicon\.svg/);
  assert.match(read('public/index.html'), /\/brand\/logo-icon\.svg/);
});

test('design tokens carry exact palette and reduced motion', () => {
  const css = read('public/styles.css');
  for (const hex of ['#080B12', '#101522', '#151C2B', '#1B2435', '#568CFF', '#20C997', '#FF5C70', '#A78BFA', '#F4F7FC', '#929DB0', '#273145']) {
    assert.ok(css.includes(hex), `${hex} token missing`);
  }
  assert.match(css, /prefers-reduced-motion/);
  assert.match(css, /tabular-nums/);
  assert.match(css, /--ease-out:cubic-bezier/);
});

test('shell has grouped nav, command palette, honest status, no dead placeholder links', () => {
  const app = read('public/app.js');
  const html = read('public/index.html');
  for (const group of ['Overview', 'Discover', 'Intelligence engines', 'Research', 'Workspace']) {
    assert.ok(app.includes(`'${group}'`), `${group} nav group missing`);
  }
  for (const label of ['Overview', 'Traders', 'Assets', 'Opportunities', 'SignalProof', 'CrowdShift', 'ThesisRadar', 'TRIAD Intelligence', 'Guardian Agent', 'Evidence Explorer', 'Reports', 'Saved Research', 'Watchlists', 'Alerts', 'Settings']) {
    assert.ok(app.includes(label), `${label} missing`);
  }
  assert.match(html, /id="palette"/);
  assert.match(app, /metaKey \|\| e\.ctrlKey/);
  assert.match(html, /id="syncTime"/);
  assert.match(app, /Three intelligence engines\. One clearer view of the market\./);
  assert.match(app, /Evaluate the trader, the positioning and the thesis before you copy a trade\./);
  assert.doesNotMatch(app + html, /href="#"/);
  assert.doesNotMatch(app + html, /href="javascript:/);
  assert.doesNotMatch(app, /onclick="(?!window\.print)/);
});

test('responsive scaling system: fluid type, stacked tables, compact mobile shell', () => {
  const css = read('public/styles.css');
  const html = read('public/index.html');
  assert.match(css, /--h1:clamp/);
  assert.match(css, /repeat\(auto-fit,minmax/);
  assert.match(css, /\.tablewrap td::before/);
  assert.match(css, /\.mobilebrand/);
  assert.match(css, /safe-area-inset-bottom/);
  assert.match(html, /mobilebrand/);
  assert.doesNotMatch(html, /\/api\/evidence/);
});
