// CLI copy block + Guardian text rhythm guards. The terminal block
// must stay copyable in all three places, and Guardian text must keep
// its 8pt rhythm, 65ch measure and 1.6 leading.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const css = readFileSync(new URL('../public/styles.css', import.meta.url), 'utf8');

test('cli terminal renders in overview, guardian rail and settings', () => {
  assert.match(app, /cliSection\('overview', ov\.examples\)/);
  assert.match(app, /cliSection\('guardian', ov\?\.examples\)/);
  assert.match(app, /cliSection\('settings', ov\?\.examples\)/);
  // Named commands are built from the current retrieved example,
  // never hardcoded tickers or trader handles.
  assert.match(app, /triad check \$\{assetRef\}/); // exact slug, ticker alone collides (BB)
  assert.match(app, /--trader \$\{ref\}/);
  assert.ok(app.includes('triad crowded'));
  assert.ok(!app.includes('triad clock ${assetRef}')); // slim block: three rows only
  assert.ok(!app.includes('triad check BTC'));
  assert.ok(!app.includes('--trader handle'));
});

test('every command row and copy all carry accessible copy controls', () => {
  assert.match(app, /data-copy-command="\$\{esc\(command\)\}"/);
  assert.match(app, /aria-label="Copy command: \$\{esc\(command\)\}"/);
  assert.match(app, /data-copy-all-cli="\$\{all\}"/);
  assert.match(app, /aria-label="Copy all TRIAD commands"/);
  assert.match(app, /navigator\.clipboard\.writeText/);
  assert.match(app, /document\.execCommand\('copy'\)/);
  assert.match(app, /'Copied'/);
  assert.match(app, /role="status" aria-live="polite"/);
  assert.match(app, /npm link/);
});

test('terminal stays dark and stacked safely on mobile', () => {
  assert.match(css, /\.cliTerminal\{[^}]*background:#0d111d/);
  assert.match(css, /\.cliSection--guardian\{grid-template-columns:1fr/);
  assert.match(css, /@media\(max-width:860px\)\{[\s\S]*\.cliCopy span:last-child\{display:none\}/);
  assert.match(css, /\.cliCopy\.is-copied\{border-color:#20c997/);
});

test('guardian text rhythm: 65ch, 1.6 leading, 8pt spacing', () => {
  assert.match(css, /\.guardianAnswer\{max-width:65ch;font-size:16px;line-height:1\.6\}/);
  assert.match(css, /\.guardianUserMsg p\{max-width:65ch;font-size:16px;line-height:1\.6\}/);
  assert.match(css, /\.guardianBubble\{padding:24px\}/);
  assert.match(css, /\.guardianChat\{padding-top:24px;gap:24px\}/);
  assert.match(css, /\.guardianClaims li\{grid-template-columns:128px[^}]*line-height:1\.6\}/);
  assert.match(css, /\.guardianShell\{font-variant-numeric:tabular-nums/);
  assert.match(app, /placeholder="Ask about an asset or a trader"/);
});
