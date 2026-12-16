import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test('Direction C dark default and Direction B light theme tokens exist', () => {
  const css = read('public/styles.css');
  assert.match(css, /Direction C Bold Intelligence/);
  assert.match(css, /html\[data-theme="light"\]/);
  assert.match(css, /--bg:#0a0a12/);
  assert.match(css, /--bg:#fafafa/);
  assert.match(css, /--radius:20px/);
  assert.match(css, /\.guardianCard/);
  assert.match(css, /\.heroPanel/);
});

test('theme toggle persists, respects system first visit, no flash script', () => {
  const html = read('public/index.html');
  const js = read('public/app.js');
  assert.match(html, /theme-boot\.js/);
  assert.ok(html.indexOf('theme-boot.js') < html.indexOf('/styles.css'), 'theme init runs before stylesheet');
  const boot = read('public/theme-boot.js');
  assert.match(boot, /triad-theme/);
  assert.match(boot, /prefers-color-scheme: light/);
  assert.match(html, /id="themeToggle"/);
  assert.match(html, /Meet the Guardian/);
  assert.match(js, /localStorage\.setItem\('triad-theme'/);
  assert.match(js, /aria-pressed/);
});

test('motion light and glitter assets are wired and reduced motion safe', () => {
  const html = read('public/index.html');
  assert.match(html, /\/motion\.css/);
  assert.match(html, /\/motion\.js/);
  const css = read('public/motion.css');
  const js = read('public/motion.js');
  assert.match(css, /prefers-reduced-motion/);
  assert.match(js, /visibilitychange/);
  assert.match(js, /IntersectionObserver/);
});
